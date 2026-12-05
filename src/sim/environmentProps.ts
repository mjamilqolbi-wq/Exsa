import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain, isOnGoldMineZone, isOnHighwayCorridor, isOnPalmZone, isOnRiverCorridor } from './terrainPhysics';
import {
  DumpTruckRig,
  FleetBlockerContext,
  FleetVehicleCollider,
  ProjectFleetManager,
  ProjectObstacle,
} from './projectVehicles';
import { SiteWorkersManager, WorkerEmergencyContext, WorkerThreatContext } from './siteWorkers';
import { INDONESIAN_HOUSE_SITES, IndonesianScenery, PlayableTreeObstacle, SceneryObbCollider, StaticPoleObstacle } from './indonesianScenery';
import { GoldMineComplex } from './goldMineComplex';
import { RiverAndArtisanalMine } from './riverAndArtisanalMine';
import { TimberLoggingSystem } from './timberLogging';
import { PalmPlantationSystem, PalmObstacle } from './palmPlantation';
import { DestructiblePropsManager } from './destructibleProps';

export interface BoulderObstacle {
  x: number;
  z: number;
  radius: number;
  baseY: number;
  topY: number;
}

export type ObstacleHitKind =
  | 'vehicle'
  | 'building'
  | 'boulder'
  | 'palm'
  | 'drum'
  | 'barrier'
  | 'small_tree';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

interface GravelRecord {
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

export class QuarryEnvironment {
  public readonly group = new THREE.Group();
  public readonly dumpTruck: DumpTruckRig;
  public readonly dumpTruckGroup: THREE.Group;
  public readonly fleet: ProjectFleetManager;
  public readonly workers: SiteWorkersManager;
  public readonly indonesianScenery: IndonesianScenery;
  public readonly goldMine: GoldMineComplex;
  public readonly riverMine: RiverAndArtisanalMine;
  public readonly timberLogging: TimberLoggingSystem;
  public readonly palmPlantation: PalmPlantationSystem;
  public readonly destructibleProps: DestructiblePropsManager;
  private readonly combinedColliders: FleetVehicleCollider[] = [];
  private readonly staticBuildingColliders: SceneryObbCollider[] = [];
  public readonly boulderObstacles: BoulderObstacle[] = [];

  private readonly trenchGroup = new THREE.Group();
  private readonly truckMarkerGroup = new THREE.Group();
  private readonly gradingGroup = new THREE.Group();
  private readonly basinGroup = new THREE.Group();
  private readonly embankmentGroup = new THREE.Group();

  private readonly trenchCapMat: THREE.MeshStandardMaterial;
  private readonly gradingCapMat: THREE.MeshStandardMaterial;
  private readonly basinCapMat: THREE.MeshStandardMaterial;
  private readonly embankmentCapMat: THREE.MeshStandardMaterial;
  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];

  private readonly bouldersMesh: THREE.InstancedMesh;
  private readonly gravelPebblesMesh: THREE.InstancedMesh;
  private readonly gravelRecords: GravelRecord[] = [];
  private flagMesh: THREE.Mesh | null = null;
  private fuelDrumCenters: Array<{ x: number; y: number; z: number }> = [];

  public readonly truckWorldPos = new THREE.Vector3(10.5, 0, -14.5);
  public readonly truckYaw = Math.PI * 0.18;

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    this.trenchCapMat = materials.surveyStakeRed.clone();
    this.gradingCapMat = materials.surveyStakeRed.clone();
    this.basinCapMat = materials.surveyStakeRed.clone();
    this.embankmentCapMat = materials.surveyStakeRed.clone();
    this.ownMaterials.push(
      this.trenchCapMat,
      this.gradingCapMat,
      this.basinCapMat,
      this.embankmentCapMat,
    );

    // 1. Realistic 10-Wheel Heavy Haul Dump Truck at Zone B (with driver & hydraulic bed)
    this.dumpTruck = new DumpTruckRig(materials);
    this.dumpTruckGroup = this.dumpTruck.group;
    const gy = terrain.getHeightAt(this.truckWorldPos.x, this.truckWorldPos.z);
    this.dumpTruckGroup.position.set(this.truckWorldPos.x, gy, this.truckWorldPos.z);
    this.dumpTruckGroup.rotation.order = 'YXZ';
    this.dumpTruckGroup.rotation.y = this.truckYaw;
    this.group.add(this.dumpTruckGroup);

