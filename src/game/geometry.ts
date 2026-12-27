import * as THREE from 'three';
import type { MaterialLibrary } from './materials';
import type { HandSide } from './types';

export interface GeometryLibrary {
  gloveBodyGeo: THREE.BufferGeometry;
  mittBodyGeo: THREE.BufferGeometry;
  mittPipingGeo: THREE.BufferGeometry;
  mittInnerStitchGeo: THREE.BufferGeometry;
  mittDotGeo: THREE.BufferGeometry;
  mittDotStitchGeo: THREE.BufferGeometry;
  mittHoodGeo: THREE.BufferGeometry;
  mittFingerRibGeo: THREE.BufferGeometry;
  mittWristStrapGeo: THREE.BufferGeometry;
  sparkGeo: THREE.BoxGeometry;
  dodgeCapGeo: THREE.CylinderGeometry;
  dodgeOuterUnitGeo: THREE.CylinderGeometry;
  dodgeCoreUnitGeo: THREE.CylinderGeometry;
  dispose: () => void;
}

/**
 * Safely disposes geometries and materials inside a group, skipping shared library references.
 */
export function disposeObject3D(
  root: THREE.Object3D,
  sharedGeos?: Set<THREE.BufferGeometry>,
  sharedMats?: Set<THREE.Material>
): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();

  root.traverse((obj) => {
    const anyObj = obj as THREE.Mesh | THREE.Line;
    if (anyObj.geometry) {
      const geo = anyObj.geometry;
      if (!seenGeos.has(geo) && (!sharedGeos || !sharedGeos.has(geo))) {
        seenGeos.add(geo);
        geo.dispose();
      }
    }
    if (anyObj.material) {
      const matList = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
      for (const m of matList) {
        if (!seenMats.has(m) && (!sharedMats || !sharedMats.has(m))) {
          seenMats.add(m);
          m.dispose();
        }
      }
    }
  });
}

function buildSculptedGloveBodyGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.072, 32, 24);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    z *= 1.38;

    // Smooth anatomical knuckle crown & forward boxing curvature
    if (z < -0.015) {
      x *= 1.08;
      y *= 0.94;
      if (z < -0.068) {
        z = -0.068 + (z + 0.068) * 0.36;
      }
    }

    // Smooth back-of-hand arch & tapered palm cup
    if (y > 0) {
      y *= 0.96;
    } else {
      y *= 0.78;
      if (z < 0.01) y += 0.008 * Math.cos(x * 12);
    }

    // Taper seamlessly into the wrist cuff
    if (z > 0.022) {
      const t = Math.min((z - 0.022) / 0.078, 1);
      x *= 1 - t * 0.25;
      y *= 1 - t * 0.27;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createPearMittShape(scale = 1.0): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, -0.125 * scale);
  s.bezierCurveTo(
    0.068 * scale, -0.125 * scale,
    0.102 * scale, -0.04 * scale,
    0.102 * scale, 0.032 * scale
  );
  s.bezierCurveTo(
    0.102 * scale, 0.098 * scale,
    0.058 * scale, 0.128 * scale,
    0.0, 0.128 * scale
  );
  s.bezierCurveTo(
    -0.058 * scale, 0.128 * scale,
    -0.102 * scale, 0.098 * scale,
    -0.102 * scale, 0.032 * scale
  );
  s.bezierCurveTo(
    -0.102 * scale, -0.04 * scale,
    -0.068 * scale, -0.125 * scale,
    0.0, -0.125 * scale
  );
  return s;
}

function buildMittBodyGeo(): THREE.BufferGeometry {
  const shape = createPearMittShape(1.0);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 5,
    curveSegments: 28,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

function buildMittPipingGeo(): THREE.BufferGeometry {
  const pts2d = createPearMittShape(1.038).getSpacedPoints(52);
  const pts3d = pts2d.map((p) => new THREE.Vector3(p.x, p.y, 0.018));
  const curve = new THREE.CatmullRomCurve3(pts3d, true);
  return new THREE.TubeGeometry(curve, 56, 0.0055, 8, true);
}

function buildMittInnerStitchGeo(): THREE.BufferGeometry {
  const pts2d = createPearMittShape(0.86).getSpacedPoints(48);
  const pts3d = pts2d.map((p) => new THREE.Vector3(p.x, p.y, 0.029));
  const curve = new THREE.CatmullRomCurve3(pts3d, true);
  return new THREE.TubeGeometry(curve, 52, 0.0018, 6, true);
}

function buildTargetDotGeo(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.048, 0.0495, 0.006, 32);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.022, 0.0315);
  return geo;
}

