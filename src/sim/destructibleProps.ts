import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain, getHighwayCenterX, isOnGoldMineZone, isOnHighwayCorridor, isOnLoggingZone, isOnPalmZone } from './terrainPhysics';
import { INDONESIAN_HOUSE_SITES } from './indonesianScenery';

const _localPt = new THREE.Vector3();

export interface DestructibleBarrierItem {
  id: number;
  kind: 'jersey' | 'guardrail';
  root: THREE.Group;
  bodyGroup: THREE.Group;
  crackDecal: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseYaw: number;
  halfW: number;
  halfD: number;
  height: number;
  damaged: boolean;
  damageAnim: number;
  fallPitch: number;
  fallRoll: number;
  slideX: number;
  slideZ: number;
  yawSpin: number;
}

export interface FallableSmallTreeItem {
  id: number;
  root: THREE.Group;
  upperPivot: THREE.Group;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  felled: boolean;
  fallAnim: number;
  fallYaw: number;
  fallTargetAngle: number;
}

export interface DestructibleImpactResult {
  hitKind: 'barrier' | 'small_tree' | null;
  soundKind: 'stone' | 'metal' | 'wood';
  impactPos: THREE.Vector3 | null;
  brokenBarrierNow: boolean;
  felledTreeNow: boolean;
}

export class DestructiblePropsManager {
  public readonly group = new THREE.Group();

