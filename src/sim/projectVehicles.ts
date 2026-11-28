import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain } from './terrainPhysics';

// Reusable math helpers (Zero GC in render/physics loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _localPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

export interface ProjectObstacle {
  x: number;
  z: number;
  radius: number;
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

function createHeavyWheelAssembly(
  materials: MaterialLibrary,
  radius: number,
  width: number,
  isDual: boolean,
  geometriesToDispose: THREE.BufferGeometry[],
): THREE.Group {
  const wheelSpin = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, width + 0.03, 14);
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(radius * 0.26, radius * 0.28, width + 0.08, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const lugGeo = new THREE.CylinderGeometry(radius * 0.39, radius * 0.39, width + 0.045, 8);
  lugGeo.rotateZ(Math.PI / 2);

  geometriesToDispose.push(tireGeo, rimGeo, hubGeo, lugGeo);

  const buildSingle = (offsetX: number) => {
    const tire = new THREE.Mesh(tireGeo, materials.tireRubber);
    tire.position.x = offsetX;
    tire.castShadow = true;
    tire.receiveShadow = true;

    const rim = new THREE.Mesh(rimGeo, materials.gunmetalSteel);
    rim.position.x = offsetX;

    const lugRing = new THREE.Mesh(lugGeo, materials.darkChassis);
    lugRing.position.x = offsetX;

    const hub = new THREE.Mesh(hubGeo, materials.yellowAccent);
    hub.position.x = offsetX;

    wheelSpin.add(tire, rim, lugRing, hub);
  };

  if (isDual) {
    buildSingle(-width * 0.56);
    buildSingle(width * 0.56);
  } else {
    buildSingle(0);
  }

  return wheelSpin;
}

export class DumpTruckRig {
  public readonly group = new THREE.Group();
  public readonly cabCamAnchor = new THREE.Object3D();

  private readonly bedPivot = new THREE.Group();
  private readonly tailDumpAnchor = new THREE.Object3D();
  private readonly soilMesh: THREE.Mesh;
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