function buildTargetDotStitchGeo(): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(0.049, 0.0022, 6, 32);
  geo.translate(0, 0.022, 0.034);
  return geo;
}

function buildBackHoodGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.068, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  geo.rotateX(-Math.PI / 2);
  geo.scale(0.95, 1.25, 0.65);
  return geo;
}

export function createGeometryLibrary(): GeometryLibrary {
  const gloveBodyGeo = buildSculptedGloveBodyGeo();
  const mittBodyGeo = buildMittBodyGeo();
  const mittPipingGeo = buildMittPipingGeo();
  const mittInnerStitchGeo = buildMittInnerStitchGeo();
  const mittDotGeo = buildTargetDotGeo();
  const mittDotStitchGeo = buildTargetDotStitchGeo();
  const mittHoodGeo = buildBackHoodGeo();
  const mittFingerRibGeo = new THREE.CapsuleGeometry(0.0085, 0.078, 6, 10);
  const mittWristStrapGeo = new THREE.TorusGeometry(0.058, 0.0085, 8, 22, Math.PI * 1.12);
  mittWristStrapGeo.rotateX(Math.PI * 0.5);
  const sparkGeo = new THREE.BoxGeometry(0.013, 0.013, 0.013);
  const dodgeCapGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.044, 12);
  dodgeCapGeo.rotateZ(Math.PI / 2);

  // Unit-length (1.0m) cylinders scaled by pat.len to eliminate runtime geometry allocations
  const dodgeOuterUnitGeo = new THREE.CylinderGeometry(0.024, 0.024, 1.0, 12);
  dodgeOuterUnitGeo.rotateZ(Math.PI / 2);
  const dodgeCoreUnitGeo = new THREE.CylinderGeometry(0.009, 0.009, 1.0, 8);
  dodgeCoreUnitGeo.rotateZ(Math.PI / 2);

  return {
    gloveBodyGeo,
    mittBodyGeo,
    mittPipingGeo,
    mittInnerStitchGeo,
    mittDotGeo,
    mittDotStitchGeo,
    mittHoodGeo,
    mittFingerRibGeo,
    mittWristStrapGeo,
    sparkGeo,
    dodgeCapGeo,
    dodgeOuterUnitGeo,
    dodgeCoreUnitGeo,
    dispose: () => {
      gloveBodyGeo.dispose();
      mittBodyGeo.dispose();
      mittPipingGeo.dispose();
      mittInnerStitchGeo.dispose();
      mittDotGeo.dispose();
      mittDotStitchGeo.dispose();
      mittHoodGeo.dispose();
      mittFingerRibGeo.dispose();
      mittWristStrapGeo.dispose();
      sparkGeo.dispose();
      dodgeCapGeo.dispose();
      dodgeOuterUnitGeo.dispose();
      dodgeCoreUnitGeo.dispose();
    },
  };
}

