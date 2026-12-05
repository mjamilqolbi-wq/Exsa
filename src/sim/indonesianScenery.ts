import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from './materials';
import {
  DynamicTerrain,
  HALF_SIZE,
  HIGHWAY_HALF_WIDTH,
  getHighwayCenterX,
  getHighwayElevationY,
  getRiverSurfaceY,
  isOnGoldMineZone,
  isOnHighwayCorridor,
  isOnLoggingZone,
  isOnPalmZone,
  isOnRiverCorridor,
} from './terrainPhysics';
import { VehicleDamageRig } from './projectVehicles';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _localPos = new THREE.Vector3();

export interface SceneryObbCollider {
  x: number;
  z: number;
  yaw: number;
  halfW: number;
  minL: number;
  maxL: number;
  maxY: number;
}

export interface StaticPoleObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface PlayableTreeObstacle {
  x: number;
  z: number;
  radius: number;
  baseY: number;
  topY: number;
}

export interface VillageHouseSpec {
  x: number;
  z: number;
  yaw: number;
  style: 'gentengCream' | 'gentengSage' | 'kayuSeng' | 'warung';
}

export const INDONESIAN_HOUSE_SITES: readonly VillageHouseSpec[] = [
  { x: -76, z: -24, yaw: 1.25, style: 'gentengCream' },
  { x: -68, z: 18, yaw: 1.65, style: 'gentengSage' },
  { x: -46, z: -72, yaw: 0.45, style: 'kayuSeng' },
  { x: 16, z: -78, yaw: -0.10, style: 'gentengCream' },
  { x: 54, z: -28, yaw: Math.PI * 0.52, style: 'warung' },
  { x: 56, z: 36, yaw: Math.PI * 0.48, style: 'gentengCream' },
  { x: -14, z: 84, yaw: 3.05, style: 'gentengSage' },
];

interface HighwayTruckRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  z: number;
  dir: 1 | -1; // +1 Southbound (+Z), -1 Northbound (-Z)
  laneOffsetX: number;
  baseSpeed: number;
  curSpeed: number;
  collider: SceneryObbCollider;
  damageRig: VehicleDamageRig;
}