    // 2. Additional Project Vehicles (Tanker Truck, Wheel Loader, Vibratory Compactor, 4x4 Pickup)
    this.fleet = new ProjectFleetManager(materials, terrain);
    this.group.add(this.fleet.group);

    // 2b. Animated Quarry Site Workers (Foreman, Safety Officer, Surveyor, Marshal, Crew, Mechanic)
    this.workers = new SiteWorkersManager(materials, terrain);
    this.group.add(this.workers.group);

    // 3. Site Office Container & Fuel Drums
    this.buildSiteOffice(materials, terrain);

    // 4. Mission Zone Survey Stakes & Markers
    this.buildZoneMarkers(materials, terrain);

    // 5. Quarry Boulders (InstancedMesh)
    this.bouldersMesh = this.buildBoulders(materials, terrain);
    this.group.add(this.bouldersMesh);

    // 6. Small Gravel Stones / Kerikil Kecil scattered in natural soil patches
    this.gravelPebblesMesh = this.buildGravelPebbles(materials, terrain);
    this.group.add(this.gravelPebblesMesh);

    // 7. Authentic Indonesian Tropical Scenery (Rumah Kampung, Kelapa, Pohon Rimbun, Pisang, Rumput, Jembatan)
    this.indonesianScenery = new IndonesianScenery(materials, terrain);
    this.group.add(this.indonesianScenery.group);

    // 8. Mountain Gold Mine Complex (Tambang Emas Bukit Gunung Timur: Portal, Lori, Trommel, Gudang Emas)
    this.goldMine = new GoldMineComplex(materials, terrain);
    this.group.add(this.goldMine.group);

    // 8b. Flowing River & Traditional Alluvial Gold Mine (Palong, Alkon Water Pump, Tenda & Pendulang Emas)
    this.riverMine = new RiverAndArtisanalMine(materials, terrain);
    this.group.add(this.riverMine.group);

    // 9. Forestry Timber Yard, Hardwood Logs & 6-Wheel Logging Truck
    this.timberLogging = new TimberLoggingSystem(materials, terrain);
    this.group.add(this.timberLogging.group);

    // 10. Kebun Sawit Replanting Plantation (NW Sector)
    this.palmPlantation = new PalmPlantationSystem(materials, terrain);
    this.group.add(this.palmPlantation.group);

    // 11. Destructible Road Barriers & Fallable Small Roadside Trees
    this.destructibleProps = new DestructiblePropsManager(materials, terrain);
    this.group.add(this.destructibleProps.group);