export function createProBoxingGlove(
  side: HandSide,
  mats: MaterialLibrary,
  geos: GeometryLibrary,
  initialScale: number
): THREE.Group {
  const root = new THREE.Group();
  const leather = side === 'left' ? mats.leftLeatherMat : mats.rightLeatherMat;
  const thumbSign = side === 'left' ? 1 : -1;

  // Main padded striking dome
  const fist = new THREE.Mesh(geos.gloveBodyGeo, leather);
  fist.position.set(0, 0.004, -0.025);
  root.add(fist);

  // Triple subtle dorsal knuckle padding channels
  for (let k = -1; k <= 1; k++) {
    const pad = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.036, 6, 10), leather);
    pad.rotation.z = Math.PI / 2;
    pad.position.set(k * 0.024, 0.044, -0.056 + Math.abs(k) * 0.004);
    pad.scale.set(1.0, 0.62, 0.9);
    root.add(pad);
  }

  // Sculpted tucked finger roll
  const fingerTuck = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.068, 10, 18), leather);
  fingerTuck.rotation.z = Math.PI / 2;
  fingerTuck.position.set(0, -0.034, -0.051);
  root.add(fingerTuck);

  // Breathable mesh palm inset & grip bar
  const palmInset = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.012, 0.056), mats.palmMeshMat);
  palmInset.position.set(0, -0.042, 0.016);
  root.add(palmInset);

  const palmBar = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.088, 14), mats.strapDarkMat);
  palmBar.rotation.z = Math.PI / 2;
  palmBar.position.set(0, -0.044, -0.012);
  root.add(palmBar);

  // Anatomical attached thumb curve + rounded tip + reinforced thumb-lock strap
  const thumbCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(thumbSign * 0.046, -0.018, 0.025),
    new THREE.Vector3(thumbSign * 0.068, -0.02, -0.017),
    new THREE.Vector3(thumbSign * 0.056, -0.014, -0.067),
  ]);
  const thumb = new THREE.Mesh(new THREE.TubeGeometry(thumbCurve, 18, 0.0235, 16, false), leather);
  root.add(thumb);
  const thumbTip = new THREE.Mesh(new THREE.SphereGeometry(0.0235, 14, 12), leather);
  thumbTip.position.set(thumbSign * 0.056, -0.014, -0.067);
  root.add(thumbTip);

  const thumbLock = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.013, 0.015), mats.strapDarkMat);
  thumbLock.position.set(thumbSign * 0.041, -0.018, -0.062);
  root.add(thumbLock);

  // Welt piping accent separating dorsal leather from palm section
  const weltL = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0024, 6, 20, Math.PI * 0.72), mats.pipingStitchMat);
  weltL.rotation.set(0, Math.PI / 2, -0.2);
  weltL.position.set(thumbSign * 0.065, -0.005, -0.012);
  root.add(weltL);

  const weltR = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0024, 6, 20, Math.PI * 0.72), mats.pipingStitchMat);
  weltR.rotation.set(0, Math.PI / 2, -0.2);
  weltR.position.set(-thumbSign * 0.065, -0.005, -0.012);
  root.add(weltR);

  // Structured wrist cuff + inner padded collar
  const wristCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.047, 0.088, 24), leather);
  wristCuff.rotation.x = Math.PI / 2;
  wristCuff.scale.set(1.06, 0.84, 1.0);
  wristCuff.position.set(0, -0.002, 0.069);
  root.add(wristCuff);

  const innerCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.039, 0.022, 20), mats.palmMeshMat);
  innerCollar.rotation.x = Math.PI / 2;
  innerCollar.scale.set(1.04, 0.82, 1.0);
  innerCollar.position.set(0, -0.002, 0.105);
  root.add(innerCollar);

  // Wide woven Velcro wrap strap + brushed steel D-ring buckle
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.057, 0.053, 0.042, 24), mats.strapDarkMat);
  strap.rotation.x = Math.PI / 2;
  strap.scale.set(1.07, 0.86, 1.0);
  strap.position.set(0, -0.002, 0.075);
  root.add(strap);

  const strapTab = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.012, 0.026), leather);
  strapTab.position.set(thumbSign * 0.05, 0.016, 0.075);
  strapTab.rotation.z = thumbSign * 0.45;
  root.add(strapTab);

  const buckleRing = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0026, 8, 16), mats.hardwareMetalMat);
  buckleRing.rotation.y = Math.PI / 2;
  buckleRing.position.set(thumbSign * 0.061, 0.0, 0.075);
  root.add(buckleRing);

  // Double-row stitched cuff trim
  const cuffTrim = new THREE.Mesh(new THREE.TorusGeometry(0.0475, 0.0036, 8, 28), mats.pipingStitchMat);
  cuffTrim.scale.set(1.06, 0.84, 1.0);
  cuffTrim.position.set(0, -0.002, 0.111);
  root.add(cuffTrim);

  const goldStitch = new THREE.Mesh(new THREE.TorusGeometry(0.0535, 0.0018, 6, 28), mats.threadStitchMat);
  goldStitch.scale.set(1.07, 0.86, 1.0);
  goldStitch.position.set(0, -0.002, 0.054);
  root.add(goldStitch);

  // High-resolution stitched cuff patch label
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.064, 0.024), mats.cuffLabelMat);
  label.rotation.x = -Math.PI / 2;
  label.position.set(0, 0.0455, 0.075);
  root.add(label);

  root.scale.setScalar(initialScale);
  return root;
}

