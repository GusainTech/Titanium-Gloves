import * as THREE from 'three';
import type { MaterialLibrary } from './materials';
import type { SpatialMode, SpatialStats } from './types';
import { PHYSICS } from './config';

interface XRMeshLike {
  meshSpace: XRSpace;
  vertices: Float32Array;
  indices: Uint32Array | Uint16Array;
  lastChangedTime: number;
  semanticLabel?: string;
}

interface XRPlaneLike {
  planeSpace: XRSpace;
  polygon: ArrayLike<{ x: number; y: number; z: number }>;
  orientation: 'horizontal' | 'vertical';
  lastChangedTime: number;
  semanticLabel?: string;
}

interface XRFrameWithSpatial {
  detectedMeshes?: Iterable<XRMeshLike>;
  detectedPlanes?: Iterable<XRPlaneLike>;
}

interface TrackedMeshEntry {
  group: THREE.Group;
  occMesh: THREE.Mesh;
  wireMesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  lastChangedTime: number;
}

interface TrackedPlaneEntry {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  lastChangedTime: number;
  isFloor: boolean;
  isWall: boolean;
}

export class SpatialMappingManager {
  private readonly scene: THREE.Scene;
  private readonly mats: MaterialLibrary;
  private readonly root = new THREE.Group();
  private readonly meshGroup = new THREE.Group();
  private readonly planeGroup = new THREE.Group();
  private readonly demoRoomGroup = new THREE.Group();

  private readonly trackedMeshes = new Map<XRMeshLike, TrackedMeshEntry>();
  private readonly trackedPlanes = new Map<XRPlaneLike, TrackedPlaneEntry>();

  private mode: SpatialMode = 'occlusion-wireframe';
  private demoRoomEnabled = false;
  private clampToWalls = true;
  private floorY: number | null = null;
  private wallDistance: number | null = null;
  private raycastTimer = 0;

  private readonly raycaster = new THREE.Raycaster();
  private readonly _rayTargets: THREE.Object3D[] = [];
  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();

  constructor(scene: THREE.Scene, mats: MaterialLibrary, initialMode: SpatialMode) {
    this.scene = scene;
    this.mats = mats;
    this.mode = initialMode;

    this.root.name = 'SpatialMappingRoot';
    this.root.add(this.meshGroup, this.planeGroup, this.demoRoomGroup);
    this.scene.add(this.root);

    this.buildDemoRoom();
    this.demoRoomGroup.visible = false;
  }

  private buildDemoRoom(): void {
    // Subtle wireframe studio room volume used only during desktop Arena Preview
    // to illustrate how HoloLens 2 spatial mapping frames the boxing lane
    const roomGeo = new THREE.BoxGeometry(4.2, 2.7, 5.2, 6, 4, 8);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x6ea8d8,
      wireframe: true,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const roomWire = new THREE.Mesh(roomGeo, wireMat);
    roomWire.position.set(0, 0.25, -1.5);
    this.demoRoomGroup.add(roomWire);

    const floorGrid = new THREE.GridHelper(5.2, 16, 0xc8a45d, 0x263242);
    floorGrid.position.set(0, -1.1, -1.5);
    this.demoRoomGroup.add(floorGrid);

    // Subtle back-wall distance marker frame
    const backPts = [
      new THREE.Vector3(-1.3, -1.08, -3.95),
      new THREE.Vector3(-1.3, 1.35, -3.95),
      new THREE.Vector3(1.3, 1.35, -3.95),
      new THREE.Vector3(1.3, -1.08, -3.95),
      new THREE.Vector3(-1.3, -1.08, -3.95),
    ];
    const backGeo = new THREE.BufferGeometry().setFromPoints(backPts);
    const backMat = new THREE.LineBasicMaterial({
      color: 0xc8a45d,
      transparent: true,
      opacity: 0.35,
    });
    this.demoRoomGroup.add(new THREE.Line(backGeo, backMat));
  }

  public setDemoRoomVisible(visible: boolean): void {
    this.demoRoomEnabled = visible;
    const showWire = this.mode === 'wireframe' || this.mode === 'occlusion-wireframe';
    this.demoRoomGroup.visible = visible && showWire;
  }

  public setMode(mode: SpatialMode): void {
    this.mode = mode;
    const showOcc = mode === 'occlusion' || mode === 'occlusion-wireframe';
    const showWire = mode === 'wireframe' || mode === 'occlusion-wireframe';

    for (const entry of this.trackedMeshes.values()) {
      entry.occMesh.visible = showOcc;
      entry.wireMesh.visible = showWire;
    }
    for (const entry of this.trackedPlanes.values()) {
      entry.mesh.visible = showWire;
    }
    this.demoRoomGroup.visible = this.demoRoomEnabled && showWire;
  }

