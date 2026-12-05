import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { WorkContractKind } from '../types/simulator';

export const TERRAIN_SIZE = 240; // 240m x 240m dynamic diggable quarry, village valley & mountain highway
export const GRID_RES = 360; // 360 segments -> 361 x 361 vertices (0.667m per cell)
export const CELL_SIZE = TERRAIN_SIZE / GRID_RES; // ~0.6667m
export const HALF_SIZE = TERRAIN_SIZE / 2; // 120m
const VERTS_PER_ROW = GRID_RES + 1;

export const HIGHWAY_HALF_WIDTH = 6.6; // 13.2m wide 2-lane Indonesian main highway

export function getHighwayCenterX(z: number): number {
  return 72 + Math.sin(z * 0.014) * 6.5;
}

export function getHighwayElevationY(z: number): number {
  return 2.4 + Math.sin(z * 0.011) * 0.75;
}

export function isOnHighwayCorridor(x: number, z: number, extraMargin = 0): boolean {
  const rx = getHighwayCenterX(z);
  if (Math.abs(x - rx) <= HIGHWAY_HALF_WIDTH + extraMargin) return true;
  // Quarry access connector road around z = -12 joining pit to highway
  if (x >= 34 && x <= rx && Math.abs(z + 12) <= 4.8 + extraMargin) return true;
  return false;
}

export const GOLD_MINE_CENTER = new THREE.Vector2(98, 22);
export const GOLD_MINE_RADIUS = 10.5;
export const GOLD_TROMMEL_POS = new THREE.Vector2(90.5, 31.5);
export const GOLD_MINE_BENCH_Y = 7.4;

export const ARTISANAL_MINE_CENTER = new THREE.Vector2(94.5, 42.2);

export function getRiverCenterZ(x: number): number {
  return 60.0 - x * 0.105 + Math.sin(x * 0.042 + 0.6) * 2.1;
}

export function getRiverHalfWidth(x: number): number {
  const mineBend = Math.max(0, 1 - Math.abs(x - 93) / 16) * 1.45;
  return 4.75 + mineBend + Math.sin(x * 0.07) * 0.32;
}

export function getRiverSurfaceY(x: number): number {
  return -0.35 + THREE.MathUtils.smoothstep(x, 30, 120) * 2.65;
}

export function isOnRiverCorridor(x: number, z: number, extraMargin = 0): boolean {
  const rz = getRiverCenterZ(x);
  const hw = getRiverHalfWidth(x);
  return Math.abs(z - rz) <= hw + extraMargin;
}

export function isOnHighwayBridge(x: number, z: number): boolean {
  return (
    Math.abs(x - getHighwayCenterX(z)) <= HIGHWAY_HALF_WIDTH + 0.55 &&
    z >= 43.2 &&
    z <= 58.8
  );
}

export const LOGGING_YARD_CENTER = new THREE.Vector2(-44, 42);
export const LOGGING_YARD_RADIUS = 13.5;

export const PALM_ZONE_CENTER = new THREE.Vector2(-54, -44);
export const PALM_ZONE_RADIUS = 16.5;

export function isOnLoggingZone(x: number, z: number, extraMargin = 0): boolean {
  return (
    Math.hypot(x - LOGGING_YARD_CENTER.x, z - LOGGING_YARD_CENTER.y) <=
    LOGGING_YARD_RADIUS + extraMargin
  );
}

export function isOnPalmZone(x: number, z: number, extraMargin = 0): boolean {
  return (
    Math.hypot(x - PALM_ZONE_CENTER.x, z - PALM_ZONE_CENTER.y) <=
    PALM_ZONE_RADIUS + extraMargin
  );
}

export function isOnGoldMineZone(x: number, z: number, extraMargin = 0): boolean {
  if (Math.hypot(x - GOLD_MINE_CENTER.x, z - GOLD_MINE_CENTER.y) <= GOLD_MINE_RADIUS + 2.5 + extraMargin) {
    return true;
  }
  if (Math.hypot(x - GOLD_TROMMEL_POS.x, z - GOLD_TROMMEL_POS.y) <= 5.5 + extraMargin) {
    return true;
  }
  if (Math.hypot(x - ARTISANAL_MINE_CENTER.x, z - ARTISANAL_MINE_CENTER.y) <= 10.5 + extraMargin) {
    return true;
  }
  // Mountain haul ramp branching east off the highway around z = 22
  if (x >= 76 && x <= 93 && Math.abs(z - 22) <= 4.6 + extraMargin) {
    return true;
  }
  return false;
}

const MAX_REPOSE_SLOPE = 1.32; // ~53 deg cohesive damp brown soil holds crisp scoop walls
const PARTICLE_COUNT = 220;

// Reusable math objects (zero-GC)
const _dummy = new THREE.Object3D();
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _cb = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _pColor = new THREE.Color();

interface SoilParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  sx: number;
  sy: number;
  sz: number;
  volume: number;
  isDust: boolean;
  life: number;
}

export class DynamicTerrain {
  public readonly group = new THREE.Group();
  public readonly terrainMesh: THREE.Mesh;
  public readonly outerSkirtMesh: THREE.Mesh;
  public readonly particlesMesh: THREE.InstancedMesh;

  private readonly heights: Float32Array;
  private readonly initialHeights: Float32Array;
  private readonly bedrockHeights: Float32Array;
  private readonly looseSoil: Float32Array; // positive when soil was piled/dumped here
  private readonly scrapeMarks: Float32Array; // >0 where bucket blade & teeth sliced the earth
  private readonly goldRichness: Float32Array; // >0 in mountain gold ore veins

  private readonly geometry: THREE.BufferGeometry;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly normAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;

  private readonly particles: SoilParticle[] = [];
  private particleCursor = 0;

  // Dirty bounding box in grid indices for incremental updates
  private dirtyMinX = 0;
  private dirtyMaxX = GRID_RES;
  private dirtyMinZ = 0;
  private dirtyMaxZ = GRID_RES;
  private isDirty = false;

  // Active mission target geometry metrics
  public static readonly TRENCH_CENTER = new THREE.Vector2(-15, 16);
  public static readonly TRENCH_HALF_LEN = 7.5; // 15m long along X
  public static readonly TRENCH_HALF_WID = 2.0; // 4m wide along Z
  public static readonly TRENCH_TARGET_DEPTH = 2.2;

  public static readonly GRADING_CENTER = new THREE.Vector2(18, 17);
  public static readonly GRADING_RADIUS = 6.5;
  public static readonly GRADING_TARGET_Y = 0.0;

  public static readonly BASIN_CENTER = new THREE.Vector2(0, 22);
  public static readonly BASIN_RADIUS = 4.5;
  public static readonly BASIN_TARGET_DEPTH = 2.5;

  public static readonly EMBANKMENT_CENTER = new THREE.Vector2(18, 2);
  public static readonly EMBANKMENT_HALF_W = 1.8;
  public static readonly EMBANKMENT_HALF_L = 3.8;
  public static readonly EMBANKMENT_TARGET_H = 1.15;

  constructor(materials: MaterialLibrary) {
    const vertCount = VERTS_PER_ROW * VERTS_PER_ROW;
    this.heights = new Float32Array(vertCount);
    this.initialHeights = new Float32Array(vertCount);
    this.bedrockHeights = new Float32Array(vertCount);
    this.looseSoil = new Float32Array(vertCount);
    this.scrapeMarks = new Float32Array(vertCount);
    this.goldRichness = new Float32Array(vertCount);

    // Build PlaneGeometry rotated to XZ
    const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, GRID_RES, GRID_RES);
    geo.rotateX(-Math.PI / 2);

    this.geometry = geo;
    this.posAttr = geo.attributes.position as THREE.BufferAttribute;
    this.normAttr = geo.attributes.normal as THREE.BufferAttribute;

    const colors = new Float32Array(vertCount * 3);
    this.colAttr = new THREE.BufferAttribute(colors, 3);
    geo.setAttribute('color', this.colAttr);

    this.terrainMesh = new THREE.Mesh(geo, materials.terrainMaterial);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.castShadow = false;
    this.group.add(this.terrainMesh);

