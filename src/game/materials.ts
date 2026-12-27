import * as THREE from 'three';

export interface MaterialLibrary {
  envTexture: THREE.Texture;
  leatherBump: THREE.CanvasTexture;
  leatherNormal: THREE.CanvasTexture;
  leatherRough: THREE.CanvasTexture;
  strapBump: THREE.CanvasTexture;
  cuffLabelTex: THREE.CanvasTexture;
  leftDotTex: THREE.CanvasTexture;
  rightDotTex: THREE.CanvasTexture;
  leftLeatherMat: THREE.MeshPhysicalMaterial;
  rightLeatherMat: THREE.MeshPhysicalMaterial;
  charcoalLeatherMat: THREE.MeshPhysicalMaterial;
  palmMeshMat: THREE.MeshPhysicalMaterial;
  strapDarkMat: THREE.MeshPhysicalMaterial;
  pipingStitchMat: THREE.MeshPhysicalMaterial;
  threadStitchMat: THREE.MeshPhysicalMaterial;
  hardwareMetalMat: THREE.MeshPhysicalMaterial;
  leftDotMat: THREE.MeshPhysicalMaterial;
  rightDotMat: THREE.MeshPhysicalMaterial;
  leftPipingMat: THREE.MeshPhysicalMaterial;
  rightPipingMat: THREE.MeshPhysicalMaterial;
  crossoverPipingMat: THREE.MeshPhysicalMaterial;
  sweetPipingMat: THREE.MeshPhysicalMaterial;
  hitFlashMat: THREE.MeshPhysicalMaterial;
  leftSparkMat: THREE.MeshBasicMaterial;
  rightSparkMat: THREE.MeshBasicMaterial;
  goldSparkMat: THREE.MeshBasicMaterial;
  cuffLabelMat: THREE.MeshPhysicalMaterial;
  lineCoreMat: THREE.MeshBasicMaterial;
  lineOuterMat: THREE.MeshBasicMaterial;
  emitterMat: THREE.MeshPhysicalMaterial;
  spatialOcclusionMat: THREE.MeshBasicMaterial;
  spatialWireframeMat: THREE.MeshBasicMaterial;
  spatialPlaneFloorMat: THREE.MeshBasicMaterial;
  spatialPlaneWallMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function createGymEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0.0, '#444f61');
  bg.addColorStop(0.38, '#1e242e');
  bg.addColorStop(0.52, '#101318');
  bg.addColorStop(0.75, '#191d24');
  bg.addColorStop(1.0, '#2c3038');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  // Warm overhead gym softboxes for specular leather sheen
  ctx.fillStyle = '#fff6e8';
  ctx.fillRect(72, 14, 134, 24);
  ctx.fillRect(306, 14, 134, 24);
  ctx.fillStyle = '#e0eeff';
  ctx.fillRect(198, 44, 116, 16);

  // Cool rim fill panels left/right for edge separation
  const leftGrad = ctx.createLinearGradient(12, 0, 80, 0);
  leftGrad.addColorStop(0, 'rgba(145, 190, 245, 0.65)');
  leftGrad.addColorStop(1, 'rgba(145, 190, 245, 0)');
  ctx.fillStyle = leftGrad;
  ctx.fillRect(12, 84, 68, 56);

  const rightGrad = ctx.createLinearGradient(432, 0, 500, 0);
  rightGrad.addColorStop(0, 'rgba(245, 190, 145, 0)');
  rightGrad.addColorStop(1, 'rgba(245, 190, 145, 0.55)');
  ctx.fillStyle = rightGrad;
  ctx.fillRect(432, 84, 68, 56);

  // Subtle floor bounce strip
  ctx.fillStyle = 'rgba(200, 164, 93, 0.22)';
  ctx.fillRect(96, 206, 320, 18);

  const envTex = new THREE.CanvasTexture(c);
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  envTex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromEquirectangular(envTex);
  envTex.dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Generates seamless tileable pebble-grain leather height/bump, tangent-space normal,
 * and calibrated roughness maps using toroidal wrapping so seams never appear on gloves or mitts.
 */
