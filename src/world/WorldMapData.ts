export type ColliderKind = 'building' | 'container' | 'guardrail';

export interface WorldCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind?: ColliderKind;
}

export interface RectArea {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type RoadKind = 'arterial' | 'causeway' | 'street' | 'port' | 'beach_drive';

export interface RoadSegment {
  id: string;
  axis: 'x' | 'z';
  fixedCoord: number;
  minAlong: number;
  maxAlong: number;
  halfWidth: number;
  kind: RoadKind;
  hasTraffic?: boolean;
  hasPatrol?: boolean;
}

export type DistrictKind = 'downtown' | 'midtown' | 'patrol_west' | 'art_deco' | 'port_yard';

export interface CityBlockDef {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  district: DistrictKind;
}

export interface PatrolDistrictPoly {
  id: string;
  label: string;
  points: Array<[number, number]>;
}

export interface ContractNodeDef {
  x: number;
  z: number;
  district: string;
  role: 'target' | 'extract' | 'both';
  offroad?: boolean;
}

export interface RoadblockSpot {
  x: number;
  z: number;
  axis: 'x' | 'z';
  side: number;
}

export interface WorldMapData {
  worldBounds: WorldCollider;
  mainlandRect: RectArea;
  portIslandRect: RectArea;
  oceanBeachRect: RectArea;
  beachSandRect: RectArea;
  bayWaterRect: RectArea;
  waterBarriers: WorldCollider[];
  roads: RoadSegment[];
  blocks: CityBlockDef[];
  patrolPolygons: PatrolDistrictPoly[];
  decorativeIslands: Array<{ points: Array<[number, number]>; elevation: number }>;
  contractNodes: ContractNodeDef[];
  roadblockSpots: RoadblockSpot[];
  freeCruiseSpawn: { x: number; z: number; heading: number };
  contractSpawn: { x: number; z: number; heading: number };
}

const WORLD_BOUNDS: WorldCollider = {
  minX: -516,
  maxX: 518,
  minZ: -376,
  maxZ: 338,
};

const MAINLAND_RECT: RectArea = {
  minX: -516,
  maxX: -110,
  minZ: -376,
  maxZ: 338,
};

const PORT_ISLAND_RECT: RectArea = {
  minX: 15,
  maxX: 215,
  minZ: 45,
  maxZ: 220,
};

const OCEAN_BEACH_RECT: RectArea = {
  minX: 325,
  maxX: 459,
  minZ: -376,
  maxZ: 338,
};

const BEACH_SAND_RECT: RectArea = {
  minX: 459,
  maxX: 518,
  minZ: -376,
  maxZ: 338,
};

const BAY_WATER_RECT: RectArea = {
  minX: -110,
  maxX: 325,
  minZ: -376,
  maxZ: 338,
};

/**
 * 10 exact bay water barrier colliders enclosing every navigable bridge & island coastline
 * so neither player cars nor AI interceptors can ever fall into open bay water.
 */
const WATER_BARRIERS: WorldCollider[] = [
  { minX: -110, maxX: 325, minZ: -376, maxZ: -234, kind: 'guardrail' }, // Far North Bay
  { minX: -110, maxX: 325, minZ: -206, maxZ: -54, kind: 'guardrail' }, // North-Central Bay
  { minX: -110, maxX: 15, minZ: -26, maxZ: 306, kind: 'guardrail' }, // West Bay
  { minX: 15, maxX: 92, minZ: -26, maxZ: 45, kind: 'guardrail' }, // NW Port Pocket
  { minX: 118, maxX: 325, minZ: -26, maxZ: 45, kind: 'guardrail' }, // NE Port Pocket
  { minX: 215, maxX: 325, minZ: 45, maxZ: 127, kind: 'guardrail' }, // East-North Port Channel
  { minX: 215, maxX: 325, minZ: 153, maxZ: 306, kind: 'guardrail' }, // East-South Port Channel
  { minX: 15, maxX: 92, minZ: 220, maxZ: 306, kind: 'guardrail' }, // SW Port Pocket
  { minX: 118, maxX: 215, minZ: 220, maxZ: 306, kind: 'guardrail' }, // SE Port Pocket
  { minX: -110, maxX: 325, minZ: 334, maxZ: 338, kind: 'guardrail' }, // Far South Rim
];

const ROADS: RoadSegment[] = [
  // West Mainland N-S Avenues
  {
    id: 'west_outer',
    axis: 'z',
    fixedCoord: -500,
    minAlong: -373,
    maxAlong: 334,
    halfWidth: 13,
    kind: 'street',
    hasTraffic: true,
    hasPatrol: true,
  },
  {
    id: 'west_mid',
    axis: 'z',
    fixedCoord: -380,
    minAlong: -373,
    maxAlong: 334,
    halfWidth: 13,
    kind: 'arterial',
    hasTraffic: true,
    hasPatrol: true,
  },
  {
    id: 'downtown_central',
    axis: 'z',
    fixedCoord: -250,
    minAlong: -373,
    maxAlong: 334,
    halfWidth: 13,
    kind: 'arterial',
    hasTraffic: true,
    hasPatrol: true,
  },
  {
    id: 'bayside_blvd',
    axis: 'z',
    fixedCoord: -125,
    minAlong: -373,
    maxAlong: 334,
    halfWidth: 13,
    kind: 'arterial',
    hasTraffic: true,
    hasPatrol: true,
  },

  // West Mainland E-W Avenues
  {
    id: 'mainland_north_rim',
    axis: 'x',
    fixedCoord: -360,
    minAlong: -513,
    maxAlong: -112,
    halfWidth: 13,
    kind: 'street',
    hasTraffic: true,
  },
  {
    id: 'mainland_north_approach',
    axis: 'x',
    fixedCoord: -220,
    minAlong: -513,
    maxAlong: -110,
    halfWidth: 14,
    kind: 'arterial',
    hasTraffic: true,
  },
  {
    id: 'mainland_central_approach',
    axis: 'x',
    fixedCoord: -40,
    minAlong: -513,
    maxAlong: -110,
    halfWidth: 14,
    kind: 'arterial',
    hasTraffic: true,
  },
  {
    id: 'mainland_mid_south',
    axis: 'x',
    fixedCoord: 140,
    minAlong: -513,
    maxAlong: -112,
    halfWidth: 13,
    kind: 'street',
    hasTraffic: true,
    hasPatrol: true,
  },
  {
    id: 'mainland_south_approach',
    axis: 'x',
    fixedCoord: 320,
    minAlong: -513,
    maxAlong: -110,
    halfWidth: 14,
    kind: 'arterial',
    hasTraffic: true,
  },

  // Center Biscayne Bay Causeways & Port Bridges
  {
    id: 'north_causeway',
    axis: 'x',
    fixedCoord: -220,
    minAlong: -110,
    maxAlong: 325,
    halfWidth: 14,
    kind: 'causeway',
    hasTraffic: true,
  },
  {
    id: 'central_causeway',
    axis: 'x',
    fixedCoord: -40,
    minAlong: -110,
    maxAlong: 325,
    halfWidth: 14,
    kind: 'causeway',
    hasTraffic: true,
    hasPatrol: true,
  },
  {
    id: 'south_causeway',
    axis: 'x',
    fixedCoord: 320,
    minAlong: -110,
    maxAlong: 325,
    halfWidth: 14,
    kind: 'causeway',
    hasTraffic: true,
  },
  {
    id: 'north_port_bridge',
    axis: 'z',
    fixedCoord: 105,
    minAlong: -26,
    maxAlong: 45,
    halfWidth: 13,
    kind: 'causeway',
  },
  {
    id: 'south_port_bridge',
    axis: 'z',
    fixedCoord: 105,
    minAlong: 220,
    maxAlong: 306,
    halfWidth: 13,
    kind: 'causeway',
  },
  {
    id: 'east_port_pier_link',
    axis: 'x',
    fixedCoord: 140,
    minAlong: 215,
    maxAlong: 325,
    halfWidth: 13,
    kind: 'causeway',
    hasTraffic: true,
  },

  // Mid-Bay Port / Docks Island Drift Roads
  {
    id: 'port_west_quay',
    axis: 'z',
    fixedCoord: 32,
    minAlong: 50,
    maxAlong: 214,
    halfWidth: 12,
    kind: 'port',
  },
  {
    id: 'port_center_spine',
    axis: 'z',
    fixedCoord: 105,
    minAlong: 45,
    maxAlong: 220,
    halfWidth: 12,
    kind: 'port',
  },
  {
    id: 'port_east_quay',
    axis: 'z',
    fixedCoord: 198,
    minAlong: 50,
    maxAlong: 214,
    halfWidth: 12,
    kind: 'port',
  },
  {
    id: 'port_north_quay',
    axis: 'x',
    fixedCoord: 62,
    minAlong: 20,
    maxAlong: 210,
    halfWidth: 12,
    kind: 'port',
  },
  {
    id: 'port_mid_avenue',
    axis: 'x',
    fixedCoord: 140,
    minAlong: 20,
    maxAlong: 215,
    halfWidth: 12,
    kind: 'port',
  },
  {
    id: 'port_south_quay',
    axis: 'x',
    fixedCoord: 202,
    minAlong: 20,
    maxAlong: 210,
    halfWidth: 12,
    kind: 'port',
  },

  // East Ocean Beach Strip (Bayshore Dr & Ocean Drive + Cross Streets)
  {
    id: 'bayshore_drive',
    axis: 'z',
    fixedCoord: 340,
    minAlong: -373,
    maxAlong: 334,
    halfWidth: 13,
    kind: 'arterial',
    hasTraffic: true,
  },
  {
    id: 'ocean_drive',
    axis: 'z',
    fixedCoord: 445,
    minAlong: -373,
    maxAlong: 334,
    halfWidth: 13,
    kind: 'beach_drive',
    hasTraffic: true,
    hasPatrol: true,
  },
  {
    id: 'beach_cross_north_rim',
    axis: 'x',
    fixedCoord: -360,
    minAlong: 327,
    maxAlong: 458,
    halfWidth: 13,
    kind: 'street',
  },
  {
    id: 'beach_cross_north',
    axis: 'x',
    fixedCoord: -220,
    minAlong: 325,
    maxAlong: 458,
    halfWidth: 14,
    kind: 'street',
    hasTraffic: true,
  },
  {
    id: 'beach_cross_central',
    axis: 'x',
    fixedCoord: -40,
    minAlong: 325,
    maxAlong: 458,
    halfWidth: 14,
    kind: 'street',
    hasTraffic: true,
  },
  {
    id: 'beach_cross_port',
    axis: 'x',
    fixedCoord: 140,
    minAlong: 325,
    maxAlong: 458,
    halfWidth: 13,
    kind: 'street',
    hasTraffic: true,
  },
  {
    id: 'beach_cross_south',
    axis: 'x',
    fixedCoord: 320,
    minAlong: 325,
    maxAlong: 458,
    halfWidth: 14,
    kind: 'street',
    hasTraffic: true,
  },
];

const MAINLAND_COL_RANGES: Array<[number, number]> = [
  [-486, -394],
  [-366, -264],
  [-236, -139],
];

const ROW_Z_RANGES: Array<[number, number]> = [
  [-346, -235],
  [-205, -55],
  [-25, 126],
  [154, 305],
];

const BLOCKS: CityBlockDef[] = [];

// 12 Mainland blocks
MAINLAND_COL_RANGES.forEach(([minX, maxX], colIdx) => {
  ROW_Z_RANGES.forEach(([minZ, maxZ], rowIdx) => {
    let district: DistrictKind = 'midtown';
    if (colIdx === 2 && (rowIdx === 1 || rowIdx === 2)) {
      district = 'downtown';
    } else if (colIdx === 0 || (colIdx === 1 && rowIdx >= 2)) {
      district = 'patrol_west';
    } else if (colIdx === 2) {
      district = 'downtown';
    }
    BLOCKS.push({ minX, maxX, minZ, maxZ, district });
  });
});

// 4 Art Deco Ocean Beach blocks
ROW_Z_RANGES.forEach(([minZ, maxZ]) => {
  BLOCKS.push({
    minX: 355,
    maxX: 430,
    minZ,
    maxZ,
    district: 'art_deco',
  });
});

// 4 Mid-Bay Port / Docks container yard blocks
BLOCKS.push(
  { minX: 46, maxX: 90, minZ: 76, maxZ: 125, district: 'port_yard' },
  { minX: 120, maxX: 184, minZ: 76, maxZ: 125, district: 'port_yard' },
  { minX: 46, maxX: 90, minZ: 155, maxZ: 188, district: 'port_yard' },
  { minX: 120, maxX: 184, minZ: 155, maxZ: 188, district: 'port_yard' },
);

const PATROL_POLYGONS: PatrolDistrictPoly[] = [
  {
    id: 'patrol_nw',
    label: 'СЕКТОР ПАТРУЛЯ',
    points: [
      [-514, -275],
      [-370, -275],
      [-370, -145],
      [-514, -145],
    ],
  },
  {
    id: 'patrol_sw',
    label: 'СЕКТОР ПАТРУЛЯ',
    points: [
      [-514, 20],
      [-345, 20],
      [-345, 115],
      [-265, 115],
      [-265, 334],
      [-514, 334],
    ],
  },
];

const DECORATIVE_ISLANDS: Array<{ points: Array<[number, number]>; elevation: number }> = [
  {
    // Key Biscayne / Southern Bay Island silhouette
    points: [
      [42, 378],
      [135, 366],
      [212, 410],
      [255, 488],
      [228, 535],
      [136, 512],
      [78, 452],
    ],
    elevation: 1.6,
  },
  {
    // Southern Spit / Lighthouse Cay
    points: [
      [152, 552],
      [246, 560],
      [268, 632],
      [172, 650],
      [126, 598],
    ],
    elevation: 1.3,
  },
  {
    // Mid-Bay Venetian Sandbar Islets
    points: [
      [58, -148],
      [112, -155],
      [124, -118],
      [66, -114],
    ],
    elevation: 1.2,
  },
];

const CONTRACT_NODES: ContractNodeDef[] = [
  { x: -250, z: -40, district: 'Даунтаун • Центр', role: 'target' },
  { x: -125, z: -220, district: 'Набережная Бэйсайд', role: 'both' },
  { x: -250, z: -220, district: 'Северный Даунтаун', role: 'target' },
  { x: -380, z: -40, district: 'Западный сектор', role: 'target' },
  { x: -125, z: 140, district: 'Южный Бэйсайд', role: 'both' },
  { x: -380, z: 140, district: 'Сектор патруля • Юг', role: 'target' },
  { x: 445, z: -220, district: 'Оушен-Драйв • Север', role: 'both' },
  { x: 484, z: -40, district: 'Пляж Оушен-Бич', role: 'target', offroad: true },
  { x: 198, z: 140, district: 'Порт • Доки (Остров)', role: 'extract' },
  { x: 105, z: 202, district: 'Южный причал Доков', role: 'extract' },
  { x: 340, z: 320, district: 'Южный терминал Бэйшор', role: 'extract' },
  { x: 340, z: -360, district: 'Северный мол Оушен-Бич', role: 'extract' },
];

const ROADBLOCK_SPOTS: RoadblockSpot[] = [
  { x: 40, z: -40, axis: 'x', side: 4.8 }, // Central Causeway
  { x: 185, z: -220, axis: 'x', side: -4.8 }, // North Causeway
  { x: 268, z: 140, axis: 'x', side: 4.6 }, // East Port Pier Link
  { x: 105, z: 12, axis: 'z', side: -4.4 }, // North Port Bridge
  { x: 105, z: 264, axis: 'z', side: 4.4 }, // South Port Bridge
  { x: 25, z: 320, axis: 'x', side: 4.8 }, // South Causeway
  { x: -125, z: 50, axis: 'z', side: -4.6 }, // Bayside Blvd
  { x: -250, z: -130, axis: 'z', side: 4.6 }, // Downtown Central
  { x: 340, z: -130, axis: 'z', side: -4.6 }, // Bayshore Drive
  { x: 445, z: 50, axis: 'z', side: 4.6 }, // Ocean Drive
];

export const WORLD_MAP: WorldMapData = {
  worldBounds: WORLD_BOUNDS,
  mainlandRect: MAINLAND_RECT,
  portIslandRect: PORT_ISLAND_RECT,
  oceanBeachRect: OCEAN_BEACH_RECT,
  beachSandRect: BEACH_SAND_RECT,
  bayWaterRect: BAY_WATER_RECT,
  waterBarriers: WATER_BARRIERS,
  roads: ROADS,
  blocks: BLOCKS,
  patrolPolygons: PATROL_POLYGONS,
  decorativeIslands: DECORATIVE_ISLANDS,
  contractNodes: CONTRACT_NODES,
  roadblockSpots: ROADBLOCK_SPOTS,
  // Spawn on Central Causeway heading West directly toward Downtown skyline & sunset sun!
  freeCruiseSpawn: { x: 195, z: -40, heading: -Math.PI / 2 },
  contractSpawn: { x: 445, z: 140, heading: Math.PI },
};
