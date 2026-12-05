import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain } from './terrainPhysics';
import { FleetVehicleCollider } from './projectVehicles';

// Reusable scratch vectors (Zero GC in update loop)
const _toTarget = new THREE.Vector3();

export type WorkerRole =
  | 'foreman'
  | 'safety'
  | 'surveyor'
  | 'marshal'
  | 'shovel'
  | 'grader'
  | 'mechanic'
  | 'spotter';

interface WorkerConfig {
  role: WorkerRole;
  x: number;
  z: number;
  yaw: number;
  helmet: 'white' | 'yellow' | 'blue';
  vest: 'orange' | 'lime';
  patrol?: [number, number][];
  walkSpeed?: number;
  phaseOffset: number;
}

interface WorkerRig {
  config: WorkerConfig;
  root: THREE.Group;
  hipGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  helmetGroup: THREE.Group;
  propGroup?: THREE.Group;
  x: number;
  z: number;
  yaw: number;
  homeX: number;
  homeZ: number;
  patrolIdx: number;
  walkPhase: number;
  isYielding: boolean;
  state: 'active' | 'down';
  downTimer: number;
  fallSide: number;
}

export interface WorkerThreatContext {
  excX: number;
  excZ: number;
  excSpeed?: number;
  truckX: number;
  truckZ: number;
  armPoints?: readonly THREE.Vector3[];
  armSpeed?: number;
  fleetColliders: readonly FleetVehicleCollider[];
}

export interface WorkerEmergencyContext {
  active: boolean;
  victimX: number;
  victimZ: number;
  ambulanceX: number;
  ambulanceZ: number;
  victimLoadedOnStretcher: boolean;
}

export class SiteWorkersManager {
  public readonly group = new THREE.Group();