    // Pre-cache static building & structure OBBs for zero-GC collision checks
    const houses = this.indonesianScenery.getHouseColliders();
    for (let i = 0; i < houses.length; i++) {
      this.staticBuildingColliders.push(houses[i]);
    }
    const bridges = this.indonesianScenery.getBridgeColliders();
    for (let i = 0; i < bridges.length; i++) {
      this.staticBuildingColliders.push(bridges[i]);
    }
    const mineStructs = this.goldMine.getStructureColliders();
    for (let i = 0; i < mineStructs.length; i++) {
      this.staticBuildingColliders.push(mineStructs[i]);
    }
    const riverStructs = this.riverMine.getStructureColliders();
    for (let i = 0; i < riverStructs.length; i++) {
      this.staticBuildingColliders.push(riverStructs[i]);
    }
    this.staticBuildingColliders.push(this.timberLogging.getSignCollider());
    this.staticBuildingColliders.push(this.palmPlantation.getSignCollider());
  }

  public setTruckFillRatio(ratio: number): void {
    this.dumpTruck.setFillRatio(ratio);
  }

  public isInsideTruckBed(worldPos: THREE.Vector3): boolean {
    return this.dumpTruck.isInsideBed(worldPos);
  }

  public catchFallingSoilInTruck(worldPos: THREE.Vector3, volumeM3: number): boolean {
    return this.dumpTruck.tryCatchFallingSoil(worldPos, volumeM3);
  }

  public isInsideGoldTrommel(worldPos: THREE.Vector3): boolean {
    return this.goldMine.isInsideTrommelHopper(worldPos);
  }

  public triggerGoldTrommelWash(): void {
    this.goldMine.triggerHopperWash();
  }

  public updateMissionZoneProgress(
    trenchPct: number,
    gradingPct: number,
    basinPct: number,
    embankmentPct: number,
  ): void {
    const updateCap = (mat: THREE.MeshStandardMaterial, done: boolean) => {
      mat.color.setHex(done ? 0x10b981 : 0xef4444);
      mat.emissive.setHex(done ? 0x059669 : 0x000000);
      mat.emissiveIntensity = done ? 0.55 : 0;
    };
    updateCap(this.trenchCapMat, trenchPct >= 88);
    updateCap(this.gradingCapMat, gradingPct >= 88);
    updateCap(this.basinCapMat, basinPct >= 85);
    updateCap(this.embankmentCapMat, embankmentPct >= 85);
  }

  public updateFleet(
    dt: number,
    elapsedSec: number,
    terrain: DynamicTerrain,
    blockers?: FleetBlockerContext,
  ): void {
    this.fleet.update(dt, elapsedSec, terrain, blockers);
  }

  public updateWorkers(
    dt: number,
    elapsedSec: number,
    terrain: DynamicTerrain,
    threats?: WorkerThreatContext,
    emergency?: WorkerEmergencyContext,
  ): number {
    const hitCount = this.workers.update(dt, elapsedSec, terrain, threats, emergency);
    this.destructibleProps.update(dt);
    this.indonesianScenery.update(
      dt,
      threats?.excX ?? 0,
      threats?.excZ ?? 0,
      threats?.truckX ?? this.truckWorldPos.x,
      threats?.truckZ ?? this.truckWorldPos.z,
      emergency?.active ?? false,
      emergency?.ambulanceX ?? 0,
      emergency?.ambulanceZ ?? 0,
    );
    this.goldMine.update(dt, elapsedSec);
    this.riverMine.update(dt, elapsedSec, emergency?.active ?? false);
    if (this.flagMesh) {
      this.flagMesh.rotation.y = Math.sin(elapsedSec * 3.1) * 0.16;
      this.flagMesh.rotation.z = Math.sin(elapsedSec * 5.2) * 0.04;
    }
    return hitCount;
  }

  public getInjuredWorkersCount(): number {
    return this.workers.getInjuredCount();
  }

  public resetAllWorkers(terrain: DynamicTerrain): void {
    this.workers.resetAll(terrain);
  }

  public getVehicleObstacles(): ProjectObstacle[] {
    return this.fleet.getObstacles();
  }

  public getFleetColliders(): readonly FleetVehicleCollider[] {
    this.combinedColliders.length = 0;
    const fleetList = this.fleet.getColliders();
    for (let i = 0; i < fleetList.length; i++) {
      this.combinedColliders.push(fleetList[i]);
    }
    this.combinedColliders.push(this.timberLogging.getCollider());
    return this.combinedColliders;
  }

  public getStaticBuildingColliders(): readonly SceneryObbCollider[] {
    return this.staticBuildingColliders;
  }

  public getHighwayTruckColliders(): readonly SceneryObbCollider[] {
    return this.indonesianScenery.getHighwayTruckColliders();
  }

  public getStandingPalmObstacles(): readonly PalmObstacle[] {
    return this.palmPlantation.getStandingObstacles();
  }

  public getFallenPalmTrunkObstacles(): readonly PalmObstacle[] {
    return this.palmPlantation.getFallenTrunkObstacles();
  }

  public getPlayableTreeObstacles(): readonly PlayableTreeObstacle[] {
    return this.indonesianScenery.getPlayableTreeObstacles();
  }

  public getFuelDrumCenters(): readonly { x: number; y: number; z: number }[] {
    return this.fuelDrumCenters;
  }

  public getStaticPoleObstacles(): readonly StaticPoleObstacle[] {
    return this.indonesianScenery.getStaticPoleObstacles();
  }

  public pointHitsAnyVehicle(worldPos: THREE.Vector3, pad: number): boolean {
    return (
      this.dumpTruck.pointHitsTruck(worldPos, pad) ||
      this.fleet.pointHitsFleet(worldPos, pad) ||
      this.timberLogging.pointHitsTruck(worldPos, pad) ||
      this.indonesianScenery.pointHitsHighwayTruck(worldPos, pad)
    );
  }

  public applyDamageToHitVehicle(
    worldPos: THREE.Vector3,
    pad: number,
    severity = 0.9,
  ): boolean {
    if (this.dumpTruck.pointHitsTruck(worldPos, pad)) {
      this.dumpTruck.applyVisualDamage(worldPos, severity);
      return true;
    }
    if (this.fleet.applyDamageToHitVehicle(worldPos, pad, severity)) {
      return true;
    }
    if (this.timberLogging.pointHitsTruck(worldPos, pad)) {
      this.timberLogging.applyTruckVisualDamage(worldPos, severity);
      return true;
    }
    if (this.indonesianScenery.applyDamageToHitHighwayTruck(worldPos, pad, severity)) {
      return true;
    }
    return false;
  }

  public resetAllVehiclesAndProps(terrain: DynamicTerrain): void {
    this.dumpTruck.resetVisualDamage();
    this.fleet.resetVisualDamage();
    this.indonesianScenery.resetHighwayTruckDamage();
    this.destructibleProps.resetAll(terrain);
  }

  public pointHitsObstacleKind(worldPos: THREE.Vector3, pad: number): ObstacleHitKind | null {
    if (this.pointHitsAnyVehicle(worldPos, pad)) {
      return 'vehicle';
    }
    if (
      this.indonesianScenery.pointHitsHouse(worldPos, pad) ||
      this.indonesianScenery.pointHitsBridgeRail(worldPos, pad) ||
      this.goldMine.pointHitsStructure(worldPos, pad) ||
      this.riverMine.pointHitsStructure(worldPos, pad)
    ) {
      return 'building';
    }
    if (this.indonesianScenery.pointHitsPlayableTree(worldPos, pad)) {
      return 'palm';
    }
    for (let i = 0; i < this.boulderObstacles.length; i++) {
      const b = this.boulderObstacles[i];
      if (worldPos.y < b.baseY - 0.3 || worldPos.y > b.topY + pad) continue;
      const dx = worldPos.x - b.x;
      const dz = worldPos.z - b.z;
      const r = b.radius + pad;
      if (dx * dx + dz * dz < r * r) {
        return 'boulder';
      }
    }
    const palms = this.palmPlantation.getStandingObstacles();
    for (let i = 0; i < palms.length; i++) {
      const p = palms[i];
      if (worldPos.y > p.topY + pad) continue;
      const dx = worldPos.x - p.x;
      const dz = worldPos.z - p.z;
      const r = p.radius + pad;
      if (dx * dx + dz * dz < r * r) {
        return 'palm';
      }
    }
    for (let i = 0; i < this.fuelDrumCenters.length; i++) {
      const d = this.fuelDrumCenters[i];
      if (worldPos.y > d.y + 1.15 + pad) continue;
      const dx = worldPos.x - d.x;
      const dz = worldPos.z - d.z;
      if (dx * dx + dz * dz < (0.42 + pad) * (0.42 + pad)) {
        return 'drum';
      }
    }
    return null;
  }



  private buildSiteOffice(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const ox = -24;
    const oz = -4;
    const oy = terrain.getHeightAt(ox, oz);

    const yard = new THREE.Group();
    yard.position.set(ox, oy, oz);
    yard.rotation.y = 0.35;
    this.group.add(yard);

    // Direksi Keet / Site Office Container with Indonesian Corrugated Overhang & Veranda
    const containerMat = new THREE.MeshStandardMaterial({
      color: 0x2b4560,
      roughness: 0.62,
      metalness: 0.45,
    });
    const container = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.75, 2.65), containerMat);
    container.position.set(0, 1.375, 0);
    container.castShadow = true;
    container.receiveShadow = true;
    yard.add(container);

    // Corrugated spandek pitched roof & front kanopi porch
    const mainRoof = new THREE.Mesh(new THREE.BoxGeometry(6.65, 0.10, 3.25), materials.corrugatedZinc);
    mainRoof.position.set(0, 2.86, 0.12);
    mainRoof.rotation.x = 0.08;
    mainRoof.castShadow = true;

    const porchAwning = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.08, 1.85), materials.corrugatedZinc);
    porchAwning.position.set(0, 2.48, 2.15);
    porchAwning.rotation.x = 0.22;
    porchAwning.castShadow = true;
    yard.add(mainRoof, porchAwning);

    // Front veranda timber posts & warm yard lamp
    [-2.9, 0.1, 2.9].forEach((px) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.35, 0.12), materials.woodTimber);
      post.position.set(px, 1.175, 2.95);
      post.castShadow = true;
      yard.add(post);
    });
    const porchLight = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), materials.villageLampGlow);
    porchLight.position.set(-1.6, 2.32, 1.85);
    yard.add(porchLight);

    // K3 Safety Banner ("UTAMAKAN KESELAMATAN KERJA") along roof fascia
    const banner = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.72, 0.06), materials.safetyBanner);
    banner.position.set(0.4, 2.96, 1.65);
    yard.add(banner);

    // Indonesian Red-White Flag (Bendera Merah Putih) on steel mast beside Direksi Keet
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 5.6, 8), materials.chromeRod);
    mast.position.set(-4.1, 2.8, 2.1);
    mast.castShadow = true;
    const flagGeo = new THREE.BoxGeometry(1.15, 0.72, 0.018);
    flagGeo.translate(0.575, 0, 0);
    const flag = new THREE.Mesh(flagGeo, materials.flagMerahPutih);
    flag.position.set(-4.1, 5.15, 2.1);
    this.flagMesh = flag;
    yard.add(mast, flag);

    // Wooden bench & table under Direksi Keet veranda
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.06, 0.80), materials.woodTimber);
    tableTop.position.set(1.2, 0.72, 2.15);
    const tableLeg = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.70, 0.55), materials.darkChassis);
    tableLeg.position.set(1.2, 0.35, 2.15);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.42, 0.34), materials.woodTimber);
    bench.position.set(-0.3, 0.21, 2.15);
    yard.add(tableTop, tableLeg, bench);

    // Office door & window
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.1, 0.08), materials.darkChassis);
    door.position.set(-1.6, 1.05, 1.35);
    yard.add(door);

    const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.08), materials.cabGlass);
    win.position.set(0.8, 1.55, 1.35);
    yard.add(win);

    // Safety fuel drums
    const drumMat = new THREE.MeshStandardMaterial({
      color: 0xc2410c,
      roughness: 0.45,
      metalness: 0.5,
    });
    const drumGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.95, 14);
    const cosO = Math.cos(0.35);
    const sinO = Math.sin(0.35);
    [
      [4.2, -0.4],
      [4.95, -0.35],
      [4.55, 0.35],
    ].forEach(([dx, dz]) => {
      const drum = new THREE.Mesh(drumGeo, drumMat);
      drum.position.set(dx, 0.475, dz);
      drum.castShadow = true;
      yard.add(drum);
      this.fuelDrumCenters.push({
        x: ox + dx * cosO + dz * sinO,
        y: oy,
        z: oz - dx * sinO + dz * cosO,
      });
    });
  }

  private buildZoneMarkers(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const createStake = (x: number, z: number, capMat: THREE.MeshStandardMaterial) => {
      const g = new THREE.Group();
      const gy = terrain.getHeightAt(x, z);
      g.position.set(x, gy, z);
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 1.45, 8),
        materials.surveyStakeWhite,
      );
      pole.position.y = 0.725;
      pole.castShadow = true;
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.068, 0.32, 8),
        capMat,
      );
      cap.position.y = 1.32;
      g.add(pole, cap);
      return g;
    };

    const seepageMat = new THREE.MeshPhysicalMaterial({
      color: 0x0e7490,
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.62,
      transmission: 0.25,
    });
    this.ownMaterials.push(seepageMat);

    // Zone A: Trench stakes (-15, 16) + groundwater seepage plane visible once dug deep (> 1.3m)
    const tc = DynamicTerrain.TRENCH_CENTER;
    const hl = DynamicTerrain.TRENCH_HALF_LEN + 0.5;
    const hw = DynamicTerrain.TRENCH_HALF_WID + 0.5;
    [
      [tc.x - hl, tc.y - hw],
      [tc.x, tc.y - hw],
      [tc.x + hl, tc.y - hw],
      [tc.x - hl, tc.y + hw],
      [tc.x, tc.y + hw],
      [tc.x + hl, tc.y + hw],
    ].forEach(([sx, sz]) => this.trenchGroup.add(createStake(sx, sz, this.trenchCapMat)));

    const trenchSeepGeo = new THREE.PlaneGeometry(DynamicTerrain.TRENCH_HALF_LEN * 1.85, DynamicTerrain.TRENCH_HALF_WID * 1.75);
    trenchSeepGeo.rotateX(-Math.PI / 2);
    this.ownGeometries.push(trenchSeepGeo);
    const trenchSeep = new THREE.Mesh(trenchSeepGeo, seepageMat);
    trenchSeep.position.set(tc.x, terrain.getHeightAt(tc.x, tc.y) - 1.32, tc.y);
    this.trenchGroup.add(trenchSeep);

    // Translucent dashed outline frame above Zone A
    const frameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(hl * 2, 0.05, hw * 2));
    const frameMat = new THREE.LineBasicMaterial({ color: 0xf59e0b });
    const outline = new THREE.LineSegments(frameGeo, frameMat);
    outline.position.set(tc.x, terrain.getHeightAt(tc.x, tc.y) + 0.15, tc.y);
    this.trenchGroup.add(outline);
    this.group.add(this.trenchGroup);

    // Zone B: Truck loading zone beacon
    const ringGeo = new THREE.RingGeometry(4.2, 4.5, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(
      this.truckWorldPos.x,
      terrain.getHeightAt(this.truckWorldPos.x, this.truckWorldPos.z) + 0.08,
      this.truckWorldPos.z,
    );
    this.truckMarkerGroup.add(ring);
    this.group.add(this.truckMarkerGroup);

    // Zone C: Grading stakes (18, 17)
    const gc = DynamicTerrain.GRADING_CENTER;
    const gr = DynamicTerrain.GRADING_RADIUS + 0.6;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.gradingGroup.add(createStake(gc.x + Math.cos(a) * gr, gc.y + Math.sin(a) * gr, this.gradingCapMat));
    }
    this.group.add(this.gradingGroup);

    // Zone D: Retention Basin stakes, circular dig ring & groundwater retention water table (0, 22)
    const bc = DynamicTerrain.BASIN_CENTER;
    const br = DynamicTerrain.BASIN_RADIUS + 0.5;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.basinGroup.add(createStake(bc.x + Math.cos(a) * br, bc.y + Math.sin(a) * br, this.basinCapMat));
    }
    const basinSeepGeo = new THREE.CircleGeometry(DynamicTerrain.BASIN_RADIUS * 0.92, 28);
    basinSeepGeo.rotateX(-Math.PI / 2);
    this.ownGeometries.push(basinSeepGeo);
    const basinSeep = new THREE.Mesh(basinSeepGeo, seepageMat);
    basinSeep.position.set(bc.x, terrain.getHeightAt(bc.x, bc.y) - 1.38, bc.y);
    this.basinGroup.add(basinSeep);

    const basinRingGeo = new THREE.RingGeometry(
      DynamicTerrain.BASIN_RADIUS - 0.15,
      DynamicTerrain.BASIN_RADIUS + 0.12,
      36,
    );
    basinRingGeo.rotateX(-Math.PI / 2);
    const basinRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
    });
    const basinRing = new THREE.Mesh(basinRingGeo, basinRingMat);
    basinRing.position.set(bc.x, terrain.getHeightAt(bc.x, bc.y) + 0.08, bc.y);
    this.basinGroup.add(basinRing);
    this.group.add(this.basinGroup);

    // Zone E: Embankment build strip stakes, outline frame & target height markers (18, 2)
    const ec = DynamicTerrain.EMBANKMENT_CENTER;
    const ehw = DynamicTerrain.EMBANKMENT_HALF_W + 0.45;
    const ehl = DynamicTerrain.EMBANKMENT_HALF_L + 0.45;
    [
      [ec.x - ehw, ec.y - ehl],
      [ec.x + ehw, ec.y - ehl],
      [ec.x - ehw, ec.y],
      [ec.x + ehw, ec.y],
      [ec.x - ehw, ec.y + ehl],
      [ec.x + ehw, ec.y + ehl],
    ].forEach(([sx, sz]) => this.embankmentGroup.add(createStake(sx, sz, this.embankmentCapMat)));

    const embFrameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(ehw * 2, 0.05, ehl * 2));
    const embFrameMat = new THREE.LineBasicMaterial({ color: 0x10b981 });
    const embOutline = new THREE.LineSegments(embFrameGeo, embFrameMat);
    embOutline.position.set(ec.x, terrain.getHeightAt(ec.x, ec.y) + 0.14, ec.y);
    this.embankmentGroup.add(embOutline);

    // Target height elevation ribbon bar at +1.15m between front corner stakes
    const targetBar = new THREE.Mesh(
      new THREE.BoxGeometry(ehw * 2, 0.06, 0.06),
      materials.hazardStripe,
    );
    targetBar.position.set(
      ec.x,
      terrain.getHeightAt(ec.x, ec.y - ehl) + DynamicTerrain.EMBANKMENT_TARGET_H,
      ec.y - ehl,
    );
    this.embankmentGroup.add(targetBar);
    this.group.add(this.embankmentGroup);
  }

  private buildBoulders(materials: MaterialLibrary, terrain: DynamicTerrain): THREE.InstancedMesh {
    const count = 110;
    const geo = new THREE.DodecahedronGeometry(1.0, 1);
    const mesh = new THREE.InstancedMesh(geo, materials.rockMaterial, count);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    let seed = 9001;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < 700) {
      attempts++;
      const angle = rand() * Math.PI * 2;
      const dist = 54 + rand() * 58;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (isOnHighwayCorridor(x, z, 3.6)) continue;
      if (isOnRiverCorridor(x, z, 3.6)) continue;
      if (isOnGoldMineZone(x, z, 3.5)) continue;
      if (isOnPalmZone(x, z, 2.5)) continue;

      let nearHouse = false;
      for (let h = 0; h < INDONESIAN_HOUSE_SITES.length; h++) {
        if (Math.hypot(x - INDONESIAN_HOUSE_SITES[h].x, z - INDONESIAN_HOUSE_SITES[h].z) < 8.5) {
          nearHouse = true;
          break;
        }
      }
      if (nearHouse) continue;

      const y = terrain.getHeightAt(x, z);
      const s = 0.65 + rand() * 1.75;
      const sx = s * (0.8 + rand() * 0.5);
      const sy = s * (0.6 + rand() * 0.4);
      const sz = s * (0.8 + rand() * 0.5);
      _dummy.position.set(x, y + s * 0.35, z);
      _dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      mesh.setMatrixAt(placed, _dummy.matrix);

      this.boulderObstacles.push({
        x,
        z,
        radius: Math.max(sx, sz) * 0.78,
        baseY: y - 0.1,
        topY: y + s * 0.35 + sy * 0.85,
      });

      // Volcanic Indonesian andesite / moss-tinted river boulders
      const tint = 0.72 + rand() * 0.34;
      _color.setRGB(tint * 0.92, tint * 0.96, tint * 0.88);
      mesh.setColorAt(placed, _color);
      placed++;
    }

    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  private buildGravelPebbles(materials: MaterialLibrary, terrain: DynamicTerrain): THREE.InstancedMesh {
    const count = 720;
    const rawGeo = new THREE.DodecahedronGeometry(0.11, 0);
    const pos = rawGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const h = Math.sin(px * 41.3 + py * 29.7 + pz * 37.1) * 0.5 + 0.5;
      const flatBottom = py < 0 ? 0.52 : 0.78;
      pos.setXYZ(i, px * (0.68 + h * 0.65), py * flatBottom * (0.7 + h * 0.5), pz * (0.68 + h * 0.65));
    }
    const geo = rawGeo.toNonIndexed();
    rawGeo.dispose();
    geo.computeVertexNormals();

    const mesh = new THREE.InstancedMesh(geo, materials.gravelMaterial, count);
    mesh.castShadow = false;
    mesh.receiveShadow = true;

    // Concentrated natural gravel clusters across quarry slopes, banks, and work zones (sebagian tanah berkerikil)
    const clusters = [
      { cx: -14, cz: 15, r: 9.5 },  // Near Zone A trench bank
      { cx: 21, cz: -12, r: 10.5 }, // NE earth embankment
      { cx: 17, cz: 16, r: 9.0 },   // Zone C grading mound slopes
      { cx: -21, cz: -18, r: 11.0 },// NW stockpile mound
      { cx: 4, cz: 9, r: 6.5 },     // Forward work patch in front of excavator spawn
      { cx: -6, cz: -10, r: 8.0 },  // Central quarry gravel vein
      { cx: 28, cz: 4, r: 11.0 },   // East bank gravel slope
      { cx: -28, cz: 26, r: 12.0 }, // SW hillside gravel scatter
    ];

    let seed = 5521;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      let x = 0;
      let z = 0;
      if (i < count * 0.78) {
        const c = clusters[i % clusters.length];
        const a = rand() * Math.PI * 2;
        const d = Math.pow(rand(), 0.72) * c.r;
        x = c.cx + Math.cos(a) * d;
        z = c.cz + Math.sin(a) * d;
      } else {
        const a = rand() * Math.PI * 2;
        const d = 5 + rand() * 52;
        x = Math.cos(a) * d;
        z = Math.sin(a) * d;
      }

      // Keep clear of dump truck, site office, paved asphalt highway, river & gold mine
      if (
        Math.hypot(x - 10.5, z + 14.5) < 4.5 ||
        Math.hypot(x + 24, z + 4) < 5.0 ||
        isOnHighwayCorridor(x, z, 1.5) ||
        isOnRiverCorridor(x, z, 1.5) ||
        isOnGoldMineZone(x, z, 1.5)
      ) {
        x = -12 + (rand() - 0.5) * 16;
        z = -12 + (rand() - 0.5) * 16;
      }

      const s = 0.55 + Math.pow(rand(), 1.4) * 1.35;
      const sx = s * (0.85 + rand() * 0.55);
      const sy = s * (0.48 + rand() * 0.38);
      const sz = s * (0.85 + rand() * 0.55);
      const rec: GravelRecord = {
        x,
        z,
        rotX: (rand() - 0.5) * 0.5,
        rotY: rand() * Math.PI * 2,
        rotZ: (rand() - 0.5) * 0.5,
        sx,
        sy,
        sz,
        sinkOffset: sy * 0.038,
      };
      this.gravelRecords.push(rec);

      const y = terrain.getHeightAt(x, z);
      _dummy.position.set(x, y + rec.sinkOffset, z);
      _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);

      // Natural mineral pebble shades: slate grey, warm river sandstone, dark basalt, earthy ochre
      const palette = i % 4;
      const v = 0.78 + rand() * 0.34;
      if (palette === 0) _color.setRGB(0.56 * v, 0.54 * v, 0.50 * v);
      else if (palette === 1) _color.setRGB(0.68 * v, 0.58 * v, 0.45 * v);
      else if (palette === 2) _color.setRGB(0.38 * v, 0.36 * v, 0.34 * v);
      else _color.setRGB(0.60 * v, 0.47 * v, 0.35 * v);
      mesh.setColorAt(i, _color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  public syncGravelAt(wx: number, wz: number, radius: number, terrain: DynamicTerrain): void {
    const rSq = radius * radius;
    let changed = false;
    for (let i = 0; i < this.gravelRecords.length; i++) {
      const rec = this.gravelRecords[i];
      const dx = rec.x - wx;
      const dz = rec.z - wz;
      if (dx * dx + dz * dz <= rSq) {
        const y = terrain.getHeightAt(rec.x, rec.z);
        _dummy.position.set(rec.x, y + rec.sinkOffset, rec.z);
        _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
        _dummy.scale.set(rec.sx, rec.sy, rec.sz);
        _dummy.updateMatrix();
        this.gravelPebblesMesh.setMatrixAt(i, _dummy.matrix);
        changed = true;
      }
    }
    if (changed) {
      this.gravelPebblesMesh.instanceMatrix.needsUpdate = true;
    }
    this.goldMine.syncOreAt(wx, wz, radius, terrain);
  }

  public syncAllGravel(terrain: DynamicTerrain): void {
    for (let i = 0; i < this.gravelRecords.length; i++) {
      const rec = this.gravelRecords[i];
      const y = terrain.getHeightAt(rec.x, rec.z);
      _dummy.position.set(rec.x, y + rec.sinkOffset, rec.z);
      _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
      _dummy.scale.set(rec.sx, rec.sy, rec.sz);
      _dummy.updateMatrix();
      this.gravelPebblesMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.gravelPebblesMesh.instanceMatrix.needsUpdate = true;
    this.goldMine.syncAllOre(terrain);
  }

  public dispose(): void {
    this.dumpTruck.dispose();
    this.fleet.dispose();
    this.workers.dispose();
    this.indonesianScenery.dispose();
    this.goldMine.dispose();
    this.riverMine.dispose();
    this.timberLogging.dispose();
    this.palmPlantation.dispose();
    this.destructibleProps.dispose();
    this.bouldersMesh.geometry.dispose();
    this.gravelPebblesMesh.geometry.dispose();
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
