import * as THREE from 'three';
import type { SurfaceType } from '../vehicle/VehicleSpecs';
import { WORLD_MAP, type RoadSegment, type WorldCollider } from './WorldMapData';

export type { WorldCollider } from './WorldMapData';

export interface CityBuildResult {
  group: THREE.Group;
  colliders: WorldCollider[];
  worldBounds: WorldCollider;
  roadMaterial: THREE.MeshStandardMaterial;
  oceanMaterial: THREE.MeshStandardMaterial;
  buildingMaterial: THREE.MeshStandardMaterial;
  artDecoMaterial: THREE.MeshStandardMaterial;
  neonMaterials: THREE.MeshBasicMaterial[];
  lampBulbMaterial: THREE.MeshBasicMaterial;
  lightPoolMaterial: THREE.MeshBasicMaterial;
  spawnPoint: { x: number; z: number; heading: number };
  getSurfaceType: (x: number, z: number) => SurfaceType;
  update: (elapsedSec: number) => void;
  dispose: () => void;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Scales planar XZ UVs so asphalt grain & puddles have uniform world-space scale across decks & bridges. */
function scalePlanarUVs(geo: THREE.BufferGeometry, sizeX: number, sizeZ: number, tileMeters = 22): void {
  const uv = geo.getAttribute('uv');
  if (!uv) return;
  const rx = sizeX / tileMeters;
  const rz = sizeZ / tileMeters;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * rx, uv.getY(i) * rz);
  }
  uv.needsUpdate = true;
}

function createAsphaltTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  dCtx.fillStyle = '#141926';
  dCtx.fillRect(0, 0, size, size);

  // Base damp asphalt roughness (~0.42 gray)
  rCtx.fillStyle = 'rgb(112, 112, 112)';
  rCtx.fillRect(0, 0, size, size);

  const rng = createRng(1042);

  // Micro-grain mineral aggregate
  for (let i = 0; i < 6000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const shade = 16 + Math.floor(rng() * 24);
    dCtx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 12})`;
    dCtx.fillRect(x, y, 2, 2);

    const rShade = 78 + Math.floor(rng() * 68);
    rCtx.fillStyle = `rgb(${rShade}, ${rShade}, ${rShade})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  // Smooth glossy wet puddle streaks & tire-track reflection corridors (low roughness = dark in roughnessMap)
  for (let i = 0; i < 34; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const rx = 22 + rng() * 58;
    const ry = 10 + rng() * 28;
    const grad = rCtx.createRadialGradient(px, py, 2, px, py, rx);
    grad.addColorStop(0, 'rgba(14, 14, 14, 0.92)');
    grad.addColorStop(0.55, 'rgba(32, 32, 32, 0.55)');
    grad.addColorStop(1, 'rgba(110, 110, 110, 0)');
    rCtx.save();
    rCtx.translate(px, py);
    rCtx.scale(1, ry / rx);
    rCtx.translate(-px, -py);
    rCtx.fillStyle = grad;
    rCtx.beginPath();
    rCtx.arc(px, py, rx, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();

    dCtx.fillStyle = 'rgba(10, 18, 32, 0.16)';
    dCtx.beginPath();
    dCtx.ellipse(px, py, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
    dCtx.fill();
  }

  // Subtle longitudinal specular sheen bands
  const sheen = rCtx.createLinearGradient(0, 0, size, 0);
  sheen.addColorStop(0, 'rgba(20, 20, 20, 0.3)');
  sheen.addColorStop(0.25, 'rgba(85, 85, 85, 0.12)');
  sheen.addColorStop(0.5, 'rgba(16, 16, 16, 0.35)');
  sheen.addColorStop(0.75, 'rgba(85, 85, 85, 0.12)');
  sheen.addColorStop(1, 'rgba(20, 20, 20, 0.3)');
  rCtx.fillStyle = sheen;
  rCtx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  return { map, roughnessMap };
}

function createSandTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5a4950';
  ctx.fillRect(0, 0, size, size);

  const rng = createRng(5521);
  for (let i = 0; i < 2400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 74 + Math.floor(rng() * 34);
    const g = 60 + Math.floor(rng() * 26);
    const b = 64 + Math.floor(rng() * 24);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 36);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBuildingFacadeTexture(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const width = 256;
  const height = 512;

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = width;
  baseCanvas.height = height;
  const bCtx = baseCanvas.getContext('2d')!;

  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = width;
  glowCanvas.height = height;
  const gCtx = glowCanvas.getContext('2d')!;

  bCtx.fillStyle = '#111829';
  bCtx.fillRect(0, 0, width, height);

  gCtx.fillStyle = '#000000';
  gCtx.fillRect(0, 0, width, height);

  const rng = createRng(8801);
  const cols = 8;
  const rows = 24;
  const padX = 5;
  const padY = 5;
  const cellW = width / cols;
  const cellH = height / rows;
  const windowColors = ['#00f0ff', '#ff70a6', '#ffd166', '#9ee7ff', '#ff9436', '#fff0c9'];

  for (let r = 0; r < rows; r++) {
    const y = r * cellH;
    bCtx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    bCtx.fillRect(0, y, width, 2);

    const floorLitChance = 0.28 + rng() * 0.48;
    for (let c = 0; c < cols; c++) {
      const x = c * cellW;
      const wx = x + padX;
      const wy = y + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      bCtx.fillStyle = '#090e1a';
      bCtx.fillRect(wx, wy, ww, wh);

      if (rng() < floorLitChance) {
        const col = windowColors[Math.floor(rng() * windowColors.length)];
        const alpha = 0.45 + rng() * 0.55;
        bCtx.fillStyle = col;
        bCtx.globalAlpha = alpha * 0.42;
        bCtx.fillRect(wx, wy, ww, wh);
        bCtx.globalAlpha = 1;

        gCtx.fillStyle = col;
        gCtx.globalAlpha = alpha;
        gCtx.fillRect(wx, wy, ww, wh);
        gCtx.globalAlpha = 1;
      }
    }
  }

  const map = new THREE.CanvasTexture(baseCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(glowCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  return { map, emissiveMap };
}

function createArtDecoFacadeTexture(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const width = 256;
  const height = 256;

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = width;
  baseCanvas.height = height;
  const bCtx = baseCanvas.getContext('2d')!;

  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = width;
  glowCanvas.height = height;
  const gCtx = glowCanvas.getContext('2d')!;

  bCtx.fillStyle = '#dcd2e4';
  bCtx.fillRect(0, 0, width, height);
  gCtx.fillStyle = '#000000';
  gCtx.fillRect(0, 0, width, height);

  // Horizontal Art Deco architectural molding bands + pastel lobby strips
  bCtx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  for (let y = 0; y < height; y += 32) {
    bCtx.fillRect(0, y, width, 4);
  }

  const rng = createRng(4112);
  const cols = 6;
  const rows = 8;
  const cellW = width / cols;
  const cellH = height / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + 7;
      const wy = r * cellH + 7;
      const ww = cellW - 14;
      const wh = cellH - 14;

      bCtx.fillStyle = '#20263a';
      bCtx.fillRect(wx, wy, ww, wh);

      if (rng() > 0.25) {
        const warm = rng() > 0.45 ? '#ffd48a' : '#7cf6ff';
        bCtx.fillStyle = warm;
        bCtx.globalAlpha = 0.48;
        bCtx.fillRect(wx, wy, ww, wh);
        bCtx.globalAlpha = 1;

        gCtx.fillStyle = warm;
        gCtx.globalAlpha = 0.72;
        gCtx.fillRect(wx, wy, ww, wh);
        gCtx.globalAlpha = 1;
      }
    }
  }

  // Bright ground-floor hotel neon storefront band
  gCtx.fillStyle = '#ff6ec7';
  gCtx.fillRect(0, height - 22, width, 5);

  const map = new THREE.CanvasTexture(baseCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(glowCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  return { map, emissiveMap };
}

function createContainerTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d4dce6';
  ctx.fillRect(0, 0, size, size);

  // Corrugated vertical ribs
  for (let x = 0; x < size; x += 8) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(x, 0, 3, size);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(x + 3, 0, 2, size);
  }
  ctx.strokeStyle = 'rgba(10, 15, 24, 0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBillboardTexture(variant: 0 | 1 | 2): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (variant === 0) {
    // Cyan Miami Beach Silhouette Billboard
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#094366');
    g.addColorStop(0.55, '#19b6d6');
    g.addColorStop(1, '#7cf7ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#071b2d';
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(w * 0.28, h * 0.46, 26, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '900 22px system-ui, sans-serif';
    ctx.fillStyle = '#071b2d';
    ctx.fillText('VICE BAY', 112, 54);
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('OCEAN DRIVE • 24/7', 108, 78);
  } else if (variant === 1) {
    // Magenta Neon Synthwave Club Billboard
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#2c0b46');
    g.addColorStop(0.5, '#b6196d');
    g.addColorStop(1, '#ff5f8f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.48, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(15, 7, 30, 0.76)';
    ctx.fillRect(14, 74, w - 28, 36);
    ctx.font = '900 21px system-ui, sans-serif';
    ctx.fillStyle = '#00f0ff';
    ctx.fillText('STARLIGHT CLUB', 34, 99);
  } else {
    // Golden Sunset Palms Billboard
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#46155e');
    g.addColorStop(0.5, '#ff4d6d');
    g.addColorStop(1, '#ffc857');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#180d29';
    ctx.fillRect(0, h * 0.75, w, h * 0.25);
    ctx.font = '900 22px system-ui, sans-serif';
    ctx.fillStyle = '#fff5d6';
    ctx.fillText('VICE OPS', 22, 46);
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.fillStyle = '#00f0ff';
    ctx.fillText('SUNSET BOULEVARD', 22, 72);
  }

  ctx.strokeStyle = variant === 0 ? '#00f0ff' : variant === 1 ? '#ff4da6' : '#ffd166';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLightPoolTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(135, 244, 255, 0.58)');
  grad.addColorStop(0.42, 'rgba(0, 200, 255, 0.24)');
  grad.addColorStop(1, 'rgba(0, 200, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOceanTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#09203d';
  ctx.fillRect(0, 0, size, size);

  const rng = createRng(3319);
  for (let i = 0; i < 480; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 14 + rng() * 36;
    const h = 1.5 + rng() * 2;
    const pick = rng();
    ctx.fillStyle =
      pick > 0.6
        ? 'rgba(0, 240, 255, 0.09)'
        : pick > 0.25
          ? 'rgba(255, 160, 110, 0.08)'
          : 'rgba(255, 70, 145, 0.07)';
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Check if a coordinate along a road segment lies inside a perpendicular road intersection box. */
function isInCrossRoad(seg: RoadSegment, coord: number, roads: readonly RoadSegment[], pad = 16): boolean {
  for (let i = 0; i < roads.length; i++) {
    const other = roads[i];
    if (other.axis === seg.axis) continue;
    const roadMin = seg.fixedCoord - seg.halfWidth - 2;
    const roadMax = seg.fixedCoord + seg.halfWidth + 2;
    if (other.minAlong <= roadMax && other.maxAlong >= roadMin) {
      if (Math.abs(coord - other.fixedCoord) < other.halfWidth + pad * 0.25) {
        return true;
      }
    }
  }
  return false;
}

export function buildCity(): CityBuildResult {
  const group = new THREE.Group();
  const colliders: WorldCollider[] = [];
  const disposableGeometries: THREE.BufferGeometry[] = [];
  const disposableMaterials: THREE.Material[] = [];
  const disposableTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMaterials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposableTextures.push(t);
    return t;
  };

  // 1. Wide Biscayne Bay & Atlantic Ocean surrounding all landmasses
  const oceanTex = trackTex(createOceanTexture());
  const oceanGeo = trackGeo(new THREE.PlaneGeometry(4600, 4600));
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b2545,
      map: oceanTex,
      roughness: 0.14,
      metalness: 0.78,
      envMapIntensity: 1.55,
    }),
  );
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMaterial);
  oceanMesh.position.y = -1.15;
  group.add(oceanMesh);

  // 2. Drivable Wet Asphalt Decks (Mainland, Port/Docks Island, Ocean Beach Strip, Causeways & Bridges)
  const { map: asphaltMap, roughnessMap: asphaltRoughMap } = createAsphaltTextures();
  trackTex(asphaltMap);
  trackTex(asphaltRoughMap);

  const roadMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22293d,
      map: asphaltMap,
      roughnessMap: asphaltRoughMap,
      roughness: 0.24,
      metalness: 0.45,
      envMapIntensity: 1.85,
    }),
  );

  const addRoadDeck = (minX: number, maxX: number, minZ: number, maxZ: number, thickness = 1.2) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const geo = trackGeo(new THREE.BoxGeometry(w, thickness, d));
    scalePlanarUVs(geo, w, d, 22);
    const mesh = new THREE.Mesh(geo, roadMaterial);
    mesh.position.set(cx, -thickness * 0.5, cz);
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  // Mainland drivable landmass
  addRoadDeck(
    WORLD_MAP.mainlandRect.minX,
    WORLD_MAP.mainlandRect.maxX,
    WORLD_MAP.mainlandRect.minZ,
    WORLD_MAP.mainlandRect.maxZ,
    1.3,
  );
  // Mid-Bay Port / Docks Island deck
  addRoadDeck(
    WORLD_MAP.portIslandRect.minX,
    WORLD_MAP.portIslandRect.maxX,
    WORLD_MAP.portIslandRect.minZ,
    WORLD_MAP.portIslandRect.maxZ,
    1.3,
  );
  // East Ocean Beach asphalt deck
  addRoadDeck(
    WORLD_MAP.oceanBeachRect.minX,
    WORLD_MAP.oceanBeachRect.maxX,
    WORLD_MAP.oceanBeachRect.minZ,
    WORLD_MAP.oceanBeachRect.maxZ,
    1.3,
  );

  // Causeway & Port Bridge decks (aligned flush with road edges)
  for (const road of WORLD_MAP.roads) {
    if (road.kind !== 'causeway') continue;
    if (road.axis === 'x') {
      addRoadDeck(
        road.minAlong,
        road.maxAlong,
        road.fixedCoord - road.halfWidth,
        road.fixedCoord + road.halfWidth,
        0.95,
      );
    } else {
      addRoadDeck(
        road.fixedCoord - road.halfWidth,
        road.fixedCoord + road.halfWidth,
        road.minAlong,
        road.maxAlong,
        0.95,
      );
    }
  }

  // East Sandy Beachfront Shoulder (offroad surface: X >= 459)
  const sandTex = trackTex(createSandTexture());
  const beachMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x866d74,
      map: sandTex,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  const sandRect = WORLD_MAP.beachSandRect;
  const sandW = sandRect.maxX - sandRect.minX;
  const sandD = sandRect.maxZ - sandRect.minZ;
  const beachGeo = trackGeo(new THREE.BoxGeometry(sandW, 0.9, sandD));
  const beachMesh = new THREE.Mesh(beachGeo, beachMat);
  beachMesh.position.set((sandRect.minX + sandRect.maxX) * 0.5, -0.5, (sandRect.minZ + sandRect.maxZ) * 0.5);
  beachMesh.receiveShadow = true;
  group.add(beachMesh);

  // Seawall concrete base skirts under causeways & bridge piers (InstancedMesh)
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1b2336, roughness: 0.62, metalness: 0.25 }),
  );
  const pierGeo = trackGeo(new THREE.BoxGeometry(2.6, 4.5, 2.6));
  const pierPositions: Array<[number, number]> = [];
  for (const road of WORLD_MAP.roads) {
    if (road.kind !== 'causeway') continue;
    for (let along = road.minAlong + 18; along <= road.maxAlong - 18; along += 36) {
      if (road.axis === 'x') {
        pierPositions.push([along, road.fixedCoord - road.halfWidth + 1.5]);
        pierPositions.push([along, road.fixedCoord + road.halfWidth - 1.5]);
      } else {
        pierPositions.push([road.fixedCoord - road.halfWidth + 1.5, along]);
        pierPositions.push([road.fixedCoord + road.halfWidth - 1.5, along]);
      }
    }
  }
  const dummy = new THREE.Object3D();
  const pierInst = new THREE.InstancedMesh(pierGeo, concreteMat, pierPositions.length);
  pierPositions.forEach(([px, pz], idx) => {
    dummy.position.set(px, -2.9, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pierInst.setMatrixAt(idx, dummy.matrix);
  });
  pierInst.instanceMatrix.needsUpdate = true;
  group.add(pierInst);

  // Neon Materials (shared across buildings, trim, gantries, guardrails)
  const neonCyanMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x00f0ff }));
  const neonCrimsonMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff2a6d }));
  const neonAmberMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff9436 }));
  const neonVioletMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xb44cff }));
  const neonMaterials = [neonCyanMat, neonCrimsonMat, neonAmberMat, neonVioletMat];

  // 3. Bay Water Colliders + Perimeter Guardrails (InstancedMesh)
  for (const wb of WORLD_MAP.waterBarriers) {
    colliders.push(wb);
  }

  interface RailSegment {
    cx: number;
    cz: number;
    len: number;
    rotY: number;
    amber: boolean;
  }
  const railSegments: RailSegment[] = [];

  // Guardrails along every bay water edge bordering a drivable road/island
  const addRail = (x1: number, z1: number, x2: number, z2: number, amber = false) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 4) return;
    railSegments.push({
      cx: (x1 + x2) * 0.5,
      cz: (z1 + z2) * 0.5,
      len,
      rotY: Math.atan2(dx, dz),
      amber,
    });
  };

  // Causeway & Bridge Guardrails
  addRail(-110, -234.2, 325, -234.2); // North Causeway N
  addRail(-110, -205.8, 325, -205.8); // North Causeway S
  addRail(-110, -54.2, 325, -54.2); // Central Causeway N
  addRail(-110, -25.8, 92, -25.8); // Central Causeway SW
  addRail(118, -25.8, 325, -25.8); // Central Causeway SE
  addRail(-110, 305.8, 92, 305.8); // South Causeway NW
  addRail(118, 305.8, 325, 305.8); // South Causeway NE
  addRail(-110, 334.2, 325, 334.2); // South Causeway S
  addRail(91.8, -26, 91.8, 45); // North Port Bridge W
  addRail(118.2, -26, 118.2, 45); // North Port Bridge E
  addRail(91.8, 220, 91.8, 306); // South Port Bridge W
  addRail(118.2, 220, 118.2, 306); // South Port Bridge E
  addRail(215, 126.8, 325, 126.8); // East Port Pier N
  addRail(215, 153.2, 325, 153.2); // East Port Pier S

  // Port Island perimeter seawall guardrails
  addRail(14.8, 45, 14.8, 220, true);
  addRail(15, 44.8, 92, 44.8, true);
  addRail(118, 44.8, 215, 44.8, true);
  addRail(215.2, 45, 215.2, 127, true);
  addRail(215.2, 153, 215.2, 220, true);
  addRail(15, 220.2, 92, 220.2, true);
  addRail(118, 220.2, 215, 220.2, true);

  // Mainland & Ocean Beach Bayfront seawalls + Outer World Perimeter Guardrails
  addRail(-109.8, -376, -109.8, -234);
  addRail(-109.8, -206, -109.8, -54);
  addRail(-109.8, -26, -109.8, 306);
  addRail(324.8, -376, 324.8, -234);
  addRail(324.8, -206, 324.8, -54);
  addRail(324.8, -26, 324.8, 127);
  addRail(324.8, 153, 324.8, 306);

  const wb = WORLD_MAP.worldBounds;
  addRail(wb.minX, wb.minZ, wb.maxX, wb.minZ);
  addRail(wb.minX, wb.maxZ, wb.maxX, wb.maxZ, true);
  addRail(wb.minX, wb.minZ, wb.minX, wb.maxZ);
  addRail(wb.maxX, wb.minZ, wb.maxX, wb.maxZ, true);

  const railBeamGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.34, 1));
  const railMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7d8fa8, roughness: 0.32, metalness: 0.78 }),
  );
  const railReflectGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.1, 1));
  const railPostGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.92, 0.18));

  const railBeamInst = new THREE.InstancedMesh(railBeamGeo, railMat, railSegments.length);
  const cyanRailSegs = railSegments.filter((r) => !r.amber);
  const amberRailSegs = railSegments.filter((r) => r.amber);
  const railReflectCyan = new THREE.InstancedMesh(railReflectGeo, neonCyanMat, Math.max(1, cyanRailSegs.length));
  const railReflectAmber = new THREE.InstancedMesh(railReflectGeo, neonAmberMat, Math.max(1, amberRailSegs.length));

  const postPositions: Array<{ x: number; z: number; rotY: number }> = [];
  let rcIdx = 0;
  let raIdx = 0;
  railSegments.forEach((seg, idx) => {
    dummy.position.set(seg.cx, 0.68, seg.cz);
    dummy.rotation.set(0, seg.rotY, 0);
    dummy.scale.set(1, 1, seg.len);
    dummy.updateMatrix();
    railBeamInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(seg.cx, 0.88, seg.cz);
    dummy.updateMatrix();
    if (seg.amber) {
      railReflectAmber.setMatrixAt(raIdx++, dummy.matrix);
    } else {
      railReflectCyan.setMatrixAt(rcIdx++, dummy.matrix);
    }

    const dirX = Math.sin(seg.rotY);
    const dirZ = Math.cos(seg.rotY);
    const count = Math.max(2, Math.floor(seg.len / 12));
    for (let k = 0; k <= count; k++) {
      const t = (k / count - 0.5) * seg.len;
      postPositions.push({ x: seg.cx + dirX * t, z: seg.cz + dirZ * t, rotY: seg.rotY });
    }
  });
  railBeamInst.instanceMatrix.needsUpdate = true;
  railReflectCyan.instanceMatrix.needsUpdate = true;
  railReflectAmber.instanceMatrix.needsUpdate = true;

  const railPostInst = new THREE.InstancedMesh(railPostGeo, concreteMat, postPositions.length);
  postPositions.forEach((p, idx) => {
    dummy.position.set(p.x, 0.45, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    railPostInst.setMatrixAt(idx, dummy.matrix);
  });
  railPostInst.instanceMatrix.needsUpdate = true;
  group.add(railBeamInst, railReflectCyan, railReflectAmber, railPostInst);

  // 4. Instanced Road Markings (dashed white lane lines + double golden-pink centerlines)
  const dashMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xcbe4ff }));
  const doubleCenterMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffb347 }));
  const dashGeo = trackGeo(new THREE.PlaneGeometry(0.28, 6.2));
  dashGeo.rotateX(-Math.PI / 2);

  const dashTransforms: Array<{ x: number; z: number; rotY: number }> = [];
  const centerTransforms: Array<{ x: number; z: number; rotY: number }> = [];

  for (const road of WORLD_MAP.roads) {
    const laneOffset = road.halfWidth >= 14 ? 4.8 : road.halfWidth >= 13 ? 4.2 : 3.5;
    const rotY = road.axis === 'z' ? 0 : Math.PI / 2;
    for (let along = road.minAlong + 10; along <= road.maxAlong - 10; along += 14) {
      if (isInCrossRoad(road, along, WORLD_MAP.roads, 14)) continue;
      if (road.axis === 'z') {
        dashTransforms.push({ x: road.fixedCoord - laneOffset, z: along, rotY });
        dashTransforms.push({ x: road.fixedCoord + laneOffset, z: along, rotY });
        centerTransforms.push({ x: road.fixedCoord - 0.3, z: along, rotY });
        centerTransforms.push({ x: road.fixedCoord + 0.3, z: along, rotY });
      } else {
        dashTransforms.push({ x: along, z: road.fixedCoord - laneOffset, rotY });
        dashTransforms.push({ x: along, z: road.fixedCoord + laneOffset, rotY });
        centerTransforms.push({ x: along, z: road.fixedCoord - 0.3, rotY });
        centerTransforms.push({ x: along, z: road.fixedCoord + 0.3, rotY });
      }
    }
  }

  const dashInst = new THREE.InstancedMesh(dashGeo, dashMat, dashTransforms.length);
  dashTransforms.forEach((t, idx) => {
    dummy.position.set(t.x, 0.025, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    dashInst.setMatrixAt(idx, dummy.matrix);
  });
  dashInst.instanceMatrix.needsUpdate = true;

  const centerLineInst = new THREE.InstancedMesh(dashGeo, doubleCenterMat, centerTransforms.length);
  centerTransforms.forEach((t, idx) => {
    dummy.position.set(t.x, 0.026, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.set(0.72, 1, 1.55);
    dummy.updateMatrix();
    centerLineInst.setMatrixAt(idx, dummy.matrix);
  });
  centerLineInst.instanceMatrix.needsUpdate = true;
  group.add(dashInst, centerLineInst);

  // 5. City Blocks, Neon-Outlined Skyscrapers, Art Deco Pastel Strip & Port Container Yard
  const sidewalkGeo = trackGeo(new THREE.BoxGeometry(1, 0.44, 1));
  const sidewalkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1a2236, roughness: 0.72, metalness: 0.18 }),
  );
  const sidewalkInst = new THREE.InstancedMesh(sidewalkGeo, sidewalkMat, WORLD_MAP.blocks.length);

  const rng = createRng(2086);

  interface BoxBuildingSpec {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    neonIdx: number;
    tint: number;
    hasCornerNeon: boolean;
  }

  const skyscraperSpecs: BoxBuildingSpec[] = [];
  const artDecoSpecs: BoxBuildingSpec[] = [];
  const containerSpecs: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; color: number }> = [];
  const cranePositions: Array<{ x: number; z: number; rotY: number }> = [];

  const mainlandTints = [0xc9daff, 0xffdcee, 0xd4f6ff, 0xe7d9ff];
  const artDecoTints = [0xffa6c9, 0x7ef0df, 0xffd39a, 0xdcb8ff, 0xfff0e6];
  const cargoColors = [0xd65a31, 0x1e6f8c, 0xc7385c, 0x2c4b78, 0xd99b26];

  WORLD_MAP.blocks.forEach((blk, bIdx) => {
    const bw = blk.maxX - blk.minX;
    const bd = blk.maxZ - blk.minZ;
    const bx = (blk.minX + blk.maxX) * 0.5;
    const bz = (blk.minZ + blk.maxZ) * 0.5;

    dummy.position.set(bx, 0.22, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(bw, 1, bd);
    dummy.updateMatrix();
    sidewalkInst.setMatrixAt(bIdx, dummy.matrix);

    colliders.push({
      minX: blk.minX - 0.3,
      maxX: blk.maxX + 0.3,
      minZ: blk.minZ - 0.3,
      maxZ: blk.maxZ + 0.3,
      kind: blk.district === 'port_yard' ? 'container' : 'building',
    });

    if (blk.district === 'port_yard') {
      // Populate shipping container stacks & gantry cranes
      const cols = bw > 52 ? 3 : 2;
      const rows = bd > 40 ? 2 : 1;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const cx = blk.minX + ((c + 0.5) / cols) * bw;
          const cz = blk.minZ + ((r + 0.5) / rows) * bd;
          const stackHeight = 1 + Math.floor(rng() * 3);
          for (let s = 0; s < stackHeight; s++) {
            containerSpecs.push({
              x: cx + (rng() - 0.5) * 1.4,
              y: 0.44 + 1.4 + s * 2.85,
              z: cz + (rng() - 0.5) * 1.4,
              w: 12.2,
              h: 2.8,
              d: 4.8,
              color: cargoColors[Math.floor(rng() * cargoColors.length)],
            });
          }
        }
      }
      if (bIdx % 2 === 0) {
        cranePositions.push({ x: bx, z: blk.minZ + 6, rotY: 0 });
      }
      return;
    }

    if (blk.district === 'art_deco') {
      // Pastel Art Deco beachfront hotels along Ocean Drive
      const subRows = 3;
      for (let sr = 0; sr < subRows; sr++) {
        const tz = blk.minZ + ((sr + 0.5) / subRows) * bd;
        const w = Math.min(bw - 12, 34 + rng() * 20);
        const d = Math.min(bd / subRows - 8, 28 + rng() * 14);
        const h = 15 + rng() * 24;
        const neonIdx = sr % 2 === 0 ? 1 : 0; // Pink & cyan neon accents
        artDecoSpecs.push({
          x: bx + (rng() - 0.5) * 8,
          z: tz,
          w,
          h,
          d,
          neonIdx,
          tint: artDecoTints[Math.floor(rng() * artDecoTints.length)],
          hasCornerNeon: true,
        });
        // Stepped Art Deco crown penthouse
        artDecoSpecs.push({
          x: bx,
          z: tz,
          w: w * 0.55,
          h: h + 6 + rng() * 8,
          d: d * 0.55,
          neonIdx: (neonIdx + 2) % neonMaterials.length,
          tint: 0xffeef8,
          hasCornerNeon: false,
        });
      }
      return;
    }

    // Mainland Downtown / Midtown / Patrol District towers
    const subX = [-bw * 0.24, bw * 0.24];
    const subZ = [-bd * 0.28, bd * 0.28];
    for (const ox of subX) {
      for (const oz of subZ) {
        const w = Math.min(bw * 0.42, 26 + rng() * 16);
        const d = Math.min(bd * 0.4, 30 + rng() * 18);
        const h =
          blk.district === 'downtown'
            ? 74 + rng() * 88
            : blk.district === 'midtown'
              ? 36 + rng() * 54
              : 24 + rng() * 44;

        const neonIdx = Math.floor(rng() * neonMaterials.length);
        const px = bx + ox + (rng() - 0.5) * 5;
        const pz = bz + oz + (rng() - 0.5) * 5;
        skyscraperSpecs.push({
          x: px,
          z: pz,
          w,
          h,
          d,
          neonIdx,
          tint: mainlandTints[Math.floor(rng() * mainlandTints.length)],
          hasCornerNeon: blk.district === 'downtown' || h > 52,
        });

        // Stepped crown tower
        if (h > 64 && rng() > 0.3) {
          skyscraperSpecs.push({
            x: px,
            z: pz,
            w: w * 0.54,
            h: h + 16 + rng() * 24,
            d: d * 0.54,
            neonIdx: (neonIdx + 1) % neonMaterials.length,
            tint: mainlandTints[Math.floor(rng() * mainlandTints.length)],
            hasCornerNeon: blk.district === 'downtown',
          });
        }
      }
    }
  });

  sidewalkInst.instanceMatrix.needsUpdate = true;
  group.add(sidewalkInst);

  // Mainland Neon Skyscrapers
  const { map: facadeMap, emissiveMap: facadeGlow } = createBuildingFacadeTexture();
  trackTex(facadeMap);
  trackTex(facadeGlow);

  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const buildingMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x24304c,
      map: facadeMap,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: facadeGlow,
      emissiveIntensity: 0.95,
      roughness: 0.42,
      metalness: 0.42,
    }),
  );

  const buildingInst = new THREE.InstancedMesh(unitBoxGeo, buildingMaterial, skyscraperSpecs.length);
  const tmpColor = new THREE.Color();
  skyscraperSpecs.forEach((b, idx) => {
    dummy.position.set(b.x, b.h * 0.5 + 0.44, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    buildingInst.setMatrixAt(idx, dummy.matrix);
    tmpColor.setHex(b.tint);
    buildingInst.setColorAt(idx, tmpColor);
  });
  buildingInst.instanceMatrix.needsUpdate = true;
  if (buildingInst.instanceColor) buildingInst.instanceColor.needsUpdate = true;
  group.add(buildingInst);

  // Art Deco Pastel Ocean Drive Hotels
  const { map: decoMap, emissiveMap: decoGlow } = createArtDecoFacadeTexture();
  trackTex(decoMap);
  trackTex(decoGlow);
  const artDecoMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: decoMap,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: decoGlow,
      emissiveIntensity: 0.85,
      roughness: 0.55,
      metalness: 0.16,
    }),
  );
  const artDecoInst = new THREE.InstancedMesh(unitBoxGeo, artDecoMaterial, artDecoSpecs.length);
  artDecoSpecs.forEach((b, idx) => {
    dummy.position.set(b.x, b.h * 0.5 + 0.44, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    artDecoInst.setMatrixAt(idx, dummy.matrix);
    tmpColor.setHex(b.tint);
    artDecoInst.setColorAt(idx, tmpColor);
  });
  artDecoInst.instanceMatrix.needsUpdate = true;
  if (artDecoInst.instanceColor) artDecoInst.instanceColor.needsUpdate = true;
  group.add(artDecoInst);

  // Glowing Neon Rooflines & Vertical Skyscraper Corner Edge Glows (4 InstancedMeshes = 4 draw calls!)
  const allNeoned = [...skyscraperSpecs, ...artDecoSpecs];
  neonMaterials.forEach((mat, matIdx) => {
    const matching = allNeoned.filter((b) => b.neonIdx === matIdx);
    if (matching.length === 0) return;

    const pieces: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
    for (const b of matching) {
      // Rooftop neon trim band
      pieces.push({
        x: b.x,
        y: b.h + 0.72,
        z: b.z,
        sx: b.w + 0.65,
        sy: 0.8,
        sz: b.d + 0.65,
      });
      // Vertical neon corner outlines for Downtown skyscrapers (matches driving reference!)
      if (b.hasCornerNeon) {
        const hw = b.w * 0.5 + 0.18;
        const hd = b.d * 0.5 + 0.18;
        const edgeThick = 0.52;
        const cy = b.h * 0.5 + 0.44;
        pieces.push({ x: b.x - hw, y: cy, z: b.z - hd, sx: edgeThick, sy: b.h, sz: edgeThick });
        pieces.push({ x: b.x + hw, y: cy, z: b.z - hd, sx: edgeThick, sy: b.h, sz: edgeThick });
        pieces.push({ x: b.x - hw, y: cy, z: b.z + hd, sx: edgeThick, sy: b.h, sz: edgeThick });
        pieces.push({ x: b.x + hw, y: cy, z: b.z + hd, sx: edgeThick, sy: b.h, sz: edgeThick });
      }
    }

    const neonInst = new THREE.InstancedMesh(unitBoxGeo, mat, pieces.length);
    pieces.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      neonInst.setMatrixAt(idx, dummy.matrix);
    });
    neonInst.instanceMatrix.needsUpdate = true;
    group.add(neonInst);
  });

  // Port Island Shipping Containers & Harbor Cranes (InstancedMesh)
  if (containerSpecs.length > 0) {
    const containerTex = trackTex(createContainerTexture());
    const containerMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: containerTex,
        roughness: 0.55,
        metalness: 0.42,
      }),
    );
    const containerInst = new THREE.InstancedMesh(unitBoxGeo, containerMat, containerSpecs.length);
    containerSpecs.forEach((c, idx) => {
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(c.w, c.h, c.d);
      dummy.updateMatrix();
      containerInst.setMatrixAt(idx, dummy.matrix);
      tmpColor.setHex(c.color);
      containerInst.setColorAt(idx, tmpColor);
    });
    containerInst.instanceMatrix.needsUpdate = true;
    if (containerInst.instanceColor) containerInst.instanceColor.needsUpdate = true;
    group.add(containerInst);
  }

  if (cranePositions.length > 0) {
    const craneMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xde6b2c, roughness: 0.45, metalness: 0.6 }),
    );
    const craneParts: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
    for (const cp of cranePositions) {
      craneParts.push({ x: cp.x - 10, y: 14, z: cp.z, sx: 1.6, sy: 28, sz: 1.6 });
      craneParts.push({ x: cp.x + 10, y: 14, z: cp.z, sx: 1.6, sy: 28, sz: 1.6 });
      craneParts.push({ x: cp.x, y: 26, z: cp.z, sx: 24, sy: 2.2, sz: 44 });
    }
    const craneInst = new THREE.InstancedMesh(unitBoxGeo, craneMat, craneParts.length);
    craneParts.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      craneInst.setMatrixAt(idx, dummy.matrix);
    });
    craneInst.instanceMatrix.needsUpdate = true;
    group.add(craneInst);
  }

  // 6. Street Lamps + Wet-Road Light Pools (InstancedMesh)
  const lampPositions: Array<{ x: number; z: number; armDirX: number; armDirZ: number }> = [];
  for (const blk of WORLD_MAP.blocks) {
    if (blk.district === 'port_yard') continue;
    const bx = (blk.minX + blk.maxX) * 0.5;
    const bz = (blk.minZ + blk.maxZ) * 0.5;
    lampPositions.push({ x: bx, z: blk.minZ + 1.5, armDirX: 0, armDirZ: -1 });
    lampPositions.push({ x: bx, z: blk.maxZ - 1.5, armDirX: 0, armDirZ: 1 });
    lampPositions.push({ x: blk.minX + 1.5, z: bz, armDirX: -1, armDirZ: 0 });
    lampPositions.push({ x: blk.maxX - 1.5, z: bz, armDirX: 1, armDirZ: 0 });
  }
  // Causeway & Ocean Drive lamps
  for (const road of WORLD_MAP.roads) {
    if (road.kind !== 'causeway' && road.kind !== 'beach_drive') continue;
    for (let along = road.minAlong + 24; along <= road.maxAlong - 24; along += 48) {
      if (isInCrossRoad(road, along, WORLD_MAP.roads, 14)) continue;
      if (road.axis === 'x') {
        lampPositions.push({ x: along, z: road.fixedCoord - road.halfWidth - 0.6, armDirX: 0, armDirZ: 1 });
      } else {
        lampPositions.push({ x: road.fixedCoord + road.halfWidth + 0.6, z: along, armDirX: -1, armDirZ: 0 });
      }
    }
  }

  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x263147, roughness: 0.4, metalness: 0.72 }),
  );
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.2, 9.2, 6));
  const armGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.16, 2.8));
  const lampBulbGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.14, 1.35));
  const lampBulbMaterial = trackMat(new THREE.MeshBasicMaterial({ color: 0x9cf8ff }));
  const lightPoolTex = trackTex(createLightPoolTexture());
  const lightPoolGeo = trackGeo(new THREE.PlaneGeometry(18, 18));
  lightPoolGeo.rotateX(-Math.PI / 2);
  const lightPoolMaterial = trackMat(
    new THREE.MeshBasicMaterial({
      map: lightPoolTex,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, lampPositions.length);
  const bulbInst = new THREE.InstancedMesh(lampBulbGeo, lampBulbMaterial, lampPositions.length);
  const poolInst = new THREE.InstancedMesh(lightPoolGeo, lightPoolMaterial, lampPositions.length);

  lampPositions.forEach((lp, idx) => {
    const rotY = Math.atan2(lp.armDirX, lp.armDirZ);

    dummy.position.set(lp.x, 4.6, lp.z);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(lp.x + lp.armDirX * 1.25, 9.15, lp.z + lp.armDirZ * 1.25);
    dummy.updateMatrix();
    armInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(lp.x + lp.armDirX * 2.25, 9.04, lp.z + lp.armDirZ * 2.25);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(lp.x + lp.armDirX * 4.5, 0.032, lp.z + lp.armDirZ * 4.5);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    poolInst.setMatrixAt(idx, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  armInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  poolInst.instanceMatrix.needsUpdate = true;
  group.add(poleInst, armInst, bulbInst, poolInst);

  // 7. Stylized Multi-Frond Coastal Palm Trees along Causeways, Bayside & Ocean Beach (InstancedMesh)
  const palmPositions: Array<{ x: number; z: number; scale: number; rotY: number }> = [];

  // Palms lining East Ocean Beach promenade edge & outer seawall (keeping sand strip X=[464, 508] wide open)
  for (let z = -350; z <= 320; z += 26) {
    palmPositions.push({ x: 460.5 + (rng() - 0.5) * 1.2, z, scale: 0.92 + rng() * 0.42, rotY: rng() * Math.PI * 2 });
    palmPositions.push({ x: 513 + (rng() - 0.5) * 1.4, z: z + 13, scale: 0.88 + rng() * 0.36, rotY: rng() * Math.PI * 2 });
    if (Math.abs(z - -220) > 20 && Math.abs(z - -40) > 20 && Math.abs(z - 140) > 20) {
      palmPositions.push({ x: -107, z, scale: 0.85 + rng() * 0.35, rotY: rng() * Math.PI * 2 });
    }
  }
  // Palms along North, Central & South Causeway outer shoulders (outside guardrails!)
  for (let x = -92; x <= 308; x += 28) {
    // North Causeway palms
    palmPositions.push({ x, z: -236.2, scale: 0.85 + rng() * 0.35, rotY: rng() * Math.PI * 2 });
    palmPositions.push({ x: x + 10, z: -203.8, scale: 0.85 + rng() * 0.35, rotY: rng() * Math.PI * 2 });
    // Central Causeway palms (both sides, skipping North Port Bridge junction X=[88, 122])
    palmPositions.push({ x, z: -56.4, scale: 0.9 + rng() * 0.38, rotY: rng() * Math.PI * 2 });
    if (x < 86 || x > 124) {
      palmPositions.push({ x: x + 8, z: -23.6, scale: 0.9 + rng() * 0.38, rotY: rng() * Math.PI * 2 });
    }
    // South Causeway palms
    palmPositions.push({ x, z: 336.4, scale: 0.85 + rng() * 0.35, rotY: rng() * Math.PI * 2 });
  }

  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.38, 11.2, 6));
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x352534, roughness: 0.85, metalness: 0.05 }),
  );
  // Individual arched palm frond blade geometry
  const frondBladeGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.08, 4.4));
  frondBladeGeo.translate(0, 0, 2.2);
  const frondMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x154a46, roughness: 0.68, metalness: 0.1 }),
  );

  const FRONDS_PER_PALM = 6;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPositions.length);
  const frondInst = new THREE.InstancedMesh(
    frondBladeGeo,
    frondMat,
    palmPositions.length * FRONDS_PER_PALM,
  );

  palmPositions.forEach((p, idx) => {
    const h = 11.2 * p.scale;
    const tiltX = 0.08;
    const tiltZ = 0.05;
    dummy.position.set(p.x, h * 0.46 - 0.3, p.z);
    dummy.rotation.set(tiltX, p.rotY, tiltZ);
    dummy.scale.set(p.scale, p.scale, p.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);

    const crownX = p.x + Math.sin(tiltZ) * h * 0.45;
    const crownY = h - 0.35;
    const crownZ = p.z + Math.sin(tiltX) * h * 0.45;

    for (let f = 0; f < FRONDS_PER_PALM; f++) {
      const yaw = p.rotY + (f / FRONDS_PER_PALM) * Math.PI * 2;
      dummy.position.set(crownX, crownY, crownZ);
      dummy.rotation.set(0.28 + (f % 2) * 0.14, yaw, 0, 'YXZ');
      dummy.scale.set(p.scale, p.scale, p.scale * (0.9 + (f % 2) * 0.2));
      dummy.updateMatrix();
      frondInst.setMatrixAt(idx * FRONDS_PER_PALM + f, dummy.matrix);
    }
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  frondInst.instanceMatrix.needsUpdate = true;
  group.add(trunkInst, frondInst);

  // 8. Glowing Roadside Synthwave Billboards along Causeways & Ocean Drive
  const billboardLocations: Array<{ x: number; z: number; rotY: number; variant: 0 | 1 | 2 }> = [
    { x: 145, z: -20.0, rotY: Math.PI / 2, variant: 0 },
    { x: 45, z: -20.0, rotY: Math.PI / 2, variant: 1 },
    { x: -35, z: -60.0, rotY: Math.PI / 2, variant: 2 },
    { x: 245, z: -60.0, rotY: Math.PI / 2, variant: 0 },
    { x: 120, z: -240.0, rotY: Math.PI / 2, variant: 1 },
    { x: 461, z: -130, rotY: 0, variant: 2 },
    { x: 461, z: 60, rotY: 0, variant: 0 },
  ];

  const bbPoleGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 7.2, 6));
  const bbFrameGeo = trackGeo(new THREE.BoxGeometry(9.6, 5.2, 0.42));
  const bbFaceGeo = trackGeo(new THREE.PlaneGeometry(9.0, 4.6));
  const bbPoleInst = new THREE.InstancedMesh(bbPoleGeo, poleMat, billboardLocations.length * 2);
  const bbFrameInst = new THREE.InstancedMesh(bbFrameGeo, concreteMat, billboardLocations.length);

  const bbFaceMats = [0, 1, 2].map((v) => {
    const tex = trackTex(createBillboardTexture(v as 0 | 1 | 2));
    return trackMat(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  });

  billboardLocations.forEach((bb, idx) => {
    const rightX = Math.cos(bb.rotY);
    const rightZ = -Math.sin(bb.rotY);
    for (let s = -1; s <= 1; s += 2) {
      dummy.position.set(bb.x + rightX * 2.4 * s, 3.6, bb.z + rightZ * 2.4 * s);
      dummy.rotation.set(0, bb.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bbPoleInst.setMatrixAt(idx * 2 + (s === -1 ? 0 : 1), dummy.matrix);
    }

    dummy.position.set(bb.x, 8.6, bb.z);
    dummy.rotation.set(0, bb.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bbFrameInst.setMatrixAt(idx, dummy.matrix);

    const faceMesh = new THREE.Mesh(bbFaceGeo, bbFaceMats[bb.variant]);
    faceMesh.position.set(bb.x, 8.6, bb.z);
    faceMesh.rotation.y = bb.rotY;
    // Offset slightly on both front & back so billboards glow cleanly from either direction
    const fwdX = Math.sin(bb.rotY) * 0.24;
    const fwdZ = Math.cos(bb.rotY) * 0.24;
    faceMesh.position.x += fwdX;
    faceMesh.position.z += fwdZ;
    group.add(faceMesh);

    const backFace = new THREE.Mesh(bbFaceGeo, bbFaceMats[bb.variant]);
    backFace.position.set(bb.x - fwdX, 8.6, bb.z - fwdZ);
    backFace.rotation.y = bb.rotY + Math.PI;
    group.add(backFace);
  });
  bbPoleInst.instanceMatrix.needsUpdate = true;
  bbFrameInst.instanceMatrix.needsUpdate = true;
  group.add(bbPoleInst, bbFrameInst);

  // 9. Beyond-the-Barriers Horizon: Distant Low-Poly Neon Skyline Silhouettes & Southern Islands
  const horizonBuildings: Array<{ x: number; z: number; w: number; h: number; d: number; neonIdx: number }> = [];
  for (let i = 0; i < 64; i++) {
    const side = i % 3;
    let hx = 0;
    let hz = 0;
    if (side === 0) {
      // Far West distant metropolis
      hx = -660 - rng() * 340;
      hz = -680 + rng() * 1360;
    } else if (side === 1) {
      // Far North bay horizon towers
      hx = -620 + rng() * 1240;
      hz = -580 - rng() * 320;
    } else {
      // Far South / Mainland South skyline
      hx = -620 + rng() * 520;
      hz = 520 + rng() * 340;
    }
    horizonBuildings.push({
      x: hx,
      z: hz,
      w: 28 + rng() * 38,
      h: 40 + rng() * 115,
      d: 28 + rng() * 38,
      neonIdx: i % neonMaterials.length,
    });
  }

  const horizonMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x10172b, roughness: 0.78, metalness: 0.2 }),
  );
  const horizonInst = new THREE.InstancedMesh(unitBoxGeo, horizonMat, horizonBuildings.length);
  const horizonGlowCyan = new THREE.InstancedMesh(
    unitBoxGeo,
    neonCyanMat,
    Math.ceil(horizonBuildings.length / 2),
  );
  const horizonGlowMagenta = new THREE.InstancedMesh(
    unitBoxGeo,
    neonCrimsonMat,
    Math.floor(horizonBuildings.length / 2),
  );
  let hcIdx = 0;
  let hmIdx = 0;
  horizonBuildings.forEach((hb, idx) => {
    dummy.position.set(hb.x, hb.h * 0.5 - 1.2, hb.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(hb.w, hb.h, hb.d);
    dummy.updateMatrix();
    horizonInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(hb.x, hb.h - 0.8, hb.z);
    dummy.scale.set(hb.w + 0.8, 1.1, hb.d + 0.8);
    dummy.updateMatrix();
    if (idx % 2 === 0 && hcIdx < horizonGlowCyan.count) {
      horizonGlowCyan.setMatrixAt(hcIdx++, dummy.matrix);
    } else if (hmIdx < horizonGlowMagenta.count) {
      horizonGlowMagenta.setMatrixAt(hmIdx++, dummy.matrix);
    }
  });
  horizonInst.instanceMatrix.needsUpdate = true;
  horizonGlowCyan.instanceMatrix.needsUpdate = true;
  horizonGlowMagenta.instanceMatrix.needsUpdate = true;
  group.add(horizonInst, horizonGlowCyan, horizonGlowMagenta);

  // Decorative Southern Bay Islands beyond South Causeway
  const islandMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1b273a, roughness: 0.86, metalness: 0.08 }),
  );
  for (const isl of WORLD_MAP.decorativeIslands) {
    const shape = new THREE.Shape();
    isl.points.forEach(([px, pz], idx) => {
      if (idx === 0) shape.moveTo(px, -pz);
      else shape.lineTo(px, -pz);
    });
    shape.closePath();
    const islGeo = trackGeo(new THREE.ExtrudeGeometry(shape, { depth: isl.elevation, bevelEnabled: false }));
    islGeo.rotateX(-Math.PI / 2);
    const islMesh = new THREE.Mesh(islGeo, islandMat);
    islMesh.position.y = -1.1;
    group.add(islMesh);
  }

  return {
    group,
    colliders,
    worldBounds: WORLD_MAP.worldBounds,
    roadMaterial,
    oceanMaterial,
    buildingMaterial,
    artDecoMaterial,
    neonMaterials,
    lampBulbMaterial,
    lightPoolMaterial,
    spawnPoint: WORLD_MAP.freeCruiseSpawn,
    getSurfaceType: (x: number, _z: number): SurfaceType => {
      return x >= WORLD_MAP.beachSandRect.minX ? 'offroad' : 'asphalt';
    },
    update: (elapsedSec: number) => {
      oceanTex.offset.x = (elapsedSec * 0.015) % 1;
      oceanTex.offset.y = (elapsedSec * 0.01) % 1;
    },
    dispose: () => {
      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      disposableTextures.forEach((t) => t.dispose());
    },
  };
}
