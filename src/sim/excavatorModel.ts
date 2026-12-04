import * as THREE from 'three';
import { BucketTypeId, EngineState } from '../types/simulator';
import { MaterialLibrary } from './materials';

const _worldA = new THREE.Vector3();
const _worldB = new THREE.Vector3();
const _localDir = new THREE.Vector3();
const _dummy = new THREE.Object3D();

// Zero-GC helpers for real-time 2-bone operator arm IK in cabGroup space
const _ikShoulder = new THREE.Vector3();
const _ikWrist = new THREE.Vector3();
const _ikElbow = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikBend = new THREE.Vector3();
const _ikUp = new THREE.Vector3(0, 1, 0);
const _ikZero = new THREE.Vector3(0, 0, 0);
const _ikMat = new THREE.Matrix4();
const _ikEuler = new THREE.Euler();
const _ikQuat = new THREE.Quaternion();

const ARM_UPPER_LEN = 0.385;
const ARM_FOREARM_LEN = 0.375;

const TRACK_SHOE_COUNT = 44;
const TRACK_HALF_LEN = 1.80; // Straight track run half-length (total track length = 4.45m)
const TRACK_RADIUS = 0.425; // Sprocket / Idler pitch radius

function createCylinderPair(
  barrelLen: number,
  barrelRadius: number,
  rodLen: number,
  rodRadius: number,
  materials: MaterialLibrary,
) {
  const barrelPivot = new THREE.Group();
  const barrelGeo = new THREE.CylinderGeometry(barrelRadius, barrelRadius, barrelLen, 16);
  barrelGeo.rotateX(Math.PI / 2);
  barrelGeo.translate(0, 0, barrelLen * 0.5);
  const barrelMesh = new THREE.Mesh(barrelGeo, materials.darkChassis);
  barrelMesh.castShadow = true;
  barrelPivot.add(barrelMesh);

  const capGeo = new THREE.CylinderGeometry(barrelRadius * 1.24, barrelRadius * 1.24, 0.18, 16);
  capGeo.rotateX(Math.PI / 2);
  capGeo.translate(0, 0, barrelLen - 0.06);
  barrelPivot.add(new THREE.Mesh(capGeo, materials.gunmetalSteel));

  const wiperRing = new THREE.Mesh(
    new THREE.CylinderGeometry(rodRadius * 1.22, rodRadius * 1.22, 0.05, 14).rotateX(Math.PI / 2),
    materials.brassFitting,
  );
  wiperRing.position.set(0, 0, barrelLen + 0.04);
  barrelPivot.add(wiperRing);

  const baseEye = new THREE.Mesh(
    new THREE.CylinderGeometry(barrelRadius * 1.15, barrelRadius * 1.15, barrelRadius * 2.2, 12),
    materials.gunmetalSteel,
  );
  baseEye.rotation.z = Math.PI / 2;
  barrelPivot.add(baseEye);

  // Rigid steel hydraulic feed pipe strapped along barrel side + clamps & brass ports
  const feedPipeGeo = new THREE.CylinderGeometry(0.016, 0.016, Math.max(0.4, barrelLen - 0.24), 8);
  feedPipeGeo.rotateX(Math.PI / 2);
  feedPipeGeo.translate(barrelRadius * 1.16, barrelRadius * 0.25, barrelLen * 0.5);
  barrelPivot.add(new THREE.Mesh(feedPipeGeo, materials.chromeRod));

  [0.24, barrelLen - 0.20].forEach((cz) => {
    const port = new THREE.Mesh(
      new THREE.BoxGeometry(barrelRadius * 0.55, 0.055, 0.065),
      materials.brassFitting,
    );
    port.position.set(barrelRadius * 0.98, barrelRadius * 0.22, cz);
    barrelPivot.add(port);

    const clamp = new THREE.Mesh(
      new THREE.CylinderGeometry(barrelRadius * 1.08, barrelRadius * 1.08, 0.045, 14).rotateX(Math.PI / 2),
      materials.gunmetalSteel,
    );
    clamp.position.set(0, 0, cz);
    barrelPivot.add(clamp);
  });

  const rodPivot = new THREE.Group();
  const rodGeo = new THREE.CylinderGeometry(rodRadius, rodRadius, rodLen, 14);
  rodGeo.rotateX(Math.PI / 2);
  rodGeo.translate(0, 0, rodLen * 0.5);
  const rodMesh = new THREE.Mesh(rodGeo, materials.chromeRod);
  rodMesh.castShadow = true;
  rodPivot.add(rodMesh);

  const eyeGeo = new THREE.CylinderGeometry(rodRadius * 1.72, rodRadius * 1.72, rodRadius * 2.5, 12);
  eyeGeo.rotateZ(Math.PI / 2);
  rodPivot.add(new THREE.Mesh(eyeGeo, materials.gunmetalSteel));

  return { barrelPivot, rodPivot };
}

function createRoundedHole(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
  topFrontInset = 0,
): THREE.Path {
  // Clockwise path for Three.js Shape.holes
  const p = new THREE.Path();
  p.moveTo(x0 + r, y0);
  p.lineTo(x0 + r, y0);
  p.quadraticCurveTo(x0, y0, x0, y0 + r);
  p.lineTo(x0, y1 - r);
  p.quadraticCurveTo(x0, y1, x0 + r, y1);
  p.lineTo(x1 - topFrontInset - r, y1);
  p.quadraticCurveTo(x1 - topFrontInset, y1, x1 - topFrontInset + r * 0.15, y1 - r);
  p.lineTo(x1, y0 + r);
  p.quadraticCurveTo(x1, y0, x1 - r, y0);
  p.closePath();
  return p;
}

export class ExcavatorModel {
  public readonly root = new THREE.Group();
  public readonly chassisPivot = new THREE.Group();
  public readonly turret = new THREE.Group();

  public readonly boomPivot = new THREE.Group();
  public readonly stickPivot = new THREE.Group();
  public readonly bucketPivot = new THREE.Group();

  // Anchors for soil physics, ground contact & cameras
  public readonly bucketTeethAnchor = new THREE.Object3D();
  public readonly bucketTeethLeftAnchor = new THREE.Object3D();
  public readonly bucketTeethRightAnchor = new THREE.Object3D();
  public readonly bucketBottomAnchor = new THREE.Object3D();
  public readonly bucketBottomLeftAnchor = new THREE.Object3D();
  public readonly bucketBottomRightAnchor = new THREE.Object3D();
  public readonly bucketBackAnchor = new THREE.Object3D();
  public readonly bucketDumpAnchor = new THREE.Object3D();
  public readonly grappleGrabAnchor = new THREE.Object3D();
  public readonly boomLowerAnchor = new THREE.Object3D();
  public readonly boomMidAnchor = new THREE.Object3D();
  public readonly stickUpperAnchor = new THREE.Object3D();
  public readonly stickMidAnchor = new THREE.Object3D();
  public readonly cabCamAnchor = new THREE.Object3D();
  public readonly bucketCamAnchor = new THREE.Object3D();
  public readonly exhaustTipAnchor = new THREE.Object3D();
  public readonly exhaustDirAnchor = new THREE.Object3D();
  public readonly engineSmokeAnchor = new THREE.Object3D();
  public readonly hydraulicLeakAnchor = new THREE.Object3D();

  // Animated articulated track shoe InstancedMeshes
  private readonly leftTrackShoes: THREE.InstancedMesh;
  private readonly rightTrackShoes: THREE.InstancedMesh;
  private leftTrackPhase = 0;
  private rightTrackPhase = 0;

  // Dynamic visual sub-elements
  private readonly bucketVariantGroups: Record<BucketTypeId, THREE.Group> = {
    standard: new THREE.Group(),
    trenching: new THREE.Group(),
    grading: new THREE.Group(),
    rock_heavy: new THREE.Group(),
    log_grapple: new THREE.Group(),
  };
  private readonly grappleFrontJawPivot = new THREE.Group();
  private readonly grappleRearJawPivot = new THREE.Group();
  private grappleClampCylRod: THREE.Mesh | null = null;
  private readonly dirtMoundGroup: THREE.Group;
  private readonly dirtCoreMesh: THREE.Mesh;
  private readonly dirtClods: { mesh: THREE.Mesh; threshold: number; targetScale: THREE.Vector3; baseY: number }[] = [];
  private readonly leftJoystick = new THREE.Group();
  private readonly rightJoystick = new THREE.Group();
  private readonly leftTravelLever = new THREE.Group();
  private readonly rightTravelLever = new THREE.Group();
  private readonly operatorTorsoGroup = new THREE.Group();
  private readonly operatorHeadGroup = new THREE.Group();
  private readonly operatorLeftUpperArm = new THREE.Group();
  private readonly operatorRightUpperArm = new THREE.Group();
  private readonly operatorLeftForearm = new THREE.Group();
  private readonly operatorRightForearm = new THREE.Group();
  private readonly operatorLeftHand = new THREE.Group();
  private readonly operatorRightHand = new THREE.Group();
  private readonly operatorLeftThumb = new THREE.Group();
  private readonly operatorRightThumb = new THREE.Group();
  private readonly operatorLeftBoot = new THREE.Group();
  private readonly operatorRightBoot = new THREE.Group();
  private readonly beaconLightMesh: THREE.Mesh;

  // Hydraulic cylinder pairs
  private readonly boomCylLeftBarrel: THREE.Group;
  private readonly boomCylLeftRod: THREE.Group;
  private readonly boomCylLeftTarget = new THREE.Object3D();
  private readonly boomCylRightBarrel: THREE.Group;
  private readonly boomCylRightRod: THREE.Group;
  private readonly boomCylRightTarget = new THREE.Object3D();

  private readonly stickCylBarrel: THREE.Group;
  private readonly stickCylRod: THREE.Group;
  private readonly stickCylTarget = new THREE.Object3D();

  // 4-Bar Bucket Linkage
  private readonly bucketCylBarrel: THREE.Group;
  private readonly bucketCylRod: THREE.Group;
  private readonly linkagePinGroup = new THREE.Group();
  private readonly idlerLinkGroup = new THREE.Group();
  private readonly powerLinkGroup = new THREE.Group();

