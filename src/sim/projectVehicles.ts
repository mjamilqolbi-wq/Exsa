import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain } from './terrainPhysics';
import { createObb2D, Mtv2D, Obb2D, pointHitsObb3D, setObb2D, solveObbOverlap2D } from './vehicleCollision';

// Reusable math helpers (Zero GC in render/physics loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _localPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _obbA = createObb2D();
const _obbB = createObb2D();
const _obbProbe = createObb2D();
const _mtv: Mtv2D = { x: 0, z: 0 };
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

const BED_NX = 12;
const BED_NZ = 20;
const BED_COLS = BED_NX + 1;
const BED_ROWS = BED_NZ + 1;
const BED_MIN_X = -1.31;
const BED_MAX_X = 1.31;
const BED_MIN_Z = 0.04;
const BED_MAX_Z = 4.66;
const BED_DX = (BED_MAX_X - BED_MIN_X) / BED_NX;
const BED_DZ = (BED_MAX_Z - BED_MIN_Z) / BED_NZ;
const BED_CELL_AREA = BED_DX * BED_DZ;
const BED_FLOOR_Y = 0.175;
const BED_MAX_PILE_H = 1.74;
const BED_TARGET_VISUAL_VOL = 8.0 * 1.55;
const BED_CLOD_COUNT = 44;

interface BedClodSeed {
  x: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  sx: number;
  sy: number;
  sz: number;
  revealH: number;
}

export interface ProjectObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface FleetVehicleCollider {
  id: 'patrol' | 'compactor' | 'loader' | 'pickup' | 'logging_truck';
  x: number;
  z: number;
  yaw: number;
  halfW: number;
  minL: number;
  maxL: number;
  maxY: number;
}

export interface FleetBlockerContext {
  excChassisObb: Obb2D;
  excTurretObb: Obb2D;
  truckObb: Obb2D;
  officeObb: Obb2D;
  armPoints: readonly THREE.Vector3[];
  staticBuildings?: readonly { x: number; z: number; yaw: number; halfW: number; minL: number; maxL: number; maxY: number }[];
  boulders?: readonly { x: number; z: number; radius: number }[];
  palms?: readonly { x: number; z: number; radius: number }[];
  trees?: readonly { x: number; z: number; radius: number }[];
  drums?: readonly { x: number; z: number }[];
}

function buildSeatDriver(
  materials: MaterialLibrary,
  geometriesToDispose: THREE.BufferGeometry[],
  hatColor: 'white' | 'yellow' = 'white',
): {
  group: THREE.Group;
  head: THREE.Group;
  steeringWheel: THREE.Group;
} {
  const group = new THREE.Group();

  const torsoGeo = new THREE.BoxGeometry(0.36, 0.44, 0.22);
  const vestGeo = new THREE.BoxGeometry(0.38, 0.36, 0.24);
  const thighGeo = new THREE.BoxGeometry(0.32, 0.14, 0.36);
  const armGeo = new THREE.CylinderGeometry(0.044, 0.038, 0.44, 8);
  armGeo.rotateX(Math.PI / 2);
  const neckGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.10, 8);
  const headGeo = new THREE.SphereGeometry(0.105, 12, 10);
  const helmetGeo = new THREE.SphereGeometry(0.122, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const brimGeo = new THREE.BoxGeometry(0.20, 0.018, 0.08);
  const rimGeo = new THREE.TorusGeometry(0.175, 0.020, 8, 18);
  const spokeGeo = new THREE.BoxGeometry(0.32, 0.022, 0.022);
  const colGeo = new THREE.CylinderGeometry(0.026, 0.030, 0.34, 8);

  geometriesToDispose.push(
    torsoGeo,
    vestGeo,
    thighGeo,
    armGeo,
    neckGeo,
    headGeo,
    helmetGeo,
    brimGeo,
    rimGeo,
    spokeGeo,
    colGeo,
  );

  // Legs & torso
  const legs = new THREE.Mesh(thighGeo, materials.operatorSuit);
  legs.position.set(0, 0.22, 0.14);
  const torso = new THREE.Mesh(torsoGeo, materials.operatorSuit);
  torso.position.set(0, 0.52, -0.04);
  const vest = new THREE.Mesh(vestGeo, materials.operatorVest);
  vest.position.set(0, 0.51, -0.04);
  group.add(legs, torso, vest);

  // Head & Hard Hat
  const head = new THREE.Group();
  head.position.set(0, 0.84, -0.02);
  const neck = new THREE.Mesh(neckGeo, materials.operatorSkin);
  neck.position.y = -0.08;
  const skull = new THREE.Mesh(headGeo, materials.operatorSkin);
  const hatMat = hatColor === 'white' ? materials.safetyHelmet : materials.yellowAccent;
  const helmet = new THREE.Mesh(helmetGeo, hatMat);
  helmet.position.y = 0.03;
  const brim = new THREE.Mesh(brimGeo, hatMat);
  brim.position.set(0, 0.036, 0.105);
  brim.rotation.x = 0.12;
  head.add(neck, skull, helmet, brim);
  group.add(head);

  // Steering Column & Rotating Steering Wheel with Arms gripping rim
  const col = new THREE.Mesh(colGeo, materials.darkChassis);
  col.position.set(0, 0.44, 0.38);
  col.rotation.x = -0.58;
  group.add(col);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 0.57, 0.29);
  steeringWheel.rotation.x = -0.58;
  const rim = new THREE.Mesh(rimGeo, materials.darkChassis);
  const spoke = new THREE.Mesh(spokeGeo, materials.gunmetalSteel);
  steeringWheel.add(rim, spoke);
  group.add(steeringWheel);

  // Left & Right Driver Arms reaching from shoulders to steering wheel sides
  [-0.21, 0.21].forEach((ax) => {
    const arm = new THREE.Mesh(armGeo, materials.operatorSuit);
    arm.position.set(ax * 0.92, 0.61, 0.14);
    arm.rotation.y = ax > 0 ? -0.18 : 0.18;
    arm.rotation.x = 0.14;
    group.add(arm);
  });

  return { group, head, steeringWheel };
}

function extrudeCenteredX(
  shape: THREE.Shape,
  width: number,
  bevelSize = 0.03,
  bevelThickness = 0.03,
  curveSegments = 8,
): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, width - bevelThickness * 2),
    bevelEnabled: bevelSize > 0,
    bevelSize,
    bevelThickness,
    bevelSegments: 2,
    curveSegments,
  });
  geo.translate(0, 0, -(width - bevelThickness * 2) * 0.5);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

function createHeavyWheelAssembly(
  materials: MaterialLibrary,
  radius: number,
  width: number,
  isDual: boolean,
  geometriesToDispose: THREE.BufferGeometry[],
): THREE.Group {
  const wheelSpin = new THREE.Group();

  // Contoured heavy off-road tire profile via LatheGeometry (sidewall bulge + shoulder bevel + tread crown)
  const hw = width * 0.5;
  const rRim = radius * 0.54;
  const rSide = radius * 0.80;
  const rShoulder = radius * 0.94;
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(rRim, -hw * 0.82),
    new THREE.Vector2(rSide, -hw * 1.03),
    new THREE.Vector2(rShoulder, -hw * 0.94),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(rShoulder, hw * 0.94),
    new THREE.Vector2(rSide, hw * 1.03),
    new THREE.Vector2(rRim, hw * 0.82),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 22);
  tireGeo.rotateZ(Math.PI / 2);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, width * 0.88, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const dishGeo = new THREE.CylinderGeometry(radius * 0.45, radius * 0.49, width * 0.96, 14);
  dishGeo.rotateZ(Math.PI / 2);
  const lugGeo = new THREE.CylinderGeometry(radius * 0.36, radius * 0.36, width * 0.99, 8);
  lugGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(radius * 0.24, radius * 0.27, width + 0.07, 12);
  hubGeo.rotateZ(Math.PI / 2);

  geometriesToDispose.push(tireGeo, rimGeo, dishGeo, lugGeo, hubGeo);

  const buildSingle = (offsetX: number) => {
    const tire = new THREE.Mesh(tireGeo, materials.tireRubber);
    tire.position.x = offsetX;
    tire.castShadow = true;
    tire.receiveShadow = true;

    const rim = new THREE.Mesh(rimGeo, materials.gunmetalSteel);
    rim.position.x = offsetX;

    const dish = new THREE.Mesh(dishGeo, materials.gunmetalSteel);
    dish.position.x = offsetX;

    const lugRing = new THREE.Mesh(lugGeo, materials.darkChassis);
    lugRing.position.x = offsetX;

    const hub = new THREE.Mesh(hubGeo, materials.yellowAccent);
    hub.position.x = offsetX;

    wheelSpin.add(tire, rim, dish, lugRing, hub);
  };

  if (isDual) {
    buildSingle(-width * 0.56);
    buildSingle(width * 0.56);
  } else {
    buildSingle(0);
  }

  return wheelSpin;
}

export interface VehicleDamageRigSpec {
  halfWidth: number;
  frontZ: number;
  rearZ: number;
  sideY: number;
  sideZ: number;
  sideLength: number;
  bumperFrontY: number;
  bumperRearY: number;
  frontBumperMesh?: THREE.Object3D;
  rearBumperMesh?: THREE.Object3D;
}

export interface VehicleDamageSideNodes {
  frontGroup: THREE.Group;
  rearGroup: THREE.Group;
  leftGroup: THREE.Group;
  rightGroup: THREE.Group;
}

export class VehicleDamageRig {
  private readonly host: THREE.Object3D;
  private readonly spec: VehicleDamageRigSpec;
  private readonly nodes: VehicleDamageSideNodes;
  private readonly frontBumperBasePos = new THREE.Vector3();
  private readonly rearBumperBasePos = new THREE.Vector3();
  private readonly scrapeMat: THREE.MeshStandardMaterial;
  private readonly dentSteelMat: THREE.MeshStandardMaterial;
  private readonly crackMat: THREE.MeshStandardMaterial;
  private readonly ownGeos: THREE.BufferGeometry[] = [];

  private frontDmg = 0;
  private rearDmg = 0;
  private leftDmg = 0;
  private rightDmg = 0;

  constructor(host: THREE.Object3D, spec: VehicleDamageRigSpec) {
    this.host = host;
    this.spec = spec;

    if (spec.frontBumperMesh) {
      this.frontBumperBasePos.copy(spec.frontBumperMesh.position);
    }
    if (spec.rearBumperMesh) {
      this.rearBumperBasePos.copy(spec.rearBumperMesh.position);
    }

    this.scrapeMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.78,
      metalness: 0.35,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.dentSteelMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.42,
      metalness: 0.78,
    });
    this.crackMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.88,
      metalness: 0.12,
    });

    const creaseGeo = new THREE.BoxGeometry(spec.halfWidth * 1.45, 0.24, 0.16);
    const frontScarGeo = new THREE.BoxGeometry(spec.halfWidth * 1.15, 0.10, 0.08);
    const sidePlateGeo = new THREE.BoxGeometry(0.10, 0.44, spec.sideLength * 0.56);
    const sideScratchGeo = new THREE.BoxGeometry(0.05, 0.12, spec.sideLength * 0.68);
    const crumpleGeo = new THREE.DodecahedronGeometry(0.22, 0);
    this.ownGeos.push(creaseGeo, frontScarGeo, sidePlateGeo, sideScratchGeo, crumpleGeo);

    // Front impact dent & bare steel scuff
    const frontGroup = new THREE.Group();
    frontGroup.position.set(0, spec.bumperFrontY + 0.16, spec.frontZ + 0.03);
    frontGroup.visible = false;
    const fCrease = new THREE.Mesh(creaseGeo, this.dentSteelMat);
    fCrease.rotation.set(0.12, -0.08, 0.14);
    const fScar = new THREE.Mesh(frontScarGeo, this.scrapeMat);
    fScar.position.set(0.18, 0.18, 0.02);
    fScar.rotation.z = -0.18;
    const fCrump = new THREE.Mesh(crumpleGeo, this.crackMat);
    fCrump.scale.set(1.35, 0.75, 0.55);
    fCrump.position.set(-spec.halfWidth * 0.45, -0.04, 0.04);
    frontGroup.add(fCrease, fScar, fCrump);

    // Rear impact dent & scrape
    const rearGroup = new THREE.Group();
    rearGroup.position.set(0, spec.bumperRearY + 0.16, spec.rearZ - 0.03);
    rearGroup.visible = false;
    const rCrease = new THREE.Mesh(creaseGeo, this.dentSteelMat);
    rCrease.rotation.set(-0.10, 0.09, -0.15);
    const rScar = new THREE.Mesh(frontScarGeo, this.scrapeMat);
    rScar.position.set(-0.16, 0.16, -0.02);
    rScar.rotation.z = 0.16;
    const rCrump = new THREE.Mesh(crumpleGeo, this.crackMat);
    rCrump.scale.set(1.28, 0.72, 0.55);
    rCrump.position.set(spec.halfWidth * 0.40, -0.05, -0.04);
    rearGroup.add(rCrease, rScar, rCrump);

    // +X Left side deep scratch & dented sheetmetal
    const leftGroup = new THREE.Group();
    leftGroup.position.set(spec.halfWidth + 0.015, spec.sideY, spec.sideZ);
    leftGroup.visible = false;
    const lPlate = new THREE.Mesh(sidePlateGeo, this.dentSteelMat);
    lPlate.rotation.set(0.06, 0.08, -0.14);
    const lScarTop = new THREE.Mesh(sideScratchGeo, this.scrapeMat);
    lScarTop.position.set(0.02, 0.22, 0.12);
    lScarTop.rotation.x = 0.09;
    const lScarLow = new THREE.Mesh(sideScratchGeo, this.scrapeMat);
    lScarLow.position.set(0.02, -0.16, -0.18);
    lScarLow.rotation.x = -0.07;
    const lDent = new THREE.Mesh(crumpleGeo, this.crackMat);
    lDent.scale.set(0.45, 1.05, 1.45);
    lDent.position.set(0.02, 0.04, 0.24);
    leftGroup.add(lPlate, lScarTop, lScarLow, lDent);

    // -X Right side deep scratch & dented sheetmetal
    const rightGroup = new THREE.Group();
    rightGroup.position.set(-spec.halfWidth - 0.015, spec.sideY, spec.sideZ);
    rightGroup.visible = false;
    const rPlate = new THREE.Mesh(sidePlateGeo, this.dentSteelMat);
    rPlate.rotation.set(-0.06, -0.08, 0.14);
    const rScarTop = new THREE.Mesh(sideScratchGeo, this.scrapeMat);
    rScarTop.position.set(-0.02, 0.20, -0.10);
    rScarTop.rotation.x = -0.08;
    const rScarLow = new THREE.Mesh(sideScratchGeo, this.scrapeMat);
    rScarLow.position.set(-0.02, -0.15, 0.16);
    rScarLow.rotation.x = 0.08;
    const rDent = new THREE.Mesh(crumpleGeo, this.crackMat);
    rDent.scale.set(0.45, 1.05, 1.45);
    rDent.position.set(-0.02, 0.02, -0.22);
    rightGroup.add(rPlate, rScarTop, rScarLow, rDent);

    this.host.add(frontGroup, rearGroup, leftGroup, rightGroup);
    this.nodes = { frontGroup, rearGroup, leftGroup, rightGroup };
  }

  public applyHit(worldHitPos: THREE.Vector3, severity = 1.0): void {
    this.host.updateWorldMatrix(true, false);
    _localPos.copy(worldHitPos);
    this.host.worldToLocal(_localPos);

    const zMid = (this.spec.frontZ + this.spec.rearZ) * 0.5;
    const dz = _localPos.z - zMid;
    const dx = _localPos.x;
    const halfLen = Math.max(1.0, (this.spec.frontZ - this.spec.rearZ) * 0.5);
    const zNorm = Math.abs(dz) / halfLen;
    const xNorm = Math.abs(dx) / Math.max(0.8, this.spec.halfWidth);

    const bump = THREE.MathUtils.clamp(severity, 0.35, 1.2);
    if (zNorm >= xNorm * 0.92) {
      if (dz >= 0) {
        this.frontDmg = Math.min(1, this.frontDmg + bump);
      } else {
        this.rearDmg = Math.min(1, this.rearDmg + bump);
      }
    } else if (dx >= 0) {
      this.leftDmg = Math.min(1, this.leftDmg + bump);
    } else {
      this.rightDmg = Math.min(1, this.rightDmg + bump);
    }

    this.syncVisuals();
  }

  private syncVisuals(): void {
    this.nodes.frontGroup.visible = this.frontDmg > 0.15;
    this.nodes.rearGroup.visible = this.rearDmg > 0.15;
    this.nodes.leftGroup.visible = this.leftDmg > 0.15;
    this.nodes.rightGroup.visible = this.rightDmg > 0.15;

    if (this.nodes.frontGroup.visible) {
      this.nodes.frontGroup.scale.setScalar(0.75 + this.frontDmg * 0.38);
    }
    if (this.nodes.rearGroup.visible) {
      this.nodes.rearGroup.scale.setScalar(0.75 + this.rearDmg * 0.38);
    }
    if (this.nodes.leftGroup.visible) {
      const s = 0.72 + this.leftDmg * 0.42;
      this.nodes.leftGroup.scale.set(1, s, s);
    }
    if (this.nodes.rightGroup.visible) {
      const s = 0.72 + this.rightDmg * 0.42;
      this.nodes.rightGroup.scale.set(1, s, s);
    }

    if (this.spec.frontBumperMesh) {
      const f = this.frontDmg;
      this.spec.frontBumperMesh.rotation.set(f * 0.08, -f * 0.10, f * 0.12);
      this.spec.frontBumperMesh.position.set(
        this.frontBumperBasePos.x + f * 0.05,
        this.frontBumperBasePos.y - f * 0.08,
        this.frontBumperBasePos.z - f * 0.12,
      );
    }
    if (this.spec.rearBumperMesh) {
      const r = this.rearDmg;
      this.spec.rearBumperMesh.rotation.set(-r * 0.07, r * 0.09, -r * 0.11);
      this.spec.rearBumperMesh.position.set(
        this.rearBumperBasePos.x - r * 0.05,
        this.rearBumperBasePos.y - r * 0.07,
        this.rearBumperBasePos.z + r * 0.10,
      );
    }
  }

  public reset(): void {
    this.frontDmg = 0;
    this.rearDmg = 0;
    this.leftDmg = 0;
    this.rightDmg = 0;
    this.syncVisuals();
  }

  public dispose(): void {
    this.ownGeos.forEach((g) => g.dispose());
    this.scrapeMat.dispose();
    this.dentSteelMat.dispose();
    this.crackMat.dispose();
  }
}