  public getMode(): SpatialMode {
    return this.mode;
  }

  public setClampToWalls(clamp: boolean): void {
    this.clampToWalls = clamp;
  }

  public getFloorY(): number | null {
    return this.floorY;
  }

  public getSpawnDistance(baseDist: number): number {
    if (!this.clampToWalls || this.wallDistance === null) return baseDist;
    const maxSafe = Math.max(
      PHYSICS.minSafeSpawnDist,
      this.wallDistance - PHYSICS.wallSafetyBuffer
    );
    return Math.min(baseDist, maxSafe);
  }

  public getStats(): SpatialStats {
    return {
      meshCount: this.trackedMeshes.size,
      planeCount: this.trackedPlanes.size,
      wallDistance: this.wallDistance,
      floorDetected: this.floorY !== null,
      spawnClampedDist: this.getSpawnDistance(PHYSICS.mittSpawnDist),
      activeMode: this.mode,
    };
  }

  public updateFromXRFrame(
    frame: XRFrame,
    referenceSpace: XRReferenceSpace | null,
    origin: THREE.Vector3,
    forwardDir: THREE.Vector3,
    dt: number
  ): void {
    if (!referenceSpace) return;
    const spatialFrame = frame as XRFrameWithSpatial;

    if (spatialFrame.detectedMeshes) {
      this.syncMeshes(spatialFrame.detectedMeshes, frame, referenceSpace);
    }
    if (spatialFrame.detectedPlanes) {
      this.syncPlanes(spatialFrame.detectedPlanes, frame, referenceSpace);
    }

    this.raycastTimer -= dt;
    if (this.raycastTimer <= 0) {
      this.raycastTimer = 0.22;
      this.measureForwardWallDistance(origin, forwardDir);
    }
  }

  private syncMeshes(
    detectedMeshes: Iterable<XRMeshLike>,
    frame: XRFrame,
    referenceSpace: XRReferenceSpace
  ): void {
    const showOcc = this.mode === 'occlusion' || this.mode === 'occlusion-wireframe';
    const showWire = this.mode === 'wireframe' || this.mode === 'occlusion-wireframe';
    const meshSet = detectedMeshes instanceof Set ? detectedMeshes : new Set(detectedMeshes);

    // Remove deleted meshes
    for (const [xrMesh, entry] of this.trackedMeshes.entries()) {
      if (!meshSet.has(xrMesh)) {
        this.meshGroup.remove(entry.group);
        entry.geometry.dispose();
        this.trackedMeshes.delete(xrMesh);
      }
    }

    // Add or update active meshes
    for (const xrMesh of meshSet) {
      const pose = frame.getPose(xrMesh.meshSpace, referenceSpace);
      if (!pose) continue;

      let entry = this.trackedMeshes.get(xrMesh);
      if (!entry) {
        const geometry = new THREE.BufferGeometry();
        this.applyMeshGeometry(geometry, xrMesh);

        const occMesh = new THREE.Mesh(geometry, this.mats.spatialOcclusionMat);
        occMesh.renderOrder = -100;
        occMesh.visible = showOcc;

        const wireMesh = new THREE.Mesh(geometry, this.mats.spatialWireframeMat);
        wireMesh.renderOrder = -99;
        wireMesh.visible = showWire;

        const group = new THREE.Group();
        group.matrixAutoUpdate = false;
        group.add(occMesh, wireMesh);
        this.meshGroup.add(group);

        entry = {
          group,
          occMesh,
          wireMesh,
          geometry,
          lastChangedTime: xrMesh.lastChangedTime,
        };
        this.trackedMeshes.set(xrMesh, entry);
      } else if (xrMesh.lastChangedTime !== entry.lastChangedTime) {
        this.applyMeshGeometry(entry.geometry, xrMesh);
        entry.lastChangedTime = xrMesh.lastChangedTime;
      }

      entry.group.matrix.fromArray(pose.transform.matrix);
      entry.group.matrixWorldNeedsUpdate = true;
    }
  }

  private applyMeshGeometry(geo: THREE.BufferGeometry, xrMesh: XRMeshLike): void {
    const verts = new Float32Array(xrMesh.vertices);
    const indices =
      xrMesh.indices instanceof Uint32Array
        ? new Uint32Array(xrMesh.indices)
        : new Uint16Array(xrMesh.indices);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  }

