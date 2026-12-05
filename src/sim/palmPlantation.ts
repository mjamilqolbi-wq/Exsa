import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain, PALM_ZONE_CENTER, PALM_ZONE_RADIUS } from './terrainPhysics';
import { SceneryObbCollider } from './indonesianScenery';

export type PalmStage = 'standing' | 'felled' | 'cut_logs' | 'mulched';

export interface PalmObstacle {
  x: number;
  z: number;
  radius: number;
  topY: number;
}

export interface PalmImpactResult {
  felledNow: number;
  cutNow: number;
  mulchedNow: number;
  impactPos: THREE.Vector3 | null;
}

interface PalmTreeEntity {
  id: number;
  x: number;
  z: number;
  groundY: number;
  height: number;
  stage: PalmStage;
  fallYaw: number;
  fallProgress: number; // 0..1 while tipping over
  pushHealth: number; // 1.0 -> 0 to fell when pushed or struck
  cutHits: number; // hits needed after felled -> cut_logs (1 strong hit)
  mulchHits: number; // hits needed after cut_logs -> mulched (2 hits)
  hitCooldown: number;
  wobbleTimer: number;
  rootGroup: THREE.Group;
  stumpMesh: THREE.Mesh;
  upperTreePivot: THREE.Group;
  cutLogsGroup: THREE.Group;
  crownGroup: THREE.Group;
  mulchGroup: THREE.Group;
}

const PALM_COORDS: ReadonlyArray<[number, number, number]> = [
  [-58.5, -49.5, 5.4],
  [-52.0, -51.0, 5.8],
  [-45.8, -47.2, 5.2],
  [-61.0, -42.5, 5.7],
  [-54.5, -43.5, 6.0],
  [-47.5, -40.5, 5.5],
  [-60.5, -35.8, 5.3],
  [-53.0, -36.8, 5.6],
  [-46.2, -33.5, 5.1],
  [-56.8, -55.2, 5.5],
];

const _tmpVec = new THREE.Vector3();
const _impactOut = new THREE.Vector3();