export class DumpTruckRig {
  public readonly group = new THREE.Group();
  public readonly cabCamAnchor = new THREE.Object3D();

  private readonly bedPivot = new THREE.Group();
  private readonly tailDumpAnchor = new THREE.Object3D();
  private readonly soilGeo: THREE.BufferGeometry;
  private readonly soilPosAttr: THREE.BufferAttribute;
  private readonly soilColAttr: THREE.BufferAttribute;
  private readonly soilMesh: THREE.Mesh;
  private readonly soilClodsMesh: THREE.InstancedMesh;
  private readonly bedHeights = new Float32Array(BED_COLS * BED_ROWS);
  private readonly bedMaxCap = new Float32Array(BED_COLS * BED_ROWS);
  private readonly bedCrag = new Float32Array(BED_COLS * BED_ROWS);
  private readonly bedClodSeeds: BedClodSeed[] = [];
  private bedVisualVolume = 0;

  private readonly hoistBarrel = new THREE.Group();
  private readonly hoistRod = new THREE.Group();
  private readonly hoistTarget = new THREE.Object3D();
  private readonly beaconMesh: THREE.Mesh;
  private readonly brakeLightMat: THREE.MeshStandardMaterial;

  private readonly frontLeftSteer = new THREE.Group();
  private readonly frontRightSteer = new THREE.Group();
  private readonly rollingWheels: THREE.Group[] = [];