  private syncPlanes(
    detectedPlanes: Iterable<XRPlaneLike>,
    frame: XRFrame,
    referenceSpace: XRReferenceSpace
  ): void {
    const showWire = this.mode === 'wireframe' || this.mode === 'occlusion-wireframe';
    const planeSet = detectedPlanes instanceof Set ? detectedPlanes : new Set(detectedPlanes);
    let detectedFloorY: number | null = null;

    for (const [xrPlane, entry] of this.trackedPlanes.entries()) {
      if (!planeSet.has(xrPlane)) {
        this.planeGroup.remove(entry.mesh);
        entry.geometry.dispose();
        this.trackedPlanes.delete(xrPlane);
      }
    }

    for (const xrPlane of planeSet) {
      const pose = frame.getPose(xrPlane.planeSpace, referenceSpace);
      if (!pose) continue;

      const label = (xrPlane.semanticLabel || '').toLowerCase();
      const isFloor =
        label === 'floor' ||
        (xrPlane.orientation === 'horizontal' && pose.transform.position.y < -0.5);
      const isWall = label === 'wall' || xrPlane.orientation === 'vertical';

      if (isFloor) {
        if (detectedFloorY === null || pose.transform.position.y < detectedFloorY) {
          detectedFloorY = pose.transform.position.y;
        }
      }

      let entry = this.trackedPlanes.get(xrPlane);
      if (!entry) {
        const geometry = this.buildPlanePolygonGeometry(xrPlane.polygon);
        const mat = isFloor ? this.mats.spatialPlaneFloorMat : this.mats.spatialPlaneWallMat;
        const mesh = new THREE.Mesh(geometry, mat);
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = -98;
        mesh.visible = showWire;
        this.planeGroup.add(mesh);

        entry = {
          mesh,
          geometry,
          lastChangedTime: xrPlane.lastChangedTime,
          isFloor,
          isWall,
        };
        this.trackedPlanes.set(xrPlane, entry);
      } else if (xrPlane.lastChangedTime !== entry.lastChangedTime) {
        entry.geometry.dispose();
        entry.geometry = this.buildPlanePolygonGeometry(xrPlane.polygon);
        entry.mesh.geometry = entry.geometry;
        entry.lastChangedTime = xrPlane.lastChangedTime;
      }

      entry.mesh.matrix.fromArray(pose.transform.matrix);
      entry.mesh.matrixWorldNeedsUpdate = true;
    }

    if (detectedFloorY !== null) {
      this.floorY = detectedFloorY;
    }
  }

  private buildPlanePolygonGeometry(
    polygon: ArrayLike<{ x: number; y: number; z: number }>
  ): THREE.BufferGeometry {
    const n = polygon.length;
    const geo = new THREE.BufferGeometry();
    if (n < 3) return geo;

    const positions = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const p = polygon[i];
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;
    }

    const indices: number[] = [];
    for (let i = 1; i < n - 1; i++) {
      indices.push(0, i, i + 1);
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  private measureForwardWallDistance(origin: THREE.Vector3, forwardDir: THREE.Vector3): void {
    this._rayTargets.length = 0;
    for (const entry of this.trackedMeshes.values()) {
      this._rayTargets.push(entry.occMesh);
    }
    for (const entry of this.trackedPlanes.values()) {
      if (entry.isWall) this._rayTargets.push(entry.mesh);
    }

    if (this._rayTargets.length === 0) {
      this.wallDistance = null;
      return;
    }

    this._rayOrigin.copy(origin);
    this._rayDir.copy(forwardDir).normalize();
    this.raycaster.set(this._rayOrigin, this._rayDir);
    this.raycaster.near = 0.45;
    this.raycaster.far = 6.0;

    const hits = this.raycaster.intersectObjects(this._rayTargets, false);
    if (hits.length > 0) {
      this.wallDistance = hits[0].distance;
    } else {
      this.wallDistance = null;
    }
  }

  public clearTracked(): void {
    for (const entry of this.trackedMeshes.values()) {
      this.meshGroup.remove(entry.group);
      entry.geometry.dispose();
    }
    this.trackedMeshes.clear();

    for (const entry of this.trackedPlanes.values()) {
      this.planeGroup.remove(entry.mesh);
      entry.geometry.dispose();
    }
    this.trackedPlanes.clear();

    this.floorY = null;
    this.wallDistance = null;
  }

  public dispose(): void {
    this.clearTracked();
    this.demoRoomGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.scene.remove(this.root);
  }
}
