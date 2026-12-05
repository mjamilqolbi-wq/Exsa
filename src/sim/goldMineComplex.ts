import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import {
  DynamicTerrain,
  GOLD_MINE_BENCH_Y,
  GOLD_MINE_CENTER,
  GOLD_MINE_RADIUS,
  GOLD_TROMMEL_POS,
} from './terrainPhysics';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _localPos = new THREE.Vector3();

export interface MineStructureCollider {
  x: number;
  z: number;
  yaw: number;
  halfW: number;
  minL: number;
  maxL: number;
  maxY: number;
}

interface OreNodeRecord {
  x: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  sx: number;
  sy: number;
  sz: number;
  sinkOffset: number;
}

export class GoldMineComplex {
  public readonly group = new THREE.Group();

  private readonly trommelDrum: THREE.Group;
  private readonly goldBeaconRing: THREE.Mesh;
  private readonly quartzNodesMesh: THREE.InstancedMesh;
  private readonly goldNuggetsMesh: THREE.InstancedMesh;
  private readonly sluiceGoldMesh: THREE.Mesh;
  private readonly sprayDrops: THREE.Mesh[] = [];

  private readonly quartzRecords: OreNodeRecord[] = [];
  private readonly goldRecords: OreNodeRecord[] = [];
  private readonly structureEntries: Array<{ obj: THREE.Object3D; col: MineStructureCollider }> = [];
  private readonly structureColliders: MineStructureCollider[] = [];