function toMergeablePart(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  if (geo.index) geo.dispose();
  if (!nonIndexed.attributes.uv) {
    const count = nonIndexed.attributes.position.count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return nonIndexed;
}

function safeSampleTerrain(x: number, z: number, dist: number, terrain: DynamicTerrain): number {
  if (Math.abs(x) < HALF_SIZE - 1.5 && Math.abs(z) < HALF_SIZE - 1.5) {
    return terrain.getHeightAt(x, z);
  }
  const roadX = getHighwayCenterX(z);
  const roadY = getHighwayElevationY(z);
  const mtnClimb = x > roadX + 8 ? Math.min(48, (x - (roadX + 8)) * 0.55) : 0;
  return Math.max(roadY, 12.5 + Math.max(0, dist - HALF_SIZE) * 0.22) + mtnClimb * 0.6;
}

function isNearHouse(x: number, z: number, minPad = 8.0): boolean {
  for (let i = 0; i < INDONESIAN_HOUSE_SITES.length; i++) {
    const h = INDONESIAN_HOUSE_SITES[i];
    if (Math.hypot(x - h.x, z - h.z) < minPad) return true;
  }
  return false;
}

export class IndonesianScenery {
  public readonly group = new THREE.Group();

  private readonly palmTrunksMesh: THREE.InstancedMesh;
  private readonly palmCrownsMesh: THREE.InstancedMesh;
  private readonly palmNutsMesh: THREE.InstancedMesh;

  private readonly treeTrunksMesh: THREE.InstancedMesh;
  private readonly treeCanopyMesh: THREE.InstancedMesh;

  private readonly bananaStemsMesh: THREE.InstancedMesh;
  private readonly bananaLeavesMesh: THREE.InstancedMesh;

  private readonly grassTuftsMesh: THREE.InstancedMesh;

  private readonly highwayTrucks: HighwayTruckRig[] = [];
  private readonly houseColliders: SceneryObbCollider[] = [];
  private readonly houseGroups: THREE.Group[] = [];
  private readonly bridgeColliders: SceneryObbCollider[] = [];
  private readonly bridgeGroups: THREE.Group[] = [];
  private readonly highwayTruckColliders: SceneryObbCollider[] = [];
  private readonly staticPoleObstacles: StaticPoleObstacle[] = [];
  private readonly playableTreeObstacles: PlayableTreeObstacle[] = [];

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    // 1. Wide 2-lane Indonesian Main Highway beside the eastern mountain + guardrails, signs, PJU lamps & traffic
    this.buildMountainHighway(materials, terrain);
    this.buildHighwayTraffic(materials);

    // 2. Indonesian Village Houses & Roadside Warung Kopi
    this.buildVillageHouses(materials, terrain);

    // 3. Village Utility Poles & Warm Street Lamps
    this.buildUtilityPoles(materials, terrain);

    // 4. Pohon Kelapa (Curved Coconut Palms)
    const palms = this.buildCoconutPalms(terrain);
    this.palmTrunksMesh = palms.trunks;
    this.palmCrownsMesh = palms.crowns;
    this.palmNutsMesh = palms.nuts;
    this.group.add(this.palmTrunksMesh, this.palmCrownsMesh, this.palmNutsMesh);

    // 5. Pohon Tropis Rimbun (Broadleaf Tropical Canopy Trees across expanded valley & mountain slopes)
    const canopyTrees = this.buildTropicalCanopyTrees(terrain);
    this.treeTrunksMesh = canopyTrees.trunks;
    this.treeCanopyMesh = canopyTrees.canopies;
    this.group.add(this.treeTrunksMesh, this.treeCanopyMesh);

    // 6. Rumpun Pohon Pisang (Tropical Banana Tree Clumps)
    const bananas = this.buildBananaClumps(terrain);
    this.bananaStemsMesh = bananas.stems;
    this.bananaLeavesMesh = bananas.leaves;
    this.group.add(this.bananaStemsMesh, this.bananaLeavesMesh);

    // 7. Rumput Alang-alang / Tropical Grass Tufts
    this.grassTuftsMesh = this.buildTropicalGrassTufts(terrain);
    this.group.add(this.grassTuftsMesh);
  }

  private buildMountainHighway(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const zStart = -230;
    const zEnd = 230;
    const segs = 120;
    const roadHalfW = HIGHWAY_HALF_WIDTH;

    // 1. Continuous curved asphalt carriageway mesh following terrain highway spline
    const vertCount = (segs + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = THREE.MathUtils.lerp(zStart, zEnd, t);
      const cx = getHighwayCenterX(z);
      const cy = getHighwayElevationY(z) + 0.08;

      // Tangent dx/dz for exact perpendicular road width
      const dz = 0.5;
      const dx = getHighwayCenterX(z + dz) - getHighwayCenterX(z - dz);
      const len = Math.hypot(dx, dz * 2);
      const nx = (dz * 2) / len; // perpendicular X component pointing East
      const nz = -dx / len; // perpendicular Z component

      const wxL = cx - nx * roadHalfW;
      const wzL = z - nz * roadHalfW;
      const wxR = cx + nx * roadHalfW;
      const wzR = z + nz * roadHalfW;

      const vIdx = i * 2;
      positions[vIdx * 3] = wxL;
      positions[vIdx * 3 + 1] = cy;
      positions[vIdx * 3 + 2] = wzL;

      positions[(vIdx + 1) * 3] = wxR;
      positions[(vIdx + 1) * 3 + 1] = cy;
      positions[(vIdx + 1) * 3 + 2] = wzR;

      const vUv = (z - zStart) / 14;
      uvs[vIdx * 2] = 0;
      uvs[vIdx * 2 + 1] = vUv;
      uvs[(vIdx + 1) * 2] = 1;
      uvs[(vIdx + 1) * 2 + 1] = vUv;

      if (i < segs) {
        const a = vIdx;
        const b = vIdx + 1;
        const c = vIdx + 2;
        const d = vIdx + 3;
        indices.push(a, c, b, b, c, d);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();
    this.ownGeometries.push(roadGeo);

    const roadMesh = new THREE.Mesh(roadGeo, materials.asphaltRoad);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    // 2. Paved junction bell-mouth apron connecting quarry haul road (z = -12) onto highway
    const jx = getHighwayCenterX(-12);
    const apronSegs = 12;
    const apronPos = new Float32Array((apronSegs + 1) * 2 * 3);
    const apronUvs = new Float32Array((apronSegs + 1) * 2 * 2);
    const apronIdx: number[] = [];
    for (let i = 0; i <= apronSegs; i++) {
      const u = i / apronSegs;
      const x = THREE.MathUtils.lerp(49.5, jx - roadHalfW + 0.45, u);
      const halfSpanZ = THREE.MathUtils.lerp(3.4, 5.2, Math.pow(u, 1.4));
      const y = terrain.getHeightAt(x, -12) + 0.055;
      const vi = i * 2;
      apronPos[vi * 3] = x;
      apronPos[vi * 3 + 1] = y;
      apronPos[vi * 3 + 2] = -12 - halfSpanZ;
      apronPos[(vi + 1) * 3] = x;
      apronPos[(vi + 1) * 3 + 1] = y;
      apronPos[(vi + 1) * 3 + 2] = -12 + halfSpanZ;
      apronUvs[vi * 2] = 0.08;
      apronUvs[vi * 2 + 1] = u * 1.4;
      apronUvs[(vi + 1) * 2] = 0.22;
      apronUvs[(vi + 1) * 2 + 1] = u * 1.4;
      if (i < apronSegs) {
        apronIdx.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
      }
    }
    const apronGeo = new THREE.BufferGeometry();
    apronGeo.setAttribute('position', new THREE.BufferAttribute(apronPos, 3));
    apronGeo.setAttribute('uv', new THREE.BufferAttribute(apronUvs, 2));
    apronGeo.setIndex(apronIdx);
    apronGeo.computeVertexNormals();
    this.ownGeometries.push(apronGeo);
    const apronMesh = new THREE.Mesh(apronGeo, materials.asphaltRoad);
    apronMesh.receiveShadow = true;
    this.group.add(apronMesh);

    // 3. Steel W-Beam Highway Guardrails (West edge, leaving quarry junction open) + Mountain Side Concrete Curb
    const postGeo = new THREE.BoxGeometry(0.14, 0.86, 0.14);
    const railSegGeo = new THREE.BoxGeometry(0.08, 0.24, 3.7);
    const curbBlockGeo = new THREE.BoxGeometry(0.42, 0.36, 3.85);
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      roughness: 0.90,
      metalness: 0.04,
    });
    this.ownGeometries.push(postGeo, railSegGeo, curbBlockGeo);
    this.ownMaterials.push(concreteMat);

    const guardPosts: THREE.BufferGeometry[] = [];
    const guardRails: THREE.BufferGeometry[] = [];
    const curbBlocks: THREE.BufferGeometry[] = [];

    for (let z = -140; z <= 140; z += 3.6) {
      const cx = getHighwayCenterX(z);
      const cy = getHighwayElevationY(z);
      const dx = getHighwayCenterX(z + 0.5) - getHighwayCenterX(z - 0.5);
      const yaw = Math.atan2(dx, 1.0);
      const onBridgeSpan = z >= 43.2 && z <= 58.8;

      if (!onBridgeSpan) {
        // East side concrete drainage curb hugging mountain foot
        const curb = curbBlockGeo.clone();
        curb.rotateY(yaw);
        curb.translate(cx + roadHalfW + 0.38, cy + 0.14, z);
        curbBlocks.push(toMergeablePart(curb));
      }

      // Leave gap on west edge at quarry entrance [-19.5 .. -4.5] and across river bridge [43.2 .. 58.8]
      if ((z >= -19.5 && z <= -4.5) || onBridgeSpan) continue;

      const gx = cx - roadHalfW - 0.48;
      const post = postGeo.clone();
      post.rotateY(yaw);
      post.translate(gx, cy + 0.42, z);
      guardPosts.push(toMergeablePart(post));

      // Guardrail span beam
      const nextZ = z + 3.6;
      if (
        nextZ <= 140 &&
        !(nextZ >= -19.5 && nextZ <= -4.5) &&
        !(nextZ >= 43.2 && nextZ <= 58.8)
      ) {
        const midZ = z + 1.8;
        const mx = getHighwayCenterX(midZ) - roadHalfW - 0.44;
        const my = getHighwayElevationY(midZ) + 0.62;
        const mdx = getHighwayCenterX(midZ + 0.5) - getHighwayCenterX(midZ - 0.5);
        const rail = railSegGeo.clone();
        rail.rotateY(Math.atan2(mdx, 1.0));
        rail.translate(mx, my, midZ);
        guardRails.push(toMergeablePart(rail));
      }
    }

    if (guardPosts.length > 0) {
      const mergedPosts = mergeGeometries(guardPosts, false)!;
      guardPosts.forEach((g) => g.dispose());
      this.ownGeometries.push(mergedPosts);
      const postsMesh = new THREE.Mesh(mergedPosts, materials.darkChassis);
      postsMesh.castShadow = true;
      this.group.add(postsMesh);
    }
    if (guardRails.length > 0) {
      const mergedRails = mergeGeometries(guardRails, false)!;
      guardRails.forEach((g) => g.dispose());
      this.ownGeometries.push(mergedRails);
      const railsMesh = new THREE.Mesh(mergedRails, materials.gunmetalSteel);
      railsMesh.castShadow = true;
      this.group.add(railsMesh);
    }
    if (curbBlocks.length > 0) {
      const mergedCurb = mergeGeometries(curbBlocks, false)!;
      curbBlocks.forEach((g) => g.dispose());
      this.ownGeometries.push(mergedCurb);
      const curbMesh = new THREE.Mesh(mergedCurb, concreteMat);
      curbMesh.receiveShadow = true;
      this.group.add(curbMesh);
    }

    // 3b. Highway River Bridge ("Jembatan Sungai Tambang") spanning z = 43.2 .. 58.8
    this.buildHighwayRiverBridge(materials, concreteMat, roadHalfW);

    // 4. Indonesian Highway PJU Street Lamps along western shoulder
    const pjuPoleGeo = new THREE.CylinderGeometry(0.11, 0.17, 8.8, 8);
    const pjuArmGeo = new THREE.BoxGeometry(2.1, 0.11, 0.11);
    const pjuHeadGeo = new THREE.BoxGeometry(0.68, 0.13, 0.34);
    this.ownGeometries.push(pjuPoleGeo, pjuArmGeo, pjuHeadGeo);

    for (let z = -132; z <= 132; z += 26) {
      if ((z > -20 && z < -4) || (z > 41 && z < 61)) continue;
      const cx = getHighwayCenterX(z);
      const cy = getHighwayElevationY(z);
      const dx = getHighwayCenterX(z + 0.5) - getHighwayCenterX(z - 0.5);
      const roadYaw = Math.atan2(dx, 1.0);

      const pju = new THREE.Group();
      pju.position.set(cx - roadHalfW - 1.15, cy, z);
      pju.rotation.y = roadYaw;

      const pole = new THREE.Mesh(pjuPoleGeo, materials.gunmetalSteel);
      pole.position.y = 4.35;
      pole.castShadow = true;

      const arm = new THREE.Mesh(pjuArmGeo, materials.gunmetalSteel);
      arm.position.set(1.0, 8.55, 0);
      arm.rotation.z = 0.18;

      const head = new THREE.Mesh(pjuHeadGeo, materials.villageLampGlow);
      head.position.set(1.98, 8.68, 0);

      pju.add(pole, arm, head);
      this.group.add(pju);
      this.staticPoleObstacles.push({
        x: cx - roadHalfW - 1.15,
        z,
        radius: 0.34,
      });
    }

    // 5. Yellow Warning Road Signs ("HATI-HATI KENDARAAN PROYEK") approaching quarry junction
    const signPostGeo = new THREE.CylinderGeometry(0.055, 0.06, 2.9, 8);
    const signBoardGeo = new THREE.BoxGeometry(1.15, 1.15, 0.06);
    this.ownGeometries.push(signPostGeo, signBoardGeo);

    [
      { z: -26, yawOffset: 0 },
      { z: 3, yawOffset: Math.PI },
    ].forEach(({ z, yawOffset }) => {
      const sx = getHighwayCenterX(z) - roadHalfW - 1.45;
      const sy = getHighwayElevationY(z);
      const signGrp = new THREE.Group();
      signGrp.position.set(sx, sy, z);
      signGrp.rotation.y = yawOffset;

      const post = new THREE.Mesh(signPostGeo, materials.gunmetalSteel);
      post.position.y = 1.45;
      post.castShadow = true;

      const board = new THREE.Mesh(signBoardGeo, materials.roadSignYellow);
      board.position.set(0, 2.55, 0);
      board.rotation.z = Math.PI / 4;
      board.castShadow = true;

      signGrp.add(post, board);
      this.group.add(signGrp);
      this.staticPoleObstacles.push({
        x: sx,
        z,
        radius: 0.35,
      });
    });
  }

  private buildHighwayRiverBridge(
    materials: MaterialLibrary,
    concreteMat: THREE.MeshStandardMaterial,
    roadHalfW: number,
  ): void {
    const zMid = 51.0;
    const spanLen = 15.8;
    const cx = getHighwayCenterX(zMid);
    const cy = getHighwayElevationY(zMid);
    const dx = getHighwayCenterX(zMid + 1.0) - getHighwayCenterX(zMid - 1.0);
    const yaw = Math.atan2(dx, 2.0);
    const waterY = getRiverSurfaceY(cx);

    const bridgeGrp = new THREE.Group();
    bridgeGrp.position.set(cx, cy, zMid);
    bridgeGrp.rotation.y = yaw;

    // Reinforced Concrete Deck Apron underneath Asphalt + Steel I-Beams
    const deckGeo = new THREE.BoxGeometry(roadHalfW * 2 + 1.4, 0.38, spanLen);
    const girderGeo = new THREE.BoxGeometry(0.38, 0.62, spanLen - 0.3);
    const parapetGeo = new THREE.BoxGeometry(0.36, 1.05, spanLen);
    const topRailGeo = new THREE.BoxGeometry(0.18, 0.16, spanLen);
    const pierGeo = new THREE.BoxGeometry(1.15, Math.max(2.6, cy - waterY + 2.4), 1.35);
    const pierCapGeo = new THREE.BoxGeometry(roadHalfW * 2 + 0.8, 0.45, 1.45);
    const reflectorGeo = new THREE.BoxGeometry(0.24, 0.42, 0.24);

    this.ownGeometries.push(
      deckGeo,
      girderGeo,
      parapetGeo,
      topRailGeo,
      pierGeo,
      pierCapGeo,
      reflectorGeo,
    );

    const deck = new THREE.Mesh(deckGeo, concreteMat);
    deck.position.set(0, -0.14, 0);
    deck.receiveShadow = true;
    deck.castShadow = true;
    bridgeGrp.add(deck);

    [-4.8, 0, 4.8].forEach((gx) => {
      const girder = new THREE.Mesh(girderGeo, materials.darkChassis);
      girder.position.set(gx, -0.58, 0);
      girder.castShadow = true;
      bridgeGrp.add(girder);
    });

    // Concrete Piers anchored down into riverbed + crosshead cap beams
    [-5.6, 5.6].forEach((pz) => {
      const pierCap = new THREE.Mesh(pierCapGeo, concreteMat);
      pierCap.position.set(0, -0.95, pz);
      pierCap.castShadow = true;
      bridgeGrp.add(pierCap);
      [-4.6, 4.6].forEach((px) => {
        const pier = new THREE.Mesh(pierGeo, concreteMat);
        pier.position.set(px, -2.15, pz);
        pier.castShadow = true;
        pier.receiveShadow = true;
        bridgeGrp.add(pier);
      });
    });

    // Left & Right Bridge Parapet Barriers + Red-White Reflectors
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    [-1, 1].forEach((side) => {
      const localX = side * (roadHalfW + 0.34);
      const parapet = new THREE.Mesh(parapetGeo, concreteMat);
      parapet.position.set(localX, 0.56, 0);
      parapet.castShadow = true;
      parapet.receiveShadow = true;
      const topRail = new THREE.Mesh(topRailGeo, materials.gunmetalSteel);
      topRail.position.set(localX, 1.15, 0);
      topRail.castShadow = true;
      bridgeGrp.add(parapet, topRail);

      [-7.5, 0, 7.5].forEach((rz) => {
        const post = new THREE.Mesh(reflectorGeo, materials.hazardStripe);
        post.position.set(localX, 1.18, rz);
        bridgeGrp.add(post);
      });

      const railGrp = new THREE.Group();
      const wx = cx + localX * cosY;
      const wz = zMid - localX * sinY;
      railGrp.position.set(wx, cy, wz);
      railGrp.rotation.y = yaw;
      this.group.add(railGrp);
      this.bridgeGroups.push(railGrp);
      this.bridgeColliders.push({
        x: wx,
        z: wz,
        yaw,
        halfW: 0.32,
        minL: -spanLen * 0.5,
        maxL: spanLen * 0.5,
        maxY: 1.45,
      });
    });

    this.group.add(bridgeGrp);
  }

  private buildHighwayTraffic(materials: MaterialLibrary): void {
    const tarpGreenMat = new THREE.MeshStandardMaterial({
      color: 0x166534,
      roughness: 0.78,
      metalness: 0.04,
    });
    const blueCargoMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e40af,
      roughness: 0.30,
      metalness: 0.25,
      clearcoat: 0.65,
    });
    const redCargoMat = new THREE.MeshPhysicalMaterial({
      color: 0xb91c1c,
      roughness: 0.32,
      metalness: 0.22,
      clearcoat: 0.62,
    });
    const creamBoxMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.42,
      metalness: 0.18,
    });
    this.ownMaterials.push(tarpGreenMat, blueCargoMat, redCargoMat, creamBoxMat);

    // Sculpted aerodynamic Indonesian Fuso/Hino cab silhouette (ExtrudeGeometry)
    const cabShape = new THREE.Shape();
    cabShape.moveTo(-0.96, 0.0);
    cabShape.lineTo(0.86, 0.0);
    cabShape.lineTo(1.00, 0.18);
    cabShape.lineTo(1.00, 0.86);
    cabShape.lineTo(0.70, 1.72);
    cabShape.quadraticCurveTo(0.58, 1.88, 0.36, 1.88);
    cabShape.lineTo(-0.88, 1.88);
    cabShape.quadraticCurveTo(-0.96, 1.88, -0.96, 1.72);
    cabShape.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
      depth: 2.12,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.045,
      bevelThickness: 0.045,
    });
    cabGeo.translate(0, 0, -1.06);
    cabGeo.rotateY(-Math.PI / 2);

    const chassisGeo = new THREE.BoxGeometry(0.92, 0.30, 6.95);
    const crossMemberGeo = new THREE.BoxGeometry(2.05, 0.22, 0.28);
    const frontBumperGeo = new THREE.BoxGeometry(2.28, 0.36, 0.26);
    const grilleGeo = new THREE.BoxGeometry(1.66, 0.46, 0.06);
    const windGeo = new THREE.BoxGeometry(1.94, 0.72, 0.05);
    const sideWinGeo = new THREE.BoxGeometry(0.05, 0.62, 0.96);
    const wiperGeo = new THREE.BoxGeometry(0.52, 0.032, 0.03);
    const mirrorArmGeo = new THREE.BoxGeometry(0.24, 0.04, 0.04);
    const mirrorHeadGeo = new THREE.BoxGeometry(0.06, 0.26, 0.14);
    const mudguardGeo = new THREE.BoxGeometry(0.46, 0.08, 1.24);
    const fuelTankGeo = new THREE.CylinderGeometry(0.24, 0.24, 1.15, 12);
    fuelTankGeo.rotateX(Math.PI / 2);
    const exhaustGeo = new THREE.CylinderGeometry(0.055, 0.065, 2.15, 10);

    const boxCargoGeo = new THREE.BoxGeometry(2.34, 2.26, 4.72);
    const boxRibGeo = new THREE.BoxGeometry(2.39, 2.22, 0.08);
    const tarpCargoGeo = new THREE.CylinderGeometry(1.12, 1.18, 4.60, 12, 1, false, 0, Math.PI);
    tarpCargoGeo.rotateZ(Math.PI / 2);
    tarpCargoGeo.rotateY(Math.PI / 2);

    const wheelOuterGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.34, 16);
    wheelOuterGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.36, 12);
    rimGeo.rotateZ(Math.PI / 2);
    const hubCapGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.40, 10);
    hubCapGeo.rotateZ(Math.PI / 2);
    const headLightGeo = new THREE.BoxGeometry(0.30, 0.16, 0.06);
    const tailLightGeo = new THREE.BoxGeometry(0.32, 0.14, 0.06);
    const rearBumperGeo = new THREE.BoxGeometry(2.26, 0.20, 0.16);

    this.ownGeometries.push(
      cabGeo,
      chassisGeo,
      crossMemberGeo,
      frontBumperGeo,
      grilleGeo,
      windGeo,
      sideWinGeo,
      wiperGeo,
      mirrorArmGeo,
      mirrorHeadGeo,
      mudguardGeo,
      fuelTankGeo,
      exhaustGeo,
      boxCargoGeo,
      boxRibGeo,
      tarpCargoGeo,
      wheelOuterGeo,
      rimGeo,
      hubCapGeo,
      headLightGeo,
      tailLightGeo,
      rearBumperGeo,
    );

    const configs: Array<{
      z: number;
      dir: 1 | -1;
      laneOffsetX: number;
      baseSpeed: number;
      isBoxTruck: boolean;
    }> = [
      { z: -95, dir: 1, laneOffsetX: -3.25, baseSpeed: 12.0, isBoxTruck: true },
      { z: 85, dir: -1, laneOffsetX: 3.25, baseSpeed: 10.6, isBoxTruck: false },
    ];

    for (const cfg of configs) {
      const grp = new THREE.Group();

      // Ladder frame chassis & crossmembers
      const chassis = new THREE.Mesh(chassisGeo, materials.darkChassis);
      chassis.position.set(0, 0.66, -0.08);
      chassis.castShadow = true;
      grp.add(chassis);

      [-2.8, -0.6, 1.5, 3.1].forEach((cz) => {
        const xm = new THREE.Mesh(crossMemberGeo, materials.darkChassis);
        xm.position.set(0, 0.66, cz);
        grp.add(xm);
      });

      // Sculpted beveled cab + windshield + wipers + grille + bumper + mirrors + exhaust
      const cab = new THREE.Mesh(cabGeo, cfg.isBoxTruck ? blueCargoMat : redCargoMat);
      cab.position.set(0, 0.84, 2.45);
      cab.castShadow = true;
      grp.add(cab);

      const windshield = new THREE.Mesh(windGeo, materials.cabGlass);
      windshield.position.set(0, 2.10, 3.34);
      windshield.rotation.x = -0.32;
      grp.add(windshield);

      [-0.45, 0.45].forEach((wx) => {
        const wiper = new THREE.Mesh(wiperGeo, materials.darkChassis);
        wiper.position.set(wx, 1.78, 3.45);
        wiper.rotation.z = 0.16;
        grp.add(wiper);
      });

      [-1.08, 1.08].forEach((sx) => {
        const sw = new THREE.Mesh(sideWinGeo, materials.cabGlass);
        sw.position.set(sx, 2.08, 2.52);
        const mArm = new THREE.Mesh(mirrorArmGeo, materials.chromeRod);
        mArm.position.set(sx * 1.09, 2.18, 3.22);
        const mHead = new THREE.Mesh(mirrorHeadGeo, materials.darkChassis);
        mHead.position.set(sx * 1.19, 2.10, 3.22);
        grp.add(sw, mArm, mHead);
      });

      const grille = new THREE.Mesh(grilleGeo, materials.darkChassis);
      grille.position.set(0, 1.38, 3.49);
      const bumper = new THREE.Mesh(frontBumperGeo, materials.gunmetalSteel);
      bumper.position.set(0, 0.72, 3.44);
      bumper.castShadow = true;
      grp.add(grille, bumper);

      const fuelTank = new THREE.Mesh(fuelTankGeo, materials.gunmetalSteel);
      fuelTank.position.set(-0.88, 0.62, 0.72);
      const exhaust = new THREE.Mesh(exhaustGeo, materials.chromeRod);
      exhaust.position.set(1.06, 1.78, 1.32);
      grp.add(fuelTank, exhaust);

      // Headlights, fog lamps & rear tail light cluster
      [-0.78, 0.78].forEach((hx) => {
        const hl = new THREE.Mesh(headLightGeo, materials.workLightEmissive);
        hl.position.set(hx, 0.98, 3.51);
        const tl = new THREE.Mesh(tailLightGeo, materials.brakeLightEmissive);
        tl.position.set(hx * 1.02, 0.80, -3.52);
        grp.add(hl, tl);
      });

      const rearBumper = new THREE.Mesh(rearBumperGeo, materials.hazardStripe);
      rearBumper.position.set(0, 0.62, -3.52);
      grp.add(rearBumper);

      // Detailed ribbed cargo container or Indonesian timber-rail tarpaulin bak truck
      if (cfg.isBoxTruck) {
        const box = new THREE.Mesh(boxCargoGeo, creamBoxMat);
        box.position.set(0, 1.98, -1.06);
        box.castShadow = true;
        box.receiveShadow = true;
        grp.add(box);
        for (let rz = -3.1; rz <= 1.0; rz += 0.82) {
          const rib = new THREE.Mesh(boxRibGeo, materials.gunmetalSteel);
          rib.position.set(0, 1.98, rz);
          grp.add(rib);
        }
      } else {
        const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.24, 4.72), materials.darkChassis);
        bedFloor.position.set(0, 0.92, -1.06);
        const bedWalls = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.88, 4.68), materials.yellowAccent);
        bedWalls.position.set(0, 1.44, -1.06);
        bedWalls.castShadow = true;
        this.ownGeometries.push(bedFloor.geometry, bedWalls.geometry);

        const tarp = new THREE.Mesh(tarpCargoGeo, tarpGreenMat);
        tarp.position.set(0, 1.88, -1.06);
        tarp.scale.set(1.0, 0.62, 1.0);
        tarp.castShadow = true;
        grp.add(bedFloor, bedWalls, tarp);
      }

      const wheels: THREE.Object3D[] = [];
      const wheelCoords: [number, number][] = [
        [-1.06, 2.38],
        [1.06, 2.38],
        [-1.06, -0.95],
        [1.06, -0.95],
        [-1.06, -2.35],
        [1.06, -2.35],
      ];
      for (const [wx, wz] of wheelCoords) {
        const wheelGrp = new THREE.Group();
        wheelGrp.position.set(wx, 0.48, wz);
        const w = new THREE.Mesh(wheelOuterGeo, materials.tireRubber);
        w.castShadow = true;
        const rim = new THREE.Mesh(rimGeo, materials.gunmetalSteel);
        const hub = new THREE.Mesh(hubCapGeo, materials.darkChassis);
        wheelGrp.add(w, rim, hub);
        grp.add(wheelGrp);
        wheels.push(wheelGrp);

        if (wz < 0) {
          const fender = new THREE.Mesh(mudguardGeo, materials.darkChassis);
          fender.position.set(wx * 0.98, 1.02, wz);
          grp.add(fender);
        }
      }

      const initX = getHighwayCenterX(cfg.z) + cfg.laneOffsetX;
      const initY = getHighwayElevationY(cfg.z) + 0.08;
      grp.position.set(initX, initY, cfg.z);
      grp.rotation.y = cfg.dir > 0 ? 0 : Math.PI;
      this.group.add(grp);

      const collider: SceneryObbCollider = {
        x: initX,
        z: cfg.z,
        yaw: grp.rotation.y,
        halfW: 1.24,
        minL: -3.55,
        maxL: 3.55,
        maxY: 3.25,
      };
      this.highwayTruckColliders.push(collider);

      const damageRig = new VehicleDamageRig(grp, {
        halfWidth: 1.18,
        frontZ: 3.46,
        rearZ: -3.54,
        sideY: 1.48,
        sideZ: -0.25,
        sideLength: 5.2,
        bumperFrontY: 0.72,
        bumperRearY: 0.62,
        frontBumperMesh: bumper,
        rearBumperMesh: rearBumper,
      });

      this.highwayTrucks.push({
        group: grp,
        wheels,
        z: cfg.z,
        dir: cfg.dir,
        laneOffsetX: cfg.laneOffsetX,
        baseSpeed: cfg.baseSpeed,
        curSpeed: cfg.baseSpeed,
        collider,
        damageRig,
      });
    }
  }

  public update(
    dt: number,
    excX: number,
    excZ: number,
    truckX: number,
    truckZ: number,
    ambActive = false,
    ambX = 0,
    ambZ = 0,
  ): void {
    const safeDt = Math.min(dt, 0.05);
    const loopHalf = 195;

    for (let i = 0; i < this.highwayTrucks.length; i++) {
      const rig = this.highwayTrucks[i];
      const cx = getHighwayCenterX(rig.z) + rig.laneOffsetX;

      // Yield smoothly if player's Excavator, Dump Truck, or Emergency Ambulance uses/crosses the highway
      const dExc = Math.hypot(excX - cx, excZ - (rig.z + rig.dir * 8));
      const dTruck = Math.hypot(truckX - cx, truckZ - (rig.z + rig.dir * 8));
      const dAmbAhead = ambActive ? Math.hypot(ambX - cx, ambZ - (rig.z + rig.dir * 11)) : 999;
      const dAmbNear = ambActive ? Math.hypot(ambX - cx, ambZ - rig.z) : 999;
      const blocked = dExc < 10.5 || dTruck < 11.5 || dAmbAhead < 14.5 || dAmbNear < 12.0;

      const targetSpeed = blocked ? 0 : rig.baseSpeed;
      rig.curSpeed = THREE.MathUtils.damp(rig.curSpeed, targetSpeed, blocked ? 7.5 : 3.2, safeDt);

      rig.z += rig.dir * rig.curSpeed * safeDt;
      if (rig.z > loopHalf) rig.z = -loopHalf;
      if (rig.z < -loopHalf) rig.z = loopHalf;

      const x = getHighwayCenterX(rig.z) + rig.laneOffsetX;
      const y = getHighwayElevationY(rig.z) + 0.08;

      const aheadZ = rig.z + rig.dir * 2.5;
      const aheadX = getHighwayCenterX(aheadZ) + rig.laneOffsetX;
      const aheadY = getHighwayElevationY(aheadZ) + 0.08;

      const dx = aheadX - x;
      const dz = aheadZ - rig.z;
      const horizDist = Math.hypot(dx, dz) || 1;
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(aheadY - y, horizDist);

      rig.group.position.set(x, y, rig.z);
      rig.group.rotation.order = 'YXZ';
      rig.group.rotation.set(pitch, yaw, 0);

      rig.collider.x = x;
      rig.collider.z = rig.z;
      rig.collider.yaw = yaw;

      const spin = (rig.curSpeed * safeDt) / 0.48;
      for (let w = 0; w < rig.wheels.length; w++) {
        rig.wheels[w].rotation.x += spin;
      }
    }
  }

  private buildVillageHouses(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const tarpMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.68,
      metalness: 0.05,
    });
    const doorWoodMat = new THREE.MeshStandardMaterial({
      color: 0x5c361e,
      roughness: 0.80,
      metalness: 0.05,
    });
    const shutterMat = new THREE.MeshStandardMaterial({
      color: 0x3b2416,
      roughness: 0.82,
      metalness: 0.05,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      roughness: 0.92,
      metalness: 0.03,
    });
    const tilePorchMat = new THREE.MeshStandardMaterial({
      color: 0xc2b29b,
      roughness: 0.72,
      metalness: 0.04,
    });
    this.ownMaterials.push(tarpMat, doorWoodMat, shutterMat, concreteMat, tilePorchMat);

    const plinthGeo = new THREE.BoxGeometry(6.2, 2.2, 5.4);
    const porchFloorGeo = new THREE.BoxGeometry(5.6, 0.35, 1.75);
    const bodyWallGeo = new THREE.BoxGeometry(5.4, 2.75, 4.3);
    const brickTrimGeo = new THREE.BoxGeometry(5.48, 0.78, 4.38);
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-2.15, 0);
    gableShape.lineTo(2.15, 0);
    gableShape.lineTo(0, 1.48);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
      depth: 5.4,
      bevelEnabled: false,
    });
    gableGeo.translate(0, 0, -2.7);
    gableGeo.rotateY(Math.PI / 2);

    const roofSlopeGeo = new THREE.BoxGeometry(6.45, 0.14, 3.05);
    const roofRidgeGeo = new THREE.BoxGeometry(6.55, 0.18, 0.28);
    const canopyGeo = new THREE.BoxGeometry(5.85, 0.10, 1.95);
    const pillarGeo = new THREE.BoxGeometry(0.18, 2.55, 0.18);
    const doorGeo = new THREE.BoxGeometry(0.96, 2.02, 0.08);
    const winGeo = new THREE.BoxGeometry(1.12, 0.96, 0.08);
    const shutterGeo = new THREE.BoxGeometry(0.24, 0.96, 0.09);
    const bulbGeo = new THREE.SphereGeometry(0.10, 8, 8);
    const fencePostGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.05, 6);
    const fenceRailGeo = new THREE.CylinderGeometry(0.032, 0.032, 3.2, 6);
    fenceRailGeo.rotateZ(Math.PI / 2);

    const warungRoofGeo = new THREE.BoxGeometry(4.8, 0.12, 3.8);
    const counterGeo = new THREE.BoxGeometry(3.5, 0.95, 0.65);
    const benchGeo = new THREE.BoxGeometry(3.4, 0.44, 0.36);

    this.ownGeometries.push(
      plinthGeo,
      porchFloorGeo,
      bodyWallGeo,
      brickTrimGeo,
      gableGeo,
      roofSlopeGeo,
      roofRidgeGeo,
      canopyGeo,
      pillarGeo,
      doorGeo,
      winGeo,
      shutterGeo,
      bulbGeo,
      fencePostGeo,
      fenceRailGeo,
      warungRoofGeo,
      counterGeo,
      benchGeo,
    );

    for (const site of INDONESIAN_HOUSE_SITES) {
      const hGroup = new THREE.Group();
      const gy = terrain.getHeightAt(site.x, site.z);
      hGroup.position.set(site.x, gy, site.z);
      hGroup.rotation.y = site.yaw;

      if (site.style === 'warung') {
        const base = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.8, 3.8), concreteMat);
        base.position.set(0, -0.78, 0);
        base.receiveShadow = true;
        hGroup.add(base);
        this.ownGeometries.push(base.geometry);

        const wallBack = new THREE.Mesh(new THREE.BoxGeometry(4.1, 2.35, 0.16), materials.woodTimber);
        wallBack.position.set(0, 1.25, -1.45);
        wallBack.castShadow = true;
        const wallSideL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.35, 3.0), materials.woodTimber);
        wallSideL.position.set(-2.0, 1.25, 0.0);
        const wallSideR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.35, 3.0), materials.woodTimber);
        wallSideR.position.set(2.0, 1.25, 0.0);
        hGroup.add(wallBack, wallSideL, wallSideR);
        this.ownGeometries.push(wallBack.geometry, wallSideL.geometry, wallSideR.geometry);

        [-1.95, 0.15, 1.95].forEach((px) => {
          const p = new THREE.Mesh(pillarGeo, materials.woodTimber);
          p.position.set(px, 1.32, 1.48);
          hGroup.add(p);
        });

        const wRoof = new THREE.Mesh(warungRoofGeo, materials.terracottaRoof);
        wRoof.position.set(0, 2.75, -0.1);
        wRoof.rotation.x = 0.22;
        wRoof.castShadow = true;

        const tarp = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.07, 1.45), tarpMat);
        tarp.position.set(0, 2.15, 1.95);
        tarp.rotation.x = 0.32;
        tarp.castShadow = true;
        this.ownGeometries.push(tarp.geometry);

        const counter = new THREE.Mesh(counterGeo, materials.woodTimber);
        counter.position.set(-0.15, 0.56, 0.65);
        const bench = new THREE.Mesh(benchGeo, materials.woodTimber);
        bench.position.set(0, 0.30, 1.85);
        const lamp = new THREE.Mesh(bulbGeo, materials.villageLampGlow);
        lamp.position.set(0, 2.25, 0.95);

        hGroup.add(wRoof, tarp, counter, bench, lamp);
        this.group.add(hGroup);
        this.houseGroups.push(hGroup);
        this.houseColliders.push({
          x: site.x,
          z: site.z,
          yaw: site.yaw,
          halfW: 2.35,
          minL: -1.9,
          maxL: 2.15,
          maxY: 3.1,
        });
        continue;
      }

      const plinth = new THREE.Mesh(plinthGeo, concreteMat);
      plinth.position.set(0, -0.92, -0.2);
      plinth.receiveShadow = true;
      const porch = new THREE.Mesh(porchFloorGeo, tilePorchMat);
      porch.position.set(0, 0.18, 2.75);
      porch.receiveShadow = true;
      hGroup.add(plinth, porch);

      const wallMat =
        site.style === 'gentengSage'
          ? materials.plasterSage
          : site.style === 'kayuSeng'
            ? materials.woodTimber
            : materials.plasterCream;

      const walls = new THREE.Mesh(bodyWallGeo, wallMat);
      walls.position.set(0, 1.52, -0.15);
      walls.castShadow = true;
      walls.receiveShadow = true;
      hGroup.add(walls);

      if (site.style !== 'kayuSeng') {
        const brick = new THREE.Mesh(brickTrimGeo, materials.brickWainscot);
        brick.position.set(0, 0.54, -0.15);
        brick.castShadow = true;
        hGroup.add(brick);
      }

      const gable = new THREE.Mesh(gableGeo, wallMat);
      gable.position.set(0, 2.88, -0.15);
      gable.castShadow = true;
      hGroup.add(gable);

      const roofMat = site.style === 'kayuSeng' ? materials.corrugatedZinc : materials.terracottaRoof;
      const frontRoof = new THREE.Mesh(roofSlopeGeo, roofMat);
      frontRoof.position.set(0, 3.60, 1.15);
      frontRoof.rotation.x = 0.58;
      frontRoof.castShadow = true;
      frontRoof.receiveShadow = true;

      const backRoof = new THREE.Mesh(roofSlopeGeo, roofMat);
      backRoof.position.set(0, 3.60, -1.45);
      backRoof.rotation.x = -0.58;
      backRoof.castShadow = true;
      backRoof.receiveShadow = true;

      const ridge = new THREE.Mesh(roofRidgeGeo, roofMat);
      ridge.position.set(0, 4.38, -0.15);
      hGroup.add(frontRoof, backRoof, ridge);

      const canopy = new THREE.Mesh(canopyGeo, materials.corrugatedZinc);
      canopy.position.set(0, 2.52, 2.75);
      canopy.rotation.x = 0.20;
      canopy.castShadow = true;
      hGroup.add(canopy);

      [-2.55, 2.55].forEach((px) => {
        const pillar = new THREE.Mesh(pillarGeo, site.style === 'kayuSeng' ? materials.woodTimber : concreteMat);
        pillar.position.set(px, 1.38, 3.45);
        pillar.castShadow = true;
        hGroup.add(pillar);
      });

      const door = new THREE.Mesh(doorGeo, doorWoodMat);
      door.position.set(-0.75, 1.18, 2.02);
      hGroup.add(door);

      [1.15].forEach((wx) => {
        const win = new THREE.Mesh(winGeo, materials.cabGlass);
        win.position.set(wx, 1.56, 2.02);
        const sL = new THREE.Mesh(shutterGeo, shutterMat);
        sL.position.set(wx - 0.68, 1.56, 2.03);
        const sR = new THREE.Mesh(shutterGeo, shutterMat);
        sR.position.set(wx + 0.68, 1.56, 2.03);
        hGroup.add(win, sL, sR);
      });

      [-2.72, 2.72].forEach((sx) => {
        const sWin = new THREE.Mesh(winGeo, materials.cabGlass);
        sWin.position.set(sx, 1.56, -0.15);
        sWin.rotation.y = Math.PI / 2;
        hGroup.add(sWin);
      });

      const lamp = new THREE.Mesh(bulbGeo, materials.villageLampGlow);
      lamp.position.set(-0.75, 2.34, 2.25);
      hGroup.add(lamp);

      [-2.2, 2.2].forEach((fx) => {
        for (let p = 0; p < 3; p++) {
          const post = new THREE.Mesh(fencePostGeo, materials.woodTimber);
          post.position.set(fx + (fx < 0 ? -p * 1.1 : p * 1.1), 0.42, 4.15);
          hGroup.add(post);
        }
        [0.35, 0.72].forEach((ry) => {
          const rail = new THREE.Mesh(fenceRailGeo, materials.woodTimber);
          rail.position.set(fx < 0 ? fx - 1.1 : fx + 1.1, ry, 4.15);
          hGroup.add(rail);
        });
      });

      this.group.add(hGroup);
      this.houseGroups.push(hGroup);
      this.houseColliders.push({
        x: site.x,
        z: site.z,
        yaw: site.yaw,
        halfW: 3.05,
        minL: -2.65,
        maxL: 3.15,
        maxY: 4.55,
      });
    }
  }

  private buildUtilityPoles(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.6, 8);
    const armGeo = new THREE.BoxGeometry(1.45, 0.10, 0.10);
    const lampArmGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.95, 6);
    lampArmGeo.rotateX(Math.PI / 2.6);
    const lampHeadGeo = new THREE.SphereGeometry(0.14, 10, 8);
    this.ownGeometries.push(poleGeo, armGeo, lampArmGeo, lampHeadGeo);

    const poleCoords: [number, number, number][] = [
      [-62.0, -19.0, 0.6],
      [-55.0, 12.0, 1.1],
      [-36.0, -56.0, 0.3],
      [21.0, -64.0, 0.15],
      [48.5, -23.0, -1.4],
      [-10.0, 72.0, 2.9],
    ];

    for (const [px, pz, yaw] of poleCoords) {
      const gy = terrain.getHeightAt(px, pz);
      const poleGrp = new THREE.Group();
      poleGrp.position.set(px, gy, pz);
      poleGrp.rotation.y = yaw;

      const pole = new THREE.Mesh(poleGeo, materials.darkChassis);
      pole.position.y = 3.75;
      pole.castShadow = true;

      const crossArm = new THREE.Mesh(armGeo, materials.gunmetalSteel);
      crossArm.position.y = 7.15;

      const lampArm = new THREE.Mesh(lampArmGeo, materials.gunmetalSteel);
      lampArm.position.set(0, 6.15, 0.40);

      const lampHead = new THREE.Mesh(lampHeadGeo, materials.villageLampGlow);
      lampHead.position.set(0, 6.26, 0.82);

      poleGrp.add(pole, crossArm, lampArm, lampHead);
      this.group.add(poleGrp);
      this.staticPoleObstacles.push({
        x: px,
        z: pz,
        radius: 0.36,
      });
    }
  }

  private buildCoconutPalms(terrain: DynamicTerrain) {
    const count = 72;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.32, 2.4, 0.10),
      new THREE.Vector3(0.75, 5.2, 0.18),
      new THREE.Vector3(0.95, 7.6, 0.12),
    ]);
    const trunkGeo = new THREE.TubeGeometry(curve, 12, 0.24, 7, false);
    const posAttr = trunkGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const y = posAttr.getY(i);
      const taper = THREE.MathUtils.lerp(1.15, 0.56, THREE.MathUtils.clamp(y / 7.6, 0, 1));
      const cPt = curve.getPointAt(THREE.MathUtils.clamp(y / 7.6, 0, 1));
      posAttr.setXYZ(
        i,
        cPt.x + (posAttr.getX(i) - cPt.x) * taper,
        y,
        cPt.z + (posAttr.getZ(i) - cPt.z) * taper,
      );
    }
    trunkGeo.computeVertexNormals();

    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b5340,
      roughness: 0.92,
      metalness: 0.02,
    });

    const frondParts: THREE.BufferGeometry[] = [];
    const frondCount = 8;
    for (let f = 0; f < frondCount; f++) {
      const a = (f / frondCount) * Math.PI * 2;
      const pitchTier = f % 2 === 0 ? 0.28 : 0.06;
      for (let seg = 0; seg < 3; seg++) {
        const len = 1.15 - seg * 0.14;
        const wid = 0.62 - seg * 0.14;
        const segGeo = new THREE.BoxGeometry(wid, 0.045, len);
        const dropPitch = pitchTier - seg * 0.34;
        segGeo.rotateX(-dropPitch);
        const rDist = 0.52 + seg * 0.92;
        const hLift = 0.18 + seg * 0.18 - seg * seg * 0.24;
        segGeo.translate(0, hLift, rDist);
        segGeo.rotateY(a);
        frondParts.push(toMergeablePart(segGeo));
      }
    }
    const crownGeo = mergeGeometries(frondParts, false)!;
    crownGeo.translate(0.95, 7.55, 0.12);
    frondParts.forEach((p) => p.dispose());

    const crownMat = new THREE.MeshStandardMaterial({
      color: 0x3b7a2a,
      roughness: 0.78,
      metalness: 0.02,
      flatShading: true,
    });

    const nutParts: THREE.BufferGeometry[] = [];
    for (let n = 0; n < 4; n++) {
      const a = (n / 4) * Math.PI * 2;
      const nut = new THREE.SphereGeometry(0.16, 7, 6);
      nut.translate(0.95 + Math.cos(a) * 0.24, 7.22, 0.12 + Math.sin(a) * 0.24);
      nutParts.push(toMergeablePart(nut));
    }
    const nutsGeo = mergeGeometries(nutParts, false)!;
    nutParts.forEach((p) => p.dispose());

    const nutMat = new THREE.MeshStandardMaterial({
      color: 0x5c7a29,
      roughness: 0.7,
    });

    this.ownMaterials.push(trunkMat, crownMat, nutMat);
    this.ownGeometries.push(trunkGeo, crownGeo, nutsGeo);

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);
    const nuts = new THREE.InstancedMesh(nutsGeo, nutMat, count);
    trunks.castShadow = true;
    crowns.castShadow = true;
    crowns.receiveShadow = true;

    let seed = 31337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < 700) {
      attempts++;
      const angle = (placed / count) * Math.PI * 2 + (rand() - 0.5) * 0.28;
      const dist = 50 + rand() * 88;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (isNearHouse(x, z, 8.0)) continue;
      if (isOnHighwayCorridor(x, z, 3.2)) continue;
      if (isOnRiverCorridor(x, z, 3.4)) continue;
      if (isOnGoldMineZone(x, z, 3.2)) continue;
      if (isOnLoggingZone(x, z, 2.5)) continue;
      if (isOnPalmZone(x, z, 2.5)) continue;

      const y = safeSampleTerrain(x, z, dist, terrain);
      const scale = 0.85 + rand() * 0.58;
      _dummy.position.set(x, y - 0.18, z);
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      _dummy.scale.setScalar(scale);
      _dummy.updateMatrix();

      trunks.setMatrixAt(placed, _dummy.matrix);
      crowns.setMatrixAt(placed, _dummy.matrix);
      nuts.setMatrixAt(placed, _dummy.matrix);

      if (Math.abs(x) <= 116 && Math.abs(z) <= 116) {
        this.playableTreeObstacles.push({
          x,
          z,
          radius: 0.34 * scale,
          baseY: y - 0.18,
          topY: y + 7.6 * scale,
        });
      }

      const g = 0.82 + rand() * 0.36;
      _color.setRGB(g * 0.92, g, g * 0.78);
      crowns.setColorAt(placed, _color);
      placed++;
    }

    trunks.count = placed;
    crowns.count = placed;
    nuts.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    nuts.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    nuts.computeBoundingSphere();

    return { trunks, crowns, nuts };
  }

  private buildTropicalCanopyTrees(terrain: DynamicTerrain) {
    const count = 165;

    const mainTrunk = new THREE.CylinderGeometry(0.20, 0.34, 3.6, 8);
    mainTrunk.translate(0, 1.8, 0);
    const branchL = new THREE.CylinderGeometry(0.10, 0.16, 1.8, 6);
    branchL.rotateZ(0.55);
    branchL.translate(-0.48, 3.4, 0.1);
    const branchR = new THREE.CylinderGeometry(0.10, 0.16, 1.7, 6);
    branchR.rotateZ(-0.52);
    branchR.rotateY(1.2);
    branchR.translate(0.45, 3.35, -0.15);

    const trunkGeo = mergeGeometries(
      [toMergeablePart(mainTrunk), toMergeablePart(branchL), toMergeablePart(branchR)],
      false,
    )!;

    const lobe1 = new THREE.DodecahedronGeometry(2.1, 1);
    lobe1.scale(1.22, 0.74, 1.15);
    lobe1.translate(0, 4.7, 0);
    const lobe2 = new THREE.DodecahedronGeometry(1.55, 1);
    lobe2.scale(1.1, 0.75, 1.0);
    lobe2.translate(-1.25, 4.35, 0.45);
    const lobe3 = new THREE.DodecahedronGeometry(1.50, 1);
    lobe3.scale(1.12, 0.72, 1.05);
    lobe3.translate(1.2, 4.42, -0.45);
    const lobe4 = new THREE.DodecahedronGeometry(1.35, 1);
    lobe4.scale(1.05, 0.72, 1.05);
    lobe4.translate(0.15, 5.45, 0.2);

    const canopyGeo = mergeGeometries(
      [
        toMergeablePart(lobe1),
        toMergeablePart(lobe2),
        toMergeablePart(lobe3),
        toMergeablePart(lobe4),
      ],
      false,
    )!;

    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x523b28,
      roughness: 0.94,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x2e6426,
      roughness: 0.86,
      flatShading: true,
    });

    this.ownMaterials.push(trunkMat, foliageMat);
    this.ownGeometries.push(trunkGeo, canopyGeo);

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const canopies = new THREE.InstancedMesh(canopyGeo, foliageMat, count);
    trunks.castShadow = true;
    canopies.castShadow = true;
    canopies.receiveShadow = true;

    let seed = 7711;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < 1100) {
      attempts++;
      let x = 0;
      let z = 0;
      if (placed < 55) {
        // Dense tropical forest carpeting the eastern mountain ridge beside the highway
        z = -114 + rand() * 228;
        const rx = getHighwayCenterX(z);
        x = THREE.MathUtils.clamp(rx + 12.5 + rand() * 32, -116, 116);
      } else {
        const angle = ((placed - 55) / (count - 55)) * Math.PI * 2 + (rand() - 0.5) * 0.25;
        const dist = 56 + rand() * 94;
        x = Math.cos(angle) * dist;
        z = Math.sin(angle) * dist;
      }

      if (isNearHouse(x, z, 8.2)) continue;
      if (isOnHighwayCorridor(x, z, 3.6)) continue;
      if (isOnRiverCorridor(x, z, 3.6)) continue;
      if (isOnGoldMineZone(x, z, 3.5)) continue;
      if (isOnLoggingZone(x, z, 2.5)) continue;
      if (isOnPalmZone(x, z, 2.8)) continue;

      const dist = Math.hypot(x, z);
      const y = safeSampleTerrain(x, z, dist, terrain);
      const scale = 0.88 + rand() * 0.82;
      _dummy.position.set(x, y - 0.22, z);
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      _dummy.scale.setScalar(scale);
      _dummy.updateMatrix();

      trunks.setMatrixAt(placed, _dummy.matrix);
      canopies.setMatrixAt(placed, _dummy.matrix);

      if (Math.abs(x) <= 116 && Math.abs(z) <= 116) {
        this.playableTreeObstacles.push({
          x,
          z,
          radius: 0.42 * scale,
          baseY: y - 0.22,
          topY: y + 5.2 * scale,
        });
      }

      const g = 0.76 + rand() * 0.44;
      const warm = 0.85 + rand() * 0.24;
      _color.setRGB(g * 0.80 * warm, g * 1.04, g * 0.72);
      canopies.setColorAt(placed, _color);
      placed++;
    }

    trunks.count = placed;
    canopies.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();

    return { trunks, canopies };
  }

  private buildBananaClumps(terrain: DynamicTerrain) {
    const count = 56;

    const stem1 = new THREE.CylinderGeometry(0.085, 0.12, 2.05, 7);
    stem1.translate(0, 1.02, 0);
    const stem2 = new THREE.CylinderGeometry(0.065, 0.095, 1.55, 7);
    stem2.rotateZ(-0.18);
    stem2.translate(0.28, 0.76, 0.14);
    const stemsGeo = mergeGeometries([toMergeablePart(stem1), toMergeablePart(stem2)], false)!;

    const leafParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const blade = new THREE.BoxGeometry(0.36, 0.024, 1.38);
      blade.rotateX(0.38 + (i % 2) * 0.18);
      blade.translate(0, 2.12 + (i % 2) * 0.16, 0.62);
      blade.rotateY(a);
      leafParts.push(toMergeablePart(blade));
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const blade = new THREE.BoxGeometry(0.30, 0.022, 1.12);
      blade.rotateX(0.45);
      blade.translate(0.28, 1.62, 0.52);
      blade.rotateY(a);
      leafParts.push(toMergeablePart(blade));
    }
    const leavesGeo = mergeGeometries(leafParts, false)!;
    leafParts.forEach((p) => p.dispose());

    const stemMat = new THREE.MeshStandardMaterial({ color: 0x6b8e3d, roughness: 0.78 });
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x4d9228,
      roughness: 0.72,
      flatShading: true,
    });

    this.ownMaterials.push(stemMat, leafMat);
    this.ownGeometries.push(stemsGeo, leavesGeo);

    const stems = new THREE.InstancedMesh(stemsGeo, stemMat, count);
    const leaves = new THREE.InstancedMesh(leavesGeo, leafMat, count);
    stems.castShadow = true;
    leaves.castShadow = true;
    leaves.receiveShadow = true;

    let seed = 9941;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < 600) {
      attempts++;
      let x = 0;
      let z = 0;
      if (placed < 22) {
        const house = INDONESIAN_HOUSE_SITES[placed % INDONESIAN_HOUSE_SITES.length];
        const a = rand() * Math.PI * 2;
        const d = 5.4 + rand() * 4.2;
        x = house.x + Math.cos(a) * d;
        z = house.z + Math.sin(a) * d;
        if (Math.hypot(x - house.x, z - house.z) < 4.8) continue;
      } else {
        const a = rand() * Math.PI * 2;
        const d = 44 + rand() * 58;
        x = Math.cos(a) * d;
        z = Math.sin(a) * d;
        if (isNearHouse(x, z, 5.5)) continue;
      }
      if (isOnHighwayCorridor(x, z, 3.0)) continue;
      if (isOnRiverCorridor(x, z, 2.8)) continue;
      if (isOnGoldMineZone(x, z, 2.8)) continue;
      if (isOnLoggingZone(x, z, 2.5)) continue;
      if (isOnPalmZone(x, z, 2.0)) continue;

      const dist = Math.hypot(x, z);
      const y = safeSampleTerrain(x, z, dist, terrain);
      const scale = 0.85 + rand() * 0.45;
      _dummy.position.set(x, y - 0.12, z);
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      _dummy.scale.setScalar(scale);
      _dummy.updateMatrix();

      stems.setMatrixAt(placed, _dummy.matrix);
      leaves.setMatrixAt(placed, _dummy.matrix);

      const v = 0.84 + rand() * 0.30;
      _color.setRGB(0.88 * v, 1.02 * v, 0.72 * v);
      leaves.setColorAt(placed, _color);
      placed++;
    }

    stems.count = placed;
    leaves.count = placed;
    stems.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    stems.computeBoundingSphere();
    leaves.computeBoundingSphere();

    return { stems, leaves };
  }

  private buildTropicalGrassTufts(terrain: DynamicTerrain): THREE.InstancedMesh {
    const count = 360;

    const blades: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.35;
      const b = new THREE.BoxGeometry(0.14, 0.62, 0.03);
      b.rotateX(0.28);
      b.translate(0, 0.28, 0.08);
      b.rotateY(a);
      blades.push(toMergeablePart(b));
    }
    const grassGeo = mergeGeometries(blades, false)!;
    blades.forEach((p) => p.dispose());

    const grassMat = new THREE.MeshStandardMaterial({
      color: 0x55802e,
      roughness: 0.90,
      flatShading: true,
    });

    this.ownGeometries.push(grassGeo);
    this.ownMaterials.push(grassMat);

    const mesh = new THREE.InstancedMesh(grassGeo, grassMat, count);
    mesh.castShadow = false;
    mesh.receiveShadow = true;

    let seed = 4421;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < 1400) {
      attempts++;
      const a = rand() * Math.PI * 2;
      const d = 38 + rand() * 72;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      if (isNearHouse(x, z, 4.6)) continue;
      if (isOnHighwayCorridor(x, z, 2.5)) continue;
      if (isOnRiverCorridor(x, z, 2.2)) continue;
      if (isOnGoldMineZone(x, z, 2.2)) continue;
      if (isOnLoggingZone(x, z, 1.5)) continue;
      if (isOnPalmZone(x, z, 1.5)) continue;

      const y = terrain.getHeightAt(
        THREE.MathUtils.clamp(x, -(HALF_SIZE - 1), HALF_SIZE - 1),
        THREE.MathUtils.clamp(z, -(HALF_SIZE - 1), HALF_SIZE - 1),
      );
      const s = 0.75 + rand() * 0.85;
      _dummy.position.set(x, y - 0.05, z);
      _dummy.rotation.set((rand() - 0.5) * 0.15, rand() * Math.PI * 2, (rand() - 0.5) * 0.15);
      _dummy.scale.set(s * (0.9 + rand() * 0.4), s, s * (0.9 + rand() * 0.4));
      _dummy.updateMatrix();
      mesh.setMatrixAt(placed, _dummy.matrix);

      const v = 0.75 + rand() * 0.45;
      _color.setRGB(0.88 * v, 1.0 * v, 0.70 * v);
      mesh.setColorAt(placed, _color);
      placed++;
    }

    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();

    return mesh;
  }

  public getHouseColliders(): readonly SceneryObbCollider[] {
    return this.houseColliders;
  }

  public getBridgeColliders(): readonly SceneryObbCollider[] {
    return this.bridgeColliders;
  }

  public getHighwayTruckColliders(): readonly SceneryObbCollider[] {
    return this.highwayTruckColliders;
  }

  public getStaticPoleObstacles(): readonly StaticPoleObstacle[] {
    return this.staticPoleObstacles;
  }

  public getPlayableTreeObstacles(): readonly PlayableTreeObstacle[] {
    return this.playableTreeObstacles;
  }

  public pointHitsPlayableTree(worldPos: THREE.Vector3, pad: number): boolean {
    for (let i = 0; i < this.playableTreeObstacles.length; i++) {
      const t = this.playableTreeObstacles[i];
      if (worldPos.y < t.baseY - 0.3 || worldPos.y > t.topY + pad) continue;
      const dx = worldPos.x - t.x;
      const dz = worldPos.z - t.z;
      const r = t.radius + pad;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  public pointHitsBridgeRail(worldPos: THREE.Vector3, pad: number): boolean {
    for (let i = 0; i < this.bridgeGroups.length; i++) {
      const bg = this.bridgeGroups[i];
      const dx = worldPos.x - bg.position.x;
      const dz = worldPos.z - bg.position.z;
      if (dx * dx + dz * dz > 120) continue;
      bg.updateWorldMatrix(true, false);
      _localPos.copy(worldPos);
      bg.worldToLocal(_localPos);
      const col = this.bridgeColliders[i];
      if (
        Math.abs(_localPos.x) < col.halfW + pad &&
        _localPos.z > col.minL - pad &&
        _localPos.z < col.maxL + pad &&
        _localPos.y > -0.2 &&
        _localPos.y < col.maxY + pad
      ) {
        return true;
      }
    }
    return false;
  }

  public pointHitsHouse(worldPos: THREE.Vector3, pad: number): boolean {
    for (let i = 0; i < this.houseGroups.length; i++) {
      const hg = this.houseGroups[i];
      const dx = worldPos.x - hg.position.x;
      const dz = worldPos.z - hg.position.z;
      if (dx * dx + dz * dz > 36) continue;
      hg.updateWorldMatrix(true, false);
      _localPos.copy(worldPos);
      hg.worldToLocal(_localPos);
      const col = this.houseColliders[i];
      if (
        Math.abs(_localPos.x) < col.halfW + pad &&
        _localPos.z > col.minL - pad &&
        _localPos.z < col.maxL + pad &&
        _localPos.y > -0.4 &&
        _localPos.y < col.maxY + pad
      ) {
        return true;
      }
    }
    return false;
  }

  public pointHitsHighwayTruck(worldPos: THREE.Vector3, pad: number): boolean {
    for (let i = 0; i < this.highwayTrucks.length; i++) {
      const rig = this.highwayTrucks[i];
      const dx = worldPos.x - rig.group.position.x;
      const dz = worldPos.z - rig.group.position.z;
      if (dx * dx + dz * dz > 32) continue;
      rig.group.updateWorldMatrix(true, false);
      _localPos.copy(worldPos);
      rig.group.worldToLocal(_localPos);
      const col = rig.collider;
      if (
        Math.abs(_localPos.x) < col.halfW + pad &&
        _localPos.z > col.minL - pad &&
        _localPos.z < col.maxL + pad &&
        _localPos.y > -0.15 &&
        _localPos.y < col.maxY + pad
      ) {
        return true;
      }
    }
    return false;
  }

  public applyDamageToHitHighwayTruck(
    worldPos: THREE.Vector3,
    pad: number,
    severity = 0.9,
  ): boolean {
    for (let i = 0; i < this.highwayTrucks.length; i++) {
      const rig = this.highwayTrucks[i];
      const dx = worldPos.x - rig.group.position.x;
      const dz = worldPos.z - rig.group.position.z;
      if (dx * dx + dz * dz > 32) continue;
      rig.group.updateWorldMatrix(true, false);
      _localPos.copy(worldPos);
      rig.group.worldToLocal(_localPos);
      const col = rig.collider;
      if (
        Math.abs(_localPos.x) < col.halfW + pad &&
        _localPos.z > col.minL - pad &&
        _localPos.z < col.maxL + pad &&
        _localPos.y > -0.15 &&
        _localPos.y < col.maxY + pad
      ) {
        rig.damageRig.applyHit(worldPos, severity);
        return true;
      }
    }
    return false;
  }

  public resetHighwayTruckDamage(): void {
    for (let i = 0; i < this.highwayTrucks.length; i++) {
      this.highwayTrucks[i].damageRig.reset();
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.highwayTrucks.length; i++) {
      this.highwayTrucks[i].damageRig.dispose();
    }
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
