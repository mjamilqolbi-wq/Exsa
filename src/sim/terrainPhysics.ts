import * as THREE from 'three';
import { MaterialLibrary } from './materials';

export const TERRAIN_SIZE = 160; // 160m x 160m dynamic diggable quarry
export const GRID_RES = 256; // 256 segments -> 257 x 257 vertices (0.625m per cell, fast GPU upload & crisp cuts)
export const CELL_SIZE = TERRAIN_SIZE / GRID_RES; // 0.625m
export const HALF_SIZE = TERRAIN_SIZE / 2; // 80m
const VERTS_PER_ROW = GRID_RES + 1;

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
  public static readonly TRENCH_TARGET_DEPTH = 1.5;

  public static readonly GRADING_CENTER = new THREE.Vector2(18, 17);
  public static readonly GRADING_RADIUS = 6.5;
  public static readonly GRADING_TARGET_Y = 0.0;

  constructor(materials: MaterialLibrary) {
    const vertCount = VERTS_PER_ROW * VERTS_PER_ROW;
    this.heights = new Float32Array(vertCount);
    this.initialHeights = new Float32Array(vertCount);
    this.bedrockHeights = new Float32Array(vertCount);
    this.looseSoil = new Float32Array(vertCount);
    this.scrapeMarks = new Float32Array(vertCount);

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

  private computeBaseHeight(x: number, z: number): number {
    // Broad quarry topography: flat main pad around origin, rich earth bank in NE, rim hills near edges
    const distFromCenter = Math.hypot(x, z);

    // Natural gentle rolling terrain outside central work pad
    const broadNoise =
      Math.sin(x * 0.045) * Math.cos(z * 0.042) * 1.1 +
      Math.sin((x + z) * 0.09) * 0.35 +
      Math.cos((x - z) * 0.14) * 0.15;

    // Flat central operational basin (r < 28m)
    const basinBlend = THREE.MathUtils.smoothstep(distFromCenter, 20, 44);
    let h = broadNoise * basinBlend;

    // Quarry rim terraced embankment near perimeter (r > 52m)
    if (distFromCenter > 50) {
      const rimT = THREE.MathUtils.smoothstep(distFromCenter, 50, 78);
      // Terraced quarry benches
      const rawRim = rimT * 11.5;
      const terrace = Math.floor(rawRim / 2.8) * 2.8 + (rawRim % 2.8) * 0.45;
      h += terrace + Math.sin(x * 0.18 + z * 0.15) * rimT * 0.9;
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

    // Keep immediate spawn pad & truck parking pad level
    const spawnFlat = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, z), 5.5, 11);
    const truckPadFlat = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - 10, z + 15), 5.0, 9.5);
    const flatWeight = Math.max(spawnFlat, truckPadFlat);
    h = h * (1 - flatWeight);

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
        this.bedrockHeights[i] = -3.8 + Math.sin(wx * 0.12) * Math.cos(wz * 0.12) * 0.4;
        this.looseSoil[i] = 0;
        this.scrapeMarks[i] = 0;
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
    // Ring/skirt geometry surrounding the 160x160 dynamic quarry out to 560x560
    const outerSize = 560;
    const segs = 96;
    const geo = new THREE.PlaneGeometry(outerSize, outerSize, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const ax = Math.abs(x);
      const az = Math.abs(z);

      let y = 0;
      if (ax < HALF_SIZE - 2 && az < HALF_SIZE - 2) {
        // Sink inside playable area so it never pokes through excavated trenches
        y = -12;
      } else {
        const edgeDist = Math.max(ax - HALF_SIZE, az - HALF_SIZE, 0);
        const rimBase = this.computeBaseHeight(
          THREE.MathUtils.clamp(x, -HALF_SIZE, HALF_SIZE),
          THREE.MathUtils.clamp(z, -HALF_SIZE, HALF_SIZE),
        );
        const hills =
          Math.sin(x * 0.024) * Math.cos(z * 0.022) * 14 +
          Math.sin(x * 0.06 + z * 0.05) * 4.5 +
          THREE.MathUtils.smoothstep(edgeDist, 0, 120) * 26;
        y = rimBase + hills * THREE.MathUtils.smoothstep(edgeDist, 0, 18);
      }
      pos.setY(i, y);

      // Rich brown earth near quarry rim transitioning to warm highland earth/forest green-brown
      const greenMix = THREE.MathUtils.clamp((y - 6) / 24, 0, 1);
      cols[i * 3] = THREE.MathUtils.lerp(0.56, 0.29, greenMix);
      cols[i * 3 + 1] = THREE.MathUtils.lerp(0.37, 0.34, greenMix);
      cols[i * 3 + 2] = THREE.MathUtils.lerp(0.21, 0.20, greenMix);
    }

    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    mesh.position.y = -0.05; // Slight offset to avoid Z-fighting at boundary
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

  public getSoilTypeAt(wx: number, wz: number): string {
    const gx = Math.round(THREE.MathUtils.clamp((wx + HALF_SIZE) / CELL_SIZE, 0, GRID_RES));
    const gz = Math.round(THREE.MathUtils.clamp((wz + HALF_SIZE) / CELL_SIZE, 0, GRID_RES));
    const i = this.idx(gx, gz);
    const depth = this.initialHeights[i] - this.heights[i];
    if (this.looseSoil[i] > 0.18) return 'Tanah Coklat Timbunan';
    if (depth > 2.2) return 'Tanah Liat Padat';
    if (depth > 0.75) return 'Tanah Coklat Lembap';
    return 'Tanah Coklat Gembur';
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
  ): { volumeM3: number; resistance: number } {
    if (maxCapacityRemaining <= 0.002) return { volumeM3: 0, resistance: 0 };

    const fLen = Math.hypot(fwdX, fwdZ) || 1;
    const fx = fwdX / fLen;
    const fz = fwdZ / fLen;
    const rx = -fz;
    const rz = fx;

    const scanR = Math.max(radius, 1.35);
    const minIx = Math.max(1, Math.floor((wx - scanR + HALF_SIZE) / CELL_SIZE));
    const maxIx = Math.min(GRID_RES - 1, Math.ceil((wx + scanR + HALF_SIZE) / CELL_SIZE));
    const minIz = Math.max(1, Math.floor((wz - scanR + HALF_SIZE) / CELL_SIZE));
    const maxIz = Math.min(GRID_RES - 1, Math.ceil((wz + scanR + HALF_SIZE) / CELL_SIZE));

    if (minIx > maxIx || minIz > maxIz) return { volumeM3: 0, resistance: 0 };

    const cellArea = CELL_SIZE * CELL_SIZE;
    const halfW = 0.60; // Matches 1.08m steel bucket width + side-cutters
    const halfL = 0.72; // Scoop blade depth along cutting stroke
    let totalDug = 0;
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

        // Flat floor inside 0.78, crisp sloped trapezoidal trench walls from 0.78..1.18
        const wallSlope = boxDist <= 0.76 ? 0 : (boxDist - 0.76) / 0.42;
        // 5 forged bucket tooth grooves spaced at ~0.22m across the bucket lip
        const toothGroove = Math.cos((acrossW / 0.22) * Math.PI * 2) * 0.048 * (1 - wallSlope);

        const i = this.idx(ix, iz);
        const curH = this.heights[i];
        const minH = this.bedrockHeights[i];

        const targetH = Math.max(minH, bucketBottomY + wallSlope * wallSlope * 0.34 + toothGroove);
        if (curH > targetH) {
          const depth = Math.max(0, this.initialHeights[i] - curH);
          const looseFactor = this.looseSoil[i] > 0.05 ? 0.5 : 1.0;
          const hardness = THREE.MathUtils.clamp((0.04 + depth * 0.075) * looseFactor, 0.03, 0.36);
          maxHardness = Math.max(maxHardness, hardness);

          const rawCut = Math.min(curH - targetH, 0.52 * (1.22 - hardness * 0.35));
          const cutVol = rawCut * cellArea;
          const allowedVol = Math.min(cutVol, maxCapacityRemaining - totalDug);
          if (allowedVol <= 0.0004) break;

          const actualDrop = allowedVol / cellArea;
          this.heights[i] = curH - actualDrop;
          this.looseSoil[i] = Math.max(0, this.looseSoil[i] - actualDrop);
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

    return { volumeM3: totalDug, resistance: maxHardness };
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

    // 1. Update vertex Y & strata colors
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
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

        // Base soft brown topsoil (Tanah Coklat Gembur)
        let r = 0.60;
        let g = 0.39;
        let b = 0.22;

        // Quarry cliff / steep slope warm brown hillside earth
        if (slope > 0.44 || h > 4.2) {
          const rockT = THREE.MathUtils.clamp((slope - 0.38) * 1.2 + (h - 4.0) * 0.07, 0, 0.78);
          r = THREE.MathUtils.lerp(r, 0.45, rockT);
          g = THREE.MathUtils.lerp(g, 0.32, rockT);
          b = THREE.MathUtils.lerp(b, 0.22, rockT);
        }

        // Exposed moist dark brown earth & crisp bucket-scraped pit walls when excavated
        if (dugDepth > 0.03 || scrape > 0.05) {
          const clayT = THREE.MathUtils.clamp(Math.max(dugDepth / 1.05, scrape * 0.65), 0, 1);
          r = THREE.MathUtils.lerp(r, 0.38, clayT);
          g = THREE.MathUtils.lerp(g, 0.21, clayT);
          b = THREE.MathUtils.lerp(b, 0.11, clayT);

          // Crisp shadow-edged cut walls & tooth-scar contrast inside dug trenches
          const wallDarken = slope > 0.28 ? THREE.MathUtils.clamp((slope - 0.28) * 0.55, 0, 0.32) : 0;
          const scarGrain = scrape * (Math.sin(ix * 2.4 + iz * 1.9) * 0.045);
          r = THREE.MathUtils.clamp(r * (1 - wallDarken) + scarGrain, 0.12, 0.85);
          g = THREE.MathUtils.clamp(g * (1 - wallDarken) + scarGrain * 0.7, 0.08, 0.75);
          b = THREE.MathUtils.clamp(b * (1 - wallDarken) + scarGrain * 0.45, 0.05, 0.65);

          if (dugDepth > 2.2) {
            const bedT = THREE.MathUtils.clamp((dugDepth - 2.2) / 1.4, 0, 1);
            r = THREE.MathUtils.lerp(r, 0.26, bedT);
            g = THREE.MathUtils.lerp(g, 0.17, bedT);
            b = THREE.MathUtils.lerp(b, 0.10, bedT);
          }
        }

        // Fresh loose dumped brown soil pile
        if (loose > 0.06) {
          const looseT = THREE.MathUtils.clamp(loose / 0.8, 0, 0.9);
          r = THREE.MathUtils.lerp(r, 0.55, looseT);
          g = THREE.MathUtils.lerp(g, 0.34, looseT);
          b = THREE.MathUtils.lerp(b, 0.19, looseT);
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

  public dispose(): void {
    this.geometry.dispose();
    this.outerSkirtMesh.geometry.dispose();
    this.particlesMesh.geometry.dispose();
    (this.particlesMesh.material as THREE.Material).dispose();
  }
}
