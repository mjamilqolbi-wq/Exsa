import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain, LOGGING_YARD_CENTER } from './terrainPhysics';
import { FleetBlockerContext, FleetVehicleCollider, VehicleDamageRig } from './projectVehicles';
import { SceneryObbCollider } from './indonesianScenery';
import { createObb2D, Mtv2D, setObb2D, solveObbOverlap2D } from './vehicleCollision';

// Zero-GC reusable math objects
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vClosest = new THREE.Vector3();
const _logWorldPos = new THREE.Vector3();
const _truckLocal = new THREE.Vector3();
const _spineWorld = new THREE.Vector3();
const _qYaw = new THREE.Quaternion();
const _qTilt = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _logTruckProbe = createObb2D();
const _logMtv: Mtv2D = { x: 0, z: 0 };

const PARKED_TRUCK_X = LOGGING_YARD_CENTER.x + 10.5; // -33.5
const PARKED_TRUCK_Z = LOGGING_YARD_CENTER.y + 1.5; // 43.5
const PARKED_TRUCK_YAW = Math.PI * 0.12;

const LOG_LENGTH = 3.8;
const LOG_RADIUS = 0.24;
const MAX_TRUCK_SLOTS = 6;

const INITIAL_LOG_LAYOUT: readonly {
  dx: number;
  dz: number;
  dyOffset: number;
  yaw: number;
}[] = [
  { dx: -1.10, dz: 0.05, dyOffset: 0.16 + LOG_RADIUS, yaw: 0.14 },
  { dx: -0.45, dz: -0.05, dyOffset: 0.16 + LOG_RADIUS, yaw: 0.16 },
  { dx: 0.20, dz: 0.08, dyOffset: 0.16 + LOG_RADIUS, yaw: 0.15 },
  { dx: 0.85, dz: -0.02, dyOffset: 0.16 + LOG_RADIUS, yaw: 0.17 },
  { dx: -0.78, dz: 0.02, dyOffset: 0.16 + LOG_RADIUS * 2.85, yaw: 0.15 },
  { dx: -0.12, dz: 0.04, dyOffset: 0.16 + LOG_RADIUS * 2.85, yaw: 0.14 },
  { dx: 0.52, dz: -0.04, dyOffset: 0.16 + LOG_RADIUS * 2.85, yaw: 0.16 },
  { dx: -1.68, dz: 0.10, dyOffset: 0.16 + LOG_RADIUS, yaw: 0.19 },
];

export interface TimberLogEntity {
  id: number;
  mesh: THREE.Group;
  pos: THREE.Vector3; // World position when ground/held, truck-local position when in truck bay
  vel: THREE.Vector3;
  yaw: number; // World yaw when ground/held, truck-local yaw when in truck bay
  pitch: number; // Natural off-center droop or resting slope tilt
  roll: number;
  grabOffsetAlongLog: number; // Manual grab pinch offset along trunk [-halfL..+halfL]
  grabRelYaw: number; // Yaw relative to excavator turret when pinched
  countedOnTruck: boolean;
  state: 'ground' | 'held' | 'truck';
}

export class TimberLoggingSystem {
  public readonly group = new THREE.Group();
  public readonly loggingTruckGroup = new THREE.Group();