  private readonly workers: WorkerRig[] = [];
  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];
  private injuredCount = 0;
  private newlyHitCount = 0;

  private readonly limeVestMat: THREE.MeshStandardMaterial;
  private readonly reflectiveMat: THREE.MeshStandardMaterial;
  private readonly blueHelmetMat: THREE.MeshStandardMaterial;
  private readonly bootMat: THREE.MeshStandardMaterial;
  private readonly gloveMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly batonGlowMat: THREE.MeshStandardMaterial;
  private readonly safetyGlassesMat: THREE.MeshStandardMaterial;

  // Shared human body & prop geometries
  private readonly shadowGeo: THREE.BufferGeometry;
  private readonly thighGeo: THREE.BufferGeometry;
  private readonly shinGeo: THREE.BufferGeometry;
  private readonly bootGeo: THREE.BufferGeometry;
  private readonly pelvisGeo: THREE.BufferGeometry;
  private readonly beltGeo: THREE.BufferGeometry;
  private readonly torsoGeo: THREE.BufferGeometry;
  private readonly vestGeo: THREE.BufferGeometry;
  private readonly stripeHGeo: THREE.BufferGeometry;
  private readonly stripeVGeo: THREE.BufferGeometry;
  private readonly upperArmGeo: THREE.BufferGeometry;
  private readonly forearmGeo: THREE.BufferGeometry;
  private readonly handGeo: THREE.BufferGeometry;
  private readonly neckGeo: THREE.BufferGeometry;
  private readonly headGeo: THREE.BufferGeometry;
  private readonly glassesGeo: THREE.BufferGeometry;
  private readonly helmetGeo: THREE.BufferGeometry;
  private readonly brimGeo: THREE.BufferGeometry;
  private readonly ridgeGeo: THREE.BufferGeometry;

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    this.limeVestMat = new THREE.MeshStandardMaterial({
      color: 0xa3e635,
      roughness: 0.62,
      metalness: 0.04,
    });
    this.reflectiveMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x94a3b8,
      emissiveIntensity: 0.25,
      metalness: 0.65,
      roughness: 0.25,
    });
    this.blueHelmetMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.28,
      metalness: 0.14,
    });
    this.bootMat = new THREE.MeshStandardMaterial({
      color: 0x261d17,
      roughness: 0.85,
      metalness: 0.08,
    });
    this.gloveMat = new THREE.MeshStandardMaterial({
      color: 0xb45309,
      roughness: 0.82,
      metalness: 0.05,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0x855e3c,
      roughness: 0.84,
      metalness: 0.02,
    });
    this.batonGlowMat = new THREE.MeshStandardMaterial({
      color: 0xff5a1f,
      emissive: 0xff4500,
      emissiveIntensity: 1.65,
      roughness: 0.25,
    });
    this.safetyGlassesMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.55,
      roughness: 0.14,
      clearcoat: 0.9,
    });

    this.ownMaterials.push(
      this.limeVestMat,
      this.reflectiveMat,
      this.blueHelmetMat,
      this.bootMat,
      this.gloveMat,
      this.woodMat,
      this.batonGlowMat,
      this.safetyGlassesMat,
    );

    // Pre-build shared human anatomy geometries
    this.shadowGeo = new THREE.PlaneGeometry(0.84, 0.84);
    this.shadowGeo.rotateX(-Math.PI / 2);

    this.thighGeo = new THREE.CylinderGeometry(0.072, 0.062, 0.42, 10);
    this.thighGeo.translate(0, -0.21, 0);

    this.shinGeo = new THREE.CylinderGeometry(0.060, 0.050, 0.38, 10);
    this.shinGeo.translate(0, -0.19, 0);

    this.bootGeo = new THREE.BoxGeometry(0.115, 0.105, 0.24);
    this.bootGeo.translate(0, -0.415, 0.045);

    this.pelvisGeo = new THREE.BoxGeometry(0.32, 0.14, 0.20);
    this.beltGeo = new THREE.BoxGeometry(0.34, 0.055, 0.215);

    this.torsoGeo = new THREE.CylinderGeometry(0.162, 0.142, 0.48, 12);
    this.torsoGeo.scale(1.14, 1.0, 0.72);
    this.torsoGeo.translate(0, 0.26, 0);

    this.vestGeo = new THREE.CylinderGeometry(0.172, 0.155, 0.41, 12);
    this.vestGeo.scale(1.16, 1.0, 0.76);
    this.vestGeo.translate(0, 0.24, 0);

    this.stripeHGeo = new THREE.CylinderGeometry(0.176, 0.168, 0.042, 12);
    this.stripeHGeo.scale(1.165, 1.0, 0.768);

    this.stripeVGeo = new THREE.BoxGeometry(0.04, 0.34, 0.25);

    this.upperArmGeo = new THREE.CylinderGeometry(0.054, 0.046, 0.26, 10);
    this.upperArmGeo.translate(0, -0.13, 0);

    this.forearmGeo = new THREE.CylinderGeometry(0.044, 0.036, 0.24, 10);
    this.forearmGeo.translate(0, -0.12, 0);

    this.handGeo = new THREE.SphereGeometry(0.044, 8, 8);
    this.handGeo.translate(0, -0.255, 0.01);

    this.neckGeo = new THREE.CylinderGeometry(0.046, 0.052, 0.09, 10);
    this.headGeo = new THREE.SphereGeometry(0.102, 14, 12);
    this.glassesGeo = new THREE.BoxGeometry(0.17, 0.042, 0.09);

    this.helmetGeo = new THREE.SphereGeometry(
      0.118,
      14,
      10,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.56,
    );
    this.brimGeo = new THREE.BoxGeometry(0.21, 0.016, 0.085);
    this.ridgeGeo = new THREE.BoxGeometry(0.032, 0.024, 0.205);

    this.ownGeometries.push(
      this.shadowGeo,
      this.thighGeo,
      this.shinGeo,
      this.bootGeo,
      this.pelvisGeo,
      this.beltGeo,
      this.torsoGeo,
      this.vestGeo,
      this.stripeHGeo,
      this.stripeVGeo,
      this.upperArmGeo,
      this.forearmGeo,
      this.handGeo,
      this.neckGeo,
      this.headGeo,
      this.glassesGeo,
      this.helmetGeo,
      this.brimGeo,
      this.ridgeGeo,
    );

    const configs: WorkerConfig[] = [
      // 1. Mandor Lapangan (Site Foreman) standing outside Site Office yard watching operations
      {
        role: 'foreman',
        x: -20.2,
        z: -1.4,
        yaw: 1.05,
        helmet: 'white',
        vest: 'orange',
        phaseOffset: 0.2,
      },
      // 2. Petugas K3 (Safety Officer) patrolling safe walkway between Site Office & Haul Road
      {
        role: 'safety',
        x: -18.8,
        z: -3.2,
        yaw: 0.85,
        helmet: 'white',
        vest: 'lime',
        patrol: [
          [-18.8, -3.2],
          [-15.2, -4.6],
          [-14.8, -1.0],
          [-18.4, 0.4],
        ],
        walkSpeed: 1.05,
        phaseOffset: 1.4,
      },
      // 3. Juru Ukur (Land Surveyor) with Optical Total Station Tripod beside Zone A Trench
      {
        role: 'surveyor',
        x: -8.6,
        z: 11.4,
        yaw: -0.78,
        helmet: 'white',
        vest: 'orange',
        phaseOffset: 2.3,
      },
      // 4. Signalman / Flagman directing Dump Truck haul road safely from the shoulder
      {
        role: 'marshal',
        x: 15.2,
        z: -10.6,
        yaw: -1.85,
        helmet: 'yellow',
        vest: 'lime',
        phaseOffset: 0.9,
      },
      // 5. Pekerja Lapangan 1 (Shovel Crew) grading/tamping along Zone E Embankment edge
      {
        role: 'shovel',
        x: 13.6,
        z: 4.4,
        yaw: 1.35,
        helmet: 'yellow',
        vest: 'orange',
        phaseOffset: 3.1,
      },
      // 6. Pekerja Teknis Pemadatan (Grading Inspector) walking west edge of Zone C Grading
      {
        role: 'grader',
        x: 22.6,
        z: 12.2,
        yaw: 0.05,
        helmet: 'blue',
        vest: 'lime',
        patrol: [
          [22.6, 12.2],
          [22.6, 20.4],
        ],
        walkSpeed: 0.92,
        phaseOffset: 4.2,
      },
      // 7. Mekanik Alat Berat (Yard Technician) inspecting fuel drums beside Site Office
      {
        role: 'mechanic',
        x: -19.2,
        z: -5.2,
        yaw: -2.2,
        helmet: 'blue',
        vest: 'orange',
        phaseOffset: 5.0,
      },
      // 8. Pengawas Kolam Retensi (Basin Spotter) observing Zone D Retention Basin rim
      {
        role: 'spotter',
        x: 5.4,
        z: 18.8,
        yaw: -0.95,
        helmet: 'yellow',
        vest: 'orange',
        phaseOffset: 2.7,
      },
      // 9. Operator Pencucian Emas (Gold Wash Plant Crew) tending Trommel at Mountain Gold Mine
      {
        role: 'mechanic',
        x: 88.2,
        z: 29.2,
        yaw: 0.72,
        helmet: 'yellow',
        vest: 'lime',
        phaseOffset: 1.8,
      },
      // 10. Pengawas Tambang Emas (Gold Mine Spotter) patrolling north bench beside portal & shed
      {
        role: 'foreman',
        x: 103.2,
        z: 14.8,
        yaw: -2.4,
        helmet: 'white',
        vest: 'orange',
        patrol: [
          [103.2, 14.8],
          [94.2, 13.6],
        ],
        walkSpeed: 0.85,
        phaseOffset: 3.7,
      },
    ];

    for (const cfg of configs) {
      const worker = this.buildWorker(cfg, materials, terrain);
      this.workers.push(worker);
      this.group.add(worker.root);
    }

    // Place standalone Yellow Surveying Total Station Tripod in front of Surveyor (-9.35, 12.15)
    this.buildSurveyTripod(-9.35, 12.15, terrain, materials);
  }

  private buildSurveyTripod(
    x: number,
    z: number,
    terrain: DynamicTerrain,
    materials: MaterialLibrary,
  ): void {
    const tripod = new THREE.Group();
    const gy = terrain.getHeightAt(x, z);
    tripod.position.set(x, gy, z);
    tripod.rotation.y = -0.78;

    const legGeo = new THREE.CylinderGeometry(0.018, 0.014, 1.38, 6);
    const headBaseGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12);
    const bodyGeo = new THREE.BoxGeometry(0.16, 0.22, 0.14);
    const lensGeo = new THREE.CylinderGeometry(0.042, 0.048, 0.19, 10);
    lensGeo.rotateX(Math.PI / 2);

    this.ownGeometries.push(legGeo, headBaseGeo, bodyGeo, lensGeo);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(legGeo, materials.yellowAccent);
      leg.position.set(Math.cos(a) * 0.24, 0.64, Math.sin(a) * 0.24);
      leg.rotation.z = Math.cos(a) * 0.34;
      leg.rotation.x = -Math.sin(a) * 0.34;
      leg.castShadow = true;
      tripod.add(leg);
    }

    const plate = new THREE.Mesh(headBaseGeo, materials.darkChassis);
    plate.position.y = 1.28;
    const body = new THREE.Mesh(bodyGeo, materials.yellowPaint);
    body.position.y = 1.42;
    body.castShadow = true;
    const lens = new THREE.Mesh(lensGeo, materials.gunmetalSteel);
    lens.position.set(0, 1.44, 0.05);

    tripod.add(plate, body, lens);
    this.group.add(tripod);
  }

  private buildWorker(
    cfg: WorkerConfig,
    materials: MaterialLibrary,
    terrain: DynamicTerrain,
  ): WorkerRig {
    const root = new THREE.Group();
    const gy = terrain.getHeightAt(cfg.x, cfg.z);
    root.position.set(cfg.x, gy, cfg.z);
    root.rotation.y = cfg.yaw;

    // Grounded soft contact shadow
    const shadow = new THREE.Mesh(this.shadowGeo, materials.contactShadow);
    shadow.position.y = 0.032;
    root.add(shadow);

    // Hip pivot at ~0.86m (top of legs)
    const hipGroup = new THREE.Group();
    hipGroup.position.y = 0.86;
    root.add(hipGroup);

    const pelvis = new THREE.Mesh(this.pelvisGeo, materials.operatorSuit);
    pelvis.position.y = 0.02;
    pelvis.castShadow = true;
    const belt = new THREE.Mesh(this.beltGeo, materials.darkChassis);
    belt.position.y = 0.08;
    hipGroup.add(pelvis, belt);

    // Build Articulated Left & Right Legs
    const createLeg = (sideX: number) => {
      const legHip = new THREE.Group();
      legHip.position.set(sideX, -0.02, 0);

      const thigh = new THREE.Mesh(this.thighGeo, materials.operatorSuit);
      thigh.castShadow = true;
      legHip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.41, 0);
      const shin = new THREE.Mesh(this.shinGeo, materials.operatorSuit);
      shin.castShadow = true;
      const boot = new THREE.Mesh(this.bootGeo, this.bootMat);
      boot.castShadow = true;
      knee.add(shin, boot);
      legHip.add(knee);

      return { legHip, knee };
    };

    const leftL = createLeg(0.095);
    const rightL = createLeg(-0.095);
    hipGroup.add(leftL.legHip, rightL.legHip);

    // Upper Torso + High-Vis Reflective Safety Vest
    const torsoGroup = new THREE.Group();
    torsoGroup.position.y = 0.08;
    hipGroup.add(torsoGroup);

    const vestMat = cfg.vest === 'lime' ? this.limeVestMat : materials.operatorVest;
    const shirt = new THREE.Mesh(this.torsoGeo, materials.operatorSuit);
    shirt.castShadow = true;
    const vest = new THREE.Mesh(this.vestGeo, vestMat);
    vest.castShadow = true;

    const stripeLow = new THREE.Mesh(this.stripeHGeo, this.reflectiveMat);
    stripeLow.position.y = 0.13;
    const stripeHigh = new THREE.Mesh(this.stripeHGeo, this.reflectiveMat);
    stripeHigh.position.y = 0.25;

    const stripeVLeft = new THREE.Mesh(this.stripeVGeo, this.reflectiveMat);
    stripeVLeft.position.set(0.095, 0.28, 0);
    const stripeVRight = new THREE.Mesh(this.stripeVGeo, this.reflectiveMat);
    stripeVRight.position.set(-0.095, 0.28, 0);

    torsoGroup.add(shirt, vest, stripeLow, stripeHigh, stripeVLeft, stripeVRight);

    // Articulated Head & Detailed Safety Hard Hat
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.56, 0.01);
    torsoGroup.add(headGroup);

    const neck = new THREE.Mesh(this.neckGeo, materials.operatorSkin);
    neck.position.y = -0.02;
    const skull = new THREE.Mesh(this.headGeo, materials.operatorSkin);
    skull.position.y = 0.08;
    skull.castShadow = true;
    const glasses = new THREE.Mesh(this.glassesGeo, this.safetyGlassesMat);
    glasses.position.set(0, 0.095, 0.065);

    const helmetMat =
      cfg.helmet === 'white'
        ? materials.safetyHelmet
        : cfg.helmet === 'blue'
          ? this.blueHelmetMat
          : materials.yellowAccent;

    const helmetGroup = new THREE.Group();
    const helmet = new THREE.Mesh(this.helmetGeo, helmetMat);
    helmet.position.y = 0.11;
    helmet.castShadow = true;
    const brim = new THREE.Mesh(this.brimGeo, helmetMat);
    brim.position.set(0, 0.115, 0.098);
    brim.rotation.x = 0.14;
    const ridge = new THREE.Mesh(this.ridgeGeo, helmetMat);
    ridge.position.set(0, 0.215, 0);

    helmetGroup.add(helmet, brim, ridge);
    headGroup.add(neck, skull, glasses, helmetGroup);

    // Articulated Left & Right Arms
    const createArm = (sideX: number) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(sideX, 0.44, 0);

      const upper = new THREE.Mesh(this.upperArmGeo, materials.operatorSuit);
      upper.castShadow = true;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.25, 0);
      const forearm = new THREE.Mesh(this.forearmGeo, materials.operatorSkin);
      forearm.castShadow = true;
      const hand = new THREE.Mesh(this.handGeo, this.gloveMat);
      elbow.add(forearm, hand);
      shoulder.add(elbow);

      return { shoulder, elbow };
    };

    const leftA = createArm(0.22);
    const rightA = createArm(-0.22);
    torsoGroup.add(leftA.shoulder, rightA.shoulder);

    // Role-Specific Tools attached to hands
    let propGroup: THREE.Group | undefined;
    if (cfg.role === 'marshal') {
      const handleGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8);
      const wandGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.28, 8);
      this.ownGeometries.push(handleGeo, wandGeo);

      [leftA.elbow, rightA.elbow].forEach((elbow) => {
        const handle = new THREE.Mesh(handleGeo, materials.darkChassis);
        handle.position.set(0, -0.27, 0.06);
        handle.rotation.x = Math.PI / 2;
        const wand = new THREE.Mesh(wandGeo, this.batonGlowMat);
        wand.position.set(0, -0.27, 0.25);
        wand.rotation.x = Math.PI / 2;
        elbow.add(handle, wand);
      });
    } else if (cfg.role === 'foreman' || cfg.role === 'safety' || cfg.role === 'surveyor') {
      // Clipboard in left hand
      const boardGeo = new THREE.BoxGeometry(0.22, 0.016, 0.29);
      const paperGeo = new THREE.BoxGeometry(0.18, 0.018, 0.24);
      this.ownGeometries.push(boardGeo, paperGeo);
      const board = new THREE.Mesh(boardGeo, this.woodMat);
      board.position.set(-0.04, -0.25, 0.11);
      const paper = new THREE.Mesh(paperGeo, materials.surveyStakeWhite);
      paper.position.set(-0.04, -0.244, 0.11);
      leftA.elbow.add(board, paper);

      // Walkie-talkie in right hand for foreman & safety
      if (cfg.role === 'foreman' || cfg.role === 'safety') {
        const radioGeo = new THREE.BoxGeometry(0.045, 0.12, 0.032);
        const antGeo = new THREE.CylinderGeometry(0.005, 0.007, 0.11, 6);
        this.ownGeometries.push(radioGeo, antGeo);
        const radio = new THREE.Mesh(radioGeo, materials.darkChassis);
        radio.position.set(0, -0.24, 0.04);
        const ant = new THREE.Mesh(antGeo, materials.darkChassis);
        ant.position.set(0.012, -0.15, 0.04);
        rightA.elbow.add(radio, ant);
      }
    } else if (cfg.role === 'shovel') {
      // Long construction shovel held across front
      propGroup = new THREE.Group();
      const shaftGeo = new THREE.CylinderGeometry(0.018, 0.020, 1.25, 8);
      const bladeGeo = new THREE.BoxGeometry(0.22, 0.28, 0.022);
      this.ownGeometries.push(shaftGeo, bladeGeo);
      const shaft = new THREE.Mesh(shaftGeo, this.woodMat);
      shaft.position.y = 0.08;
      shaft.castShadow = true;
      const blade = new THREE.Mesh(bladeGeo, materials.bucketSteel);
      blade.position.set(0, -0.64, 0.015);
      blade.rotation.x = 0.16;
      blade.castShadow = true;
      propGroup.add(shaft, blade);
      propGroup.position.set(0, 0.18, 0.28);
      torsoGroup.add(propGroup);
    } else if (cfg.role === 'mechanic') {
      const wrenchGeo = new THREE.BoxGeometry(0.035, 0.022, 0.34);
      this.ownGeometries.push(wrenchGeo);
      const wrench = new THREE.Mesh(wrenchGeo, materials.chromeRod);
      wrench.position.set(0, -0.26, 0.14);
      rightA.elbow.add(wrench);
    } else if (cfg.role === 'grader' || cfg.role === 'spotter') {
      // Red & white surveyor stadia rod held upright in right hand
      const rodGeo = new THREE.CylinderGeometry(0.020, 0.020, 1.75, 8);
      const tipGeo = new THREE.CylinderGeometry(0.023, 0.023, 0.35, 8);
      this.ownGeometries.push(rodGeo, tipGeo);
      const rod = new THREE.Mesh(rodGeo, materials.surveyStakeWhite);
      rod.position.set(0, -0.05, 0.06);
      rod.castShadow = true;
      const tip = new THREE.Mesh(tipGeo, materials.surveyStakeRed);
      tip.position.set(0, 0.65, 0.06);
      rightA.elbow.add(rod, tip);
    }

    return {
      config: cfg,
      root,
      hipGroup,
      torsoGroup,
      headGroup,
      leftLeg: leftL.legHip,
      rightLeg: rightL.legHip,
      leftKnee: leftL.knee,
      rightKnee: rightL.knee,
      leftArm: leftA.shoulder,
      rightArm: rightA.shoulder,
      leftElbow: leftA.elbow,
      rightElbow: rightA.elbow,
      helmetGroup,
      propGroup,
      x: cfg.x,
      z: cfg.z,
      yaw: cfg.yaw,
      homeX: cfg.x,
      homeZ: cfg.z,
      patrolIdx: 1,
      walkPhase: cfg.phaseOffset,
      isYielding: false,
      state: 'active',
      downTimer: 0,
      fallSide: 1,
    };
  }

  private turnTowards(current: number, target: number, rate: number, dt: number): number {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return current + THREE.MathUtils.clamp(diff, -rate * dt, rate * dt);
  }

  public getInjuredCount(): number {
    return this.injuredCount;
  }

  public getDownedVictimSnapshot(): {
    x: number;
    z: number;
    yaw: number;
    helmet: 'white' | 'yellow' | 'blue';
    vest: 'orange' | 'lime';
  } | null {
    for (let i = 0; i < this.workers.length; i++) {
      const w = this.workers[i];
      if (w.state === 'down') {
        return {
          x: w.x,
          z: w.z,
          yaw: w.yaw,
          helmet: w.config.helmet,
          vest: w.config.vest,
        };
      }
    }
    return null;
  }

  public finishEvacuation(terrain: DynamicTerrain): void {
    for (let i = 0; i < this.workers.length; i++) {
      const w = this.workers[i];
      if (w.state === 'down') {
        w.state = 'active';
        w.downTimer = 0;
        w.x = w.homeX;
        w.z = w.homeZ;
        w.yaw = w.config.yaw;
        w.patrolIdx = 1;
        w.root.visible = true;
        const gy = terrain.getHeightAt(w.x, w.z);
        w.root.position.set(w.x, gy, w.z);
        w.root.rotation.set(0, w.yaw, 0);
        w.helmetGroup.position.set(0, 0, 0);
        w.helmetGroup.rotation.set(0, 0, 0);
      }
    }
  }

  public resetAll(terrain: DynamicTerrain): void {
    this.injuredCount = 0;
    this.newlyHitCount = 0;
    for (let i = 0; i < this.workers.length; i++) {
      const w = this.workers[i];
      w.state = 'active';
      w.downTimer = 0;
      w.x = w.homeX;
      w.z = w.homeZ;
      w.yaw = w.config.yaw;
      w.patrolIdx = 1;
      w.isYielding = false;
      w.root.visible = true;
      const gy = terrain.getHeightAt(w.x, w.z);
      w.root.position.set(w.x, gy, w.z);
      w.root.rotation.set(0, w.yaw, 0);
      w.helmetGroup.position.set(0, 0, 0);
      w.helmetGroup.rotation.set(0, 0, 0);
    }
  }

  public update(
    dt: number,
    elapsedSec: number,
    terrain: DynamicTerrain,
    threats?: WorkerThreatContext,
    emergency?: WorkerEmergencyContext,
  ): number {
    this.newlyHitCount = 0;

    // Count active watching crowd slots when an ambulance evacuation is underway
    let activeObserverIdx = 0;
    let totalActiveObservers = 0;
    if (emergency?.active) {
      for (let i = 0; i < this.workers.length; i++) {
        if (this.workers[i].state === 'active') totalActiveObservers++;
      }
    }

    for (let i = 0; i < this.workers.length; i++) {
      const w = this.workers[i];
      const t = elapsedSec + w.config.phaseOffset;

      if (w.state === 'down') {
        if (emergency?.active) {
          if (emergency.victimLoadedOnStretcher) {
            w.root.visible = false;
          } else {
            w.root.visible = true;
            const gy = terrain.getHeightAt(w.x, w.z);
            w.root.position.set(w.x, gy + 0.14, w.z);
            w.root.rotation.set(Math.PI * 0.47, w.yaw, w.fallSide * 0.18);
            w.helmetGroup.position.set(w.fallSide * 0.34, -1.32, 0.24);
            w.helmetGroup.rotation.set(0.4, 0.3, w.fallSide * 0.72);
          }
          continue;
        }
        w.downTimer -= dt;
        if (w.downTimer <= 0) {
          w.state = 'active';
          w.x = w.homeX;
          w.z = w.homeZ;
          w.yaw = w.config.yaw;
          w.patrolIdx = 1;
          w.root.visible = true;
          const gy = terrain.getHeightAt(w.x, w.z);
          w.root.position.set(w.x, gy, w.z);
          w.root.rotation.set(0, w.yaw, 0);
          w.helmetGroup.position.set(0, 0, 0);
          w.helmetGroup.rotation.set(0, 0, 0);
        } else {
          const gy = terrain.getHeightAt(w.x, w.z);
          w.root.position.set(w.x, gy + 0.14, w.z);
          w.root.rotation.set(Math.PI * 0.47, w.yaw, w.fallSide * 0.18);
          w.helmetGroup.position.set(w.fallSide * 0.34, -1.32, 0.24);
          w.helmetGroup.rotation.set(0.4, 0.3, w.fallSide * 0.72);
          continue;
        }
      }

      // During ambulance evacuation: all uninjured site workers pause normal tasks & gather around to watch!
      if (emergency?.active) {
        const mySlot = activeObserverIdx++;
        const ambDx = emergency.ambulanceX - emergency.victimX;
        const ambDz = emergency.ambulanceZ - emergency.victimZ;
        const baseAwayAngle =
          Math.hypot(ambDx, ambDz) > 0.2
            ? Math.atan2(-ambDx, -ambDz)
            : 0;
        const span = Math.PI * 1.18;
        const frac = totalActiveObservers > 1 ? mySlot / (totalActiveObservers - 1) - 0.5 : 0;
        const slotAngle = baseAwayAngle + frac * span;
        const ringR = 5.6 + (mySlot % 2) * 1.4;
        let targetX = emergency.victimX + Math.sin(slotAngle) * ringR;
        let targetZ = emergency.victimZ + Math.cos(slotAngle) * ringR;

        // Keep safe clearance around parked/moving ambulance
        const dAmb = Math.hypot(targetX - emergency.ambulanceX, targetZ - emergency.ambulanceZ);
        if (dAmb < 4.2 && dAmb > 0.05) {
          targetX = emergency.ambulanceX + ((targetX - emergency.ambulanceX) / dAmb) * 4.4;
          targetZ = emergency.ambulanceZ + ((targetZ - emergency.ambulanceZ) / dAmb) * 4.4;
        }

        const dxT = targetX - w.x;
        const dzT = targetZ - w.z;
        const distT = Math.hypot(dxT, dzT);
        let isGatheringWalk = false;

        if (distT > 0.35) {
          const moveSpd = 2.75;
          const step = Math.min(distT, moveSpd * dt);
          const walkYaw = Math.atan2(dxT, dzT);
          w.yaw = this.turnTowards(w.yaw, walkYaw, 7.0, dt);
          w.x += (dxT / distT) * step;
          w.z += (dzT / distT) * step;
          w.walkPhase += dt * moveSpd * 4.4;
          isGatheringWalk = true;
        } else {
          // Turn directly toward victim/stretcher or departing ambulance
          const focusX = emergency.victimLoadedOnStretcher ? emergency.ambulanceX : emergency.victimX;
          const focusZ = emergency.victimLoadedOnStretcher ? emergency.ambulanceZ : emergency.victimZ;
          const lookYaw = Math.atan2(focusX - w.x, focusZ - w.z);
          w.yaw = this.turnTowards(w.yaw, lookYaw, 5.5, dt);
        }

        // Prevent gathering workers from walking through the ambulance body
        const curAmbDx = w.x - emergency.ambulanceX;
        const curAmbDz = w.z - emergency.ambulanceZ;
        const curAmbDist = Math.hypot(curAmbDx, curAmbDz);
        if (curAmbDist < 3.45 && curAmbDist > 0.01) {
          w.x = emergency.ambulanceX + (curAmbDx / curAmbDist) * 3.45;
          w.z = emergency.ambulanceZ + (curAmbDz / curAmbDist) * 3.45;
        }

        const gy = terrain.getHeightAt(w.x, w.z);
        w.root.position.set(w.x, gy, w.z);
        w.root.rotation.set(0, w.yaw, 0);

        if (isGatheringWalk) {
          const s = Math.sin(w.walkPhase);
          const c = Math.cos(w.walkPhase);
          w.hipGroup.position.y = 0.86 + Math.abs(c) * 0.035;
          w.leftLeg.rotation.x = s * 0.44;
          w.rightLeg.rotation.x = -s * 0.44;
          w.leftKnee.rotation.x = Math.max(0, -s * 0.50);
          w.rightKnee.rotation.x = Math.max(0, s * 0.50);
          w.torsoGroup.rotation.set(0.06, -s * 0.06, 0);
          w.headGroup.rotation.set(0, 0, 0);
          w.leftArm.rotation.set(-s * 0.4, 0, 0.08);
          w.rightArm.rotation.set(s * 0.4, 0, -0.08);
          w.leftElbow.rotation.x = -0.28;
          w.rightElbow.rotation.x = -0.28;
        } else {
          // Concerned attentive spectator stance watching paramedics & ambulance
          w.hipGroup.position.y = 0.86;
          w.leftLeg.rotation.x = THREE.MathUtils.damp(w.leftLeg.rotation.x, 0, 10, dt);
          w.rightLeg.rotation.x = THREE.MathUtils.damp(w.rightLeg.rotation.x, 0, 10, dt);
          w.leftKnee.rotation.x = THREE.MathUtils.damp(w.leftKnee.rotation.x, 0, 10, dt);
          w.rightKnee.rotation.x = THREE.MathUtils.damp(w.rightKnee.rotation.x, 0, 10, dt);
          w.torsoGroup.rotation.set(0.05, Math.sin(t * 0.65) * 0.05, 0);
          w.headGroup.rotation.set(0.08 + Math.sin(t * 0.9) * 0.04, Math.sin(t * 0.55) * 0.14, 0);
          if (i % 3 === 0) {
            w.rightArm.rotation.set(-0.62, 0, -0.18);
            w.rightElbow.rotation.x = -1.25;
            w.leftArm.rotation.set(-0.15, 0, 0.10);
            w.leftElbow.rotation.x = -0.35;
          } else {
            w.leftArm.rotation.set(-0.44, 0, 0.14);
            w.leftElbow.rotation.x = -0.75;
            w.rightArm.rotation.set(-0.44, 0, -0.14);
            w.rightElbow.rotation.x = -0.75;
          }
        }
        continue;
      }

      // 0. Detect direct impact by moving excavator chassis or swinging bucket/arm
      if (threats) {
        const gyNow = terrain.getHeightAt(w.x, w.z);
        const dExcBody = Math.hypot(w.x - threats.excX, w.z - threats.excZ);
        const excSpeed = threats.excSpeed ?? 0;
        let struck = dExcBody < 1.88 && excSpeed > 0.35;

        if (!struck && threats.armPoints && (threats.armSpeed ?? 0) > 0.45) {
          const count = Math.min(10, threats.armPoints.length);
          for (let a = 0; a < count; a++) {
            const pt = threats.armPoints[a];
            if (pt.y < gyNow - 0.35 || pt.y > gyNow + 1.95) continue;
            if (Math.hypot(w.x - pt.x, w.z - pt.z) < 0.74) {
              struck = true;
              break;
            }
          }
        }

        if (struck) {
          w.state = 'down';
          w.downTimer = 15.0;
          w.fallSide = i % 2 === 0 ? 1 : -1;
          w.yaw = Math.atan2(w.x - threats.excX, w.z - threats.excZ);
          this.injuredCount++;
          this.newlyHitCount++;
          w.root.position.set(w.x, gyNow + 0.14, w.z);
          w.root.rotation.set(Math.PI * 0.47, w.yaw, w.fallSide * 0.18);
          w.helmetGroup.position.set(w.fallSide * 0.34, -1.32, 0.24);
          w.helmetGroup.rotation.set(0.4, 0.3, w.fallSide * 0.72);
          continue;
        }
      }

      // 1. Check proximity to heavy machinery & quarry fleet so workers safely step back / yield
      let threatX = 0;
      let threatZ = 0;
      let minThreatDist = 999;

      if (threats) {
        const dExc = Math.hypot(w.x - threats.excX, w.z - threats.excZ);
        if (dExc < minThreatDist) {
          minThreatDist = dExc;
          threatX = threats.excX;
          threatZ = threats.excZ;
        }
        const dTruck = Math.hypot(w.x - threats.truckX, w.z - threats.truckZ);
        if (dTruck < minThreatDist) {
          minThreatDist = dTruck;
          threatX = threats.truckX;
          threatZ = threats.truckZ;
        }
        for (let j = 0; j < threats.fleetColliders.length; j++) {
          const fc = threats.fleetColliders[j];
          const dF = Math.hypot(w.x - fc.x, w.z - fc.z) - fc.halfW;
          if (dF < minThreatDist) {
            minThreatDist = dF;
            threatX = fc.x;
            threatZ = fc.z;
          }
        }
      }

      const dangerRadius = 3.6;
      w.isYielding = minThreatDist < dangerRadius;
      let isWalking = false;

      if (w.isYielding) {
        // Face approaching vehicle and step cautiously outward
        const awayX = w.x - threatX;
        const awayZ = w.z - threatZ;
        const len = Math.max(0.01, Math.hypot(awayX, awayZ));
        const lookYaw = Math.atan2(-awayX, -awayZ);
        w.yaw = this.turnTowards(w.yaw, lookYaw, 6.0, dt);
        if (minThreatDist < 2.95) {
          w.x += (awayX / len) * 1.45 * dt;
          w.z += (awayZ / len) * 1.45 * dt;
          w.walkPhase += dt * 7.5;
          isWalking = true;
        }
      } else if (w.config.patrol && w.config.patrol.length >= 2) {
        // Patrol walk cycle
        const wp = w.config.patrol[w.patrolIdx];
        _toTarget.set(wp[0] - w.x, 0, wp[1] - w.z);
        const dist = _toTarget.length();
        if (dist < 0.32) {
          w.patrolIdx = (w.patrolIdx + 1) % w.config.patrol.length;
        } else {
          const speed = w.config.walkSpeed ?? 1.0;
          const targetYaw = Math.atan2(_toTarget.x, _toTarget.z);
          w.yaw = this.turnTowards(w.yaw, targetYaw, 3.8, dt);
          w.x += (_toTarget.x / dist) * speed * dt;
          w.z += (_toTarget.z / dist) * speed * dt;
          w.walkPhase += dt * speed * 5.2;
          isWalking = true;
        }
      } else {
        // Gently return to assigned station if previously pushed back
        const dHome = Math.hypot(w.homeX - w.x, w.homeZ - w.z);
        if (dHome > 0.15) {
          const step = Math.min(dHome, 1.05 * dt);
          w.x += ((w.homeX - w.x) / dHome) * step;
          w.z += ((w.homeZ - w.z) / dHome) * step;
          w.walkPhase += dt * 5.2;
          isWalking = true;
        } else {
          w.yaw = this.turnTowards(w.yaw, w.config.yaw, 2.5, dt);
        }
      }

      // Snap worker boots cleanly to dynamic ground height
      const gy = terrain.getHeightAt(w.x, w.z);
      w.root.position.set(w.x, gy, w.z);
      w.root.rotation.set(0, w.yaw, 0);

      // 2. Skeletal joint animation (Walking vs Role Task Gestures)
      if (isWalking) {
        const s = Math.sin(w.walkPhase);
        const c = Math.cos(w.walkPhase);
        w.hipGroup.position.y = 0.86 + Math.abs(c) * 0.035;
        w.leftLeg.rotation.x = s * 0.46;
        w.rightLeg.rotation.x = -s * 0.46;
        w.leftKnee.rotation.x = Math.max(0, -s * 0.52);
        w.rightKnee.rotation.x = Math.max(0, s * 0.52);

        w.torsoGroup.rotation.x = 0.05;
        w.torsoGroup.rotation.y = -s * 0.07;
        w.headGroup.rotation.y = Math.sin(t * 0.7) * 0.22;

        if (w.config.role === 'safety') {
          w.leftArm.rotation.x = -0.78;
          w.leftArm.rotation.z = 0.08;
          w.leftElbow.rotation.x = -0.82;
          w.rightArm.rotation.x = s * 0.35;
          w.rightArm.rotation.z = -0.08;
          w.rightElbow.rotation.x = -0.25;
        } else if (w.config.role === 'grader') {
          w.leftArm.rotation.x = -s * 0.38;
          w.leftArm.rotation.z = 0.08;
          w.leftElbow.rotation.x = -0.22;
          w.rightArm.rotation.x = -0.58;
          w.rightArm.rotation.z = -0.06;
          w.rightElbow.rotation.x = -0.85;
        } else {
          w.leftArm.rotation.x = -s * 0.42;
          w.leftArm.rotation.z = 0.08;
          w.leftElbow.rotation.x = -0.25;
          w.rightArm.rotation.x = s * 0.42;
          w.rightArm.rotation.z = -0.08;
          w.rightElbow.rotation.x = -0.25;
        }
        continue;
      }

      // Reset legs when standing
      w.hipGroup.position.y = 0.86;
      w.leftLeg.rotation.x = THREE.MathUtils.damp(w.leftLeg.rotation.x, 0, 10, dt);
      w.rightLeg.rotation.x = THREE.MathUtils.damp(w.rightLeg.rotation.x, 0, 10, dt);
      w.leftKnee.rotation.x = THREE.MathUtils.damp(w.leftKnee.rotation.x, 0, 10, dt);
      w.rightKnee.rotation.x = THREE.MathUtils.damp(w.rightKnee.rotation.x, 0, 10, dt);

      if (w.isYielding) {
        // Raised stop/caution hand gesture when machine gets close
        w.torsoGroup.rotation.set(0, 0, 0);
        w.headGroup.rotation.set(-0.08, 0, 0);
        w.rightArm.rotation.set(-2.35, 0, -0.22);
        w.rightElbow.rotation.x = -0.35 + Math.sin(t * 9.0) * 0.14;
        w.leftArm.rotation.set(-0.25, 0, 0.20);
        w.leftElbow.rotation.x = -0.4;
        continue;
      }

      // Role-specific idle & working gestures
      switch (w.config.role) {
        case 'marshal': {
          // Traffic marshaler alternating directing signals with batons
          const wave = Math.sin(t * 4.6);
          const sweep = Math.cos(t * 2.3);
          w.torsoGroup.rotation.x = 0.04;
          w.torsoGroup.rotation.y = sweep * 0.18;
          w.headGroup.rotation.y = sweep * 0.25;
          w.rightArm.rotation.set(-1.45 + wave * 0.45, 0, -0.35 - Math.abs(wave) * 0.25);
          w.rightElbow.rotation.x = -0.55 - wave * 0.35;
          w.leftArm.rotation.set(-1.15 - wave * 0.30, 0, 0.35);
          w.leftElbow.rotation.x = -0.45 + wave * 0.25;
          break;
        }
        case 'foreman': {
          // Checking clipboard & speaking into walkie-talkie while scanning site
          const radioCycle = Math.max(0, Math.sin(t * 0.65));
          w.torsoGroup.rotation.x = 0.03;
          w.torsoGroup.rotation.y = Math.sin(t * 0.42) * 0.22;
          w.headGroup.rotation.y = Math.sin(t * 0.85) * 0.35;
          w.headGroup.rotation.x = -0.05 + radioCycle * 0.08;
          w.leftArm.rotation.set(-0.78, 0, 0.12);
          w.leftElbow.rotation.x = -0.82;
          w.rightArm.rotation.set(-0.55 - radioCycle * 0.68, 0, -0.14);
          w.rightElbow.rotation.x = -0.55 - radioCycle * 0.95;
          break;
        }
        case 'surveyor': {
          // Bending gently near total station & writing measurements
          const nod = Math.sin(t * 1.4);
          w.torsoGroup.rotation.x = 0.08;
          w.torsoGroup.rotation.y = Math.sin(t * 0.5) * 0.12;
          w.headGroup.rotation.x = 0.12 + nod * 0.10;
          w.headGroup.rotation.y = Math.sin(t * 0.6) * 0.18;
          w.leftArm.rotation.set(-0.76, 0, 0.14);
          w.leftElbow.rotation.x = -0.85;
          w.rightArm.rotation.set(-0.62, 0, -0.22);
          w.rightElbow.rotation.x = -0.95 + Math.sin(t * 5.2) * 0.14;
          break;
        }
        case 'shovel': {
          // Rhythmic earth-tamping / digging motion with construction shovel
          const dig = Math.sin(t * 2.6);
          w.torsoGroup.rotation.x = 0.16 + dig * 0.14;
          w.torsoGroup.rotation.y = dig * 0.12;
          w.headGroup.rotation.x = 0.20 + dig * 0.08;
          w.leftArm.rotation.set(-0.85 + dig * 0.24, 0, 0.16);
          w.leftElbow.rotation.x = -0.68;
          w.rightArm.rotation.set(-0.75 + dig * 0.26, 0, -0.16);
          w.rightElbow.rotation.x = -0.78;
          if (w.propGroup) {
            w.propGroup.position.set(0, 0.12 - dig * 0.12, 0.30 + dig * 0.04);
            w.propGroup.rotation.x = 0.26 + dig * 0.18;
          }
          break;
        }
        case 'mechanic': {
          // Leaning & tightening valve/bolt with chrome wrench beside fuel drums
          const turn = Math.sin(t * 3.8);
          w.torsoGroup.rotation.x = 0.22;
          w.torsoGroup.rotation.y = Math.sin(t * 0.7) * 0.10;
          w.headGroup.rotation.x = 0.18;
          w.leftArm.rotation.set(-0.45, 0, 0.12);
          w.leftElbow.rotation.x = -0.60;
          w.rightArm.rotation.set(-0.92 + turn * 0.14, 0, -0.12);
          w.rightElbow.rotation.x = -0.88 + turn * 0.26;
          break;
        }
        case 'spotter': {
          // Holding stadia rod & gesturing toward Retention Basin pit
          const gest = Math.sin(t * 1.9);
          w.torsoGroup.rotation.x = 0.03;
          w.torsoGroup.rotation.y = Math.sin(t * 0.55) * 0.20;
          w.headGroup.rotation.y = Math.sin(t * 0.9) * 0.32;
          w.rightArm.rotation.set(-0.56, 0, -0.10);
          w.rightElbow.rotation.x = -0.88;
          w.leftArm.rotation.set(-0.85 + gest * 0.25, 0, 0.22);
          w.leftElbow.rotation.x = -0.45 - gest * 0.20;
          break;
        }
        default: {
          w.torsoGroup.rotation.set(0, 0, 0);
          w.headGroup.rotation.y = Math.sin(t * 0.8) * 0.25;
          w.leftArm.rotation.set(-0.1, 0, 0.08);
          w.leftElbow.rotation.x = -0.15;
          w.rightArm.rotation.set(-0.1, 0, -0.08);
          w.rightElbow.rotation.x = -0.15;
        }
      }
    }
    return this.newlyHitCount;
  }

  public dispose(): void {
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
  }
}