  private readonly washFoamMat: THREE.MeshStandardMaterial;
  private readonly concentrateMat: THREE.MeshStandardMaterial;
  private washBoostTimer = 0;

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    this.washFoamMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.65,
      roughness: 0.2,
    });
    this.concentrateMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 0.15,
      metalness: 0.78,
      roughness: 0.24,
    });
    this.ownMaterials.push(this.washFoamMat, this.concentrateMat);

    // 1. Entrance Signboard at the base of the mountain ramp off the main highway
    this.buildEntranceSign(materials, terrain);

    // 2. Mountain Adit Mine Tunnel Portal + Narrow-Gauge Rails + Loaded Ore Minecart
    this.buildMineTunnelPortal(materials, terrain);

    // 3. Composite Gold Trommel Wash Plant & Riffle Sluice Box
    const trommel = this.buildTrommelWashPlant(materials, terrain);
    this.trommelDrum = trommel.drum;
    this.sluiceGoldMesh = trommel.sluiceGold;

    // 4. Concentrate Sorting Shed, Gold Bullion Crates & Tripod Floodlight Towers
    this.buildSortingShedAndTowers(materials, terrain);

    // 5. Gleaming Gold-Quartz Ore Outcrops & Nugget Veins on the diggable hillside bank
    const ore = this.buildOreDeposits(materials, terrain);
    this.quartzNodesMesh = ore.quartzMesh;
    this.goldNuggetsMesh = ore.goldMesh;
    this.group.add(this.quartzNodesMesh, this.goldNuggetsMesh);

    // 6. Gold Survey Stakes & Beacon Ring marking the Gold Mine Ore Bench
    this.goldBeaconRing = this.buildSurveyMarkers(materials, terrain);
  }

  private buildEntranceSign(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const sx = 80.2;
    const sz = 16.8;
    const sy = terrain.getHeightAt(sx, sz);

    const signGrp = new THREE.Group();
    signGrp.position.set(sx, sy, sz);
    signGrp.rotation.y = -Math.PI * 0.42; // Faces highway & approaching vehicles

    const postGeo = new THREE.CylinderGeometry(0.065, 0.075, 3.3, 8);
    const boardGeo = new THREE.BoxGeometry(2.85, 1.45, 0.09);
    const frameGeo = new THREE.BoxGeometry(2.96, 1.56, 0.06);
    const topLampGeo = new THREE.SphereGeometry(0.11, 8, 8);
    this.ownGeometries.push(postGeo, boardGeo, frameGeo, topLampGeo);

    [-1.1, 1.1].forEach((px) => {
      const post = new THREE.Mesh(postGeo, materials.darkChassis);
      post.position.set(px, 1.65, 0);
      post.castShadow = true;
      signGrp.add(post);
    });

    const frame = new THREE.Mesh(frameGeo, materials.yellowPaint);
    frame.position.set(0, 2.55, -0.02);
    frame.castShadow = true;

    const board = new THREE.Mesh(boardGeo, materials.goldSignBoard);
    board.position.set(0, 2.55, 0.03);

    const lamp = new THREE.Mesh(topLampGeo, materials.villageLampGlow);
    lamp.position.set(0, 3.38, 0.16);

    signGrp.add(frame, board, lamp);
    this.group.add(signGrp);
    const signCol: MineStructureCollider = {
      x: sx,
      z: sz,
      yaw: signGrp.rotation.y,
      halfW: 1.55,
      minL: -0.35,
      maxL: 0.35,
      maxY: 3.4,
    };
    this.structureColliders.push(signCol);
    this.structureEntries.push({ obj: signGrp, col: signCol });
  }

  private buildMineTunnelPortal(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const px = 108.5;
    const pz = 22.0;
    const py = terrain.getHeightAt(px - 2.5, pz);

    const portal = new THREE.Group();
    portal.position.set(px, Math.max(GOLD_MINE_BENCH_Y, py - 0.1), pz);
    portal.rotation.y = -Math.PI / 2; // Mouth faces -X (onto the bench)

    const tunnelVoidMat = new THREE.MeshStandardMaterial({
      color: 0x090b0f,
      roughness: 0.98,
      metalness: 0.0,
    });
    this.ownMaterials.push(tunnelVoidMat);

    // Timber-frame portal arch sets (3 sequential heavy timber bents)
    const postGeo = new THREE.BoxGeometry(0.42, 4.4, 0.42);
    const capBeamGeo = new THREE.BoxGeometry(4.8, 0.44, 0.46);
    const braceGeo = new THREE.BoxGeometry(0.28, 1.25, 0.28);
    const roofPlankGeo = new THREE.BoxGeometry(4.6, 0.22, 4.2);
    const voidGeo = new THREE.BoxGeometry(3.4, 3.85, 4.4);
    const collarRockGeo = new THREE.DodecahedronGeometry(1.45, 1);
    const bulbGeo = new THREE.SphereGeometry(0.11, 8, 8);

    this.ownGeometries.push(
      postGeo,
      capBeamGeo,
      braceGeo,
      roofPlankGeo,
      voidGeo,
      collarRockGeo,
      bulbGeo,
    );

    const voidBox = new THREE.Mesh(voidGeo, tunnelVoidMat);
    voidBox.position.set(0, 1.92, -1.6);
    portal.add(voidBox);

    [-1.4, -0.1, 1.2].forEach((tz) => {
      [-1.95, 1.95].forEach((tx) => {
        const post = new THREE.Mesh(postGeo, materials.woodTimber);
        post.position.set(tx, 2.2, tz);
        post.castShadow = true;
        portal.add(post);

        const brace = new THREE.Mesh(braceGeo, materials.woodTimber);
        brace.position.set(tx * 0.72, 3.7, tz);
        brace.rotation.z = tx < 0 ? -0.78 : 0.78;
        portal.add(brace);
      });

      const beam = new THREE.Mesh(capBeamGeo, materials.woodTimber);
      beam.position.set(0, 4.35, tz);
      beam.castShadow = true;
      portal.add(beam);
    });

    const roofLagging = new THREE.Mesh(roofPlankGeo, materials.woodTimber);
    roofLagging.position.set(0, 4.62, -0.2);
    roofLagging.castShadow = true;
    portal.add(roofLagging);

    // String work lights inside portal arch
    [-1.2, 0, 1.2].forEach((lx) => {
      const bulb = new THREE.Mesh(bulbGeo, materials.villageLampGlow);
      bulb.position.set(lx, 3.92, 1.08);
      portal.add(bulb);
    });

    // Flanking quartz & dark rock outcrops anchoring the portal into the mountain wall
    [
      [-2.85, 1.0, 0.9, 1.2],
      [2.85, 1.1, 0.95, 1.3],
      [-2.4, 3.8, 0.35, 1.15],
      [2.4, 3.7, 0.4, 1.1],
      [0, 5.15, -0.35, 1.45],
    ].forEach(([rx, ry, rz, sc], idx) => {
      const rock = new THREE.Mesh(
        collarRockGeo,
        idx % 2 === 0 ? materials.rockMaterial : materials.quartzRock,
      );
      rock.position.set(rx, ry, rz);
      rock.scale.set(sc * 1.1, sc * 0.85, sc);
      rock.rotation.set(idx * 0.5, idx * 0.9, 0.2);
      rock.castShadow = true;
      rock.receiveShadow = true;
      portal.add(rock);
    });

    // Narrow-gauge steel rail tracks extending from inside tunnel onto bench
    const railGeo = new THREE.BoxGeometry(0.08, 0.1, 8.2);
    const sleeperGeo = new THREE.BoxGeometry(1.45, 0.08, 0.18);
    this.ownGeometries.push(railGeo, sleeperGeo);

    [-0.52, 0.52].forEach((rx) => {
      const rail = new THREE.Mesh(railGeo, materials.gunmetalSteel);
      rail.position.set(rx, 0.09, 2.2);
      portal.add(rail);
    });
    for (let z = -1.2; z <= 5.8; z += 0.72) {
      const sleeper = new THREE.Mesh(sleeperGeo, materials.woodTimber);
      sleeper.position.set(0, 0.03, z);
      portal.add(sleeper);
    }

    // 6-Part Minecart (Lori Tambang) loaded with sparkling gold ore on tracks
    const cart = new THREE.Group();
    cart.position.set(0, 0.14, 3.25);
    const tubGeo = new THREE.BoxGeometry(1.18, 0.72, 1.75);
    const lipGeo = new THREE.BoxGeometry(1.28, 0.1, 1.85);
    const cartWheelGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.1, 12);
    cartWheelGeo.rotateZ(Math.PI / 2);
    const oreHeapGeo = new THREE.DodecahedronGeometry(0.46, 1);
    const goldChunkGeo = new THREE.OctahedronGeometry(0.18, 0);
    this.ownGeometries.push(tubGeo, lipGeo, cartWheelGeo, oreHeapGeo, goldChunkGeo);

    const tub = new THREE.Mesh(tubGeo, materials.truckBedSteel);
    tub.position.y = 0.54;
    tub.castShadow = true;
    const lip = new THREE.Mesh(lipGeo, materials.yellowAccent);
    lip.position.y = 0.9;
    cart.add(tub, lip);

    [
      [-0.52, 0.52],
      [0.52, 0.52],
      [-0.52, -0.52],
      [0.52, -0.52],
    ].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(cartWheelGeo, materials.darkChassis);
      w.position.set(wx, 0.18, wz);
      cart.add(w);
    });

    // Quartz & gold nuggets piled inside the minecart
    [-0.35, 0.25].forEach((oz, i) => {
      const q = new THREE.Mesh(oreHeapGeo, materials.quartzRock);
      q.position.set(i === 0 ? -0.14 : 0.16, 0.92, oz);
      q.scale.set(1.1, 0.75, 1.0);
      cart.add(q);
    });
    [
      [-0.22, 1.18, -0.25],
      [0.18, 1.22, 0.12],
      [0.02, 1.26, -0.04],
      [-0.12, 1.15, 0.38],
      [0.26, 1.14, -0.35],
    ].forEach(([gx, gy, gz], idx) => {
      const nugget = new THREE.Mesh(goldChunkGeo, materials.goldMetal);
      nugget.position.set(gx, gy, gz);
      nugget.rotation.set(idx * 0.7, idx * 1.1, 0.3);
      cart.add(nugget);
    });

    portal.add(cart);
    this.group.add(portal);
    const portalCol: MineStructureCollider = {
      x: px,
      z: pz,
      yaw: portal.rotation.y,
      halfW: 2.95,
      minL: -3.2,
      maxL: 4.2,
      maxY: 5.4,
    };
    this.structureColliders.push(portalCol);
    this.structureEntries.push({ obj: portal, col: portalCol });
  }

  private buildTrommelWashPlant(
    materials: MaterialLibrary,
    terrain: DynamicTerrain,
  ): { drum: THREE.Group; sluiceGold: THREE.Mesh } {
    const tx = GOLD_TROMMEL_POS.x;
    const tz = GOLD_TROMMEL_POS.y;
    const ty = terrain.getHeightAt(tx, tz);

    const plant = new THREE.Group();
    plant.position.set(tx, ty, tz);
    plant.rotation.y = 0.25;

    // Skid base & steel support legs
    const skidGeo = new THREE.BoxGeometry(2.75, 0.24, 5.6);
    const legGeo = new THREE.BoxGeometry(0.18, 1.95, 0.18);
    const hopperWallGeo = new THREE.BoxGeometry(2.35, 1.15, 1.95);
    const hopperRimGeo = new THREE.BoxGeometry(2.55, 0.14, 2.15);
    const motorBoxGeo = new THREE.BoxGeometry(1.15, 0.95, 1.35);
    const stackGeo = new THREE.CylinderGeometry(0.06, 0.075, 1.1, 8);
    const sluiceBedGeo = new THREE.BoxGeometry(1.45, 0.18, 2.75);
    const sluiceGoldGeo = new THREE.BoxGeometry(1.15, 0.06, 2.25);
    const pipeGeo = new THREE.CylinderGeometry(0.065, 0.065, 2.9, 8);

    this.ownGeometries.push(
      skidGeo,
      legGeo,
      hopperWallGeo,
      hopperRimGeo,
      motorBoxGeo,
      stackGeo,
      sluiceBedGeo,
      sluiceGoldGeo,
      pipeGeo,
    );

    const skid = new THREE.Mesh(skidGeo, materials.darkChassis);
    skid.position.set(0, 0.12, 0);
    skid.receiveShadow = true;
    skid.castShadow = true;
    plant.add(skid);

    [
      [-1.08, -2.2],
      [1.08, -2.2],
      [-1.08, 0.2],
      [1.08, 0.2],
      [-1.08, 2.3],
      [1.08, 2.3],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, materials.gunmetalSteel);
      leg.position.set(lx, 1.1, lz);
      leg.castShadow = true;
      plant.add(leg);
    });

    // Feed Hopper Chute (North/front end where excavator can pour ore!)
    const hopper = new THREE.Mesh(hopperWallGeo, materials.yellowPaint);
    hopper.position.set(0, 2.35, -1.75);
    hopper.castShadow = true;
    const hopperRim = new THREE.Mesh(hopperRimGeo, materials.hazardStripe);
    hopperRim.position.set(0, 2.95, -1.75);
    const hopperOre = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.22, 1.5),
      materials.goldMetal,
    );
    hopperOre.position.set(0, 2.86, -1.75);
    this.ownGeometries.push(hopperOre.geometry);
    plant.add(hopper, hopperRim, hopperOre);

    // Animated Perforated Trommel Drum
    const drumGroup = new THREE.Group();
    drumGroup.position.set(0, 2.02, 0.45);
    drumGroup.rotation.x = 0.08;

    const drumShellGeo = new THREE.CylinderGeometry(0.76, 0.76, 2.85, 16, 1, true);
    drumShellGeo.rotateX(Math.PI / 2);
    const drumBandGeo = new THREE.CylinderGeometry(0.81, 0.81, 0.22, 16);
    drumBandGeo.rotateX(Math.PI / 2);
    const drumFinGeo = new THREE.BoxGeometry(0.08, 1.56, 2.6);

    this.ownGeometries.push(drumShellGeo, drumBandGeo, drumFinGeo);

    const drumShell = new THREE.Mesh(drumShellGeo, materials.gunmetalSteel);
    drumShell.castShadow = true;
    drumGroup.add(drumShell);

    [-1.15, 0, 1.15].forEach((bz) => {
      const band = new THREE.Mesh(drumBandGeo, materials.hazardStripe);
      band.position.z = bz;
      drumGroup.add(band);
    });

    const finA = new THREE.Mesh(drumFinGeo, materials.darkChassis);
    const finB = new THREE.Mesh(drumFinGeo, materials.darkChassis);
    finB.rotation.z = Math.PI / 2;
    drumGroup.add(finA, finB);
    plant.add(drumGroup);

    // Gold Recovery Riffle Sluice Box extending behind drum
    const sluice = new THREE.Mesh(sluiceBedGeo, materials.truckBedSteel);
    sluice.position.set(0, 1.18, 2.25);
    sluice.rotation.x = 0.16;
    sluice.castShadow = true;
    const sluiceGold = new THREE.Mesh(sluiceGoldGeo, this.concentrateMat);
    sluiceGold.position.set(0, 1.29, 2.25);
    sluiceGold.rotation.x = 0.16;
    plant.add(sluice, sluiceGold);

    // Diesel Wash Pump Housing & Water Spray Pipe
    const motor = new THREE.Mesh(motorBoxGeo, materials.truckBodyPaint);
    motor.position.set(1.05, 0.72, -0.8);
    motor.castShadow = true;
    const exhaust = new THREE.Mesh(stackGeo, materials.darkChassis);
    exhaust.position.set(1.25, 1.55, -0.95);
    const waterPipe = new THREE.Mesh(pipeGeo, materials.chromeRod);
    waterPipe.position.set(-0.92, 1.75, 0.15);
    waterPipe.rotation.x = Math.PI / 2;
    plant.add(motor, exhaust, waterPipe);

    // High-pressure wash spray droplets inside hopper & sluice chute
    const sprayDropGeo = new THREE.SphereGeometry(0.065, 6, 6);
    this.ownGeometries.push(sprayDropGeo);
    for (let i = 0; i < 10; i++) {
      const drop = new THREE.Mesh(sprayDropGeo, this.washFoamMat);
      drop.position.set(-0.55 + (i % 5) * 0.27, 2.2 - (i >= 5 ? 0.55 : 0), i < 5 ? -1.45 + i * 0.28 : 1.55 + (i - 5) * 0.34);
      plant.add(drop);
      this.sprayDrops.push(drop);
    }

    this.group.add(plant);
    const plantCol: MineStructureCollider = {
      x: tx,
      z: tz,
      yaw: plant.rotation.y,
      halfW: 1.55,
      minL: -2.95,
      maxL: 3.1,
      maxY: 3.15,
    };
    this.structureColliders.push(plantCol);
    this.structureEntries.push({ obj: plant, col: plantCol });
    return { drum: drumGroup, sluiceGold };
  }

  private buildSortingShedAndTowers(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const sx = 87.5;
    const sz = 13.5;
    const sy = terrain.getHeightAt(sx, sz);

    const shed = new THREE.Group();
    shed.position.set(sx, sy, sz);
    shed.rotation.y = -0.35;

    const concretePadGeo = new THREE.BoxGeometry(5.2, 0.45, 4.0);
    const postGeo = new THREE.BoxGeometry(0.16, 2.75, 0.16);
    const roofGeo = new THREE.BoxGeometry(5.6, 0.12, 4.4);
    const tableGeo = new THREE.BoxGeometry(2.4, 0.88, 1.05);
    const palletGeo = new THREE.BoxGeometry(1.35, 0.14, 1.1);
    const bullionBarGeo = new THREE.BoxGeometry(0.28, 0.12, 0.15);
    const crateGeo = new THREE.BoxGeometry(0.95, 0.65, 0.75);
    const lampGeo = new THREE.SphereGeometry(0.10, 8, 8);

    this.ownGeometries.push(
      concretePadGeo,
      postGeo,
      roofGeo,
      tableGeo,
      palletGeo,
      bullionBarGeo,
      crateGeo,
      lampGeo,
    );

    const pad = new THREE.Mesh(concretePadGeo, materials.gunmetalSteel);
    pad.position.y = -0.05;
    pad.receiveShadow = true;
    shed.add(pad);

    [
      [-2.2, -1.65],
      [2.2, -1.65],
      [-2.2, 1.65],
      [2.2, 1.65],
    ].forEach(([px, pz]) => {
      const p = new THREE.Mesh(postGeo, materials.woodTimber);
      p.position.set(px, 1.48, pz);
      p.castShadow = true;
      shed.add(p);
    });

    const roof = new THREE.Mesh(roofGeo, materials.corrugatedZinc);
    roof.position.set(0, 2.94, 0);
    roof.rotation.x = 0.14;
    roof.castShadow = true;
    shed.add(roof);

    const lamp = new THREE.Mesh(lampGeo, materials.villageLampGlow);
    lamp.position.set(0, 2.76, 0.25);
    shed.add(lamp);

    // Sorting Table & Stacked Gold Bullion Bars
    const table = new THREE.Mesh(tableGeo, materials.woodTimber);
    table.position.set(-0.9, 0.58, -0.4);
    table.castShadow = true;
    shed.add(table);

    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        const bar = new THREE.Mesh(bullionBarGeo, materials.goldMetal);
        bar.position.set(-1.55 + col * 0.36, 1.08 + row * 0.13, -0.42);
        bar.rotation.y = (col % 2) * 0.08;
        bar.castShadow = true;
        shed.add(bar);
      }
    }

    const pallet = new THREE.Mesh(palletGeo, materials.woodTimber);
    pallet.position.set(1.25, 0.24, 0.45);
    const crate = new THREE.Mesh(crateGeo, materials.yellowAccent);
    crate.position.set(1.25, 0.64, 0.45);
    crate.castShadow = true;
    shed.add(pallet, crate);

    this.group.add(shed);
    const shedCol: MineStructureCollider = {
      x: sx,
      z: sz,
      yaw: shed.rotation.y,
      halfW: 2.65,
      minL: -2.05,
      maxL: 2.05,
      maxY: 3.1,
    };
    this.structureColliders.push(shedCol);
    this.structureEntries.push({ obj: shed, col: shedCol });

    // 2 Tall Tripod Floodlight Towers lighting the Mountain Gold Mine Bench
    const towerPoleGeo = new THREE.CylinderGeometry(0.06, 0.09, 5.4, 8);
    const towerBaseGeo = new THREE.CylinderGeometry(0.55, 0.72, 0.42, 6);
    const headBarGeo = new THREE.BoxGeometry(1.15, 0.24, 0.18);
    const spotLensGeo = new THREE.BoxGeometry(0.32, 0.18, 0.08);
    this.ownGeometries.push(towerPoleGeo, towerBaseGeo, headBarGeo, spotLensGeo);

    [
      { x: 89.2, z: 27.6, yaw: 0.75 },
      { x: 103.2, z: 12.6, yaw: -2.55 },
    ].forEach(({ x, z, yaw }) => {
      const ty = terrain.getHeightAt(x, z);
      const tower = new THREE.Group();
      tower.position.set(x, ty, z);
      tower.rotation.y = yaw;

      const base = new THREE.Mesh(towerBaseGeo, materials.yellowPaint);
      base.position.y = 0.21;
      base.castShadow = true;
      const pole = new THREE.Mesh(towerPoleGeo, materials.gunmetalSteel);
      pole.position.y = 2.8;
      pole.castShadow = true;
      const head = new THREE.Mesh(headBarGeo, materials.darkChassis);
      head.position.set(0, 5.55, 0);
      [-0.36, 0, 0.36].forEach((lx) => {
        const lens = new THREE.Mesh(spotLensGeo, materials.workLightEmissive);
        lens.position.set(lx, 5.55, 0.1);
        tower.add(lens);
      });

      tower.add(base, pole, head);
      this.group.add(tower);
    });
  }

  private buildOreDeposits(materials: MaterialLibrary, terrain: DynamicTerrain) {
    const quartzCount = 42;
    const goldCount = 54;

    const qGeo = new THREE.DodecahedronGeometry(0.46, 0);
    const gGeo = new THREE.OctahedronGeometry(0.24, 0);
    this.ownGeometries.push(qGeo, gGeo);

    const quartzMesh = new THREE.InstancedMesh(qGeo, materials.quartzRock, quartzCount);
    const goldMesh = new THREE.InstancedMesh(gGeo, materials.goldMetal, goldCount);
    quartzMesh.castShadow = true;
    quartzMesh.receiveShadow = true;
    goldMesh.castShadow = true;

    let seed = 8821;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < quartzCount; i++) {
      const a = rand() * Math.PI * 2;
      const r = 1.4 + Math.pow(rand(), 0.72) * 8.2;
      const x = GOLD_MINE_CENTER.x + 2.2 + Math.cos(a) * r * 0.78;
      const z = GOLD_MINE_CENTER.y + Math.sin(a) * r * 0.92;
      const s = 0.68 + rand() * 1.15;
      const rec: OreNodeRecord = {
        x,
        z,
        rotX: rand() * Math.PI,
        rotY: rand() * Math.PI * 2,
        rotZ: rand() * Math.PI,
        sx: s * (0.85 + rand() * 0.45),
        sy: s * (0.58 + rand() * 0.42),
        sz: s * (0.85 + rand() * 0.45),
        sinkOffset: s * 0.14,
      };
      this.quartzRecords.push(rec);

      const y = terrain.getHeightAt(x, z);
      _dummy.position.set(x, y + rec.sinkOffset, z);
      _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
      _dummy.scale.set(rec.sx, rec.sy, rec.sz);
      _dummy.updateMatrix();
      quartzMesh.setMatrixAt(i, _dummy.matrix);

      const t = 0.85 + rand() * 0.25;
      _color.setRGB(t, t * 0.96, t * 0.86);
      quartzMesh.setColorAt(i, _color);
    }

    for (let i = 0; i < goldCount; i++) {
      const a = rand() * Math.PI * 2;
      const r = 1.0 + Math.pow(rand(), 0.75) * 8.6;
      const x = GOLD_MINE_CENTER.x + 2.0 + Math.cos(a) * r * 0.82;
      const z = GOLD_MINE_CENTER.y + Math.sin(a) * r * 0.95;
      const s = 0.65 + rand() * 0.95;
      const rec: OreNodeRecord = {
        x,
        z,
        rotX: rand() * Math.PI,
        rotY: rand() * Math.PI * 2,
        rotZ: rand() * Math.PI,
        sx: s * (0.9 + rand() * 0.4),
        sy: s * (0.65 + rand() * 0.35),
        sz: s * (0.9 + rand() * 0.4),
        sinkOffset: s * 0.08,
      };
      this.goldRecords.push(rec);

      const y = terrain.getHeightAt(x, z);
      _dummy.position.set(x, y + rec.sinkOffset, z);
      _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
      _dummy.scale.set(rec.sx, rec.sy, rec.sz);
      _dummy.updateMatrix();
      goldMesh.setMatrixAt(i, _dummy.matrix);
    }

    quartzMesh.instanceMatrix.needsUpdate = true;
    if (quartzMesh.instanceColor) quartzMesh.instanceColor.needsUpdate = true;
    goldMesh.instanceMatrix.needsUpdate = true;
    quartzMesh.computeBoundingSphere();
    goldMesh.computeBoundingSphere();

    return { quartzMesh, goldMesh };
  }

  private buildSurveyMarkers(materials: MaterialLibrary, terrain: DynamicTerrain): THREE.Mesh {
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.5, 8);
    const capGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.35, 8);
    const ringGeo = new THREE.RingGeometry(GOLD_MINE_RADIUS - 0.18, GOLD_MINE_RADIUS + 0.16, 48);
    ringGeo.rotateX(-Math.PI / 2);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });

    this.ownGeometries.push(poleGeo, capGeo, ringGeo);
    this.ownMaterials.push(ringMat);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sx = GOLD_MINE_CENTER.x + Math.cos(a) * (GOLD_MINE_RADIUS + 0.5);
      const sz = GOLD_MINE_CENTER.y + Math.sin(a) * (GOLD_MINE_RADIUS + 0.5);
      const sy = terrain.getHeightAt(sx, sz);

      const stake = new THREE.Group();
      stake.position.set(sx, sy, sz);
      const pole = new THREE.Mesh(poleGeo, materials.surveyStakeWhite);
      pole.position.y = 0.75;
      pole.castShadow = true;
      const cap = new THREE.Mesh(capGeo, materials.yellowAccent);
      cap.position.y = 1.35;
      stake.add(pole, cap);
      this.group.add(stake);
    }

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(GOLD_MINE_CENTER.x, GOLD_MINE_BENCH_Y + 0.1, GOLD_MINE_CENTER.y);
    this.group.add(ring);
    return ring;
  }

  public syncOreAt(wx: number, wz: number, radius: number, terrain: DynamicTerrain): void {
    const rSq = radius * radius;
    let qChanged = false;
    for (let i = 0; i < this.quartzRecords.length; i++) {
      const rec = this.quartzRecords[i];
      const dx = rec.x - wx;
      const dz = rec.z - wz;
      if (dx * dx + dz * dz <= rSq) {
        const y = terrain.getHeightAt(rec.x, rec.z);
        _dummy.position.set(rec.x, y + rec.sinkOffset, rec.z);
        _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
        _dummy.scale.set(rec.sx, rec.sy, rec.sz);
        _dummy.updateMatrix();
        this.quartzNodesMesh.setMatrixAt(i, _dummy.matrix);
        qChanged = true;
      }
    }
    if (qChanged) this.quartzNodesMesh.instanceMatrix.needsUpdate = true;

    let gChanged = false;
    for (let i = 0; i < this.goldRecords.length; i++) {
      const rec = this.goldRecords[i];
      const dx = rec.x - wx;
      const dz = rec.z - wz;
      if (dx * dx + dz * dz <= rSq) {
        const y = terrain.getHeightAt(rec.x, rec.z);
        _dummy.position.set(rec.x, y + rec.sinkOffset, rec.z);
        _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
        _dummy.scale.set(rec.sx, rec.sy, rec.sz);
        _dummy.updateMatrix();
        this.goldNuggetsMesh.setMatrixAt(i, _dummy.matrix);
        gChanged = true;
      }
    }
    if (gChanged) this.goldNuggetsMesh.instanceMatrix.needsUpdate = true;
  }

  public syncAllOre(terrain: DynamicTerrain): void {
    this.syncOreAt(GOLD_MINE_CENTER.x, GOLD_MINE_CENTER.y, 24, terrain);
  }

  public isInsideTrommelHopper(worldPos: THREE.Vector3): boolean {
    const dx = worldPos.x - GOLD_TROMMEL_POS.x;
    const dz = worldPos.z - (GOLD_TROMMEL_POS.y - 1.75);
    return dx * dx + dz * dz < 2.25 && worldPos.y > GOLD_MINE_BENCH_Y + 1.2 && worldPos.y < GOLD_MINE_BENCH_Y + 4.4;
  }

  public getStructureColliders(): readonly MineStructureCollider[] {
    return this.structureColliders;
  }

  public pointHitsStructure(worldPos: THREE.Vector3, pad: number): boolean {
    for (let i = 0; i < this.structureEntries.length; i++) {
      const entry = this.structureEntries[i];
      const dx = worldPos.x - entry.obj.position.x;
      const dz = worldPos.z - entry.obj.position.z;
      if (dx * dx + dz * dz > 42) continue;
      entry.obj.updateWorldMatrix(true, false);
      _localPos.copy(worldPos);
      entry.obj.worldToLocal(_localPos);
      const col = entry.col;
      if (
        Math.abs(_localPos.x) < col.halfW + pad &&
        _localPos.z > col.minL - pad &&
        _localPos.z < col.maxL + pad &&
        _localPos.y > -0.35 &&
        _localPos.y < col.maxY + pad
      ) {
        return true;
      }
    }
    return false;
  }

  public triggerHopperWash(): void {
    this.washBoostTimer = 3.2;
  }

  public update(dt: number, elapsedSec: number): void {
    if (this.washBoostTimer > 0) {
      this.washBoostTimer = Math.max(0, this.washBoostTimer - dt);
    }
    const washActive = this.washBoostTimer > 0;
    this.trommelDrum.rotation.z += dt * (washActive ? 2.95 : 1.65);

    this.concentrateMat.emissiveIntensity = washActive
      ? 0.45 + 0.35 * Math.sin(elapsedSec * 11.0)
      : 0.15;
    this.washFoamMat.opacity = washActive ? 0.85 : 0.42;
    this.sluiceGoldMesh.scale.y = washActive ? 1.18 + 0.08 * Math.sin(elapsedSec * 9.0) : 1.0;

    const dropSpeed = washActive ? 9.5 : 4.2;
    for (let i = 0; i < this.sprayDrops.length; i++) {
      const d = this.sprayDrops[i];
      const phase = (elapsedSec * dropSpeed + i * 0.72) % 1;
      const isHopper = i < 5;
      d.position.y = isHopper ? 2.55 - phase * 0.75 : 1.68 - phase * 0.42;
      const sc = washActive ? 1.15 + phase * 0.6 : 0.65 + phase * 0.25;
      d.scale.setScalar(sc);
    }

    const ringMat = this.goldBeaconRing.material as THREE.MeshBasicMaterial;
    ringMat.opacity = 0.45 + 0.25 * Math.sin(elapsedSec * 2.4);
  }

  public dispose(): void {
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