    // 1. Twin Heavy I-Beam Chassis Frame Rails, Axles & Bumpers
    const railGeo = new THREE.BoxGeometry(0.22, 0.34, 8.15);
    const crossGeo = new THREE.BoxGeometry(1.5, 0.24, 0.32);
    const frontBumperGeo = new THREE.BoxGeometry(2.85, 0.42, 0.38);
    const tankGeo = new THREE.BoxGeometry(0.55, 0.52, 1.35);
    const airTankGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.95, 10);
    airTankGeo.rotateX(Math.PI / 2);
    const fenderGeo = new THREE.BoxGeometry(0.70, 0.08, 1.45);
    const mudflapGeo = new THREE.BoxGeometry(0.68, 0.52, 0.05);
    this.ownGeometries.push(
      railGeo,
      crossGeo,
      frontBumperGeo,
      tankGeo,
      airTankGeo,
      fenderGeo,
      mudflapGeo,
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

    // Side Diesel Tank & Compressed Air Tanks between axles
    const fuelTank = new THREE.Mesh(tankGeo, materials.gunmetalSteel);
    fuelTank.position.set(0.95, 0.90, 0.82);
    fuelTank.castShadow = true;
    this.group.add(fuelTank);

    const airTank = new THREE.Mesh(airTankGeo, materials.darkChassis);
    airTank.position.set(-0.92, 0.90, 0.82);
    this.group.add(airTank);

    // Rear mudguards & mudflaps
    [-1.25, 1.25].forEach((mx) => {
      const flap = new THREE.Mesh(mudflapGeo, materials.hydraulicHose);
      flap.position.set(mx, 0.55, -3.72);
      this.group.add(flap);

      const arch = new THREE.Mesh(fenderGeo, materials.darkChassis);
      arch.position.set(mx, 1.42, 2.75);
      this.group.add(arch);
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

    // 3. Sculpted Glazed Truck Cab (Forward +Z, hollow interior with visible driver!)
    const cabGroup = new THREE.Group();
    cabGroup.position.set(0, 1.12, 2.75);
    this.group.add(cabGroup);

    // Lower nose & cowl
    const cabBaseGeo = new THREE.BoxGeometry(2.58, 0.88, 2.25);
    const cabBackWallGeo = new THREE.BoxGeometry(2.56, 1.10, 0.24);
    const cabRoofGeo = new THREE.BoxGeometry(2.58, 0.16, 1.98);
    const pillarGeo = new THREE.BoxGeometry(0.14, 0.96, 0.16);
    const dashGeo = new THREE.BoxGeometry(2.26, 0.36, 0.48);
    const visorGeo = new THREE.BoxGeometry(2.60, 0.10, 0.32);
    const grilleGeo = new THREE.BoxGeometry(1.78, 0.62, 0.10);
    const hlGeo = new THREE.BoxGeometry(0.32, 0.18, 0.08);
    const glassFrontGeo = new THREE.PlaneGeometry(2.24, 0.86);
    const glassSideGeo = new THREE.PlaneGeometry(1.18, 0.78);
    const exhaustGeo = new THREE.CylinderGeometry(0.085, 0.095, 2.35, 10);
    const beaconGeo = new THREE.CylinderGeometry(0.09, 0.105, 0.16, 12);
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
      hlGeo,
      glassFrontGeo,
      glassSideGeo,
      exhaustGeo,
      beaconGeo,
      seatGeo,
      seatBackGeo,
    );

    const cabBase = new THREE.Mesh(cabBaseGeo, materials.truckBodyPaint);
    cabBase.position.set(0, 0.44, 0.04);
    cabBase.castShadow = true;
    cabBase.receiveShadow = true;
    cabGroup.add(cabBase);

    const cabBackWall = new THREE.Mesh(cabBackWallGeo, materials.truckBodyPaint);
    cabBackWall.position.set(0, 1.40, -0.96);
    cabBackWall.castShadow = true;
    cabGroup.add(cabBackWall);

    const cabRoof = new THREE.Mesh(cabRoofGeo, materials.truckBodyPaint);
    cabRoof.position.set(0, 1.96, -0.06);
    cabRoof.castShadow = true;
    cabGroup.add(cabRoof);

    // 4 Corner Windshield & Door Pillars
    [
      [-1.18, 0.88],
      [1.18, 0.88],
      [-1.18, -0.80],
      [1.18, -0.80],
    ].forEach(([px, pz]) => {
      const p = new THREE.Mesh(pillarGeo, materials.darkChassis);
      p.position.set(px, 1.40, pz);
      p.castShadow = true;
      cabGroup.add(p);
    });

    const dash = new THREE.Mesh(dashGeo, materials.cabInterior);
    dash.position.set(0, 0.96, 0.66);
    cabGroup.add(dash);

    const sunVisor = new THREE.Mesh(visorGeo, materials.darkChassis);
    sunVisor.position.set(0, 1.92, 1.02);
    sunVisor.rotation.x = 0.24;
    cabGroup.add(sunVisor);

    // Front Radiator Grille, Chrome Slats & Twin Headlights
    const grille = new THREE.Mesh(grilleGeo, materials.darkChassis);
    grille.position.set(0, 0.46, 1.18);
    cabGroup.add(grille);

    for (let s = 0; s < 4; s++) {
      const slatGeo = new THREE.BoxGeometry(1.66, 0.05, 0.04);
      this.ownGeometries.push(slatGeo);
      const slat = new THREE.Mesh(slatGeo, materials.chromeRod);
      slat.position.set(0, 0.26 + s * 0.13, 1.23);
      cabGroup.add(slat);
    }

    [-0.98, 0.98].forEach((hx) => {
      const hl = new THREE.Mesh(hlGeo, materials.workLightEmissive);
      hl.position.set(hx, 0.40, 1.18);
      cabGroup.add(hl);
    });

    // Tinted Glass Windshield & Side Windows
    const frontWindshield = new THREE.Mesh(glassFrontGeo, materials.cabGlass);
    frontWindshield.position.set(0, 1.42, 0.92);
    frontWindshield.rotation.x = -0.12;
    frontWindshield.renderOrder = 2;
    cabGroup.add(frontWindshield);

    [-1.24, 1.24].forEach((sx) => {
      const sideWin = new THREE.Mesh(glassSideGeo, materials.cabGlass);
      sideWin.position.set(sx, 1.40, 0.04);
      sideWin.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      sideWin.renderOrder = 2;
      cabGroup.add(sideWin);
    });

    // Wing Mirrors
    [-1.42, 1.42].forEach((mx) => {
      const armGeo = new THREE.BoxGeometry(0.28, 0.04, 0.04);
      const housingGeo = new THREE.BoxGeometry(0.12, 0.34, 0.07);
      this.ownGeometries.push(armGeo, housingGeo);
      const arm = new THREE.Mesh(armGeo, materials.darkChassis);
      arm.position.set(mx * 0.94, 1.56, 0.88);
      const housing = new THREE.Mesh(housingGeo, materials.darkChassis);
      housing.position.set(mx, 1.44, 0.90);
      cabGroup.add(arm, housing);
    });

    // Vertical Chrome Exhaust Stack & Roof Amber Strobe Beacon
    const exhaust = new THREE.Mesh(exhaustGeo, materials.chromeRod);
    exhaust.position.set(-1.12, 1.55, -1.16);
    exhaust.castShadow = true;
    cabGroup.add(exhaust);

    const beaconMat = materials.beaconAmber.clone();
    this.ownMaterials.push(beaconMat);
    this.beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
    this.beaconMesh.position.set(0, 2.12, 0.12);
    cabGroup.add(this.beaconMesh);

    // Driver Seat & Articulated Truck Driver Inside Cab (Left-hand drive +X = +0.58)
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

    // 4. Articulated Heavy Ribbed Steel Dump Bed (pivoted at rear hinge z = -3.45, y = 1.24)
    this.bedPivot.position.set(0, 1.24, -3.45);
    this.group.add(this.bedPivot);

    const bedFloorGeo = new THREE.BoxGeometry(2.96, 0.18, 5.10);
    const bedSideGeo = new THREE.BoxGeometry(0.16, 1.34, 5.10);
    const ribGeo = new THREE.BoxGeometry(0.14, 1.24, 0.16);
    const headboardGeo = new THREE.BoxGeometry(2.96, 1.56, 0.18);
    const canopyGeo = new THREE.BoxGeometry(2.96, 0.14, 1.38);
    const tailgateGeo = new THREE.BoxGeometry(2.74, 0.68, 0.14);
    this.ownGeometries.push(bedFloorGeo, bedSideGeo, ribGeo, headboardGeo, canopyGeo, tailgateGeo);

    // Bed floor extends forward along +Z from rear hinge (z = 0 -> z = +4.85)
    const bedFloor = new THREE.Mesh(bedFloorGeo, materials.truckBedSteel);
    bedFloor.position.set(0, 0.09, 2.35);
    bedFloor.castShadow = true;
    bedFloor.receiveShadow = true;
    this.bedPivot.add(bedFloor);

    [-1.42, 1.42].forEach((sx) => {
      const wall = new THREE.Mesh(bedSideGeo, materials.truckBedSteel);
      wall.position.set(sx, 0.76, 2.35);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.bedPivot.add(wall);

      // 5 Heavy vertical structural side ribs
      for (let r = 0; r < 5; r++) {
        const rib = new THREE.Mesh(ribGeo, materials.gunmetalSteel);
        rib.position.set(sx + (sx > 0 ? 0.08 : -0.08), 0.72, 0.25 + r * 1.05);
        rib.castShadow = true;
        this.bedPivot.add(rib);
      }
    });

    // Front headboard & FOPS/Spillage Cab Canopy Overhang
    const headboard = new THREE.Mesh(headboardGeo, materials.truckBedSteel);
    headboard.position.set(0, 0.87, 4.82);
    headboard.castShadow = true;
    this.bedPivot.add(headboard);

    const canopy = new THREE.Mesh(canopyGeo, materials.truckBedSteel);
    canopy.position.set(0, 1.88, 5.38);
    canopy.rotation.x = -0.18;
    canopy.castShadow = true;
    this.bedPivot.add(canopy);

    // Lower Tailgate Lip + Rear Dump Anchor
    const tailgate = new THREE.Mesh(tailgateGeo, materials.truckBedSteel);
    tailgate.position.set(0, 0.42, -0.12);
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

    this.brakeLightMat = materials.brakeLightEmissive.clone();
    this.ownMaterials.push(this.brakeLightMat);
    [-1.12, 1.12].forEach((bx) => {
      const bl = new THREE.Mesh(brakeGeo, this.brakeLightMat);
      bl.position.set(bx, 0.88, -4.02);
      this.group.add(bl);
    });

    // 5. Dynamic Crumbled & Craggy Dirt Mound inside Dump Bed
    const rawSoilGeo = new THREE.BoxGeometry(2.50, 1.35, 4.15, 10, 5, 14);
    const sPos = rawSoilGeo.attributes.position as THREE.BufferAttribute;
    const sCols = new Float32Array(sPos.count * 3);
    for (let i = 0; i < sPos.count; i++) {
      let sx = sPos.getX(i);
      let sy = sPos.getY(i);
      let sz = sPos.getZ(i);
      const nx = sx / 1.25;
      const nz = sz / 2.075;
      const ny = (sy + 0.675) / 1.35;
      const dome = Math.max(0, 1 - nx * nx * 0.62 - nz * nz * 0.62);
      const lump =
        Math.sin(sx * 4.7 + sz * 3.9) * 0.11 +
        Math.cos(sz * 7.2 - sx * 5.4) * 0.08 +
        Math.sin((sx + sz) * 11.5) * 0.04;
      if (ny > 0.35) {
        sy = -0.35 + ny * (0.56 + dome * 0.72) + lump * ny;
      }
      sx *= 0.86 + (1 - ny * 0.35) * 0.14;
      sz *= 0.88 + (1 - ny * 0.30) * 0.12;
      sPos.setXYZ(i, sx, sy, sz);

      const tint = THREE.MathUtils.clamp(0.74 + ny * 0.28 + lump * 1.4, 0.45, 1.1);
      sCols[i * 3] = 0.56 * tint;
      sCols[i * 3 + 1] = 0.34 * tint;
      sCols[i * 3 + 2] = 0.19 * tint;
    }
    rawSoilGeo.setAttribute('color', new THREE.BufferAttribute(sCols, 3));
    const soilGeo = rawSoilGeo.toNonIndexed();
    rawSoilGeo.dispose();
    soilGeo.computeVertexNormals();
    this.ownGeometries.push(soilGeo);

    this.soilMesh = new THREE.Mesh(soilGeo, materials.crushedDirtMaterial);
    this.soilMesh.position.set(0, 0.34, 2.35);
    this.soilMesh.castShadow = true;
    this.soilMesh.receiveShadow = true;
    this.soilMesh.visible = false;
    this.bedPivot.add(this.soilMesh);
  }

  public setFillRatio(ratio: number): void {
    const r = THREE.MathUtils.clamp(ratio, 0, 1);
    if (r <= 0.01) {
      this.soilMesh.visible = false;
    } else {
      this.soilMesh.visible = true;
      this.soilMesh.scale.set(0.72 + r * 0.28, 0.20 + r * 0.85, 0.72 + r * 0.28);
      this.soilMesh.position.y = 0.18 + r * 0.56;
    }
  }

  public isInsideBed(worldPos: THREE.Vector3): boolean {
    if (Math.abs(this.bedPivot.rotation.x) > 0.08) return false;
    _localPos.copy(worldPos);
    this.group.worldToLocal(_localPos);

    return (
      Math.abs(_localPos.x) < 1.55 &&
      _localPos.z > -3.65 &&
      _localPos.z < 1.35 &&
      _localPos.y > 1.1 &&
      _localPos.y < 4.5
    );
  }

  public getDumpTailWorldPos(out: THREE.Vector3): THREE.Vector3 {
    this.tailDumpAnchor.getWorldPosition(out);
    return out;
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

  public dispose(): void {
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}

// =============================================================================
// ADDITIONAL PROJECT VEHICLES (Service Truck, Wheel Loader, Roller, 4x4 Pickup)
// =============================================================================

const PATROL_LOOP_POINTS: [number, number][] = [
  [-32, 2],
  [-28, 26],
  [-4, 33],
  [27, 28],
  [33, 2],
  [28, -26],
  [0, -32],
  [-29, -26],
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

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];

  private patrolWaypointIdx = 1;
  private patrolX = -32;
  private patrolZ = 2;
  private patrolYaw = 0;
  private patrolWheelAngle = 0;

  private compactorPhase = 0;

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    // 1. Patrol Water & Fuel Service Tanker Truck (Cruising quarry perimeter haul road)
    const tanker = this.buildServiceTankerTruck(materials);
    this.patrolDriverHead = tanker.driverHead;
    this.patrolSteerWheel = tanker.steerWheel;
    this.patrolBeaconMat = tanker.beaconMat;
    this.group.add(this.patrolTruck);
    this.snapVehicleToTerrain(this.patrolTruck, this.patrolX, this.patrolZ, this.patrolYaw, terrain);

    // 2. Vibratory Compactor Roller (Oscillating near East Grading Strip)
    this.buildCompactorRoller(materials);
    this.group.add(this.compactor);
    this.snapVehicleToTerrain(this.compactor, 29.0, 16.5, 0.12, terrain);

    // 3. Heavy Wheel Loader (At NW Stockpile Dump Pad)
    this.buildWheelLoader(materials);
    this.group.add(this.wheelLoader);
    this.snapVehicleToTerrain(this.wheelLoader, -29.0, -14.5, -0.52, terrain);

    // 4. Site Supervisor 4x4 Double-Cab Pickup (Parked near Site Office)
    this.buildProjectPickup(materials);
    this.group.add(this.pickupTruck);
    this.snapVehicleToTerrain(this.pickupTruck, -18.5, -8.5, 0.72, terrain);
  }

  private buildServiceTankerTruck(materials: MaterialLibrary) {
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      metalness: 0.18,
      roughness: 0.35,
      clearcoat: 0.55,
    });
    const tankMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      metalness: 0.25,
      roughness: 0.34,
      clearcoat: 0.6,
    });
    const beaconMat = materials.beaconAmber.clone();
    this.ownMaterials.push(paintMat, tankMat, beaconMat);

    const chassisGeo = new THREE.BoxGeometry(1.9, 0.35, 7.2);
    const cabBaseGeo = new THREE.BoxGeometry(2.25, 0.85, 1.9);
    const cabBackGeo = new THREE.BoxGeometry(2.24, 0.96, 0.2);
    const cabRoofGeo = new THREE.BoxGeometry(2.25, 0.14, 1.78);
    const pillarGeo = new THREE.BoxGeometry(0.12, 0.86, 0.14);
    const tankCylGeo = new THREE.CylinderGeometry(0.95, 0.95, 4.3, 18);
    tankCylGeo.rotateX(Math.PI / 2);
    const glassGeo = new THREE.PlaneGeometry(1.96, 0.76);
    const hlGeo = new THREE.BoxGeometry(0.28, 0.16, 0.06);
    const beaconGeo = new THREE.CylinderGeometry(0.08, 0.095, 0.14, 10);
    const sprayBarGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8);
    sprayBarGeo.rotateZ(Math.PI / 2);
    this.ownGeometries.push(
      chassisGeo,
      cabBaseGeo,
      cabBackGeo,
      cabRoofGeo,
      pillarGeo,
      tankCylGeo,
      glassGeo,
      hlGeo,
      beaconGeo,
      sprayBarGeo,
    );

    const chassis = new THREE.Mesh(chassisGeo, materials.darkChassis);
    chassis.position.set(0, 0.80, 0);
    chassis.castShadow = true;
    this.patrolTruck.add(chassis);

    // 6 Wheels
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

    // Glazed Cab with Driver
    const cab = new THREE.Group();
    cab.position.set(0, 0.98, 2.35);
    this.patrolTruck.add(cab);

    const cBase = new THREE.Mesh(cabBaseGeo, paintMat);
    cBase.position.y = 0.42;
    cBase.castShadow = true;
    const cBack = new THREE.Mesh(cabBackGeo, paintMat);
    cBack.position.set(0, 1.30, -0.85);
    const cRoof = new THREE.Mesh(cabRoofGeo, paintMat);
    cRoof.position.set(0, 1.80, -0.06);
    cRoof.castShadow = true;
    cab.add(cBase, cBack, cRoof);

    [
      [-1.04, 0.78],
      [1.04, 0.78],
      [-1.04, -0.74],
      [1.04, -0.74],
    ].forEach(([px, pz]) => {
      const p = new THREE.Mesh(pillarGeo, materials.darkChassis);
      p.position.set(px, 1.30, pz);
      cab.add(p);
    });

    const wind = new THREE.Mesh(glassGeo, materials.cabGlass);
    wind.position.set(0, 1.32, 0.83);
    wind.renderOrder = 2;
    cab.add(wind);

    [-0.82, 0.82].forEach((hx) => {
      const hl = new THREE.Mesh(hlGeo, materials.workLightEmissive);
      hl.position.set(hx, 0.42, 0.96);
      cab.add(hl);
    });

    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0, 1.94, 0.05);
    cab.add(beacon);

    const driver = buildSeatDriver(materials, this.ownGeometries, 'yellow');
    driver.group.position.set(0.45, 0.80, -0.18);
    cab.add(driver.group);

    // Cylindrical Blue Water Tank & Rear Spray Manifold
    const tank = new THREE.Mesh(tankCylGeo, tankMat);
    tank.scale.set(1.12, 0.86, 1.0);
    tank.position.set(0, 1.72, -1.25);
    tank.castShadow = true;
    this.patrolTruck.add(tank);

    const sprayBar = new THREE.Mesh(sprayBarGeo, materials.chromeRod);
    sprayBar.position.set(0, 0.75, -3.55);
    this.patrolTruck.add(sprayBar);

    return {
      driverHead: driver.head,
      steerWheel: driver.steeringWheel,
      beaconMat,
    };
  }

  private buildCompactorRoller(materials: MaterialLibrary): void {
    const rearBodyGeo = new THREE.BoxGeometry(1.78, 1.05, 2.35);
    const frontForkGeo = new THREE.BoxGeometry(2.15, 0.36, 1.65);
    const drumGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.92, 22);
    drumGeo.rotateZ(Math.PI / 2);
    const cabGeo = new THREE.BoxGeometry(1.42, 1.32, 1.38);
    const roofGeo = new THREE.BoxGeometry(1.56, 0.12, 1.54);
    const stripeGeo = new THREE.BoxGeometry(1.82, 0.22, 0.14);
    this.ownGeometries.push(rearBodyGeo, frontForkGeo, drumGeo, cabGeo, roofGeo, stripeGeo);

    const rearBody = new THREE.Mesh(rearBodyGeo, materials.yellowPaint);
    rearBody.position.set(0, 1.15, -1.10);
    rearBody.castShadow = true;
    this.compactor.add(rearBody);

    const rearStripe = new THREE.Mesh(stripeGeo, materials.hazardStripe);
    rearStripe.position.set(0, 1.12, -2.28);
    this.compactor.add(rearStripe);

    // Rear heavy lugged tires
    [-0.92, 0.92].forEach((tx) => {
      const w = createHeavyWheelAssembly(materials, 0.64, 0.44, false, this.ownGeometries);
      w.position.set(tx, 0.64, -1.35);
      this.compactor.add(w);
      this.compactorRearWheels.push(w);
    });

    // Front steel vibrating roller drum + yoke
    const fork = new THREE.Mesh(frontForkGeo, materials.darkChassis);
    fork.position.set(0, 0.96, 1.20);
    this.compactor.add(fork);

    const drum = new THREE.Mesh(drumGeo, materials.gunmetalSteel);
    this.compactorDrum.position.set(0, 0.68, 1.68);
    this.compactorDrum.add(drum);
    drum.castShadow = true;
    this.compactor.add(this.compactorDrum);

    // Operator Cab + Driver
    const cabFrame = new THREE.Mesh(cabGeo, materials.cabGlass);
    cabFrame.position.set(0, 2.28, -0.58);
    cabFrame.renderOrder = 2;
    const roof = new THREE.Mesh(roofGeo, materials.darkChassis);
    roof.position.set(0, 2.98, -0.58);
    roof.castShadow = true;
    this.compactor.add(cabFrame, roof);

    const driver = buildSeatDriver(materials, this.ownGeometries, 'white');
    driver.group.position.set(0, 1.62, -0.68);
    this.compactor.add(driver.group);
  }

  private buildWheelLoader(materials: MaterialLibrary): void {
    const bodyGeo = new THREE.BoxGeometry(2.05, 1.25, 3.20);
    const armGeo = new THREE.BoxGeometry(0.18, 0.24, 2.45);
    const scoopGeo = new THREE.BoxGeometry(2.65, 1.05, 1.15);
    const dirtPileGeo = new THREE.DodecahedronGeometry(0.75, 1);
    const cabBaseGeo = new THREE.BoxGeometry(1.58, 1.38, 1.62);
    const cabRoofGeo = new THREE.BoxGeometry(1.68, 0.14, 1.72);
    this.ownGeometries.push(bodyGeo, armGeo, scoopGeo, dirtPileGeo, cabBaseGeo, cabRoofGeo);

    const chassis = new THREE.Mesh(bodyGeo, materials.yellowPaint);
    chassis.position.set(0, 1.25, -0.35);
    chassis.castShadow = true;
    this.wheelLoader.add(chassis);

    // 4 Giant Off-road Tires
    [
      [-1.12, 1.35],
      [1.12, 1.35],
      [-1.12, -1.45],
      [1.12, -1.45],
    ].forEach(([tx, tz]) => {
      const w = createHeavyWheelAssembly(materials, 0.72, 0.52, false, this.ownGeometries);
      w.position.set(tx, 0.72, tz);
      this.wheelLoader.add(w);
    });

    // Glazed Operator Cab + Driver
    const cabGlass = new THREE.Mesh(cabBaseGeo, materials.cabGlass);
    cabGlass.position.set(0, 2.45, 0.12);
    cabGlass.renderOrder = 2;
    const cabRoof = new THREE.Mesh(cabRoofGeo, materials.darkChassis);
    cabRoof.position.set(0, 3.18, 0.12);
    cabRoof.castShadow = true;
    this.wheelLoader.add(cabGlass, cabRoof);

    const driver = buildSeatDriver(materials, this.ownGeometries, 'yellow');
    driver.group.position.set(0, 1.84, 0.05);
    this.wheelLoader.add(driver.group);

    // Twin Front Loader Lift Arms + Wide Bucket Scoop with Gravel Pile
    [-0.78, 0.78].forEach((ax) => {
      const arm = new THREE.Mesh(armGeo, materials.yellowAccent);
      arm.position.set(ax, 1.56, 1.95);
      arm.rotation.x = 0.24;
      arm.castShadow = true;
      this.wheelLoader.add(arm);
    });

    const scoop = new THREE.Mesh(scoopGeo, materials.bucketSteel);
    scoop.position.set(0, 1.05, 3.20);
    scoop.rotation.x = -0.25;
    scoop.castShadow = true;
    this.wheelLoader.add(scoop);

    const pile = new THREE.Mesh(dirtPileGeo, materials.rockMaterial);
    pile.scale.set(1.4, 0.55, 0.75);
    pile.position.set(0, 1.25, 3.15);
    this.wheelLoader.add(pile);
  }

  private buildProjectPickup(materials: MaterialLibrary): void {
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      metalness: 0.2,
      roughness: 0.28,
      clearcoat: 0.7,
    });
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.5,
    });
    this.ownMaterials.push(bodyMat, coneMat);

    const hoodGeo = new THREE.BoxGeometry(1.88, 0.66, 1.55);
    const cabGeo = new THREE.BoxGeometry(1.84, 0.62, 1.85);
    const bedGeo = new THREE.BoxGeometry(1.88, 0.62, 1.85);
    const glassGeo = new THREE.BoxGeometry(1.76, 0.56, 1.55);
    const roofGeo = new THREE.BoxGeometry(1.80, 0.10, 1.70);
    const lightbarGeo = new THREE.BoxGeometry(1.15, 0.10, 0.22);
    const bullbarGeo = new THREE.BoxGeometry(1.80, 0.36, 0.14);
    const coneGeo = new THREE.ConeGeometry(0.16, 0.48, 8);
    this.ownGeometries.push(
      hoodGeo,
      cabGeo,
      bedGeo,
      glassGeo,
      roofGeo,
      lightbarGeo,
      bullbarGeo,
      coneGeo,
    );

    const hood = new THREE.Mesh(hoodGeo, bodyMat);
    hood.position.set(0, 0.85, 1.55);
    hood.castShadow = true;
    const cabLower = new THREE.Mesh(cabGeo, bodyMat);
    cabLower.position.set(0, 0.84, 0.12);
    cabLower.castShadow = true;
    const rearBed = new THREE.Mesh(bedGeo, bodyMat);
    rearBed.position.set(0, 0.84, -1.65);
    rearBed.castShadow = true;

    const glass = new THREE.Mesh(glassGeo, materials.cabGlass);
    glass.position.set(0, 1.42, 0.16);
    glass.renderOrder = 2;
    const roof = new THREE.Mesh(roofGeo, bodyMat);
    roof.position.set(0, 1.72, 0.12);
    roof.castShadow = true;
    const lightbar = new THREE.Mesh(lightbarGeo, materials.beaconAmber);
    lightbar.position.set(0, 1.81, 0.12);
    const bullbar = new THREE.Mesh(bullbarGeo, materials.darkChassis);
    bullbar.position.set(0, 0.78, 2.38);

    this.pickupTruck.add(hood, cabLower, rearBed, glass, roof, lightbar, bullbar);

    // 4 Off-road Pickup Wheels
    [
      [-0.92, 1.48],
      [0.92, 1.48],
      [-0.92, -1.48],
      [0.92, -1.48],
    ].forEach(([tx, tz]) => {
      const w = createHeavyWheelAssembly(materials, 0.42, 0.26, false, this.ownGeometries);
      w.position.set(tx, 0.42, tz);
      this.pickupTruck.add(w);
    });

    // Driver inside 4x4 cab + Traffic cones on rear bed
    const driver = buildSeatDriver(materials, this.ownGeometries, 'white');
    driver.group.scale.setScalar(0.86);
    driver.group.position.set(0.38, 0.74, -0.02);
    this.pickupTruck.add(driver.group);

    [
      [-0.45, -1.55],
      [0.42, -1.72],
    ].forEach(([cx, cz]) => {
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(cx, 1.38, cz);
      cone.castShadow = true;
      this.pickupTruck.add(cone);
    });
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
    const hF = terrain.getHeightAt(x + _fwd.x * hl, z + _fwd.z * hl);
    const hB = terrain.getHeightAt(x - _fwd.x * hl, z - _fwd.z * hl);
    const hL = terrain.getHeightAt(x + _right.x * hw, z + _right.z * hw);
    const hR = terrain.getHeightAt(x - _right.x * hw, z - _right.z * hw);
    const hC = terrain.getHeightAt(x, z);

    obj.position.set(x, Math.max(hC, (hF + hB + hL + hR) * 0.25), z);
    obj.rotation.order = 'YXZ';
    obj.rotation.y = yaw;
    obj.rotation.x = THREE.MathUtils.clamp(Math.atan2(hB - hF, hl * 2), -0.35, 0.35);
    obj.rotation.z = THREE.MathUtils.clamp(Math.atan2(hR - hL, hw * 2), -0.35, 0.35);
  }

  public update(dt: number, elapsedSec: number, terrain: DynamicTerrain): void {
    // 1. Patrol Service Tanker Truck cruising quarry perimeter loop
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
    const patrolSpeed = 4.4;
    this.patrolYaw += THREE.MathUtils.clamp(yawDiff, -1.1 * dt, 1.1 * dt);
    this.patrolX += Math.sin(this.patrolYaw) * patrolSpeed * dt;
    this.patrolZ += Math.cos(this.patrolYaw) * patrolSpeed * dt;

    this.snapVehicleToTerrain(this.patrolTruck, this.patrolX, this.patrolZ, this.patrolYaw, terrain);

    this.patrolWheelAngle += (patrolSpeed * dt) / 0.56;
    for (let i = 0; i < this.patrolWheels.length; i++) {
      this.patrolWheels[i].rotation.x = this.patrolWheelAngle;
    }
    for (let i = 0; i < this.patrolFrontSteer.length; i++) {
      this.patrolFrontSteer[i].rotation.y = steerCmd;
    }
    this.patrolSteerWheel.rotation.z = -steerCmd * 2.2;
    this.patrolDriverHead.rotation.y = steerCmd * 0.4;
    this.patrolBeaconMat.emissiveIntensity = 0.8 + Math.max(0, Math.sin(elapsedSec * 8.0)) * 2.1;

    // 2. Vibratory Compactor Roller rolling slowly back & forth on East Grading Strip
    this.compactorPhase += dt * 0.36;
    const compOffset = Math.sin(this.compactorPhase) * 4.5;
    const compSpeed = Math.cos(this.compactorPhase) * 4.5 * 0.36;
    const cx = 29.5 + Math.sin(0.12) * compOffset;
    const cz = 16.5 + Math.cos(0.12) * compOffset;
    this.snapVehicleToTerrain(this.compactor, cx, cz, 0.12, terrain);
    this.compactorDrum.rotation.x += (compSpeed * dt) / 0.68;
    for (let i = 0; i < this.compactorRearWheels.length; i++) {
      this.compactorRearWheels[i].rotation.x += (compSpeed * dt) / 0.64;
    }
  }

  public getObstacles(): ProjectObstacle[] {
    return [
      { x: this.patrolX, z: this.patrolZ, radius: 4.5 },
      { x: this.compactor.position.x, z: this.compactor.position.z, radius: 3.8 },
      { x: -29.0, z: -14.5, radius: 4.2 },
      { x: -18.5, z: -8.5, radius: 3.5 },
    ];
  }

  public dispose(): void {
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