export function buildDetailedMittGroup(
  side: HandSide,
  basePipingMat: THREE.Material,
  mats: MaterialLibrary,
  geos: GeometryLibrary
): {
  root: THREE.Group;
  body: THREE.Mesh;
  piping: THREE.Mesh;
} {
  const root = new THREE.Group();

  const body = new THREE.Mesh(geos.mittBodyGeo, mats.charcoalLeatherMat);
  root.add(body);

  const piping = new THREE.Mesh(geos.mittPipingGeo, basePipingMat);
  root.add(piping);

  const dot = new THREE.Mesh(
    geos.mittDotGeo,
    side === 'left' ? mats.leftDotMat : mats.rightDotMat
  );
  root.add(dot);

  const dotStitch = new THREE.Mesh(geos.mittDotStitchGeo, mats.pipingStitchMat);
  root.add(dotStitch);

  // Rear trainer finger hood with ribbed channels + wrist loop
  const hood = new THREE.Mesh(geos.mittHoodGeo, mats.strapDarkMat);
  hood.position.set(0, -0.015, -0.022);
  root.add(hood);

  for (let i = -1; i <= 1; i++) {
    const rib = new THREE.Mesh(geos.mittFingerRibGeo, mats.palmMeshMat);
    rib.position.set(i * 0.024, 0.014, -0.066 + Math.abs(i) * 0.004);
    rib.scale.set(0.9, 1.0, 0.65);
    root.add(rib);
  }

  const wristStrap = new THREE.Mesh(geos.mittWristStrapGeo, mats.strapDarkMat);
  wristStrap.position.set(0, -0.095, -0.032);
  wristStrap.rotation.z = Math.PI * 0.94;
  root.add(wristStrap);

  return { root, body, piping };
}

export interface LobbyPanel {
  group: THREE.Group;
  draw: (active?: boolean, accent?: string, titleOverride?: string | null, subOverride?: string | null) => void;
  radius: number;
  cooldown: number;
  dispose: () => void;
}

export function createLobbyPanel(
  title: string,
  subtitle: string,
  mats: MaterialLibrary,
  width = 0.16,
  height = 0.092
): LobbyPanel {
  const group = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 190;
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  function draw(
    active = false,
    accent = '#c8a45d',
    titleOverride: string | null = null,
    subOverride: string | null = null
  ): void {
    const t = titleOverride !== null ? titleOverride : title;
    const s = subOverride !== null ? subOverride : subtitle;
    ctx.fillStyle = active ? '#222936' : '#12161e';
    ctx.fillRect(0, 0, 320, 190);
    ctx.strokeStyle = active ? accent : '#3b4556';
    ctx.lineWidth = active ? 10 : 5;
    ctx.strokeRect(4, 4, 312, 182);

    ctx.fillStyle = active ? '#ffffff' : '#cfd6e0';
    ctx.font = t.length > 10 ? '800 25px sans-serif' : t.length > 8 ? '800 28px sans-serif' : '800 35px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, 160, s ? 74 : 95);
    if (s) {
      ctx.fillStyle = active ? accent : '#8690a0';
      ctx.font = '700 22px sans-serif';
      ctx.fillText(s, 160, 128);
    }
    tex.needsUpdate = true;
  }

  const backingGeo = new THREE.BoxGeometry(width, height, 0.018);
  const faceGeo = new THREE.PlaneGeometry(width - 0.004, height - 0.004);
  const faceMat = new THREE.MeshBasicMaterial({ map: tex });

  const backing = new THREE.Mesh(backingGeo, mats.strapDarkMat);
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.position.z = 0.01;
  group.add(backing, face);
  draw(false);

  return {
    group,
    draw,
    radius: Math.max(width, height) * 0.52,
    cooldown: 0,
    dispose: () => {
      backingGeo.dispose();
      faceGeo.dispose();
      faceMat.dispose();
      tex.dispose();
    },
  };
}

export function createSpatialFloorRing(): THREE.Group {
  const group = new THREE.Group();

  const outerGeo = new THREE.RingGeometry(0.92, 0.945, 64);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xc8a45d,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outer = new THREE.Mesh(outerGeo, outerMat);

  const innerGeo = new THREE.RingGeometry(0.62, 0.632, 48);
  innerGeo.rotateX(-Math.PI / 2);
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0x6ea8d8,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const inner = new THREE.Mesh(innerGeo, innerMat);

  // Subtle forward stance chevron pointing along -Z (towards incoming mitts)
  const chevronPts = [
    new THREE.Vector3(-0.18, 0.005, -0.78),
    new THREE.Vector3(0, 0.005, -0.9),
    new THREE.Vector3(0.18, 0.005, -0.78),
  ];
  const chevGeo = new THREE.BufferGeometry().setFromPoints(chevronPts);
  const chevMat = new THREE.LineBasicMaterial({ color: 0xc8a45d, transparent: true, opacity: 0.7 });
  const chevron = new THREE.Line(chevGeo, chevMat);

  group.add(outer, inner, chevron);
  group.position.y = 0.008;
  return group;
}