function createLeatherMaps(maxAnisotropy: number): {
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const heightField = new Float32Array(size * size);

  // Seed tileable Voronoi-like pebble grain cells
  const grid = 22;
  const cellPx = size / grid;
  const ptsX = new Float32Array(grid * grid);
  const ptsY = new Float32Array(grid * grid);
  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      const idx = gy * grid + gx;
      ptsX[idx] = (gx + 0.16 + hash2D(gx, gy) * 0.68) * cellPx;
      ptsY[idx] = (gy + 0.16 + hash2D(gx + 19.3, gy + 7.1) * 0.68) * cellPx;
    }
  }

  for (let y = 0; y < size; y++) {
    const gy0 = Math.floor(y / cellPx);
    for (let x = 0; x < size; x++) {
      const gx0 = Math.floor(x / cellPx);
      let d1 = 1e9;
      let d2 = 1e9;

      for (let oy = -1; oy <= 1; oy++) {
        const gy = (gy0 + oy + grid) % grid;
        for (let ox = -1; ox <= 1; ox++) {
          const gx = (gx0 + ox + grid) % grid;
          const idx = gy * grid + gx;
          let dx = Math.abs(x - ptsX[idx]);
          let dy = Math.abs(y - ptsY[idx]);
          if (dx > size * 0.5) dx = size - dx;
          if (dy > size * 0.5) dy = size - dy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      // Smooth rounded pebble dome with crisp valley crease (F2 - F1)
      const edge = Math.min(1, (d2 - d1) / (cellPx * 0.34));
      const dome = Math.pow(edge, 0.55);
      // Subtle micro-grain noise layered inside the hide
      const micro = (hash2D(x * 0.91, y * 0.91) - 0.5) * 0.12;
      // Broad organic hide undulation (tileable sine interference)
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const crease =
        Math.sin(u * 2 + Math.sin(v * 3) * 0.6) * 0.06 +
        Math.cos(v * 3 - Math.sin(u * 2) * 0.5) * 0.05;

      heightField[y * size + x] = Math.max(0, Math.min(1, dome * 0.84 + 0.08 + micro + crease));
    }
  }

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;
  const bumpImg = bctx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;
  const roughImg = rctx.createImageData(size, size);

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const nctx = normalCanvas.getContext('2d')!;
  const normalImg = nctx.createImageData(size, size);

  // Soft fine-grain satin leather roughness range (smooth glossy pro hide, never rough/chalky)
  const normalStrength = 0.35;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const i = y * size + x;
      const h = heightField[i];

      // Very gentle satin grain so gloves stay smooth, never rough or pebbled
      const bVal = Math.round((0.48 + h * 0.08) * 255);
      // Calibrated high multiplier (0.86 - 0.98) so material.roughness directly sets smooth leather sheen
      const rVal = Math.round((0.98 - h * 0.12) * 255);

      const hL = heightField[y * size + xm];
      const hR = heightField[y * size + xp];
      const hU = heightField[ym * size + x];
      const hD = heightField[yp * size + x];
      const dx = (hL - hR) * normalStrength;
      const dy = (hU - hD) * normalStrength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const p = i * 4;
      bumpImg.data[p] = bVal;
      bumpImg.data[p + 1] = bVal;
      bumpImg.data[p + 2] = bVal;
      bumpImg.data[p + 3] = 255;

      roughImg.data[p] = rVal;
      roughImg.data[p + 1] = rVal;
      roughImg.data[p + 2] = rVal;
      roughImg.data[p + 3] = 255;

      normalImg.data[p] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      normalImg.data[p + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      normalImg.data[p + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      normalImg.data[p + 3] = 255;
    }
  }

  bctx.putImageData(bumpImg, 0, 0);
  rctx.putImageData(roughImg, 0, 0);
  nctx.putImageData(normalImg, 0, 0);

  const configureMap = (canvas: HTMLCanvasElement, repeat = 2.5): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  return {
    bumpMap: configureMap(bumpCanvas),
    normalMap: configureMap(normalCanvas),
    roughnessMap: configureMap(roughCanvas),
  };
}

function createStrapWeaveBump(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#606060';
  ctx.fillRect(0, 0, size, size);

  // Subtle woven hook-and-loop / ballistic nylon cross-hatch
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const parity = ((x + y) / 4) % 2 === 0;
      ctx.fillStyle = parity ? '#9c9c9c' : '#4a4a4a';
      ctx.fillRect(x, y, 3, 2);
      ctx.fillStyle = parity ? '#545454' : '#8c8c8c';
      ctx.fillRect(x, y + 2, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createCuffLabelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  // Woven satin backing with subtle gradient
  const grad = ctx.createLinearGradient(0, 0, 512, 192);
  grad.addColorStop(0, '#0d1015');
  grad.addColorStop(0.5, '#191e27');
  grad.addColorStop(1, '#0c0f14');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 192);

  // Micro horizontal weave lines
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < 192; y += 4) {
    ctx.fillRect(0, y, 512, 1);
  }

  // Outer dashed stitch seam
  ctx.strokeStyle = '#6c7482';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 7]);
  ctx.strokeRect(10, 10, 492, 172);
  ctx.setLineDash([]);

  // Metallic gold inner frame
  ctx.strokeStyle = '#d4af5e';
  ctx.lineWidth = 6;
  ctx.strokeRect(22, 22, 468, 148);

  // Subtle corner rivets
  ctx.fillStyle = '#e6c882';
  [
    [34, 34],
    [478, 34],
    [34, 158],
    [478, 158],
  ].forEach(([rx, ry]) => {
    ctx.beginPath();
    ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#f4f6fa';
  ctx.font = '800 58px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TITANIUM', 256, 82);

  ctx.fillStyle = '#d4af5e';
  ctx.font = '700 28px sans-serif';
  ctx.fillText('PRO LEATHER · 14 OZ', 256, 134);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createMittTargetTexture(
  primaryHex: string,
  darkHex: string,
  ringHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 256;
  const cx = size / 2;
  const cy = size / 2;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const radGrad = ctx.createRadialGradient(cx, cy - 18, 10, cx, cy, size * 0.52);
  radGrad.addColorStop(0, primaryHex);
  radGrad.addColorStop(0.75, darkHex);
  radGrad.addColorStop(1, '#12151a');
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric target rings
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.36, 0, Math.PI * 2);
  ctx.stroke();

  // Bullseye core dot
  ctx.fillStyle = '#f4f6fa';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.14, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ringHex;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.21, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle crosshair index ticks around the outer border
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * size * 0.38, cy + Math.sin(ang) * size * 0.38);
    ctx.lineTo(cx + Math.cos(ang) * size * 0.45, cy + Math.sin(ang) * size * 0.45);
    ctx.stroke();
  }

  // Outer dashed stitch ring
  ctx.strokeStyle = 'rgba(230,236,245,0.65)';
  ctx.lineWidth = 4;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.465, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createMaterialLibrary(renderer: THREE.WebGLRenderer): MaterialLibrary {
  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const envTexture = createGymEnvMap(renderer);
  const {
    bumpMap: leatherBump,
    normalMap: leatherNormal,
    roughnessMap: leatherRough,
  } = createLeatherMaps(maxAnisotropy);
  const strapBump = createStrapWeaveBump(maxAnisotropy);
  const cuffLabelTex = createCuffLabelTexture(maxAnisotropy);
  const leftDotTex = createMittTargetTexture('#2f89ff', '#114191', '#9ec7ff', maxAnisotropy);
  const rightDotTex = createMittTargetTexture('#f03838', '#851313', '#ffb0b0', maxAnisotropy);

  const leftLeatherMat = new THREE.MeshPhysicalMaterial({
    color: 0x164ea3,
    emissive: 0x051530,
    roughness: 0.32,
    roughnessMap: leatherRough,
    metalness: 0.08,
    clearcoat: 0.72,
    clearcoatRoughness: 0.24,
    bumpMap: leatherBump,
    bumpScale: 0.0008,
  });

  const rightLeatherMat = new THREE.MeshPhysicalMaterial({
    color: 0xa61919,
    emissive: 0x2a0505,
    roughness: 0.32,
    roughnessMap: leatherRough,
    metalness: 0.08,
    clearcoat: 0.72,
    clearcoatRoughness: 0.24,
    bumpMap: leatherBump,
    bumpScale: 0.0008,
  });

  const charcoalLeatherMat = new THREE.MeshPhysicalMaterial({
    color: 0x2b303a,
    emissive: 0x0d1016,
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.62,
    clearcoatRoughness: 0.22,
    bumpMap: leatherBump,
    bumpScale: 0.0006,
  });

  const palmMeshMat = new THREE.MeshPhysicalMaterial({
    color: 0x181c22,
    emissive: 0x050608,
    roughness: 0.68,
    metalness: 0.04,
    bumpMap: strapBump,
    bumpScale: 0.0012,
  });

  const strapDarkMat = new THREE.MeshPhysicalMaterial({
    color: 0x16191f,
    emissive: 0x07080b,
    roughness: 0.52,
    metalness: 0.05,
    clearcoat: 0.24,
    bumpMap: strapBump,
    bumpScale: 0.001,
  });

  const pipingStitchMat = new THREE.MeshPhysicalMaterial({
    color: 0xd0d6e0,
    emissive: 0x1e232b,
    roughness: 0.35,
    metalness: 0.25,
    clearcoat: 0.45,
  });

  const threadStitchMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8c390,
    emissive: 0x282112,
    roughness: 0.52,
    metalness: 0.12,
  });

  const hardwareMetalMat = new THREE.MeshPhysicalMaterial({
    color: 0x8e99aa,
    emissive: 0x101318,
    roughness: 0.24,
    metalness: 0.92,
    clearcoat: 0.35,
  });

  const leftDotMat = new THREE.MeshPhysicalMaterial({
    color: 0x1f6fe0,
    emissive: 0x0d3678,
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: 0.68,
    clearcoatRoughness: 0.22,
  });

  const rightDotMat = new THREE.MeshPhysicalMaterial({
    color: 0xcf2323,
    emissive: 0x5c0c0c,
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: 0.68,
    clearcoatRoughness: 0.22,
  });

  const leftPipingMat = new THREE.MeshPhysicalMaterial({
    color: 0x2574e0,
    emissive: 0x0c2b59,
    roughness: 0.3,
    clearcoat: 0.7,
  });

  const rightPipingMat = new THREE.MeshPhysicalMaterial({
    color: 0xc92626,
    emissive: 0x4a0d0d,
    roughness: 0.3,
    clearcoat: 0.7,
  });

  const crossoverPipingMat = new THREE.MeshPhysicalMaterial({
    color: 0xd4af37,
    emissive: 0x523f0c,
    roughness: 0.24,
    metalness: 0.65,
    clearcoat: 0.8,
  });

  const sweetPipingMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0f4f8,
    emissive: 0x4e5766,
    roughness: 0.22,
    metalness: 0.35,
    clearcoat: 0.85,
  });

  const hitFlashMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6ecf2,
    emissive: 0x454f5e,
    roughness: 0.25,
    clearcoat: 0.8,
  });

  const leftSparkMat = new THREE.MeshBasicMaterial({ color: 0x4a9eff });
  const rightSparkMat = new THREE.MeshBasicMaterial({ color: 0xff4747 });
  const goldSparkMat = new THREE.MeshBasicMaterial({ color: 0xebca75 });

  const cuffLabelMat = new THREE.MeshPhysicalMaterial({
    map: cuffLabelTex,
    roughness: 0.42,
    metalness: 0.22,
    clearcoat: 0.38,
  });

  const lineCoreMat = new THREE.MeshBasicMaterial({ color: 0xffdede });
  const lineOuterMat = new THREE.MeshBasicMaterial({
    color: 0xd91414,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const emitterMat = new THREE.MeshPhysicalMaterial({
    color: 0x687385,
    roughness: 0.26,
    metalness: 0.85,
    clearcoat: 0.45,
  });

  // Spatial Mapping materials for HoloLens 2 room mesh & planes
  const spatialOcclusionMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.FrontSide,
  });

  const spatialWireframeMat = new THREE.MeshBasicMaterial({
    color: 0x6ea8d8,
    wireframe: true,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const spatialPlaneFloorMat = new THREE.MeshBasicMaterial({
    color: 0xc8a45d,
    wireframe: true,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const spatialPlaneWallMat = new THREE.MeshBasicMaterial({
    color: 0x8094b0,
    wireframe: true,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const allMaterials: THREE.Material[] = [
    leftLeatherMat,
    rightLeatherMat,
    charcoalLeatherMat,
    palmMeshMat,
    strapDarkMat,
    pipingStitchMat,
    threadStitchMat,
    hardwareMetalMat,
    leftDotMat,
    rightDotMat,
    leftPipingMat,
    rightPipingMat,
    crossoverPipingMat,
    sweetPipingMat,
    hitFlashMat,
    leftSparkMat,
    rightSparkMat,
    goldSparkMat,
    cuffLabelMat,
    lineCoreMat,
    lineOuterMat,
    emitterMat,
    spatialOcclusionMat,
    spatialWireframeMat,
    spatialPlaneFloorMat,
    spatialPlaneWallMat,
  ];

  return {
    envTexture,
    leatherBump,
    leatherNormal,
    leatherRough,
    strapBump,
    cuffLabelTex,
    leftDotTex,
    rightDotTex,
    leftLeatherMat,
    rightLeatherMat,
    charcoalLeatherMat,
    palmMeshMat,
    strapDarkMat,
    pipingStitchMat,
    threadStitchMat,
    hardwareMetalMat,
    leftDotMat,
    rightDotMat,
    leftPipingMat,
    rightPipingMat,
    crossoverPipingMat,
    sweetPipingMat,
    hitFlashMat,
    leftSparkMat,
    rightSparkMat,
    goldSparkMat,
    cuffLabelMat,
    lineCoreMat,
    lineOuterMat,
    emitterMat,
    spatialOcclusionMat,
    spatialWireframeMat,
    spatialPlaneFloorMat,
    spatialPlaneWallMat,
    dispose: () => {
      envTexture.dispose();
      leatherBump.dispose();
      leatherNormal.dispose();
      leatherRough.dispose();
      strapBump.dispose();
      cuffLabelTex.dispose();
      leftDotTex.dispose();
      rightDotTex.dispose();
      allMaterials.forEach((m) => m.dispose());
    },
  };
}