  // Cab door, windshield wiper & interactive cab switches (stop kontak)
  private readonly cabDoorPivot = new THREE.Group();
  private readonly wiperPivot = new THREE.Group();
  private cabDomeLight!: THREE.PointLight;
  private readonly doorSwitchRocker = new THREE.Group();
  private readonly lightsSwitchRocker = new THREE.Group();
  private readonly wiperSwitchRocker = new THREE.Group();
  private readonly doorSwitchLedMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.08,
    roughness: 0.35,
  });
  private readonly lightsSwitchLedMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xfbbf24,
    emissiveIntensity: 2.2,
    roughness: 0.35,
  });
  private readonly wiperSwitchLedMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x34d399,
    emissiveIntensity: 0.08,
    roughness: 0.35,
  });
  private readonly starterKeyPivot = new THREE.Group();
  private readonly sideStarterKeyPivot = new THREE.Group();
  private readonly starterLedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 0.55,
    roughness: 0.3,
  });
  private readonly cabInteractiveMeshes: THREE.Object3D[] = [];
  private doorOpenAnim = 0;
  private wiperPhase = 0;
  private wiperAngle = 0.56;
  private starterKeyAngle = 0;

  // Work lights
  private readonly workSpotLight: THREE.SpotLight;
  private readonly workLightTarget = new THREE.Object3D();
  private readonly workLightMeshes: THREE.Mesh[] = [];
  private lightsEnabled = true;

  // Physical damage visual layers (body scuffs/dents, engine soot, hydraulic oil leaks, bucket wear)
  private readonly ownDamageGeos: THREE.BufferGeometry[] = [];
  private readonly ownDamageMats: THREE.Material[] = [];
  private readonly scrapeMat: THREE.MeshStandardMaterial;
  private readonly dentSteelMat: THREE.MeshStandardMaterial;
  private readonly engineSootMat: THREE.MeshStandardMaterial;
  private readonly hydraulicOilMat: THREE.MeshStandardMaterial;
  private readonly bucketWearMat: THREE.MeshStandardMaterial;
  private readonly bodyDamageGroup = new THREE.Group();
  private readonly engineDamageGroup = new THREE.Group();
  private readonly hydraulicDamageGroup = new THREE.Group();
  private readonly bucketDamageGroups: THREE.Group[] = [];
  private rearBumperMesh: THREE.Mesh | null = null;
  private topEngineHoodMesh: THREE.Mesh | null = null;
  private cabRightSkirtDentMesh: THREE.Mesh | null = null;
  private lastDamageSig = '';

  // 1:1 Joint angles (radians)
  public swingAngle = 0;
  public boomAngle = -0.38;
  public stickAngle = 0.68;
  public bucketAngle = -0.35;

  constructor(materials: MaterialLibrary) {
    this.scrapeMat = new THREE.MeshStandardMaterial({
      color: 0x3b3835,
      roughness: 0.78,
      metalness: 0.52,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.dentSteelMat = new THREE.MeshStandardMaterial({
      color: 0x524b44,
      roughness: 0.58,
      metalness: 0.72,
      transparent: true,
      opacity: 0,
    });
    this.engineSootMat = new THREE.MeshStandardMaterial({
      color: 0x161514,
      roughness: 0.94,
      metalness: 0.08,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.hydraulicOilMat = new THREE.MeshStandardMaterial({
      color: 0x1a140d,
      roughness: 0.14,
      metalness: 0.28,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.bucketWearMat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      roughness: 0.42,
      metalness: 0.82,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.ownDamageMats.push(
      this.scrapeMat,
      this.dentSteelMat,
      this.engineSootMat,
      this.hydraulicOilMat,
      this.bucketWearMat,
    );

    this.root.add(this.chassisPivot);

    // Contact shadow plane matched to 1:1 undercarriage footprint
    const shadowGeo = new THREE.PlaneGeometry(5.6, 6.8);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMesh = new THREE.Mesh(shadowGeo, materials.contactShadow);
    shadowMesh.position.y = 0.035;
    this.chassisPivot.add(shadowMesh);

    // 1. 1:1 UNDERCARRIAGE WITH ARTICULATED TRACK SHOES
    const { leftShoes, rightShoes } = this.buildUndercarriage(materials);
    this.leftTrackShoes = leftShoes;
    this.rightTrackShoes = rightShoes;
    this.updateTrackShoesMesh(this.leftTrackShoes, 0);
    this.updateTrackShoesMesh(this.rightTrackShoes, 0);

    // 2. 1:1 UPPER HOUSE, ENGINE DECK & LEFT-SIDE OPERATOR CAB (+X = Left when facing +Z)
    this.turret.position.set(0, 0.94, 0);
    this.chassisPivot.add(this.turret);
    this.beaconLightMesh = this.buildTurretAndCab(materials);

    // 3. 1:1 LONG-REACH MAIN BOOM (6.50m length, centered slightly right of left cab at x = -0.14)
    this.boomPivot.position.set(-0.14, 0.72, 0.42);
    this.turret.add(this.boomPivot);
    this.buildBoom(materials);
    this.boomLowerAnchor.position.set(0, 1.30, 1.35);
    this.boomMidAnchor.position.set(0, 2.35, 3.05);
    this.boomPivot.add(this.boomLowerAnchor, this.boomMidAnchor);

    // 4. 1:1 ELONGATED DIPPER STICK / SENDOK ARM (3.65m length, at boom tip (0, 3.05, 5.75))
    this.stickPivot.position.set(0, 3.05, 5.75);
    this.boomPivot.add(this.stickPivot);
    this.buildStick(materials);
    this.stickUpperAnchor.position.set(0, -0.45, 0.10);
    this.stickMidAnchor.position.set(0, -1.85, 0.14);
    this.stickPivot.add(this.stickUpperAnchor, this.stickMidAnchor);

    // 5. 1:1 ELONGATED ROCK/TRENCHING BUCKET (at stick tip (0, -3.65, 0.20))
    this.bucketPivot.position.set(0, -3.65, 0.20);
    this.stickPivot.add(this.bucketPivot);
    const { group: dirtGroup, core: dirtCore } = this.buildBucket(materials);
    this.dirtMoundGroup = dirtGroup;
    this.dirtCoreMesh = dirtCore;

    // 6. HYDRAULIC CYLINDERS (Beefed-Up Twin Front Boom, Stick, Bucket + 4-Bar Linkage)
    const boomLeft = createCylinderPair(1.78, 0.125, 1.92, 0.072, materials);
    this.boomCylLeftBarrel = boomLeft.barrelPivot;
    this.boomCylLeftRod = boomLeft.rodPivot;
    this.boomCylLeftBarrel.position.set(0.22, 0.34, 1.22);
    this.turret.add(this.boomCylLeftBarrel);
    this.boomCylLeftTarget.position.set(0.34, 1.66, 2.45);
    this.boomPivot.add(this.boomCylLeftTarget);
    this.boomCylLeftTarget.add(this.boomCylLeftRod);

    const boomRight = createCylinderPair(1.78, 0.125, 1.92, 0.072, materials);
    this.boomCylRightBarrel = boomRight.barrelPivot;
    this.boomCylRightRod = boomRight.rodPivot;
    this.boomCylRightBarrel.position.set(-0.50, 0.34, 1.22);
    this.turret.add(this.boomCylRightBarrel);
    this.boomCylRightTarget.position.set(-0.34, 1.66, 2.45);
    this.boomPivot.add(this.boomCylRightTarget);
    this.boomCylRightTarget.add(this.boomCylRightRod);

    const stickCyl = createCylinderPair(2.10, 0.11, 2.05, 0.064, materials);
    this.stickCylBarrel = stickCyl.barrelPivot;
    this.stickCylRod = stickCyl.rodPivot;
    this.stickCylBarrel.position.set(0, 2.95, 2.45);
    this.boomPivot.add(this.stickCylBarrel);
    this.stickCylTarget.position.set(0, 0.72, -0.18);
    this.stickPivot.add(this.stickCylTarget);
    this.stickCylTarget.add(this.stickCylRod);

    // Bucket Cylinder + 4-Bar Linkage attached to elongated Stick
    const bucketCyl = createCylinderPair(1.75, 0.09, 1.65, 0.052, materials);
    this.bucketCylBarrel = bucketCyl.barrelPivot;
    this.bucketCylRod = bucketCyl.rodPivot;
    this.bucketCylBarrel.position.set(0, -0.68, 0.38);
    this.stickPivot.add(this.bucketCylBarrel);

    this.stickPivot.add(this.linkagePinGroup);
    this.linkagePinGroup.add(this.bucketCylRod);

    const linkPinGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.44, 12);
    linkPinGeo.rotateZ(Math.PI / 2);
    this.linkagePinGroup.add(new THREE.Mesh(linkPinGeo, materials.gunmetalSteel));

    // Twin Idler Links (anchored at stick nose (0, -3.02, 0.14) -> linkagePin)
    this.idlerLinkGroup.position.set(0, -3.02, 0.14);
    this.stickPivot.add(this.idlerLinkGroup);
    const idlerBarGeo = new THREE.BoxGeometry(0.06, 0.12, 0.62);
    idlerBarGeo.translate(0, 0, 0.31);
    [-0.14, 0.14].forEach((ix) => {
      const bar = new THREE.Mesh(idlerBarGeo, materials.yellowAccent);
      bar.position.x = ix;
      bar.castShadow = true;
      this.idlerLinkGroup.add(bar);
    });

    // Power Dog-Bone Link (linkagePin -> bucket clevis ear)
    this.stickPivot.add(this.powerLinkGroup);
    const powerBarGeo = new THREE.BoxGeometry(0.14, 0.12, 0.62);
    powerBarGeo.translate(0, 0, 0.31);
    const powerBar = new THREE.Mesh(powerBarGeo, materials.gunmetalSteel);
    powerBar.castShadow = true;
    this.powerLinkGroup.add(powerBar);

    // 7. WORK FLOODLIGHT (mounted on Left-side Cab roof)
    this.workSpotLight = new THREE.SpotLight(0xfff4d6, 46, 58, Math.PI / 4, 0.45, 1.3);
    this.workSpotLight.position.set(0.78, 2.95, 1.12);
    this.workLightTarget.position.set(-0.14, -1.5, 9.5);
    this.turret.add(this.workSpotLight);
    this.turret.add(this.workLightTarget);
    this.workSpotLight.target = this.workLightTarget;

    // 1:1 Camera Anchors (Cab on LEFT +X = +0.80, eye seated well back from windshield)
    this.cabCamAnchor.position.set(0.78, 1.48, 0.00);
    this.turret.add(this.cabCamAnchor);

    this.bucketCamAnchor.position.set(-2.4, -2.25, -1.45);
    this.stickPivot.add(this.bucketCamAnchor);

    // 8. 3D Physical Damage Overlay Meshes (hidden until wear/collision occurs)
    this.buildDamageVisualOverlays();

    this.applyJointAngles();
  }

  private buildUndercarriage(materials: MaterialLibrary) {
    const frameGeo = new THREE.BoxGeometry(2.1, 0.34, 1.95);
    const frameMesh = new THREE.Mesh(frameGeo, materials.darkChassis);
    frameMesh.position.set(0, 0.58, 0);
    frameMesh.castShadow = true;
    frameMesh.receiveShadow = true;
    this.chassisPivot.add(frameMesh);

    const legGeo = new THREE.BoxGeometry(2.38, 0.26, 0.44);
    [-0.58, 0.58].forEach((zSign) => {
      const leg = new THREE.Mesh(legGeo, materials.darkChassis);
      leg.position.set(0, 0.52, zSign);
      leg.rotation.y = zSign > 0 ? 0.35 : -0.35;
      leg.castShadow = true;
      this.chassisPivot.add(leg);
    });

    const ringGeo = new THREE.CylinderGeometry(0.82, 0.90, 0.30, 28);
    const ringMesh = new THREE.Mesh(ringGeo, materials.gunmetalSteel);
    ringMesh.position.set(0, 0.84, 0);
    ringMesh.castShadow = true;
    this.chassisPivot.add(ringMesh);

    const shoeBase = new THREE.BoxGeometry(0.60, 0.055, 0.19);
    const leftShoes = new THREE.InstancedMesh(shoeBase, materials.trackShoeSteel, TRACK_SHOE_COUNT);
    leftShoes.castShadow = true;
    leftShoes.receiveShadow = true;

    const rightShoes = new THREE.InstancedMesh(shoeBase, materials.trackShoeSteel, TRACK_SHOE_COUNT);
    rightShoes.castShadow = true;
    rightShoes.receiveShadow = true;

    // Note: facing +Z -> +X is LEFT track, -X is RIGHT track
    [1.19, -1.19].forEach((xPos, idx) => {
      const trackGroup = new THREE.Group();
      trackGroup.position.set(xPos, 0, 0);
      this.chassisPivot.add(trackGroup);

      const beamMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 3.55), materials.darkChassis);
      beamMesh.position.set(0, 0.47, 0);
      beamMesh.castShadow = true;
      beamMesh.receiveShadow = true;
      trackGroup.add(beamMesh);

      const railMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.58, 3.45), materials.darkChassis);
      railMesh.position.set(0, 0.45, 0);
      trackGroup.add(railMesh);

      const guardMesh = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.24, 1.15), materials.gunmetalSteel);
      guardMesh.position.set(0, 0.36, 0);
      trackGroup.add(guardMesh);

      const idlerGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.48, 18);
      idlerGeo.rotateZ(Math.PI / 2);
      const idler = new THREE.Mesh(idlerGeo, materials.gunmetalSteel);
      idler.position.set(0, 0.45, TRACK_HALF_LEN);
      idler.castShadow = true;
      trackGroup.add(idler);

      const driveHub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.30, 0.34, 0.56, 16),
        materials.darkChassis,
      );
      driveHub.rotation.z = Math.PI / 2;
      driveHub.position.set(0, 0.45, -TRACK_HALF_LEN);
      trackGroup.add(driveHub);

      const sprocket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.38, 0.22, 14),
        materials.gunmetalSteel,
      );
      sprocket.rotation.z = Math.PI / 2;
      sprocket.position.set(0, 0.45, -TRACK_HALF_LEN);
      trackGroup.add(sprocket);

      const rollerGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.46, 12);
      rollerGeo.rotateZ(Math.PI / 2);
      for (let r = -3; r <= 3; r++) {
        const rm = new THREE.Mesh(rollerGeo, materials.gunmetalSteel);
        rm.position.set(0, 0.19, r * 0.46);
        trackGroup.add(rm);
      }

      [-0.75, 0.75].forEach((cz) => {
        const cm = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.44, 12).rotateZ(Math.PI / 2),
          materials.gunmetalSteel,
        );
        cm.position.set(0, 0.74, cz);
        trackGroup.add(cm);
      });

      const step = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.05, 0.90), materials.treadPlate);
      step.position.set(xPos > 0 ? 0.32 : -0.32, 0.58, 0.1);
      trackGroup.add(step);

      const shoes = idx === 0 ? leftShoes : rightShoes;
      shoes.position.set(0, 0.45, 0);
      shoes.frustumCulled = false;
      trackGroup.add(shoes);
    });

    return { leftShoes, rightShoes };
  }

  private updateTrackShoesMesh(mesh: THREE.InstancedMesh, phase: number): void {
    const straightLen = TRACK_HALF_LEN * 2;
    const arcLen = Math.PI * TRACK_RADIUS;
    const totalPerim = straightLen * 2 + arcLen * 2;

    for (let i = 0; i < TRACK_SHOE_COUNT; i++) {
      let s = ((i / TRACK_SHOE_COUNT) * totalPerim + phase) % totalPerim;
      if (s < 0) s += totalPerim;

      let z = 0;
      let y = 0;
      let rotX = 0;

      if (s < straightLen) {
        z = -TRACK_HALF_LEN + s;
        y = TRACK_RADIUS;
        rotX = 0;
      } else if (s < straightLen + arcLen) {
        const a = (s - straightLen) / TRACK_RADIUS;
        z = TRACK_HALF_LEN + Math.sin(a) * TRACK_RADIUS;
        y = Math.cos(a) * TRACK_RADIUS;
        rotX = a;
      } else if (s < straightLen * 2 + arcLen) {
        const d = s - (straightLen + arcLen);
        z = TRACK_HALF_LEN - d;
        y = -TRACK_RADIUS;
        rotX = Math.PI;
      } else {
        const a = (s - (straightLen * 2 + arcLen)) / TRACK_RADIUS;
        z = -TRACK_HALF_LEN - Math.sin(a) * TRACK_RADIUS;
        y = -Math.cos(a) * TRACK_RADIUS;
        rotX = Math.PI + a;
      }

      _dummy.position.set(0, y, z);
      _dummy.rotation.set(rotX, 0, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private buildTurretAndCab(materials: MaterialLibrary): THREE.Mesh {
    // 1:1 Main Revolving Upper Frame Deck (2.82m wide)
    const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(2.80, 0.24, 3.65), materials.darkChassis);
    deckMesh.position.set(0, 0.12, -0.45);
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    this.turret.add(deckMesh);

    const catwalk = new THREE.Mesh(new THREE.BoxGeometry(2.84, 0.04, 1.45), materials.treadPlate);
    catwalk.position.set(0, 0.25, 0.45);
    this.turret.add(catwalk);

    // FRONT HEAVY NOSE FRAME, BOOM TRUNNION TOWERS, CYLINDER YOKES & HYDRAULIC MANIFOLD
    const frontNoseDeck = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.20, 1.32), materials.darkChassis);
    frontNoseDeck.position.set(-0.14, 0.22, 0.80);
    frontNoseDeck.castShadow = true;
    this.turret.add(frontNoseDeck);

    // Twin Sloped Boom Foot & Front Cylinder Mounting Towers (z = -0.10..1.38)
    const towerShape = new THREE.Shape();
    towerShape.moveTo(-0.10, 0.24);
    towerShape.lineTo(1.38, 0.24);
    towerShape.lineTo(1.38, 0.44);
    towerShape.lineTo(1.02, 0.46);
    towerShape.lineTo(0.60, 0.88);
    towerShape.lineTo(0.18, 0.88);
    towerShape.lineTo(-0.10, 0.48);
    towerShape.closePath();

    const towerGeo = new THREE.ExtrudeGeometry(towerShape, {
      depth: 0.10,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    towerGeo.translate(0, 0, -0.05);
    towerGeo.rotateY(-Math.PI / 2);

    [-0.47, 0.19].forEach((tx) => {
      const tower = new THREE.Mesh(towerGeo, materials.darkChassis);
      tower.position.x = tx;
      tower.castShadow = true;
      this.turret.add(tower);
    });

    // Twin Front Cylinder Clevis Brackets & Pins anchoring boomCylLeft (0.22) & boomCylRight (-0.50)
    [0.22, -0.50].forEach((cx) => {
      [-0.14, 0.14].forEach((earOffset) => {
        const ear = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.30, 0.38), materials.gunmetalSteel);
        ear.position.set(cx + earOffset, 0.32, 1.22);
        ear.castShadow = true;
        this.turret.add(ear);
      });
      const cylBaseBlock = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.34), materials.darkChassis);
      cylBaseBlock.position.set(cx, 0.22, 1.22);
      this.turret.add(cylBaseBlock);
      const cylPin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.072, 0.072, 0.40, 12).rotateZ(Math.PI / 2),
        materials.chromeRod,
      );
      cylPin.position.set(cx, 0.34, 1.22);
      this.turret.add(cylPin);
    });

    // Central Front Main Hydraulic Valve Block & Brass Spool Manifold
    const valveBlock = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.40), materials.gunmetalSteel);
    valveBlock.position.set(-0.14, 0.36, 0.24);
    valveBlock.castShadow = true;
    this.turret.add(valveBlock);

    for (let s = 0; s < 5; s++) {
      const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.09, 10), materials.brassFitting);
      spool.position.set(-0.34 + s * 0.10, 0.50, 0.22);
      this.turret.add(spool);
    }

    // Front Hydraulic Feed Hose Loops & Wiring Conduit from Main Valve to Front Cylinders & Boom Root
    [
      [
        new THREE.Vector3(-0.34, 0.50, 0.26),
        new THREE.Vector3(-0.46, 0.54, 0.68),
        new THREE.Vector3(-0.54, 0.46, 1.12),
        new THREE.Vector3(-0.38, 0.38, 1.38),
      ],
      [
        new THREE.Vector3(-0.24, 0.50, 0.26),
        new THREE.Vector3(-0.36, 0.48, 0.72),
        new THREE.Vector3(-0.36, 0.42, 1.14),
        new THREE.Vector3(-0.38, 0.36, 1.46),
      ],
      [
        new THREE.Vector3(-0.04, 0.50, 0.26),
        new THREE.Vector3(0.08, 0.54, 0.68),
        new THREE.Vector3(0.18, 0.46, 1.12),
        new THREE.Vector3(0.35, 0.38, 1.38),
      ],
      [
        new THREE.Vector3(0.06, 0.50, 0.26),
        new THREE.Vector3(0.16, 0.48, 0.72),
        new THREE.Vector3(0.28, 0.42, 1.14),
        new THREE.Vector3(0.35, 0.36, 1.46),
      ],
      // Main high-pressure lines curving up into Boom Root
      [
        new THREE.Vector3(-0.30, 0.50, 0.20),
        new THREE.Vector3(-0.42, 0.72, 0.36),
        new THREE.Vector3(-0.44, 0.88, 0.58),
      ],
      [
        new THREE.Vector3(-0.18, 0.50, 0.20),
        new THREE.Vector3(-0.30, 0.76, 0.34),
        new THREE.Vector3(-0.36, 0.92, 0.62),
      ],
      [
        new THREE.Vector3(-0.10, 0.50, 0.20),
        new THREE.Vector3(0.02, 0.76, 0.34),
        new THREE.Vector3(0.08, 0.92, 0.62),
      ],
      [
        new THREE.Vector3(0.02, 0.50, 0.20),
        new THREE.Vector3(0.14, 0.72, 0.36),
        new THREE.Vector3(0.16, 0.88, 0.58),
      ],
    ].forEach((pts) => {
      const hose = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.023, 7, false),
        materials.hydraulicHose,
      );
      this.turret.add(hose);
    });

    // Front Electrical Wiring Harness Loom from Cab Base to Valve Block & Tank Bay
    const harnessCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.38, 0.32, 0.35),
      new THREE.Vector3(0.12, 0.28, 0.14),
      new THREE.Vector3(-0.38, 0.30, 0.12),
      new THREE.Vector3(-0.62, 0.36, 0.32),
    ]);
    const harness = new THREE.Mesh(
      new THREE.TubeGeometry(harnessCurve, 18, 0.018, 7, false),
      materials.darkChassis,
    );
    this.turret.add(harness);

    // Sculpted Cast-Iron Rear Counterweight
    const cwShape = new THREE.Shape();
    cwShape.moveTo(-1.38, -0.52);
    cwShape.lineTo(1.38, -0.52);
    cwShape.quadraticCurveTo(1.44, 0.28, 1.12, 0.62);
    cwShape.lineTo(-1.12, 0.62);
    cwShape.quadraticCurveTo(-1.44, 0.28, -1.38, -0.52);

    const cwGeo = new THREE.ExtrudeGeometry(cwShape, {
      depth: 1.02,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 3,
    });
    cwGeo.center();
    cwGeo.rotateX(Math.PI / 2);
    const cwMesh = new THREE.Mesh(cwGeo, materials.yellowPaint);
    cwMesh.position.set(0, 0.72, -1.96);
    cwMesh.castShadow = true;
    cwMesh.receiveShadow = true;
    this.turret.add(cwMesh);

    const rearDecal = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.54), materials.rearWarningDecal);
    rearDecal.position.set(0, 0.84, -2.62);
    rearDecal.rotation.y = Math.PI;
    this.turret.add(rearDecal);

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.18, 0.08), materials.hazardStripe);
    bumper.position.set(0, 0.40, -2.59);
    this.turret.add(bumper);
    this.rearBumperMesh = bumper;

    [-1.02, 1.02].forEach((lx) => {
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.10, 0.05), materials.brakeLightEmissive);
      tail.position.set(lx, 0.42, -2.61);
      this.turret.add(tail);
    });

    // Engine & Hydraulic Compartment Hood (Right & Center-Rear: x = -0.48)
    const engineBay = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.94, 2.35), materials.yellowPaint);
    engineBay.position.set(-0.48, 0.70, -0.62);
    engineBay.castShadow = true;
    engineBay.receiveShadow = true;
    this.turret.add(engineBay);

    // Side Service Doors + Branding Decals (Right side = -X, Left rear behind cab = +X)
    const sideDecalR = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 0.56), materials.brandDecal);
    sideDecalR.position.set(-1.36, 0.72, -0.65);
    sideDecalR.rotation.y = -Math.PI / 2;
    this.turret.add(sideDecalR);

    const sideDecalL = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.48), materials.brandDecal);
    sideDecalL.position.set(1.38, 0.72, -1.25);
    sideDecalL.rotation.y = Math.PI / 2;
    this.turret.add(sideDecalL);

    // Left Rear Radiator Louver Grille (+X behind cab)
    const louverL = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.62), materials.louverPanel);
    louverL.position.set(1.38, 0.70, -0.25);
    louverL.rotation.y = Math.PI / 2;
    this.turret.add(louverL);

    // Top Engine Cooling Hood
    const topHood = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 1.65), materials.darkChassis);
    topHood.position.set(-0.45, 1.22, -0.78);
    this.turret.add(topHood);
    this.topEngineHoodMesh = topHood;

    const topLouver = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.25), materials.louverPanel);
    topLouver.rotation.x = -Math.PI / 2;
    topLouver.position.set(-0.45, 1.30, -0.78);
    this.turret.add(topLouver);

    // Hydraulic Oil Reservoir & Fuel Tank (Right Front: x = -0.92)
    const tankMesh = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.78, 1.15), materials.yellowAccent);
    tankMesh.position.set(-0.92, 0.62, 0.65);
    tankMesh.castShadow = true;
    this.turret.add(tankMesh);

    const tankTopPlate = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.04, 1.17), materials.treadPlate);
    tankTopPlate.position.set(-0.92, 1.03, 0.65);
    this.turret.add(tankTopPlate);

    // Exhaust Muffler Stack (x = -0.68)
    const muffler = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.78, 14), materials.gunmetalSteel);
    muffler.position.set(-0.68, 1.56, -1.18);
    muffler.castShadow = true;
    this.turret.add(muffler);

    const pipeTip = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.34, 12), materials.chromeRod);
    pipeTip.position.set(-0.68, 2.02, -1.24);
    pipeTip.rotation.x = -0.35;
    this.exhaustTipAnchor.position.set(0, 0.17, 0);
    this.exhaustDirAnchor.position.set(0, 1.17, 0);
    pipeTip.add(this.exhaustTipAnchor, this.exhaustDirAnchor);
    this.turret.add(pipeTip);

    // Air Pre-Cleaner Intake Dome
    const intakeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.32, 10), materials.darkChassis);
    intakeStem.position.set(-0.18, 1.38, -1.28);
    const intakeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.14, 14), materials.darkChassis);
    intakeCap.position.set(-0.18, 1.55, -1.28);
    this.turret.add(intakeStem, intakeCap);

    // Safety Handrails on Right Engine Deck & Tank (x = -1.36)
    const railPostGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.56, 8);
    [
      [-1.36, 0.1],
      [-1.36, 0.6],
      [-1.36, 1.1],
    ].forEach(([rx, rz]) => {
      const post = new THREE.Mesh(railPostGeo, materials.darkChassis);
      post.position.set(rx, 1.32, rz);
      this.turret.add(post);
    });
    const topRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 1.1, 8).rotateX(Math.PI / 2),
      materials.darkChassis,
    );
    topRail.position.set(-1.36, 1.60, 0.6);
    this.turret.add(topRail);

    // Rotating Amber Safety Beacon on Engine Roof
    const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.06, 12), materials.darkChassis);
    beaconBase.position.set(-0.95, 1.31, -1.55);
    const beaconDome = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.14, 12), materials.beaconAmber);
    beaconDome.position.set(-0.95, 1.40, -1.55);
    this.turret.add(beaconBase, beaconDome);

    // 1:1 SCULPTED OPERATOR CAB ON TRUE LEFT SIDE (+X = +0.80 when facing forward +Z)
    const cabGroup = new THREE.Group();
    cabGroup.position.set(0.80, 0.24, 0.28);
    this.turret.add(cabGroup);

    const cabFloor = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.14, 1.72), materials.darkChassis);
    cabFloor.position.set(0, 0.07, 0);
    cabGroup.add(cabFloor);

    // Lower beveled skirt trim wrapping floor perimeter
    const cabSkirt = new THREE.Mesh(new THREE.BoxGeometry(1.07, 0.06, 1.74), materials.darkChassis);
    cabSkirt.position.set(0, 0.15, 0);
    cabGroup.add(cabSkirt);

    // Curved Beveled Roof Cap (extruded along X width 1.02)
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-0.78, 1.76);
    roofShape.lineTo(0.72, 1.76);
    roofShape.quadraticCurveTo(0.75, 1.85, 0.60, 1.88);
    roofShape.quadraticCurveTo(0.0, 1.92, -0.62, 1.89);
    roofShape.quadraticCurveTo(-0.79, 1.87, -0.78, 1.76);
    roofShape.closePath();

    const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
      depth: 1.00,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.022,
      bevelSegments: 3,
    });
    roofGeo.translate(0, 0, -0.50);
    roofGeo.rotateY(-Math.PI / 2);
    const cabRoof = new THREE.Mesh(roofGeo, materials.yellowPaint);
    cabRoof.castShadow = true;
    cabGroup.add(cabRoof);

    // Tinted Roof Skylight Hatch
    const skylightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.03, 0.50), materials.darkChassis);
    skylightFrame.position.set(0, 1.915, 0.26);
    const skylightGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.42), materials.cabGlass);
    skylightGlass.rotation.x = -Math.PI / 2;
    skylightGlass.position.set(0, 1.933, 0.26);
    cabGroup.add(skylightFrame, skylightGlass);

    // Aerodynamic Sun Visor overhanging sloped front header
    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.05, 0.22), materials.darkChassis);
    visor.position.set(0, 1.82, 0.85);
    visor.rotation.x = 0.24;
    cabGroup.add(visor);

    // Contoured Rear Cab Cowl with curved upper corner & rear window
    const rearWallShape = new THREE.Shape();
    rearWallShape.moveTo(-0.84, 0.16);
    rearWallShape.lineTo(-0.72, 0.16);
    rearWallShape.lineTo(-0.72, 1.72);
    rearWallShape.lineTo(-0.66, 1.78);
    rearWallShape.quadraticCurveTo(-0.84, 1.78, -0.84, 1.60);
    rearWallShape.closePath();

    const rearWallGeo = new THREE.ExtrudeGeometry(rearWallShape, {
      depth: 1.00,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3,
    });
    rearWallGeo.translate(0, 0, -0.50);
    rearWallGeo.rotateY(-Math.PI / 2);
    const cabBack = new THREE.Mesh(rearWallGeo, materials.yellowPaint);
    cabBack.castShadow = true;
    cabGroup.add(cabBack);

    const rearWindowFrame = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.54, 0.03), materials.darkChassis);
    rearWindowFrame.position.set(0, 1.28, -0.85);
    const rearWindowGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.46), materials.cabGlass);
    rearWindowGlass.rotation.y = Math.PI;
    rearWindowGlass.position.set(0, 1.28, -0.868);
    cabGroup.add(rearWindowFrame, rearWindowGlass);

    // Swept Curved Front A-Pillars & Rounded Rear Corner Pillars (x = ±0.48)
    const aPillarShape = new THREE.Shape();
    aPillarShape.moveTo(0.78, 0.16);
    aPillarShape.lineTo(0.86, 0.16);
    aPillarShape.quadraticCurveTo(0.85, 1.05, 0.73, 1.78);
    aPillarShape.lineTo(0.65, 1.78);
    aPillarShape.quadraticCurveTo(0.77, 1.05, 0.78, 0.16);
    aPillarShape.closePath();

    const aPillarGeo = new THREE.ExtrudeGeometry(aPillarShape, {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    aPillarGeo.translate(0, 0, -0.0375);
    aPillarGeo.rotateY(-Math.PI / 2);

    const bPillarGeo = new THREE.BoxGeometry(0.08, 1.56, 0.10);
    [-0.48, 0.48].forEach((px) => {
      const aPillar = new THREE.Mesh(aPillarGeo, materials.darkChassis);
      aPillar.position.x = px;
      aPillar.castShadow = true;
      cabGroup.add(aPillar);

      const bPillar = new THREE.Mesh(bPillarGeo, materials.darkChassis);
      bPillar.position.set(px, 0.94, -0.76);
      bPillar.castShadow = true;
      cabGroup.add(bPillar);
    });

    // Lower Front Windshield Divider Bar & Angled Wiper matching swept A-pillar
    const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.05, 0.055), materials.darkChassis);
    midBar.position.set(0, 0.64, 0.825);
    cabGroup.add(midBar);

    // Articulated Pantograph Windshield Wiper mounted at Upper Front Header
    const wiperMotor = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.08), materials.darkChassis);
    wiperMotor.position.set(0, 1.745, 0.725);
    wiperMotor.rotation.x = -0.086;
    cabGroup.add(wiperMotor);

    this.wiperPivot.position.set(0, 1.72, 0.725);
    this.wiperPivot.rotation.x = -0.086;
    this.wiperPivot.rotation.z = this.wiperAngle;
    cabGroup.add(this.wiperPivot);

    const wiperCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.04, 10).rotateX(Math.PI / 2),
      materials.gunmetalSteel,
    );
    wiperCap.position.set(0, 0, 0.015);
    const wiperStemL = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.74, 0.018), materials.darkChassis);
    wiperStemL.position.set(-0.018, -0.37, 0.022);
    const wiperStemR = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.74, 0.014), materials.darkChassis);
    wiperStemR.position.set(0.018, -0.37, 0.022);
    const wiperBladeBar = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.58, 0.026), materials.darkChassis);
    wiperBladeBar.position.set(0, -0.58, 0.026);
    const wiperRubber = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.56, 0.016), materials.cabInterior);
    wiperRubber.position.set(0, -0.58, 0.012);
    this.wiperPivot.add(wiperCap, wiperStemL, wiperStemR, wiperBladeBar, wiperRubber);

    // Side-View Wing Mirrors mounted on swept A-Pillars
    [-0.62, 0.62].forEach((mx, mIdx) => {
      const arm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, 0.34, 8).rotateZ(Math.PI / 2),
        materials.darkChassis,
      );
      arm.position.set(mx, 1.40, 0.78);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.06), materials.darkChassis);
      housing.position.set(mx + (mIdx === 0 ? -0.13 : 0.13), 1.40, 0.80);
      const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.20), materials.mirrorGlass);
      mirror.position.set(mx + (mIdx === 0 ? -0.13 : 0.13), 1.40, 0.765);
      mirror.rotation.y = Math.PI;
      cabGroup.add(arm, housing, mirror);
    });

    // Raked Front Windshield Glass (single-sided facing outward +Z)
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 1.62), materials.cabGlass);
    frontGlass.position.set(0, 0.97, 0.79);
    frontGlass.rotation.x = -0.086;
    frontGlass.renderOrder = 2;
    cabGroup.add(frontGlass);

    // =========================================================================
    // LEFT-SIDE HINGED SCULPTED ENTRY DOOR (+X = +0.51, Hinge Axis z = -0.32)
    // =========================================================================
    this.cabDoorPivot.position.set(0.51, 0, -0.32);
    cabGroup.add(this.cabDoorPivot);

    // 1. Structural Dark Door Frame & Rubber Seal with Rounded Upper & Lower Window Cutouts
    const doorFrameShape = new THREE.Shape();
    doorFrameShape.moveTo(-0.22, 0.18);
    doorFrameShape.lineTo(0.65, 0.18);
    doorFrameShape.quadraticCurveTo(0.77, 0.18, 0.78, 0.31);
    doorFrameShape.quadraticCurveTo(0.80, 1.02, 0.70, 1.64);
    doorFrameShape.quadraticCurveTo(0.68, 1.75, 0.56, 1.75);
    doorFrameShape.lineTo(-0.20, 1.76);
    doorFrameShape.quadraticCurveTo(-0.32, 1.76, -0.32, 1.63);
    doorFrameShape.lineTo(-0.32, 0.30);
    doorFrameShape.quadraticCurveTo(-0.32, 0.18, -0.22, 0.18);
    doorFrameShape.closePath();

    const upperWinHole = createRoundedHole(-0.22, 0.80, 0.66, 1.65, 0.08, 0.08);
    const lowerWinHole = createRoundedHole(0.06, 0.27, 0.69, 0.64, 0.055, 0.02);
    doorFrameShape.holes.push(upperWinHole, lowerWinHole);

    const doorFrameGeo = new THREE.ExtrudeGeometry(doorFrameShape, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    doorFrameGeo.translate(0, 0, -0.021);
    doorFrameGeo.rotateY(-Math.PI / 2);
    const doorFrameMesh = new THREE.Mesh(doorFrameGeo, materials.darkChassis);
    doorFrameMesh.position.z = 0.32;
    doorFrameMesh.castShadow = true;
    doorFrameMesh.userData.cabSwitch = 'door';
    this.cabDoorPivot.add(doorFrameMesh);
    this.cabInteractiveMeshes.push(doorFrameMesh);

    // 2. Sculpted Yellow Painted Outer Door Skin (lower body + sweeping rear latch stile)
    const doorSkinShape = new THREE.Shape();
    doorSkinShape.moveTo(-0.22, 0.20);
    doorSkinShape.lineTo(0.64, 0.20);
    doorSkinShape.quadraticCurveTo(0.75, 0.20, 0.76, 0.32);
    doorSkinShape.lineTo(0.76, 0.68);
    doorSkinShape.quadraticCurveTo(0.75, 0.74, 0.66, 0.74);
    doorSkinShape.lineTo(-0.16, 0.75);
    doorSkinShape.quadraticCurveTo(-0.23, 0.75, -0.23, 0.84);
    doorSkinShape.lineTo(-0.23, 1.63);
    doorSkinShape.quadraticCurveTo(-0.23, 1.71, -0.30, 1.69);
    doorSkinShape.lineTo(-0.30, 0.30);
    doorSkinShape.quadraticCurveTo(-0.30, 0.20, -0.22, 0.20);
    doorSkinShape.closePath();

    doorSkinShape.holes.push(createRoundedHole(0.06, 0.27, 0.69, 0.64, 0.055, 0.02));

    const doorSkinGeo = new THREE.ExtrudeGeometry(doorSkinShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    doorSkinGeo.translate(0, 0, -0.011);
    doorSkinGeo.rotateY(-Math.PI / 2);
    const doorSkinMesh = new THREE.Mesh(doorSkinGeo, materials.yellowPaint);
    doorSkinMesh.position.set(0.018, 0, 0.32);
    doorSkinMesh.castShadow = true;
    doorSkinMesh.userData.cabSwitch = 'door';
    this.cabDoorPivot.add(doorSkinMesh);
    this.cabInteractiveMeshes.push(doorSkinMesh);

    // 3. Door Upper & Lower Tinted Glass Panes (single-sided facing +X so inside view stays unobstructed)
    const upperGlassShape = new THREE.Shape();
    upperGlassShape.moveTo(0.14, 0.80);
    upperGlassShape.lineTo(0.22, 0.88);
    upperGlassShape.lineTo(0.22, 1.57);
    upperGlassShape.quadraticCurveTo(0.22, 1.65, 0.14, 1.65);
    upperGlassShape.lineTo(-0.50, 1.65);
    upperGlassShape.quadraticCurveTo(-0.57, 1.65, -0.58, 1.57);
    upperGlassShape.lineTo(-0.66, 0.88);
    upperGlassShape.quadraticCurveTo(-0.66, 0.80, -0.60, 0.80);
    upperGlassShape.closePath();

    const upperDoorGlassGeo = new THREE.ShapeGeometry(upperGlassShape);
    upperDoorGlassGeo.rotateY(Math.PI / 2);
    const upperDoorGlass = new THREE.Mesh(upperDoorGlassGeo, materials.cabGlass);
    upperDoorGlass.position.set(0.005, 0, 0.32);
    upperDoorGlass.renderOrder = 2;
    this.cabDoorPivot.add(upperDoorGlass);

    const lowerDoorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.60, 0.35), materials.cabGlass);
    lowerDoorGlass.rotation.y = Math.PI / 2;
    lowerDoorGlass.position.set(0.005, 0.455, 0.695);
    lowerDoorGlass.renderOrder = 2;
    this.cabDoorPivot.add(lowerDoorGlass);

    // Sliding Window Divider Mullion & Vent Latch
    const doorMullion = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.85, 0.035), materials.darkChassis);
    doorMullion.position.set(0.005, 1.225, 0.50);
    const ventLatch = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.07, 0.025), materials.gunmetalSteel);
    ventLatch.position.set(0.015, 1.06, 0.48);
    this.cabDoorPivot.add(doorMullion, ventLatch);

    // 4. Exterior & Interior Door Latch Handles, Lock Cylinder & Hinge Straps
    const latchPocket = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.10, 0.16), materials.darkChassis);
    latchPocket.position.set(0.032, 0.82, 0.88);
    const latchPull = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.035, 0.11), materials.gunmetalSteel);
    latchPull.position.set(0.044, 0.82, 0.88);
    latchPull.userData.cabSwitch = 'door';
    const lockBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.024, 10).rotateZ(Math.PI / 2),
      materials.chromeRod,
    );
    lockBtn.position.set(0.042, 0.82, 0.81);
    const innerDoorGrab = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.24), materials.darkChassis);
    innerDoorGrab.position.set(-0.028, 0.78, 0.76);
    innerDoorGrab.userData.cabSwitch = 'door';
    this.cabDoorPivot.add(latchPocket, latchPull, lockBtn, innerDoorGrab);
    this.cabInteractiveMeshes.push(latchPull, innerDoorGrab);

    [0.54, 1.38].forEach((hy) => {
      const hingeStrap = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.065, 0.12), materials.darkChassis);
      hingeStrap.position.set(0.03, hy, 0.01);
      this.cabDoorPivot.add(hingeStrap);

      // Fixed hinge barrel mounted on cab frame at hinge axis (0.555, hy, -0.32)
      const hingeBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 10), materials.gunmetalSteel);
      hingeBarrel.position.set(0.555, hy, -0.32);
      cabGroup.add(hingeBarrel);
    });

    // 5. Fixed Left Rear Quarter Panel & Quarter Window behind Door (-0.78..-0.35)
    const quarterShape = new THREE.Shape();
    quarterShape.moveTo(-0.74, 0.18);
    quarterShape.lineTo(-0.35, 0.18);
    quarterShape.lineTo(-0.35, 1.75);
    quarterShape.lineTo(-0.68, 1.75);
    quarterShape.quadraticCurveTo(-0.78, 1.75, -0.78, 1.62);
    quarterShape.lineTo(-0.78, 0.24);
    quarterShape.closePath();
    quarterShape.holes.push(createRoundedHole(-0.70, 0.82, -0.41, 1.62, 0.06, 0));

    const quarterGeo = new THREE.ExtrudeGeometry(quarterShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    quarterGeo.translate(0, 0, -0.02);
    quarterGeo.rotateY(-Math.PI / 2);
    const quarterPanel = new THREE.Mesh(quarterGeo, materials.yellowPaint);
    quarterPanel.position.x = 0.51;
    quarterPanel.castShadow = true;
    cabGroup.add(quarterPanel);

    const quarterGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.78), materials.cabGlass);
    quarterGlass.rotation.y = Math.PI / 2;
    quarterGlass.position.set(0.515, 1.22, -0.555);
    quarterGlass.renderOrder = 2;
    cabGroup.add(quarterGlass);

    // 6. Curved Tubular Entry Grab Handle & Diamond-Tread Footstep
    const grabCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.53, 0.62, 0.76),
      new THREE.Vector3(0.59, 0.74, 0.78),
      new THREE.Vector3(0.60, 1.42, 0.74),
      new THREE.Vector3(0.53, 1.54, 0.71),
    ]);
    const cabGrab = new THREE.Mesh(new THREE.TubeGeometry(grabCurve, 16, 0.017, 8, false), materials.darkChassis);
    cabGroup.add(cabGrab);

    const entryStep = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.54), materials.treadPlate);
    entryStep.position.set(0.59, 0.03, 0.22);
    cabGroup.add(entryStep);

    // =========================================================================
    // RIGHT-SIDE CONTEMPORARY CAB PANEL & OBSERVATION WINDOW (-X = -0.51)
    // =========================================================================
    const rightSideShape = new THREE.Shape();
    rightSideShape.moveTo(-0.76, 0.18);
    rightSideShape.lineTo(0.76, 0.18);
    rightSideShape.quadraticCurveTo(0.80, 1.00, 0.70, 1.66);
    rightSideShape.quadraticCurveTo(0.68, 1.76, 0.56, 1.76);
    rightSideShape.lineTo(-0.68, 1.76);
    rightSideShape.quadraticCurveTo(-0.78, 1.76, -0.78, 1.62);
    rightSideShape.closePath();
    rightSideShape.holes.push(createRoundedHole(-0.66, 0.72, 0.68, 1.64, 0.08, 0.08));

    const rightSideGeo = new THREE.ExtrudeGeometry(rightSideShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    rightSideGeo.translate(0, 0, -0.02);
    rightSideGeo.rotateY(-Math.PI / 2);
    const rightSideFrame = new THREE.Mesh(rightSideGeo, materials.yellowPaint);
    rightSideFrame.position.x = -0.51;
    rightSideFrame.castShadow = true;
    cabGroup.add(rightSideFrame);

    const rightGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.92), materials.cabGlass);
    rightGlass.rotation.y = -Math.PI / 2;
    rightGlass.position.set(-0.515, 1.18, 0.0);
    rightGlass.renderOrder = 2;
    cabGroup.add(rightGlass);

    // Interior Cockpit: Suspension Seat, Armrest Control Pods, Dashboard, Travel Levers, Monitor & Joysticks
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.36, 0.46), materials.cabInterior);
    seatBase.position.set(-0.02, 0.38, -0.24);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.68, 0.12), materials.cabInterior);
    seatBack.position.set(-0.02, 0.82, -0.46);
    seatBack.rotation.x = -0.12;
    const headRest = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.10), materials.cabInterior);
    headRest.position.set(-0.02, 1.24, -0.52);
    cabGroup.add(seatBase, seatBack, headRest);

    // Cab dome fill light (only enabled inside cab camera to avoid full-world PointLight shader cost outdoors)
    this.cabDomeLight = new THREE.PointLight(0xfff5e4, 2.2, 2.8, 1.3);
    this.cabDomeLight.position.set(0, 1.56, 0.20);
    this.cabDomeLight.visible = false;
    cabGroup.add(this.cabDomeLight);

    // Lower Front Dashboard Console & Interactive 12V Stop Kontak / 3-Switch Panel
    const frontDash = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.36, 0.24), materials.darkChassis);
    frontDash.position.set(0, 0.34, 0.72);
    const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 0.22), materials.gunmetalSteel);
    dashTrim.position.set(0, 0.53, 0.72);
    cabGroup.add(frontDash, dashTrim);

    // Front-Right Angled Stop Kontak & Saklar Panel (clearly visible & clickable from operator eye)
    const cabPowerPanel = new THREE.Group();
    cabPowerPanel.position.set(-0.15, 0.585, 0.65);
    cabPowerPanel.rotation.x = -0.52;
    cabGroup.add(cabPowerPanel);

    const panelHousing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.04, 0.13), materials.gunmetalSteel);
    const panelFace = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.015, 0.11), materials.darkChassis);
    panelFace.position.y = 0.018;
    cabPowerPanel.add(panelHousing, panelFace);

    // 12V Stop Kontak Soket Daya (Left side of console panel)
    const outletBezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.023, 0.024, 14),
      materials.chromeRod,
    );
    outletBezel.position.set(0.18, 0.026, 0);
    const outletWell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.026, 12),
      materials.darkChassis,
    );
    outletWell.position.set(0.18, 0.027, 0);
    const outletPinL = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.014, 6), materials.brassFitting);
    outletPinL.position.set(0.174, 0.032, 0);
    const outletPinR = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.014, 6), materials.brassFitting);
    outletPinR.position.set(0.186, 0.032, 0);
    const outletCapTab = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.010, 0.020), materials.yellowAccent);
    outletCapTab.position.set(0.18, 0.034, 0.030);
    outletCapTab.rotation.x = 0.4;
    cabPowerPanel.add(outletBezel, outletWell, outletPinL, outletPinR, outletCapTab);

    // Helper for 3 Illuminated Rocker Switches (Pintu, Lampu, Wiper)
    const buildRockerSwitch = (
      sx: number,
      rockerPivot: THREE.Group,
      ledMat: THREE.MeshStandardMaterial,
      switchId: 'door' | 'lights' | 'wiper',
      initialTilt: number,
    ) => {
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.016, 0.064), materials.gunmetalSteel);
      bezel.position.set(sx, 0.026, 0);
      bezel.userData.cabSwitch = switchId;
      cabPowerPanel.add(bezel);
      this.cabInteractiveMeshes.push(bezel);

      rockerPivot.position.set(sx, 0.034, 0);
      rockerPivot.rotation.x = initialTilt;
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.020, 0.050), materials.cabInterior);
      paddle.userData.cabSwitch = switchId;
      const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.014), ledMat);
      ledStrip.position.set(0, 0.010, -0.014);
      ledStrip.userData.cabSwitch = switchId;
      rockerPivot.add(paddle, ledStrip);
      cabPowerPanel.add(rockerPivot);
      this.cabInteractiveMeshes.push(paddle, ledStrip);
    };

    buildRockerSwitch(0.10, this.doorSwitchRocker, this.doorSwitchLedMat, 'door', -0.26);
    buildRockerSwitch(0.02, this.lightsSwitchRocker, this.lightsSwitchLedMat, 'lights', 0.26);
    buildRockerSwitch(-0.06, this.wiperSwitchRocker, this.wiperSwitchLedMat, 'wiper', -0.26);

    // Stop Kontak Starter Mesin (Ignition Key Switch + LED Bezel Ring on Right End of Dashboard Panel)
    const buildStarterKeyUnit = (
      parent: THREE.Object3D,
      px: number,
      py: number,
      pz: number,
      keyPivot: THREE.Group,
    ) => {
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.031, 0.020, 16),
        materials.chromeRod,
      );
      collar.position.set(px, py, pz);
      collar.userData.cabSwitch = 'starter';

      const ledRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.033, 0.033, 0.008, 16),
        this.starterLedMat,
      );
      ledRing.position.set(px, py - 0.004, pz);
      ledRing.userData.cabSwitch = 'starter';

      const cylCore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.019, 0.019, 0.024, 14),
        materials.darkChassis,
      );
      cylCore.position.set(px, py + 0.004, pz);
      cylCore.userData.cabSwitch = 'starter';

      keyPivot.position.set(px, py + 0.016, pz);
      const keyBlade = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.018, 0.014), materials.brassFitting);
      keyBlade.position.y = 0.008;
      keyBlade.userData.cabSwitch = 'starter';
      const keyFob = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.032), materials.yellowAccent);
      keyFob.position.y = 0.024;
      keyFob.userData.cabSwitch = 'starter';
      keyPivot.add(keyBlade, keyFob);

      parent.add(ledRing, collar, cylCore, keyPivot);
      this.cabInteractiveMeshes.push(ledRing, collar, cylCore, keyBlade, keyFob);
    };

    buildStarterKeyUnit(cabPowerPanel, -0.165, 0.028, 0, this.starterKeyPivot);

    // Left & Right Side Control Pods & Padded Armrests
    const leftPod = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.64), materials.darkChassis);
    leftPod.position.set(0.32, 0.56, 0.14);
    const leftArmrest = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.06, 0.34), materials.cabInterior);
    leftArmrest.position.set(0.32, 0.68, 0.0);

    const rightPod = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.68), materials.darkChassis);
    rightPod.position.set(-0.35, 0.56, 0.16);
    const rightArmrest = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.06, 0.34), materials.cabInterior);
    rightArmrest.position.set(-0.35, 0.68, 0.0);
    cabGroup.add(leftPod, leftArmrest, rightPod, rightArmrest);

    // Hydraulic Safety Cutoff Lever (Red/Orange lever on inner left console pod)
    const lockoutBase = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.10), materials.gunmetalSteel);
    lockoutBase.position.set(0.21, 0.66, 0.24);
    const lockoutBar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 8), materials.brakeLightEmissive);
    lockoutBar.position.set(0.21, 0.76, 0.32);
    lockoutBar.rotation.x = 0.52;
    const lockoutHandle = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.035, 0.11), materials.brakeLightEmissive);
    lockoutHandle.position.set(0.21, 0.86, 0.40);
    cabGroup.add(lockoutBase, lockoutBar, lockoutHandle);

    // Right Console Switch Panel & Rotary Engine Throttle Dial (synchronized switches)
    const switchPanel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.26), materials.gunmetalSteel);
    switchPanel.position.set(-0.36, 0.66, 0.18);
    switchPanel.rotation.x = 0.16;
    cabGroup.add(switchPanel);

    const throttleRing = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.02, 14), materials.yellowAccent);
    throttleRing.position.set(-0.34, 0.685, 0.24);
    const throttleKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.032, 12), materials.darkChassis);
    throttleKnob.position.set(-0.34, 0.70, 0.24);
    cabGroup.add(throttleRing, throttleKnob);

    [
      { z: 0.09, mat: this.doorSwitchLedMat, sw: 'door' as const },
      { z: 0.135, mat: this.lightsSwitchLedMat, sw: 'lights' as const },
      { z: 0.18, mat: this.wiperSwitchLedMat, sw: 'wiper' as const },
    ].forEach(({ z, mat, sw }) => {
      const btn = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.018, 0.026), mat);
      btn.position.set(-0.38, 0.685, z);
      btn.userData.cabSwitch = sw;
      cabGroup.add(btn);
      this.cabInteractiveMeshes.push(btn);
    });

    // Side-console Ignition Starter Key Lock next to Rotary Throttle
    buildStarterKeyUnit(cabGroup, -0.34, 0.678, 0.305, this.sideStarterKeyPivot);

    // Overhead Front Header Radio & Worklight Switch Module
    const overheadConsole = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.09, 0.16), materials.darkChassis);
    overheadConsole.position.set(0, 1.73, 0.72);
    const overheadDisplay = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.045), materials.cabMonitor);
    overheadDisplay.position.set(0, 1.725, 0.638);
    overheadDisplay.rotation.y = Math.PI;
    cabGroup.add(overheadConsole, overheadDisplay);

    // Digital LCD Telemetry Monitor on front-right A-pillar (angled directly toward operator)
    const monArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.04), materials.gunmetalSteel);
    monArm.position.set(-0.42, 0.96, 0.70);
    const monBody = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.19, 0.04), materials.darkChassis);
    monBody.position.set(-0.33, 0.96, 0.65);
    monBody.rotation.y = 0.44;
    monBody.rotation.x = 0.10;
    const monScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.225, 0.155), materials.cabMonitor);
    monScreen.position.set(-0.318, 0.962, 0.628);
    monScreen.rotation.y = Math.PI + 0.44;
    monScreen.rotation.x = -0.10;
    cabGroup.add(monArm, monBody, monScreen);

    // Twin Track Travel Pedals & Animated Travel Control Levers with T-Grips
    const pedalGeo = new THREE.BoxGeometry(0.11, 0.035, 0.20);
    const travelStemGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.50, 8);
    travelStemGeo.translate(0, 0.25, 0);
    const travelGripGeo = new THREE.BoxGeometry(0.075, 0.045, 0.055);
    travelGripGeo.translate(0, 0.51, 0);

    [
      { px: 0.11, group: this.leftTravelLever },
      { px: -0.13, group: this.rightTravelLever },
    ].forEach(({ px, group }) => {
      const pedal = new THREE.Mesh(pedalGeo, materials.treadPlate);
      pedal.position.set(px, 0.17, 0.58);
      cabGroup.add(pedal);

      group.position.set(px, 0.24, 0.58);
      group.rotation.x = -0.28;
      group.add(new THREE.Mesh(travelStemGeo, materials.chromeRod));
      group.add(new THREE.Mesh(travelGripGeo, materials.cabInterior));
      cabGroup.add(group);
    });

    // Ergonomic ISO Dual Hydraulic Joysticks with Rubber Boots & Thumb Buttons
    const bootGeo = new THREE.CylinderGeometry(0.035, 0.068, 0.09, 12);
    bootGeo.translate(0, 0.045, 0);
    const stickStemGeo = new THREE.CylinderGeometry(0.017, 0.021, 0.18, 8);
    stickStemGeo.translate(0, 0.13, 0);
    const stickGripGeo = new THREE.CylinderGeometry(0.036, 0.028, 0.13, 12);
    stickGripGeo.translate(0, 0.25, 0);
    const thumbCapGeo = new THREE.BoxGeometry(0.03, 0.02, 0.03);
    thumbCapGeo.translate(0, 0.315, -0.01);

    // Left joystick (+X) & Right joystick (-X) mounted forward on side console pods
    this.leftJoystick.position.set(0.32, 0.63, 0.34);
    this.leftJoystick.add(new THREE.Mesh(bootGeo, materials.darkChassis));
    this.leftJoystick.add(new THREE.Mesh(stickStemGeo, materials.chromeRod));
    this.leftJoystick.add(new THREE.Mesh(stickGripGeo, materials.cabInterior));
    this.leftJoystick.add(new THREE.Mesh(thumbCapGeo, materials.yellowAccent));
    cabGroup.add(this.leftJoystick);

    this.rightJoystick.position.set(-0.35, 0.63, 0.34);
    this.rightJoystick.add(new THREE.Mesh(bootGeo, materials.darkChassis));
    this.rightJoystick.add(new THREE.Mesh(stickStemGeo, materials.chromeRod));
    this.rightJoystick.add(new THREE.Mesh(stickGripGeo, materials.cabInterior));
    this.rightJoystick.add(new THREE.Mesh(thumbCapGeo, materials.brakeLightEmissive));
    cabGroup.add(this.rightJoystick);

    // =========================================================================
    // SEATED OPERATOR PERSON INSIDE CAB (High-Vis Safety Vest, Helmet & Hands)
    // =========================================================================
    const operatorGroup = new THREE.Group();
    cabGroup.add(operatorGroup);

    // Pelvis, Thighs, Shins & Pedal-Actuating Work Boots
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.24), materials.operatorSuit);
    pelvis.position.set(-0.02, 0.60, -0.20);
    operatorGroup.add(pelvis);

    const thighGeo = new THREE.CylinderGeometry(0.072, 0.064, 0.42, 10);
    thighGeo.rotateX(Math.PI / 2);
    const shinGeo = new THREE.CylinderGeometry(0.058, 0.050, 0.38, 10);
    const bootShoeGeo = new THREE.BoxGeometry(0.10, 0.075, 0.19);
    bootShoeGeo.translate(0, 0, 0.04);

    [
      { lx: 0.09, bootGroup: this.operatorLeftBoot },
      { lx: -0.12, bootGroup: this.operatorRightBoot },
    ].forEach(({ lx, bootGroup }) => {
      const thigh = new THREE.Mesh(thighGeo, materials.operatorSuit);
      thigh.position.set(lx, 0.59, 0.02);
      thigh.rotation.x = 0.08;
      operatorGroup.add(thigh);

      const shin = new THREE.Mesh(shinGeo, materials.operatorSuit);
      shin.position.set(lx, 0.39, 0.31);
      shin.rotation.x = -0.34;
      operatorGroup.add(shin);

      bootGroup.position.set(lx, 0.21, 0.38);
      bootGroup.add(new THREE.Mesh(bootShoeGeo, materials.darkChassis));
      operatorGroup.add(bootGroup);
    });

    // Torso & High-Vis Safety Vest with Reflective Stripes
    this.operatorTorsoGroup.position.set(-0.02, 0.86, -0.32);
    this.operatorTorsoGroup.rotation.x = 0.08;
    operatorGroup.add(this.operatorTorsoGroup);

    const shirtCore = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.21), materials.operatorSuit);
    const vestBody = new THREE.Mesh(new THREE.BoxGeometry(0.385, 0.37, 0.23), materials.operatorVest);
    vestBody.position.y = -0.01;
    this.operatorTorsoGroup.add(shirtCore, vestBody);

    // Reflective safety vest stripes (vertical shoulder straps + waist band)
    [-0.11, 0.11].forEach((sx) => {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.38, 0.242), materials.yellowAccent);
      strap.position.set(sx, -0.005, 0);
      this.operatorTorsoGroup.add(strap);
    });
    const waistStripe = new THREE.Mesh(new THREE.BoxGeometry(0.395, 0.038, 0.242), materials.chromeRod);
    waistStripe.position.y = -0.10;
    this.operatorTorsoGroup.add(waistStripe);

    // Articulated Upper Arms (origin = shoulder joint, extending along +Z to elbow joint)
    const shoulderCapGeo = new THREE.SphereGeometry(0.062, 10, 10);
    const upperArmGeo = new THREE.CylinderGeometry(0.056, 0.048, ARM_UPPER_LEN, 10);
    upperArmGeo.rotateX(Math.PI / 2);
    upperArmGeo.translate(0, 0, ARM_UPPER_LEN * 0.5);
    const elbowCapGeo = new THREE.SphereGeometry(0.049, 10, 10);
    elbowCapGeo.translate(0, 0, ARM_UPPER_LEN);

    [this.operatorLeftUpperArm, this.operatorRightUpperArm].forEach((ua) => {
      ua.add(new THREE.Mesh(shoulderCapGeo, materials.operatorSuit));
      ua.add(new THREE.Mesh(upperArmGeo, materials.operatorSuit));
      ua.add(new THREE.Mesh(elbowCapGeo, materials.operatorSuit));
      operatorGroup.add(ua);
    });

    // Articulated Forearms (origin = elbow joint, extending along +Z to wrist cuff)
    const forearmGeo = new THREE.CylinderGeometry(0.048, 0.039, ARM_FOREARM_LEN, 10);
    forearmGeo.rotateX(Math.PI / 2);
    forearmGeo.translate(0, 0, ARM_FOREARM_LEN * 0.5);
    const cuffGeo = new THREE.CylinderGeometry(0.043, 0.043, 0.034, 10);
    cuffGeo.rotateX(Math.PI / 2);
    cuffGeo.translate(0, 0, ARM_FOREARM_LEN - 0.015);
    const wristGeo = new THREE.SphereGeometry(0.037, 10, 8);
    wristGeo.translate(0, 0, ARM_FOREARM_LEN);

    [this.operatorLeftForearm, this.operatorRightForearm].forEach((fa) => {
      fa.add(new THREE.Mesh(forearmGeo, materials.operatorSuit));
      fa.add(new THREE.Mesh(cuffGeo, materials.yellowAccent));
      fa.add(new THREE.Mesh(wristGeo, materials.darkChassis));
      operatorGroup.add(fa);
    });

    // Sculpted Gloved Hands + Curled Fingers + Articulated Thumb Gripping Each Joystick Knob
    const buildGlovedHand = (
      handGroup: THREE.Group,
      thumbGroup: THREE.Group,
      sideSign: 1 | -1,
    ) => {
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.088, 0.068), materials.darkChassis);
      palm.position.set(sideSign * 0.034, -0.005, -0.010);

      const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.082, 0.024), materials.cabInterior);
      knuckle.position.set(sideSign * 0.022, -0.005, 0.026);

      const frontFingers = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.076, 0.028), materials.darkChassis);
      frontFingers.position.set(0, -0.010, 0.035);

      const innerTips = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.070, 0.022), materials.cabInterior);
      innerTips.position.set(-sideSign * 0.026, -0.010, 0.016);

      const wristBridge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.038, 0.046, 10).rotateX(Math.PI / 2),
        materials.darkChassis,
      );
      wristBridge.position.set(sideSign * 0.026, -0.012, -0.044);

      thumbGroup.position.set(sideSign * 0.018, 0.042, -0.018);
      const thumbMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.013, 0.015, 0.046, 8),
        materials.darkChassis,
      );
      thumbMesh.rotation.z = sideSign * 1.15;
      thumbMesh.rotation.x = 0.35;
      thumbMesh.position.set(-sideSign * 0.016, 0.008, 0.008);
      thumbGroup.add(thumbMesh);

      handGroup.add(palm, knuckle, frontFingers, innerTips, wristBridge, thumbGroup);
      operatorGroup.add(handGroup);
    };

    buildGlovedHand(this.operatorLeftHand, this.operatorLeftThumb, 1);
    buildGlovedHand(this.operatorRightHand, this.operatorRightThumb, -1);

    // Operator Head, Safety Glasses & White Safety Hard Hat (hidden when camera is inside cab)
    this.operatorHeadGroup.position.set(-0.02, 1.24, -0.28);
    operatorGroup.add(this.operatorHeadGroup);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.10, 10), materials.operatorSkin);
    neck.position.y = -0.11;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), materials.operatorSkin);
    head.scale.set(0.92, 1.08, 1.0);
    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.042, 0.055), materials.darkChassis);
    goggles.position.set(0, 0.015, 0.092);

    const helmetDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      materials.safetyHelmet,
    );
    helmetDome.position.y = 0.032;
    const helmetBrim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.018, 0.085), materials.safetyHelmet);
    helmetBrim.position.set(0, 0.04, 0.11);
    helmetBrim.rotation.x = 0.14;
    const helmetRidge = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.025, 0.21), materials.safetyHelmet);
    helmetRidge.position.set(0, 0.155, -0.01);
    this.operatorHeadGroup.add(neck, head, goggles, helmetDome, helmetBrim, helmetRidge);

    [-0.34, 0.34].forEach((lx) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.12), materials.darkChassis);
      pod.position.set(lx, 1.93, 0.74);
      cabGroup.add(pod);

      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.065, 0.03), materials.workLightEmissive);
      lens.position.set(lx, 1.93, 0.805);
      cabGroup.add(lens);
      this.workLightMeshes.push(lens);
    });

    return beaconDome;
  }

  private buildBoom(materials: MaterialLibrary): void {
    // 1:1 Long-Reach 6.50m Curved Heavy Box-Section Gooseneck Boom
    const shape = new THREE.Shape();
    shape.moveTo(-0.28, -0.28);
    shape.lineTo(2.15, 1.65);
    shape.quadraticCurveTo(3.25, 2.60, 5.90, 2.98);
    shape.lineTo(5.75, 3.34);
    shape.quadraticCurveTo(2.92, 3.04, 1.68, 2.02);
    shape.lineTo(-0.38, 0.28);
    shape.closePath();

    const boomGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.52,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    boomGeo.translate(0, 0, -0.26);
    boomGeo.rotateY(-Math.PI / 2);

    const boomMesh = new THREE.Mesh(boomGeo, materials.yellowPaint);
    boomMesh.castShadow = true;
    boomMesh.receiveShadow = true;
    this.boomPivot.add(boomMesh);

    const pinGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.72, 16);
    pinGeo.rotateZ(Math.PI / 2);
    this.boomPivot.add(new THREE.Mesh(pinGeo, materials.gunmetalSteel));

    const midPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.115, 0.92, 14).rotateZ(Math.PI / 2),
      materials.chromeRod,
    );
    midPin.position.set(0, 1.66, 2.45);
    this.boomPivot.add(midPin);

    // Welded Under-Boom Trunnion Gusset Saddle connecting midPin & Boom Cylinder Rod Eyes solidly to Boom
    const trunnionSaddle = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.48, 0.56), materials.yellowPaint);
    trunnionSaddle.position.set(0, 1.84, 2.45);
    trunnionSaddle.castShadow = true;
    this.boomPivot.add(trunnionSaddle);

    [-0.25, 0.25, -0.43, 0.43].forEach((gx) => {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.46), materials.gunmetalSteel);
      cheek.position.set(gx, 1.78, 2.45);
      cheek.castShadow = true;
      this.boomPivot.add(cheek);
    });

    // Welded Stick Cylinder Mounting Bracket & Pin on Top of Gooseneck Boom Spine (0, 2.95, 2.45)
    [-0.14, 0.14].forEach((bx) => {
      const stickMountEar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 0.32), materials.gunmetalSteel);
      stickMountEar.position.set(bx, 2.80, 2.44);
      stickMountEar.castShadow = true;
      this.boomPivot.add(stickMountEar);
    });
    const stickMountPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.072, 0.072, 0.40, 12).rotateZ(Math.PI / 2),
      materials.chromeRod,
    );
    stickMountPin.position.set(0, 2.95, 2.45);
    this.boomPivot.add(stickMountPin);

    // Twin Rigid Chrome Steel Hydraulic Hard-Lines along Top Spine + Side Pipes + Clamp Blocks
    [-0.11, 0.11].forEach((px) => {
      const topPipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(px, 0.46, 0.24),
        new THREE.Vector3(px, 2.04, 1.72),
        new THREE.Vector3(px, 3.04, 3.05),
        new THREE.Vector3(px, 3.30, 5.15),
      ]);
      const topPipe = new THREE.Mesh(
        new THREE.TubeGeometry(topPipeCurve, 26, 0.020, 7, false),
        materials.chromeRod,
      );
      this.boomPivot.add(topPipe);
    });

    [-0.29, 0.29].forEach((hx) => {
      const sidePipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(hx, 0.12, 0.14),
        new THREE.Vector3(hx * 1.06, 1.72, 1.75),
        new THREE.Vector3(hx, 3.05, 3.65),
        new THREE.Vector3(hx * 0.90, 3.20, 5.45),
      ]);
      const sidePipe = new THREE.Mesh(
        new THREE.TubeGeometry(sidePipeCurve, 26, 0.025, 8, false),
        materials.hydraulicHose,
      );
      this.boomPivot.add(sidePipe);
    });

    // Steel Hydraulic Pipe Clamp Blocks along Boom Spine
    [
      { y: 1.38, z: 1.06, rx: -0.68 },
      { y: 2.52, z: 2.24, rx: -0.42 },
      { y: 3.12, z: 3.72, rx: -0.14 },
      { y: 3.24, z: 4.95, rx: 0.04 },
    ].forEach((cl) => {
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.07, 0.11), materials.darkChassis);
      clamp.position.set(0, cl.y, cl.z);
      clamp.rotation.x = cl.rx;
      this.boomPivot.add(clamp);
    });

    // 4 Flexible Boom-to-Stick Pivot Jumper Hoses + Stick Cylinder Jumper Loops
    [-0.21, -0.09, 0.09, 0.21].forEach((jx, idx) => {
      const jumperCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(jx, 3.28, 5.18),
        new THREE.Vector3(jx * 1.12, 3.62 + (idx % 2) * 0.08, 5.64),
        new THREE.Vector3(jx * 1.05, 3.24, 6.02),
        new THREE.Vector3(jx * 0.85, 2.86, 5.92),
      ]);
      const jumper = new THREE.Mesh(
        new THREE.TubeGeometry(jumperCurve, 16, 0.022, 7, false),
        materials.hydraulicHose,
      );
      this.boomPivot.add(jumper);
    });

    [-0.14, 0.14].forEach((sx) => {
      const cylLoop = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 2.56, 2.26),
        new THREE.Vector3(sx * 1.25, 2.98, 2.24),
        new THREE.Vector3(sx * 0.95, 3.04, 2.56),
      ]);
      this.boomPivot.add(
        new THREE.Mesh(new THREE.TubeGeometry(cylLoop, 12, 0.020, 7, false), materials.hydraulicHose),
      );
    });

    // Boom Worklight Wiring Conduit & Twin Floodlights
    const boomWireCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.30, 0.22, 0.18),
      new THREE.Vector3(0.31, 1.38, 1.40),
      new THREE.Vector3(0.32, 1.84, 2.42),
    ]);
    this.boomPivot.add(
      new THREE.Mesh(new THREE.TubeGeometry(boomWireCurve, 14, 0.013, 6, false), materials.darkChassis),
    );

    [-0.32, 0.32].forEach((lx) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.15), materials.darkChassis);
      pod.position.set(lx, 1.85, 2.48);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.03), materials.workLightEmissive);
      lens.position.set(lx, 1.85, 2.56);
      this.boomPivot.add(pod, lens);
      this.workLightMeshes.push(lens);
    });
  }

  private buildStick(materials: MaterialLibrary): void {
    // 1:1 Elongated 3.65m Heavy Dipper Stick ("Sendok" Arm)
    const shape = new THREE.Shape();
    shape.moveTo(-0.24, 0.82);
    shape.lineTo(0.24, 0.72);
    shape.lineTo(0.36, -3.66);
    shape.lineTo(0.04, -3.70);
    shape.lineTo(-0.26, 0.05);
    shape.closePath();

    const stickGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    stickGeo.translate(0, 0, -0.18);
    stickGeo.rotateY(-Math.PI / 2);

    const stickMesh = new THREE.Mesh(stickGeo, materials.yellowPaint);
    stickMesh.castShadow = true;
    stickMesh.receiveShadow = true;
    this.stickPivot.add(stickMesh);

    const pinGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.64, 16);
    pinGeo.rotateZ(Math.PI / 2);
    this.stickPivot.add(new THREE.Mesh(pinGeo, materials.gunmetalSteel));

    // Top Stick Cylinder Rod Clevis Pin & Boss at (0, 0.72, -0.18)
    const stickCylPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 0.44, 12).rotateZ(Math.PI / 2),
      materials.chromeRod,
    );
    stickCylPin.position.set(0, 0.72, -0.18);
    this.stickPivot.add(stickCylPin);

    // Twin-Ear Welded Bucket Cylinder Mounting Saddle & Pin at (0, -0.68, 0.38)
    [-0.12, 0.12].forEach((ex) => {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.30, 0.34), materials.gunmetalSteel);
      ear.position.set(ex, -0.68, 0.31);
      ear.castShadow = true;
      this.stickPivot.add(ear);
    });
    const bktCylPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.058, 0.34, 12).rotateZ(Math.PI / 2),
      materials.chromeRod,
    );
    bktCylPin.position.set(0, -0.68, 0.38);
    this.stickPivot.add(bktCylPin);

    // Idler Link Nose Boss & Pin at (0, -3.02, 0.14)
    [-0.21, 0.21].forEach((ix) => {
      const noseEar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.28), materials.gunmetalSteel);
      noseEar.position.set(ix, -3.02, 0.18);
      this.stickPivot.add(noseEar);
    });
    const nosePin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.50, 12).rotateZ(Math.PI / 2),
      materials.chromeRod,
    );
    nosePin.position.set(0, -3.02, 0.14);
    this.stickPivot.add(nosePin);

    // Rigid Steel Hydraulic Hard-Lines along Dipper Stick + Clamps + Bucket Cylinder Hoses
    [-0.14, 0.14].forEach((sx) => {
      const stickPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.017, 0.017, 2.95, 8),
        materials.chromeRod,
      );
      stickPipe.position.set(sx, -1.42, 0.24);
      stickPipe.rotation.x = -0.025;
      this.stickPivot.add(stickPipe);

      const auxFitting = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.06, 0.06), materials.brassFitting);
      auxFitting.position.set(sx, -2.92, 0.21);
      this.stickPivot.add(auxFitting);

      // Flexible Hose Looping from Stick Top Manifold into Bucket Cylinder Barrel
      const bktHose = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 0.08, 0.26),
        new THREE.Vector3(sx * 1.35, -0.24, 0.56),
        new THREE.Vector3(sx * 0.92, -0.62, 0.48),
      ]);
      this.stickPivot.add(
        new THREE.Mesh(new THREE.TubeGeometry(bktHose, 14, 0.020, 7, false), materials.hydraulicHose),
      );
    });

    [-0.42, -1.35, -2.28].forEach((cy) => {
      const sClamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.08), materials.darkChassis);
      sClamp.position.set(0, cy, 0.24);
      this.stickPivot.add(sClamp);
    });

    const wearStrip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.85, 0.04), materials.gunmetalSteel);
    wearStrip.position.set(0, -2.25, -0.10);
    wearStrip.rotation.x = -0.05;
    this.stickPivot.add(wearStrip);
  }

  private buildBucket(materials: MaterialLibrary): { group: THREE.Group; core: THREE.Mesh } {
    // Shared Top Hinge Bracket Ears matching 4-bar linkage pin width
    const earGeo = new THREE.BoxGeometry(0.10, 0.38, 0.54);
    [-0.18, 0.18].forEach((ex) => {
      const ear = new THREE.Mesh(earGeo, materials.gunmetalSteel);
      ear.position.set(ex, 0.14, 0.18);
      ear.castShadow = true;
      this.bucketPivot.add(ear);
    });

    // Shared Base Bucket Shell Profile & Side Cheek Geometry (extruded cleanly per variant width)
    const bShape = new THREE.Shape();
    bShape.moveTo(-0.08, 0.18);
    bShape.lineTo(0.50, 0.28);
    bShape.quadraticCurveTo(0.94, -0.14, 0.88, -0.82);
    bShape.quadraticCurveTo(0.76, -1.26, 0.14, -1.32);
    bShape.lineTo(-0.72, -1.20);
    bShape.lineTo(-0.66, -1.02);
    bShape.lineTo(0.12, -1.12);
    bShape.quadraticCurveTo(0.56, -1.04, 0.64, -0.64);
    bShape.quadraticCurveTo(0.66, -0.12, 0.28, 0.02);
    bShape.lineTo(-0.08, 0.0);
    bShape.closePath();

    const ribShape = new THREE.Shape();
    ribShape.moveTo(0.58, 0.02);
    ribShape.quadraticCurveTo(1.00, -0.24, 0.94, -0.84);
    ribShape.quadraticCurveTo(0.80, -1.30, 0.16, -1.36);
    ribShape.lineTo(0.16, -1.28);
    ribShape.quadraticCurveTo(0.74, -1.22, 0.86, -0.80);
    ribShape.quadraticCurveTo(0.92, -0.22, 0.52, 0.02);
    ribShape.closePath();
    const ribGeo = new THREE.ExtrudeGeometry(ribShape, { depth: 0.08, bevelEnabled: false });
    ribGeo.translate(0, 0, -0.04);
    ribGeo.rotateY(-Math.PI / 2);

    const sidePlateShape = new THREE.Shape();
    sidePlateShape.moveTo(-0.08, 0.16);
    sidePlateShape.lineTo(0.49, 0.26);
    sidePlateShape.quadraticCurveTo(0.90, -0.14, 0.84, -0.78);
    sidePlateShape.quadraticCurveTo(0.72, -1.20, 0.14, -1.26);
    sidePlateShape.lineTo(-0.68, -1.16);
    sidePlateShape.lineTo(-0.22, -0.40);
    sidePlateShape.closePath();
    const sidePlateGeo = new THREE.ExtrudeGeometry(sidePlateShape, {
      depth: 0.055,
      bevelEnabled: false,
    });
    sidePlateGeo.translate(0, 0, -0.0275);
    sidePlateGeo.rotateY(-Math.PI / 2);

    const adapterGeo = new THREE.BoxGeometry(0.11, 0.10, 0.20);
    const toothGeo = new THREE.ConeGeometry(0.066, 0.32, 4);
    toothGeo.rotateY(Math.PI / 4);
    toothGeo.rotateX(-Math.PI / 2);

    const buildShellGroup = (
      widthM: number,
      ribPositions: number[],
      shellMat: THREE.Material,
      ribMat: THREE.Material,
      includeSideCutters: boolean,
    ): THREE.Group => {
      const grp = new THREE.Group();
      const half = widthM * 0.5;
      const shellGeo = new THREE.ExtrudeGeometry(bShape, {
        depth: widthM,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 2,
      });
      shellGeo.translate(0, 0, -half);
      shellGeo.rotateY(-Math.PI / 2);
      const shell = new THREE.Mesh(shellGeo, shellMat);
      shell.castShadow = true;
      shell.receiveShadow = true;
      grp.add(shell);

      for (const rx of ribPositions) {
        const rib = new THREE.Mesh(ribGeo, ribMat);
        rib.position.x = rx;
        rib.castShadow = true;
        grp.add(rib);
      }

      for (const sx of [-half, half]) {
        const plate = new THREE.Mesh(sidePlateGeo, shellMat);
        plate.position.x = sx;
        plate.castShadow = true;
        plate.receiveShadow = true;
        grp.add(plate);

        if (includeSideCutters) {
          const sc = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.52, 0.14), ribMat);
          sc.position.set(sx, -0.92, -0.46);
          sc.rotation.x = 0.45;
          grp.add(sc);
        }
      }

      // Cross-brace top bar connecting narrow/wide cheeks neatly to hinge ears
      if (widthM > 1.2 || widthM < 0.8) {
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(widthM, 0.56), 0.11, 0.16),
          ribMat,
        );
        bar.position.set(0, 0.22, 0.16);
        bar.castShadow = true;
        grp.add(bar);
      }
      return grp;
    };

    // --- 1. STANDARD GP BUCKET (1.08m, 5 forged teeth) ---
    const stdGroup = buildShellGroup(1.08, [-0.36, 0, 0.36], materials.bucketSteel, materials.gunmetalSteel, true);
    for (let t = -2; t <= 2; t++) {
      const adapter = new THREE.Mesh(adapterGeo, materials.gunmetalSteel);
      adapter.position.set(t * 0.22, -1.13, -0.65);
      adapter.rotation.x = -0.22;
      stdGroup.add(adapter);

      const tooth = new THREE.Mesh(toothGeo, materials.bucketTeeth);
      tooth.position.set(t * 0.22, -1.17, -0.81);
      tooth.rotation.x = -0.22;
      tooth.castShadow = true;
      stdGroup.add(tooth);
    }
    this.bucketVariantGroups.standard = stdGroup;
    this.bucketPivot.add(stdGroup);

    // --- 2. NARROW TRENCHING BUCKET (0.62m, 3 heavy deep-cut teeth) ---
    const trenchGroup = buildShellGroup(0.62, [-0.17, 0.17], materials.bucketSteel, materials.yellowAccent, true);
    const longToothGeo = new THREE.ConeGeometry(0.062, 0.38, 4);
    longToothGeo.rotateY(Math.PI / 4);
    longToothGeo.rotateX(-Math.PI / 2);
    for (let t = -1; t <= 1; t++) {
      const adapter = new THREE.Mesh(adapterGeo, materials.gunmetalSteel);
      adapter.position.set(t * 0.20, -1.13, -0.66);
      adapter.rotation.x = -0.24;
      trenchGroup.add(adapter);

      const tooth = new THREE.Mesh(longToothGeo, materials.bucketTeeth);
      tooth.position.set(t * 0.20, -1.18, -0.85);
      tooth.rotation.x = -0.24;
      tooth.castShadow = true;
      trenchGroup.add(tooth);
    }
    trenchGroup.visible = false;
    this.bucketVariantGroups.trenching = trenchGroup;
    this.bucketPivot.add(trenchGroup);

    // --- 3. WIDE GRADING / DITCHING BUCKET (1.72m, smooth bolt-on flat cutting edge, zero teeth) ---
    const gradeGroup = buildShellGroup(
      1.72,
      [-0.68, -0.24, 0.24, 0.68],
      materials.darkChassis,
      materials.yellowAccent,
      false,
    );
    const flatBlade = new THREE.Mesh(
      new THREE.BoxGeometry(1.78, 0.075, 0.22),
      materials.bucketTeeth,
    );
    flatBlade.position.set(0, -1.15, -0.73);
    flatBlade.rotation.x = -0.2;
    flatBlade.castShadow = true;
    gradeGroup.add(flatBlade);
    // Lateral side wear wings
    [-0.86, 0.86].forEach((wx) => {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.68), materials.yellowAccent);
      wing.position.set(wx, -1.04, -0.35);
      wing.rotation.x = -0.18;
      gradeGroup.add(wing);
    });
    gradeGroup.visible = false;
    this.bucketVariantGroups.grading = gradeGroup;
    this.bucketPivot.add(gradeGroup);

    // --- 4. HEAVY ROCK & GOLD MINING V-EDGE BUCKET (1.24m, 6 oversized chevron rock teeth & armor gussets) ---
    const rockGroup = buildShellGroup(
      1.24,
      [-0.46, -0.16, 0.16, 0.46],
      materials.gunmetalSteel,
      materials.yellowAccent,
      true,
    );
    // Heavy V-nose cutting lip plate + serrated rock cheek armor
    const vLipLeft = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.26), materials.darkChassis);
    vLipLeft.position.set(-0.30, -1.14, -0.71);
    vLipLeft.rotation.set(-0.22, -0.18, 0);
    rockGroup.add(vLipLeft);
    const vLipRight = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.26), materials.darkChassis);
    vLipRight.position.set(0.30, -1.14, -0.71);
    vLipRight.rotation.set(-0.22, 0.18, 0);
    rockGroup.add(vLipRight);

    const rockToothGeo = new THREE.ConeGeometry(0.078, 0.39, 4);
    rockToothGeo.rotateY(Math.PI / 4);
    rockToothGeo.rotateX(-Math.PI / 2);
    const rockOffsets = [-0.52, -0.31, -0.11, 0.11, 0.31, 0.52];
    for (const rx of rockOffsets) {
      const chevronZ = Math.abs(rx) < 0.2 ? -0.10 : Math.abs(rx) < 0.4 ? -0.05 : 0;
      const adapter = new THREE.Mesh(adapterGeo, materials.yellowAccent);
      adapter.position.set(rx, -1.13, -0.66 + chevronZ);
      adapter.rotation.x = -0.22;
      rockGroup.add(adapter);

      const tooth = new THREE.Mesh(rockToothGeo, materials.bucketTeeth);
      tooth.position.set(rx, -1.18, -0.84 + chevronZ);
      tooth.rotation.x = -0.22;
      tooth.castShadow = true;
      rockGroup.add(tooth);
    }
    [-0.63, 0.63].forEach((sx) => {
      const armor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.22), materials.yellowAccent);
      armor.position.set(sx, -0.82, -0.34);
      armor.rotation.x = 0.48;
      rockGroup.add(armor);
    });
    rockGroup.visible = false;
    this.bucketVariantGroups.rock_heavy = rockGroup;
    this.bucketPivot.add(rockGroup);

    // --- 5. HYDRAULIC LOG GRAPPLE (PENJEPIT KAYU GELONDONGAN) ---
    const grappleGroup = new THREE.Group();
    // Upper rotator neck & hydraulic swivel manifold block
    const neckBlock = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.34, 0.44),
      materials.gunmetalSteel,
    );
    neckBlock.position.set(0, -0.06, 0.10);
    neckBlock.castShadow = true;
    grappleGroup.add(neckBlock);

    const rotatorTurret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 0.28, 16),
      materials.darkChassis,
    );
    rotatorTurret.position.set(0, -0.34, 0.04);
    rotatorTurret.castShadow = true;
    grappleGroup.add(rotatorTurret);

    // Brass swivel ports + twin aux hydraulic hoses feeding grapple jaws
    [-0.14, 0.14].forEach((hx) => {
      const port = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.08), materials.brassFitting);
      port.position.set(hx * 1.1, -0.26, 0.16);
      grappleGroup.add(port);
      const hoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(hx * 1.1, -0.26, 0.16),
        new THREE.Vector3(hx * 1.65, -0.44, 0.24),
        new THREE.Vector3(hx * 1.25, -0.62, 0.06),
      ]);
      grappleGroup.add(
        new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 10, 0.018, 6, false), materials.hydraulicHose),
      );
    });

    // Main yellow structural crossbeam yoke
    const yokeBeam = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.22, 0.42),
      materials.yellowPaint,
    );
    yokeBeam.position.set(0, -0.54, 0.0);
    yokeBeam.castShadow = true;
    grappleGroup.add(yokeBeam);

    // Jaw hinge pins & heavy end cheek gussets
    [-0.38, 0.38].forEach((jx) => {
      const gusset = new THREE.Mesh(
        new THREE.BoxGeometry(0.10, 0.30, 0.56),
        materials.gunmetalSteel,
      );
      gusset.position.set(jx, -0.62, 0.0);
      gusset.castShadow = true;
      grappleGroup.add(gusset);
    });

    const frontPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 1.02, 12).rotateZ(Math.PI / 2),
      materials.chromeRod,
    );
    frontPin.position.set(0, -0.66, -0.18);
    const rearPin = frontPin.clone();
    rearPin.position.set(0, -0.66, 0.18);
    grappleGroup.add(frontPin, rearPin);

    // Opposing curved forged steel claw tine shape (extruded for twin-tine jaws)
    const frontClawShape = new THREE.Shape();
    frontClawShape.moveTo(-0.08, 0.08);
    frontClawShape.lineTo(0.12, 0.06);
    frontClawShape.quadraticCurveTo(0.46, -0.14, 0.50, -0.58);
    frontClawShape.quadraticCurveTo(0.42, -0.94, 0.04, -1.04);
    frontClawShape.lineTo(-0.08, -0.96);
    frontClawShape.quadraticCurveTo(0.24, -0.82, 0.30, -0.52);
    frontClawShape.quadraticCurveTo(0.28, -0.18, 0.0, -0.06);
    frontClawShape.closePath();

    const frontClawGeo = new THREE.ExtrudeGeometry(frontClawShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    frontClawGeo.translate(0, 0, -0.045);
    frontClawGeo.rotateY(Math.PI / 2); // curves toward -Z

    const rearClawGeo = frontClawGeo.clone();
    rearClawGeo.rotateY(Math.PI); // curves toward +Z

    const crossBraceGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.84, 10);
    crossBraceGeo.rotateZ(Math.PI / 2);

    // Front animated claw jaw pivot (-Z side)
    this.grappleFrontJawPivot.position.set(0, -0.66, -0.18);
    [-0.36, 0.36].forEach((tx) => {
      const tine = new THREE.Mesh(frontClawGeo, materials.darkChassis);
      tine.position.set(tx, 0, 0);
      tine.castShadow = true;
      this.grappleFrontJawPivot.add(tine);
    });
    const fBrace = new THREE.Mesh(crossBraceGeo, materials.yellowAccent);
    fBrace.position.set(0, -0.52, -0.34);
    this.grappleFrontJawPivot.add(fBrace);
    grappleGroup.add(this.grappleFrontJawPivot);

    // Rear animated thumb claw jaw pivot (+Z side)
    this.grappleRearJawPivot.position.set(0, -0.66, 0.18);
    [-0.24, 0.24].forEach((tx) => {
      const tine = new THREE.Mesh(rearClawGeo, materials.darkChassis);
      tine.position.set(tx, 0, 0);
      tine.castShadow = true;
      this.grappleRearJawPivot.add(tine);
    });
    const rBrace = new THREE.Mesh(crossBraceGeo, materials.yellowAccent);
    rBrace.scale.set(0.75, 1, 1);
    rBrace.position.set(0, -0.52, 0.34);
    this.grappleRearJawPivot.add(rBrace);
    grappleGroup.add(this.grappleRearJawPivot);

    // Central clamp actuator cylinder
    const clampBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 0.44, 12),
      materials.gunmetalSteel,
    );
    clampBarrel.position.set(0, -0.62, 0.0);
    clampBarrel.rotation.z = Math.PI / 2;
    this.grappleClampCylRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.62, 10),
      materials.chromeRod,
    );
    this.grappleClampCylRod.position.set(0, -0.68, 0.0);
    this.grappleClampCylRod.rotation.x = Math.PI / 2;
    grappleGroup.add(clampBarrel, this.grappleClampCylRod);

    // Default open jaws stance
    this.grappleFrontJawPivot.rotation.x = -0.52;
    this.grappleRearJawPivot.rotation.x = 0.52;

    grappleGroup.visible = false;
    this.bucketVariantGroups.log_grapple = grappleGroup;
    this.bucketPivot.add(grappleGroup);

    // Anchor centered inside the grapple jaw cradle for log picking & carrying
    this.grappleGrabAnchor.position.set(0, -1.24, 0.0);
    this.bucketPivot.add(this.grappleGrabAnchor);

    // Dynamic Crushed & Crumbled Dirt Fill Inside Elongated Bucket Cavity (no smooth spheres)
    const dirtGroup = new THREE.Group();
    dirtGroup.position.set(0, -0.74, 0.10);
    dirtGroup.visible = false;
    this.bucketPivot.add(dirtGroup);

    // 1. Irregular fractured base core fitted cleanly inside concave steel bucket bowl
    const rawCoreGeo = new THREE.BoxGeometry(0.90, 0.50, 0.90, 9, 5, 9);
    const corePos = rawCoreGeo.attributes.position as THREE.BufferAttribute;
    const coreCols = new Float32Array(corePos.count * 3);
    for (let i = 0; i < corePos.count; i++) {
      let vx = corePos.getX(i);
      let vy = corePos.getY(i);
      let vz = corePos.getZ(i);

      // Taper bottom & back slightly so soil nestles inside curved steel shell without clipping outside
      const normY = (vy + 0.25) / 0.50; // 0 at bottom, 1 at top
      const crag =
        Math.sin(vx * 9.5 + vz * 7.2) * 0.055 +
        Math.cos(vz * 13.0 - vx * 6.0) * 0.045 +
        Math.sin((vx + vz) * 19.0) * 0.025;

      // Slope downward toward bucket cutting lip (-Z) and tuck rear curve (+Z)
      if (vz > 0.2) {
        vy += (vz - 0.2) * 0.22 * (1 - normY * 0.5);
      }
      if (normY > 0.65) {
        vy += crag * 1.45 - Math.max(0, -vz) * 0.14;
      } else {
        vy += crag * 0.45;
      }
      vx *= 0.96 - (1 - normY) * 0.08 + crag * 0.25;
      vz *= 0.94 - (1 - normY) * 0.06;

      corePos.setXYZ(i, vx, vy, vz);

      // Rich organic brown variation (dark moist base, lighter crumbled ridges)
      const shade = THREE.MathUtils.clamp(0.75 + normY * 0.28 + crag * 2.2, 0.48, 1.12);
      coreCols[i * 3] = 0.56 * shade;
      coreCols[i * 3 + 1] = 0.34 * shade;
      coreCols[i * 3 + 2] = 0.19 * shade;
    }
    rawCoreGeo.setAttribute('color', new THREE.BufferAttribute(coreCols, 3));
    const coreGeo = rawCoreGeo.toNonIndexed();
    rawCoreGeo.dispose();
    coreGeo.computeVertexNormals();

    const dirtCore = new THREE.Mesh(coreGeo, materials.crushedDirtMaterial);
    dirtCore.castShadow = true;
    dirtCore.receiveShadow = true;
    dirtGroup.add(dirtCore);

    // 2. Jagged broken soil clod geometry + tiny angular gravel pebbles heaped along open mouth
    const buildJaggedChunkGeo = (radius: number, seedBase: number): THREE.BufferGeometry => {
      const g = new THREE.DodecahedronGeometry(radius, 0);
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const h = Math.sin(px * 27.3 + py * 19.1 + pz * 31.7 + seedBase) * 0.5 + 0.5;
        const factor = 0.64 + h * 0.68;
        pos.setXYZ(i, px * factor, py * (0.58 + h * 0.62), pz * factor);
      }
      const out = g.toNonIndexed();
      g.dispose();
      const cArr = new Float32Array(out.attributes.position.count * 3);
      for (let i = 0; i < out.attributes.position.count; i++) {
        const vShade = 0.85 + Math.sin(i * 1.7 + seedBase) * 0.16;
        cArr[i * 3] = 0.54 * vShade;
        cArr[i * 3 + 1] = 0.33 * vShade;
        cArr[i * 3 + 2] = 0.18 * vShade;
      }
      out.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
      out.computeVertexNormals();
      return out;
    };

    const clodGeoA = buildJaggedChunkGeo(0.145, 1.3);
    const clodGeoB = buildJaggedChunkGeo(0.115, 4.7);
    const pebbleChunkGeo = buildJaggedChunkGeo(0.065, 8.9);

    let cSeed = 307;
    const cRand = () => {
      cSeed = (cSeed * 16807) % 2147483647;
      return (cSeed - 1) / 2147483646;
    };

    // 22 irregular broken earth clods across the scoop
    for (let i = 0; i < 22; i++) {
      const cx = (cRand() - 0.5) * 0.78;
      const cz = -0.44 + cRand() * 0.84;
      const cy = 0.08 + (1 - Math.abs(cx) * 1.1) * 0.14 + cRand() * 0.14 - Math.max(0, -cz) * 0.12;
      const geo = i % 2 === 0 ? clodGeoA : clodGeoB;
      const m = new THREE.Mesh(geo, materials.crushedDirtMaterial);
      m.position.set(cx, cy, cz);
      m.rotation.set(cRand() * Math.PI, cRand() * Math.PI, cRand() * Math.PI);
      const sx = 0.85 + cRand() * 0.75;
      const sy = 0.55 + cRand() * 0.65;
      const sz = 0.85 + cRand() * 0.75;
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      dirtGroup.add(m);
      this.dirtClods.push({
        mesh: m,
        threshold: 0.06 + (i / 22) * 0.78,
        targetScale: new THREE.Vector3(sx, sy, sz),
        baseY: cy,
      });
    }

    // 8 small gravel stones mixed visibly inside the crumbled bucket dirt
    for (let i = 0; i < 8; i++) {
      const px = (cRand() - 0.5) * 0.72;
      const pz = -0.42 + cRand() * 0.76;
      const py = 0.16 + cRand() * 0.18;
      const stone = new THREE.Mesh(pebbleChunkGeo, materials.rockMaterial);
      stone.position.set(px, py, pz);
      stone.rotation.set(cRand() * Math.PI, cRand() * Math.PI, cRand() * Math.PI);
      const ss = 0.75 + cRand() * 0.7;
      stone.scale.set(ss * 1.2, ss * 0.75, ss);
      stone.castShadow = true;
      dirtGroup.add(stone);
      this.dirtClods.push({
        mesh: stone,
        threshold: 0.18 + (i / 8) * 0.68,
        targetScale: new THREE.Vector3(ss * 1.2, ss * 0.75, ss),
        baseY: py,
      });
    }

    // Physics & Ground-Contact Anchors (Teeth, Belly Wear Ribs, Rear Spine)
    this.bucketTeethAnchor.position.set(0, -1.21, -0.94);
    this.bucketTeethLeftAnchor.position.set(0.46, -1.19, -0.92);
    this.bucketTeethRightAnchor.position.set(-0.46, -1.19, -0.92);
    this.bucketBottomAnchor.position.set(0, -1.36, 0.16);
    this.bucketBottomLeftAnchor.position.set(0.48, -1.33, 0.15);
    this.bucketBottomRightAnchor.position.set(-0.48, -1.33, 0.15);
    this.bucketBackAnchor.position.set(0, -0.84, 0.94);
    this.bucketDumpAnchor.position.set(0, -0.70, -0.24);
    this.bucketPivot.add(
      this.bucketTeethAnchor,
      this.bucketTeethLeftAnchor,
      this.bucketTeethRightAnchor,
      this.bucketBottomAnchor,
      this.bucketBottomLeftAnchor,
      this.bucketBottomRightAnchor,
      this.bucketBackAnchor,
      this.bucketDumpAnchor,
    );

    return { group: dirtGroup, core: dirtCore };
  }

  public setBucketType(type: BucketTypeId): void {
    (Object.keys(this.bucketVariantGroups) as BucketTypeId[]).forEach((key) => {
      this.bucketVariantGroups[key].visible = key === type;
    });

    if (type === 'trenching') {
      this.dirtMoundGroup.scale.set(0.58, 1, 1);
      this.bucketTeethAnchor.position.set(0, -1.21, -0.98);
      this.bucketTeethLeftAnchor.position.set(0.24, -1.19, -0.96);
      this.bucketTeethRightAnchor.position.set(-0.24, -1.19, -0.96);
      this.bucketBottomLeftAnchor.position.set(0.26, -1.33, 0.15);
      this.bucketBottomRightAnchor.position.set(-0.26, -1.33, 0.15);
    } else if (type === 'grading') {
      this.dirtMoundGroup.scale.set(1.54, 1, 1);
      this.bucketTeethAnchor.position.set(0, -1.19, -0.86);
      this.bucketTeethLeftAnchor.position.set(0.80, -1.18, -0.84);
      this.bucketTeethRightAnchor.position.set(-0.80, -1.18, -0.84);
      this.bucketBottomLeftAnchor.position.set(0.78, -1.33, 0.15);
      this.bucketBottomRightAnchor.position.set(-0.78, -1.33, 0.15);
    } else if (type === 'rock_heavy') {
      this.dirtMoundGroup.scale.set(1.14, 1, 1);
      this.bucketTeethAnchor.position.set(0, -1.22, -1.04);
      this.bucketTeethLeftAnchor.position.set(0.54, -1.19, -0.96);
      this.bucketTeethRightAnchor.position.set(-0.54, -1.19, -0.96);
      this.bucketBottomLeftAnchor.position.set(0.54, -1.33, 0.15);
      this.bucketBottomRightAnchor.position.set(-0.54, -1.33, 0.15);
    } else if (type === 'log_grapple') {
      this.dirtMoundGroup.visible = false;
      this.bucketTeethAnchor.position.set(0, -1.48, -0.18);
      this.bucketTeethLeftAnchor.position.set(0.38, -1.42, -0.18);
      this.bucketTeethRightAnchor.position.set(-0.38, -1.42, -0.18);
      this.bucketBottomAnchor.position.set(0, -1.52, 0.0);
      this.bucketBottomLeftAnchor.position.set(0.38, -1.46, 0.16);
      this.bucketBottomRightAnchor.position.set(-0.38, -1.46, 0.16);
      this.bucketBackAnchor.position.set(0, -1.36, 0.24);
      this.bucketDumpAnchor.position.set(0, -1.24, 0.0);
    } else {
      this.dirtMoundGroup.scale.set(1.0, 1, 1);
      this.bucketTeethAnchor.position.set(0, -1.21, -0.94);
      this.bucketTeethLeftAnchor.position.set(0.46, -1.19, -0.92);
      this.bucketTeethRightAnchor.position.set(-0.46, -1.19, -0.92);
      this.bucketBottomAnchor.position.set(0, -1.36, 0.16);
      this.bucketBottomLeftAnchor.position.set(0.48, -1.33, 0.15);
      this.bucketBottomRightAnchor.position.set(-0.48, -1.33, 0.15);
      this.bucketBackAnchor.position.set(0, -0.84, 0.94);
      this.bucketDumpAnchor.position.set(0, -0.70, -0.24);
    }
  }

  public setGrappleCloseRatio(closeRatio: number, holdingLog: boolean): void {
    const r = THREE.MathUtils.clamp(closeRatio, 0, 1);
    const closedAngle = holdingLog ? 0.14 : 0.34;
    const openAngle = -0.62;
    const fRot = THREE.MathUtils.lerp(openAngle, closedAngle, r);
    this.grappleFrontJawPivot.rotation.x = fRot;
    this.grappleRearJawPivot.rotation.x = -fRot;
    if (this.grappleClampCylRod) {
      this.grappleClampCylRod.scale.y = 0.65 + (1 - r) * 0.55;
    }
  }

  public setDirtLoadRatio(ratio: number): void {
    const r = THREE.MathUtils.clamp(ratio, 0, 1);
    if (r <= 0.02) {
      this.dirtMoundGroup.visible = false;
    } else {
      this.dirtMoundGroup.visible = true;
      const coreScaleY = 0.25 + r * 0.88;
      const coreScaleXZ = 0.68 + r * 0.34;
      this.dirtCoreMesh.scale.set(coreScaleXZ, coreScaleY, coreScaleXZ);
      this.dirtCoreMesh.position.y = -0.18 + r * 0.22;

      for (let i = 0; i < this.dirtClods.length; i++) {
        const clod = this.dirtClods[i];
        const localT = THREE.MathUtils.clamp((r - clod.threshold) / 0.22, 0, 1);
        if (localT <= 0.02) {
          clod.mesh.visible = false;
        } else {
          clod.mesh.visible = true;
          clod.mesh.scale.set(
            clod.targetScale.x * (0.45 + localT * 0.55),
            clod.targetScale.y * (0.45 + localT * 0.55),
            clod.targetScale.z * (0.45 + localT * 0.55),
          );
          clod.mesh.position.y = clod.baseY - 0.18 + r * 0.22;
        }
      }
    }
  }

  public setWorkLights(enabled: boolean): void {
    this.lightsEnabled = enabled;
    this.workSpotLight.visible = enabled;
    this.cabDomeLight.intensity = enabled ? 2.2 : 0.65;
    this.lightsSwitchRocker.rotation.x = enabled ? 0.26 : -0.26;
    this.lightsSwitchLedMat.emissiveIntensity = enabled ? 2.2 : 0.08;
    this.workLightMeshes.forEach((m) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = enabled ? 2.2 : 0.05;
    });
  }

  public getWorkLights(): boolean {
    return this.lightsEnabled;
  }

  public updateCabMechanisms(dt: number, doorOpen: boolean, wiperOn: boolean): void {
    this.doorOpenAnim = THREE.MathUtils.damp(this.doorOpenAnim, doorOpen ? 1 : 0, 7.5, dt);
    this.cabDoorPivot.rotation.y = this.doorOpenAnim * 1.65;
    this.doorSwitchRocker.rotation.x = THREE.MathUtils.damp(
      this.doorSwitchRocker.rotation.x,
      doorOpen ? 0.26 : -0.26,
      14,
      dt,
    );
    this.doorSwitchLedMat.emissiveIntensity = doorOpen ? 2.0 : 0.08;

    if (wiperOn) {
      this.wiperPhase += dt * 3.8;
      this.wiperAngle = Math.sin(this.wiperPhase) * 0.60;
    } else {
      this.wiperPhase = Math.PI * 0.38;
      this.wiperAngle = THREE.MathUtils.damp(this.wiperAngle, 0.56, 8.5, dt);
    }
    this.wiperPivot.rotation.z = this.wiperAngle;
    this.wiperSwitchRocker.rotation.x = THREE.MathUtils.damp(
      this.wiperSwitchRocker.rotation.x,
      wiperOn ? 0.26 : -0.26,
      14,
      dt,
    );
    this.wiperSwitchLedMat.emissiveIntensity = wiperOn ? 2.0 : 0.08;
  }

  public updateStarterSwitch(dt: number, engineState: EngineState): void {
    const targetAngle =
      engineState === 'starting' ? 1.15 : engineState === 'running' ? 0.58 : 0.0;
    this.starterKeyAngle = THREE.MathUtils.damp(this.starterKeyAngle, targetAngle, 14, dt);
    this.starterKeyPivot.rotation.y = this.starterKeyAngle;
    this.sideStarterKeyPivot.rotation.y = this.starterKeyAngle;

    if (engineState === 'starting') {
      this.starterLedMat.color.setHex(0xf59e0b);
      this.starterLedMat.emissive.setHex(0xf59e0b);
      this.starterLedMat.emissiveIntensity = 2.5;
    } else if (engineState === 'running') {
      this.starterLedMat.color.setHex(0x22c55e);
      this.starterLedMat.emissive.setHex(0x22c55e);
      this.starterLedMat.emissiveIntensity = 1.9;
    } else {
      this.starterLedMat.color.setHex(0xef4444);
      this.starterLedMat.emissive.setHex(0xef4444);
      this.starterLedMat.emissiveIntensity = 0.55;
    }
  }

  public getInteractiveCabMeshes(): THREE.Object3D[] {
    return this.cabInteractiveMeshes;
  }

  private buildDamageVisualOverlays(): void {
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownDamageGeos.push(g);
      return g;
    };

    // Anchors on turret for engine overheat smoke & front manifold hydraulic mist/leaks
    this.engineSmokeAnchor.position.set(-0.45, 1.33, -0.78);
    this.hydraulicLeakAnchor.position.set(-0.14, 0.48, 0.36);
    this.turret.add(this.engineSmokeAnchor, this.hydraulicLeakAnchor);

    // 1. Body / Counterweight / Cab / Side Skirt Scrapes & Dents ("lecet & penyok")
    this.bodyDamageGroup.visible = false;
    this.turret.add(this.bodyDamageGroup);

    const scratchPlaneGeo = trackGeo(new THREE.PlaneGeometry(0.95, 0.36));
    const longScratchGeo = trackGeo(new THREE.PlaneGeometry(1.32, 0.32));
    const dentPlateGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.22, 0.10));

    // Counterweight rear & side corner impact scuffs + crumpled corner brace
    const cwRearScrape = new THREE.Mesh(longScratchGeo, this.scrapeMat);
    cwRearScrape.position.set(-0.62, 0.70, -2.59);
    cwRearScrape.rotation.set(0, Math.PI, -0.09);
    this.bodyDamageGroup.add(cwRearScrape);

    const cwRightScrape = new THREE.Mesh(scratchPlaneGeo, this.scrapeMat);
    cwRightScrape.position.set(-1.39, 0.70, -2.02);
    cwRightScrape.rotation.set(0, -Math.PI / 2, 0.12);
    this.bodyDamageGroup.add(cwRightScrape);

    const cwLeftScrape = new THREE.Mesh(scratchPlaneGeo, this.scrapeMat);
    cwLeftScrape.position.set(1.39, 0.72, -1.98);
    cwLeftScrape.rotation.set(0, Math.PI / 2, -0.10);
    this.bodyDamageGroup.add(cwLeftScrape);

    const cwDent = new THREE.Mesh(dentPlateGeo, this.dentSteelMat);
    cwDent.position.set(1.06, 0.44, -2.56);
    cwDent.rotation.set(0.14, -0.18, 0.16);
    this.bodyDamageGroup.add(cwDent);

    // Right hydraulic tank & engine bay side door collision scrapes
    const tankSideScrape = new THREE.Mesh(scratchPlaneGeo, this.scrapeMat);
    tankSideScrape.position.set(-1.395, 0.62, 0.64);
    tankSideScrape.rotation.set(0, -Math.PI / 2, 0.08);
    this.bodyDamageGroup.add(tankSideScrape);

    const tankFrontScrape = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.76, 0.32)), this.scrapeMat);
    tankFrontScrape.position.set(-0.92, 0.62, 1.24);
    tankFrontScrape.rotation.z = -0.12;
    this.bodyDamageGroup.add(tankFrontScrape);

    const engineSideScrape = new THREE.Mesh(longScratchGeo, this.scrapeMat);
    engineSideScrape.position.set(-1.365, 0.70, -0.66);
    engineSideScrape.rotation.set(0, -Math.PI / 2, -0.07);
    this.bodyDamageGroup.add(engineSideScrape);

    // Cab side door & front corner dent/scuff (cabGroup at (0.80, 0.24, 0.28))
    const cabSideScrape = new THREE.Mesh(scratchPlaneGeo, this.scrapeMat);
    cabSideScrape.position.set(1.33, 0.66, 0.32);
    cabSideScrape.rotation.set(0, Math.PI / 2, 0.11);
    this.bodyDamageGroup.add(cabSideScrape);

    const cabSkirtDent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.20, 0.68)), this.dentSteelMat);
    cabSkirtDent.position.set(1.31, 0.42, 0.76);
    cabSkirtDent.rotation.set(0.08, 0.14, -0.18);
    this.cabRightSkirtDentMesh = cabSkirtDent;
    this.bodyDamageGroup.add(cabSkirtDent);

    // 2. Engine Overheat Soot & Scorch Stains (Mesin)
    this.engineDamageGroup.visible = false;
    this.turret.add(this.engineDamageGroup);

    const hoodSoot = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.24, 1.38)), this.engineSootMat);
    hoodSoot.rotation.x = -Math.PI / 2;
    hoodSoot.position.set(-0.45, 1.312, -0.78);
    this.engineDamageGroup.add(hoodSoot);

    const louverSootR = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.42, 0.68)), this.engineSootMat);
    louverSootR.rotation.y = -Math.PI / 2;
    louverSootR.position.set(-1.368, 0.74, -0.68);
    this.engineDamageGroup.add(louverSootR);

    const louverSootL = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.02, 0.64)), this.engineSootMat);
    louverSootL.rotation.y = Math.PI / 2;
    louverSootL.position.set(1.392, 0.72, -0.25);
    this.engineDamageGroup.add(louverSootL);

    const exhaustSootBand = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.112, 0.116, 0.46, 14)),
      this.engineSootMat,
    );
    exhaustSootBand.position.set(-0.68, 1.72, -1.18);
    this.engineDamageGroup.add(exhaustSootBand);

    // 3. Hydraulic Oil Leak Wet Streaks on Valve Block & Cylinder Seals (Hidrolik)
    this.hydraulicDamageGroup.visible = false;
    this.turret.add(this.hydraulicDamageGroup);

    const valveOilPuddle = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.76, 0.62)), this.hydraulicOilMat);
    valveOilPuddle.rotation.x = -Math.PI / 2;
    valveOilPuddle.position.set(-0.14, 0.255, 0.34);
    this.hydraulicDamageGroup.add(valveOilPuddle);

    const valveLeakCoat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 0.23, 0.42)), this.hydraulicOilMat);
    valveLeakCoat.position.set(-0.14, 0.365, 0.24);
    this.hydraulicDamageGroup.add(valveLeakCoat);

    // Oil leak collars around boom, stick & bucket cylinder gland seals
    const cylLeakGeo = trackGeo(new THREE.CylinderGeometry(0.138, 0.146, 0.56, 14).rotateX(Math.PI / 2));
    [
      { parent: this.boomCylLeftBarrel, z: 1.62, scale: 1.0 },
      { parent: this.boomCylRightBarrel, z: 1.62, scale: 1.0 },
      { parent: this.stickCylBarrel, z: 1.88, scale: 0.90 },
      { parent: this.bucketCylBarrel, z: 1.54, scale: 0.76 },
    ].forEach((entry) => {
      const m = new THREE.Mesh(cylLeakGeo, this.hydraulicOilMat);
      m.position.set(0, 0, entry.z);
      m.scale.setScalar(entry.scale);
      m.visible = false;
      entry.parent.add(m);
      this.bucketDamageGroups.push(m as unknown as THREE.Group); // tracked via hydraulicDamageGroup sync below? Better keep separate list!
      m.userData.isHydraulicLeak = true;
    });

    // Stick nose oil drip streak
    const stickDrip = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.28, 1.25)), this.hydraulicOilMat);
    stickDrip.position.set(0, -1.85, 0.22);
    stickDrip.userData.isHydraulicLeak = true;
    stickDrip.visible = false;
    this.stickPivot.add(stickDrip);
    this.bucketDamageGroups.push(stickDrip as unknown as THREE.Group);

    // 4. Bucket / Teeth Wear & Bare-Metal Cheek Scuffs (Gigi Sekop)
    const addBucketWear = (grp: THREE.Group, widthM: number, isGrapple = false) => {
      const wearGrp = new THREE.Group();
      wearGrp.visible = false;
      if (isGrapple) {
        [-0.36, 0.36].forEach((jx) => {
          const tipWear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.13, 0.32, 0.20)), this.bucketWearMat);
          tipWear.position.set(jx, -0.76, -0.34);
          wearGrp.add(tipWear);
        });
      } else {
        const edgeWear = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(widthM + 0.04, 0.10, 0.26)),
          this.bucketWearMat,
        );
        edgeWear.position.set(0, -1.16, -0.78);
        edgeWear.rotation.x = -0.22;
        wearGrp.add(edgeWear);

        const bellyWear = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(widthM * 0.85, 0.05, 0.72)),
          this.bucketWearMat,
        );
        bellyWear.position.set(0, -1.27, -0.18);
        wearGrp.add(bellyWear);

        [-widthM * 0.51, widthM * 0.51].forEach((sx) => {
          const cheekWear = new THREE.Mesh(
            trackGeo(new THREE.PlaneGeometry(0.68, 0.42)),
            this.bucketWearMat,
          );
          cheekWear.position.set(sx, -0.96, -0.25);
          cheekWear.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
          wearGrp.add(cheekWear);
        });
      }
      grp.add(wearGrp);
      wearGrp.userData.isBucketWear = true;
      this.bucketDamageGroups.push(wearGrp);
    };

    addBucketWear(this.bucketVariantGroups.standard, 1.08);
    addBucketWear(this.bucketVariantGroups.trenching, 0.62);
    addBucketWear(this.bucketVariantGroups.grading, 1.72);
    addBucketWear(this.bucketVariantGroups.rock_heavy, 1.24);
    addBucketWear(this.bucketVariantGroups.log_grapple, 0.92, true);
  }

  public setDamageVisuals(
    engineWearPct: number,
    hydraulicWearPct: number,
    teethWearPct: number,
    bodyImpactSeverity: number,
  ): void {
    const eDmg = THREE.MathUtils.clamp((85 - engineWearPct) / 65, 0, 1);
    const hDmg = THREE.MathUtils.clamp((85 - hydraulicWearPct) / 65, 0, 1);
    const tDmg = THREE.MathUtils.clamp((85 - teethWearPct) / 65, 0, 1);
    const impact = THREE.MathUtils.clamp(bodyImpactSeverity, 0, 1);
    const bodyDmg = Math.max(impact, Math.max(eDmg, hDmg) * 0.55);

    const sig = `${Math.round(bodyDmg * 25)}_${Math.round(eDmg * 25)}_${Math.round(hDmg * 25)}_${Math.round(tDmg * 25)}`;
    if (sig === this.lastDamageSig) return;
    this.lastDamageSig = sig;

    const showBody = bodyDmg > 0.04;
    this.bodyDamageGroup.visible = showBody;
    this.scrapeMat.opacity = bodyDmg * 0.88;
    this.dentSteelMat.opacity = Math.min(1, bodyDmg * 1.15);

    if (this.rearBumperMesh) {
      this.rearBumperMesh.rotation.z = bodyDmg > 0.15 ? -0.055 * bodyDmg : 0;
      this.rearBumperMesh.rotation.y = bodyDmg > 0.25 ? 0.035 * bodyDmg : 0;
      this.rearBumperMesh.position.z = -2.59 + bodyDmg * 0.045;
    }
    if (this.cabRightSkirtDentMesh) {
      this.cabRightSkirtDentMesh.visible = bodyDmg > 0.18;
    }

    const showEngine = eDmg > 0.05;
    this.engineDamageGroup.visible = showEngine;
    this.engineSootMat.opacity = eDmg * 0.86;
    if (this.topEngineHoodMesh) {
      this.topEngineHoodMesh.rotation.z = eDmg > 0.35 ? (eDmg - 0.35) * 0.09 : 0;
      this.topEngineHoodMesh.position.y = 1.22 + (eDmg > 0.35 ? (eDmg - 0.35) * 0.04 : 0);
    }

    const showHydraulic = hDmg > 0.05;
    this.hydraulicDamageGroup.visible = showHydraulic;
    this.hydraulicOilMat.opacity = hDmg * 0.85;

    const showTeeth = tDmg > 0.05;
    this.bucketWearMat.opacity = tDmg * 0.78;

    for (let i = 0; i < this.bucketDamageGroups.length; i++) {
      const obj = this.bucketDamageGroups[i];
      if (obj.userData.isHydraulicLeak) {
        obj.visible = showHydraulic;
      } else if (obj.userData.isBucketWear) {
        obj.visible = showTeeth;
      }
    }
  }

  public dispose(): void {
    this.doorSwitchLedMat.dispose();
    this.lightsSwitchLedMat.dispose();
    this.wiperSwitchLedMat.dispose();
    this.starterLedMat.dispose();
    this.ownDamageGeos.forEach((g) => g.dispose());
    this.ownDamageMats.forEach((m) => m.dispose());
  }

  public scrollTracks(leftDelta: number, rightDelta: number): void {
    if (Math.abs(leftDelta) > 0.0001) {
      this.leftTrackPhase += leftDelta;
      this.updateTrackShoesMesh(this.leftTrackShoes, this.leftTrackPhase);
    }
    if (Math.abs(rightDelta) > 0.0001) {
      this.rightTrackPhase += rightDelta;
      this.updateTrackShoesMesh(this.rightTrackShoes, this.rightTrackPhase);
    }
  }

  private lastJoyInitialized = false;
  private lastJoySwing = 0;
  private lastJoyStick = 0;
  private lastJoyBoom = 0;
  private lastJoyBucket = 0;
  private lastJoyDrive = 0;
  private lastJoySteer = 0;

  public updateInteriorJoysticks(
    swingIn: number,
    stickIn: number,
    boomIn: number,
    bucketIn: number,
    driveIn = 0,
    steerIn = 0,
  ): void {
    if (
      this.lastJoyInitialized &&
      Math.abs(swingIn - this.lastJoySwing) < 0.0003 &&
      Math.abs(stickIn - this.lastJoyStick) < 0.0003 &&
      Math.abs(boomIn - this.lastJoyBoom) < 0.0003 &&
      Math.abs(bucketIn - this.lastJoyBucket) < 0.0003 &&
      Math.abs(driveIn - this.lastJoyDrive) < 0.0003 &&
      Math.abs(steerIn - this.lastJoySteer) < 0.0003
    ) {
      return;
    }
    this.lastJoyInitialized = true;
    this.lastJoySwing = swingIn;
    this.lastJoyStick = stickIn;
    this.lastJoyBoom = boomIn;
    this.lastJoyBucket = bucketIn;
    this.lastJoyDrive = driveIn;
    this.lastJoySteer = steerIn;

    // Tilt dual ISO pilot joysticks in real-time
    this.leftJoystick.rotation.set(stickIn * 0.30, 0, -swingIn * 0.30);
    this.rightJoystick.rotation.set(-boomIn * 0.30, 0, bucketIn * 0.30);

    const leftTrackCmd = THREE.MathUtils.clamp(driveIn - steerIn * 0.6, -1, 1);
    const rightTrackCmd = THREE.MathUtils.clamp(driveIn + steerIn * 0.6, -1, 1);
    this.leftTravelLever.rotation.x = -0.28 + leftTrackCmd * 0.22;
    this.rightTravelLever.rotation.x = -0.28 + rightTrackCmd * 0.22;

    // Subtle pedal-pressing boot pitch & natural operator torso/head weight shift
    this.operatorLeftBoot.rotation.x = leftTrackCmd * 0.20;
    this.operatorRightBoot.rotation.x = rightTrackCmd * 0.20;

    this.operatorTorsoGroup.rotation.x = 0.08 + stickIn * 0.045 - boomIn * 0.035;
    this.operatorTorsoGroup.rotation.z = -swingIn * 0.045;
    this.operatorHeadGroup.rotation.y = swingIn * 0.16;
    this.operatorHeadGroup.rotation.x = -boomIn * 0.05 + stickIn * 0.04;

    // Solve real-time 2-bone arm IK from torso shoulders to each moving joystick grip
    this.solveOperatorArmIK(
      1,
      this.leftJoystick,
      this.operatorLeftUpperArm,
      this.operatorLeftForearm,
      this.operatorLeftHand,
      this.operatorLeftThumb,
      Math.max(Math.abs(swingIn), Math.abs(stickIn)),
    );
    this.solveOperatorArmIK(
      -1,
      this.rightJoystick,
      this.operatorRightUpperArm,
      this.operatorRightForearm,
      this.operatorRightHand,
      this.operatorRightThumb,
      Math.max(Math.abs(boomIn), Math.abs(bucketIn)),
    );
  }

  private solveOperatorArmIK(
    sideSign: 1 | -1,
    joystick: THREE.Group,
    upperArm: THREE.Group,
    forearm: THREE.Group,
    hand: THREE.Group,
    thumb: THREE.Group,
    effort: number,
  ): void {
    // 1. Place & orient gloved hand directly onto the tilted joystick handle
    _ikQuat.setFromEuler(joystick.rotation);
    _ikEuler.copy(joystick.rotation);
    hand.position.set(0, 0.255, 0).applyQuaternion(_ikQuat).add(joystick.position);
    hand.rotation.copy(_ikEuler);

    // Thumb presses slightly into the thumb cap when operating joystick
    thumb.rotation.x = effort * 0.24;
    thumb.rotation.z = sideSign * effort * 0.12;

    // 2. Exact wrist-socket target in cabGroup space
    _ikWrist.set(sideSign * 0.026, -0.012, -0.052).applyQuaternion(_ikQuat).add(hand.position);

    // 3. Exact shoulder socket transformed by torso lean in cabGroup space
    _ikQuat.setFromEuler(this.operatorTorsoGroup.rotation);
    _ikShoulder
      .set(sideSign * 0.22, 0.17, 0.03)
      .applyQuaternion(_ikQuat)
      .add(this.operatorTorsoGroup.position);

    // 4. Analytical 2-bone IK solution for elbow position in cabGroup space
    _ikDir.copy(_ikWrist).sub(_ikShoulder);
    const maxReach = ARM_UPPER_LEN + ARM_FOREARM_LEN - 0.012;
    const rawDist = _ikDir.length();
    const d = THREE.MathUtils.clamp(rawDist, 0.18, maxReach);
    if (rawDist > 0.0001) {
      _ikDir.divideScalar(rawDist);
    } else {
      _ikDir.set(0, 0, 1);
    }

    // Outward-and-downward anatomical elbow pole keeps elbow naturally over armrest
    _ikPole.set(sideSign * 0.42, -1.0, -0.14).normalize();
    const poleDot = _ikPole.dot(_ikDir);
    _ikBend.copy(_ikPole).addScaledVector(_ikDir, -poleDot);
    if (_ikBend.lengthSq() < 0.0001) {
      _ikBend.set(sideSign * 0.5, -0.86, 0);
    }
    _ikBend.normalize();

    const cosA = THREE.MathUtils.clamp(
      (ARM_UPPER_LEN * ARM_UPPER_LEN + d * d - ARM_FOREARM_LEN * ARM_FOREARM_LEN) /
        (2 * ARM_UPPER_LEN * d),
      -1,
      1,
    );
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

    _ikElbow
      .copy(_ikShoulder)
      .addScaledVector(_ikDir, ARM_UPPER_LEN * cosA)
      .addScaledVector(_ikBend, ARM_UPPER_LEN * sinA);

    // 5. Aim upper arm (+Z: Shoulder -> Elbow) and forearm (+Z: Elbow -> Wrist)
    upperArm.position.copy(_ikShoulder);
    _ikDir.copy(_ikElbow).sub(_ikShoulder).normalize();
    _ikMat.lookAt(_ikDir, _ikZero, _ikUp);
    upperArm.quaternion.setFromRotationMatrix(_ikMat);

    forearm.position.copy(_ikElbow);
    _ikDir.copy(_ikWrist).sub(_ikElbow).normalize();
    _ikMat.lookAt(_ikDir, _ikZero, _ikUp);
    forearm.quaternion.setFromRotationMatrix(_ikMat);
  }

  public setCabViewMode(inCab: boolean): void {
    // Hide head & hard hat inside cab camera so eye position never clips into skull mesh
    this.operatorHeadGroup.visible = !inCab;
    this.cabDomeLight.visible = inCab;
  }

  public updateBeacon(elapsedSec: number): void {
    const mat = this.beaconLightMesh.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = 0.8 + Math.max(0, Math.sin(elapsedSec * 7.5)) * 2.2;
  }

  public applyJointAngles(updateCylinders = true): void {
    this.turret.rotation.y = this.swingAngle;
    this.boomPivot.rotation.x = this.boomAngle;
    this.stickPivot.rotation.x = this.stickAngle;
    this.bucketPivot.rotation.x = this.bucketAngle;

    // Solve exact 4-bar linkage pin in elongated Stick-local (Y, Z) coordinates:
    // Anchor A (Idler pivot on stick): (-3.02, 0.14), L = 0.62
    // Anchor B (Bucket clevis ear rotated by bucketAngle around (0, -3.65, 0.20)):
    const ay = -3.02;
    const az = 0.14;
    const earY = 0.26;
    const earZ = 0.40;
    const cosB = Math.cos(this.bucketAngle);
    const sinB = Math.sin(this.bucketAngle);
    const by = -3.65 + (earY * cosB - earZ * sinB);
    const bz = 0.20 + (earY * sinB + earZ * cosB);

    const dy = by - ay;
    const dz = bz - az;
    const d = Math.max(0.15, Math.min(1.18, Math.hypot(dy, dz)));
    const L = 0.62;
    const h = Math.sqrt(Math.max(0.001, L * L - (d * 0.5) * (d * 0.5)));

    const my = (ay + by) * 0.5;
    const mz = (az + bz) * 0.5;
    const py = my + (dz / d) * h;
    const pz = mz - (dy / d) * h;

    this.linkagePinGroup.position.set(0, py, pz);

    this.idlerLinkGroup.rotation.x = Math.atan2(-(py - ay), pz - az);
    this.powerLinkGroup.position.set(0, py, pz);
    this.powerLinkGroup.rotation.x = Math.atan2(-(by - py), bz - pz);

    if (!updateCylinders) return;

    this.root.updateMatrixWorld(true);

    this.aimCylinderPair(this.boomCylLeftBarrel, this.boomCylLeftRod);
    this.aimCylinderPair(this.boomCylRightBarrel, this.boomCylRightRod);
    this.aimCylinderPair(this.stickCylBarrel, this.stickCylRod);
    this.aimCylinderPair(this.bucketCylBarrel, this.bucketCylRod);
  }

  private aimCylinderPair(barrelPivot: THREE.Group, rodPivot: THREE.Group): void {
    barrelPivot.getWorldPosition(_worldA);
    rodPivot.getWorldPosition(_worldB);

    _localDir.copy(_worldB);
    barrelPivot.lookAt(_localDir);

    _localDir.copy(_worldA);
    rodPivot.lookAt(_localDir);
  }
}