export class PalmPlantationSystem {
  public readonly group = new THREE.Group();
  private readonly trees: PalmTreeEntity[] = [];
  private readonly standingObstacles: PalmObstacle[] = [];
  private readonly fallenObstacles: PalmObstacle[] = [];
  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];

  private readonly beaconRing: THREE.Mesh;
  private signCollider!: SceneryObbCollider;

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    this.buildPlantationSignAndMarkers(materials, terrain);
    this.beaconRing = this.buildZoneRing(terrain);
    this.buildPalmTrees(materials, terrain);
  }

  private buildPlantationSignAndMarkers(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const sx = PALM_ZONE_CENTER.x + 13.8;
    const sz = PALM_ZONE_CENTER.y + 11.2;
    const sy = terrain.getHeightAt(sx, sz);

    const signGrp = new THREE.Group();
    signGrp.position.set(sx, sy, sz);
    signGrp.rotation.y = Math.PI * 0.25;

    const postGeo = new THREE.CylinderGeometry(0.06, 0.07, 3.0, 8);
    const frameGeo = new THREE.BoxGeometry(2.75, 1.32, 0.06);
    const boardGeo = new THREE.BoxGeometry(2.64, 1.22, 0.08);
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.4, 8);
    const capGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.3, 8);
    this.ownGeometries.push(postGeo, frameGeo, boardGeo, poleGeo, capGeo);

    [-1.05, 1.05].forEach((px) => {
      const post = new THREE.Mesh(postGeo, materials.darkChassis);
      post.position.set(px, 1.5, 0);
      post.castShadow = true;
      signGrp.add(post);
    });
    const frame = new THREE.Mesh(frameGeo, materials.yellowPaint);
    frame.position.set(0, 2.35, -0.02);
    frame.castShadow = true;
    const board = new THREE.Mesh(boardGeo, materials.palmSignBoard);
    board.position.set(0, 2.35, 0.03);
    signGrp.add(frame, board);
    this.group.add(signGrp);
    this.signCollider = {
      x: sx,
      z: sz,
      yaw: signGrp.rotation.y,
      halfW: 1.48,
      minL: -0.35,
      maxL: 0.35,
      maxY: 3.1,
    };

    // Perimeter green/yellow stakes marking Kebun Sawit clearing
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const kx = PALM_ZONE_CENTER.x + Math.cos(a) * (PALM_ZONE_RADIUS - 0.6);
      const kz = PALM_ZONE_CENTER.y + Math.sin(a) * (PALM_ZONE_RADIUS - 0.6);
      const ky = terrain.getHeightAt(kx, kz);
      const stake = new THREE.Group();
      stake.position.set(kx, ky, kz);
      const pole = new THREE.Mesh(poleGeo, materials.surveyStakeWhite);
      pole.position.y = 0.7;
      pole.castShadow = true;
      const cap = new THREE.Mesh(capGeo, materials.palmFruitBunch);
      cap.position.y = 1.25;
      stake.add(pole, cap);
      this.group.add(stake);
    }
  }

  private buildZoneRing(terrain: DynamicTerrain): THREE.Mesh {
    const ringGeo = new THREE.RingGeometry(PALM_ZONE_RADIUS - 1.2, PALM_ZONE_RADIUS - 0.85, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
    });
    this.ownGeometries.push(ringGeo);
    this.ownMaterials.push(ringMat);

    const ring = new THREE.Mesh(ringGeo, ringMat);
    const cy = terrain.getHeightAt(PALM_ZONE_CENTER.x, PALM_ZONE_CENTER.y);
    ring.position.set(PALM_ZONE_CENTER.x, cy + 0.08, PALM_ZONE_CENTER.y);
    this.group.add(ring);
    return ring;
  }

  private buildPalmTrees(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const stumpGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.56, 10);
    const cutFaceGeo = new THREE.CircleGeometry(0.31, 10);
    cutFaceGeo.rotateX(-Math.PI / 2);

    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 1.0, 10);
    const rachisGeo = new THREE.BoxGeometry(0.08, 0.055, 2.35);
    const leafletGeo = new THREE.BoxGeometry(0.66, 0.025, 0.82);
    const fruitGeo = new THREE.DodecahedronGeometry(0.22, 0);

    const segGeo = new THREE.CylinderGeometry(0.26, 0.29, 1.38, 10);
    segGeo.rotateZ(Math.PI / 2);
    const segCapGeo = new THREE.CircleGeometry(0.26, 10);
    segCapGeo.rotateY(Math.PI / 2);

    const mulchMoundGeo = new THREE.DodecahedronGeometry(0.42, 1);
    const chipGeo = new THREE.BoxGeometry(0.28, 0.08, 0.14);

    this.ownGeometries.push(
      stumpGeo,
      cutFaceGeo,
      trunkGeo,
      rachisGeo,
      leafletGeo,
      fruitGeo,
      segGeo,
      segCapGeo,
      mulchMoundGeo,
      chipGeo,
    );

    PALM_COORDS.forEach(([px, pz, height], idx) => {
      const groundY = terrain.getHeightAt(px, pz);
      const rootGroup = new THREE.Group();
      rootGroup.position.set(px, groundY, pz);

      const stumpMesh = new THREE.Mesh(stumpGeo, materials.palmBark);
      stumpMesh.position.y = 0.22;
      stumpMesh.castShadow = true;
      stumpMesh.receiveShadow = true;
      const stumpTop = new THREE.Mesh(cutFaceGeo, materials.palmCutWood);
      stumpTop.position.y = 0.505;
      stumpMesh.add(stumpTop);
      rootGroup.add(stumpMesh);

      // Pivots around y = 0.48 above ground when felling
      const upperTreePivot = new THREE.Group();
      upperTreePivot.position.set(0, 0.48, 0);
      const fallYaw = ((idx * 1.43) % (Math.PI * 2));
      upperTreePivot.rotation.order = 'YXZ';
      upperTreePivot.rotation.y = fallYaw;

      const upperLen = height - 0.5;
      const trunkMesh = new THREE.Mesh(trunkGeo, materials.palmBark);
      trunkMesh.scale.set(1, upperLen, 1);
      trunkMesh.position.y = upperLen * 0.5;
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      upperTreePivot.add(trunkMesh);

      // Base cut face visible on butt of fallen trunk
      const buttFace = new THREE.Mesh(cutFaceGeo, materials.palmCutWood);
      buttFace.rotation.x = Math.PI;
      buttFace.position.y = 0.01;
      upperTreePivot.add(buttFace);

      // Crown of 12 radiating pinnate palm fronds + 3 Fresh Fruit Bunches (TBS Sawit)
      const crownGroup = new THREE.Group();
      crownGroup.position.set(0, upperLen, 0);
      for (let f = 0; f < 12; f++) {
        const frond = new THREE.Group();
        const a = (f / 12) * Math.PI * 2 + (idx % 3) * 0.14;
        const tier = f % 2 === 0 ? 0.34 : 0.72;
        frond.rotation.y = a;

        const armPivot = new THREE.Group();
        armPivot.rotation.x = tier;
        const rachis = new THREE.Mesh(rachisGeo, materials.palmFrondGreen);
        rachis.position.set(0, 0, 1.15);
        rachis.castShadow = true;
        armPivot.add(rachis);

        for (let s = 0; s < 3; s++) {
          const leaf = new THREE.Mesh(leafletGeo, materials.palmFrondGreen);
          leaf.position.set(0, -0.02 - s * 0.06, 0.65 + s * 0.68);
          leaf.rotation.x = 0.12 + s * 0.18;
          leaf.scale.set(1.0 - s * 0.14, 1, 1);
          leaf.castShadow = true;
          armPivot.add(leaf);
        }
        frond.add(armPivot);
        crownGroup.add(frond);
      }

      for (let b = 0; b < 3; b++) {
        const a = (b / 3) * Math.PI * 2 + 0.4;
        const fruit = new THREE.Mesh(fruitGeo, materials.palmFruitBunch);
        fruit.position.set(Math.cos(a) * 0.30, -0.18, Math.sin(a) * 0.30);
        fruit.scale.set(1.0, 1.25, 1.0);
        fruit.castShadow = true;
        crownGroup.add(fruit);
      }
      upperTreePivot.add(crownGroup);
      rootGroup.add(upperTreePivot);

      // Stage 2: 3 cut palm log sections lying slightly offset along the felled axis
      const cutLogsGroup = new THREE.Group();
      cutLogsGroup.visible = false;
      cutLogsGroup.rotation.y = fallYaw;
      for (let s = 0; s < 3; s++) {
        const logSeg = new THREE.Group();
        logSeg.position.set(
          (s - 1) * 0.14 * (s % 2 === 0 ? 1 : -1),
          0.26,
          1.15 + s * 1.48,
        );
        logSeg.rotation.y = Math.PI / 2 + (s - 1) * 0.11;

        const body = new THREE.Mesh(segGeo, materials.palmBark);
        body.castShadow = true;
        body.receiveShadow = true;
        const capA = new THREE.Mesh(segCapGeo, materials.palmCutWood);
        capA.position.x = 0.695;
        const capB = new THREE.Mesh(segCapGeo, materials.palmCutWood);
        capB.rotation.y = Math.PI;
        capB.position.x = -0.695;
        logSeg.add(body, capA, capB);
        cutLogsGroup.add(logSeg);
      }
      // Detached chopped fronds resting beside the cut segments
      for (let d = 0; d < 4; d++) {
        const fPiece = new THREE.Mesh(leafletGeo, materials.palmFrondGreen);
        fPiece.position.set((d % 2 === 0 ? -0.85 : 0.92), 0.08, 4.9 + (d - 1.5) * 0.45);
        fPiece.rotation.set(0.06, d * 0.85, 0.08);
        fPiece.scale.set(1.25, 1.2, 1.5);
        cutLogsGroup.add(fPiece);
      }
      rootGroup.add(cutLogsGroup);

      // Stage 3: Shredded palm mulch piles & chips along cleared bed
      const mulchGroup = new THREE.Group();
      mulchGroup.visible = false;
      mulchGroup.rotation.y = fallYaw;
      for (let m = 0; m < 5; m++) {
        const mound = new THREE.Mesh(mulchMoundGeo, materials.palmMulchMat);
        mound.position.set(Math.sin(m * 1.9 + idx) * 0.45, 0.12, 0.85 + m * 0.92);
        mound.scale.set(1.35, 0.46, 1.2);
        mound.rotation.y = m * 0.9;
        mound.receiveShadow = true;
        mulchGroup.add(mound);
      }
      for (let c = 0; c < 14; c++) {
        const chip = new THREE.Mesh(chipGeo, c % 3 === 0 ? materials.palmCutWood : materials.palmMulchMat);
        chip.position.set(
          Math.sin(c * 2.7 + idx) * 1.15,
          0.06,
          0.5 + (c / 14) * 4.8,
        );
        chip.rotation.set((c % 3) * 0.12, c * 1.1, 0.08);
        chip.castShadow = true;
        mulchGroup.add(chip);
      }
      rootGroup.add(mulchGroup);

      this.group.add(rootGroup);

      this.trees.push({
        id: idx,
        x: px,
        z: pz,
        groundY,
        height,
        stage: 'standing',
        fallYaw,
        fallProgress: 0,
        pushHealth: 1.0,
        cutHits: 0,
        mulchHits: 0,
        hitCooldown: 0,
        wobbleTimer: 0,
        rootGroup,
        stumpMesh,
        upperTreePivot,
        cutLogsGroup,
        crownGroup,
        mulchGroup,
      });
    });
  }

  public getSignCollider(): SceneryObbCollider {
    return this.signCollider;
  }

  public getStandingObstacles(): readonly PalmObstacle[] {
    this.standingObstacles.length = 0;
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i];
      if (t.stage === 'standing') {
        this.standingObstacles.push({
          x: t.x,
          z: t.z,
          radius: 0.48,
          topY: t.groundY + t.height,
        });
      }
    }
    return this.standingObstacles;
  }

  public getFallenTrunkObstacles(): readonly PalmObstacle[] {
    this.fallenObstacles.length = 0;
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i];
      if ((t.stage === 'felled' && t.fallProgress > 0.35) || t.stage === 'cut_logs') {
        const sinF = Math.sin(t.fallYaw);
        const cosF = Math.cos(t.fallYaw);
        const spans = [1.2, 2.5, 3.85];
        for (let s = 0; s < spans.length; s++) {
          this.fallenObstacles.push({
            x: t.x + sinF * spans[s],
            z: t.z + cosF * spans[s],
            radius: 0.42,
            topY: t.groundY + 0.72,
          });
        }
      }
    }
    return this.fallenObstacles;
  }

  public applyPushesAndStrikes(
    dt: number,
    elapsedSec: number,
    excX: number,
    excZ: number,
    excSpeed: number,
    armPoints: readonly THREE.Vector3[],
    armSpeed: number,
  ): PalmImpactResult {
    let felledNow = 0;
    let cutNow = 0;
    let mulchedNow = 0;
    let impactHit = false;

    const ringMat = this.beaconRing.material as THREE.MeshBasicMaterial;
    ringMat.opacity = 0.34 + 0.18 * Math.sin(elapsedSec * 2.2);

    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i];
      if (t.hitCooldown > 0) {
        t.hitCooldown = Math.max(0, t.hitCooldown - dt);
      }
      if (t.wobbleTimer > 0) {
        t.wobbleTimer = Math.max(0, t.wobbleTimer - dt);
        if (t.stage === 'standing') {
          t.upperTreePivot.rotation.z = Math.sin(t.wobbleTimer * 36) * 0.065 * (t.wobbleTimer / 0.35);
        }
      } else if (t.stage === 'standing' && t.upperTreePivot.rotation.z !== 0) {
        t.upperTreePivot.rotation.z = 0;
      }

      // Animate tipping fall once felled
      if (t.stage === 'felled' && t.fallProgress < 1) {
        t.fallProgress = Math.min(1, t.fallProgress + dt * 1.25);
        const eased = 1 - Math.pow(1 - t.fallProgress, 2.2);
        t.upperTreePivot.rotation.x = eased * (Math.PI * 0.485);
      }

      if (t.stage === 'mulched') continue;

      if (t.stage === 'standing') {
        // 1. Check excavator chassis pushing against standing palm trunk
        const dxE = t.x - excX;
        const dzE = t.z - excZ;
        const distE = Math.hypot(dxE, dzE);
        let struckStanding = false;

        if (distE < 2.35 && excSpeed > 0.45) {
          t.pushHealth -= dt * (0.65 + excSpeed * 0.25);
          t.wobbleTimer = 0.28;
          struckStanding = true;
          _tmpVec.set(t.x, t.groundY + 1.1, t.z);
          if (t.pushHealth <= 0) {
            t.fallYaw = Math.atan2(dxE, dzE);
            t.upperTreePivot.rotation.y = t.fallYaw;
            t.cutLogsGroup.rotation.y = t.fallYaw;
            t.mulchGroup.rotation.y = t.fallYaw;
          }
        }

        // 2. Check excavator arm/bucket/grapple striking standing trunk
        if (!struckStanding || t.pushHealth > 0) {
          for (let a = 0; a < armPoints.length; a++) {
            const pt = armPoints[a];
            const pd = Math.hypot(pt.x - t.x, pt.z - t.z);
            if (pd < 0.92 && pt.y >= t.groundY && pt.y <= t.groundY + t.height) {
              if (armSpeed > 0.45 && t.hitCooldown <= 0) {
                t.pushHealth -= 0.56;
                t.hitCooldown = 0.42;
                t.wobbleTimer = 0.35;
                struckStanding = true;
                _tmpVec.copy(pt);
                if (t.pushHealth <= 0) {
                  t.fallYaw = Math.atan2(t.x - excX, t.z - excZ);
                  t.upperTreePivot.rotation.y = t.fallYaw;
                  t.cutLogsGroup.rotation.y = t.fallYaw;
                  t.mulchGroup.rotation.y = t.fallYaw;
                }
                break;
              }
            }
          }
        }

        if (t.pushHealth <= 0 && t.stage === 'standing') {
          t.stage = 'felled';
          t.fallProgress = 0.04;
          t.hitCooldown = 0.75;
          t.wobbleTimer = 0;
          t.upperTreePivot.rotation.z = 0;
          felledNow++;
          impactHit = true;
          _impactOut.copy(_tmpVec);
        } else if (struckStanding && !impactHit && t.wobbleTimer > 0.26) {
          impactHit = true;
          _impactOut.copy(_tmpVec);
        }
        continue;
      }

      // Stage 'felled' (must settle >= 0.75 before cutting) or 'cut_logs' -> strike along trunk line
      if (t.hitCooldown > 0 || armSpeed < 0.42) continue;
      if (t.stage === 'felled' && t.fallProgress < 0.78) continue;

      const sinF = Math.sin(t.fallYaw);
      const cosF = Math.cos(t.fallYaw);

      let hitFallen = false;
      for (let a = 0; a < Math.min(4, armPoints.length); a++) {
        const pt = armPoints[a];
        if (pt.y > t.groundY + 1.35 || pt.y < t.groundY - 0.65) continue;

        // Distance from felled trunk spine segment (0.3m .. height*0.92 from stump)
        const relX = pt.x - t.x;
        const relZ = pt.z - t.z;
        const along = THREE.MathUtils.clamp(relX * sinF + relZ * cosF, 0.35, t.height * 0.92);
        const cx = t.x + sinF * along;
        const cz = t.z + cosF * along;
        const dTrunk = Math.hypot(pt.x - cx, pt.z - cz);
        if (dTrunk < 0.98) {
          hitFallen = true;
          _impactOut.copy(pt);
          break;
        }
      }

      if (!hitFallen) continue;

      t.hitCooldown = 0.55;
      impactHit = true;

      if (t.stage === 'felled') {
        t.cutHits++;
        if (t.cutHits >= 1) {
          t.stage = 'cut_logs';
          t.upperTreePivot.visible = false;
          t.cutLogsGroup.visible = true;
          cutNow++;
        }
      } else if (t.stage === 'cut_logs') {
        t.mulchHits++;
        if (t.mulchHits >= 2) {
          t.stage = 'mulched';
          t.cutLogsGroup.visible = false;
          t.mulchGroup.visible = true;
          t.stumpMesh.scale.set(1.05, 0.32, 1.05);
          mulchedNow++;
        }
      }
    }

    return {
      felledNow,
      cutNow,
      mulchedNow,
      impactPos: impactHit ? _impactOut : null,
    };
  }

  public getProgressCounts(): { felledOrMore: number; cutOrMore: number; mulched: number; total: number } {
    let felledOrMore = 0;
    let cutOrMore = 0;
    let mulched = 0;
    for (let i = 0; i < this.trees.length; i++) {
      const s = this.trees[i].stage;
      if (s !== 'standing') felledOrMore++;
      if (s === 'cut_logs' || s === 'mulched') cutOrMore++;
      if (s === 'mulched') mulched++;
    }
    return { felledOrMore, cutOrMore, mulched, total: this.trees.length };
  }

  public resetAll(): void {
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i];
      t.stage = 'standing';
      t.fallProgress = 0;
      t.pushHealth = 1.0;
      t.cutHits = 0;
      t.mulchHits = 0;
      t.hitCooldown = 0;
      t.wobbleTimer = 0;
      t.fallYaw = ((i * 1.43) % (Math.PI * 2));
      t.upperTreePivot.visible = true;
      t.upperTreePivot.rotation.set(0, t.fallYaw, 0);
      t.cutLogsGroup.visible = false;
      t.mulchGroup.visible = false;
      t.stumpMesh.scale.set(1, 1, 1);
    }
  }

  public dispose(): void {
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