  private readonly driverHead: THREE.Group;
  private readonly steeringWheel: THREE.Group;

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];
  private readonly frontBumperMesh: THREE.Mesh;
  private readonly rearHazardMesh: THREE.Mesh;
  private readonly damageRig: VehicleDamageRig;

  private wheelSpinAngle = 0;
  private lastBedTilt = -1;
  private lastSteerAngle = 999;

  constructor(materials: MaterialLibrary) {
    // Ground contact shadow
    const shadowGeo = new THREE.PlaneGeometry(5.2, 10.6);
    shadowGeo.rotateX(-Math.PI / 2);
    this.ownGeometries.push(shadowGeo);
    const shadow = new THREE.Mesh(shadowGeo, materials.contactShadow);
    shadow.position.y = 0.04;
    this.group.add(shadow);

    // 1. Twin Heavy I-Beam Chassis Frame Rails, Stepped Bumper, Diesel & Air Tanks, Curved Fenders
    const railGeo = new THREE.BoxGeometry(0.22, 0.34, 8.15);
    const crossGeo = new THREE.BoxGeometry(1.5, 0.24, 0.32);

    const bumperShape = new THREE.Shape();
    bumperShape.moveTo(-0.22, -0.22);
    bumperShape.lineTo(0.18, -0.22);
    bumperShape.lineTo(0.22, -0.02);
    bumperShape.lineTo(0.18, 0.22);
    bumperShape.lineTo(-0.22, 0.22);
    bumperShape.closePath();
    const frontBumperGeo = extrudeCenteredX(bumperShape, 2.86, 0.025, 0.025);

    const tankGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.38, 14);
    tankGeo.rotateX(Math.PI / 2);
    const airTankGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.92, 10);
    airTankGeo.rotateX(Math.PI / 2);

    // Curved front wheel-arch fender profile
    const fArchShape = new THREE.Shape();
    fArchShape.moveTo(-0.88, -0.34);
    fArchShape.lineTo(-0.76, -0.34);
    fArchShape.quadraticCurveTo(-0.56, 0.10, 0.0, 0.14);
    fArchShape.quadraticCurveTo(0.56, 0.10, 0.76, -0.34);
    fArchShape.lineTo(0.88, -0.34);
    fArchShape.quadraticCurveTo(0.64, 0.22, 0.0, 0.26);
    fArchShape.quadraticCurveTo(-0.64, 0.22, -0.88, -0.34);
    const frontArchGeo = extrudeCenteredX(fArchShape, 0.62, 0.015, 0.015, 10);

    // Tandem rear mudguard skirt
    const rFenderGeo = new THREE.BoxGeometry(0.76, 0.07, 3.15);
    const mudflapGeo = new THREE.BoxGeometry(0.74, 0.56, 0.05);
    const towHookGeo = new THREE.TorusGeometry(0.08, 0.026, 8, 12);
    const fogLampGeo = new THREE.BoxGeometry(0.22, 0.10, 0.05);
    this.ownGeometries.push(
      railGeo,
      crossGeo,
      frontBumperGeo,
      tankGeo,
      airTankGeo,
      frontArchGeo,
      rFenderGeo,
      mudflapGeo,
      towHookGeo,
      fogLampGeo,
    );

    [-0.56, 0.56].forEach((rx) => {
      const rail = new THREE.Mesh(railGeo, materials.darkChassis);
      rail.position.set(rx, 0.88, 0.05);
      rail.castShadow = true;
      this.group.add(rail);
    });

    [-3.1, -1.2, 0.9, 3.3].forEach((cz) => {
      const cross = new THREE.Mesh(crossGeo, materials.darkChassis);
      cross.position.set(0, 0.86, cz);
      this.group.add(cross);
    });

    const frontBumper = new THREE.Mesh(frontBumperGeo, materials.gunmetalSteel);
    frontBumper.position.set(0, 0.94, 4.18);
    frontBumper.castShadow = true;
    this.group.add(frontBumper);
    this.frontBumperMesh = frontBumper;

    [-0.65, 0.65].forEach((tx) => {
      const hook = new THREE.Mesh(towHookGeo, materials.yellowAccent);
      hook.position.set(tx, 0.82, 4.38);
      hook.rotation.y = Math.PI / 2;
      this.group.add(hook);

      const fog = new THREE.Mesh(fogLampGeo, materials.workLightEmissive);
      fog.position.set(tx * 1.55, 0.94, 4.39);
      this.group.add(fog);
    });

    // Cylindrical Side Diesel Tank + Twin Air Reservoirs
    const fuelTank = new THREE.Mesh(tankGeo, materials.gunmetalSteel);
    fuelTank.position.set(0.95, 0.88, 0.82);
    fuelTank.castShadow = true;
    this.group.add(fuelTank);

    [-0.14, 0.14].forEach((az) => {
      const airTank = new THREE.Mesh(airTankGeo, materials.darkChassis);
      airTank.position.set(-0.92, 0.88 + (az > 0 ? 0.14 : -0.06), 0.82);
      this.group.add(airTank);
    });

    // Curved front arches, tandem rear mudguards & rear mudflaps
    [-1.22, 1.22].forEach((mx) => {
      const fArch = new THREE.Mesh(frontArchGeo, materials.darkChassis);
      fArch.position.set(mx, 1.24, 2.75);
      fArch.castShadow = true;
      this.group.add(fArch);

      const rGuard = new THREE.Mesh(rFenderGeo, materials.darkChassis);
      rGuard.position.set(mx, 1.44, -1.75);
      this.group.add(rGuard);

      const flap = new THREE.Mesh(mudflapGeo, materials.hydraulicHose);
      flap.position.set(mx, 0.56, -3.72);
      this.group.add(flap);
    });

    // 2. 10-Wheel Off-Road Undercarriage (2 Steerable Front + 4x2 Tandem Dual Rear)
    const frontTireR = 0.66;
    const rearTireR = 0.66;

    const flWheel = createHeavyWheelAssembly(materials, frontTireR, 0.48, false, this.ownGeometries);
    this.frontLeftSteer.position.set(1.22, frontTireR, 2.75);
    this.frontLeftSteer.add(flWheel);
    this.group.add(this.frontLeftSteer);
    this.rollingWheels.push(flWheel);

    const frWheel = createHeavyWheelAssembly(materials, frontTireR, 0.48, false, this.ownGeometries);
    this.frontRightSteer.position.set(-1.22, frontTireR, 2.75);
    this.frontRightSteer.add(frWheel);
    this.group.add(this.frontRightSteer);
    this.rollingWheels.push(frWheel);

    [
      [-1.18, -0.95],
      [1.18, -0.95],
      [-1.18, -2.55],
      [1.18, -2.55],
    ].forEach(([tx, tz]) => {
      const dual = createHeavyWheelAssembly(materials, rearTireR, 0.40, true, this.ownGeometries);
      dual.position.set(tx, rearTireR, tz);
      this.group.add(dual);
      this.rollingWheels.push(dual);
    });

    // 3. Sculpted Glazed Mining Truck Cab (Forward +Z, beveled nose, sloped windshield, hollow cab w/ driver)
    const cabGroup = new THREE.Group();
    cabGroup.position.set(0, 1.12, 2.75);
    this.group.add(cabGroup);

    // Beveled aerodynamic lower cowl & bonnet nose
    const noseShape = new THREE.Shape();
    noseShape.moveTo(-1.08, 0.0);
    noseShape.lineTo(1.06, 0.0);
    noseShape.lineTo(1.18, 0.22);
    noseShape.lineTo(1.14, 0.72);
    noseShape.quadraticCurveTo(1.06, 0.92, 0.84, 0.94);
    noseShape.lineTo(-1.08, 0.94);
    noseShape.closePath();
    const cabBaseGeo = extrudeCenteredX(noseShape, 2.58, 0.04, 0.04);

    // Sculpted rear cab bulkhead
    const cabBackWallGeo = new THREE.BoxGeometry(2.56, 1.10, 0.24);

    // Sculpted aero brow roof cap
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-1.06, 0.0);
    roofShape.lineTo(0.84, 0.0);
    roofShape.quadraticCurveTo(0.92, 0.14, 0.72, 0.22);
    roofShape.lineTo(-1.02, 0.20);
    roofShape.closePath();
    const cabRoofGeo = extrudeCenteredX(roofShape, 2.56, 0.03, 0.03);

    const pillarGeo = new THREE.BoxGeometry(0.13, 1.02, 0.15);
    const dashGeo = new THREE.BoxGeometry(2.26, 0.34, 0.48);
    const visorGeo = new THREE.BoxGeometry(2.58, 0.10, 0.34);
    const grilleGeo = new THREE.BoxGeometry(1.76, 0.64, 0.10);
    const hlPodGeo = new THREE.BoxGeometry(0.46, 0.24, 0.09);
    const hlGeo = new THREE.BoxGeometry(0.28, 0.15, 0.06);
    const blinkerGeo = new THREE.BoxGeometry(0.10, 0.15, 0.06);
    const glassFrontGeo = new THREE.PlaneGeometry(2.24, 0.90);
    const glassSideGeo = new THREE.PlaneGeometry(1.18, 0.78);
    const exhaustGeo = new THREE.CylinderGeometry(0.085, 0.095, 2.40, 12);
    const shieldGeo = new THREE.CylinderGeometry(0.125, 0.125, 1.35, 12, 1, true, -0.4, Math.PI * 1.1);
    const snorkelGeo = new THREE.CylinderGeometry(0.085, 0.09, 1.75, 10);
    const stepGeo = new THREE.BoxGeometry(0.24, 0.05, 0.52);
    const handrailGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.88, 8);
    const beaconGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.16, 12);
    const seatGeo = new THREE.BoxGeometry(0.50, 0.56, 0.46);
    const seatBackGeo = new THREE.BoxGeometry(0.48, 0.68, 0.12);
    this.ownGeometries.push(
      cabBaseGeo,
      cabBackWallGeo,
      cabRoofGeo,
      pillarGeo,
      dashGeo,
      visorGeo,
      grilleGeo,
      hlPodGeo,
      hlGeo,
      blinkerGeo,
      glassFrontGeo,
      glassSideGeo,
      exhaustGeo,
      shieldGeo,
      snorkelGeo,
      stepGeo,
      handrailGeo,
      beaconGeo,
      seatGeo,
      seatBackGeo,
    );

    const cabBase = new THREE.Mesh(cabBaseGeo, materials.truckBodyPaint);
    cabBase.castShadow = true;
    cabBase.receiveShadow = true;
    cabGroup.add(cabBase);

    const cabBackWall = new THREE.Mesh(cabBackWallGeo, materials.truckBodyPaint);
    cabBackWall.position.set(0, 1.40, -0.96);
    cabBackWall.castShadow = true;
    cabGroup.add(cabBackWall);

    const cabRoof = new THREE.Mesh(cabRoofGeo, materials.truckBodyPaint);
    cabRoof.position.set(0, 1.88, 0.0);
    cabRoof.castShadow = true;
    cabGroup.add(cabRoof);

    // 4 Slanted A/B Pillars
    [
      [-1.18, 0.78, -0.16],
      [1.18, 0.78, -0.16],
      [-1.18, -0.82, 0.0],
      [1.18, -0.82, 0.0],
    ].forEach(([px, pz, tiltX]) => {
      const p = new THREE.Mesh(pillarGeo, materials.darkChassis);
      p.position.set(px, 1.40, pz);
      p.rotation.x = tiltX;
      p.castShadow = true;
      cabGroup.add(p);
    });

    const dash = new THREE.Mesh(dashGeo, materials.cabInterior);
    dash.position.set(0, 0.98, 0.62);
    cabGroup.add(dash);

    const sunVisor = new THREE.Mesh(visorGeo, materials.darkChassis);
    sunVisor.position.set(0, 1.94, 0.96);
    sunVisor.rotation.x = 0.26;
    cabGroup.add(sunVisor);

    // Recessed Radiator Grille + 5 Chrome Horizontal Bars + Headlight Pods & Blinkers
    const grille = new THREE.Mesh(grilleGeo, materials.darkChassis);
    grille.position.set(0, 0.48, 1.18);
    cabGroup.add(grille);

    for (let s = 0; s < 5; s++) {
      const slatGeo = new THREE.BoxGeometry(1.66, 0.042, 0.04);
      this.ownGeometries.push(slatGeo);
      const slat = new THREE.Mesh(slatGeo, materials.chromeRod);
      slat.position.set(0, 0.24 + s * 0.12, 1.23);
      cabGroup.add(slat);
    }

    [-1.02, 1.02].forEach((hx) => {
      const pod = new THREE.Mesh(hlPodGeo, materials.darkChassis);
      pod.position.set(hx, 0.42, 1.16);
      const hl = new THREE.Mesh(hlGeo, materials.workLightEmissive);
      hl.position.set(hx - Math.sign(hx) * 0.06, 0.42, 1.20);
      const sig = new THREE.Mesh(blinkerGeo, materials.beaconAmber);
      sig.position.set(hx + Math.sign(hx) * 0.14, 0.42, 1.20);
      cabGroup.add(pod, hl, sig);
    });

    // Tinted Sloped Front Windshield & Side Windows
    const frontWindshield = new THREE.Mesh(glassFrontGeo, materials.cabGlass);
    frontWindshield.position.set(0, 1.42, 0.82);
    frontWindshield.rotation.x = -0.16;
    frontWindshield.renderOrder = 2;
    cabGroup.add(frontWindshield);

    [-1.24, 1.24].forEach((sx) => {
      const sideWin = new THREE.Mesh(glassSideGeo, materials.cabGlass);
      sideWin.position.set(sx, 1.40, 0.0);
      sideWin.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      sideWin.renderOrder = 2;
      cabGroup.add(sideWin);

      // Steel Cab Entry Steps & Vertical Safety Handrails
      for (let st = 0; st < 2; st++) {
        const step = new THREE.Mesh(stepGeo, materials.treadPlate);
        step.position.set(sx * 1.04, -0.32 + st * 0.30, 0.10);
        cabGroup.add(step);
      }
      const rail = new THREE.Mesh(handrailGeo, materials.yellowAccent);
      rail.position.set(sx * 1.04, 0.85, -0.45);
      cabGroup.add(rail);
    });

    // Heavy Dual-Arm West Coast Wing Mirrors
    [-1.44, 1.44].forEach((mx) => {
      const armGeo = new THREE.BoxGeometry(0.28, 0.036, 0.036);
      const housingGeo = new THREE.BoxGeometry(0.11, 0.36, 0.08);
      this.ownGeometries.push(armGeo, housingGeo);
      const topArm = new THREE.Mesh(armGeo, materials.darkChassis);
      topArm.position.set(mx * 0.93, 1.68, 0.78);
      const botArm = new THREE.Mesh(armGeo, materials.darkChassis);
      botArm.position.set(mx * 0.93, 1.26, 0.78);
      const housing = new THREE.Mesh(housingGeo, materials.darkChassis);
      housing.position.set(mx, 1.47, 0.80);
      cabGroup.add(topArm, botArm, housing);
    });

    // Vertical Chrome Exhaust Stack w/ Perforated Heat Shield & Right-Side Air Snorkel
    const exhaust = new THREE.Mesh(exhaustGeo, materials.chromeRod);
    exhaust.position.set(-1.12, 1.58, -1.16);
    exhaust.castShadow = true;
    const heatShield = new THREE.Mesh(shieldGeo, materials.gunmetalSteel);
    heatShield.position.set(-1.12, 1.32, -1.16);
    cabGroup.add(exhaust, heatShield);

    const snorkel = new THREE.Mesh(snorkelGeo, materials.darkChassis);
    snorkel.position.set(1.16, 1.42, -1.14);
    cabGroup.add(snorkel);

    const beaconMat = materials.beaconAmber.clone();
    this.ownMaterials.push(beaconMat);
    this.beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
    this.beaconMesh.position.set(0, 2.16, 0.12);
    cabGroup.add(this.beaconMesh);

    // Driver Seat & Articulated Truck Driver Inside Cab
    const driverSeat = new THREE.Mesh(seatGeo, materials.cabInterior);
    driverSeat.position.set(0.56, 0.92, -0.25);
    const driverSeatBack = new THREE.Mesh(seatBackGeo, materials.cabInterior);
    driverSeatBack.position.set(0.56, 1.32, -0.48);
    cabGroup.add(driverSeat, driverSeatBack);

    const driver = buildSeatDriver(materials, this.ownGeometries, 'white');
    driver.group.position.set(0.56, 0.96, -0.24);
    cabGroup.add(driver.group);
    this.driverHead = driver.head;
    this.steeringWheel = driver.steeringWheel;

    this.cabCamAnchor.position.set(0.56, 1.72, -0.14);
    cabGroup.add(this.cabCamAnchor);

    // 4. Articulated Flared Heavy Rock Dump Bed (pivoted at rear hinge z = -3.45, y = 1.24)
    this.bedPivot.position.set(0, 1.24, -3.45);
    this.group.add(this.bedPivot);

    const bedFloorGeo = new THREE.BoxGeometry(2.96, 0.18, 5.10);
    const bedSideGeo = new THREE.BoxGeometry(0.16, 1.16, 5.10);
    const topBolsterGeo = new THREE.BoxGeometry(0.24, 0.12, 5.16);
    const ribGeo = new THREE.BoxGeometry(0.15, 1.08, 0.18);
    const headboardGeo = new THREE.BoxGeometry(2.96, 1.48, 0.18);
    const canopyGeo = new THREE.BoxGeometry(2.96, 0.14, 1.44);
    const tailgateGeo = new THREE.BoxGeometry(2.74, 0.72, 0.14);
    this.ownGeometries.push(
      bedFloorGeo,
      bedSideGeo,
      topBolsterGeo,
      ribGeo,
      headboardGeo,
      canopyGeo,
      tailgateGeo,
    );

    const bedFloor = new THREE.Mesh(bedFloorGeo, materials.truckBedSteel);
    bedFloor.position.set(0, 0.09, 2.35);
    bedFloor.castShadow = true;
    bedFloor.receiveShadow = true;
    this.bedPivot.add(bedFloor);

    [-1.42, 1.42].forEach((sx) => {
      const wall = new THREE.Mesh(bedSideGeo, materials.truckBedSteel);
      wall.position.set(sx, 0.67, 2.35);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.bedPivot.add(wall);

      const bolster = new THREE.Mesh(topBolsterGeo, materials.gunmetalSteel);
      bolster.position.set(sx + Math.sign(sx) * 0.04, 1.28, 2.35);
      bolster.castShadow = true;
      this.bedPivot.add(bolster);

      // 6 Heavy vertical structural side ribs
      for (let r = 0; r < 6; r++) {
        const rib = new THREE.Mesh(ribGeo, materials.gunmetalSteel);
        rib.position.set(sx + (sx > 0 ? 0.08 : -0.08), 0.66, 0.18 + r * 0.88);
        rib.castShadow = true;
        this.bedPivot.add(rib);
      }
    });

    // Front headboard & FOPS/Spillage Cab Canopy Overhang
    const headboard = new THREE.Mesh(headboardGeo, materials.truckBedSteel);
    headboard.position.set(0, 0.82, 4.82);
    headboard.castShadow = true;
    this.bedPivot.add(headboard);

    const canopy = new THREE.Mesh(canopyGeo, materials.truckBedSteel);
    canopy.position.set(0, 1.78, 5.42);
    canopy.rotation.x = -0.18;
    canopy.castShadow = true;
    this.bedPivot.add(canopy);

    // Lower Scow Tailgate Lip + Rear Dump Anchor
    const tailgate = new THREE.Mesh(tailgateGeo, materials.truckBedSteel);
    tailgate.position.set(0, 0.42, -0.14);
    tailgate.rotation.x = 0.16;
    tailgate.castShadow = true;
    this.bedPivot.add(tailgate);

    this.tailDumpAnchor.position.set(0, 0.45, -0.42);
    this.bedPivot.add(this.tailDumpAnchor);

    // Hoist cylinder attachment target under bed floor
    this.hoistTarget.position.set(0, -0.02, 2.75);
    this.bedPivot.add(this.hoistTarget);

    // Twin Telescopic Hydraulic Hoist Cylinder
    this.hoistBarrel.position.set(0, 0.88, 0.42);
    const hBarrelGeo = new THREE.CylinderGeometry(0.11, 0.12, 1.45, 10);
    hBarrelGeo.rotateX(Math.PI / 2);
    hBarrelGeo.translate(0, 0, 0.725);
    const hRodGeo = new THREE.CylinderGeometry(0.075, 0.075, 1.55, 10);
    hRodGeo.rotateX(Math.PI / 2);
    hRodGeo.translate(0, 0, 0.775);
    this.ownGeometries.push(hBarrelGeo, hRodGeo);

    this.hoistBarrel.add(new THREE.Mesh(hBarrelGeo, materials.darkChassis));
    this.hoistRod.add(new THREE.Mesh(hRodGeo, materials.chromeRod));
    this.group.add(this.hoistBarrel, this.hoistRod);

    // Rear Hazard Bumper & Working Brake Lights
    const rearHazardGeo = new THREE.BoxGeometry(2.74, 0.24, 0.12);
    const brakeGeo = new THREE.BoxGeometry(0.32, 0.16, 0.08);
    this.ownGeometries.push(rearHazardGeo, brakeGeo);

    const rearHazard = new THREE.Mesh(rearHazardGeo, materials.hazardStripe);
    rearHazard.position.set(0, 0.86, -3.96);
    this.group.add(rearHazard);
    this.rearHazardMesh = rearHazard;

    this.damageRig = new VehicleDamageRig(this.group, {
      halfWidth: 1.46,
      frontZ: 4.18,
      rearZ: -3.98,
      sideY: 1.58,
      sideZ: 0.45,
      sideLength: 5.6,
      bumperFrontY: 0.94,
      bumperRearY: 0.86,
      frontBumperMesh: this.frontBumperMesh,
      rearBumperMesh: this.rearHazardMesh,
    });

    this.brakeLightMat = materials.brakeLightEmissive.clone();
    this.ownMaterials.push(this.brakeLightMat);
    [-1.12, 1.12].forEach((bx) => {
      const bl = new THREE.Mesh(brakeGeo, this.brakeLightMat);
      bl.position.set(bx, 0.88, -4.02);
      this.group.add(bl);
    });

    // 5. Dynamic Heightmap Dirt Heap & Crumbled Clods/Pebbles inside Dump Bed
    const vertCount = BED_COLS * BED_ROWS;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    for (let iz = 0; iz <= BED_NZ; iz++) {
      const z = BED_MIN_Z + iz * BED_DZ;
      const vCoord = (iz / BED_NZ) * 1.8;
      for (let ix = 0; ix <= BED_NX; ix++) {
        const x = BED_MIN_X + ix * BED_DX;
        const uCoord = ix / BED_NX;
        const i = iz * BED_COLS + ix;

        positions[i * 3] = x;
        positions[i * 3 + 1] = BED_FLOOR_Y;
        positions[i * 3 + 2] = z;

        uvs[i * 2] = uCoord;
        uvs[i * 2 + 1] = vCoord;

        colors[i * 3] = 0.56;
        colors[i * 3 + 1] = 0.34;
        colors[i * 3 + 2] = 0.19;

        // Containment wall cap so mound hugs inner steel walls cleanly without poking outside
        let cap = BED_MAX_PILE_H;
        if (ix === 0 || ix === BED_NX) cap = Math.min(cap, 0.98);
        else if (ix === 1 || ix === BED_NX - 1) cap = Math.min(cap, 1.38);
        if (iz === 0) cap = Math.min(cap, 0.48);
        else if (iz === 1) cap = Math.min(cap, 0.92);
        else if (iz === BED_NZ) cap = Math.min(cap, 1.16);
        this.bedMaxCap[i] = cap;

        // Craggy deterministic soil relief ridge
        this.bedCrag[i] =
          Math.sin(x * 5.2 + z * 4.1) * 0.045 +
          Math.cos(z * 7.8 - x * 6.3) * 0.032 +
          Math.sin((x + z) * 12.1) * 0.018;
      }
    }

    for (let iz = 0; iz < BED_NZ; iz++) {
      for (let ix = 0; ix < BED_NX; ix++) {
        const a = iz * BED_COLS + ix;
        const b = a + 1;
        const c = a + BED_COLS;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    this.soilGeo = new THREE.BufferGeometry();
    this.soilPosAttr = new THREE.BufferAttribute(positions, 3);
    this.soilColAttr = new THREE.BufferAttribute(colors, 3);
    this.soilGeo.setAttribute('position', this.soilPosAttr);
    this.soilGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.soilGeo.setAttribute('color', this.soilColAttr);
    this.soilGeo.setIndex(indices);
    this.soilGeo.computeVertexNormals();
    this.ownGeometries.push(this.soilGeo);

    this.soilMesh = new THREE.Mesh(this.soilGeo, materials.crushedDirtMaterial);
    this.soilMesh.castShadow = true;
    this.soilMesh.receiveShadow = true;
    this.soilMesh.frustumCulled = false;
    this.soilMesh.visible = false;
    this.bedPivot.add(this.soilMesh);

    // Jagged loose clods & small gravel pebbles resting on top of the dirt mound
    const rawClodGeo = new THREE.DodecahedronGeometry(0.14, 0);
    const cPos = rawClodGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i++) {
      const px = cPos.getX(i);
      const py = cPos.getY(i);
      const pz = cPos.getZ(i);
      const h = Math.sin(px * 31.7 + py * 23.1 + pz * 37.9) * 0.5 + 0.5;
      cPos.setXYZ(i, px * (0.65 + h * 0.65), py * (0.52 + h * 0.55), pz * (0.65 + h * 0.65));
    }
    const clodGeo = rawClodGeo.toNonIndexed();
    rawClodGeo.dispose();
    clodGeo.computeVertexNormals();
    this.ownGeometries.push(clodGeo);

    const clodMat = materials.dirtPayload.clone();
    clodMat.color.setHex(0xffffff);
    this.ownMaterials.push(clodMat);

    this.soilClodsMesh = new THREE.InstancedMesh(clodGeo, clodMat, BED_CLOD_COUNT);
    this.soilClodsMesh.castShadow = true;
    this.soilClodsMesh.receiveShadow = true;
    this.soilClodsMesh.frustumCulled = false;
    this.soilClodsMesh.visible = false;

    let clodSeed = 8821;
    const cRand = () => {
      clodSeed = (clodSeed * 16807) % 2147483647;
      return (clodSeed - 1) / 2147483646;
    };

    for (let i = 0; i < BED_CLOD_COUNT; i++) {
      const cx = (cRand() - 0.5) * 2.18;
      const cz = 0.42 + cRand() * 3.90;
      const s = 0.72 + cRand() * 0.95;
      const sx = s * (0.85 + cRand() * 0.55);
      const sy = s * (0.50 + cRand() * 0.45);
      const sz = s * (0.85 + cRand() * 0.55);
      this.bedClodSeeds.push({
        x: cx,
        z: cz,
        rotX: cRand() * Math.PI,
        rotY: cRand() * Math.PI * 2,
        rotZ: cRand() * Math.PI,
        sx,
        sy,
        sz,
        revealH: 0.04 + cRand() * 0.14,
      });

      if (i % 5 === 0) {
        // Mixed quarry gravel stone inside truck load
        const g = 0.45 + cRand() * 0.18;
        _color.setRGB(g, g * 0.95, g * 0.88);
      } else {
        const b = 0.70 + cRand() * 0.36;
        _color.setRGB(0.56 * b, 0.34 * b, 0.19 * b);
      }
      this.soilClodsMesh.setColorAt(i, _color);
    }
    if (this.soilClodsMesh.instanceColor) this.soilClodsMesh.instanceColor.needsUpdate = true;
    this.bedPivot.add(this.soilClodsMesh);
  }

  private sampleLocalSoilThickness(localX: number, localZ: number): number {
    const gx = THREE.MathUtils.clamp((localX - BED_MIN_X) / BED_DX, 0, BED_NX - 0.0001);
    const gz = THREE.MathUtils.clamp((localZ - BED_MIN_Z) / BED_DZ, 0, BED_NZ - 0.0001);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;

    const h00 = this.bedHeights[iz * BED_COLS + ix];
    const h10 = this.bedHeights[iz * BED_COLS + ix + 1];
    const h01 = this.bedHeights[(iz + 1) * BED_COLS + ix];
    const h11 = this.bedHeights[(iz + 1) * BED_COLS + ix + 1];

    const h0 = h00 + (h10 - h00) * fx;
    const h1 = h01 + (h11 - h01) * fx;
    return h0 + (h1 - h0) * fz;
  }

  private relaxBedSoil(iterations: number): void {
    const maxDiffX = 0.60 * BED_DX;
    const maxDiffZ = 0.60 * BED_DZ;

    for (let iter = 0; iter < iterations; iter++) {
      for (let iz = 0; iz <= BED_NZ; iz++) {
        for (let ix = 0; ix <= BED_NX; ix++) {
          const i = iz * BED_COLS + ix;
          let h = this.bedHeights[i];

          if (ix > 0) {
            const ni = i - 1;
            const diff = h - this.bedHeights[ni];
            if (diff > maxDiffX) {
              const t = Math.min((diff - maxDiffX) * 0.24, this.bedMaxCap[ni] - this.bedHeights[ni]);
              if (t > 0) {
                h -= t;
                this.bedHeights[i] = h;
                this.bedHeights[ni] += t;
              }
            }
          }
          if (ix < BED_NX) {
            const ni = i + 1;
            const diff = h - this.bedHeights[ni];
            if (diff > maxDiffX) {
              const t = Math.min((diff - maxDiffX) * 0.24, this.bedMaxCap[ni] - this.bedHeights[ni]);
              if (t > 0) {
                h -= t;
                this.bedHeights[i] = h;
                this.bedHeights[ni] += t;
              }
            }
          }
          if (iz > 0) {
            const ni = i - BED_COLS;
            const diff = h - this.bedHeights[ni];
            if (diff > maxDiffZ) {
              const t = Math.min((diff - maxDiffZ) * 0.24, this.bedMaxCap[ni] - this.bedHeights[ni]);
              if (t > 0) {
                h -= t;
                this.bedHeights[i] = h;
                this.bedHeights[ni] += t;
              }
            }
          }
          if (iz < BED_NZ) {
            const ni = i + BED_COLS;
            const diff = h - this.bedHeights[ni];
            if (diff > maxDiffZ) {
              const t = Math.min((diff - maxDiffZ) * 0.24, this.bedMaxCap[ni] - this.bedHeights[ni]);
              if (t > 0) {
                h -= t;
                this.bedHeights[i] = h;
                this.bedHeights[ni] += t;
              }
            }
          }
        }
      }
    }
  }

  private rebuildBedSoilMesh(): void {
    let totalVol = 0;
    for (let i = 0; i < this.bedHeights.length; i++) {
      const h = this.bedHeights[i];
      totalVol += h * BED_CELL_AREA;
      const crag = this.bedCrag[i] * Math.min(1, h * 2.2);
      const y = h > 0.005 ? Math.max(BED_FLOOR_Y - 0.01, BED_FLOOR_Y + h + crag) : BED_FLOOR_Y - 0.02;
      this.soilPosAttr.setY(i, y);

      const heightNorm = THREE.MathUtils.clamp(h / 1.35, 0, 1);
      const shade = THREE.MathUtils.clamp(0.76 + heightNorm * 0.24 + crag * 2.4, 0.50, 1.12);
      this.soilColAttr.setXYZ(i, 0.56 * shade, 0.34 * shade, 0.19 * shade);
    }

    this.bedVisualVolume = totalVol;
    this.soilPosAttr.needsUpdate = true;
    this.soilColAttr.needsUpdate = true;
    this.soilGeo.computeVertexNormals();

    const hasSoil = totalVol > 0.015;
    this.soilMesh.visible = hasSoil;
    this.soilClodsMesh.visible = hasSoil;

    if (hasSoil) {
      for (let i = 0; i < BED_CLOD_COUNT; i++) {
        const s = this.bedClodSeeds[i];
        const localH = this.sampleLocalSoilThickness(s.x, s.z);
        if (localH <= s.revealH * 0.5 + 0.02) {
          _dummy.position.set(0, -5, 0);
          _dummy.scale.setScalar(0.001);
        } else {
          const t = THREE.MathUtils.clamp((localH - s.revealH * 0.5) / 0.22, 0.35, 1.0);
          _dummy.position.set(s.x, BED_FLOOR_Y + localH + s.sy * 0.024 * t, s.z);
          _dummy.rotation.set(s.rotX, s.rotY, s.rotZ);
          _dummy.scale.set(s.sx * t, s.sy * t, s.sz * t);
        }
        _dummy.updateMatrix();
        this.soilClodsMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.soilClodsMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private depositLocalSoil(localX: number, localZ: number, volumeM3: number): void {
    const cx = THREE.MathUtils.clamp(localX, BED_MIN_X + 0.16, BED_MAX_X - 0.16);
    const cz = THREE.MathUtils.clamp(localZ, BED_MIN_Z + 0.20, BED_MAX_Z - 0.20);
    const radius = 1.48;

    let weightSum = 0;
    for (let iz = 0; iz <= BED_NZ; iz++) {
      const gz = BED_MIN_Z + iz * BED_DZ;
      for (let ix = 0; ix <= BED_NX; ix++) {
        const gx = BED_MIN_X + ix * BED_DX;
        const dist = Math.hypot(gx - cx, gz - cz);
        if (dist < radius) {
          weightSum += 1 - dist / radius;
        }
      }
    }
    if (weightSum <= 0.001) return;

    const visualBudget = (volumeM3 * 1.55) / BED_CELL_AREA;
    for (let iz = 0; iz <= BED_NZ; iz++) {
      const gz = BED_MIN_Z + iz * BED_DZ;
      for (let ix = 0; ix <= BED_NX; ix++) {
        const gx = BED_MIN_X + ix * BED_DX;
        const dist = Math.hypot(gx - cx, gz - cz);
        if (dist < radius) {
          const i = iz * BED_COLS + ix;
          const w = (1 - dist / radius) / weightSum;
          this.bedHeights[i] = Math.min(this.bedMaxCap[i], this.bedHeights[i] + visualBudget * w);
        }
      }
    }

    this.relaxBedSoil(3);
    this.rebuildBedSoilMesh();
  }

  public setFillRatio(ratio: number): void {
    const r = THREE.MathUtils.clamp(ratio, 0, 1.25);
    if (r <= 0.005) {
      this.bedHeights.fill(0);
      this.bedVisualVolume = 0;
      this.soilMesh.visible = false;
      this.soilClodsMesh.visible = false;
      return;
    }

    const targetVisualVol = r * BED_TARGET_VISUAL_VOL;
    if (this.bedVisualVolume <= 0.01) {
      this.depositLocalSoil(0, 2.35, targetVisualVol / 1.55);
      return;
    }

    // Scale or slide mound down smoothly when emptying out the tailgate
    if (Math.abs(targetVisualVol - this.bedVisualVolume) > 0.04) {
      const scale = THREE.MathUtils.clamp(targetVisualVol / this.bedVisualVolume, 0, 1.5);
      const isTiltingOut = scale < 1 && this.bedPivot.rotation.x < -0.15;
      for (let iz = 0; iz <= BED_NZ; iz++) {
        for (let ix = 0; ix <= BED_NX; ix++) {
          const i = iz * BED_COLS + ix;
          let h = this.bedHeights[i] * scale;
          if (isTiltingOut && iz < BED_NZ) {
            h = THREE.MathUtils.lerp(h, this.bedHeights[i + BED_COLS] * scale, 0.16);
          }
          this.bedHeights[i] = Math.min(this.bedMaxCap[i], h);
        }
      }
      this.rebuildBedSoilMesh();
    }
  }

  /**
   * Catches falling dirt clods ONLY once they drop down to the real surface
   * of the truck floor or the growing soil pile inside the open dump bed.
   */
  public tryCatchFallingSoil(worldPos: THREE.Vector3, volumeM3: number): boolean {
    if (Math.abs(this.bedPivot.rotation.x) > 0.08) return false;
    const dx = worldPos.x - this.group.position.x;
    const dz = worldPos.z - this.group.position.z;
    if (dx * dx + dz * dz > 42) return false;

    this.bedPivot.updateWorldMatrix(true, false);
    _localPos.copy(worldPos);
    this.bedPivot.worldToLocal(_localPos);

    if (Math.abs(_localPos.x) > 1.38 || _localPos.z < -0.06 || _localPos.z > 4.74) {
      return false;
    }

    const surfaceLocalY = BED_FLOOR_Y + this.sampleLocalSoilThickness(_localPos.x, _localPos.z);
    if (_localPos.y < -0.55 || _localPos.y > surfaceLocalY + 0.30) {
      return false;
    }

    // Snap landing world position cleanly onto the visible dirt surface for impact dust
    _vA.set(_localPos.x, surfaceLocalY + 0.06, _localPos.z);
    this.bedPivot.localToWorld(_vA);
    worldPos.copy(_vA);

    if (volumeM3 > 0.0001) {
      this.depositLocalSoil(_localPos.x, _localPos.z, volumeM3);
    }
    return true;
  }

  public isInsideBed(worldPos: THREE.Vector3): boolean {
    return this.tryCatchFallingSoil(worldPos, 0);
  }

  public getDumpTailWorldPos(out: THREE.Vector3): THREE.Vector3 {
    this.tailDumpAnchor.getWorldPosition(out);
    return out;
  }

  /**
   * Exact 3D solid-part collision check for excavator arm/bucket/stick vs Dump Truck.
   * Models cab, chassis/wheels, and hollow open-top dump bed (floor, side walls, headboard,
   * canopy, tailgate) so dirt can still be poured cleanly from above the bed.
   */
  public pointHitsTruck(worldPos: THREE.Vector3, pad: number): boolean {
    const dx = worldPos.x - this.group.position.x;
    const dz = worldPos.z - this.group.position.z;
    if (dx * dx + dz * dz > 72) return false;

    this.group.updateWorldMatrix(true, false);
    _localPos.copy(worldPos);
    this.group.worldToLocal(_localPos);

    // 1. Chassis frame, bumpers & 10 wheels
    if (
      Math.abs(_localPos.x) < 1.50 + pad &&
      _localPos.z > -4.08 - pad &&
      _localPos.z < 4.38 + pad &&
      _localPos.y > -0.15 &&
      _localPos.y < 1.36 + pad
    ) {
      return true;
    }

    // 2. Front Cab, Grille, Mirrors & Exhaust
    if (
      Math.abs(_localPos.x) < 1.36 + pad &&
      _localPos.z > 1.60 - pad &&
      _localPos.z < 4.04 + pad &&
      _localPos.y >= 1.08 - pad &&
      _localPos.y < 3.20 + pad
    ) {
      return true;
    }

    // 3. Articulated Hollow Steel Dump Bed (checked in bedPivot space so tilt is exact)
    this.bedPivot.updateWorldMatrix(true, false);
    _localPos.copy(worldPos);
    this.bedPivot.worldToLocal(_localPos);

    // Bed floor
    if (
      Math.abs(_localPos.x) < 1.50 + pad &&
      _localPos.z > -0.22 - pad &&
      _localPos.z < 4.92 + pad &&
      _localPos.y > -0.14 - pad &&
      _localPos.y < 0.22 + pad
    ) {
      return true;
    }

    // Left & right ribbed side walls (hollow cargo trough in between)
    if (
      Math.abs(_localPos.x) > 1.28 - pad &&
      Math.abs(_localPos.x) < 1.54 + pad &&
      _localPos.z > -0.22 - pad &&
      _localPos.z < 4.92 + pad &&
      _localPos.y >= -0.05 &&
      _localPos.y < 1.28 + pad
    ) {
      return true;
    }

    // Front headboard
    if (
      Math.abs(_localPos.x) < 1.50 + pad &&
      _localPos.z > 4.68 - pad &&
      _localPos.z < 4.98 + pad &&
      _localPos.y >= 0 &&
      _localPos.y < 1.58 + pad
    ) {
      return true;
    }

    // Cab protective canopy overhang
    if (
      Math.abs(_localPos.x) < 1.50 + pad &&
      _localPos.z > 4.68 - pad &&
      _localPos.z < 6.08 + pad &&
      _localPos.y > 1.58 - pad &&
      _localPos.y < 1.94 + pad
    ) {
      return true;
    }

    // Rear tailgate lip
    if (
      Math.abs(_localPos.x) < 1.40 + pad &&
      _localPos.z > -0.24 - pad &&
      _localPos.z < 0.04 + pad &&
      _localPos.y >= 0 &&
      _localPos.y < 0.78 + pad
    ) {
      return true;
    }

    return false;
  }

  public updateVisuals(
    dt: number,
    speed: number,
    steerAngle: number,
    bedTiltRad: number,
    isBraking: boolean,
    elapsedSec: number,
  ): void {
    // Rotate 10 wheels only when moving
    if (Math.abs(speed) > 0.002) {
      this.wheelSpinAngle += (speed * dt) / 0.66;
      for (let i = 0; i < this.rollingWheels.length; i++) {
        this.rollingWheels[i].rotation.x = this.wheelSpinAngle;
      }
    }

    // Steer front wheels + driver steering wheel + head look only when changed
    if (Math.abs(steerAngle - this.lastSteerAngle) > 0.0005) {
      this.lastSteerAngle = steerAngle;
      this.frontLeftSteer.rotation.y = steerAngle;
      this.frontRightSteer.rotation.y = steerAngle;
      this.steeringWheel.rotation.z = -steerAngle * 2.4;
      this.driverHead.rotation.y = steerAngle * 0.38;
    }

    // Hydraulic dump bed tilt & telescoping hoist cylinder aim only when bed tilt changes
    if (Math.abs(bedTiltRad - this.lastBedTilt) > 0.0002) {
      this.lastBedTilt = bedTiltRad;
      this.bedPivot.rotation.x = -bedTiltRad;
      this.group.updateMatrixWorld(true);
      this.hoistBarrel.getWorldPosition(_vA);
      this.hoistTarget.getWorldPosition(_vB);
      this.hoistBarrel.lookAt(_vB);
      this.hoistRod.position.copy(this.hoistTarget.position);
      this.hoistRod.position.applyMatrix4(this.bedPivot.matrix);
      this.hoistRod.lookAt(_vA);
    }

    // Beacon & brake lights
    const bMat = this.beaconMesh.material as THREE.MeshStandardMaterial;
    bMat.emissiveIntensity =
      Math.abs(speed) > 0.2 || bedTiltRad > 0.04
        ? 0.9 + Math.max(0, Math.sin(elapsedSec * 9.0)) * 2.4
        : 0.35 + Math.max(0, Math.sin(elapsedSec * 4.5)) * 1.1;

    this.brakeLightMat.emissiveIntensity = isBraking ? 2.6 : 0.75;
  }

  public applyVisualDamage(worldHitPos: THREE.Vector3, severity = 0.9): void {
    this.damageRig.applyHit(worldHitPos, severity);
  }

  public resetVisualDamage(): void {
    this.damageRig.reset();
  }

  public dispose(): void {
    this.damageRig.dispose();
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}

// =============================================================================
// ADDITIONAL PROJECT VEHICLES (Service Truck, Wheel Loader, Roller, 4x4 Pickup)
// =============================================================================

const PATROL_LOOP_POINTS: [number, number][] = [
  [-35.5, 6],
  [-25, 29],
  [-4, 34],
  [22, 32],
  [34.5, 19.5],
  [36, 2],
  [27, -26],
  [0, -33],
  [-26, -29],
  [-35.5, -14],
];

export class ProjectFleetManager {
  public readonly group = new THREE.Group();

  private readonly patrolTruck = new THREE.Group();
  private readonly patrolWheels: THREE.Group[] = [];
  private readonly patrolFrontSteer: THREE.Group[] = [];
  private readonly patrolDriverHead: THREE.Group;
  private readonly patrolSteerWheel: THREE.Group;
  private readonly patrolBeaconMat: THREE.MeshStandardMaterial;

  private readonly compactor = new THREE.Group();
  private readonly compactorDrum = new THREE.Group();
  private readonly compactorRearWheels: THREE.Group[] = [];

  private readonly wheelLoader = new THREE.Group();
  private readonly pickupTruck = new THREE.Group();

  private readonly damageRigs: VehicleDamageRig[] = [];

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];

  private patrolWaypointIdx = 1;
  private patrolX = -35.5;
  private patrolZ = 6;
  private patrolYaw = 0.42;
  private patrolWheelAngle = 0;
  private patrolSpeedFactor = 1;

  private compactorPhase = 0;
  private compactorDir = 1;
  private compactorX = 27.5;
  private compactorZ = 16.5;
  private compReverseCooldown = 0;

  private readonly colliders: FleetVehicleCollider[] = [
    { id: 'patrol', x: -35.5, z: 6, yaw: 0.42, halfW: 1.40, minL: -3.72, maxL: 3.45, maxY: 2.95 },
    { id: 'compactor', x: 27.5, z: 16.5, yaw: 0.12, halfW: 1.18, minL: -2.40, maxL: 2.42, maxY: 3.10 },
    { id: 'loader', x: -29.0, z: -14.5, yaw: -0.52, halfW: 1.42, minL: -2.22, maxL: 3.84, maxY: 3.30 },
    { id: 'pickup', x: -18.5, z: -8.5, yaw: 0.72, halfW: 1.08, minL: -2.62, maxL: 2.50, maxY: 1.92 },
  ];

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    // 1. Patrol Water & Fuel Service Tanker Truck (Cruising quarry perimeter haul road)
    const tanker = this.buildServiceTankerTruck(materials);
    this.patrolDriverHead = tanker.driverHead;
    this.patrolSteerWheel = tanker.steerWheel;
    this.patrolBeaconMat = tanker.beaconMat;
    this.group.add(this.patrolTruck);
    this.snapVehicleToTerrain(this.patrolTruck, this.patrolX, this.patrolZ, this.patrolYaw, terrain);
    this.damageRigs.push(
      new VehicleDamageRig(this.patrolTruck, {
        halfWidth: 1.32,
        frontZ: 3.45,
        rearZ: -3.65,
        sideY: 1.42,
        sideZ: -0.25,
        sideLength: 5.2,
        bumperFrontY: 0.74,
        bumperRearY: 0.78,
        frontBumperMesh: tanker.frontBumper,
        rearBumperMesh: tanker.rearBumper,
      }),
    );

    // 2. Vibratory Compactor Roller (Oscillating near East Grading Strip)
    this.buildCompactorRoller(materials);
    this.group.add(this.compactor);
    this.snapVehicleToTerrain(this.compactor, this.compactorX, this.compactorZ, 0.12, terrain);
    this.damageRigs.push(
      new VehicleDamageRig(this.compactor, {
        halfWidth: 1.06,
        frontZ: 2.38,
        rearZ: -2.35,
        sideY: 1.28,
        sideZ: -0.45,
        sideLength: 3.2,
        bumperFrontY: 0.68,
        bumperRearY: 0.92,
      }),
    );

    // 3. Heavy Wheel Loader (At NW Stockpile Dump Pad)
    this.buildWheelLoader(materials);
    this.group.add(this.wheelLoader);
    this.snapVehicleToTerrain(this.wheelLoader, -29.0, -14.5, -0.52, terrain);
    this.damageRigs.push(
      new VehicleDamageRig(this.wheelLoader, {
        halfWidth: 1.15,
        frontZ: 3.45,
        rearZ: -2.18,
        sideY: 1.38,
        sideZ: 0.1,
        sideLength: 3.8,
        bumperFrontY: 0.95,
        bumperRearY: 0.95,
      }),
    );

    // 4. Site Supervisor 4x4 Double-Cab Pickup (Parked near Site Office)
    const pickupBumpers = this.buildProjectPickup(materials);
    this.group.add(this.pickupTruck);
    this.snapVehicleToTerrain(this.pickupTruck, -18.5, -8.5, 0.72, terrain);
    this.damageRigs.push(
      new VehicleDamageRig(this.pickupTruck, {
        halfWidth: 0.96,
        frontZ: 2.46,
        rearZ: -2.56,
        sideY: 0.88,
        sideZ: -0.1,
        sideLength: 3.6,
        bumperFrontY: 0.64,
        bumperRearY: 0.56,
        frontBumperMesh: pickupBumpers.frontBumper,
        rearBumperMesh: pickupBumpers.rearBumper,
      }),
    );
  }

  private buildServiceTankerTruck(materials: MaterialLibrary) {
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      metalness: 0.18,
      roughness: 0.34,
      clearcoat: 0.58,
    });
    const tankMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      metalness: 0.28,
      roughness: 0.28,
      clearcoat: 0.68,
    });
    const beaconMat = materials.beaconAmber.clone();
    this.ownMaterials.push(paintMat, tankMat, beaconMat);

    // Twin chassis frame rails + front bumper
    const railGeo = new THREE.BoxGeometry(0.18, 0.28, 7.15);
    const frontBumperGeo = new THREE.BoxGeometry(2.38, 0.34, 0.30);
    const rearBumperGeo = new THREE.BoxGeometry(2.32, 0.24, 0.18);

    // Sculpted beveled Forward-Control Cab Base + Roof Fairing
    const tCabShape = new THREE.Shape();
    tCabShape.moveTo(-0.92, 0.0);
    tCabShape.lineTo(0.88, 0.0);
    tCabShape.lineTo(1.00, 0.22);
    tCabShape.lineTo(0.94, 0.72);
    tCabShape.quadraticCurveTo(0.86, 0.88, 0.66, 0.90);
    tCabShape.lineTo(-0.92, 0.90);
    tCabShape.closePath();
    const cabBaseGeo = extrudeCenteredX(tCabShape, 2.26, 0.035, 0.035);

    const cabBackGeo = new THREE.BoxGeometry(2.24, 0.98, 0.20);
    const tRoofShape = new THREE.Shape();
    tRoofShape.moveTo(-0.90, 0.0);
    tRoofShape.lineTo(0.68, 0.0);
    tRoofShape.quadraticCurveTo(0.74, 0.14, 0.54, 0.20);
    tRoofShape.lineTo(-0.88, 0.18);
    tRoofShape.closePath();
    const cabRoofGeo = extrudeCenteredX(tRoofShape, 2.22, 0.025, 0.025);

    const pillarGeo = new THREE.BoxGeometry(0.11, 0.92, 0.14);
    const grilleGeo = new THREE.BoxGeometry(1.56, 0.50, 0.08);
    const glassGeo = new THREE.PlaneGeometry(1.96, 0.80);
    const sideWinGeo = new THREE.PlaneGeometry(1.05, 0.70);
    const stripeLiveryGeo = new THREE.BoxGeometry(2.30, 0.14, 1.82);
    const fenderArchGeo = new THREE.BoxGeometry(0.46, 0.07, 1.24);
    const rearFenderGeo = new THREE.BoxGeometry(0.68, 0.07, 2.75);
    const hlGeo = new THREE.BoxGeometry(0.28, 0.14, 0.06);
    const beaconGeo = new THREE.CylinderGeometry(0.08, 0.095, 0.14, 12);

    // Elliptical Water Tanker Vessel + Domed End-Caps + Saddles + Top Catwalk & Manways
    const tankCylGeo = new THREE.CylinderGeometry(0.96, 0.96, 4.05, 22);
    tankCylGeo.rotateX(Math.PI / 2);
    const tankDomeGeo = new THREE.SphereGeometry(0.96, 18, 12);
    const saddleGeo = new THREE.BoxGeometry(1.75, 0.36, 0.22);
    const manwayGeo = new THREE.CylinderGeometry(0.32, 0.34, 0.14, 14);
    const catwalkGeo = new THREE.BoxGeometry(0.68, 0.05, 3.65);
    const guardrailGeo = new THREE.CylinderGeometry(0.02, 0.02, 3.65, 8);
    guardrailGeo.rotateX(Math.PI / 2);
    const ladderRailGeo = new THREE.CylinderGeometry(0.022, 0.022, 1.90, 8);
    const lockerBoxGeo = new THREE.BoxGeometry(0.46, 0.56, 1.35);
    const sprayBarGeo = new THREE.CylinderGeometry(0.055, 0.055, 2.25, 10);
    sprayBarGeo.rotateZ(Math.PI / 2);
    const nozzleGeo = new THREE.ConeGeometry(0.04, 0.09, 6);
    const tailLightGeo = new THREE.BoxGeometry(0.28, 0.14, 0.06);

    this.ownGeometries.push(
      railGeo,
      frontBumperGeo,
      rearBumperGeo,
      cabBaseGeo,
      cabBackGeo,
      cabRoofGeo,
      pillarGeo,
      grilleGeo,
      glassGeo,
      sideWinGeo,
      stripeLiveryGeo,
      fenderArchGeo,
      rearFenderGeo,
      hlGeo,
      beaconGeo,
      tankCylGeo,
      tankDomeGeo,
      saddleGeo,
      manwayGeo,
      catwalkGeo,
      guardrailGeo,
      ladderRailGeo,
      lockerBoxGeo,
      sprayBarGeo,
      nozzleGeo,
      tailLightGeo,
    );

    [-0.50, 0.50].forEach((rx) => {
      const rail = new THREE.Mesh(railGeo, materials.darkChassis);
      rail.position.set(rx, 0.80, -0.08);
      rail.castShadow = true;
      this.patrolTruck.add(rail);
    });

    const fBumper = new THREE.Mesh(frontBumperGeo, materials.darkChassis);
    fBumper.position.set(0, 0.72, 3.38);
    fBumper.castShadow = true;
    const rBumper = new THREE.Mesh(rearBumperGeo, materials.hazardStripe);
    rBumper.position.set(0, 0.78, -3.56);
    this.patrolTruck.add(fBumper, rBumper);

    [-0.90, 0.90].forEach((bx) => {
      const tl = new THREE.Mesh(tailLightGeo, materials.brakeLightEmissive);
      tl.position.set(bx, 0.80, -3.66);
      this.patrolTruck.add(tl);
    });

    // 6 Contoured Wheels + Fenders
    [
      [-1.08, 2.45, true, false],
      [1.08, 2.45, true, false],
      [-1.04, -0.75, false, true],
      [1.04, -0.75, false, true],
      [-1.04, -2.25, false, true],
      [1.04, -2.25, false, true],
    ].forEach(([tx, tz, isFront, isDual]) => {
      const steer = new THREE.Group();
      steer.position.set(tx as number, 0.56, tz as number);
      const wheel = createHeavyWheelAssembly(
        materials,
        0.56,
        0.34,
        isDual as boolean,
        this.ownGeometries,
      );
      steer.add(wheel);
      this.patrolTruck.add(steer);
      this.patrolWheels.push(wheel);
      if (isFront) this.patrolFrontSteer.push(steer);
    });

    [-1.06, 1.06].forEach((fx) => {
      const fArch = new THREE.Mesh(fenderArchGeo, materials.darkChassis);
      fArch.position.set(fx, 1.15, 2.45);
      const rArch = new THREE.Mesh(rearFenderGeo, materials.darkChassis);
      rArch.position.set(fx, 1.24, -1.50);
      this.patrolTruck.add(fArch, rArch);
    });

    // Sculpted Glazed Cab with Livery Band, Grille, Mirrors & Driver
    const cab = new THREE.Group();
    cab.position.set(0, 0.94, 2.38);
    this.patrolTruck.add(cab);

    const cBase = new THREE.Mesh(cabBaseGeo, paintMat);
    cBase.castShadow = true;
    const cBack = new THREE.Mesh(cabBackGeo, paintMat);
    cBack.position.set(0, 1.32, -0.82);
    const cRoof = new THREE.Mesh(cabRoofGeo, paintMat);
    cRoof.position.set(0, 1.76, 0.0);
    cRoof.castShadow = true;
    const livery = new THREE.Mesh(stripeLiveryGeo, tankMat);
    livery.position.set(0, 0.52, -0.02);
    cab.add(cBase, cBack, cRoof, livery);

    [
      [-1.04, 0.72, -0.14],
      [1.04, 0.72, -0.14],
      [-1.04, -0.74, 0.0],
      [1.04, -0.74, 0.0],
    ].forEach(([px, pz, tilt]) => {
      const p = new THREE.Mesh(pillarGeo, materials.darkChassis);
      p.position.set(px, 1.34, pz);
      p.rotation.x = tilt;
      cab.add(p);
    });

    const wind = new THREE.Mesh(glassGeo, materials.cabGlass);
    wind.position.set(0, 1.34, 0.75);
    wind.rotation.x = -0.14;
    wind.renderOrder = 2;
    cab.add(wind);

    [-1.10, 1.10].forEach((sx) => {
      const sw = new THREE.Mesh(sideWinGeo, materials.cabGlass);
      sw.position.set(sx, 1.34, 0.0);
      sw.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      sw.renderOrder = 2;
      cab.add(sw);
    });

    const grille = new THREE.Mesh(grilleGeo, materials.darkChassis);
    grille.position.set(0, 0.44, 0.97);
    cab.add(grille);

    [-0.82, 0.82].forEach((hx) => {
      const hl = new THREE.Mesh(hlGeo, materials.workLightEmissive);
      hl.position.set(hx, 0.34, 0.99);
      const mirGeo = new THREE.BoxGeometry(0.10, 0.28, 0.06);
      this.ownGeometries.push(mirGeo);
      const mir = new THREE.Mesh(mirGeo, materials.darkChassis);
      mir.position.set(hx * 1.48, 1.36, 0.72);
      cab.add(hl, mir);
    });

    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0, 2.02, 0.05);
    cab.add(beacon);

    const driver = buildSeatDriver(materials, this.ownGeometries, 'yellow');
    driver.group.position.set(0.45, 0.80, -0.18);
    cab.add(driver.group);

    // Elliptical Blue Water Tank with Domed Bulkheads, Saddles, Catwalk, Ladder & Hose Locker
    const tankCenterZ = -1.25;
    const tankCenterY = 1.78;
    const tank = new THREE.Mesh(tankCylGeo, tankMat);
    tank.scale.set(1.14, 0.86, 1.0);
    tank.position.set(0, tankCenterY, tankCenterZ);
    tank.castShadow = true;
    this.patrolTruck.add(tank);

    [-2.02, 2.02].forEach((dz) => {
      const dome = new THREE.Mesh(tankDomeGeo, tankMat);
      dome.scale.set(1.14, 0.86, 0.42);
      dome.position.set(0, tankCenterY, tankCenterZ + dz);
      dome.castShadow = true;
      this.patrolTruck.add(dome);
    });

    [-2.6, -1.65, -0.75, 0.15].forEach((sz) => {
      const saddle = new THREE.Mesh(saddleGeo, materials.darkChassis);
      saddle.position.set(0, 1.02, sz);
      this.patrolTruck.add(saddle);
    });

    [-0.35, -2.05].forEach((mz) => {
      const manway = new THREE.Mesh(manwayGeo, materials.gunmetalSteel);
      manway.position.set(0, 2.66, mz);
      this.patrolTruck.add(manway);
    });

    const catwalk = new THREE.Mesh(catwalkGeo, materials.treadPlate);
    catwalk.position.set(0.32, 2.64, tankCenterZ);
    this.patrolTruck.add(catwalk);

    [-0.02, 0.66].forEach((rx) => {
      const gr = new THREE.Mesh(guardrailGeo, materials.yellowAccent);
      gr.position.set(rx, 2.90, tankCenterZ);
      this.patrolTruck.add(gr);
    });

    [-0.18, 0.18].forEach((lx) => {
      const lRail = new THREE.Mesh(ladderRailGeo, materials.chromeRod);
      lRail.position.set(lx, 1.72, -3.50);
      this.patrolTruck.add(lRail);
    });

    const locker = new THREE.Mesh(lockerBoxGeo, materials.gunmetalSteel);
    locker.position.set(0.95, 0.84, 0.45);
    locker.castShadow = true;
    this.patrolTruck.add(locker);

    const sprayBar = new THREE.Mesh(sprayBarGeo, materials.chromeRod);
    sprayBar.position.set(0, 0.76, -3.62);
    this.patrolTruck.add(sprayBar);

    for (let n = -2; n <= 2; n++) {
      const noz = new THREE.Mesh(nozzleGeo, materials.brassFitting);
      noz.position.set(n * 0.46, 0.70, -3.68);
      noz.rotation.x = Math.PI * 0.68;
      this.patrolTruck.add(noz);
    }

    return {
      driverHead: driver.head,
      steerWheel: driver.steeringWheel,
      beaconMat,
      frontBumper: fBumper,
      rearBumper: rBumper,
    };
  }

  private buildCompactorRoller(materials: MaterialLibrary): void {
    // 1. Sculpted Sloped Rear Engine Hood (ExtrudeGeometry) + Radiator Grille + Dual Rear Fenders
    const hoodShape = new THREE.Shape();
    hoodShape.moveTo(-1.12, 0.0);
    hoodShape.lineTo(1.12, 0.0);
    hoodShape.lineTo(1.12, 1.06);
    hoodShape.lineTo(-0.35, 1.06);
    hoodShape.quadraticCurveTo(-1.02, 0.98, -1.16, 0.56);
    hoodShape.lineTo(-1.12, 0.0);
    const rearBodyGeo = extrudeCenteredX(hoodShape, 1.76, 0.04, 0.04);

    // Sculpted front yoke side-plate forks
    const yokeArmShape = new THREE.Shape();
    yokeArmShape.moveTo(-0.72, 0.24);
    yokeArmShape.lineTo(0.28, 0.24);
    yokeArmShape.lineTo(0.82, -0.24);
    yokeArmShape.lineTo(0.82, -0.46);
    yokeArmShape.lineTo(0.32, -0.46);
    yokeArmShape.lineTo(-0.18, -0.02);
    yokeArmShape.lineTo(-0.72, -0.02);
    yokeArmShape.closePath();
    const yokeArmGeo = extrudeCenteredX(yokeArmShape, 0.14, 0.015, 0.015);
    const yokeCrossGeo = new THREE.BoxGeometry(2.14, 0.26, 0.38);

    // Chamfered Heavy Steel Vibratory Drum via LatheGeometry
    const drumProfile: THREE.Vector2[] = [
      new THREE.Vector2(0.0, -0.96),
      new THREE.Vector2(0.62, -0.96),
      new THREE.Vector2(0.68, -0.88),
      new THREE.Vector2(0.68, 0.88),
      new THREE.Vector2(0.62, 0.96),
      new THREE.Vector2(0.0, 0.96),
    ];
    const drumGeo = new THREE.LatheGeometry(drumProfile, 24);
    drumGeo.rotateZ(Math.PI / 2);
    const drumHubGeo = new THREE.CylinderGeometry(0.28, 0.28, 2.04, 14);
    drumHubGeo.rotateZ(Math.PI / 2);
    const scraperGeo = new THREE.BoxGeometry(1.96, 0.10, 0.08);

    // Curved rear fenders + articulated joint + steering cylinders + ROPS cab
    const rFenderGeo = new THREE.BoxGeometry(0.56, 0.08, 1.38);
    const hitchGeo = new THREE.BoxGeometry(0.68, 0.44, 0.72);
    const steerCylGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.75, 8);
    steerCylGeo.rotateX(Math.PI / 2);
    const louverGeo = new THREE.BoxGeometry(1.36, 0.56, 0.06);
    const exhaustGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.86, 10);
    const cabGlassGeo = new THREE.BoxGeometry(1.36, 1.24, 1.32);
    const pillarGeo = new THREE.BoxGeometry(0.09, 1.28, 0.09);
    const roofGeo = new THREE.BoxGeometry(1.58, 0.14, 1.62);
    const stripeGeo = new THREE.BoxGeometry(1.76, 0.22, 0.08);
    const beaconGeo = new THREE.CylinderGeometry(0.075, 0.09, 0.14, 10);
    const lampGeo = new THREE.BoxGeometry(0.16, 0.10, 0.05);

    this.ownGeometries.push(
      rearBodyGeo,
      yokeArmGeo,
      yokeCrossGeo,
      drumGeo,
      drumHubGeo,
      scraperGeo,
      rFenderGeo,
      hitchGeo,
      steerCylGeo,
      louverGeo,
      exhaustGeo,
      cabGlassGeo,
      pillarGeo,
      roofGeo,
      stripeGeo,
      beaconGeo,
      lampGeo,
    );

    const rearBody = new THREE.Mesh(rearBodyGeo, materials.yellowPaint);
    rearBody.position.set(0, 0.64, -1.16);
    rearBody.castShadow = true;
    this.compactor.add(rearBody);

    const rearLouvers = new THREE.Mesh(louverGeo, materials.louverPanel);
    rearLouvers.position.set(0, 1.06, -2.30);
    const rearStripe = new THREE.Mesh(stripeGeo, materials.hazardStripe);
    rearStripe.position.set(0, 0.76, -2.30);
    const exhaust = new THREE.Mesh(exhaustGeo, materials.darkChassis);
    exhaust.position.set(-0.42, 2.02, -1.68);
    this.compactor.add(rearLouvers, rearStripe, exhaust);

    // Central articulated frame hinge & twin steering cylinders
    const hitch = new THREE.Mesh(hitchGeo, materials.darkChassis);
    hitch.position.set(0, 0.88, 0.12);
    this.compactor.add(hitch);
    [-0.44, 0.44].forEach((cx) => {
      const sc = new THREE.Mesh(steerCylGeo, materials.chromeRod);
      sc.position.set(cx, 0.88, 0.14);
      sc.rotation.y = -cx * 0.22;
      this.compactor.add(sc);
    });

    // Rear heavy lugged tires + fenders
    [-0.92, 0.92].forEach((tx) => {
      const w = createHeavyWheelAssembly(materials, 0.64, 0.44, false, this.ownGeometries);
      w.position.set(tx, 0.64, -1.35);
      this.compactor.add(w);
      this.compactorRearWheels.push(w);

      const rf = new THREE.Mesh(rFenderGeo, materials.yellowPaint);
      rf.position.set(tx, 1.38, -1.35);
      this.compactor.add(rf);
    });

    // Sculpted Front Drum Yoke + Chamfered Steel Drum + Scraper Blades
    [-1.04, 1.04].forEach((yx) => {
      const arm = new THREE.Mesh(yokeArmGeo, materials.darkChassis);
      arm.position.set(yx, 1.05, 1.00);
      arm.castShadow = true;
      this.compactor.add(arm);
    });
    const yokeCross = new THREE.Mesh(yokeCrossGeo, materials.darkChassis);
    yokeCross.position.set(0, 1.18, 0.56);
    this.compactor.add(yokeCross);

    [1.02, 2.34].forEach((sz) => {
      const scraper = new THREE.Mesh(scraperGeo, materials.gunmetalSteel);
      scraper.position.set(0, 0.96, sz);
      this.compactor.add(scraper);
    });

    const drum = new THREE.Mesh(drumGeo, materials.gunmetalSteel);
    drum.castShadow = true;
    const drumHub = new THREE.Mesh(drumHubGeo, materials.yellowAccent);
    this.compactorDrum.position.set(0, 0.68, 1.68);
    this.compactorDrum.add(drum, drumHub);
    this.compactor.add(this.compactorDrum);

    // Framed ROPS/FOPS Glazed Operator Cab + Roof Worklights & Driver
    const cabFrame = new THREE.Mesh(cabGlassGeo, materials.cabGlass);
    cabFrame.position.set(0, 2.28, -0.56);
    cabFrame.renderOrder = 2;
    const roof = new THREE.Mesh(roofGeo, materials.darkChassis);
    roof.position.set(0, 2.98, -0.54);
    roof.castShadow = true;
    this.compactor.add(cabFrame, roof);

    [
      [-0.68, 0.10],
      [0.68, 0.10],
      [-0.68, -1.22],
      [0.68, -1.22],
    ].forEach(([px, pz]) => {
      const p = new THREE.Mesh(pillarGeo, materials.darkChassis);
      p.position.set(px, 2.28, pz);
      this.compactor.add(p);
    });

    [-0.52, 0.52].forEach((lx) => {
      const lamp = new THREE.Mesh(lampGeo, materials.workLightEmissive);
      lamp.position.set(lx, 2.98, 0.28);
      this.compactor.add(lamp);
    });

    const beacon = new THREE.Mesh(beaconGeo, materials.beaconAmber);
    beacon.position.set(0, 3.12, -0.54);
    this.compactor.add(beacon);

    const driver = buildSeatDriver(materials, this.ownGeometries, 'white');
    driver.group.position.set(0, 1.64, -0.66);
    this.compactor.add(driver.group);
  }

  private buildWheelLoader(materials: MaterialLibrary): void {
    // 1. Sculpted Sloped Rear Engine Hood & Cast Counterweight (ExtrudeGeometry)
    const rearBodyShape = new THREE.Shape();
    rearBodyShape.moveTo(-2.12, 0.62);
    rearBodyShape.lineTo(-0.20, 0.62);
    rearBodyShape.lineTo(-0.20, 1.90);
    rearBodyShape.lineTo(-1.45, 1.90);
    rearBodyShape.quadraticCurveTo(-2.02, 1.82, -2.14, 1.32);
    rearBodyShape.closePath();
    const rearBodyGeo = extrudeCenteredX(rearBodyShape, 2.02, 0.04, 0.04);

    // Articulated Front Axle Frame + Center Steering Joint + Towers
    const frontFrameGeo = new THREE.BoxGeometry(1.56, 0.52, 1.95);
    const towerGeo = new THREE.BoxGeometry(0.24, 1.28, 0.72);
    const hitchGeo = new THREE.BoxGeometry(0.76, 0.54, 0.68);
    const steerCylGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.90, 8);
    steerCylGeo.rotateX(Math.PI / 2);

    // 4 Sculpted Curved Wheel Fenders + Boarding Ladder + Exhaust + Rear Grille
    const fenderGeo = new THREE.BoxGeometry(0.60, 0.08, 1.56);
    const exhaustGeo = new THREE.CylinderGeometry(0.065, 0.075, 0.95, 10);
    const rearGrilleGeo = new THREE.BoxGeometry(1.62, 0.68, 0.06);
    const brakeGeo = new THREE.BoxGeometry(0.24, 0.12, 0.06);

    // Framed Glazed ROPS Cab + Roof Lights + Beacon
    const cabGlassGeo = new THREE.BoxGeometry(1.52, 1.36, 1.56);
    const pillarGeo = new THREE.BoxGeometry(0.11, 1.40, 0.11);
    const cabRoofGeo = new THREE.BoxGeometry(1.74, 0.16, 1.78);
    const beaconGeo = new THREE.CylinderGeometry(0.08, 0.095, 0.15, 12);
    const lampGeo = new THREE.BoxGeometry(0.20, 0.12, 0.06);

    // Sculpted Curved Z-Bar Loader Lift Arms (ExtrudeGeometry) + Hydraulic Cylinders + Bellcrank
    const liftArmShape = new THREE.Shape();
    liftArmShape.moveTo(0.0, 0.14);
    liftArmShape.quadraticCurveTo(1.25, 0.24, 2.28, -0.52);
    liftArmShape.lineTo(2.14, -0.74);
    liftArmShape.quadraticCurveTo(1.15, -0.02, 0.0, -0.14);
    liftArmShape.closePath();
    const liftArmGeo = extrudeCenteredX(liftArmShape, 0.18, 0.018, 0.018);

    const cylBarrelGeo = new THREE.CylinderGeometry(0.075, 0.075, 1.25, 10);
    cylBarrelGeo.rotateX(Math.PI / 2);
    const cylRodGeo = new THREE.CylinderGeometry(0.048, 0.048, 1.05, 10);
    cylRodGeo.rotateX(Math.PI / 2);
    const crossTubeGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.65, 10);
    crossTubeGeo.rotateZ(Math.PI / 2);
    const bellcrankGeo = new THREE.BoxGeometry(0.16, 0.88, 0.26);
    const tiltLinkGeo = new THREE.BoxGeometry(0.10, 0.12, 1.10);

    // Realistic Curved Quarry Rock Scoop Bucket (ExtrudeGeometry) + Cheek Plates + 7 Forged Teeth
    const scoopShape = new THREE.Shape();
    scoopShape.moveTo(-0.34, 0.56);
    scoopShape.lineTo(0.06, 0.64);
    scoopShape.lineTo(-0.18, 0.34);
    scoopShape.quadraticCurveTo(-0.28, -0.12, 0.02, -0.34);
    scoopShape.lineTo(0.76, -0.38);
    scoopShape.lineTo(0.76, -0.49);
    scoopShape.lineTo(-0.08, -0.49);
    scoopShape.quadraticCurveTo(-0.46, -0.32, -0.46, 0.18);
    scoopShape.closePath();
    const scoopBowlGeo = extrudeCenteredX(scoopShape, 2.66, 0.016, 0.016);
    const cheekGeo = new THREE.BoxGeometry(0.06, 0.86, 0.96);
    const toothGeo = new THREE.ConeGeometry(0.055, 0.26, 4);
    toothGeo.rotateY(Math.PI / 4);
    toothGeo.rotateX(Math.PI / 2);
    const dirtPileGeo = new THREE.DodecahedronGeometry(0.78, 1);

    this.ownGeometries.push(
      rearBodyGeo,
      frontFrameGeo,
      towerGeo,
      hitchGeo,
      steerCylGeo,
      fenderGeo,
      exhaustGeo,
      rearGrilleGeo,
      brakeGeo,
      cabGlassGeo,
      pillarGeo,
      cabRoofGeo,
      beaconGeo,
      lampGeo,
      liftArmGeo,
      cylBarrelGeo,
      cylRodGeo,
      crossTubeGeo,
      bellcrankGeo,
      tiltLinkGeo,
      scoopBowlGeo,
      cheekGeo,
      toothGeo,
      dirtPileGeo,
    );

    const rearBody = new THREE.Mesh(rearBodyGeo, materials.yellowPaint);
    rearBody.castShadow = true;
    rearBody.receiveShadow = true;
    this.wheelLoader.add(rearBody);

    const rearGrille = new THREE.Mesh(rearGrilleGeo, materials.louverPanel);
    rearGrille.position.set(0, 1.32, -2.14);
    const exhaust = new THREE.Mesh(exhaustGeo, materials.darkChassis);
    exhaust.position.set(-0.48, 2.28, -1.48);
    this.wheelLoader.add(rearGrille, exhaust);

    [-0.78, 0.78].forEach((bx) => {
      const bl = new THREE.Mesh(brakeGeo, materials.brakeLightEmissive);
      bl.position.set(bx, 0.82, -2.15);
      this.wheelLoader.add(bl);
    });

    const frontFrame = new THREE.Mesh(frontFrameGeo, materials.darkChassis);
    frontFrame.position.set(0, 0.88, 1.05);
    frontFrame.castShadow = true;
    const hitch = new THREE.Mesh(hitchGeo, materials.darkChassis);
    hitch.position.set(0, 0.96, 0.0);
    this.wheelLoader.add(frontFrame, hitch);

    [-0.52, 0.52].forEach((cx) => {
      const sc = new THREE.Mesh(steerCylGeo, materials.chromeRod);
      sc.position.set(cx, 0.96, 0.05);
      this.wheelLoader.add(sc);
    });

    [-0.78, 0.78].forEach((tx) => {
      const tower = new THREE.Mesh(towerGeo, materials.yellowPaint);
      tower.position.set(tx, 1.68, 0.96);
      tower.castShadow = true;
      this.wheelLoader.add(tower);
    });

    // 4 Giant Off-road Tires + Curved Fenders
    [
      [-1.12, 1.35],
      [1.12, 1.35],
      [-1.12, -1.45],
      [1.12, -1.45],
    ].forEach(([tx, tz]) => {
      const w = createHeavyWheelAssembly(materials, 0.72, 0.52, false, this.ownGeometries);
      w.position.set(tx, 0.72, tz);
      this.wheelLoader.add(w);

      const f = new THREE.Mesh(fenderGeo, materials.darkChassis);
      f.position.set(tx, 1.54, tz);
      this.wheelLoader.add(f);
    });

    // Framed Glazed Operator Cab + Roof Lamps + Beacon + Driver
    const cabGlass = new THREE.Mesh(cabGlassGeo, materials.cabGlass);
    cabGlass.position.set(0, 2.48, 0.10);
    cabGlass.renderOrder = 2;
    const cabRoof = new THREE.Mesh(cabRoofGeo, materials.darkChassis);
    cabRoof.position.set(0, 3.20, 0.10);
    cabRoof.castShadow = true;
    this.wheelLoader.add(cabGlass, cabRoof);

    [
      [-0.76, 0.88],
      [0.76, 0.88],
      [-0.76, -0.68],
      [0.76, -0.68],
    ].forEach(([px, pz]) => {
      const p = new THREE.Mesh(pillarGeo, materials.darkChassis);
      p.position.set(px, 2.48, pz);
      this.wheelLoader.add(p);
    });

    [-0.58, 0.58].forEach((lx) => {
      const lamp = new THREE.Mesh(lampGeo, materials.workLightEmissive);
      lamp.position.set(lx, 3.20, 0.98);
      this.wheelLoader.add(lamp);
    });
    const beacon = new THREE.Mesh(beaconGeo, materials.beaconAmber);
    beacon.position.set(0, 3.35, -0.45);
    this.wheelLoader.add(beacon);

    const driver = buildSeatDriver(materials, this.ownGeometries, 'yellow');
    driver.group.position.set(0, 1.84, 0.05);
    this.wheelLoader.add(driver.group);

    // Twin Z-Bar Sculpted Loader Arms + Lift Cylinders + Bellcrank Linkage
    [-0.78, 0.78].forEach((ax) => {
      const arm = new THREE.Mesh(liftArmGeo, materials.yellowPaint);
      arm.position.set(ax, 1.88, 1.02);
      arm.castShadow = true;
      this.wheelLoader.add(arm);

      const bCyl = new THREE.Mesh(cylBarrelGeo, materials.darkChassis);
      bCyl.position.set(ax, 1.18, 1.48);
      bCyl.rotation.x = -0.34;
      const rCyl = new THREE.Mesh(cylRodGeo, materials.chromeRod);
      rCyl.position.set(ax, 1.38, 2.02);
      rCyl.rotation.x = -0.34;
      this.wheelLoader.add(bCyl, rCyl);
    });

    const crossTube = new THREE.Mesh(crossTubeGeo, materials.darkChassis);
    crossTube.position.set(0, 1.72, 2.18);
    const bellcrank = new THREE.Mesh(bellcrankGeo, materials.gunmetalSteel);
    bellcrank.position.set(0, 1.84, 2.18);
    bellcrank.rotation.x = 0.25;
    const tiltCyl = new THREE.Mesh(cylBarrelGeo, materials.darkChassis);
    tiltCyl.position.set(0, 2.04, 1.48);
    const tiltLink = new THREE.Mesh(tiltLinkGeo, materials.chromeRod);
    tiltLink.position.set(0, 1.46, 2.66);
    tiltLink.rotation.x = 0.28;
    this.wheelLoader.add(crossTube, bellcrank, tiltCyl, tiltLink);

    // Curved Quarry Rock Bucket + Side Cheek Plates + 7 Forged Digging Teeth + Gravel Mound
    const scoop = new THREE.Mesh(scoopBowlGeo, materials.bucketSteel);
    scoop.position.set(0, 1.06, 3.05);
    scoop.rotation.x = -0.18;
    scoop.castShadow = true;
    this.wheelLoader.add(scoop);

    [-1.33, 1.33].forEach((sx) => {
      const cheek = new THREE.Mesh(cheekGeo, materials.bucketSteel);
      cheek.position.set(sx, 1.04, 3.12);
      cheek.rotation.x = -0.18;
      this.wheelLoader.add(cheek);
    });

    for (let t = -3; t <= 3; t++) {
      const tooth = new THREE.Mesh(toothGeo, materials.bucketTeeth);
      tooth.position.set(t * 0.36, 0.68, 3.92);
      tooth.rotation.x = -0.14;
      this.wheelLoader.add(tooth);
    }

    const pile = new THREE.Mesh(dirtPileGeo, materials.rockMaterial);
    pile.scale.set(1.42, 0.56, 0.78);
    pile.position.set(0, 1.18, 3.20);
    this.wheelLoader.add(pile);
  }

  private buildProjectPickup(materials: MaterialLibrary): {
    frontBumper: THREE.Mesh;
    rearBumper: THREE.Mesh;
  } {
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      metalness: 0.22,
      roughness: 0.24,
      clearcoat: 0.78,
    });
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.5,
    });
    this.ownMaterials.push(bodyMat, coneMat);

    // Sculpted 4x4 Double-Cab Lower Body Silhouette (curved hood + cargo bed walls)
    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(-2.52, 0.50);
    lowerShape.lineTo(2.26, 0.50);
    lowerShape.lineTo(2.36, 0.72);
    lowerShape.lineTo(2.30, 1.06);
    lowerShape.quadraticCurveTo(1.75, 1.15, 0.96, 1.14);
    lowerShape.lineTo(-2.50, 1.14);
    lowerShape.closePath();
    const lowerBodyGeo = extrudeCenteredX(lowerShape, 1.84, 0.04, 0.04);

    // Sculpted Double-Cab Roof & Pillars Canopy Frame
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-0.88, 0.0);
    roofShape.lineTo(0.46, 0.0);
    roofShape.lineTo(0.32, 0.11);
    roofShape.lineTo(-0.78, 0.11);
    roofShape.closePath();
    const roofGeo = extrudeCenteredX(roofShape, 1.68, 0.025, 0.025);

    const cabBackGeo = new THREE.BoxGeometry(1.76, 0.58, 0.16);
    const glassFrontGeo = new THREE.PlaneGeometry(1.52, 0.56);
    const glassSideGeo = new THREE.PlaneGeometry(1.26, 0.48);
    const pillarGeo = new THREE.BoxGeometry(0.08, 0.56, 0.10);
    const flareGeo = new THREE.TorusGeometry(0.50, 0.075, 8, 14, Math.PI);
    flareGeo.rotateY(Math.PI / 2);

    const sideStepGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.85, 8);
    sideStepGeo.rotateX(Math.PI / 2);
    const grilleGeo = new THREE.BoxGeometry(1.12, 0.34, 0.08);
    const hlGeo = new THREE.BoxGeometry(0.28, 0.14, 0.06);
    const tlGeo = new THREE.BoxGeometry(0.12, 0.36, 0.08);
    const bullbarGeo = new THREE.BoxGeometry(1.80, 0.24, 0.14);
    const bullHoopGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.46, 8);
    const rallyLightGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.08, 12);
    rallyLightGeo.rotateX(Math.PI / 2);
    const rearBumperGeo = new THREE.BoxGeometry(1.86, 0.22, 0.18);
    const rollHoopGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.62, 8);
    const rollTopGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.48, 8);
    rollTopGeo.rotateZ(Math.PI / 2);
    const lightbarGeo = new THREE.BoxGeometry(1.16, 0.09, 0.22);
    const whipMastGeo = new THREE.CylinderGeometry(0.012, 0.018, 2.05, 6);
    const flagGeo = new THREE.BoxGeometry(0.28, 0.22, 0.014);
    const toolboxGeo = new THREE.BoxGeometry(1.52, 0.38, 0.52);
    const coneGeo = new THREE.ConeGeometry(0.15, 0.46, 8);

    this.ownGeometries.push(
      lowerBodyGeo,
      roofGeo,
      cabBackGeo,
      glassFrontGeo,
      glassSideGeo,
      pillarGeo,
      flareGeo,
      sideStepGeo,
      grilleGeo,
      hlGeo,
      tlGeo,
      bullbarGeo,
      bullHoopGeo,
      rallyLightGeo,
      rearBumperGeo,
      rollHoopGeo,
      rollTopGeo,
      lightbarGeo,
      whipMastGeo,
      flagGeo,
      toolboxGeo,
      coneGeo,
    );

    const lowerBody = new THREE.Mesh(lowerBodyGeo, bodyMat);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.pickupTruck.add(lowerBody);

    const cabBack = new THREE.Mesh(cabBackGeo, bodyMat);
    cabBack.position.set(0, 1.38, -0.78);
    const roof = new THREE.Mesh(roofGeo, bodyMat);
    roof.position.set(0, 1.66, 0.02);
    roof.castShadow = true;
    const lightbar = new THREE.Mesh(lightbarGeo, materials.beaconAmber);
    lightbar.position.set(0, 1.81, -0.05);
    this.pickupTruck.add(cabBack, roof, lightbar);

    // Raked A-pillars, B-pillars, C-pillars & Tinted Cabin Glazing
    [
      [-0.82, 0.64, -0.56],
      [0.82, 0.64, -0.56],
      [-0.84, -0.02, 0.0],
      [0.84, -0.02, 0.0],
      [-0.82, -0.72, 0.16],
      [0.82, -0.72, 0.16],
    ].forEach(([px, pz, tilt]) => {
      const p = new THREE.Mesh(pillarGeo, materials.darkChassis);
      p.position.set(px, 1.40, pz);
      p.rotation.x = tilt;
      this.pickupTruck.add(p);
    });

    const frontGlass = new THREE.Mesh(glassFrontGeo, materials.cabGlass);
    frontGlass.position.set(0, 1.40, 0.64);
    frontGlass.rotation.x = -0.56;
    frontGlass.renderOrder = 2;
    this.pickupTruck.add(frontGlass);

    [-0.86, 0.86].forEach((sx) => {
      const sg = new THREE.Mesh(glassSideGeo, materials.cabGlass);
      sg.position.set(sx, 1.38, -0.04);
      sg.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      sg.renderOrder = 2;
      this.pickupTruck.add(sg);

      const step = new THREE.Mesh(sideStepGeo, materials.darkChassis);
      step.position.set(sx * 1.12, 0.44, 0.05);
      const mirGeo = new THREE.BoxGeometry(0.14, 0.14, 0.10);
      this.ownGeometries.push(mirGeo);
      const mir = new THREE.Mesh(mirGeo, materials.darkChassis);
      mir.position.set(sx * 1.14, 1.24, 0.58);
      this.pickupTruck.add(step, mir);
    });

    // Front Slatted Grille, Wrap-around Headlights, Steel Off-Road Bullbar & Rally Spotlights
    const grille = new THREE.Mesh(grilleGeo, materials.darkChassis);
    grille.position.set(0, 0.88, 2.34);
    const bullbar = new THREE.Mesh(bullbarGeo, materials.darkChassis);
    bullbar.position.set(0, 0.64, 2.44);
    const rearBumper = new THREE.Mesh(rearBumperGeo, materials.gunmetalSteel);
    rearBumper.position.set(0, 0.56, -2.58);
    this.pickupTruck.add(grille, bullbar, rearBumper);

    [-0.72, 0.72].forEach((hx) => {
      const hl = new THREE.Mesh(hlGeo, materials.workLightEmissive);
      hl.position.set(hx, 0.88, 2.34);
      const hoop = new THREE.Mesh(bullHoopGeo, materials.darkChassis);
      hoop.position.set(hx * 0.48, 0.92, 2.44);
      const spot = new THREE.Mesh(rallyLightGeo, materials.workLightEmissive);
      spot.position.set(hx * 0.34, 0.86, 2.48);
      const tl = new THREE.Mesh(tlGeo, materials.brakeLightEmissive);
      tl.position.set(hx * 1.16, 0.88, -2.52);
      this.pickupTruck.add(hl, hoop, spot, tl);
    });

    // Matte-Black 4x4 Wheel Arch Fender Flares + 4 Off-Road Tires
    [
      [-0.92, 1.48],
      [0.92, 1.48],
      [-0.92, -1.48],
      [0.92, -1.48],
    ].forEach(([tx, tz]) => {
      const w = createHeavyWheelAssembly(materials, 0.42, 0.26, false, this.ownGeometries);
      w.position.set(tx, 0.42, tz);
      const flare = new THREE.Mesh(flareGeo, materials.darkChassis);
      flare.position.set(tx * 0.98, 0.56, tz);
      this.pickupTruck.add(w, flare);
    });

    // Bed Sports Roll-Bar Hoop + Tall Orange Mine Safety Whip Flag
    [-0.74, 0.74].forEach((rx) => {
      const post = new THREE.Mesh(rollHoopGeo, materials.darkChassis);
      post.position.set(rx, 1.42, -1.02);
      this.pickupTruck.add(post);
    });
    const rollTop = new THREE.Mesh(rollTopGeo, materials.darkChassis);
    rollTop.position.set(0, 1.72, -1.02);
    const whipMast = new THREE.Mesh(whipMastGeo, materials.chromeRod);
    whipMast.position.set(-0.78, 1.88, 2.36);
    const whipFlag = new THREE.Mesh(flagGeo, coneMat);
    whipFlag.position.set(-0.78, 2.80, 2.22);
    whipFlag.rotation.y = Math.PI / 2;
    this.pickupTruck.add(rollTop, whipMast, whipFlag);

    // Driver inside 4x4 cab + Steel Toolbox & Traffic Cones in Cargo Bed
    const driver = buildSeatDriver(materials, this.ownGeometries, 'white');
    driver.group.scale.setScalar(0.86);
    driver.group.position.set(0.38, 0.74, -0.06);
    this.pickupTruck.add(driver.group);

    const toolbox = new THREE.Mesh(toolboxGeo, materials.gunmetalSteel);
    toolbox.position.set(0, 1.24, -1.32);
    this.pickupTruck.add(toolbox);

    [
      [-0.45, -1.98],
      [0.42, -2.06],
    ].forEach(([cx, cz]) => {
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(cx, 1.34, cz);
      cone.castShadow = true;
      this.pickupTruck.add(cone);
    });

    return {
      frontBumper: bullbar,
      rearBumper,
    };
  }

  private snapVehicleToTerrain(
    obj: THREE.Object3D,
    x: number,
    z: number,
    yaw: number,
    terrain: DynamicTerrain,
  ): void {
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    _fwd.set(sinY, 0, cosY);
    _right.set(cosY, 0, -sinY);

    const hl = 2.0;
    const hw = 1.05;
    const hF = terrain.getDriveableSurfaceY(x + _fwd.x * hl, z + _fwd.z * hl);
    const hB = terrain.getDriveableSurfaceY(x - _fwd.x * hl, z - _fwd.z * hl);
    const hL = terrain.getDriveableSurfaceY(x + _right.x * hw, z + _right.z * hw);
    const hR = terrain.getDriveableSurfaceY(x - _right.x * hw, z - _right.z * hw);
    const hC = terrain.getDriveableSurfaceY(x, z);

    obj.position.set(x, Math.max(hC, (hF + hB + hL + hR) * 0.25), z);
    obj.rotation.order = 'YXZ';
    obj.rotation.y = yaw;
    obj.rotation.x = THREE.MathUtils.clamp(Math.atan2(hB - hF, hl * 2), -0.35, 0.35);
    obj.rotation.z = THREE.MathUtils.clamp(Math.atan2(hR - hL, hw * 2), -0.35, 0.35);
  }

  private isObbBlockedByExternalOrFleet(
    testObb: Obb2D,
    ignoreColliderIdx: number,
    blockers?: FleetBlockerContext,
    baseY = 0,
    maxHeight = 3.1,
  ): boolean {
    if (blockers) {
      if (
        solveObbOverlap2D(testObb, blockers.excChassisObb, _mtv) ||
        solveObbOverlap2D(testObb, blockers.excTurretObb, _mtv) ||
        solveObbOverlap2D(testObb, blockers.truckObb, _mtv) ||
        solveObbOverlap2D(testObb, blockers.officeObb, _mtv)
      ) {
        return true;
      }
      for (let i = 0; i < blockers.armPoints.length; i++) {
        if (pointHitsObb3D(blockers.armPoints[i], testObb, baseY, maxHeight, 0.25)) {
          return true;
        }
      }
      if (blockers.staticBuildings) {
        for (let i = 0; i < blockers.staticBuildings.length; i++) {
          const b = blockers.staticBuildings[i];
          if (b.maxY <= 2.2) continue;
          const dx = testObb.cx - b.x;
          const dz = testObb.cz - b.z;
          if (dx * dx + dz * dz > 196) continue;
          setObb2D(_obbB, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
          if (solveObbOverlap2D(testObb, _obbB, _mtv)) return true;
        }
      }
      if (blockers.boulders) {
        for (let i = 0; i < blockers.boulders.length; i++) {
          const bo = blockers.boulders[i];
          const dx = testObb.cx - bo.x;
          const dz = testObb.cz - bo.z;
          if (dx * dx + dz * dz > 36) continue;
          setObb2D(_obbB, bo.x, bo.z, 0, bo.radius, -bo.radius, bo.radius);
          if (solveObbOverlap2D(testObb, _obbB, _mtv)) return true;
        }
      }
      if (blockers.palms) {
        for (let i = 0; i < blockers.palms.length; i++) {
          const p = blockers.palms[i];
          const dx = testObb.cx - p.x;
          const dz = testObb.cz - p.z;
          if (dx * dx + dz * dz > 30) continue;
          setObb2D(_obbB, p.x, p.z, 0, p.radius, -p.radius, p.radius);
          if (solveObbOverlap2D(testObb, _obbB, _mtv)) return true;
        }
      }
      if (blockers.trees) {
        for (let i = 0; i < blockers.trees.length; i++) {
          const t = blockers.trees[i];
          const dx = testObb.cx - t.x;
          const dz = testObb.cz - t.z;
          if (dx * dx + dz * dz > 30) continue;
          setObb2D(_obbB, t.x, t.z, 0, t.radius, -t.radius, t.radius);
          if (solveObbOverlap2D(testObb, _obbB, _mtv)) return true;
        }
      }
      if (blockers.drums) {
        for (let i = 0; i < blockers.drums.length; i++) {
          const d = blockers.drums[i];
          const dx = testObb.cx - d.x;
          const dz = testObb.cz - d.z;
          if (dx * dx + dz * dz > 24) continue;
          setObb2D(_obbB, d.x, d.z, 0, 0.44, -0.44, 0.44);
          if (solveObbOverlap2D(testObb, _obbB, _mtv)) return true;
        }
      }
    }
    for (let i = 0; i < this.colliders.length; i++) {
      if (i === ignoreColliderIdx) continue;
      const fc = this.colliders[i];
      setObb2D(_obbB, fc.x, fc.z, fc.yaw, fc.halfW, fc.minL, fc.maxL);
      if (solveObbOverlap2D(testObb, _obbB, _mtv)) {
        return true;
      }
    }
    return false;
  }

  public update(
    dt: number,
    elapsedSec: number,
    terrain: DynamicTerrain,
    blockers?: FleetBlockerContext,
  ): void {
    // 1. Patrol Service Tanker Truck cruising quarry perimeter loop (yields & stops if any vehicle/excavator blocks road)
    const wp = PATROL_LOOP_POINTS[this.patrolWaypointIdx];
    const dx = wp[0] - this.patrolX;
    const dz = wp[1] - this.patrolZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 3.5) {
      this.patrolWaypointIdx = (this.patrolWaypointIdx + 1) % PATROL_LOOP_POINTS.length;
    }
    const targetYaw = Math.atan2(dx, dz);
    let yawDiff = targetYaw - this.patrolYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    const steerCmd = THREE.MathUtils.clamp(yawDiff * 1.4, -0.45, 0.45);
    setObb2D(_obbProbe, this.patrolX, this.patrolZ, this.patrolYaw, 1.56, 2.2, 8.6);
    const patrolBlockedAhead = this.isObbBlockedByExternalOrFleet(
      _obbProbe,
      0,
      blockers,
      this.patrolTruck.position.y,
      3.15,
    );

    this.patrolSpeedFactor = THREE.MathUtils.damp(
      this.patrolSpeedFactor,
      patrolBlockedAhead ? 0 : 1,
      patrolBlockedAhead ? 11 : 3.2,
      dt,
    );
    const patrolSpeed = 4.4 * this.patrolSpeedFactor;
    const prevPatrolX = this.patrolX;
    const prevPatrolZ = this.patrolZ;
    const prevPatrolYaw = this.patrolYaw;

    if (patrolSpeed > 0.03) {
      this.patrolYaw += THREE.MathUtils.clamp(yawDiff, -1.1 * dt, 1.1 * dt) * this.patrolSpeedFactor;
      this.patrolX += Math.sin(this.patrolYaw) * patrolSpeed * dt;
      this.patrolZ += Math.cos(this.patrolYaw) * patrolSpeed * dt;
    }

    // Hard multi-pass OBB SAT + arm separation so patrol tanker never overlaps or phases through any vehicle or office
    const sinP = Math.sin(this.patrolYaw);
    const cosP = Math.cos(this.patrolYaw);
    for (let pass = 0; pass < 3; pass++) {
      if (blockers) {
        setObb2D(_obbA, this.patrolX, this.patrolZ, this.patrolYaw, 1.40, -3.72, 3.45);
        if (solveObbOverlap2D(_obbA, blockers.excChassisObb, _mtv)) {
          this.patrolX += _mtv.x;
          this.patrolZ += _mtv.z;
          if ((_mtv.x * sinP + _mtv.z * cosP) < -0.001) this.patrolSpeedFactor = 0;
        }
        setObb2D(_obbA, this.patrolX, this.patrolZ, this.patrolYaw, 1.40, -3.72, 3.45);
        if (solveObbOverlap2D(_obbA, blockers.excTurretObb, _mtv)) {
          this.patrolX += _mtv.x;
          this.patrolZ += _mtv.z;
          if ((_mtv.x * sinP + _mtv.z * cosP) < -0.001) this.patrolSpeedFactor = 0;
        }
        setObb2D(_obbA, this.patrolX, this.patrolZ, this.patrolYaw, 1.40, -3.72, 3.45);
        if (solveObbOverlap2D(_obbA, blockers.truckObb, _mtv)) {
          this.patrolX += _mtv.x;
          this.patrolZ += _mtv.z;
          if ((_mtv.x * sinP + _mtv.z * cosP) < -0.001) this.patrolSpeedFactor = 0;
        }
        setObb2D(_obbA, this.patrolX, this.patrolZ, this.patrolYaw, 1.40, -3.72, 3.45);
        if (solveObbOverlap2D(_obbA, blockers.officeObb, _mtv)) {
          this.patrolX += _mtv.x;
          this.patrolZ += _mtv.z;
          if ((_mtv.x * sinP + _mtv.z * cosP) < -0.001) this.patrolSpeedFactor = 0;
        }
      }

      for (let i = 1; i < this.colliders.length; i++) {
        const fc = this.colliders[i];
        setObb2D(_obbB, fc.x, fc.z, fc.yaw, fc.halfW, fc.minL, fc.maxL);
        setObb2D(_obbA, this.patrolX, this.patrolZ, this.patrolYaw, 1.40, -3.72, 3.45);
        if (solveObbOverlap2D(_obbA, _obbB, _mtv)) {
          this.patrolX += _mtv.x;
          this.patrolZ += _mtv.z;
          if ((_mtv.x * sinP + _mtv.z * cosP) < -0.001) this.patrolSpeedFactor = 0;
        }
      }
    }

    // Final safety guarantee: revert if still overlapped with anything or encroaching on excavator arm
    setObb2D(_obbA, this.patrolX, this.patrolZ, this.patrolYaw, 1.40, -3.72, 3.45);
    this.snapVehicleToTerrain(this.patrolTruck, this.patrolX, this.patrolZ, this.patrolYaw, terrain);
    let patrolHardBlocked = this.isObbBlockedByExternalOrFleet(
      _obbA,
      0,
      blockers,
      this.patrolTruck.position.y,
      2.95,
    );
    if (!patrolHardBlocked && blockers) {
      for (let i = 0; i < blockers.armPoints.length; i++) {
        if (this.pointHitsVehicleMesh(this.patrolTruck, blockers.armPoints[i], 1.40, -3.72, 3.45, 2.95, 0.22)) {
          patrolHardBlocked = true;
          break;
        }
      }
    }
    if (patrolHardBlocked) {
      this.patrolX = prevPatrolX;
      this.patrolZ = prevPatrolZ;
      this.patrolYaw = prevPatrolYaw;
      this.patrolSpeedFactor = 0;
      this.snapVehicleToTerrain(this.patrolTruck, this.patrolX, this.patrolZ, this.patrolYaw, terrain);
    }

    this.colliders[0].x = this.patrolX;
    this.colliders[0].z = this.patrolZ;
    this.colliders[0].yaw = this.patrolYaw;

    if (patrolSpeed > 0.03 && !patrolHardBlocked) {
      this.patrolWheelAngle += (patrolSpeed * dt) / 0.56;
      for (let i = 0; i < this.patrolWheels.length; i++) {
        this.patrolWheels[i].rotation.x = this.patrolWheelAngle;
      }
    }
    for (let i = 0; i < this.patrolFrontSteer.length; i++) {
      this.patrolFrontSteer[i].rotation.y = steerCmd;
    }
    this.patrolSteerWheel.rotation.z = -steerCmd * 2.2;
    this.patrolDriverHead.rotation.y = steerCmd * 0.4;
    this.patrolBeaconMat.emissiveIntensity = 0.8 + Math.max(0, Math.sin(elapsedSec * 8.0)) * 2.1;

    // 2. Vibratory Compactor Roller rolling slowly back & forth on East Grading Strip (yields/reverses cleanly if blocked)
    this.compReverseCooldown = Math.max(0, this.compReverseCooldown - dt);
    const nextPhase = this.compactorPhase + dt * 0.36 * this.compactorDir;
    const compOffset = Math.sin(nextPhase) * 3.0;
    const compSpeed = Math.cos(nextPhase) * 3.0 * 0.36 * this.compactorDir;
    const candCx = 27.5 + Math.sin(0.12) * compOffset;
    const candCz = 16.5 + Math.cos(0.12) * compOffset;

    setObb2D(_obbA, candCx, candCz, 0.12, 1.20, -2.42, 2.45);
    const compBlocked = this.isObbBlockedByExternalOrFleet(
      _obbA,
      1,
      blockers,
      this.compactor.position.y,
      3.10,
    );

    if (compBlocked) {
      if (this.compReverseCooldown <= 0) {
        const revPhase = this.compactorPhase - dt * 0.36 * this.compactorDir;
        const revOffset = Math.sin(revPhase) * 3.0;
        const revCx = 27.5 + Math.sin(0.12) * revOffset;
        const revCz = 16.5 + Math.cos(0.12) * revOffset;
        setObb2D(_obbA, revCx, revCz, 0.12, 1.20, -2.42, 2.45);
        if (!this.isObbBlockedByExternalOrFleet(_obbA, 1, blockers, this.compactor.position.y, 3.10)) {
          this.compactorDir *= -1;
          this.compReverseCooldown = 0.65;
        }
      }
    } else {
      this.compactorPhase = nextPhase;
      this.compactorX = candCx;
      this.compactorZ = candCz;
      this.snapVehicleToTerrain(this.compactor, this.compactorX, this.compactorZ, 0.12, terrain);
      this.compactorDrum.rotation.x += (compSpeed * dt) / 0.68;
      for (let i = 0; i < this.compactorRearWheels.length; i++) {
        this.compactorRearWheels[i].rotation.x += (compSpeed * dt) / 0.64;
      }
    }
    this.colliders[1].x = this.compactorX;
    this.colliders[1].z = this.compactorZ;
  }

  private pointHitsVehicleMesh(
    group: THREE.Group,
    worldPos: THREE.Vector3,
    halfW: number,
    minZ: number,
    maxZ: number,
    maxY: number,
    pad: number,
  ): boolean {
    const dx = worldPos.x - group.position.x;
    const dz = worldPos.z - group.position.z;
    if (dx * dx + dz * dz > 36) return false;

    group.updateWorldMatrix(true, false);
    _localPos.copy(worldPos);
    group.worldToLocal(_localPos);
    return (
      Math.abs(_localPos.x) < halfW + pad &&
      _localPos.z > minZ - pad &&
      _localPos.z < maxZ + pad &&
      _localPos.y > -0.15 &&
      _localPos.y < maxY + pad
    );
  }

  public pointHitsFleet(worldPos: THREE.Vector3, pad: number): boolean {
    // 1. Patrol Service Tanker
    if (this.pointHitsVehicleMesh(this.patrolTruck, worldPos, 1.40, -3.72, 3.45, 2.95, pad)) {
      return true;
    }
    // 2. Vibratory Compactor
    if (this.pointHitsVehicleMesh(this.compactor, worldPos, 1.18, -2.40, 2.42, 3.10, pad)) {
      return true;
    }
    // 3. Wheel Loader (body + front scoop)
    if (this.pointHitsVehicleMesh(this.wheelLoader, worldPos, 1.42, -2.22, 2.28, 3.30, pad)) {
      return true;
    }
    if (this.pointHitsVehicleMesh(this.wheelLoader, worldPos, 1.38, 2.20, 3.84, 1.98, pad)) {
      return true;
    }
    // 4. Supervisor 4x4 Pickup (body + cab)
    if (this.pointHitsVehicleMesh(this.pickupTruck, worldPos, 1.08, -2.60, 2.48, 1.25, pad)) {
      return true;
    }
    if (this.pointHitsVehicleMesh(this.pickupTruck, worldPos, 0.98, -0.82, 1.05, 1.88, pad)) {
      return true;
    }
    return false;
  }

  public applyDamageToHitVehicle(
    worldPos: THREE.Vector3,
    pad: number,
    severity = 0.9,
  ): boolean {
    if (this.pointHitsVehicleMesh(this.patrolTruck, worldPos, 1.40, -3.72, 3.45, 2.95, pad)) {
      this.damageRigs[0]?.applyHit(worldPos, severity);
      return true;
    }
    if (this.pointHitsVehicleMesh(this.compactor, worldPos, 1.18, -2.40, 2.42, 3.10, pad)) {
      this.damageRigs[1]?.applyHit(worldPos, severity);
      return true;
    }
    if (
      this.pointHitsVehicleMesh(this.wheelLoader, worldPos, 1.42, -2.22, 2.28, 3.30, pad) ||
      this.pointHitsVehicleMesh(this.wheelLoader, worldPos, 1.38, 2.20, 3.84, 1.98, pad)
    ) {
      this.damageRigs[2]?.applyHit(worldPos, severity);
      return true;
    }
    if (
      this.pointHitsVehicleMesh(this.pickupTruck, worldPos, 1.08, -2.60, 2.48, 1.25, pad) ||
      this.pointHitsVehicleMesh(this.pickupTruck, worldPos, 0.98, -0.82, 1.05, 1.88, pad)
    ) {
      this.damageRigs[3]?.applyHit(worldPos, severity);
      return true;
    }
    return false;
  }

  public resetVisualDamage(): void {
    for (let i = 0; i < this.damageRigs.length; i++) {
      this.damageRigs[i].reset();
    }
  }

  public getColliders(): readonly FleetVehicleCollider[] {
    return this.colliders;
  }

  public getObstacles(): ProjectObstacle[] {
    return [
      { x: this.patrolX, z: this.patrolZ, radius: 4.5 },
      { x: this.compactorX, z: this.compactorZ, radius: 3.8 },
      { x: -29.0, z: -14.5, radius: 4.2 },
      { x: -18.5, z: -8.5, radius: 3.5 },
    ];
  }

  public dispose(): void {
    this.damageRigs.forEach((d) => d.dispose());
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