  private readonly barriers: DestructibleBarrierItem[] = [];
  private readonly smallTrees: FallableSmallTreeItem[] = [];

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];

  private readonly impactPosTmp = new THREE.Vector3();

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    this.buildRoadBarriers(materials, terrain);
    this.buildSmallTrees(terrain);
  }

  private buildRoadBarriers(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    // Tapered concrete Jersey barrier cross-section
    const jShape = new THREE.Shape();
    jShape.moveTo(-0.28, 0.0);
    jShape.lineTo(0.28, 0.0);
    jShape.lineTo(0.24, 0.16);
    jShape.lineTo(0.11, 0.42);
    jShape.lineTo(0.09, 0.86);
    jShape.lineTo(-0.09, 0.86);
    jShape.lineTo(-0.11, 0.42);
    jShape.lineTo(-0.24, 0.16);
    jShape.closePath();

    const jerseyGeo = new THREE.ExtrudeGeometry(jShape, {
      depth: 2.32,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    jerseyGeo.translate(0, 0, -1.16);
    jerseyGeo.rotateY(Math.PI / 2);

    const stripeBarGeo = new THREE.BoxGeometry(2.26, 0.14, 0.21);
    const crackGeo = new THREE.BoxGeometry(0.18, 0.88, 0.28);

    const guardPostGeo = new THREE.BoxGeometry(0.10, 0.78, 0.10);
    const guardBeamGeo = new THREE.BoxGeometry(2.46, 0.26, 0.08);
    const guardStripeGeo = new THREE.BoxGeometry(2.48, 0.10, 0.09);

    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0xa1a1aa,
      roughness: 0.90,
      metalness: 0.05,
    });
    const redWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.52,
      metalness: 0.15,
    });
    const whiteReflectMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.42,
      metalness: 0.10,
    });
    const crackDarkMat = new THREE.MeshStandardMaterial({
      color: 0x27272a,
      roughness: 0.96,
      metalness: 0.05,
    });
    const railSteelMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.48,
      metalness: 0.65,
    });

    this.ownGeometries.push(
      jerseyGeo,
      stripeBarGeo,
      crackGeo,
      guardPostGeo,
      guardBeamGeo,
      guardStripeGeo,
    );
    this.ownMaterials.push(concreteMat, redWhiteMat, whiteReflectMat, crackDarkMat, railSteelMat);

    // 1. Direksi Keet / Site Office Front Jersey Barriers (world coordinates matching yard at (-24,-4) yaw=0.35)
    const ox = -24;
    const oz = -4;
    const oyaw = 0.35;
    const cosO = Math.cos(oyaw);
    const sinO = Math.sin(oyaw);

    const specs: Array<{ x: number; z: number; yaw: number; kind: 'jersey' | 'guardrail' }> = [];
    [-3.2, -0.6, 2.0].forEach((lx) => {
      const lz = 3.8;
      specs.push({
        x: ox + lx * cosO + lz * sinO,
        z: oz - lx * sinO + lz * cosO,
        yaw: oyaw,
        kind: 'jersey',
      });
    });

    // 2. Quarry Turnoff & Perimeter Safety Barriers + Road Shoulder Guardrails
    const extraSpecs: Array<{ x: number; z: number; yaw: number; kind: 'jersey' | 'guardrail' }> = [
      // Near quarry east entrance & highway apron shoulder
      { x: 41.5, z: -6.5, yaw: Math.PI * 0.5, kind: 'jersey' },
      { x: 41.5, z: -3.8, yaw: Math.PI * 0.5, kind: 'jersey' },
      { x: 41.5, z: 7.5, yaw: Math.PI * 0.5, kind: 'guardrail' },
      { x: 41.5, z: 10.3, yaw: Math.PI * 0.5, kind: 'guardrail' },
      // South haul shoulder & retention pit safety rim
      { x: -12.5, z: 27.5, yaw: 0.12, kind: 'guardrail' },
      { x: -9.7, z: 27.9, yaw: 0.12, kind: 'guardrail' },
      { x: 8.5, z: 26.8, yaw: -0.18, kind: 'jersey' },
      { x: 11.2, z: 26.2, yaw: -0.18, kind: 'jersey' },
      // Quarry north access curve
      { x: -16.5, z: -27.5, yaw: 0.25, kind: 'guardrail' },
      { x: -13.8, z: -28.2, yaw: 0.25, kind: 'guardrail' },
      // Gold mine lower approach apron shoulder
      { x: 74.5, z: 13.5, yaw: Math.PI * 0.48, kind: 'jersey' },
      { x: 74.5, z: 16.2, yaw: Math.PI * 0.48, kind: 'jersey' },
      { x: 74.5, z: 27.8, yaw: Math.PI * 0.52, kind: 'guardrail' },
    ];
    specs.push(...extraSpecs);

    specs.forEach((sp, idx) => {
      const y = terrain.getHeightAt(sp.x, sp.z);
      const root = new THREE.Group();
      root.position.set(sp.x, y, sp.z);
      root.rotation.y = sp.yaw;

      const bodyGroup = new THREE.Group();
      root.add(bodyGroup);

      let crackDecal: THREE.Mesh;
      if (sp.kind === 'jersey') {
        const block = new THREE.Mesh(jerseyGeo, concreteMat);
        block.castShadow = true;
        block.receiveShadow = true;
        const cap = new THREE.Mesh(
          stripeBarGeo,
          idx % 2 === 0 ? redWhiteMat : whiteReflectMat,
        );
        cap.position.set(0, 0.78, 0);
        const hazardTop = new THREE.Mesh(stripeBarGeo, materials.hazardStripe);
        hazardTop.scale.set(0.45, 0.9, 1.04);
        hazardTop.position.set(0, 0.62, 0);
        bodyGroup.add(block, cap, hazardTop);

        crackDecal = new THREE.Mesh(crackGeo, crackDarkMat);
        crackDecal.position.set((idx % 2 === 0 ? 1 : -1) * 0.18, 0.44, 0);
        crackDecal.rotation.z = 0.22;
        crackDecal.visible = false;
        bodyGroup.add(crackDecal);
      } else {
        [-0.95, 0.95].forEach((px) => {
          const post = new THREE.Mesh(guardPostGeo, materials.darkChassis);
          post.position.set(px, 0.39, 0);
          post.castShadow = true;
          bodyGroup.add(post);
        });
        const beam = new THREE.Mesh(guardBeamGeo, railSteelMat);
        beam.position.set(0, 0.56, 0);
        beam.castShadow = true;
        const stripe = new THREE.Mesh(guardStripeGeo, materials.hazardStripe);
        stripe.position.set(0, 0.56, 0.01);
        bodyGroup.add(beam, stripe);

        crackDecal = new THREE.Mesh(crackGeo, crackDarkMat);
        crackDecal.scale.set(0.9, 0.45, 0.5);
        crackDecal.position.set(0, 0.52, 0);
        crackDecal.visible = false;
        bodyGroup.add(crackDecal);
      }

      this.group.add(root);
      this.barriers.push({
        id: idx,
        kind: sp.kind,
        root,
        bodyGroup,
        crackDecal,
        baseX: sp.x,
        baseY: y,
        baseZ: sp.z,
        baseYaw: sp.yaw,
        halfW: 1.24,
        halfD: 0.32,
        height: 0.92,
        damaged: false,
        damageAnim: 0,
        fallPitch: 0,
        fallRoll: 0,
        slideX: 0,
        slideZ: 0,
        yawSpin: 0,
      });
    });
  }

  private buildSmallTrees(terrain: DynamicTerrain): void {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c3e26,
      roughness: 0.92,
    });
    const leafMatA = new THREE.MeshStandardMaterial({
      color: 0x3b7a2a,
      roughness: 0.82,
      flatShading: true,
    });
    const leafMatB = new THREE.MeshStandardMaterial({
      color: 0x4d922e,
      roughness: 0.80,
      flatShading: true,
    });

    const stumpGeo = new THREE.CylinderGeometry(0.085, 0.12, 0.38, 7);
    stumpGeo.translate(0, 0.19, 0);

    const upperTrunkGeo = new THREE.CylinderGeometry(0.048, 0.085, 1.95, 7);
    upperTrunkGeo.translate(0, 0.975, 0);

    const branchGeo = new THREE.CylinderGeometry(0.022, 0.038, 0.72, 6);
    branchGeo.rotateZ(0.55);
    branchGeo.translate(0.24, 1.55, 0.08);

    const crownMainGeo = new THREE.DodecahedronGeometry(0.86, 1);
    crownMainGeo.scale(1.05, 0.88, 1.05);
    const crownSideGeo = new THREE.DodecahedronGeometry(0.62, 1);
    crownSideGeo.scale(1.1, 0.82, 1.0);

    this.ownMaterials.push(trunkMat, leafMatA, leafMatB);
    this.ownGeometries.push(stumpGeo, upperTrunkGeo, branchGeo, crownMainGeo, crownSideGeo);

    let seed = 4819;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const candidateSpots: Array<{ x: number; z: number; scale: number }> = [
      // Accessible roadside & clearing saplings ("pohon kecil") around quarry perimeter & shoulders
      { x: -19.5, z: 23.5, scale: 0.92 },
      { x: -29.5, z: 12.5, scale: 1.04 },
      { x: -31.5, z: -2.0, scale: 0.88 },
      { x: -19.5, z: -25.5, scale: 0.95 },
      { x: -4.5, z: -29.5, scale: 1.05 },
      { x: 18.5, z: -29.0, scale: 0.90 },
      { x: 35.5, z: -18.5, scale: 0.98 },
      { x: 38.5, z: -11.5, scale: 1.08 },
      { x: 38.2, z: 14.5, scale: 0.94 },
      { x: 35.0, z: 25.5, scale: 1.02 },
      { x: 16.5, z: 29.5, scale: 0.92 },
      { x: -2.5, z: 30.8, scale: 0.86 },
      { x: -34.0, z: 27.5, scale: 1.05 },
      { x: 43.2, z: -22.0, scale: 1.12 },
      { x: 44.5, z: 23.0, scale: 1.06 },
      { x: 64.0, z: 6.5, scale: 0.96 },
      { x: 66.5, z: 34.5, scale: 1.04 },
      { x: -46.0, z: 14.5, scale: 1.00 },
      { x: -50.5, z: -8.5, scale: 0.95 },
      { x: -28.0, z: -42.0, scale: 1.10 },
      { x: 12.0, z: -45.0, scale: 1.02 },
      { x: 24.5, z: 42.5, scale: 1.08 },
      { x: -8.0, z: 44.0, scale: 0.96 },
      { x: 71.0, z: -12.0, scale: 1.05 },
    ];

    candidateSpots.forEach((spot, idx) => {
      const x = spot.x;
      const z = spot.z;
      if (
        isOnHighwayCorridor(x, z, 2.2) ||
        isOnGoldMineZone(x, z, 2.5) ||
        isOnLoggingZone(x, z, 2.0) ||
        isOnPalmZone(x, z, 1.8)
      ) {
        return;
      }
      for (let h = 0; h < INDONESIAN_HOUSE_SITES.length; h++) {
        if (Math.hypot(x - INDONESIAN_HOUSE_SITES[h].x, z - INDONESIAN_HOUSE_SITES[h].z) < 6.0) {
          return;
        }
      }
      const rx = getHighwayCenterX(z);
      if (Math.abs(x - rx) < 8.5) return;

      const y = terrain.getHeightAt(x, z);
      const root = new THREE.Group();
      root.position.set(x, y - 0.05, z);
      root.scale.setScalar(spot.scale);

      // Fixed low base stump staying rooted when tree snaps/falls
      const stump = new THREE.Mesh(stumpGeo, trunkMat);
      stump.castShadow = true;
      stump.receiveShadow = true;
      root.add(stump);

      // Snapping/falling upper trunk + canopy pivot anchored just above ground
      const upperPivot = new THREE.Group();
      upperPivot.position.set(0, 0.28, 0);
      root.add(upperPivot);

      const upperTrunk = new THREE.Mesh(upperTrunkGeo, trunkMat);
      upperTrunk.castShadow = true;
      const branchA = new THREE.Mesh(branchGeo, trunkMat);
      const branchB = new THREE.Mesh(branchGeo, trunkMat);
      branchB.rotation.y = 2.3;
      branchB.position.y = -0.18;

      const leafMat = idx % 2 === 0 ? leafMatA : leafMatB;
      const crownA = new THREE.Mesh(crownMainGeo, leafMat);
      crownA.position.set(0, 2.15, 0);
      crownA.castShadow = true;
      crownA.receiveShadow = true;

      const crownB = new THREE.Mesh(crownSideGeo, leafMat);
      crownB.position.set(0.45, 1.88, 0.22);
      crownB.castShadow = true;

      const crownC = new THREE.Mesh(crownSideGeo, leafMat);
      crownC.position.set(-0.42, 1.94, -0.26);
      crownC.castShadow = true;

      upperPivot.add(upperTrunk, branchA, branchB, crownA, crownB, crownC);
      upperPivot.rotation.y = rand() * Math.PI * 2;

      this.group.add(root);
      this.smallTrees.push({
        id: idx,
        root,
        upperPivot,
        x,
        y,
        z,
        radius: 0.42 * spot.scale,
        height: 3.1 * spot.scale,
        felled: false,
        fallAnim: 0,
        fallYaw: 0,
        fallTargetAngle: 1.48,
      });
    });
  }

  public update(dt: number): void {
    // Animate damaged road barriers sliding/collapsing cleanly
    for (let i = 0; i < this.barriers.length; i++) {
      const b = this.barriers[i];
      if (!b.damaged || b.damageAnim >= 1) continue;
      b.damageAnim = Math.min(1, b.damageAnim + dt * 4.5);
      const ease = 1 - Math.pow(1 - b.damageAnim, 3);
      b.root.position.set(
        b.baseX + b.slideX * ease,
        b.baseY - ease * (b.kind === 'jersey' ? 0.08 : 0.04),
        b.baseZ + b.slideZ * ease,
      );
      b.root.rotation.y = b.baseYaw + b.yawSpin * ease;
      b.bodyGroup.rotation.x = b.fallPitch * ease;
      b.bodyGroup.rotation.z = b.fallRoll * ease;
    }

    // Animate felled small trees snapping and crashing to the earth
    for (let i = 0; i < this.smallTrees.length; i++) {
      const tree = this.smallTrees[i];
      if (!tree.felled || tree.fallAnim >= 1) continue;
      tree.fallAnim = Math.min(1, tree.fallAnim + dt * 1.9);
      // Gravity-accelerated fall curve
      const t = tree.fallAnim;
      const ease = t * t * (3 - 2 * t) * 0.35 + t * t * 0.65;
      tree.upperPivot.rotation.set(ease * tree.fallTargetAngle, tree.fallYaw, 0);
    }
  }

  private damageBarrier(
    b: DestructibleBarrierItem,
    hitFromX: number,
    hitFromZ: number,
  ): void {
    if (b.damaged) return;
    b.damaged = true;
    b.damageAnim = 0;
    b.crackDecal.visible = true;

    const dx = b.baseX - hitFromX;
    const dz = b.baseZ - hitFromZ;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = dx / len;
    const nz = dz / len;

    // Transform push vector into barrier local axes so tilt matches side of impact
    const cosY = Math.cos(b.baseYaw);
    const sinY = Math.sin(b.baseYaw);
    const localPushZ = nx * sinY + nz * cosY;
    const localPushX = nx * cosY - nz * sinY;

    b.slideX = nx * (b.kind === 'jersey' ? 0.65 : 0.45);
    b.slideZ = nz * (b.kind === 'jersey' ? 0.65 : 0.45);
    b.yawSpin = (b.id % 2 === 0 ? 1 : -1) * (0.28 + Math.abs(localPushX) * 0.35);
    b.fallPitch = (localPushZ >= 0 ? 1 : -1) * (b.kind === 'jersey' ? 0.92 : 1.18);
    b.fallRoll = -localPushX * 0.35;
  }

  private fellSmallTree(
    tree: FallableSmallTreeItem,
    hitFromX: number,
    hitFromZ: number,
    terrain: DynamicTerrain,
  ): void {
    if (tree.felled) return;
    tree.felled = true;
    tree.fallAnim = 0;
    const dx = tree.x - hitFromX;
    const dz = tree.z - hitFromZ;
    tree.fallYaw = Math.atan2(dx, dz);

    // Check ground height 2m along fall direction so felled canopy rests flush on sloped soil
    const tipX = tree.x + Math.sin(tree.fallYaw) * 2.1;
    const tipZ = tree.z + Math.cos(tree.fallYaw) * 2.1;
    const tipGround = terrain.getHeightAt(tipX, tipZ);
    const slopeTilt = Math.atan2(tree.y + 0.28 - tipGround, 2.1);
    tree.fallTargetAngle = THREE.MathUtils.clamp(slopeTilt - 0.14, 1.24, 1.66);
  }

  public resolveBodyAndArmImpacts(
    excX: number,
    excZ: number,
    excSpeed: number,
    armPoints: readonly THREE.Vector3[],
    armSpeed: number,
    truckX: number,
    truckZ: number,
    truckSpeed: number,
    terrain: DynamicTerrain,
    outResult: DestructibleImpactResult,
  ): void {
    outResult.hitKind = null;
    outResult.soundKind = 'metal';
    outResult.impactPos = null;
    outResult.brokenBarrierNow = false;
    outResult.felledTreeNow = false;

    // 1. Check Road Barriers against Excavator Chassis, Excavator Arm & Moving Dump Truck
    for (let i = 0; i < this.barriers.length; i++) {
      const b = this.barriers[i];
      if (b.damaged) continue;

      let hit = false;
      let hitFromX = excX;
      let hitFromZ = excZ;

      // Excavator chassis collision
      const dExc = Math.hypot(excX - b.baseX, excZ - b.baseZ);
      if (dExc < 2.25) {
        const dx = excX - b.baseX;
        const dz = excZ - b.baseZ;
        const cosY = Math.cos(-b.baseYaw);
        const sinY = Math.sin(-b.baseYaw);
        const lx = dx * cosY - dz * sinY;
        const lz = dx * sinY + dz * cosY;
        if (Math.abs(lx) < b.halfW + 1.48 && Math.abs(lz) < b.halfD + 1.48 && excSpeed > 0.18) {
          hit = true;
          hitFromX = excX;
          hitFromZ = excZ;
        }
      }

      // Excavator boom/stick/bucket arm collision
      if (!hit && armSpeed > 0.25) {
        for (let a = 0; a < armPoints.length; a++) {
          const pt = armPoints[a];
          if (pt.y > b.baseY + b.height + 0.45 || pt.y < b.baseY - 0.35) continue;
          const dx = pt.x - b.baseX;
          const dz = pt.z - b.baseZ;
          if (dx * dx + dz * dz > 9.0) continue;
          _localPt.copy(pt);
          b.root.updateWorldMatrix(true, false);
          b.root.worldToLocal(_localPt);
          if (
            Math.abs(_localPt.x) < b.halfW + 0.36 &&
            Math.abs(_localPt.z) < b.halfD + 0.36 &&
            _localPt.y < b.height + 0.35
          ) {
            hit = true;
            hitFromX = excX;
            hitFromZ = excZ;
            break;
          }
        }
      }

      // Dump truck collision
      if (!hit && truckSpeed > 0.45) {
        const dTrk = Math.hypot(truckX - b.baseX, truckZ - b.baseZ);
        if (dTrk < 2.95) {
          hit = true;
          hitFromX = truckX;
          hitFromZ = truckZ;
        }
      }

      if (hit) {
        this.damageBarrier(b, hitFromX, hitFromZ);
        this.impactPosTmp.set(b.baseX, b.baseY + 0.55, b.baseZ);
        outResult.hitKind = 'barrier';
        outResult.soundKind = b.kind === 'jersey' ? 'stone' : 'metal';
        outResult.impactPos = this.impactPosTmp;
        outResult.brokenBarrierNow = true;
        return;
      }
    }

    // 2. Check Fallable Small Trees against Excavator Chassis, Arm & Dump Truck
    for (let i = 0; i < this.smallTrees.length; i++) {
      const tree = this.smallTrees[i];
      if (tree.felled) continue;

      let hit = false;
      let hitFromX = excX;
      let hitFromZ = excZ;

      const dExc = Math.hypot(excX - tree.x, excZ - tree.z);
      if (dExc < tree.radius + 1.65 && excSpeed > 0.16) {
        hit = true;
        hitFromX = excX;
        hitFromZ = excZ;
      }

      if (!hit && armSpeed > 0.25) {
        for (let a = 0; a < armPoints.length; a++) {
          const pt = armPoints[a];
          if (pt.y > tree.y + tree.height + 0.25 || pt.y < tree.y - 0.3) continue;
          if (Math.hypot(pt.x - tree.x, pt.z - tree.z) < tree.radius + 0.52) {
            hit = true;
            hitFromX = excX;
            hitFromZ = excZ;
            break;
          }
        }
      }

      if (!hit && truckSpeed > 0.35) {
        if (Math.hypot(truckX - tree.x, truckZ - tree.z) < tree.radius + 1.85) {
          hit = true;
          hitFromX = truckX;
          hitFromZ = truckZ;
        }
      }

      if (hit) {
        this.fellSmallTree(tree, hitFromX, hitFromZ, terrain);
        this.impactPosTmp.set(tree.x, tree.y + 0.85, tree.z);
        outResult.hitKind = 'small_tree';
        outResult.soundKind = 'wood';
        outResult.impactPos = this.impactPosTmp;
        outResult.felledTreeNow = true;
        return;
      }
    }
  }

  public resetAll(terrain: DynamicTerrain): void {
    for (let i = 0; i < this.barriers.length; i++) {
      const b = this.barriers[i];
      b.damaged = false;
      b.damageAnim = 0;
      b.baseY = terrain.getHeightAt(b.baseX, b.baseZ);
      b.root.position.set(b.baseX, b.baseY, b.baseZ);
      b.root.rotation.set(0, b.baseYaw, 0);
      b.bodyGroup.rotation.set(0, 0, 0);
      b.crackDecal.visible = false;
    }
    for (let i = 0; i < this.smallTrees.length; i++) {
      const tree = this.smallTrees[i];
      tree.felled = false;
      tree.fallAnim = 0;
      tree.y = terrain.getHeightAt(tree.x, tree.z);
      tree.root.position.set(tree.x, tree.y - 0.05, tree.z);
      tree.upperPivot.rotation.set(0, (tree.id * 1.13) % (Math.PI * 2), 0);
    }
  }

  public getBarriers(): readonly DestructibleBarrierItem[] {
    return this.barriers;
  }

  public getSmallTrees(): readonly FallableSmallTreeItem[] {
    return this.smallTrees;
  }

  public dispose(): void {
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