  private readonly logs: TimberLogEntity[] = [];
  private readonly rollingWheels: THREE.Group[] = [];
  private readonly frontSteerGroups: THREE.Group[] = [];
  private readonly beaconMat: THREE.MeshStandardMaterial;

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];
  private truckDamageRig!: VehicleDamageRig;
  private chainsGroup!: THREE.Group;
  private signCollider!: SceneryObbCollider;

  public truckX = PARKED_TRUCK_X;
  public truckY = 0;
  public truckZ = PARKED_TRUCK_Z;
  public truckYaw = PARKED_TRUCK_YAW;
  private truckPitch = 0;
  private truckRoll = 0;
  private wheelSpin = 0;

  private haulState: 'parked' | 'hauling_away' | 'returning' = 'parked';
  private haulTimer = 0;

  private heldLogId: number | null = null;
  private totalLogsDeliveredCount = 0;

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    this.beaconMat = materials.beaconAmber.clone();
    this.ownMaterials.push(this.beaconMat);

    // 1. Build Yard Signage & Wooden Skid Beams at (-45.5, 39.5)
    this.buildLoggingYardProps(materials, terrain);

    // 2. Build Realistic Sculpted 6-Wheel Indonesian Logging Truck
    this.buildLoggingTruck(materials);
    this.group.add(this.loggingTruckGroup);
    this.snapTruckToTerrain(terrain);

    // 3. Build 8 Cut Tropical Hardwood Logs stacked cleanly on the skids
    this.buildLogs(materials, terrain);
  }

  private buildLoggingYardProps(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const rackX = LOGGING_YARD_CENTER.x - 1.5; // -45.5
    const rackZ = LOGGING_YARD_CENTER.y - 2.4; // 39.6
    const rackY = terrain.getHeightAt(rackX, rackZ);

    const skidGeo = new THREE.BoxGeometry(3.8, 0.16, 0.28);
    this.ownGeometries.push(skidGeo);
    [-1.18, 1.18].forEach((sz) => {
      const skid = new THREE.Mesh(skidGeo, materials.woodTimber);
      skid.position.set(rackX - 0.35, rackY + 0.08, rackZ + sz);
      skid.rotation.y = 0.15;
      skid.castShadow = true;
      skid.receiveShadow = true;
      this.group.add(skid);
    });

    // Timber Zone Information Signboard
    const signX = LOGGING_YARD_CENTER.x - 7.5;
    const signZ = LOGGING_YARD_CENTER.y + 7.2;
    const signY = terrain.getHeightAt(signX, signZ);
    const signGroup = new THREE.Group();
    signGroup.position.set(signX, signY, signZ);
    signGroup.rotation.y = 0.58;

    const postGeo = new THREE.CylinderGeometry(0.05, 0.055, 2.4, 8);
    const boardGeo = new THREE.BoxGeometry(2.8, 1.35, 0.08);
    this.ownGeometries.push(postGeo, boardGeo);

    [-1.0, 1.0].forEach((px) => {
      const post = new THREE.Mesh(postGeo, materials.darkChassis);
      post.position.set(px, 1.2, 0);
      post.castShadow = true;
      signGroup.add(post);
    });
    const board = new THREE.Mesh(boardGeo, materials.loggingSignBoard);
    board.position.set(0, 2.05, 0);
    board.castShadow = true;
    signGroup.add(board);
    this.group.add(signGroup);
    this.signCollider = {
      x: signX,
      z: signZ,
      yaw: signGroup.rotation.y,
      halfW: 1.5,
      minL: -0.35,
      maxL: 0.35,
      maxY: 2.8,
    };
  }

  private buildLoggingTruck(materials: MaterialLibrary): void {
    const cabPaintMat = new THREE.MeshPhysicalMaterial({
      color: 0x166534, // Classic Indonesian forestry dark green cab
      metalness: 0.22,
      roughness: 0.30,
      clearcoat: 0.72,
    });
    const bolsterMat = new THREE.MeshStandardMaterial({
      color: 0xd97706, // Safety amber-yellow steel stanchions
      metalness: 0.45,
      roughness: 0.44,
    });
    this.ownMaterials.push(cabPaintMat, bolsterMat);

    // Main Chassis Rails + Crossmembers + Step Tank + Heavy Off-Road Bullbar Bumper
    const railGeo = new THREE.BoxGeometry(0.20, 0.30, 8.2);
    const fBumperGeo = new THREE.BoxGeometry(2.48, 0.38, 0.34);
    const rBumperGeo = new THREE.BoxGeometry(2.40, 0.24, 0.18);
    const fuelTankGeo = new THREE.CylinderGeometry(0.26, 0.26, 1.22, 12);
    fuelTankGeo.rotateX(Math.PI / 2);
    const mudguardGeo = new THREE.BoxGeometry(0.56, 0.08, 1.55);
    this.ownGeometries.push(railGeo, fBumperGeo, rBumperGeo, fuelTankGeo, mudguardGeo);

    [-0.52, 0.52].forEach((rx) => {
      const rail = new THREE.Mesh(railGeo, materials.darkChassis);
      rail.position.set(rx, 0.88, -0.35);
      rail.castShadow = true;
      this.loggingTruckGroup.add(rail);
    });

    const fBumper = new THREE.Mesh(fBumperGeo, materials.gunmetalSteel);
    fBumper.position.set(0, 0.72, 3.88);
    fBumper.castShadow = true;
    const rBumper = new THREE.Mesh(rBumperGeo, materials.hazardStripe);
    rBumper.position.set(0, 0.80, -4.38);
    const fuelTank = new THREE.Mesh(fuelTankGeo, materials.gunmetalSteel);
    fuelTank.position.set(-0.88, 0.78, 0.85);
    fuelTank.castShadow = true;
    this.loggingTruckGroup.add(fBumper, rBumper, fuelTank);

    this.truckDamageRig = new VehicleDamageRig(this.loggingTruckGroup, {
      halfWidth: 1.24,
      frontZ: 3.90,
      rearZ: -4.40,
      sideY: 1.48,
      sideZ: -0.25,
      sideLength: 5.8,
      bumperFrontY: 0.72,
      bumperRearY: 0.80,
      frontBumperMesh: fBumper,
      rearBumperMesh: rBumper,
    });

    // Soft Ground Contact Shadow under Timber Truck
    const shadowGeo = new THREE.PlaneGeometry(4.2, 9.6);
    shadowGeo.rotateX(-Math.PI / 2);
    this.ownGeometries.push(shadowGeo);
    const shadowMesh = new THREE.Mesh(shadowGeo, materials.contactShadow);
    shadowMesh.position.set(0, 0.04, -0.2);
    shadowMesh.renderOrder = 1;
    this.loggingTruckGroup.add(shadowMesh);

    // 6-Wheel Heavy Tire & Rim Assemblies (Front Steer + Dual Tandem Rear Drive)
    const rimGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.38, 14);
    rimGeo.rotateZ(Math.PI / 2);
    const tireGeo = new THREE.CylinderGeometry(0.58, 0.58, 0.36, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.14, 0.15, 0.42, 10);
    hubGeo.rotateZ(Math.PI / 2);
    this.ownGeometries.push(rimGeo, tireGeo, hubGeo);

    const buildWheel = (isDual: boolean): THREE.Group => {
      const wg = new THREE.Group();
      const offsets = isDual ? [-0.20, 0.20] : [0];
      offsets.forEach((ox) => {
        const tire = new THREE.Mesh(tireGeo, materials.tireRubber);
        tire.position.x = ox;
        tire.castShadow = true;
        const rim = new THREE.Mesh(rimGeo, materials.gunmetalSteel);
        rim.position.x = ox;
        wg.add(tire, rim);
      });
      wg.add(new THREE.Mesh(hubGeo, materials.darkChassis));
      return wg;
    };

    [
      [-1.08, 2.75, true, false],
      [1.08, 2.75, true, false],
      [-1.04, -1.35, false, true],
      [1.04, -1.35, false, true],
      [-1.04, -2.85, false, true],
      [1.04, -2.85, false, true],
    ].forEach(([tx, tz, isFront, isDual]) => {
      const steer = new THREE.Group();
      steer.position.set(tx as number, 0.58, tz as number);
      const wheel = buildWheel(isDual as boolean);
      steer.add(wheel);
      this.loggingTruckGroup.add(steer);
      this.rollingWheels.push(wheel);
      if (isFront) {
        this.frontSteerGroups.push(steer);
      } else {
        const fender = new THREE.Mesh(mudguardGeo, materials.darkChassis);
        fender.position.set((tx as number) * 0.98, 1.18, tz as number);
        this.loggingTruckGroup.add(fender);
      }
    });

    // Sculpted Forward-Control Cab (ExtrudeGeometry) + Raked Windshield + Wipers + Bullbar + Driver
    const cab = new THREE.Group();
    cab.position.set(0, 1.02, 2.82);
    this.loggingTruckGroup.add(cab);

    const cabShellShape = new THREE.Shape();
    cabShellShape.moveTo(-0.94, 0.0);
    cabShellShape.lineTo(0.84, 0.0);
    cabShellShape.lineTo(1.00, 0.20);
    cabShellShape.lineTo(1.00, 0.92);
    cabShellShape.lineTo(0.72, 1.82);
    cabShellShape.quadraticCurveTo(0.60, 1.98, 0.36, 1.98);
    cabShellShape.lineTo(-0.84, 1.98);
    cabShellShape.quadraticCurveTo(-0.94, 1.98, -0.94, 1.80);
    cabShellShape.closePath();

    const cabShellGeo = new THREE.ExtrudeGeometry(cabShellShape, {
      depth: 2.26,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.045,
      bevelThickness: 0.045,
    });
    cabShellGeo.translate(0, 0, -1.13);
    cabShellGeo.rotateY(-Math.PI / 2);

    const glassGeo = new THREE.PlaneGeometry(2.04, 0.78);
    const sideGlassGeo = new THREE.BoxGeometry(0.05, 0.64, 0.92);
    const wiperGeo = new THREE.BoxGeometry(0.56, 0.035, 0.03);
    const grilleGeo = new THREE.BoxGeometry(1.70, 0.50, 0.08);
    const hlGeo = new THREE.BoxGeometry(0.28, 0.14, 0.06);
    const mirrorArmGeo = new THREE.BoxGeometry(0.24, 0.04, 0.04);
    const mirrorGeo = new THREE.BoxGeometry(0.08, 0.30, 0.14);
    const beaconGeo = new THREE.CylinderGeometry(0.08, 0.095, 0.14, 10);
    const exhaustGeo = new THREE.CylinderGeometry(0.06, 0.07, 2.05, 10);
    this.ownGeometries.push(
      cabShellGeo,
      glassGeo,
      sideGlassGeo,
      wiperGeo,
      grilleGeo,
      hlGeo,
      mirrorArmGeo,
      mirrorGeo,
      beaconGeo,
      exhaustGeo,
    );

    const cabShell = new THREE.Mesh(cabShellGeo, cabPaintMat);
    cabShell.castShadow = true;
    const grille = new THREE.Mesh(grilleGeo, materials.darkChassis);
    grille.position.set(0, 0.48, 1.03);
    cab.add(cabShell, grille);

    const wind = new THREE.Mesh(glassGeo, materials.cabGlass);
    wind.position.set(0, 1.38, 0.88);
    wind.rotation.x = -0.30;
    wind.renderOrder = 2;
    cab.add(wind);

    [-0.46, 0.46].forEach((wx) => {
      const wiper = new THREE.Mesh(wiperGeo, materials.darkChassis);
      wiper.position.set(wx, 1.06, 0.98);
      wiper.rotation.z = 0.18;
      cab.add(wiper);
    });

    [-0.86, 0.86].forEach((hx) => {
      const hl = new THREE.Mesh(hlGeo, materials.workLightEmissive);
      hl.position.set(hx, 0.28, 1.04);
      const sg = new THREE.Mesh(sideGlassGeo, materials.cabGlass);
      sg.position.set(Math.sign(hx) * 1.16, 1.36, 0.02);
      const mArm = new THREE.Mesh(mirrorArmGeo, materials.chromeRod);
      mArm.position.set(Math.sign(hx) * 1.24, 1.48, 0.72);
      const mir = new THREE.Mesh(mirrorGeo, materials.darkChassis);
      mir.position.set(Math.sign(hx) * 1.34, 1.36, 0.72);
      cab.add(hl, sg, mArm, mir);
    });

    const beacon = new THREE.Mesh(beaconGeo, this.beaconMat);
    beacon.position.set(0, 2.08, 0.14);
    const exhaust = new THREE.Mesh(exhaustGeo, materials.chromeRod);
    exhaust.position.set(-1.14, 1.65, -1.04);
    cab.add(beacon, exhaust);

    // Timber Flatbed Deck + Protective Headache Cage + 4 Pairs Vertical Steel Stanchions
    const deckGeo = new THREE.BoxGeometry(2.38, 0.14, 5.45);
    const crossBolsterGeo = new THREE.BoxGeometry(2.58, 0.18, 0.26);
    const stanchionGeo = new THREE.BoxGeometry(0.14, 1.55, 0.16);
    const headacheFrameGeo = new THREE.BoxGeometry(2.36, 1.62, 0.14);
    const tailGeo = new THREE.BoxGeometry(0.32, 0.15, 0.06);
    this.ownGeometries.push(
      deckGeo,
      crossBolsterGeo,
      stanchionGeo,
      headacheFrameGeo,
      tailGeo,
    );

    const deck = new THREE.Mesh(deckGeo, materials.treadPlate);
    deck.position.set(0, 1.06, -1.42);
    deck.castShadow = true;
    deck.receiveShadow = true;
    this.loggingTruckGroup.add(deck);

    // Headache cab-protection rack at front of logging bed (z = 1.24)
    const headache = new THREE.Mesh(headacheFrameGeo, materials.darkChassis);
    headache.position.set(0, 1.92, 1.24);
    headache.castShadow = true;
    this.loggingTruckGroup.add(headache);

    // 4 steel timber bolsters + left/right yellow vertical stanchion stakes
    const stanchionCapGeo = new THREE.BoxGeometry(0.16, 0.18, 0.18);
    this.ownGeometries.push(stanchionCapGeo);
    const bolsterZs = [0.68, -0.68, -2.04, -3.40];
    bolsterZs.forEach((bz) => {
      const bolster = new THREE.Mesh(crossBolsterGeo, materials.darkChassis);
      bolster.position.set(0, 1.12, bz);
      this.loggingTruckGroup.add(bolster);

      [-1.22, 1.22].forEach((sx) => {
        const post = new THREE.Mesh(stanchionGeo, bolsterMat);
        post.position.set(sx, 1.92, bz);
        post.castShadow = true;
        this.loggingTruckGroup.add(post);

        const cap = new THREE.Mesh(stanchionCapGeo, materials.hazardStripe);
        cap.position.set(sx, 2.74, bz);
        this.loggingTruckGroup.add(cap);
      });
    });

    [-0.92, 0.92].forEach((tx) => {
      const tl = new THREE.Mesh(tailGeo, materials.brakeLightEmissive);
      tl.position.set(tx, 0.84, -4.44);
      this.loggingTruckGroup.add(tl);
    });

    // Heavy ratchet binder chains/straps securing the logs when hauling away
    this.chainsGroup = new THREE.Group();
    this.chainsGroup.visible = false;
    const strapArchGeo = new THREE.TorusGeometry(1.16, 0.032, 6, 16, Math.PI);
    this.ownGeometries.push(strapArchGeo);
    [-0.18, -2.25].forEach((sz) => {
      const strap = new THREE.Mesh(strapArchGeo, materials.hazardStripe);
      strap.position.set(0, 1.85, sz);
      strap.scale.set(1.06, 0.85, 1);
      this.chainsGroup.add(strap);
    });
    this.loggingTruckGroup.add(this.chainsGroup);
  }

  private buildLogs(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const trunkGeo = new THREE.CylinderGeometry(LOG_RADIUS, LOG_RADIUS * 1.04, LOG_LENGTH, 16);
    trunkGeo.rotateX(Math.PI / 2); // Align log axis along Z
    const endCapGeo = new THREE.CircleGeometry(LOG_RADIUS * 0.96, 16);
    const knotCollarGeo = new THREE.TorusGeometry(LOG_RADIUS * 1.02, 0.025, 6, 14);
    this.ownGeometries.push(trunkGeo, endCapGeo, knotCollarGeo);

    const baseX = LOGGING_YARD_CENTER.x - 1.5;
    const baseZ = LOGGING_YARD_CENTER.y - 2.4;

    INITIAL_LOG_LAYOUT.forEach((cfg, idx) => {
      const grp = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, materials.logBark);
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      grp.add(trunk);

      const frontFace = new THREE.Mesh(endCapGeo, materials.logCutEnd);
      frontFace.position.z = LOG_LENGTH * 0.5 + 0.004;
      const rearFace = new THREE.Mesh(endCapGeo, materials.logCutEnd);
      rearFace.position.z = -LOG_LENGTH * 0.5 - 0.004;
      rearFace.rotation.y = Math.PI;
      grp.add(frontFace, rearFace);

      const collar = new THREE.Mesh(knotCollarGeo, materials.logBark);
      collar.position.z = ((idx % 3) - 1) * 0.85;
      grp.add(collar);

      const wx = baseX + cfg.dx;
      const wz = baseZ + cfg.dz;
      const wy = terrain.getHeightAt(wx, wz) + cfg.dyOffset;
      grp.position.set(wx, wy, wz);
      grp.rotation.order = 'YXZ';
      grp.rotation.set(0, cfg.yaw, 0);

      this.group.add(grp);
      this.logs.push({
        id: idx,
        mesh: grp,
        pos: new THREE.Vector3(wx, wy, wz),
        vel: new THREE.Vector3(),
        yaw: cfg.yaw,
        pitch: 0,
        roll: 0,
        grabOffsetAlongLog: 0,
        grabRelYaw: Math.PI * 0.5,
        countedOnTruck: false,
        state: 'ground',
      });
    });
  }

  private snapTruckToTerrain(terrain: DynamicTerrain): void {
    const sinY = Math.sin(this.truckYaw);
    const cosY = Math.cos(this.truckYaw);
    const hl = 2.6;
    const hw = 1.15;
    const hF = terrain.getHeightAt(this.truckX + sinY * hl, this.truckZ + cosY * hl);
    const hB = terrain.getHeightAt(this.truckX - sinY * hl, this.truckZ - cosY * hl);
    const hL = terrain.getHeightAt(this.truckX + cosY * hw, this.truckZ - sinY * hw);
    const hR = terrain.getHeightAt(this.truckX - cosY * hw, this.truckZ + sinY * hw);
    const hC = terrain.getHeightAt(this.truckX, this.truckZ);

    this.truckY = Math.max(hC, (hF + hB + hL + hR) * 0.25);
    this.truckPitch = THREE.MathUtils.clamp(Math.atan2(hB - hF, hl * 2), -0.35, 0.35);
    this.truckRoll = THREE.MathUtils.clamp(Math.atan2(hR - hL, hw * 2), -0.35, 0.35);

    this.loggingTruckGroup.position.set(this.truckX, this.truckY, this.truckZ);
    this.loggingTruckGroup.rotation.order = 'YXZ';
    this.loggingTruckGroup.rotation.y = this.truckYaw;
    this.loggingTruckGroup.rotation.x = this.truckPitch;
    this.loggingTruckGroup.rotation.z = this.truckRoll;
  }

  public getCollider(): FleetVehicleCollider {
    return {
      id: 'logging_truck',
      x: this.truckX,
      z: this.truckZ,
      yaw: this.truckYaw,
      halfW: 1.46,
      minL: -4.45,
      maxL: 3.95,
      maxY: 3.20,
    };
  }

  public getSignCollider(): SceneryObbCollider {
    return this.signCollider;
  }

  public pointHitsTruck(worldPos: THREE.Vector3, pad: number): boolean {
    const dx = worldPos.x - this.truckX;
    const dz = worldPos.z - this.truckZ;
    if (dx * dx + dz * dz > 36) return false;
    this.loggingTruckGroup.updateWorldMatrix(true, false);
    _truckLocal.copy(worldPos);
    this.loggingTruckGroup.worldToLocal(_truckLocal);

    if (_truckLocal.y < -0.15 || Math.abs(_truckLocal.x) > 1.44 + pad) return false;
    if (_truckLocal.z >= 1.10 && _truckLocal.z <= 3.95 + pad) {
      return _truckLocal.y < 3.05 + pad;
    }
    if (_truckLocal.z >= -4.45 - pad && _truckLocal.z < 1.10) {
      if (_truckLocal.y < 1.24 + pad) return true;
      if (Math.abs(_truckLocal.x) > 1.06 - pad && _truckLocal.y < 2.86 + pad) return true;
    }
    return false;
  }

  public isHoldingLog(): boolean {
    return this.heldLogId !== null;
  }

  public getLogsOnTruckCount(): number {
    let count = 0;
    for (let i = 0; i < this.logs.length; i++) {
      if (this.logs[i].state === 'truck') count++;
    }
    return count;
  }

  public getTotalLogsDelivered(): number {
    return this.totalLogsDeliveredCount;
  }

  private normalizeAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  private computeWorldPose(log: TimberLogEntity, outWorldPos: THREE.Vector3): number {
    if (log.state === 'truck') {
      this.loggingTruckGroup.updateWorldMatrix(true, false);
      outWorldPos.copy(log.pos).applyMatrix4(this.loggingTruckGroup.matrixWorld);
      return this.normalizeAngle(this.truckYaw + log.yaw);
    }
    outWorldPos.copy(log.pos);
    return log.yaw;
  }

  /**
   * Manual close-range log grapple pinch: requires positioning jaws right over trunk centerline
   * (~0.84m tolerance) and lifts from the actual grab offset (causing natural off-center end-droop).
   */
  public tryGrabNearestLog(anchorWorldPos: THREE.Vector3, turretWorldYaw = 0): boolean {
    if (this.heldLogId !== null) return true;
    let bestId = -1;
    let bestDistSq = 0.86 * 0.86;
    let bestT = 0.5;
    let bestWorldYaw = 0;

    for (let i = 0; i < this.logs.length; i++) {
      const log = this.logs[i];
      if (log.state === 'held') continue;
      if (log.state === 'truck' && this.haulState !== 'parked') continue;

      const worldYaw = this.computeWorldPose(log, _logWorldPos);
      const sinY = Math.sin(worldYaw);
      const cosY = Math.cos(worldYaw);
      const halfL = LOG_LENGTH * 0.48;

      _vA.set(_logWorldPos.x - sinY * halfL, _logWorldPos.y, _logWorldPos.z - cosY * halfL);
      _vB.set(_logWorldPos.x + sinY * halfL, _logWorldPos.y, _logWorldPos.z + cosY * halfL);

      const abx = _vB.x - _vA.x;
      const aby = _vB.y - _vA.y;
      const abz = _vB.z - _vA.z;
      const abLenSq = abx * abx + aby * aby + abz * abz || 1;
      const t = THREE.MathUtils.clamp(
        ((anchorWorldPos.x - _vA.x) * abx +
          (anchorWorldPos.y - _vA.y) * aby +
          (anchorWorldPos.z - _vA.z) * abz) /
          abLenSq,
        0,
        1,
      );
      _vClosest.set(_vA.x + abx * t, _vA.y + aby * t, _vA.z + abz * t);

      if (Math.abs(_vClosest.y - anchorWorldPos.y) > 0.78) continue;
      const dSq = _vClosest.distanceToSquared(anchorWorldPos);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = log.id;
        bestT = t;
        bestWorldYaw = worldYaw;
      }
    }

    if (bestId >= 0) {
      const chosen = this.logs[bestId];
      this.computeWorldPose(chosen, chosen.pos);
      if (chosen.mesh.parent !== this.group) {
        chosen.mesh.parent?.remove(chosen.mesh);
        this.group.add(chosen.mesh);
      }
      chosen.state = 'held';
      chosen.vel.set(0, 0, 0);
      chosen.yaw = bestWorldYaw;
      chosen.grabOffsetAlongLog = THREE.MathUtils.clamp(
        (bestT - 0.5) * LOG_LENGTH * 0.92,
        -LOG_LENGTH * 0.42,
        LOG_LENGTH * 0.42,
      );
      chosen.grabRelYaw = this.normalizeAngle(bestWorldYaw - turretWorldYaw);
      chosen.pitch = THREE.MathUtils.clamp(-chosen.grabOffsetAlongLog * 0.14, -0.30, 0.30);
      chosen.mesh.position.copy(chosen.pos);
      chosen.mesh.rotation.order = 'YXZ';
      chosen.mesh.rotation.set(chosen.pitch, chosen.yaw, 0);
      this.heldLogId = chosen.id;
      return true;
    }
    return false;
  }

  /**
   * Drops held log purely under gravity without snapping into pre-aligned slots!
   * If released over the logging truck bed, it falls loosely inside the stanchions and stays at
   * whatever crooked angle/position it landed in.
   */
  public releaseHeldLog(): { released: boolean; loadedToTruck: boolean; truckLoadedCount: number } {
    if (this.heldLogId === null) {
      return { released: false, loadedToTruck: false, truckLoadedCount: this.getLogsOnTruckCount() };
    }
    const log = this.logs[this.heldLogId];
    this.heldLogId = null;

    if (this.haulState === 'parked') {
      this.loggingTruckGroup.updateWorldMatrix(true, false);
      _truckLocal.copy(log.pos);
      this.loggingTruckGroup.worldToLocal(_truckLocal);

      if (
        Math.abs(_truckLocal.x) <= 1.24 &&
        _truckLocal.z >= -4.1 &&
        _truckLocal.z <= 1.3 &&
        _truckLocal.y >= 0.95 &&
        _truckLocal.y <= 5.2
      ) {
        // Transfer naturally into truck-local physics preserving EXACT crooked orientation & position!
        const localYaw = this.normalizeAngle(log.yaw - this.truckYaw);
        this.group.remove(log.mesh);
        this.loggingTruckGroup.add(log.mesh);

        log.state = 'truck';
        log.pos.copy(_truckLocal);
        log.yaw = localYaw;
        log.pitch = THREE.MathUtils.clamp(log.pitch + ((log.id % 2 === 0 ? 1 : -1) * 0.04), -0.35, 0.35);
        log.vel.set((Math.random() - 0.5) * 0.25, -1.2, (Math.random() - 0.5) * 0.25);

        const newlyCounted = !log.countedOnTruck;
        if (newlyCounted) {
          log.countedOnTruck = true;
          this.totalLogsDeliveredCount++;
        }

        const truckLoadedCount = this.getLogsOnTruckCount();
        if (truckLoadedCount >= MAX_TRUCK_SLOTS) {
          this.haulState = 'hauling_away';
          this.haulTimer = 0;
        }
        return { released: true, loadedToTruck: newlyCounted, truckLoadedCount };
      }
    }

    log.state = 'ground';
    log.vel.set(0, -1.1, 0);
    return { released: true, loadedToTruck: false, truckLoadedCount: this.getLogsOnTruckCount() };
  }

  public update(
    dt: number,
    elapsedSec: number,
    terrain: DynamicTerrain,
    anchorWorldPos: THREE.Vector3,
    turretWorldYaw: number,
    blockers?: FleetBlockerContext,
    onWoodImpact?: (pos: THREE.Vector3) => void,
  ): void {
    // 1. Update truck beacon, securing chains & auto-haul when >= 6 logs rest inside bed
    this.beaconMat.emissiveIntensity =
      this.haulState !== 'parked'
        ? 0.9 + Math.max(0, Math.sin(elapsedSec * 9.5)) * 2.4
        : 0.4 + Math.max(0, Math.sin(elapsedSec * 4.5)) * 1.1;
    this.chainsGroup.visible = this.haulState === 'hauling_away';

    if (this.haulState === 'hauling_away') {
      this.haulTimer += dt;
      if (this.haulTimer > 1.8) {
        let haulBlocked = false;
        if (blockers) {
          setObb2D(_logTruckProbe, this.truckX, this.truckZ, this.truckYaw, 1.55, 3.8, 8.2);
          if (
            solveObbOverlap2D(_logTruckProbe, blockers.excChassisObb, _logMtv) ||
            solveObbOverlap2D(_logTruckProbe, blockers.excTurretObb, _logMtv) ||
            solveObbOverlap2D(_logTruckProbe, blockers.truckObb, _logMtv) ||
            solveObbOverlap2D(_logTruckProbe, blockers.officeObb, _logMtv)
          ) {
            haulBlocked = true;
          }
        }
        if (!haulBlocked) {
          const speed = 4.5;
          this.truckX += Math.sin(this.truckYaw) * speed * dt;
          this.truckZ += Math.cos(this.truckYaw) * speed * dt;
          this.wheelSpin += (speed * dt) / 0.58;
          for (let i = 0; i < this.rollingWheels.length; i++) {
            this.rollingWheels[i].rotation.x = this.wheelSpin;
          }
          this.snapTruckToTerrain(terrain);
        }
      }
      if (this.haulTimer > 7.5) {
        this.respawnLogsAndTruck(terrain);
      }
    }

    const spineSamples = [-0.46, -0.23, 0, 0.23, 0.46];

    // 2. Step held, truck-bed loose gravity, or ground logs
    for (let i = 0; i < this.logs.length; i++) {
      const log = this.logs[i];

      if (log.state === 'held') {
        // Carry from pinched grab offset so log naturally hangs/swings at manual angle!
        log.yaw = this.normalizeAngle(turretWorldYaw + log.grabRelYaw);
        const sinY = Math.sin(log.yaw);
        const cosY = Math.cos(log.yaw);
        const targetX = anchorWorldPos.x - sinY * log.grabOffsetAlongLog;
        const targetZ = anchorWorldPos.z - cosY * log.grabOffsetAlongLog;
        log.pitch = THREE.MathUtils.clamp(-log.grabOffsetAlongLog * 0.14, -0.32, 0.32);
        log.pos.set(targetX, anchorWorldPos.y, targetZ);

        // Multi-point trunk spine collision against terrain, logging truck cab/stanchions/deck, and excavator
        const sinP = Math.sin(log.pitch);
        const cosP = Math.cos(log.pitch);
        this.loggingTruckGroup.updateWorldMatrix(true, false);

        for (let pass = 0; pass < 2; pass++) {
          for (let s = 0; s < spineSamples.length; s++) {
            const d = spineSamples[s] * LOG_LENGTH;
            const sx = log.pos.x + sinY * cosP * d;
            const sy = log.pos.y - sinP * d;
            const sz = log.pos.z + cosY * cosP * d;
            _spineWorld.set(sx, sy, sz);

            // Ground support along whole trunk length
            const groundMinY = terrain.getHeightAt(sx, sz) + LOG_RADIUS + 0.04;
            if (_spineWorld.y < groundMinY) {
              log.pos.y += groundMinY - _spineWorld.y;
              _spineWorld.y = groundMinY;
            }

            // Logging truck cab, headache rack, bed floor, and stanchion collision
            const tdx = _spineWorld.x - this.truckX;
            const tdz = _spineWorld.z - this.truckZ;
            if (tdx * tdx + tdz * tdz < 36) {
              _truckLocal.copy(_spineWorld);
              this.loggingTruckGroup.worldToLocal(_truckLocal);
              if (_truckLocal.z >= 1.04 && _truckLocal.z <= 4.05 && Math.abs(_truckLocal.x) < 1.38 && _truckLocal.y < 3.12 + LOG_RADIUS) {
                const pushZ = _truckLocal.z - (1.04 - LOG_RADIUS);
                const sinT = Math.sin(this.truckYaw);
                const cosT = Math.cos(this.truckYaw);
                log.pos.x -= sinT * pushZ;
                log.pos.z -= cosT * pushZ;
              } else if (_truckLocal.z >= -4.25 && _truckLocal.z < 1.06) {
                if (Math.abs(_truckLocal.x) < 1.32 && _truckLocal.y < 1.18 + LOG_RADIUS) {
                  log.pos.y += 1.18 + LOG_RADIUS - _truckLocal.y;
                } else if (Math.abs(_truckLocal.x) > 1.04 && Math.abs(_truckLocal.x) < 1.56 && _truckLocal.y < 2.86 + LOG_RADIUS) {
                  const signX = Math.sign(_truckLocal.x);
                  const pushOut = signX > 0 ? (1.04 - _truckLocal.x) : (-1.04 - _truckLocal.x);
                  const cosT = Math.cos(this.truckYaw);
                  const sinT = Math.sin(this.truckYaw);
                  if (_truckLocal.y > 2.25) {
                    log.pos.y += 2.86 + LOG_RADIUS - _truckLocal.y;
                  } else {
                    log.pos.x += cosT * pushOut;
                    log.pos.z -= sinT * pushOut;
                  }
                }
              }
            }

            // Excavator turret/chassis clearance so carried trunk doesn't phase through excavator cab
            if (blockers) {
              const ex = blockers.excChassisObb.cx;
              const ez = blockers.excChassisObb.cz;
              const edx = _spineWorld.x - ex;
              const edz = _spineWorld.z - ez;
              const ed = Math.hypot(edx, edz);
              if (ed < 2.05 && _spineWorld.y < 3.45) {
                const push = 2.05 - ed;
                log.pos.x += (edx / Math.max(ed, 0.01)) * push;
                log.pos.z += (edz / Math.max(ed, 0.01)) * push;
              }
            }
          }
        }

        log.mesh.position.copy(log.pos);
        log.mesh.rotation.order = 'YXZ';
        log.mesh.rotation.set(log.pitch, log.yaw, 0);
        continue;
      }

      if (log.state === 'truck') {
        // Natural crooked settling onto truck deck, bolsters, stanchions & previously dropped logs!
        let supportY = 1.14 + LOG_RADIUS;
        for (let j = 0; j < this.logs.length; j++) {
          if (i === j) continue;
          const other = this.logs[j];
          if (other.state !== 'truck') continue;
          if (other.pos.y <= log.pos.y + 0.05) {
            const dx = Math.abs(log.pos.x - other.pos.x);
            const dz = Math.abs(log.pos.z - other.pos.z);
            if (dx < LOG_RADIUS * 1.9 && dz < LOG_LENGTH * 0.85) {
              supportY = Math.max(supportY, other.pos.y + LOG_RADIUS * 1.78);
            }
          }
        }

        if (log.pos.y > supportY + 0.008 || Math.abs(log.vel.y) > 0.04) {
          log.vel.y -= 14.5 * dt;
          log.pos.addScaledVector(log.vel, dt);

          // Confine center + both log tips inside stanchion stakes & headache rack naturally
          const halfL = LOG_LENGTH * 0.46;
          const tipOffsetX = Math.abs(Math.sin(log.yaw)) * halfL;
          const tipOffsetZ = Math.abs(Math.cos(log.yaw)) * halfL;
          const maxCenterX = Math.max(0.22, 1.04 - tipOffsetX);
          const minCenterZ = -3.82 + tipOffsetZ;
          const maxCenterZ = 0.96 - tipOffsetZ;

          if (log.pos.x < -maxCenterX) {
            log.pos.x = -maxCenterX;
            log.vel.x = Math.abs(log.vel.x) * 0.25;
            if (tipOffsetX > 0.72) log.yaw *= 0.88;
          } else if (log.pos.x > maxCenterX) {
            log.pos.x = maxCenterX;
            log.vel.x = -Math.abs(log.vel.x) * 0.25;
            if (tipOffsetX > 0.72) log.yaw *= 0.88;
          }
          if (log.pos.z > maxCenterZ) {
            log.pos.z = maxCenterZ;
            log.vel.z = -Math.abs(log.vel.z) * 0.2;
          } else if (log.pos.z < minCenterZ) {
            log.pos.z = minCenterZ;
            log.vel.z = Math.abs(log.vel.z) * 0.2;
          }

          if (log.pos.y <= supportY) {
            const impactVy = Math.abs(log.vel.y);
            log.pos.y = supportY;
            if (impactVy > 1.2) {
              // Gentle bounce settle preserving crooked yaw
              log.vel.y = -log.vel.y * 0.14;
              log.vel.x *= 0.4;
              log.vel.z *= 0.4;
              if (onWoodImpact) {
                this.computeWorldPose(log, _logWorldPos);
                onWoodImpact(_logWorldPos);
              }
            } else {
              log.vel.set(0, 0, 0);
            }
            // Gently flatten extreme airborne pitch only partially so crooked stack tilt remains visible
            log.pitch = THREE.MathUtils.clamp(log.pitch * 0.65, -0.14, 0.14);
          }
        }

        log.mesh.position.copy(log.pos);
        log.mesh.rotation.order = 'YXZ';
        log.mesh.rotation.set(log.pitch, log.yaw, log.roll);
        continue;
      }

      // Free ground gravity & terrain-slope conform
      const groundY = terrain.getHeightAt(log.pos.x, log.pos.z) + LOG_RADIUS + 0.02;
      if (log.pos.y > groundY + 0.015 || Math.abs(log.vel.y) > 0.05) {
        const impactVy = Math.abs(log.vel.y);
        log.vel.y -= 14.0 * dt;
        log.pos.addScaledVector(log.vel, dt);
        if (log.pos.y <= groundY) {
          log.pos.y = groundY;
          log.vel.set(0, 0, 0);
          if (impactVy > 1.2 && onWoodImpact) {
            onWoodImpact(log.pos);
          }
        }
        log.mesh.position.copy(log.pos);
        terrain.getNormalAt(log.pos.x, log.pos.z, _logWorldPos);
        _qTilt.setFromUnitVectors(_up, _logWorldPos);
        _qYaw.setFromAxisAngle(_up, log.yaw);
        log.mesh.quaternion.copy(_qTilt).multiply(_qYaw);
      }
    }
  }

  public applyTruckVisualDamage(worldPos: THREE.Vector3, severity = 0.9): void {
    this.truckDamageRig.applyHit(worldPos, severity);
  }

  public respawnLogsAndTruck(terrain: DynamicTerrain): void {
    this.heldLogId = null;
    this.haulState = 'parked';
    this.haulTimer = 0;
    this.truckX = PARKED_TRUCK_X;
    this.truckZ = PARKED_TRUCK_Z;
    this.truckYaw = PARKED_TRUCK_YAW;
    this.truckDamageRig.reset();
    this.snapTruckToTerrain(terrain);

    const baseX = LOGGING_YARD_CENTER.x - 1.5;
    const baseZ = LOGGING_YARD_CENTER.y - 2.4;

    for (let i = 0; i < this.logs.length; i++) {
      const log = this.logs[i];
      const cfg = INITIAL_LOG_LAYOUT[i];
      if (log.mesh.parent !== this.group) {
        log.mesh.parent?.remove(log.mesh);
        this.group.add(log.mesh);
      }
      const wx = baseX + cfg.dx;
      const wz = baseZ + cfg.dz;
      const wy = terrain.getHeightAt(wx, wz) + cfg.dyOffset;
      log.state = 'ground';
      log.countedOnTruck = false;
      log.pos.set(wx, wy, wz);
      log.vel.set(0, 0, 0);
      log.yaw = cfg.yaw;
      log.pitch = 0;
      log.roll = 0;
      log.grabOffsetAlongLog = 0;
      log.grabRelYaw = Math.PI * 0.5;
      log.mesh.position.copy(log.pos);
      log.mesh.rotation.order = 'YXZ';
      log.mesh.rotation.set(0, cfg.yaw, 0);
    }
  }

  public resetAll(terrain: DynamicTerrain): void {
    this.totalLogsDeliveredCount = 0;
    this.respawnLogsAndTruck(terrain);
  }

  public dispose(): void {
    this.truckDamageRig.dispose();
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