    // Build outer quarry cliff/horizon terrain extending from 80m to 280m
    this.outerSkirtMesh = this.buildOuterHorizonTerrain(materials.outerTerrainMaterial);
    this.group.add(this.outerSkirtMesh);

    // Build jagged crumbled soil clod & gravel chip InstancedMesh (non-spherical)
    const rawClodGeo = new THREE.DodecahedronGeometry(0.15, 0);
    const cPos = rawClodGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i++) {
      const cx = cPos.getX(i);
      const cy = cPos.getY(i);
      const cz = cPos.getZ(i);
      const h = Math.sin(cx * 31.1 + cy * 23.7 + cz * 17.9) * 0.5 + 0.5;
      const f = 0.62 + h * 0.72;
      cPos.setXYZ(i, cx * f, cy * (0.52 + h * 0.65), cz * f);
    }
    const clodGeo = rawClodGeo.toNonIndexed();
    rawClodGeo.dispose();
    clodGeo.computeVertexNormals();

    const clodMat = materials.dirtPayload.clone();
    clodMat.color.setHex(0xffffff);
    this.particlesMesh = new THREE.InstancedMesh(clodGeo, clodMat, PARTICLE_COUNT);
    this.particlesMesh.castShadow = false;
    this.particlesMesh.receiveShadow = true;
    this.particlesMesh.frustumCulled = false;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        scale: 0,
        sx: 1,
        sy: 0.65,
        sz: 1,
        volume: 0,
        isDust: false,
        life: 0,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.particlesMesh.setMatrixAt(i, _dummy.matrix);
      _pColor.setRGB(0.56, 0.36, 0.20);
      this.particlesMesh.setColorAt(i, _pColor);
    }
    this.particlesMesh.instanceMatrix.needsUpdate = true;
    if (this.particlesMesh.instanceColor) this.particlesMesh.instanceColor.needsUpdate = true;
    this.group.add(this.particlesMesh);

    this.resetTerrain();
  }

  private idx(ix: number, iz: number): number {
    return iz * VERTS_PER_ROW + ix;
  }

  private gridToWorldX(ix: number): number {
    return -HALF_SIZE + ix * CELL_SIZE;
  }

  private gridToWorldZ(iz: number): number {
    return -HALF_SIZE + iz * CELL_SIZE;
  }

  public static readonly VILLAGE_TERRACE_PADS: readonly [number, number][] = [
    [-76, -24],
    [-68, 18],
    [-46, -72],
    [16, -78],
    [54, -28],
    [56, 36],
    [-14, 84],
  ];

  private computeRawBaseHeight(x: number, z: number): number {
    // Broad quarry topography: flat main pad around origin, rich earth bank in NE, expanded perimeter hills & eastern mountain
    const distFromCenter = Math.hypot(x, z);

    // Natural gentle rolling terrain outside central work pad
    const broadNoise =
      Math.sin(x * 0.042) * Math.cos(z * 0.040) * 1.15 +
      Math.sin((x + z) * 0.085) * 0.35 +
      Math.cos((x - z) * 0.13) * 0.15;

    // Flat central operational basin (r < 32m)
    const basinBlend = THREE.MathUtils.smoothstep(distFromCenter, 24, 48);
    let h = broadNoise * basinBlend;

    // Quarry rim terraced embankment near expanded outer valley perimeter (r > 88m)
    const roadX = getHighwayCenterX(z);
    if (distFromCenter > 88 && x < roadX - 10) {
      const rimT = THREE.MathUtils.smoothstep(distFromCenter, 88, 118);
      const rawRim = rimT * 13.5;
      const terrace = Math.floor(rawRim / 3.0) * 3.0 + (rawRim % 3.0) * 0.48;
      h += terrace + Math.sin(x * 0.16 + z * 0.14) * rimT * 0.95;
    }

    // Rich diggable earth bank near Dump Truck (x ~ 18..34, z ~ -24..-6)
    const bankDist = Math.hypot((x - 24) / 10, (z + 14) / 9);
    if (bankDist < 1.35) {
      const bankBump = Math.pow(Math.max(0, 1 - bankDist / 1.35), 1.6) * 3.4;
      h += bankBump;
    }

    // Grading Mission Mound at Zone C (x = 18, z = 17)
    const gradeDist = Math.hypot(x - DynamicTerrain.GRADING_CENTER.x, z - DynamicTerrain.GRADING_CENTER.y);
    if (gradeDist < 7.2) {
      const mound = Math.pow(Math.max(0, 1 - gradeDist / 7.2), 1.5) * 2.15;
      h += mound;
    }

    // Secondary stockpile mound at NW (-24, -20)
    const nwDist = Math.hypot(x + 24, z + 20);
    if (nwDist < 9) {
      h += Math.pow(Math.max(0, 1 - nwDist / 9), 1.6) * 2.8;
    }

    // Borrow earth supply hill next to Zone E Embankment (23.8, -1.2)
    const borrowDist = Math.hypot(x - 23.8, z + 1.2);
    if (borrowDist < 4.6) {
      h += Math.pow(Math.max(0, 1 - borrowDist / 4.6), 1.55) * 2.35;
    }

    // Steep dramatic Indonesian mountain wall & ridges immediately east of the highway
    const mtnOffset = x - (roadX + 8.4);
    if (mtnOffset > 0) {
      const slopeT = THREE.MathUtils.smoothstep(mtnOffset, 0, 42);
      const ridgeDetail =
        Math.sin(z * 0.036) * 3.6 +
        Math.cos(x * 0.06 + z * 0.05) * 2.5 +
        Math.sin(x * 0.11 - z * 0.09) * 1.1;
      h += slopeT * 31.0 + THREE.MathUtils.smoothstep(mtnOffset, 3, 36) * ridgeDetail;
    }

    // Terraced Mountain Gold Mine Bench & Trommel Pad at (98, 22) + Ramp from Highway
    const gmDist = Math.hypot(x - GOLD_MINE_CENTER.x, z - GOLD_MINE_CENTER.y);
    const trommelDist = Math.hypot(x - GOLD_TROMMEL_POS.x, z - GOLD_TROMMEL_POS.y);
    const shedDist = Math.hypot(x - 87.5, z - 13.5);
    const roadY = getHighwayElevationY(z);

    if (gmDist < 15.5) {
      const benchW = 1 - THREE.MathUtils.smoothstep(gmDist, 10.2, 15.5);
      h = THREE.MathUtils.lerp(h, GOLD_MINE_BENCH_Y, benchW);
    }
    if (trommelDist < 7.2) {
      const tw = 1 - THREE.MathUtils.smoothstep(trommelDist, 4.2, 7.2);
      h = THREE.MathUtils.lerp(h, GOLD_MINE_BENCH_Y, tw);
    }
    if (shedDist < 6.4) {
      const sw = 1 - THREE.MathUtils.smoothstep(shedDist, 3.6, 6.4);
      h = THREE.MathUtils.lerp(h, GOLD_MINE_BENCH_Y, sw);
    }

    // Mountain Haul Ramp climbing from east highway shoulder (x=78.5, z=22) to gold bench (x=91, z=22)
    if (x >= 77 && x <= 93.5 && Math.abs(z - 22) < 6.8) {
      const rampX = THREE.MathUtils.smoothstep(x, 78.2, 90.8);
      const rampZ = 1 - THREE.MathUtils.smoothstep(Math.abs(z - 22), 3.4, 6.8);
      const rampTargetY = THREE.MathUtils.lerp(getHighwayElevationY(22), GOLD_MINE_BENCH_Y, rampX);
      h = THREE.MathUtils.lerp(h, rampTargetY, rampZ);
    }

    // Rich diggable Gold-Quartz Ore Seam Bank on the eastern side of the Gold Mine bench (x ~ 96..106, z ~ 15..29)
    const oreBankDist = Math.hypot((x - 101.2) / 5.4, (z - 22.0) / 7.2);
    if (oreBankDist < 1.28) {
      h += Math.pow(Math.max(0, 1 - oreBankDist / 1.28), 1.45) * 3.15;
    }

    // Carve flat wide 2-lane Indonesian main highway corridor beside the eastern mountain
    const distToRoad = Math.abs(x - roadX);
    if (distToRoad < 15.0) {
      const roadFlattenW = 1 - THREE.MathUtils.smoothstep(distToRoad, 7.6, 15.0);
      h = THREE.MathUtils.lerp(h, roadY, roadFlattenW);
    }

    // Graded quarry access connector road from east pit (x=34, z=-12) up to the main highway
    if (x >= 34 && x <= roadX - 6.2 && Math.abs(z + 12) < 8.0) {
      const connX = THREE.MathUtils.smoothstep(x, 34, roadX - 7.0);
      const connZ = 1 - THREE.MathUtils.smoothstep(Math.abs(z + 12), 3.6, 8.0);
      const connTargetY = THREE.MathUtils.lerp(0.15, roadY, connX);
      h = THREE.MathUtils.lerp(h, connTargetY, connZ);
    }

    // Keep immediate spawn pad, truck parking pad, and Zone E embankment pad level
    const spawnFlat = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, z), 5.5, 11);
    const truckPadFlat = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - 10, z + 15), 5.0, 9.5);
    const embPadFlat =
      1 -
      THREE.MathUtils.smoothstep(
        Math.hypot((x - DynamicTerrain.EMBANKMENT_CENTER.x) / 2.2, (z - DynamicTerrain.EMBANKMENT_CENTER.y) / 4.2),
        0.75,
        1.25,
      );
    const flatWeight = Math.max(spawnFlat, truckPadFlat, embPadFlat);
    h = h * (1 - flatWeight);

    // Compacted level logging landing pad at SW forest clearing (-44, 42)
    const logDist = Math.hypot(x - LOGGING_YARD_CENTER.x, z - LOGGING_YARD_CENTER.y);
    if (logDist < 17.5) {
      const logW = 1 - THREE.MathUtils.smoothstep(logDist, 12.2, 17.5);
      h = THREE.MathUtils.lerp(h, 0.20, logW);
    }

    // Gentle Indonesian oil palm plantation pad at NW clearing (-54, -44)
    const palmDist = Math.hypot(x - PALM_ZONE_CENTER.x, z - PALM_ZONE_CENTER.y);
    if (palmDist < PALM_ZONE_RADIUS + 4.0) {
      const palmW = 1 - THREE.MathUtils.smoothstep(palmDist, PALM_ZONE_RADIUS - 2.0, PALM_ZONE_RADIUS + 4.0);
      const gentleRoll = Math.sin(x * 0.14) * Math.cos(z * 0.14) * 0.16;
      h = THREE.MathUtils.lerp(h, 0.28 + gentleRoll, palmW);
    }

    // Alluvial Gold Panning Gravel Terrace ("Gosong Sungai Pendulang Emas") on north riverbank near Gold Mine
    const waterY = getRiverSurfaceY(x);
    if (x >= 80 && x <= 108 && z >= 36.2 && z <= 46.8) {
      const xW = THREE.MathUtils.smoothstep(x, 80, 84.5) * (1 - THREE.MathUtils.smoothstep(x, 103.5, 108));
      const zW = THREE.MathUtils.smoothstep(z, 36.2, 39.2) * (1 - THREE.MathUtils.smoothstep(z, 44.2, 46.8));
      const barW = xW * zW;
      if (barW > 0.001) {
        h = THREE.MathUtils.lerp(h, waterY + 0.48, barW);
      }
    }

    // Winding Flowing River Channel descending east-to-west past Gold Mine & under Highway River Bridge
    const rz = getRiverCenterZ(x);
    const rhw = getRiverHalfWidth(x);
    const dRiver = Math.abs(z - rz);
    if (dRiver < rhw + 5.2) {
      const normDist = Math.min(1, dRiver / (rhw + 0.6));
      const channelDepth = 1.42 * (1 - normDist * normDist * 0.72);
      const riverBedY = waterY - Math.max(0.18, channelDepth);
      const bankW = 1 - THREE.MathUtils.smoothstep(dRiver, rhw * 0.55, rhw + 5.0);
      h = THREE.MathUtils.lerp(h, riverBedY, bankW);
    }

    return h;
  }

  private computeBaseHeight(x: number, z: number): number {
    let h = this.computeRawBaseHeight(x, z);

    // Indonesian hillside house terrace pads (terasering kampung) so houses sit level on slopes
    for (let i = 0; i < DynamicTerrain.VILLAGE_TERRACE_PADS.length; i++) {
      const [px, pz] = DynamicTerrain.VILLAGE_TERRACE_PADS[i];
      const d = Math.hypot(x - px, z - pz);
      if (d < 8.6) {
        const padH = this.computeRawBaseHeight(px, pz);
        const w = 1 - THREE.MathUtils.smoothstep(d, 4.6, 8.6);
        h = THREE.MathUtils.lerp(h, padH, w);
      }
    }

    return h;
  }

  public resetTerrain(): void {
    for (let iz = 0; iz <= GRID_RES; iz++) {
      const wz = this.gridToWorldZ(iz);
      for (let ix = 0; ix <= GRID_RES; ix++) {
        const wx = this.gridToWorldX(ix);
        const i = this.idx(ix, iz);
        const h = this.computeBaseHeight(wx, wz);
        this.heights[i] = h;
        this.initialHeights[i] = h;
        const gmDist = Math.hypot(wx - GOLD_MINE_CENTER.x, wz - GOLD_MINE_CENTER.y);
        this.bedrockHeights[i] =
          gmDist < GOLD_MINE_RADIUS + 2.0
            ? 2.2 + Math.sin(wx * 0.2) * Math.cos(wz * 0.2) * 0.35
            : -7.2 + Math.sin(wx * 0.12) * Math.cos(wz * 0.12) * 0.45;
        this.looseSoil[i] = 0;
        this.scrapeMarks[i] = 0;
        this.goldRichness[i] = gmDist <= GOLD_MINE_RADIUS + 1.2 ? 1.0 - THREE.MathUtils.smoothstep(gmDist, 7.5, GOLD_MINE_RADIUS + 1.2) : 0;
        this.posAttr.setY(i, h);
      }
    }

    // Clear active falling particles
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles[i].active = false;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.particlesMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.particlesMesh.instanceMatrix.needsUpdate = true;

    this.updateRegionAttributes(0, GRID_RES, 0, GRID_RES);
    this.geometry.computeBoundingSphere();
  }

  private buildOuterHorizonTerrain(material: THREE.MeshStandardMaterial): THREE.Mesh {
    // Broad horizon skirt extending from 120m playable terrain out to 960x960m with towering eastern mountains
    const outerSize = 960;
    const segs = 128;
    const geo = new THREE.PlaneGeometry(outerSize, outerSize, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const ax = Math.abs(x);
      const az = Math.abs(z);

      const roadX = getHighwayCenterX(z);
      const roadY = getHighwayElevationY(z);
      const distToRoad = Math.abs(x - roadX);

      let y = 0;
      if (ax < HALF_SIZE - 2 && az < HALF_SIZE - 2) {
        // Sink inside playable area so it never pokes through deeply excavated trenches
        y = -22;
      } else {
        const edgeDist = Math.max(ax - HALF_SIZE, az - HALF_SIZE, 0);
        const rimBase = this.computeBaseHeight(
          THREE.MathUtils.clamp(x, -HALF_SIZE, HALF_SIZE),
          THREE.MathUtils.clamp(z, -HALF_SIZE, HALF_SIZE),
        );

        // Tall Indonesian volcanic mountain massif along the east side of the highway
        const eastMtnT = THREE.MathUtils.smoothstep(x - (roadX + 8), 0, 140);
        const eastRidge =
          eastMtnT *
          (42 +
            Math.sin(z * 0.018) * 14 +
            Math.cos(x * 0.022 + z * 0.028) * 11 +
            Math.sin(x * 0.05 - z * 0.04) * 4.5);

        const outerHills =
          Math.sin(x * 0.017) * Math.cos(z * 0.016) * 15 +
          Math.sin(x * 0.045 + z * 0.038) * 5.0 +
          THREE.MathUtils.smoothstep(edgeDist, 0, 160) * 26;

        y = rimBase + (outerHills + eastRidge) * THREE.MathUtils.smoothstep(edgeDist, 0, 22);

        // Keep highway extension unobstructed at north & south exits (|z| >= HALF_SIZE)
        if (distToRoad < 16 && az >= HALF_SIZE - 4) {
          const roadKeep = 1 - THREE.MathUtils.smoothstep(distToRoad, 8.0, 16.0);
          y = THREE.MathUtils.lerp(y, roadY, roadKeep);
        }
      }
      pos.setY(i, y);

      // Indonesian red-brown quarry rim soil transitioning quickly to lush emerald tropical mountains
      const isRoadCorridor = distToRoad < 10.5;
      if (isRoadCorridor) {
        cols[i * 3] = 0.40;
        cols[i * 3 + 1] = 0.37;
        cols[i * 3 + 2] = 0.33;
      } else {
        const greenMix = THREE.MathUtils.clamp((y - 2.2) / 15, 0, 1);
        cols[i * 3] = THREE.MathUtils.lerp(0.52, 0.18, greenMix);
        cols[i * 3 + 1] = THREE.MathUtils.lerp(0.30, 0.36, greenMix);
        cols[i * 3 + 2] = THREE.MathUtils.lerp(0.16, 0.12, greenMix);
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    mesh.position.y = -0.06; // Slight offset to avoid Z-fighting at boundary
    return mesh;
  }

  public getHeightAt(wx: number, wz: number): number {
    const gx = THREE.MathUtils.clamp((wx + HALF_SIZE) / CELL_SIZE, 0, GRID_RES - 0.0001);
    const gz = THREE.MathUtils.clamp((wz + HALF_SIZE) / CELL_SIZE, 0, GRID_RES - 0.0001);

    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;

    const h00 = this.heights[this.idx(ix, iz)];
    const h10 = this.heights[this.idx(ix + 1, iz)];
    const h01 = this.heights[this.idx(ix, iz + 1)];
    const h11 = this.heights[this.idx(ix + 1, iz + 1)];

    // Exact match with Three.js PlaneGeometry diagonal split (a,b,d) / (b,c,d)
    if (fx + fz <= 1) {
      return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    }
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  public getDriveableSurfaceY(wx: number, wz: number): number {
    if (isOnHighwayBridge(wx, wz)) {
      return getHighwayElevationY(wz) + 0.08;
    }
    return this.getHeightAt(wx, wz);
  }

  public getNormalAt(wx: number, wz: number, out: THREE.Vector3): THREE.Vector3 {
    const eps = 0.45;
    const hL = this.getHeightAt(wx - eps, wz);
    const hR = this.getHeightAt(wx + eps, wz);
    const hD = this.getHeightAt(wx, wz - eps);
    const hU = this.getHeightAt(wx, wz + eps);
    return out.set(hL - hR, 2 * eps, hD - hU).normalize();
  }

  public compactTrackAt(wx: number, wz: number, radius = 0.52): void {
    const minIx = Math.max(1, Math.floor((wx - radius + HALF_SIZE) / CELL_SIZE));
    const maxIx = Math.min(GRID_RES - 1, Math.ceil((wx + radius + HALF_SIZE) / CELL_SIZE));
    const minIz = Math.max(1, Math.floor((wz - radius + HALF_SIZE) / CELL_SIZE));
    const maxIz = Math.min(GRID_RES - 1, Math.ceil((wz + radius + HALF_SIZE) / CELL_SIZE));

    let changed = false;
    for (let iz = minIz; iz <= maxIz; iz++) {
      const cz = this.gridToWorldZ(iz);
      for (let ix = minIx; ix <= maxIx; ix++) {
        const cx = this.gridToWorldX(ix);
        const dist = Math.hypot(cx - wx, cz - wz);
        if (dist >= radius) continue;
        const i = this.idx(ix, iz);
        if (this.looseSoil[i] > 0.04) {
          const w = 1 - dist / radius;
          const press = Math.min(this.looseSoil[i] * 0.35, 0.035 * w);
          this.heights[i] -= press;
          this.looseSoil[i] = Math.max(0, this.looseSoil[i] - press);
          changed = true;
        }
      }
    }
    if (changed) {
      this.markDirty(minIx - 1, maxIx + 1, minIz - 1, maxIz + 1);
    }
  }

  public getSoilTypeAt(wx: number, wz: number): string {
    if (!isOnHighwayBridge(wx, wz) && isOnRiverCorridor(wx, wz, 2.2)) {
      if (wx >= 80 && wx <= 108) return 'Kerikil Aluvial Emas Sungai';
      return 'Pasir & Batu Kali Basah';
    }
    if (wx >= 82 && wx <= 106 && wz >= 38 && wz <= 45) {
      return 'Pasir Dulang Emas Rakyat';
    }
    const gx = Math.round(THREE.MathUtils.clamp((wx + HALF_SIZE) / CELL_SIZE, 0, GRID_RES));
    const gz = Math.round(THREE.MathUtils.clamp((wz + HALF_SIZE) / CELL_SIZE, 0, GRID_RES));
    const i = this.idx(gx, gz);
    if (this.goldRichness[i] > 0.12 && this.looseSoil[i] < 0.25) {
      return 'Bijih Emas Kuarsa';
    }
    const depth = this.initialHeights[i] - this.heights[i];
    if (this.looseSoil[i] > 0.18) return 'Tanah Merah Timbunan';
    if (depth > 4.6) return 'Batuan Andesit Dalam';
    if (depth > 2.2) return 'Tanah Liat Padat';
    if (depth > 0.75) return 'Tanah Liat Merah Lembap';
    return 'Tanah Merah Gembur';
  }

  /**
   * Excavates soil using an oriented rectangular excavator-bucket scoop footprint
   * with 5 tooth-rake grooves so dug holes retain crisp shovel shapes.
   */
  public excavateAt(
    wx: number,
    wz: number,
    bucketBottomY: number,
    radius: number,
    maxCapacityRemaining: number,
    fwdX = 0,
    fwdZ = 1,
    cutPowerMult = 1.0,
    halfW = 0.62,
    halfL = 0.76,
    toothGrooveScale = 1.0,
  ): { volumeM3: number; resistance: number; goldMinedM3: number } {
    if (maxCapacityRemaining <= 0.002) return { volumeM3: 0, resistance: 0, goldMinedM3: 0 };

    const fLen = Math.hypot(fwdX, fwdZ) || 1;
    const fx = fwdX / fLen;
    const fz = fwdZ / fLen;
    const rx = -fz;
    const rz = fx;

    const scanR = Math.max(radius, Math.max(halfW, halfL) * 1.45);
    const minIx = Math.max(1, Math.floor((wx - scanR + HALF_SIZE) / CELL_SIZE));
    const maxIx = Math.min(GRID_RES - 1, Math.ceil((wx + scanR + HALF_SIZE) / CELL_SIZE));
    const minIz = Math.max(1, Math.floor((wz - scanR + HALF_SIZE) / CELL_SIZE));
    const maxIz = Math.min(GRID_RES - 1, Math.ceil((wz + scanR + HALF_SIZE) / CELL_SIZE));

    if (minIx > maxIx || minIz > maxIz) return { volumeM3: 0, resistance: 0, goldMinedM3: 0 };

    const cellArea = CELL_SIZE * CELL_SIZE;
    let totalDug = 0;
    let totalGoldDug = 0;
    let maxHardness = 0;

    for (let iz = minIz; iz <= maxIz; iz++) {
      const cz = this.gridToWorldZ(iz);
      for (let ix = minIx; ix <= maxIx; ix++) {
        const cx = this.gridToWorldX(ix);
        const dx = cx - wx;
        const dz = cz - wz;

        // Project onto oriented bucket local frame (across bucket width vs along scoop stroke)
        const acrossW = dx * rx + dz * rz;
        const alongF = dx * fx + dz * fz;
        const u = Math.abs(acrossW) / halfW;
        const v = Math.abs(alongF) / halfL;
        const boxDist = Math.max(u, v);
        if (boxDist > 1.18) continue;

        // Flat floor inside 0.76, crisp sloped trapezoidal trench walls from 0.76..1.18
        const wallSlope = boxDist <= 0.76 ? 0 : (boxDist - 0.76) / 0.42;
        // Forged bucket tooth grooves spaced across the bucket lip (0 for smooth grading blade)
        const toothGroove =
          toothGrooveScale > 0
            ? Math.cos((acrossW / 0.22) * Math.PI * 2) * 0.052 * toothGrooveScale * (1 - wallSlope)
            : 0;

        const i = this.idx(ix, iz);
        const curH = this.heights[i];
        const minH = this.bedrockHeights[i];

        const targetH = Math.max(minH, bucketBottomY + wallSlope * wallSlope * 0.34 + toothGroove);
        if (curH > targetH) {
          const depth = Math.max(0, this.initialHeights[i] - curH);
          const looseFactor = this.looseSoil[i] > 0.05 ? 0.5 : 1.0;
          const hardness = THREE.MathUtils.clamp((0.04 + depth * 0.055) * looseFactor, 0.03, 0.34);
          maxHardness = Math.max(maxHardness, hardness);

          const rawCut = Math.min(curH - targetH, 0.68 * (1.24 - hardness * 0.32) * cutPowerMult);
          const cutVol = rawCut * cellArea;
          const allowedVol = Math.min(cutVol, maxCapacityRemaining - totalDug);
          if (allowedVol <= 0.0004) break;

          const actualDrop = allowedVol / cellArea;
          const prevLoose = this.looseSoil[i];
          this.heights[i] = curH - actualDrop;
          this.looseSoil[i] = Math.max(0, prevLoose - actualDrop);
          const virginDrop = Math.max(0, actualDrop - prevLoose);
          if (this.goldRichness[i] > 0.05 && virginDrop > 0) {
            const oreWeight = Math.min(1, this.goldRichness[i] * 1.15);
            totalGoldDug += virginDrop * cellArea * oreWeight;
            this.goldRichness[i] = Math.max(0.15, this.goldRichness[i] - virginDrop * 0.09);
          }
          this.scrapeMarks[i] = Math.min(
            1,
            Math.max(this.scrapeMarks[i], 0.55 + (1 - wallSlope) * 0.45),
          );
          totalDug += allowedVol;
        }
      }
      if (totalDug >= maxCapacityRemaining) break;
    }

    if (totalDug > 0.001) {
      // Single gentle slump pass preserves crisp excavator-scoop edges and tooth tracks
      this.relaxSoilRegion(minIx - 2, maxIx + 2, minIz - 2, maxIz + 2, 1);
      this.markDirty(minIx - 3, maxIx + 3, minIz - 3, maxIz + 3);
    }

    return { volumeM3: totalDug, resistance: maxHardness, goldMinedM3: totalGoldDug };
  }

  /**
   * Deposits soil directly at a world coordinate (e.g., from falling soil particles).
   */
  public depositSoilAt(wx: number, wz: number, volumeM3: number, radius = 1.3): void {
    if (volumeM3 <= 0) return;

    const minIx = Math.max(1, Math.floor((wx - radius + HALF_SIZE) / CELL_SIZE));
    const maxIx = Math.min(GRID_RES - 1, Math.ceil((wx + radius + HALF_SIZE) / CELL_SIZE));
    const minIz = Math.max(1, Math.floor((wz - radius + HALF_SIZE) / CELL_SIZE));
    const maxIz = Math.min(GRID_RES - 1, Math.ceil((wz + radius + HALF_SIZE) / CELL_SIZE));

    if (minIx > maxIx || minIz > maxIz) return;

    let weightSum = 0;
    for (let iz = minIz; iz <= maxIz; iz++) {
      const cz = this.gridToWorldZ(iz);
      for (let ix = minIx; ix <= maxIx; ix++) {
        const cx = this.gridToWorldX(ix);
        const dist = Math.hypot(cx - wx, cz - wz);
        if (dist < radius) weightSum += 1 - dist / radius;
      }
    }
    if (weightSum <= 0.001) return;

    const cellArea = CELL_SIZE * CELL_SIZE;
    const heightBudget = volumeM3 / cellArea;

    for (let iz = minIz; iz <= maxIz; iz++) {
      const cz = this.gridToWorldZ(iz);
      for (let ix = minIx; ix <= maxIx; ix++) {
        const cx = this.gridToWorldX(ix);
        const dist = Math.hypot(cx - wx, cz - wz);
        if (dist < radius) {
          const w = (1 - dist / radius) / weightSum;
          const addH = heightBudget * w;
          const i = this.idx(ix, iz);
          this.heights[i] += addH;
          this.looseSoil[i] += addH;
        }
      }
    }

    this.relaxSoilRegion(minIx - 2, maxIx + 2, minIz - 2, maxIz + 2, 2);
    this.markDirty(minIx - 3, maxIx + 3, minIz - 3, maxIz + 3);
  }

  /**
   * Angle-of-repose slumping: soil slides down slopes steeper than MAX_REPOSE_SLOPE.
   */
  private relaxSoilRegion(
    minIx: number,
    maxIx: number,
    minIz: number,
    maxIz: number,
    iterations: number,
  ): void {
    const x0 = Math.max(1, minIx);
    const x1 = Math.min(GRID_RES - 1, maxIx);
    const z0 = Math.max(1, minIz);
    const z1 = Math.min(GRID_RES - 1, maxIz);
    const maxDiff = MAX_REPOSE_SLOPE * CELL_SIZE;

    for (let iter = 0; iter < iterations; iter++) {
      for (let iz = z0; iz <= z1; iz++) {
        for (let ix = x0; ix <= x1; ix++) {
          const i = this.idx(ix, iz);
          let h = this.heights[i];

          // 4 cardinal neighbors (zero-GC inline checks)
          const niL = i - 1;
          const diffL = h - this.heights[niL];
          if (diffL > maxDiff) {
            const t = (diffL - maxDiff) * 0.22;
            h -= t;
            this.heights[i] = h;
            this.heights[niL] += t;
            this.looseSoil[niL] += t * 0.8;
          }

          const niR = i + 1;
          const diffR = h - this.heights[niR];
          if (diffR > maxDiff) {
            const t = (diffR - maxDiff) * 0.22;
            h -= t;
            this.heights[i] = h;
            this.heights[niR] += t;
            this.looseSoil[niR] += t * 0.8;
          }

          const niD = i - VERTS_PER_ROW;
          const diffD = h - this.heights[niD];
          if (diffD > maxDiff) {
            const t = (diffD - maxDiff) * 0.22;
            h -= t;
            this.heights[i] = h;
            this.heights[niD] += t;
            this.looseSoil[niD] += t * 0.8;
          }

          const niU = i + VERTS_PER_ROW;
          const diffU = h - this.heights[niU];
          if (diffU > maxDiff) {
            const t = (diffU - maxDiff) * 0.22;
            h -= t;
            this.heights[i] = h;
            this.heights[niU] += t;
            this.looseSoil[niU] += t * 0.8;
          }
        }
      }
    }
  }

  public spawnSoilParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    volume: number,
    isDust = false,
  ): void {
    const idx = this.particleCursor;
    const p = this.particles[idx];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;

    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.volume = volume;
    p.isDust = isDust;
    p.scale = isDust ? 0.55 + Math.random() * 0.5 : 0.72 + Math.random() * 0.78;
    p.sx = 0.75 + Math.random() * 0.65;
    p.sy = 0.45 + Math.random() * 0.50;
    p.sz = 0.75 + Math.random() * 0.65;
    p.life = isDust ? 0.75 : 3.5;

    // Color each broken clod between dark moist brown, light brown crumbs, or occasional gravel chip
    const rRoll = Math.random();
    if (rRoll < 0.16) {
      // Small crushed gravel chip inside spilled dirt
      const gTint = 0.46 + Math.random() * 0.16;
      _pColor.setRGB(gTint, gTint * 0.94, gTint * 0.85);
    } else {
      const bTint = 0.68 + Math.random() * 0.45;
      _pColor.setRGB(0.56 * bTint, 0.35 * bTint, 0.19 * bTint);
    }
    this.particlesMesh.setColorAt(idx, _pColor);
    if (this.particlesMesh.instanceColor) this.particlesMesh.instanceColor.needsUpdate = true;
  }

  public updateParticles(
    dt: number,
    truckCheck?: (pos: THREE.Vector3, volume: number) => boolean,
    onGroundImpact?: (pos: THREE.Vector3) => void,
  ): void {
    let anyActive = false;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyActive = true;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.particlesMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      if (p.isDust) {
        p.vel.multiplyScalar(0.95);
        p.vel.y += 0.35 * dt;
        p.pos.addScaledVector(p.vel, dt);
        p.scale *= 1 + dt * 0.8;
      } else {
        p.vel.y -= 9.81 * dt;
        p.pos.addScaledVector(p.vel, dt);

        // Check if particle landed inside the Dump Truck bed
        if (truckCheck && truckCheck(p.pos, p.volume)) {
          p.active = false;
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          this.particlesMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }

        const groundY = this.getHeightAt(p.pos.x, p.pos.z);
        if (p.pos.y <= groundY + 0.08) {
          this.depositSoilAt(p.pos.x, p.pos.z, p.volume, 1.15);
          if (p.volume > 0.01) {
            onGroundImpact?.(p.pos);
          }
          p.active = false;
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          this.particlesMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
      }

      _dummy.position.copy(p.pos);
      _dummy.rotation.set(p.life * 3.4 + p.sx, p.life * 2.5 + p.sz, p.life * 1.9);
      _dummy.scale.set(p.scale * p.sx, p.scale * p.sy, p.scale * p.sz);
      _dummy.updateMatrix();
      this.particlesMesh.setMatrixAt(i, _dummy.matrix);
    }

    if (anyActive) {
      this.particlesMesh.instanceMatrix.needsUpdate = true;
    }

    // Flush dirty terrain mesh vertices, colors, and normals once per frame
    if (this.isDirty) {
      this.updateRegionAttributes(
        this.dirtyMinX,
        this.dirtyMaxX,
        this.dirtyMinZ,
        this.dirtyMaxZ,
      );
      this.isDirty = false;
    }
  }

  private markDirty(minX: number, maxX: number, minZ: number, maxZ: number): void {
    const cx0 = Math.max(0, minX);
    const cx1 = Math.min(GRID_RES, maxX);
    const cz0 = Math.max(0, minZ);
    const cz1 = Math.min(GRID_RES, maxZ);

    if (!this.isDirty) {
      this.dirtyMinX = cx0;
      this.dirtyMaxX = cx1;
      this.dirtyMinZ = cz0;
      this.dirtyMaxZ = cz1;
      this.isDirty = true;
    } else {
      this.dirtyMinX = Math.min(this.dirtyMinX, cx0);
      this.dirtyMaxX = Math.max(this.dirtyMaxX, cx1);
      this.dirtyMinZ = Math.min(this.dirtyMinZ, cz0);
      this.dirtyMaxZ = Math.max(this.dirtyMaxZ, cz1);
    }
  }

  private updateRegionAttributes(minX: number, maxX: number, minZ: number, maxZ: number): void {
    const x0 = Math.max(0, minX);
    const x1 = Math.min(GRID_RES, maxX);
    const z0 = Math.max(0, minZ);
    const z1 = Math.min(GRID_RES, maxZ);

    // 1. Update vertex Y & Indonesian laterite soil / tropical grass strata colors
    for (let iz = z0; iz <= z1; iz++) {
      const wz = this.gridToWorldZ(iz);
      for (let ix = x0; ix <= x1; ix++) {
        const wx = this.gridToWorldX(ix);
        const i = this.idx(ix, iz);
        const h = this.heights[i];
        this.posAttr.setY(i, h);

        const dugDepth = this.initialHeights[i] - h;
        const loose = this.looseSoil[i];
        const scrape = this.scrapeMarks[i];

        // Estimate local slope from neighbors
        const hxL = this.heights[this.idx(Math.max(0, ix - 1), iz)];
        const hxR = this.heights[this.idx(Math.min(GRID_RES, ix + 1), iz)];
        const hzD = this.heights[this.idx(ix, Math.max(0, iz - 1))];
        const hzU = this.heights[this.idx(ix, Math.min(GRID_RES, iz + 1))];
        const slope = Math.hypot(hxR - hxL, hzU - hzD) / (2 * CELL_SIZE);

        // Base Indonesian warm red-brown laterite topsoil (Tanah Merah / Latosol)
        let r = 0.58;
        let g = 0.32;
        let b = 0.17;

        // Quarry cliff / steep hillside red-brown earth & volcanic scree
        if (slope > 0.44 || h > 4.2) {
          const rockT = THREE.MathUtils.clamp((slope - 0.38) * 1.2 + (h - 4.0) * 0.06, 0, 0.72);
          r = THREE.MathUtils.lerp(r, 0.44, rockT);
          g = THREE.MathUtils.lerp(g, 0.27, rockT);
          b = THREE.MathUtils.lerp(b, 0.17, rockT);
        }

        // Lush Indonesian tropical grass & scrub on undisturbed outer slopes & mountain flanks
        const distFromCenter = Math.hypot(wx, wz);
        const roadX = getHighwayCenterX(wz);
        const distToRoad = Math.abs(wx - roadX);
        const onConnectorRoad = wx >= 34 && wx <= roadX && Math.abs(wz + 12) < 5.0;
        const onRoadShoulder = distToRoad < 9.2 || onConnectorRoad;
        const goldRich = this.goldRichness[i];
        const onGoldZone = isOnGoldMineZone(wx, wz, 0.5);

        const onRiverZone = isOnRiverCorridor(wx, wz, 2.2);
        const waterY = getRiverSurfaceY(wx);
        const dRiver = Math.abs(wz - getRiverCenterZ(wx));
        const rhw = getRiverHalfWidth(wx);
        const onPanningBar = wx >= 81.5 && wx <= 106.5 && wz >= 37.5 && wz <= 45.2;

        if (goldRich > 0.05) {
          // Mineral-rich ochre & gleaming gold-quartz ore bench on the eastern mountain hill
          const veinWave = 0.5 + 0.5 * Math.sin(wx * 0.85 + wz * 0.68);
          const goldStreak = veinWave > 0.58 ? THREE.MathUtils.smoothstep(veinWave, 0.58, 0.92) : 0;
          r = THREE.MathUtils.lerp(r, 0.72 + goldStreak * 0.22, goldRich * 0.9);
          g = THREE.MathUtils.lerp(g, 0.53 + goldStreak * 0.22, goldRich * 0.9);
          b = THREE.MathUtils.lerp(b, 0.22 + goldStreak * 0.04, goldRich * 0.9);
        } else if (onRiverZone && dugDepth < 0.08 && loose < 0.05) {
          // Wet pebble banks & shadowed deep teal-stone riverbed
          const waterDepth = Math.max(0, waterY - h);
          const bankGravelT = 1 - THREE.MathUtils.smoothstep(dRiver, rhw * 0.7, rhw + 2.2);
          r = THREE.MathUtils.lerp(r, 0.47, bankGravelT);
          g = THREE.MathUtils.lerp(g, 0.41, bankGravelT);
          b = THREE.MathUtils.lerp(b, 0.32, bankGravelT);
          if (waterDepth > 0.02) {
            const subT = THREE.MathUtils.clamp(waterDepth / 1.15, 0, 1);
            r = THREE.MathUtils.lerp(r, 0.18, subT);
            g = THREE.MathUtils.lerp(g, 0.26, subT);
            b = THREE.MathUtils.lerp(b, 0.25, subT);
          }
        } else if (onPanningBar && dugDepth < 0.06 && loose < 0.05) {
          // Alluvial gold-sand panning gravel terrace beside the traditional sluices
          const speck = 0.5 + 0.5 * Math.sin(wx * 1.4 + wz * 1.2);
          r = THREE.MathUtils.lerp(r, 0.58 + speck * 0.06, 0.85);
          g = THREE.MathUtils.lerp(g, 0.48 + speck * 0.04, 0.85);
          b = THREE.MathUtils.lerp(b, 0.33, 0.85);
        } else if ((onRoadShoulder || onGoldZone) && dugDepth < 0.06 && loose < 0.05) {
          // Compacted sirtu / crushed stone road shoulder, quarry access & mine ramp
          const gravelT = onConnectorRoad
            ? 1 - THREE.MathUtils.smoothstep(Math.abs(wz + 12), 3.2, 5.0)
            : onGoldZone
              ? 0.82
              : 1 - THREE.MathUtils.smoothstep(distToRoad, 6.8, 9.2);
          r = THREE.MathUtils.lerp(r, 0.44, gravelT);
          g = THREE.MathUtils.lerp(g, 0.40, gravelT);
          b = THREE.MathUtils.lerp(b, 0.34, gravelT);
        } else if (dugDepth < 0.04 && loose < 0.05 && scrape < 0.05 && slope < 0.82) {
          const outerT = THREE.MathUtils.smoothstep(distFromCenter, 29, 46);
          const mtnGreenBoost = wx > roadX + 8 ? THREE.MathUtils.smoothstep(wx - (roadX + 8), 0, 14) * 0.85 : 0;
          const patchNoise = 0.5 + 0.5 * Math.sin(wx * 0.16 + Math.cos(wz * 0.13) * 1.4);
          let yardClearing = 0;
          for (let p = 0; p < DynamicTerrain.VILLAGE_TERRACE_PADS.length; p++) {
            const [vx, vz] = DynamicTerrain.VILLAGE_TERRACE_PADS[p];
            const vd = Math.hypot(wx - vx, wz - vz);
            if (vd < 5.2) {
              yardClearing = Math.max(yardClearing, 1 - THREE.MathUtils.smoothstep(vd, 2.8, 5.2));
            }
          }
          const logDist = Math.hypot(wx - LOGGING_YARD_CENTER.x, wz - LOGGING_YARD_CENTER.y);
          if (logDist < LOGGING_YARD_RADIUS + 1.5) {
            yardClearing = Math.max(
              yardClearing,
              1 - THREE.MathUtils.smoothstep(logDist, LOGGING_YARD_RADIUS - 2.5, LOGGING_YARD_RADIUS + 1.5),
            );
          }
          const palmDist = Math.hypot(wx - PALM_ZONE_CENTER.x, wz - PALM_ZONE_CENTER.y);
          if (palmDist < PALM_ZONE_RADIUS + 1.0) {
            yardClearing = Math.max(
              yardClearing,
              0.52 * (1 - THREE.MathUtils.smoothstep(palmDist, PALM_ZONE_RADIUS - 3.5, PALM_ZONE_RADIUS + 1.0)),
            );
          }
          const baseCoverage = Math.max(outerT, mtnGreenBoost);
          const grassT = baseCoverage * THREE.MathUtils.clamp(0.65 + patchNoise * 0.35 - Math.max(0, slope - 0.55) * 0.65, 0, 0.94) * (1 - yardClearing * 0.92);
          if (grassT > 0.01) {
            const gr = 0.21 + patchNoise * 0.06;
            const gg = 0.38 + patchNoise * 0.07;
            const gb = 0.13 + patchNoise * 0.03;
            r = THREE.MathUtils.lerp(r, gr, grassT);
            g = THREE.MathUtils.lerp(g, gg, grassT);
            b = THREE.MathUtils.lerp(b, gb, grassT);
          }
          if (logDist < LOGGING_YARD_RADIUS - 1.0) {
            const dirtT = 1 - THREE.MathUtils.smoothstep(logDist, LOGGING_YARD_RADIUS - 4.0, LOGGING_YARD_RADIUS - 1.0);
            r = THREE.MathUtils.lerp(r, 0.45, dirtT * 0.35);
            g = THREE.MathUtils.lerp(g, 0.29, dirtT * 0.35);
            b = THREE.MathUtils.lerp(b, 0.17, dirtT * 0.35);
          }
          if (palmDist < PALM_ZONE_RADIUS - 1.2) {
            const palmDirtT = 1 - THREE.MathUtils.smoothstep(palmDist, PALM_ZONE_RADIUS - 5.0, PALM_ZONE_RADIUS - 1.2);
            r = THREE.MathUtils.lerp(r, 0.38, palmDirtT * 0.28);
            g = THREE.MathUtils.lerp(g, 0.31, palmDirtT * 0.28);
            b = THREE.MathUtils.lerp(b, 0.16, palmDirtT * 0.28);
          }
        }

        // Exposed moist dark red-brown laterite clay & crisp bucket-scraped pit walls when excavated
        if (dugDepth > 0.03 || scrape > 0.05) {
          const clayT = THREE.MathUtils.clamp(Math.max(dugDepth / 1.05, scrape * 0.65), 0, 1);
          r = THREE.MathUtils.lerp(r, 0.41, clayT);
          g = THREE.MathUtils.lerp(g, 0.19, clayT);
          b = THREE.MathUtils.lerp(b, 0.09, clayT);

          // Crisp shadow-edged cut walls & tooth-scar contrast inside dug trenches
          const wallDarken = slope > 0.28 ? THREE.MathUtils.clamp((slope - 0.28) * 0.55, 0, 0.32) : 0;
          const scarGrain = scrape * (Math.sin(ix * 2.4 + iz * 1.9) * 0.045);
          r = THREE.MathUtils.clamp(r * (1 - wallDarken) + scarGrain, 0.12, 0.85);
          g = THREE.MathUtils.clamp(g * (1 - wallDarken) + scarGrain * 0.7, 0.08, 0.75);
          b = THREE.MathUtils.clamp(b * (1 - wallDarken) + scarGrain * 0.45, 0.05, 0.65);

          if (dugDepth > 2.2) {
            const bedT = THREE.MathUtils.clamp((dugDepth - 2.2) / 2.2, 0, 1);
            r = THREE.MathUtils.lerp(r, 0.26, bedT);
            g = THREE.MathUtils.lerp(g, 0.15, bedT);
            b = THREE.MathUtils.lerp(b, 0.09, bedT);
          }
          if (dugDepth > 4.4) {
            const deepT = THREE.MathUtils.clamp((dugDepth - 4.4) / 2.4, 0, 1);
            r = THREE.MathUtils.lerp(r, 0.17, deepT);
            g = THREE.MathUtils.lerp(g, 0.16, deepT);
            b = THREE.MathUtils.lerp(b, 0.15, deepT);
          }
        }

        // Fresh loose dumped red-brown earth pile
        if (loose > 0.06) {
          const looseT = THREE.MathUtils.clamp(loose / 0.8, 0, 0.9);
          r = THREE.MathUtils.lerp(r, 0.54, looseT);
          g = THREE.MathUtils.lerp(g, 0.30, looseT);
          b = THREE.MathUtils.lerp(b, 0.15, looseT);
        }

        this.colAttr.setXYZ(i, r, g, b);
      }
    }

    // 2. Recompute vertex normals inside dirty region smoothly
    const nx0 = Math.max(1, x0);
    const nx1 = Math.min(GRID_RES - 1, x1);
    const nz0 = Math.max(1, z0);
    const nz1 = Math.min(GRID_RES - 1, z1);

    for (let iz = nz0; iz <= nz1; iz++) {
      for (let ix = nx0; ix <= nx1; ix++) {
        const i = this.idx(ix, iz);
        const hL = this.heights[this.idx(ix - 1, iz)];
        const hR = this.heights[this.idx(ix + 1, iz)];
        const hD = this.heights[this.idx(ix, iz - 1)];
        const hU = this.heights[this.idx(ix, iz + 1)];

        _pA.set(hL - hR, 2.0 * CELL_SIZE, hD - hU).normalize();
        this.normAttr.setXYZ(i, _pA.x, _pA.y, _pA.z);
      }
    }

    // Partial GPU buffer upload covering only modified Z rows [z0..z1]
    const startFloat = z0 * VERTS_PER_ROW * 3;
    const countFloat = (z1 - z0 + 1) * VERTS_PER_ROW * 3;

    this.posAttr.clearUpdateRanges();
    this.posAttr.addUpdateRange(startFloat, countFloat);
    this.posAttr.needsUpdate = true;

    this.colAttr.clearUpdateRanges();
    this.colAttr.addUpdateRange(startFloat, countFloat);
    this.colAttr.needsUpdate = true;

    this.normAttr.clearUpdateRanges();
    this.normAttr.addUpdateRange(startFloat, countFloat);
    this.normAttr.needsUpdate = true;
  }

  /**
   * Evaluate Mission 1 (Trench Excavation in Zone A) completion [0..100].
   */
  public evaluateTrenchProgress(): number {
    const cx = DynamicTerrain.TRENCH_CENTER.x;
    const cz = DynamicTerrain.TRENCH_CENTER.y;
    const hl = DynamicTerrain.TRENCH_HALF_LEN;
    const hw = DynamicTerrain.TRENCH_HALF_WID;

    let sampleCount = 0;
    let progressSum = 0;

    for (let x = cx - hl; x <= cx + hl; x += 1.5) {
      for (let z = cz - hw; z <= cz + hw; z += 1.0) {
        const ix = Math.round((x + HALF_SIZE) / CELL_SIZE);
        const iz = Math.round((z + HALF_SIZE) / CELL_SIZE);
        const i = this.idx(ix, iz);
        const dug = Math.max(0, this.initialHeights[i] - this.heights[i]);
        progressSum += THREE.MathUtils.clamp(dug / DynamicTerrain.TRENCH_TARGET_DEPTH, 0, 1);
        sampleCount++;
      }
    }

    return sampleCount > 0 ? Math.round((progressSum / sampleCount) * 100) : 0;
  }

  /**
   * Evaluate Mission 3 (Site Grading Mound in Zone C) completion [0..100].
   */
  public evaluateGradingProgress(): number {
    const cx = DynamicTerrain.GRADING_CENTER.x;
    const cz = DynamicTerrain.GRADING_CENTER.y;
    const r = DynamicTerrain.GRADING_RADIUS;

    let sampleCount = 0;
    let levelScore = 0;

    for (let x = cx - r; x <= cx + r; x += 1.5) {
      for (let z = cz - r; z <= cz + r; z += 1.5) {
        if (Math.hypot(x - cx, z - cz) > r) continue;
        const h = this.getHeightAt(x, z);
        const err = Math.abs(h - DynamicTerrain.GRADING_TARGET_Y);
        levelScore += THREE.MathUtils.clamp(1 - err / 1.4, 0, 1);
        sampleCount++;
      }
    }

    return sampleCount > 0 ? Math.round((levelScore / sampleCount) * 100) : 0;
  }

  /**
   * Evaluate Mission 4 (Retention Basin in Zone D) completion [0..100].
   */
  public evaluateBasinProgress(): number {
    const cx = DynamicTerrain.BASIN_CENTER.x;
    const cz = DynamicTerrain.BASIN_CENTER.y;
    const r = DynamicTerrain.BASIN_RADIUS - 0.35;

    let sampleCount = 0;
    let progressSum = 0;

    for (let x = cx - r; x <= cx + r; x += 1.2) {
      for (let z = cz - r; z <= cz + r; z += 1.2) {
        if (Math.hypot(x - cx, z - cz) > r) continue;
        const ix = Math.round((x + HALF_SIZE) / CELL_SIZE);
        const iz = Math.round((z + HALF_SIZE) / CELL_SIZE);
        const i = this.idx(ix, iz);
        const dug = Math.max(0, this.initialHeights[i] - this.heights[i]);
        progressSum += THREE.MathUtils.clamp(dug / DynamicTerrain.BASIN_TARGET_DEPTH, 0, 1);
        sampleCount++;
      }
    }

    return sampleCount > 0 ? Math.round((progressSum / sampleCount) * 100) : 0;
  }

  /**
   * Evaluate Mission 5 (Embankment Build in Zone E) completion [0..100].
   */
  public evaluateEmbankmentProgress(): number {
    const cx = DynamicTerrain.EMBANKMENT_CENTER.x;
    const cz = DynamicTerrain.EMBANKMENT_CENTER.y;
    const hw = DynamicTerrain.EMBANKMENT_HALF_W;
    const hl = DynamicTerrain.EMBANKMENT_HALF_L;

    let sampleCount = 0;
    let fillSum = 0;

    for (let x = cx - hw; x <= cx + hw; x += 1.0) {
      for (let z = cz - hl; z <= cz + hl; z += 1.25) {
        const ix = Math.round((x + HALF_SIZE) / CELL_SIZE);
        const iz = Math.round((z + HALF_SIZE) / CELL_SIZE);
        const i = this.idx(ix, iz);
        const built = Math.max(0, this.heights[i] - this.initialHeights[i]);
        fillSum += THREE.MathUtils.clamp(built / DynamicTerrain.EMBANKMENT_TARGET_H, 0, 1);
        sampleCount++;
      }
    }

    return sampleCount > 0 ? Math.round((fillSum / sampleCount) * 100) : 0;
  }

  private restoreZoneRect(minX: number, maxX: number, minZ: number, maxZ: number, restoreGold = false): void {
    const x0 = Math.max(1, Math.floor((minX + HALF_SIZE) / CELL_SIZE));
    const x1 = Math.min(GRID_RES - 1, Math.ceil((maxX + HALF_SIZE) / CELL_SIZE));
    const z0 = Math.max(1, Math.floor((minZ + HALF_SIZE) / CELL_SIZE));
    const z1 = Math.min(GRID_RES - 1, Math.ceil((maxZ + HALF_SIZE) / CELL_SIZE));
    for (let iz = z0; iz <= z1; iz++) {
      const wz = this.gridToWorldZ(iz);
      for (let ix = x0; ix <= x1; ix++) {
        const wx = this.gridToWorldX(ix);
        const i = this.idx(ix, iz);
        this.heights[i] = this.initialHeights[i];
        this.looseSoil[i] = 0;
        this.scrapeMarks[i] = 0;
        if (restoreGold) {
          const gmDist = Math.hypot(wx - GOLD_MINE_CENTER.x, wz - GOLD_MINE_CENTER.y);
          this.goldRichness[i] =
            gmDist <= GOLD_MINE_RADIUS + 1.2
              ? 1.0 - THREE.MathUtils.smoothstep(gmDist, 7.5, GOLD_MINE_RADIUS + 1.2)
              : 0;
        }
      }
    }
    this.markDirty(x0 - 2, x1 + 2, z0 - 2, z1 + 2);
  }

  /**
   * Replenishes a target contract zone smoothly if it was already depleted from an earlier contract,
   * keeping the player's excavations elsewhere on the map intact.
   */
  public prepareJobZone(kind: WorkContractKind): void {
    if (kind === 'quarry_trench' && this.evaluateTrenchProgress() >= 75) {
      const cx = DynamicTerrain.TRENCH_CENTER.x;
      const cz = DynamicTerrain.TRENCH_CENTER.y;
      this.restoreZoneRect(cx - 10, cx + 10, cz - 4.5, cz + 4.5);
    } else if (kind === 'quarry_grading' && this.evaluateGradingProgress() >= 75) {
      const cx = DynamicTerrain.GRADING_CENTER.x;
      const cz = DynamicTerrain.GRADING_CENTER.y;
      this.restoreZoneRect(cx - 9, cx + 9, cz - 9, cz + 9);
    } else if (kind === 'quarry_basin' && this.evaluateBasinProgress() >= 72) {
      const cx = DynamicTerrain.BASIN_CENTER.x;
      const cz = DynamicTerrain.BASIN_CENTER.y;
      this.restoreZoneRect(cx - 8, cx + 8, cz - 8, cz + 8);
    } else if (kind === 'quarry_embankment' && this.evaluateEmbankmentProgress() >= 72) {
      const cx = DynamicTerrain.EMBANKMENT_CENTER.x;
      const cz = DynamicTerrain.EMBANKMENT_CENTER.y;
      this.restoreZoneRect(cx - 6, cx + 11, cz - 8, cz + 8);
    } else if (kind === 'gold_extract' || kind === 'gold_bulk') {
      // Refresh eastern gold-quartz vein strata & rock bench if mined out
      this.restoreZoneRect(
        GOLD_MINE_CENTER.x - GOLD_MINE_RADIUS - 2,
        GOLD_MINE_CENTER.x + GOLD_MINE_RADIUS + 2,
        GOLD_MINE_CENTER.y - GOLD_MINE_RADIUS - 2,
        GOLD_MINE_CENTER.y + GOLD_MINE_RADIUS + 2,
        true,
      );
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.outerSkirtMesh.geometry.dispose();
    this.particlesMesh.geometry.dispose();
    (this.particlesMesh.material as THREE.Material).dispose();
  }
}
