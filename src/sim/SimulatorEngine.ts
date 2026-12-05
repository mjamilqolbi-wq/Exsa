import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BUCKET_TYPES,
  BucketTypeId,
  CameraMode,
  DIESEL_PRICE_PER_LITER_RP,
  EngineState,
  formatRupiah,
  HydraulicInputState,
  HydraulicSpeedMode,
  MachineUpgrades,
  SPAREPART_SHOP_ITEMS,
  TIP_RESCUE_COST_RP,
  TelemetrySnapshot,
  TimeOfDay,
  TruckHaulState,
  UPGRADE_SPECS,
  UpgradeKey,
  VehicleControlMode,
  WORKER_FINE_RP,
  WORK_CONTRACTS,
  WorkContract,
} from '../types/simulator';
import { createMaterialLibrary, MaterialLibrary } from './materials';
import { DynamicTerrain, getRiverSurfaceY, isOnHighwayBridge, isOnRiverCorridor } from './terrainPhysics';
import { ExcavatorModel } from './excavatorModel';
import { ObstacleHitKind, QuarryEnvironment } from './environmentProps';
import { ExcavatorAudioEngine } from './audioEngine';
import { BucketDustSystem } from './dustParticles';
import { FleetBlockerContext } from './projectVehicles';
import { createObb2D, Mtv2D, Obb2D, pointHitsObb3D, setObb2D, solveObbOverlap2D } from './vehicleCollision';
import { ExcavatorTrackMarks } from './trackMarks';
import { AmbulanceObstacleContext, AmbulanceRescueSystem, AmbulanceStatus } from './ambulanceRescue';
import { DestructibleImpactResult } from './destructibleProps';

// Pre-allocated math helpers (Zero GC in render loop)
const _teethPos = new THREE.Vector3();
const _prevTeethPos = new THREE.Vector3();
const _teethLeftPos = new THREE.Vector3();
const _teethRightPos = new THREE.Vector3();
const _bellyPos = new THREE.Vector3();
const _prevBellyPos = new THREE.Vector3();
const _bellyLeftPos = new THREE.Vector3();
const _bellyRightPos = new THREE.Vector3();
const _backPos = new THREE.Vector3();
const _dumpPos = new THREE.Vector3();
const _grapplePos = new THREE.Vector3();
const _exhaustTipPos = new THREE.Vector3();
const _exhaustDir = new THREE.Vector3();
const _excPos = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _forwardVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();
const _vFL = new THREE.Vector3();
const _vFR = new THREE.Vector3();
const _vBL = new THREE.Vector3();
const _vBR = new THREE.Vector3();
const _turretQuat = new THREE.Quaternion();
const _cabLookDir = new THREE.Vector3();
const _cabUpVec = new THREE.Vector3();
const _cabHeadOffset = new THREE.Vector3();
const _boomOrigin = new THREE.Vector3();
const _contactPos = new THREE.Vector3();
const _colPos = new THREE.Vector3();
const _localColPos = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _truckFwd = new THREE.Vector3();
const _truckRight = new THREE.Vector3();
const _truckQuat = new THREE.Quaternion();
const _excChassisObb = createObb2D();
const _excTurretObb = createObb2D();
const _truckObb = createObb2D();
const _truckProbeObb = createObb2D();
const _vehObb = createObb2D();
const _officeObb = createObb2D();
const _mtv: Mtv2D = { x: 0, z: 0 };
const _armPoints: THREE.Vector3[] = Array.from({ length: 13 }, () => new THREE.Vector3());
const _ambCamPos = new THREE.Vector3();
const _ambCamLook = new THREE.Vector3();
const _smokePos = new THREE.Vector3();
const _leakPos = new THREE.Vector3();
const _fleetBlockers: FleetBlockerContext = {
  excChassisObb: _excChassisObb,
  excTurretObb: _excTurretObb,
  truckObb: _truckObb,
  officeObb: _officeObb,
  armPoints: _armPoints,
};

setObb2D(_officeObb, -24, -4, 0.35, 3.25, -1.55, 1.55);

const CAREER_STORAGE_KEY = 'terraforge_ex320_career_v1';
const TANK_CAPACITIES_L = [180, 230, 280, 340];

const TRUCK_HAUL_WAYPOINTS: [number, number][] = [
  [12.5, -6.5],
  [1.5, -4.5],
  [-11.5, -14.5],
  [-21.5, -21.5],
];

const TRUCK_RETURN_WAYPOINTS: [number, number][] = [
  [-12.5, -23.5],
  [4.5, -23.5],
  [7.2, -20.5],
  [10.5, -14.5],
];

export class SimulatorEngine {
  private readonly container: HTMLElement;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;

  private readonly materials: MaterialLibrary;
  private readonly terrain: DynamicTerrain;
  private readonly excavator: ExcavatorModel;
  private readonly environment: QuarryEnvironment;
  private readonly dustSystem: BucketDustSystem;
  private readonly trackMarks: ExcavatorTrackMarks;
  private readonly ambulanceRescue: AmbulanceRescueSystem;
  public readonly audio: ExcavatorAudioEngine;

  // Lighting & Sky
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    topColor: { value: THREE.Color };
    bottomColor: { value: THREE.Color };
    cloudColor: { value: THREE.Color };
    uTime: { value: number };
  };

  // Simulation state
  private frameId = 0;
  private lastTimeMs = performance.now();
  private disposed = false;

  // Excavator world coordinates & yaw
  private excX = 0;
  private excZ = 0;
  private excYaw = Math.PI * 0.15;
  private excPitch = 0;
  private excRoll = 0;
  private excY = 0;

  // Smoothed hydraulic valve spools
  private valveSwing = 0;
  private valveStick = 0;
  private valveBoom = 0;
  private valveBucket = 0;
  private valveDrive = 0;
  private valveSteer = 0;

  // Responsive mechanical cab joystick/lever pose (tracks operator input in real-time)
  private cabLeverSwing = 0;
  private cabLeverStick = 0;
  private cabLeverBoom = 0;
  private cabLeverBucket = 0;
  private cabLeverDrive = 0;
  private cabLeverSteer = 0;

  // Soil payload & mission metrics
  private bucketLoadM3 = 0;
  private totalExcavatedM3 = 0;
  private goldOreMinedM3 = 0;
  private truckLoadedM3 = 0;
  private dumpAccumulator = 0;
  private digResistance = 0;
  private digSoundIntensity = 0;
  private currentSoilType = 'Tanah Merah Gembur';
  private hasPrevTeeth = false;
  private hasPrevBelly = false;
  private prevBucketOnGround = false;
  private dustDigAccum = 0;
  private dustScrapeAccum = 0;
  private exhaustSmokeAccum = 0;
  private contactMaxDepth = 0;
  private contactWorstR = 3.0;
  private contactWorstLeverJack = 7.0;
  private chassisJack = 0;
  private jackingLoad = 0;
  private bucketOnGround = false;

  // Dump Truck operation & fleet haul state
  private vehicleControlMode: VehicleControlMode = 'excavator';
  private truckHaulState: TruckHaulState = 'loading';
  private truckDeliveredLoads = 0;
  private truckX = 10.5;
  private truckZ = -14.5;
  private truckY = 0;
  private truckYaw = Math.PI * 0.18;
  private truckPitch = 0;
  private truckRoll = 0;
  private truckSpeed = 0;
  private truckSteer = 0;
  private truckBedTilt = 0;
  private truckFullTimer = 0;
  private truckWaypointIdx = 0;
  private truckTipAccum = 0;
  private truckManualBedInput = 0;
  private truckDustAccum = 0;

  // Mode settings
  private cameraMode: CameraMode = 'chase';
  private speedMode: HydraulicSpeedMode = 'standard';
  private timeOfDay: TimeOfDay = 'daylight';
  private cameraTransitionAlpha = 0;

  // Economy, Consumables, Sparepart Condition, Machine Upgrades & Work Contracts
  private moneyRp = 350000;
  private upgrades: MachineUpgrades = {
    engineLevel: 1,
    hydraulicLevel: 1,
    bucketLevel: 1,
    tankLevel: 1,
  };
  private fuelLiters = 155;
  private engineWearPct = 95;
  private hydraulicWearPct = 96;
  private teethWearPct = 94;
  private activeContractId = WORK_CONTRACTS[0].id;
  private contractsCompletedCount = 0;
  private equippedBucketType: BucketTypeId = 'standard';
  private unlockedBucketTypes: BucketTypeId[] = ['standard', 'log_grapple'];
  private grappleClosed = false;
  private grappleAnimRatio = 0;
  private contractStartGoldM3 = 0;
  private contractStartLoads = 0;
  private contractStartLogsDelivered = 0;
  private contractStartPalmsFelled = 0;
  private contractStartPalmsProcessed = 0;
  private lastNoticeText = '';
  private noticeTimer = 0;
  private isTippedOver = false;
  private tipSide = 1;
  private rollAnimAngle = 0;
  private collisionDamageCooldown = 0;
  private collisionSoundCooldown = 0;
  private recentDamagedParts: ('engine' | 'hydraulic' | 'teeth')[] = [];
  private recentDamageTimer = 0;
  private lastExcMoveSpeed = 0;
  private lastArmStrikeSpeed = 0;
  private contractTruckProgressM3 = 0;
  private bodyImpactSeverity = 0;
  private overheatSmokeAccum = 0;
  private hydraulicLeakAccum = 0;
  private riverSplashAccum = 0;
  private truckSplashAccum = 0;
  private zoneStakeTimer = 0;
  private readonly handleWoodImpact = (pos: THREE.Vector3): void => {
    if (this.collisionSoundCooldown <= 0) {
      this.collisionSoundCooldown = 0.22;
      this.audio.triggerImpactSound(0.62, 'wood');
    }
    this.dustSystem.emitBurst(pos.x, pos.y + 0.12, pos.z, 5, 0.38, 0.08, 0.35, 0.15, 1.05, 0.9, 0.24, 0.32);
  };
  private ambulanceStatus: AmbulanceStatus = {
    active: false,
    phase: 'idle',
    phaseLabel: '',
    remainingSec: 0,
    victimLoadedOnStretcher: false,
    ambulanceX: 0,
    ambulanceZ: 0,
    victimX: 0,
    victimZ: 0,
    distanceToExcavator: 999,
  };
  private readonly destructibleHitResult: DestructibleImpactResult = {
    hitKind: null,
    soundKind: 'metal',
    impactPos: null,
    brokenBarrierNow: false,
    felledTreeNow: false,
  };

  // Interactive Cab Camera Free-Look & Cab Mechanisms State
  private engineState: EngineState = 'off';
  private starterTimer = 0;
  private startupFlare = 0;
  private cabDoorOpen = false;
  private wiperActive = false;
  private cabLookYaw = 0;
  private cabLookPitch = 0;
  private cabZoomOffset = 0;
  private cabLookYawSmooth = 0;
  private cabLookPitchSmooth = 0;
  private cabZoomSmooth = 0;
  private readonly cabPointers = new Map<number, { x: number; y: number }>();
  private cabDragDist = 0;
  private cabLastTapTime = 0;
  private cabPinchStartDist = 0;
  private cabPinchStartZoom = 0;
  private tapPointerId = -1;
  private tapStartX = 0;
  private tapStartY = 0;

  // Inputs
  public readonly keyboardInput: HydraulicInputState = {
    swing: 0,
    stick: 0,
    boom: 0,
    bucket: 0,
    drive: 0,
    steer: 0,
  };
  public readonly virtualInput: HydraulicInputState = {
    swing: 0,
    stick: 0,
    boom: 0,
    bucket: 0,
    drive: 0,
    steer: 0,
  };

  private readonly onTelemetry: (snap: TelemetrySnapshot) => void;
  private readonly onContextLostCallback?: (lost: boolean) => void;
  private telemetryTimer = 0;
  private lastShadowX = 9999;
  private lastShadowZ = 9999;

  constructor(
    container: HTMLElement,
    onTelemetry: (snap: TelemetrySnapshot) => void,
    onContextLostCallback?: (lost: boolean) => void,
  ) {
    this.container = container;
    this.onTelemetry = onTelemetry;
    this.onContextLostCallback = onContextLostCallback;

    // 1. Software WebGL Detection (renderer string, never userAgent)
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer Setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // WebGL context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    // 3. Scene, Environment Reflection (PMREM), Sky & Horizon Fog
    this.scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    this.skyUniforms = {
      topColor: { value: new THREE.Color(0x2d73ba) },
      bottomColor: { value: new THREE.Color(0xd2e4ef) },
      cloudColor: { value: new THREE.Color(0xf8fbff) },
      uTime: { value: 0 },
    };
    this.scene.background = new THREE.Color(0xd2e4ef);
    this.scene.fog = new THREE.FogExp2(0xd2e4ef, 0.0022);

    const skyGeo = new THREE.SphereGeometry(760, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        uniform vec3 cloudColor;
        uniform float uTime;
        varying vec3 vWorldPosition;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0;
          v += 0.55 * vnoise(p);
          v += 0.28 * vnoise(p * 2.1 + 3.1);
          v += 0.17 * vnoise(p * 4.3 + 7.4);
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldPosition);
          float h = dir.y;
          float t = pow(max(h, 0.0), 0.52);
          vec3 sky = mix(bottomColor, topColor, t);

          if (h > 0.04) {
            vec2 cloudUv = dir.xz / (h + 0.24) * 1.15 + vec2(uTime * 0.012, uTime * 0.006);
            float n = fbm(cloudUv);
            float cloudMask = smoothstep(0.54, 0.78, n) * smoothstep(0.04, 0.26, h) * (1.0 - smoothstep(0.68, 0.98, h));
            sky = mix(sky, cloudColor, cloudMask * 0.72);
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    // 4. Three-Point Outdoor Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(0xa3cef1, 0x6b533b, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.35);
    this.sunLight.position.set(42, 58, 36);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    const d = 26;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 140;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x9bc4e8, 0.55);
    this.rimLight.position.set(-40, 24, -36);
    this.scene.add(this.rimLight);

    // 5. Camera & OrbitControls
    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.08, 1100);
    this.camera.position.set(-12.2, 7.2, -13.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 125;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.target.set(0, 2.0, 0);

    // Cancel camera preset transition if user grabs orbit controls
    this.controls.addEventListener('start', () => {
      this.cameraTransitionAlpha = 0;
    });

    // 6. Materials, Dynamic Terrain, Excavator & Environment
    this.materials = createMaterialLibrary(this.renderer, this.isSoftwareGl);
    this.terrain = new DynamicTerrain(this.materials);
    this.scene.add(this.terrain.group);

    this.excavator = new ExcavatorModel(this.materials);
    this.scene.add(this.excavator.root);

    this.environment = new QuarryEnvironment(this.materials, this.terrain);
    this.scene.add(this.environment.group);

    this.dustSystem = new BucketDustSystem();
    this.scene.add(this.dustSystem.points);
    this.dustSystem.updateViewport(
      container.clientHeight || window.innerHeight,
      this.renderer.getPixelRatio(),
      this.camera.fov,
    );

    this.trackMarks = new ExcavatorTrackMarks(this.materials);
    this.scene.add(this.trackMarks.mesh);

    this.ambulanceRescue = new AmbulanceRescueSystem(
      this.materials,
      this.renderer.capabilities.getMaxAnisotropy(),
    );
    this.scene.add(this.ambulanceRescue.group);

    this.audio = new ExcavatorAudioEngine();

    // Snap excavator and dump truck to initial ground heights & initialize neutral operator IK pose
    this.excY = this.terrain.getHeightAt(this.excX, this.excZ);
    this.excavator.root.position.set(this.excX, this.excY, this.excZ);
    this.excavator.root.rotation.y = this.excYaw;
    this.excavator.applyJointAngles();
    this.excavator.updateInteriorJoysticks(0, 0, 0, 0, 0, 0);

    this.truckY = this.terrain.getHeightAt(this.truckX, this.truckZ);
    this.environment.dumpTruckGroup.position.set(this.truckX, this.truckY, this.truckZ);
    this.environment.dumpTruckGroup.rotation.set(0, this.truckYaw, 0);

    this.loadCareerState();
    this.excavator.setBucketType(this.equippedBucketType);
    this.applyTimeOfDay('daylight');

    // Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('pointerdown', this.handleCabPointerDown);
    this.renderer.domElement.addEventListener('pointermove', this.handleCabPointerMove);
    this.renderer.domElement.addEventListener('pointerup', this.handleCabPointerUp);
    this.renderer.domElement.addEventListener('pointercancel', this.handleCabPointerUp);
    this.renderer.domElement.addEventListener('wheel', this.handleCabWheel, { passive: false });
    this.emitTelemetry();
    this.scheduleNextFrame();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLostCallback?.(true);
  };

  private handleContextRestored = () => {
    this.onContextLostCallback?.(false);
  };

  private getCabPointerDistance(): number {
    const pts = Array.from(this.cabPointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }

  private handleCabPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    if (this.tapPointerId === -1) {
      this.tapPointerId = e.pointerId;
      this.tapStartX = e.clientX;
      this.tapStartY = e.clientY;
    }

    if (this.cameraMode !== 'cab') return;

    this.cabPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.cabPointers.size === 1) {
      this.cabDragDist = 0;
    } else if (this.cabPointers.size === 2) {
      this.cabPinchStartDist = this.getCabPointerDistance();
      this.cabPinchStartZoom = this.cabZoomOffset;
    }
  };

  private handleCabPointerMove = (e: PointerEvent): void => {
    if (this.cameraMode !== 'cab') return;
    const prev = this.cabPointers.get(e.pointerId);
    if (!prev) return;

    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;
    this.cabDragDist += Math.hypot(dx, dy);

    if (this.cabPointers.size === 1) {
      const refDim = Math.max(360, Math.min(window.innerWidth, window.innerHeight));
      const sens = 2.6 / refDim;
      this.cabLookYaw = THREE.MathUtils.clamp(this.cabLookYaw + dx * sens, -Math.PI * 0.72, Math.PI * 0.72);
      this.cabLookPitch = THREE.MathUtils.clamp(this.cabLookPitch + dy * sens, -0.72, 0.62);
    } else if (this.cabPointers.size === 2 && this.cabPinchStartDist > 10) {
      const currDist = this.getCabPointerDistance();
      this.cabZoomOffset = THREE.MathUtils.clamp(
        this.cabPinchStartZoom - (currDist - this.cabPinchStartDist) * 0.06,
        -18,
        12,
      );
    }
  };

  private tryTriggerCabInteractiveMesh(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    _pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    _raycaster.setFromCamera(_pointerNdc, this.camera);
    const hits = _raycaster.intersectObjects(this.excavator.getInteractiveCabMeshes(), false);
    if (hits.length === 0) return false;

    const sw = hits[0].object.userData.cabSwitch as 'door' | 'lights' | 'wiper' | 'starter' | undefined;
    if (sw === 'starter') {
      this.toggleEngineStarter();
      return true;
    }
    if (sw === 'door') {
      this.toggleCabDoor();
      return true;
    }
    if (sw === 'lights') {
      this.toggleWorkLights();
      return true;
    }
    if (sw === 'wiper') {
      this.toggleWiper();
      return true;
    }
    return false;
  }

  private handleCabPointerUp = (e: PointerEvent): void => {
    let hitSwitch = false;
    if (e.pointerId === this.tapPointerId) {
      this.tapPointerId = -1;
      if (Math.hypot(e.clientX - this.tapStartX, e.clientY - this.tapStartY) < 9) {
        hitSwitch = this.tryTriggerCabInteractiveMesh(e.clientX, e.clientY);
      }
    }

    if (!this.cabPointers.has(e.pointerId)) return;

    if (!hitSwitch && this.cameraMode === 'cab' && this.cabPointers.size === 1 && this.cabDragDist < 10) {
      const now = performance.now();
      if (now - this.cabLastTapTime < 320) {
        this.resetCabLook();
        this.cabLastTapTime = 0;
      } else {
        this.cabLastTapTime = now;
      }
    }

    this.cabPointers.delete(e.pointerId);
    if (this.cabPointers.size < 2) {
      this.cabPinchStartDist = 0;
    }
  };

  private handleCabWheel = (e: WheelEvent): void => {
    if (this.cameraMode !== 'cab') return;
    e.preventDefault();
    this.cabZoomOffset = THREE.MathUtils.clamp(this.cabZoomOffset + e.deltaY * 0.02, -18, 12);
  };

  public resetCabLook(): void {
    this.cabLookYaw = 0;
    this.cabLookPitch = 0;
    this.cabZoomOffset = 0;
  }

  private applyCameraFov(): void {
    const baseCabFov =
      this.camera.aspect < 1
        ? THREE.MathUtils.clamp(74 / Math.pow(Math.max(this.camera.aspect, 0.4), 0.34), 74, 92)
        : 74;
    const targetFov =
      this.cameraMode === 'cab'
        ? THREE.MathUtils.clamp(baseCabFov + this.cabZoomSmooth, 46, 100)
        : 50;
    if (Math.abs(this.camera.fov - targetFov) > 0.08) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
      this.dustSystem.updateViewport(
        this.container.clientHeight || window.innerHeight,
        this.renderer.getPixelRatio(),
        this.camera.fov,
      );
    }
  }

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.applyCameraFov();
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.dustSystem.updateViewport(h, this.renderer.getPixelRatio(), this.camera.fov);
  };

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.cameraTransitionAlpha = 1;
    this.controls.enabled = mode === 'chase' || mode === 'orbit';
    this.cabPointers.clear();
    this.excavator.setCabViewMode(mode === 'cab');

    if (mode === 'cab') {
      this.resetCabLook();
      this.cabLookYawSmooth = 0;
      this.cabLookPitchSmooth = 0;
      this.cabZoomSmooth = 0;
    } else {
      this.camera.up.set(0, 1, 0);
    }

    this.applyCameraFov();

    if (mode === 'orbit') {
      const tx = this.vehicleControlMode === 'truck' ? this.truckX : this.excX;
      const ty = this.vehicleControlMode === 'truck' ? this.truckY : this.excY;
      const tz = this.vehicleControlMode === 'truck' ? this.truckZ : this.excZ;
      this.controls.target.set(tx, ty + 2.0, tz);
    }
  }

  public setSpeedMode(mode: HydraulicSpeedMode): void {
    this.speedMode = mode;
  }

  private getActiveContract(): WorkContract {
    return WORK_CONTRACTS.find((c) => c.id === this.activeContractId) ?? WORK_CONTRACTS[0];
  }

  private getBucketCapacityM3(): number {
    const baseCap = 1.85 + (this.upgrades.bucketLevel - 1) * 0.5;
    return baseCap * BUCKET_TYPES[this.equippedBucketType].capacityMult;
  }

  private getTruckTargetM3(): number {
    return 8.0 + (this.upgrades.tankLevel - 1) * 1.5;
  }

  private getFuelCapacityLiters(): number {
    return TANK_CAPACITIES_L[THREE.MathUtils.clamp(this.upgrades.tankLevel - 1, 0, 3)];
  }

  private getTruckMaxSpeed(): number {
    return 9.5 + (this.upgrades.tankLevel - 1) * 0.9;
  }

  private getEnginePowerMult(): number {
    const tierBoost = 1 + (this.upgrades.engineLevel - 1) * 0.12;
    const wearFactor = 0.65 + 0.35 * (this.engineWearPct / 100);
    return tierBoost * wearFactor;
  }

  private getHydraulicSpeedMult(): number {
    const tierBoost = 1 + (this.upgrades.hydraulicLevel - 1) * 0.14;
    const wearFactor = 0.64 + 0.36 * (this.hydraulicWearPct / 100);
    return tierBoost * wearFactor;
  }

  private getDigCutPowerMult(): number {
    const tierBoost = 1 + (this.upgrades.engineLevel - 1) * 0.12;
    const teethFactor = 0.65 + 0.35 * (this.teethWearPct / 100);
    return tierBoost * teethFactor * BUCKET_TYPES[this.equippedBucketType].cutPowerMult;
  }

  private setNotice(text: string, durationSec = 5.0): void {
    this.lastNoticeText = text;
    this.noticeTimer = durationSec;
  }

  private loadCareerState(): void {
    try {
      const raw = localStorage.getItem(CAREER_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<{
        moneyRp: number;
        upgrades: Partial<MachineUpgrades>;
        fuelLiters: number;
        engineWearPct: number;
        hydraulicWearPct: number;
        teethWearPct: number;
        activeContractId: string;
        contractsCompletedCount: number;
        equippedBucketType: BucketTypeId;
        unlockedBucketTypes: BucketTypeId[];
      }>;
      if (typeof parsed.moneyRp === 'number' && Number.isFinite(parsed.moneyRp)) {
        this.moneyRp = Math.max(0, Math.round(parsed.moneyRp));
      }
      if (parsed.upgrades) {
        this.upgrades = {
          engineLevel: THREE.MathUtils.clamp(Math.round(parsed.upgrades.engineLevel ?? 1), 1, 4),
          hydraulicLevel: THREE.MathUtils.clamp(Math.round(parsed.upgrades.hydraulicLevel ?? 1), 1, 4),
          bucketLevel: THREE.MathUtils.clamp(Math.round(parsed.upgrades.bucketLevel ?? 1), 1, 4),
          tankLevel: THREE.MathUtils.clamp(Math.round(parsed.upgrades.tankLevel ?? 1), 1, 4),
        };
      }
      const maxFuel = this.getFuelCapacityLiters();
      if (typeof parsed.fuelLiters === 'number' && Number.isFinite(parsed.fuelLiters)) {
        this.fuelLiters = THREE.MathUtils.clamp(parsed.fuelLiters, 0, maxFuel);
      }
      if (typeof parsed.engineWearPct === 'number') {
        this.engineWearPct = THREE.MathUtils.clamp(parsed.engineWearPct, 0, 100);
      }
      if (typeof parsed.hydraulicWearPct === 'number') {
        this.hydraulicWearPct = THREE.MathUtils.clamp(parsed.hydraulicWearPct, 0, 100);
      }
      if (typeof parsed.teethWearPct === 'number') {
        this.teethWearPct = THREE.MathUtils.clamp(parsed.teethWearPct, 0, 100);
      }
      if (
        typeof parsed.activeContractId === 'string' &&
        WORK_CONTRACTS.some((c) => c.id === parsed.activeContractId)
      ) {
        this.activeContractId = parsed.activeContractId;
      }
      if (typeof parsed.contractsCompletedCount === 'number' && parsed.contractsCompletedCount >= 0) {
        this.contractsCompletedCount = Math.round(parsed.contractsCompletedCount);
      }
      if (Array.isArray(parsed.unlockedBucketTypes)) {
        const valid = parsed.unlockedBucketTypes.filter((id): id is BucketTypeId => id in BUCKET_TYPES);
        this.unlockedBucketTypes = Array.from(new Set<BucketTypeId>(['standard', 'log_grapple', ...valid]));
      }
      if (
        parsed.equippedBucketType &&
        parsed.equippedBucketType in BUCKET_TYPES &&
        this.unlockedBucketTypes.includes(parsed.equippedBucketType)
      ) {
        this.equippedBucketType = parsed.equippedBucketType;
      }
    } catch {
      // Ignore storage errors cleanly
    }
  }

  private saveCareerState(): void {
    try {
      localStorage.setItem(
        CAREER_STORAGE_KEY,
        JSON.stringify({
          moneyRp: this.moneyRp,
          upgrades: this.upgrades,
          fuelLiters: Number(this.fuelLiters.toFixed(1)),
          engineWearPct: Number(this.engineWearPct.toFixed(1)),
          hydraulicWearPct: Number(this.hydraulicWearPct.toFixed(1)),
          teethWearPct: Number(this.teethWearPct.toFixed(1)),
          activeContractId: this.activeContractId,
          contractsCompletedCount: this.contractsCompletedCount,
          equippedBucketType: this.equippedBucketType,
          unlockedBucketTypes: this.unlockedBucketTypes,
        }),
      );
    } catch {
      // Ignore storage quota/security errors
    }
  }

  public selectContract(contractId: string, teleport = true): void {
    if (this.ambulanceRescue.isActive()) {
      this.setNotice('Aktivitas proyek dihentikan sementara selama evakuasi korban oleh Ambulans RS Islam!');
      this.emitTelemetry();
      return;
    }
    const next = WORK_CONTRACTS.find((c) => c.id === contractId) ?? WORK_CONTRACTS[0];
    this.activeContractId = next.id;
    this.terrain.prepareJobZone(next.kind);
    this.environment.syncAllGravel(this.terrain);

    const isLogging = next.kind === 'logging_haul' || next.kind === 'logging_bulk';
    if (isLogging) {
      if (this.equippedBucketType !== 'log_grapple') {
        this.equippedBucketType = 'log_grapple';
        this.excavator.setBucketType('log_grapple');
        this.bucketLoadM3 = 0;
        this.excavator.setDirtLoadRatio(0);
      }
      this.environment.timberLogging.respawnLogsAndTruck(this.terrain);
      this.grappleClosed = false;
      this.grappleAnimRatio = 0;
      this.excavator.setGrappleCloseRatio(0, false);
    } else if (this.equippedBucketType === 'log_grapple') {
      this.environment.timberLogging.releaseHeldLog();
      this.equippedBucketType = 'standard';
      this.excavator.setBucketType('standard');
      this.grappleClosed = false;
      this.grappleAnimRatio = 0;
      this.excavator.setGrappleCloseRatio(0, false);
    }

    const isPalm = next.kind === 'palm_fell' || next.kind === 'palm_process';
    if (isPalm) {
      this.environment.palmPlantation.resetAll();
    }

    const palmCounts = this.environment.palmPlantation.getProgressCounts();
    this.contractStartGoldM3 = this.goldOreMinedM3;
    this.contractStartLoads = this.truckDeliveredLoads;
    this.contractStartLogsDelivered = this.environment.timberLogging.getTotalLogsDelivered();
    this.contractStartPalmsFelled = palmCounts.felledOrMore;
    this.contractStartPalmsProcessed = palmCounts.mulched;
    this.contractTruckProgressM3 = 0;
    if (teleport) {
      this.teleportToActiveContract();
    }
    this.setNotice(`Tugas aktif: ${next.title} (Upah ${formatRupiah(next.rewardRp)})`);
    this.saveCareerState();
    this.emitTelemetry();
  }

  public claimContractReward(): boolean {
    const contract = this.getActiveContract();
    const evalRes = this.evaluateActiveContract(contract);
    if (!evalRes.completed) return false;

    this.audio.init();
    this.audio.triggerSwitchClick();
    this.moneyRp += contract.rewardRp;
    this.contractsCompletedCount += 1;
    this.terrain.prepareJobZone(contract.kind);
    this.environment.syncAllGravel(this.terrain);
    if (contract.kind === 'logging_haul' || contract.kind === 'logging_bulk') {
      this.environment.timberLogging.respawnLogsAndTruck(this.terrain);
      this.grappleClosed = false;
      this.grappleAnimRatio = 0;
      this.excavator.setGrappleCloseRatio(0, false);
    }
    if (contract.kind === 'palm_fell' || contract.kind === 'palm_process') {
      this.environment.palmPlantation.resetAll();
    }
    const palmCounts = this.environment.palmPlantation.getProgressCounts();
    this.contractStartGoldM3 = this.goldOreMinedM3;
    this.contractStartLoads = this.truckDeliveredLoads;
    this.contractStartLogsDelivered = this.environment.timberLogging.getTotalLogsDelivered();
    this.contractStartPalmsFelled = palmCounts.felledOrMore;
    this.contractStartPalmsProcessed = palmCounts.mulched;
    this.contractTruckProgressM3 = 0;
    this.setNotice(`Upah +${formatRupiah(contract.rewardRp)} diterima! Tugas siap diulang atau pilih tugas baru.`, 6.0);
    this.saveCareerState();
    this.emitTelemetry();
    return true;
  }

  public buyFuel(mode: 'partial' | 'full'): boolean {
    this.audio.init();
    const maxL = this.getFuelCapacityLiters();
    const missingL = Math.max(0, maxL - this.fuelLiters);
    if (missingL <= 0.4) {
      this.setNotice('Tangki solar sudah penuh.');
      this.emitTelemetry();
      return false;
    }
    const targetAddL = mode === 'full' ? missingL : Math.min(missingL, maxL * 0.35);
    const costRp = Math.max(1000, Math.round(targetAddL * DIESEL_PRICE_PER_LITER_RP));
    if (this.moneyRp < costRp) {
      this.setNotice('Saldo uang tidak mencukupi untuk membeli solar.');
      this.emitTelemetry();
      return false;
    }
    this.moneyRp -= costRp;
    this.fuelLiters = Math.min(maxL, this.fuelLiters + targetAddL);
    this.audio.triggerSwitchClick();
    this.setNotice(`Solar diisi +${targetAddL.toFixed(0)} L (${formatRupiah(costRp)}).`);
    this.saveCareerState();
    this.emitTelemetry();
    return true;
  }

  public buyFreeEmergencyFuel(): boolean {
    const maxL = this.getFuelCapacityLiters();
    const fuelPct = (this.fuelLiters / maxL) * 100;
    const minRefuelCost = Math.round(maxL * 0.35 * DIESEL_PRICE_PER_LITER_RP);
    if (fuelPct > 6 && this.moneyRp >= minRefuelCost) return false;
    this.audio.init();
    this.audio.triggerSwitchClick();
    const addL = maxL * 0.25;
    this.fuelLiters = Math.min(maxL, this.fuelLiters + addL);
    this.setNotice(`BBM Darurat Proyek +${addL.toFixed(0)} L diisi gratis agar alat kembali beroperasi.`);
    this.saveCareerState();
    this.emitTelemetry();
    return true;
  }

  public buySparepartService(partId: 'teeth' | 'hydraulic' | 'engine' | 'full_overhaul'): boolean {
    this.audio.init();
    const item = SPAREPART_SHOP_ITEMS.find((i) => i.id === partId);
    if (!item) return false;
    if (this.moneyRp < item.costRp) {
      this.setNotice('Saldo tidak cukup untuk servis suku cadang ini.');
      this.emitTelemetry();
      return false;
    }
    const needsRepair =
      (partId === 'teeth' && this.teethWearPct < 99) ||
      (partId === 'hydraulic' && this.hydraulicWearPct < 99) ||
      (partId === 'engine' && this.engineWearPct < 99) ||
      (partId === 'full_overhaul' &&
        (this.teethWearPct < 99 || this.hydraulicWearPct < 99 || this.engineWearPct < 99));
    if (!needsRepair) {
      this.setNotice('Kondisi komponen tersebut masih 100% prima.');
      this.emitTelemetry();
      return false;
    }

    this.moneyRp -= item.costRp;
    if (partId === 'teeth') {
      this.teethWearPct = 100;
      this.recentDamagedParts = this.recentDamagedParts.filter((p) => p !== 'teeth');
    } else if (partId === 'hydraulic') {
      this.hydraulicWearPct = 100;
      this.bodyImpactSeverity *= 0.55;
      this.recentDamagedParts = this.recentDamagedParts.filter((p) => p !== 'hydraulic');
    } else if (partId === 'engine') {
      this.engineWearPct = 100;
      this.bodyImpactSeverity *= 0.45;
      this.recentDamagedParts = this.recentDamagedParts.filter((p) => p !== 'engine');
    } else {
      this.teethWearPct = 100;
      this.hydraulicWearPct = 100;
      this.engineWearPct = 100;
      this.bodyImpactSeverity = 0;
      this.recentDamagedParts = [];
      this.recentDamageTimer = 0;
    }
    this.audio.triggerSwitchClick();
    this.setNotice(`${item.title} selesai (${formatRupiah(item.costRp)}).`);
    this.saveCareerState();
    this.emitTelemetry();
    return true;
  }

  public buyUpgrade(key: UpgradeKey): boolean {
    this.audio.init();
    const currentLv = this.upgrades[key];
    if (currentLv >= 4) return false;
    const spec = UPGRADE_SPECS[key];
    const nextTier = spec.tiers[currentLv]; // 0-indexed, currentLv 1 -> index 1 is Lv 2
    if (!nextTier || this.moneyRp < nextTier.costRp) {
      this.setNotice('Saldo belum cukup untuk upgrade ini.');
      this.emitTelemetry();
      return false;
    }
    const prevMaxFuel = this.getFuelCapacityLiters();
    this.moneyRp -= nextTier.costRp;
    this.upgrades = { ...this.upgrades, [key]: currentLv + 1 };
    if (key === 'tankLevel') {
      const nextMaxFuel = this.getFuelCapacityLiters();
      this.fuelLiters = Math.min(nextMaxFuel, this.fuelLiters + Math.max(0, nextMaxFuel - prevMaxFuel));
    }
    this.audio.triggerSwitchClick();
    this.setNotice(`Upgrade berhasil: ${nextTier.name}!`);
    this.saveCareerState();
    this.emitTelemetry();
    return true;
  }

  public selectOrBuyBucketType(typeId: BucketTypeId): boolean {
    this.audio.init();
    const spec = BUCKET_TYPES[typeId];
    if (!spec) return false;

    if (!this.unlockedBucketTypes.includes(typeId)) {
      if (this.moneyRp < spec.priceRp) {
        this.setNotice(`Saldo tidak cukup untuk membeli ${spec.name}.`);
        this.emitTelemetry();
        return false;
      }
      this.moneyRp -= spec.priceRp;
      this.unlockedBucketTypes = [...this.unlockedBucketTypes, typeId];
      this.setNotice(`Sekop baru dibeli & dipasang: ${spec.name}!`);
    } else {
      this.setNotice(`Sekop diganti ke ${spec.name}.`);
    }

    if (this.equippedBucketType === 'log_grapple' && typeId !== 'log_grapple') {
      this.environment.timberLogging.releaseHeldLog();
      this.grappleClosed = false;
      this.grappleAnimRatio = 0;
      this.excavator.setGrappleCloseRatio(0, false);
    }

    this.equippedBucketType = typeId;
    this.excavator.setBucketType(typeId);
    const nextCap = this.getBucketCapacityM3();
    if (typeId === 'log_grapple') {
      this.bucketLoadM3 = 0;
      this.excavator.setDirtLoadRatio(0);
    } else {
      if (this.bucketLoadM3 > nextCap) {
        this.bucketLoadM3 = nextCap;
      }
      this.excavator.setDirtLoadRatio(nextCap > 0.01 ? this.bucketLoadM3 / nextCap : 0);
    }
    this.audio.triggerSwitchClick();
    this.saveCareerState();
    this.emitTelemetry();
    return true;
  }

  public cycleUnlockedBucketType(): void {
    if (this.unlockedBucketTypes.length <= 1) return;
    const idx = this.unlockedBucketTypes.indexOf(this.equippedBucketType);
    const next = this.unlockedBucketTypes[(idx + 1) % this.unlockedBucketTypes.length];
    this.selectOrBuyBucketType(next);
  }

  public toggleGrappleClamp(): boolean {
    if (this.equippedBucketType !== 'log_grapple' || this.vehicleControlMode !== 'excavator') {
      return false;
    }
    this.audio.init();
    if (this.ambulanceRescue.isActive()) {
      this.setNotice('Aktivitas dihentikan sementara selama proses evakuasi korban!');
      this.emitTelemetry();
      return false;
    }
    if (this.isTippedOver) {
      this.setNotice('Ekskavator terguling! Panggil Ekskavator Derek terlebih dahulu.');
      this.emitTelemetry();
      return false;
    }
    if (this.engineState !== 'running' || this.fuelLiters <= 0.1) {
      this.audio.triggerSwitchClick();
      this.setNotice('Nyalakan mesin ekskavator (P) terlebih dahulu untuk menggerakkan penjepit kayu.');
      this.emitTelemetry();
      return false;
    }

    this.audio.triggerSwitchClick();
    this.grappleClosed = !this.grappleClosed;

    if (this.grappleClosed) {
      this.excavator.grappleGrabAnchor.getWorldPosition(_grapplePos);
      const grabbed = this.environment.timberLogging.tryGrabNearestLog(
        _grapplePos,
        this.excYaw + this.excavator.swingAngle,
      );
      if (grabbed) {
        this.setNotice('Kayu gelondongan dijepit secara manual! Angkat ke atas bak truk lalu tekan Spasi untuk menjatuhkan.');
      } else {
        this.setNotice('Rahang penjepit menutup. Arahkan ujung penjepit tepat ke batang kayu sebelum menekan Spasi.');
      }
    } else {
      const res = this.environment.timberLogging.releaseHeldLog();
      if (res.loadedToTruck) {
        this.setNotice(`Kayu dijatuhkan alami ke bak truk kayu (${res.truckLoadedCount}/6 batang)!`);
      } else if (res.released) {
        this.setNotice('Batang kayu dilepas.');
      } else {
        this.setNotice('Rahang penjepit kayu dibuka.');
      }
    }

    this.emitTelemetry();
    return this.grappleClosed;
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    this.applyTimeOfDay(tod);
  }

  private applyTimeOfDay(tod: TimeOfDay): void {
    if (tod === 'daylight') {
      this.skyUniforms.topColor.value.setHex(0x2d73ba);
      this.skyUniforms.bottomColor.value.setHex(0xd2e4ef);
      this.skyUniforms.cloudColor.value.setHex(0xf8fbff);
      (this.scene.background as THREE.Color).setHex(0xd2e4ef);
      (this.scene.fog as THREE.FogExp2).color.setHex(0xd2e4ef);
      (this.scene.fog as THREE.FogExp2).density = 0.0022;
      this.sunLight.color.setHex(0xfff3db);
      this.sunLight.intensity = 2.4;
      this.sunLight.position.set(42, 58, 36);
      this.hemiLight.color.setHex(0xa3cef1);
      this.hemiLight.groundColor.setHex(0x5b4a33);
      this.hemiLight.intensity = 0.74;
      this.renderer.toneMappingExposure = 1.08;
    } else if (tod === 'golden') {
      this.skyUniforms.topColor.value.setHex(0x2c4a7a);
      this.skyUniforms.bottomColor.value.setHex(0xe8a87c);
      this.skyUniforms.cloudColor.value.setHex(0xfed7aa);
      (this.scene.background as THREE.Color).setHex(0xe2a882);
      (this.scene.fog as THREE.FogExp2).color.setHex(0xe2a882);
      (this.scene.fog as THREE.FogExp2).density = 0.0026;
      this.sunLight.color.setHex(0xffb56b);
      this.sunLight.intensity = 2.6;
      this.sunLight.position.set(-55, 22, 42);
      this.hemiLight.color.setHex(0xf3c6a5);
      this.hemiLight.groundColor.setHex(0x4a3525);
      this.hemiLight.intensity = 0.65;
      this.renderer.toneMappingExposure = 1.05;
    } else {
      // dusk
      this.skyUniforms.topColor.value.setHex(0x0c1428);
      this.skyUniforms.bottomColor.value.setHex(0x2a3c58);
      this.skyUniforms.cloudColor.value.setHex(0x475569);
      (this.scene.background as THREE.Color).setHex(0x1f2d42);
      (this.scene.fog as THREE.FogExp2).color.setHex(0x1f2d42);
      (this.scene.fog as THREE.FogExp2).density = 0.0032;
      this.sunLight.color.setHex(0x7aa2d4);
      this.sunLight.intensity = 0.85;
      this.sunLight.position.set(-35, 32, -40);
      this.hemiLight.color.setHex(0x446699);
      this.hemiLight.groundColor.setHex(0x1c1917);
      this.hemiLight.intensity = 0.45;
      this.renderer.toneMappingExposure = 1.15;
    }
    this.dustSystem.setTimeOfDay(tod);
    this.lastShadowX = 9999; // force sunLight position update on next tick
  }

  public toggleWorkLights(): boolean {
    this.audio.init();
    this.audio.triggerSwitchClick();
    const next = !this.excavator.getWorkLights();
    this.excavator.setWorkLights(next);
    this.emitTelemetry();
    return next;
  }

  public toggleCabDoor(): boolean {
    this.audio.init();
    this.audio.triggerSwitchClick();
    this.cabDoorOpen = !this.cabDoorOpen;
    this.emitTelemetry();
    return this.cabDoorOpen;
  }

  public toggleWiper(): boolean {
    this.audio.init();
    this.audio.triggerSwitchClick();
    this.wiperActive = !this.wiperActive;
    this.emitTelemetry();
    return this.wiperActive;
  }

  public toggleEngineStarter(): EngineState {
    this.audio.init();
    if (this.ambulanceRescue.isActive()) {
      this.audio.triggerSwitchClick();
      this.setNotice('Aktivitas proyek dihentikan sementara selama evakuasi korban ke RS Islam!', 4.5);
      this.emitTelemetry();
      return this.engineState;
    }
    if (this.isTippedOver) {
      this.audio.triggerSwitchClick();
      this.setNotice('Ekskavator terguling! Panggil Ekskavator Derek terlebih dahulu.', 6.0);
      this.emitTelemetry();
      return 'off';
    }
    if (this.engineState === 'off') {
      if (this.fuelLiters <= 0.15) {
        this.audio.triggerSwitchClick();
        this.setNotice('Solar habis (0%)! Beli solar di Toko Alat Berat sebelum menyalakan mesin.', 6.0);
        this.emitTelemetry();
        return 'off';
      }
      this.engineState = 'starting';
      this.starterTimer = 0.88;
      this.audio.triggerStarterCrank();
    } else {
      this.engineState = 'off';
      this.starterTimer = 0;
      this.startupFlare = 0;
      this.audio.triggerEngineShutdown();
    }
    this.emitTelemetry();
    return this.engineState;
  }

  public toggleVehicleControl(): VehicleControlMode {
    this.audio.init();
    this.audio.triggerSwitchClick();
    if (this.ambulanceRescue.isActive()) {
      this.setNotice('Aktivitas proyek dihentikan sementara selama evakuasi korban!', 4.0);
      this.emitTelemetry();
      return this.vehicleControlMode;
    }

    if (this.vehicleControlMode === 'excavator') {
      const truckTarget = this.getTruckTargetM3();
      if (this.truckLoadedM3 >= truckTarget - 0.05 || this.truckHaulState !== 'loading') {
        this.vehicleControlMode = 'truck';
        this.truckHaulState = 'manual';
        this.truckManualBedInput = 0;
        this.cameraTransitionAlpha = 1;
        this.controls.target.set(this.truckX, this.truckY + 2.0, this.truckZ);
      }
    } else {
      const truckTarget = this.getTruckTargetM3();
      this.vehicleControlMode = 'excavator';
      this.truckManualBedInput = 0;
      if (this.truckLoadedM3 <= 0.15) {
        if (Math.hypot(this.truckX - 10.5, this.truckZ + 14.5) < 2.5) {
          this.truckHaulState = 'loading';
          this.truckBedTilt = 0;
        } else {
          this.truckHaulState = 'returning';
          this.truckWaypointIdx = 0;
        }
      } else if (this.truckLoadedM3 >= truckTarget - 0.05) {
        this.truckHaulState = 'hauling_out';
        this.truckWaypointIdx = 0;
      } else {
        this.truckHaulState = 'returning';
        this.truckWaypointIdx = TRUCK_RETURN_WAYPOINTS.length - 1;
      }
      this.cameraTransitionAlpha = 1;
      this.controls.target.set(this.excX, this.excY + 2.0, this.excZ);
    }

    this.emitTelemetry();
    return this.vehicleControlMode;
  }

  public setTruckBedDumpInput(dir: number): void {
    this.truckManualBedInput = THREE.MathUtils.clamp(dir, -1, 1);
  }

  public resetExcavatorPose(): void {
    this.chassisJack = 0;
    this.jackingLoad = 0;
    this.bucketOnGround = false;
    this.excavator.chassisPivot.rotation.set(this.excPitch, 0, this.excRoll);
    this.excavator.boomAngle = -0.38;
    this.excavator.stickAngle = 0.68;
    this.excavator.bucketAngle = -0.35;
    this.excavator.applyJointAngles();
  }

  public teleportToActiveContract(): void {
    const kind = this.getActiveContract().kind;
    if (kind === 'quarry_trench') {
      this.excX = -15;
      this.excZ = 10.5;
      this.excYaw = 0;
      this.excavator.swingAngle = 0;
    } else if (kind === 'quarry_haul' || kind === 'quarry_convoy') {
      this.excX = 16.5;
      this.excZ = -13.5;
      this.excYaw = -Math.PI * 0.45;
      this.excavator.swingAngle = 0;
    } else if (kind === 'quarry_grading') {
      this.excX = 11.5;
      this.excZ = 17;
      this.excYaw = Math.PI * 0.5;
      this.excavator.swingAngle = 0;
    } else if (kind === 'quarry_basin') {
      this.excX = 0;
      this.excZ = 15.2;
      this.excYaw = 0;
      this.excavator.swingAngle = 0;
    } else if (kind === 'quarry_embankment') {
      this.excX = 18;
      this.excZ = -4.2;
      this.excYaw = 0;
      this.excavator.swingAngle = 0;
    } else if (kind === 'gold_extract' || kind === 'gold_bulk') {
      this.excX = 91.5;
      this.excZ = 22.0;
      this.excYaw = Math.PI * 0.5;
      this.excavator.swingAngle = 0;
    } else if (kind === 'logging_haul' || kind === 'logging_bulk') {
      this.excX = -39.5;
      this.excZ = 41.5;
      this.excYaw = -Math.PI * 0.44;
      this.excavator.swingAngle = 0;
    } else if (kind === 'palm_fell' || kind === 'palm_process') {
      this.excX = -42.5;
      this.excZ = -31.5;
      this.excYaw = -Math.PI * 0.72;
      this.excavator.swingAngle = 0;
    } else {
      this.excX = 0;
      this.excZ = 0;
      this.excYaw = Math.PI * 0.15;
      this.excavator.swingAngle = 0;
    }
    this.isTippedOver = false;
    this.rollAnimAngle = 0;
    this.excPitch = 0;
    this.excRoll = 0;
    this.excY = this.terrain.getHeightAt(this.excX, this.excZ);
    this.excavator.root.position.set(this.excX, this.excY, this.excZ);
    this.excavator.root.rotation.y = this.excYaw;
    this.resetExcavatorPose();
    this.cameraTransitionAlpha = 1;
    this.controls.target.set(this.excX, this.excY + 2.0, this.excZ);
  }

  public rescueTippedExcavator(): boolean {
    if (!this.isTippedOver) return false;
    if (this.ambulanceRescue.isActive()) {
      this.setNotice('Tunggu proses evakuasi ambulans selesai terlebih dahulu!');
      this.emitTelemetry();
      return false;
    }
    this.audio.init();
    this.audio.triggerSwitchClick();

    const paid = this.moneyRp >= TIP_RESCUE_COST_RP;
    if (paid) {
      this.moneyRp -= TIP_RESCUE_COST_RP;
    }

    // Find safest flattest nearby terrain spot free of steep slopes & obstacles
    const radii = [0, 3.0, 5.5, 8.5, 12.0];
    let bestX = this.excX;
    let bestZ = this.excZ;
    let bestSlope = 999;

    outer: for (let ri = 0; ri < radii.length; ri++) {
      const r = radii[ri];
      const steps = r === 0 ? 1 : 12;
      for (let si = 0; si < steps; si++) {
        const a = (si / steps) * Math.PI * 2;
        const cx = THREE.MathUtils.clamp(this.excX + Math.cos(a) * r, -110, 110);
        const cz = THREE.MathUtils.clamp(this.excZ + Math.sin(a) * r, -110, 110);
        const h1 = this.terrain.getHeightAt(cx + 1.8, cz);
        const h2 = this.terrain.getHeightAt(cx - 1.8, cz);
        const h3 = this.terrain.getHeightAt(cx, cz + 1.8);
        const h4 = this.terrain.getHeightAt(cx, cz - 1.8);
        const slope = Math.hypot((h1 - h2) / 3.6, (h3 - h4) / 3.6);
        this.excX = cx;
        this.excZ = cz;
        const blocked = this.hasBodyEnvironmentCollision();
        if (!blocked && slope < bestSlope) {
          bestSlope = slope;
          bestX = cx;
          bestZ = cz;
          if (slope < 0.22) break outer;
        }
      }
    }

    this.excX = bestX;
    this.excZ = bestZ;
    this.excY = this.terrain.getHeightAt(bestX, bestZ);
    this.excPitch = 0;
    this.excRoll = 0;
    this.rollAnimAngle = 0;
    this.isTippedOver = false;
    this.valveSwing = 0;
    this.valveStick = 0;
    this.valveBoom = 0;
    this.valveBucket = 0;
    this.valveDrive = 0;
    this.valveSteer = 0;
    this.resetExcavatorPose();

    this.dustSystem.emitBurst(bestX, this.excY + 0.35, bestZ, 12, 1.2, 0.25, 1.2, 0.2, 1.5, 1.3, 0.45, 0.35);
    this.setNotice(
      paid
        ? `Ekskavator berhasil diderek tegak oleh crane penyelamat (${formatRupiah(TIP_RESCUE_COST_RP)}).`
        : 'Ekskavator diderek tegak dengan bantuan darurat proyek (Gratis karena saldo minim).',
      6.5,
    );
    this.saveCareerState();
    this.emitTelemetry();
    return true;
  }

  public resetTerrainAndProgress(): void {
    this.ambulanceRescue.stopAndHide();
    this.ambulanceStatus = {
      active: false,
      phase: 'idle',
      phaseLabel: '',
      remainingSec: 0,
      victimLoadedOnStretcher: false,
      ambulanceX: 0,
      ambulanceZ: 0,
      victimX: 0,
      victimZ: 0,
      distanceToExcavator: 999,
    };
    this.audio.updateAmbulanceSiren(false, 999);
    this.terrain.resetTerrain();
    this.trackMarks.reset();
    this.dustSystem.reset();
    this.environment.syncAllGravel(this.terrain);
    this.environment.timberLogging.resetAll(this.terrain);
    this.environment.palmPlantation.resetAll();
    this.environment.resetAllWorkers(this.terrain);
    this.environment.resetAllVehiclesAndProps(this.terrain);
    this.bodyImpactSeverity = 0;
    this.isTippedOver = false;
    this.rollAnimAngle = 0;
    this.collisionDamageCooldown = 0;
    this.collisionSoundCooldown = 0;
    this.recentDamagedParts = [];
    this.recentDamageTimer = 0;
    this.grappleClosed = false;
    this.grappleAnimRatio = 0;
    this.excavator.setGrappleCloseRatio(0, false);
    this.bucketLoadM3 = 0;
    this.totalExcavatedM3 = 0;
    this.goldOreMinedM3 = 0;
    this.truckLoadedM3 = 0;
    this.truckDeliveredLoads = 0;
    this.contractStartGoldM3 = 0;
    this.contractStartLoads = 0;
    this.contractStartLogsDelivered = 0;
    this.contractStartPalmsFelled = 0;
    this.contractStartPalmsProcessed = 0;
    this.contractTruckProgressM3 = 0;
    this.vehicleControlMode = 'excavator';
    this.truckHaulState = 'loading';
    this.truckX = 10.5;
    this.truckZ = -14.5;
    this.truckY = this.terrain.getHeightAt(this.truckX, this.truckZ);
    this.truckYaw = Math.PI * 0.18;
    this.truckPitch = 0;
    this.truckRoll = 0;
    this.truckSpeed = 0;
    this.truckSteer = 0;
    this.truckBedTilt = 0;
    this.truckFullTimer = 0;
    this.truckWaypointIdx = 0;
    this.truckTipAccum = 0;
    this.truckManualBedInput = 0;
    this.environment.dumpTruckGroup.position.set(this.truckX, this.truckY, this.truckZ);
    this.environment.dumpTruckGroup.rotation.set(0, this.truckYaw, 0);
    this.environment.dumpTruck.updateVisuals(0.016, 0, 0, 0, false, 0);
    this.excavator.setDirtLoadRatio(0);
    this.environment.setTruckFillRatio(0);
    this.teleportToActiveContract();
    this.setNotice('Kontur tanah & posisi kendaraan direset. Saldo dan upgrade alat tetap tersimpan.');
    this.emitTelemetry();
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private refreshFleetBlockers(): void {
    setObb2D(_excChassisObb, this.excX, this.excZ, this.excYaw, 1.66, -2.35, 2.35);
    setObb2D(
      _excTurretObb,
      this.excX,
      this.excZ,
      this.excYaw + this.excavator.swingAngle,
      1.46,
      -2.72,
      1.58,
    );
    setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.58, -4.12, 4.40);
    _fleetBlockers.staticBuildings = this.environment.getStaticBuildingColliders();
    _fleetBlockers.boulders = this.environment.boulderObstacles;
    _fleetBlockers.palms = this.environment.getStandingPalmObstacles();
    _fleetBlockers.trees = this.environment.getPlayableTreeObstacles();
    _fleetBlockers.drums = this.environment.getFuelDrumCenters();
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min((now - this.lastTimeMs) / 1000, 0.05);
    this.lastTimeMs = now;

    const nowSec = now / 1000;
    const emergencyWasActive = this.ambulanceRescue.isActive();

    this.refreshFleetBlockers();
    this.stepPhysics(dt, nowSec);
    this.stepDumpTruck(dt, nowSec);

    this.refreshFleetBlockers();
    this.populateArmWorldPoints();
    if (!emergencyWasActive) {
      this.environment.updateFleet(dt, nowSec, this.terrain, _fleetBlockers);
    }

    this.zoneStakeTimer += dt;
    if (this.zoneStakeTimer >= 0.35) {
      this.zoneStakeTimer = 0;
      this.environment.updateMissionZoneProgress(
        this.terrain.evaluateTrenchProgress(),
        this.terrain.evaluateGradingProgress(),
        this.terrain.evaluateBasinProgress(),
        this.terrain.evaluateEmbankmentProgress(),
      );
    }

    const ambObs = this.getAmbulanceObstacleContext();
    const ambStep = this.ambulanceRescue.update(dt, nowSec, this.excX, this.excZ, this.terrain, ambObs);
    this.ambulanceStatus = ambStep.status;
    this.audio.updateAmbulanceSiren(this.ambulanceStatus.active, this.ambulanceStatus.distanceToExcavator);

    const workerHits = this.environment.updateWorkers(
      dt,
      nowSec,
      this.terrain,
      {
        excX: this.excX,
        excZ: this.excZ,
        excSpeed: emergencyWasActive ? 0 : this.lastExcMoveSpeed,
        truckX: this.truckX,
        truckZ: this.truckZ,
        armPoints: _armPoints,
        armSpeed: emergencyWasActive ? 0 : this.lastArmStrikeSpeed,
        fleetColliders: this.environment.getFleetColliders(),
      },
      {
        active: this.ambulanceStatus.active,
        ambulanceX: this.ambulanceStatus.ambulanceX,
        ambulanceZ: this.ambulanceStatus.ambulanceZ,
        victimX: this.ambulanceStatus.victimX,
        victimZ: this.ambulanceStatus.victimZ,
        victimLoadedOnStretcher: this.ambulanceStatus.victimLoadedOnStretcher,
      },
    );

    if (ambStep.completedJustNow) {
      this.environment.workers.finishEvacuation(this.terrain);
      this.cameraTransitionAlpha = 1;
      this.setNotice(
        'Evakuasi korban ke RS Islam Rumah Sehat selesai. Aktivitas proyek dilanjutkan!',
        6.0,
      );
      this.emitTelemetry();
    }

    if (workerHits > 0) {
      const fine = workerHits * WORKER_FINE_RP;
      this.moneyRp = Math.max(0, this.moneyRp - fine);
      this.audio.triggerImpactSound(0.95, 'worker');
      if (!this.ambulanceRescue.isActive()) {
        const victim = this.environment.workers.getDownedVictimSnapshot();
        if (victim) {
          this.ambulanceRescue.startEvacuation(victim, this.terrain, ambObs);
          this.ambulanceStatus.active = true;
          this.ambulanceStatus.remainingSec = 60;
          this.ambulanceStatus.phase = 'arriving';
          this.ambulanceStatus.phaseLabel = 'Ambulans RS Islam melaju di Jalan Raya menuju lokasi proyek';
        }
      }
      this.setNotice(
        `DARURAT KECELAKAAN KERJA! Pekerja tertabrak (Denda ${formatRupiah(fine)}) — Aktivitas proyek dihentikan 1 menit untuk evakuasi Ambulans RS Islam Rumah Sehat!`,
        9.0,
      );
      this.saveCareerState();
      this.emitTelemetry();
    }
    this.skyUniforms.uTime.value = now / 1000;
    this.excavator.updateBeacon(this.engineState === 'running' ? now / 1000 : 0);
    this.excavator.updateCabMechanisms(dt, this.cabDoorOpen, this.wiperActive);
    this.excavator.updateStarterSwitch(dt, this.engineState);
    this.materials.cabMonitor.emissiveIntensity = this.engineState === 'off' ? 0.08 : 0.95;
    this.updateCamera(dt);

    // Move shadow frustum center only when controlled vehicle shifts > 0.35m
    const focusX = this.vehicleControlMode === 'truck' ? this.truckX : this.excX;
    const focusY = this.vehicleControlMode === 'truck' ? this.truckY : this.excY;
    const focusZ = this.vehicleControlMode === 'truck' ? this.truckZ : this.excZ;
    if (Math.hypot(focusX - this.lastShadowX, focusZ - this.lastShadowZ) > 0.35) {
      this.lastShadowX = focusX;
      this.lastShadowZ = focusZ;
      this.sunLight.target.position.set(focusX, focusY, focusZ);
      const sunOffset = this.timeOfDay === 'daylight' ? [42, 58, 36] : this.timeOfDay === 'golden' ? [-55, 22, 42] : [-35, 32, -40];
      this.sunLight.position.set(focusX + sunOffset[0], focusY + sunOffset[1], focusZ + sunOffset[2]);
    }

    this.renderer.render(this.scene, this.camera);

    this.telemetryTimer += dt;
    if (this.telemetryTimer >= 0.14) {
      this.telemetryTimer = 0;
      this.emitTelemetry();
    }

    this.scheduleNextFrame();
  };

  private stepPhysics(dt: number, elapsedSec: number): void {
    if (this.noticeTimer > 0) {
      this.noticeTimer -= dt;
      if (this.noticeTimer <= 0) {
        this.noticeTimer = 0;
        this.lastNoticeText = '';
      }
    }
    if (this.collisionDamageCooldown > 0) {
      this.collisionDamageCooldown = Math.max(0, this.collisionDamageCooldown - dt);
    }
    if (this.collisionSoundCooldown > 0) {
      this.collisionSoundCooldown = Math.max(0, this.collisionSoundCooldown - dt);
    }
    if (this.recentDamageTimer > 0) {
      this.recentDamageTimer -= dt;
      if (this.recentDamageTimer <= 0) {
        this.recentDamageTimer = 0;
        if (this.recentDamagedParts.length > 0) {
          this.recentDamagedParts = [];
        }
      }
    }

    this.excavator.setDamageVisuals(
      this.engineWearPct,
      this.hydraulicWearPct,
      this.teethWearPct,
      this.bodyImpactSeverity,
    );

    // During 1-minute emergency ambulance evacuation, pause all excavator controls & machinery
    if (this.ambulanceRescue.isActive()) {
      this.lastExcMoveSpeed = 0;
      this.lastArmStrikeSpeed = 0;
      this.valveSwing = THREE.MathUtils.damp(this.valveSwing, 0, 10, dt);
      this.valveStick = THREE.MathUtils.damp(this.valveStick, 0, 10, dt);
      this.valveBoom = THREE.MathUtils.damp(this.valveBoom, 0, 10, dt);
      this.valveBucket = THREE.MathUtils.damp(this.valveBucket, 0, 10, dt);
      this.valveDrive = THREE.MathUtils.damp(this.valveDrive, 0, 10, dt);
      this.valveSteer = THREE.MathUtils.damp(this.valveSteer, 0, 10, dt);
      this.excavator.updateInteriorJoysticks(0, 0, 0, 0, 0, 0);
      this.terrain.updateParticles(dt, () => false, () => {});
      this.dustSystem.update(dt, (x, z) => this.terrain.getHeightAt(x, z));
      this.excavator.grappleGrabAnchor.getWorldPosition(_grapplePos);
      this.refreshFleetBlockers();
      this.environment.timberLogging.update(
        dt,
        elapsedSec,
        this.terrain,
        _grapplePos,
        this.excYaw + this.excavator.swingAngle,
        _fleetBlockers,
        this.handleWoodImpact,
      );
      this.audio.update(dt, 0, 0, 0, false, 0, this.engineState === 'running' ? 'running' : 'off');
      return;
    }

    // If tipped over, lock excavator movement & hydraulics until crane rescue is paid
    if (this.isTippedOver) {
      this.lastExcMoveSpeed = 0;
      this.lastArmStrikeSpeed = 0;
      this.valveSwing = 0;
      this.valveStick = 0;
      this.valveBoom = 0;
      this.valveBucket = 0;
      this.valveDrive = 0;
      this.valveSteer = 0;
      this.rollAnimAngle = THREE.MathUtils.damp(this.rollAnimAngle, this.tipSide * 1.38, 6.2, dt);
      const groundAtCenter = this.terrain.getDriveableSurfaceY(this.excX, this.excZ);
      this.excY = THREE.MathUtils.damp(this.excY, groundAtCenter - 0.14, 10, dt);
      this.excavator.root.position.set(this.excX, this.excY, this.excZ);
      this.excavator.root.rotation.y = this.excYaw;
      this.excavator.chassisPivot.rotation.set(this.excPitch * 0.35, 0, this.rollAnimAngle);
      this.excavator.applyJointAngles(true);
      this.excavator.updateInteriorJoysticks(0, 0, 0, 0, 0, 0);
      this.exhaustSmokeAccum = 0;

      this.terrain.updateParticles(dt, () => false, () => {});
      this.dustSystem.update(dt, (x, z) => this.terrain.getHeightAt(x, z));
      this.excavator.grappleGrabAnchor.getWorldPosition(_grapplePos);
      this.refreshFleetBlockers();
      this.environment.timberLogging.update(
        dt,
        elapsedSec,
        this.terrain,
        _grapplePos,
        this.excYaw + this.excavator.swingAngle,
        _fleetBlockers,
        this.handleWoodImpact,
      );
      this.audio.update(dt, 0, 0, 0, false, 0, 'off');
      return;
    }

    if (this.engineState === 'starting') {
      this.starterTimer -= dt;
      if (this.starterTimer <= 0) {
        this.engineState = 'running';
        this.starterTimer = 0;
        this.startupFlare = 0.72;
        this.emitTelemetry();
      }
    } else if (this.startupFlare > 0) {
      this.startupFlare = Math.max(0, this.startupFlare - dt);
    }

    // Consume Diesel Fuel & accumulate gentle mechanical wear while operating
    const truckDriving = this.vehicleControlMode === 'truck';
    if (this.engineState === 'running' || (truckDriving && Math.abs(this.truckSpeed) > 0.25)) {
      const workIntensity = truckDriving
        ? Math.min(1, Math.abs(this.truckSpeed) / this.getTruckMaxSpeed())
        : Math.min(
            1,
            Math.max(
              Math.abs(this.valveSwing),
              Math.abs(this.valveStick),
              Math.abs(this.valveBoom),
              Math.abs(this.valveBucket),
              Math.abs(this.valveDrive),
            ) * 0.8 +
              this.digResistance * 0.55,
          );
      const engineEfficiency = 1 - (this.upgrades.engineLevel - 1) * 0.10;
      const wearFuelPenalty = 1 + Math.max(0, (70 - this.engineWearPct) / 70) * 0.28;
      const burnLitersPerSec = (0.10 + workIntensity * 0.44) * engineEfficiency * wearFuelPenalty;
      this.fuelLiters = Math.max(0, this.fuelLiters - burnLitersPerSec * dt);

      const durabilityMult = 1 - (this.upgrades.tankLevel - 1) * 0.08;
      this.engineWearPct = Math.max(
        0,
        this.engineWearPct - (0.012 + workIntensity * 0.032) * durabilityMult * dt,
      );
      if (!truckDriving && workIntensity > 0.08) {
        this.hydraulicWearPct = Math.max(
          0,
          this.hydraulicWearPct - workIntensity * 0.036 * durabilityMult * dt,
        );
      }

      if (this.fuelLiters <= 0.001) {
        this.fuelLiters = 0;
        if (this.engineState !== 'off') {
          this.engineState = 'off';
          this.starterTimer = 0;
          this.startupFlare = 0;
          this.audio.triggerEngineShutdown();
        }
        this.setNotice('Solar habis (0%)! Isi ulang solar di Toko Alat Berat.', 7.0);
        this.saveCareerState();
        this.emitTelemetry();
      }
    }

    const baseSpeedMult = this.speedMode === 'precision' ? 0.55 : this.speedMode === 'turbo' ? 1.45 : 1.0;
    const speedMult = baseSpeedMult * this.getEnginePowerMult();
    const hydSpeedMult = baseSpeedMult * this.getHydraulicSpeedMult();
    const excHydActive = this.engineState === 'running' && !truckDriving && this.fuelLiters > 0 ? 1 : 0;

    // Combine keyboard and virtual joystick inputs
    const rawSwing = truckDriving
      ? 0
      : THREE.MathUtils.clamp(this.keyboardInput.swing + this.virtualInput.swing, -1, 1);
    const rawStick = truckDriving
      ? 0
      : THREE.MathUtils.clamp(this.keyboardInput.stick + this.virtualInput.stick, -1, 1);
    const rawBoom = truckDriving
      ? 0
      : THREE.MathUtils.clamp(this.keyboardInput.boom + this.virtualInput.boom, -1, 1);
    const rawBucket = truckDriving
      ? 0
      : THREE.MathUtils.clamp(this.keyboardInput.bucket + this.virtualInput.bucket, -1, 1);
    const rawDrive = truckDriving
      ? 0
      : THREE.MathUtils.clamp(this.keyboardInput.drive + this.virtualInput.drive, -1, 1);
    const rawSteer = truckDriving
      ? 0
      : THREE.MathUtils.clamp(this.keyboardInput.steer + this.virtualInput.steer, -1, 1);

    // Hydraulic pump only pressurized when engine runs
    const inSwing = rawSwing * excHydActive;
    const inStick = rawStick * excHydActive;
    const inBoom = rawBoom * excHydActive;
    const inBucket = rawBucket * excHydActive;
    const inDrive = rawDrive * excHydActive;
    const inSteer = rawSteer * excHydActive;

    // Smooth hydraulic spool valve response (heavy machinery inertia)
    const spoolLambda = 9.0;
    this.valveSwing = THREE.MathUtils.damp(this.valveSwing, inSwing, spoolLambda, dt);
    this.valveStick = THREE.MathUtils.damp(this.valveStick, inStick, spoolLambda, dt);
    this.valveBoom = THREE.MathUtils.damp(this.valveBoom, inBoom, spoolLambda, dt);
    this.valveBucket = THREE.MathUtils.damp(this.valveBucket, inBucket, spoolLambda, dt);
    this.valveDrive = THREE.MathUtils.damp(this.valveDrive, inDrive, 6.5, dt);
    this.valveSteer = THREE.MathUtils.damp(this.valveSteer, inSteer, 7.5, dt);

    // Real-time mechanical lever & operator hand tracking (fast response to joystick/key input)
    const leverLambda = 22.0;
    this.cabLeverSwing = THREE.MathUtils.damp(this.cabLeverSwing, rawSwing, leverLambda, dt);
    this.cabLeverStick = THREE.MathUtils.damp(this.cabLeverStick, rawStick, leverLambda, dt);
    this.cabLeverBoom = THREE.MathUtils.damp(this.cabLeverBoom, rawBoom, leverLambda, dt);
    this.cabLeverBucket = THREE.MathUtils.damp(this.cabLeverBucket, rawBucket, leverLambda, dt);
    this.cabLeverDrive = THREE.MathUtils.damp(this.cabLeverDrive, rawDrive, leverLambda, dt);
    this.cabLeverSteer = THREE.MathUtils.damp(this.cabLeverSteer, rawSteer, leverLambda, dt);

    // Update interior cab joysticks, travel pedals & operator 2-bone arm/hand IK
    this.excavator.updateInteriorJoysticks(
      this.cabLeverSwing,
      this.cabLeverStick,
      this.cabLeverBoom,
      this.cabLeverBucket,
      this.cabLeverDrive,
      this.cabLeverSteer,
    );

    const isBoomPressingDown = this.valveBoom < -0.025;
    const isPressingHardDown =
      isBoomPressingDown ||
      (this.valveBucket > 0.08 && this.valveBoom <= 0.02) ||
      (this.valveStick > 0.08 && this.valveBoom <= 0.02);

    // Track undercarriage drive slows when front tracks are jacked off the ground
    const trackTraction = Math.max(0.22, 1 - this.chassisJack * 2.4);

    // 1. Track Undercarriage Locomotion
    const prevX = this.excX;
    const prevZ = this.excZ;
    const prevYaw = this.excYaw;
    const wasArmEnvBlocked = this.findArmObstacleCollision() !== null;
    const excOnBridge = isOnHighwayBridge(this.excX, this.excZ);
    const excInRiver =
      !excOnBridge &&
      isOnRiverCorridor(this.excX, this.excZ, -0.15) &&
      this.excY < getRiverSurfaceY(this.excX) - 0.12;
    const wadingDrag = excInRiver ? 0.68 : 1.0;

    const turnSpeed = 0.85 * speedMult * trackTraction;
    const driveSpeed = 4.6 * speedMult * trackTraction * wadingDrag;

    this.excYaw += this.valveSteer * turnSpeed * dt;
    const fwdStep = this.valveDrive * driveSpeed * dt;
    let candX = THREE.MathUtils.clamp(this.excX + Math.sin(this.excYaw) * fwdStep, -114, 114);
    let candZ = THREE.MathUtils.clamp(this.excZ + Math.cos(this.excYaw) * fwdStep, -114, 114);

    // Block climbing sheer cliff faces or ultra-steep hills (>36 deg uphill) except across bridge decks
    if (Math.abs(fwdStep) > 0.002 && !isOnHighwayBridge(candX, candZ) && !excOnBridge) {
      const moveDir = Math.sign(fwdStep);
      const lookX = THREE.MathUtils.clamp(candX + Math.sin(this.excYaw) * moveDir * 1.45, -114, 114);
      const lookZ = THREE.MathUtils.clamp(candZ + Math.cos(this.excYaw) * moveDir * 1.45, -114, 114);
      const hCurr = this.terrain.getDriveableSurfaceY(prevX, prevZ);
      const hLook = this.terrain.getDriveableSurfaceY(lookX, lookZ);
      const riseRun = (hLook - hCurr) / Math.max(0.4, Math.hypot(lookX - prevX, lookZ - prevZ));
      if (riseRun > 0.72) {
        candX = prevX;
        candZ = prevZ;
        if (this.collisionSoundCooldown <= 0 && Math.abs(this.valveDrive) > 0.25) {
          this.collisionSoundCooldown = 0.45;
          this.audio.triggerImpactSound(0.42, 'stone');
        }
        if (this.collisionDamageCooldown <= 0) {
          this.setNotice('Lereng tebing/bukit terlalu curam untuk didaki ekskavator!', 3.2);
        }
      }
    }

    this.excX = candX;
    this.excZ = candZ;

    // 2D OBB & Circle obstacle resolution against vehicles, buildings, highway trucks, boulders, fuel drums & standing oil palms
    const bodyImpactKind = this.resolveExcavatorBodyCollisions();

    // Anti-wedge revert if still intersecting any solid vehicle, building, boulder, or palm
    if (
      Math.abs(this.excX - prevX) > 0.0001 ||
      Math.abs(this.excZ - prevZ) > 0.0001 ||
      Math.abs(this.excYaw - prevYaw) > 0.0001
    ) {
      if (this.hasBodyEnvironmentCollision()) {
        this.excX = prevX;
        this.excZ = prevZ;
        this.excYaw = prevYaw;
      }

      if (!wasArmEnvBlocked) {
        this.applyChassisJackTransform();
        const armHit = this.findArmObstacleCollision();
        if (armHit) {
          this.excX = prevX;
          this.excZ = prevZ;
          this.excYaw = prevYaw;
          this.applyChassisJackTransform();
          this.applyCollisionDamage(armHit, Math.abs(this.valveDrive * driveSpeed) + Math.abs(this.valveSteer) * 0.6, this.excX, this.excY + 1.1, this.excZ);
        }
      }
    }

    if (bodyImpactKind) {
      const impactSpd = Math.abs(this.valveDrive * driveSpeed) + Math.abs(this.valveSteer) * 0.7;
      this.applyCollisionDamage(bodyImpactKind, impactSpd, this.excX, this.excY + 0.9, this.excZ);
    }

    const actualDriveSpeed = Math.hypot(this.excX - prevX, this.excZ - prevZ) / Math.max(dt, 0.001);
    this.lastExcMoveSpeed = Math.max(actualDriveSpeed, Math.abs(this.valveDrive * driveSpeed) * (bodyImpactKind === 'palm' ? 1.0 : 0.25));

    // Track UV tread scrolling & persistent ground grouser track imprints
    const leftTrackMove = fwdStep - this.valveSteer * turnSpeed * dt * 1.25;
    const rightTrackMove = fwdStep + this.valveSteer * turnSpeed * dt * 1.25;
    this.excavator.scrollTracks(leftTrackMove, rightTrackMove);
    this.trackMarks.recordStep(this.excX, this.excZ, this.excYaw, this.terrain);

    // River wading track splash spray when crossing the shallow alluvial stream
    if (excInRiver && actualDriveSpeed > 0.35) {
      this.riverSplashAccum += dt * (10 + actualDriveSpeed * 8);
      const waterY = getRiverSurfaceY(this.excX) + 0.05;
      while (this.riverSplashAccum >= 1) {
        this.riverSplashAccum -= 1;
        const side = Math.random() < 0.5 ? -1.3 : 1.3;
        const sx = this.excX + Math.cos(this.excYaw) * side + (Math.random() - 0.5) * 1.3;
        const sz = this.excZ - Math.sin(this.excYaw) * side + (Math.random() - 0.5) * 1.3;
        this.dustSystem.emitWaterSplash(
          sx,
          waterY,
          sz,
          (Math.random() - 0.5) * 1.6,
          0.95 + Math.random() * 0.9,
          (Math.random() - 0.5) * 1.6,
          0.26,
          0.65,
          0.55,
          0.38,
        );
      }
    } else {
      this.riverSplashAccum = 0;
    }

    // Tracked chassis terrain conformance (sample 4 track corners on ground or highway bridge deck)
    const sinY = Math.sin(this.excYaw);
    const cosY = Math.cos(this.excYaw);
    _forwardVec.set(sinY, 0, cosY);
    _rightVec.set(cosY, 0, -sinY);

    const hw = 1.25;
    const hl = 1.85;
    _vFL.set(this.excX, 0, this.excZ).addScaledVector(_forwardVec, hl).addScaledVector(_rightVec, hw);
    _vFR.set(this.excX, 0, this.excZ).addScaledVector(_forwardVec, hl).addScaledVector(_rightVec, -hw);
    _vBL.set(this.excX, 0, this.excZ).addScaledVector(_forwardVec, -hl).addScaledVector(_rightVec, hw);
    _vBR.set(this.excX, 0, this.excZ).addScaledVector(_forwardVec, -hl).addScaledVector(_rightVec, -hw);

    const hFL = this.terrain.getDriveableSurfaceY(_vFL.x, _vFL.z);
    const hFR = this.terrain.getDriveableSurfaceY(_vFR.x, _vFR.z);
    const hBL = this.terrain.getDriveableSurfaceY(_vBL.x, _vBL.z);
    const hBR = this.terrain.getDriveableSurfaceY(_vBR.x, _vBR.z);
    const hCenter = this.terrain.getDriveableSurfaceY(this.excX, this.excZ);

    const avgY = Math.max(hCenter, (hFL + hFR + hBL + hBR) * 0.25);
    const targetPitch = Math.atan2((hBL + hBR) * 0.5 - (hFL + hFR) * 0.5, hl * 2);
    const targetRoll = Math.atan2((hFR + hBR) * 0.5 - (hFL + hBL) * 0.5, hw * 2);

    this.excY = THREE.MathUtils.damp(this.excY, avgY, 12, dt);
    this.excPitch = THREE.MathUtils.damp(this.excPitch, THREE.MathUtils.clamp(targetPitch, -0.64, 0.64), 10, dt);
    this.excRoll = THREE.MathUtils.damp(this.excRoll, THREE.MathUtils.clamp(targetRoll, -0.64, 0.64), 10, dt);

    // Check lateral & combined slope rollover stability (cantilevered boom load adds tip moment sideways)
    const swingSideMoment =
      Math.sin(this.excavator.swingAngle) *
      (0.035 + (this.bucketLoadM3 > 0.2 || this.environment.timberLogging.isHoldingLog() ? 0.045 : 0));
    const effectiveRoll = Math.abs(this.excRoll + swingSideMoment * 0.4);
    const effectiveSlope = Math.hypot(this.excPitch, this.excRoll);
    if (effectiveRoll > 0.47 || effectiveSlope > 0.58) {
      this.isTippedOver = true;
      this.tipSide = Math.abs(this.excRoll) >= 0.08 ? Math.sign(this.excRoll) : 1;
      this.rollAnimAngle = this.excRoll;
      if (this.engineState !== 'off') {
        this.engineState = 'off';
        this.starterTimer = 0;
        this.startupFlare = 0;
        this.audio.triggerEngineShutdown();
      }
      if (this.environment.timberLogging.isHoldingLog()) {
        this.environment.timberLogging.releaseHeldLog();
        this.grappleClosed = false;
      }
      this.engineWearPct = Math.max(10, this.engineWearPct - 8.0);
      this.hydraulicWearPct = Math.max(10, this.hydraulicWearPct - 8.5);
      this.recentDamagedParts = ['engine', 'hydraulic'];
      this.recentDamageTimer = 10.0;
      this.audio.triggerImpactSound(1.0, 'rollover');
      this.dustSystem.emitBurst(this.excX, this.excY + 0.6, this.excZ, 14, 1.3, 0.2, 1.3, 0.3, 1.7, 1.35, 0.5, 0.35);
      this.setNotice(
        `Ekskavator terguling! Rusak: Mesin (${Math.round(this.engineWearPct)}%) & Hidrolik (${Math.round(this.hydraulicWearPct)}%). Panggil Ekskavator Derek!`,
        8.5,
      );
      this.saveCareerState();
      this.emitTelemetry();
      return;
    }

    // Move Chase/Orbit target along with excavator translation when operating excavator
    if (this.vehicleControlMode === 'excavator' && (this.cameraMode === 'chase' || this.cameraMode === 'orbit')) {
      const dx = this.excX - prevX;
      const dz = this.excZ - prevZ;
      this.controls.target.x += dx;
      this.controls.target.z += dz;
      this.camera.position.x += dx;
      this.camera.position.z += dz;
    }

    // 2. Hydraulic Arm Articulation (with subtle soil, 32-ton lift, upgraded pump speed & physical self-collision stops)
    const resistSlowdown = 1 - this.digResistance * 0.07;
    const jackLoadSlowdown = this.chassisJack > 0.01 && isBoomPressingDown ? 0.68 : 1.0;
    const isGrappleEquipped = this.equippedBucketType === 'log_grapple';
    const bucketCapacityM3 = this.getBucketCapacityM3();
    const payloadRatio = isGrappleEquipped || bucketCapacityM3 <= 0.01
      ? (this.environment.timberLogging.isHoldingLog() ? 0.45 : 0)
      : THREE.MathUtils.clamp(this.bucketLoadM3 / bucketCapacityM3, 0, 1);
    const payloadLiftSlowdown = this.valveBoom > 0.02 ? 1 - payloadRatio * 0.22 : 1.0;

    const prevSwing = this.excavator.swingAngle;
    const prevBoom = this.excavator.boomAngle;
    const prevStick = this.excavator.stickAngle;
    const prevBucket = this.excavator.bucketAngle;

    const targetSwing = prevSwing + this.valveSwing * 0.92 * hydSpeedMult * dt;
    const targetBoom = THREE.MathUtils.clamp(
      prevBoom - this.valveBoom * 0.65 * hydSpeedMult * resistSlowdown * jackLoadSlowdown * payloadLiftSlowdown * dt,
      -0.95,
      1.06,
    );
    const targetStick = THREE.MathUtils.clamp(
      prevStick - this.valveStick * 0.85 * hydSpeedMult * resistSlowdown * dt,
      -0.72,
      1.18,
    );
    const targetBucket = THREE.MathUtils.clamp(
      prevBucket - this.valveBucket * 1.28 * hydSpeedMult * resistSlowdown * dt,
      -1.25,
      0.96,
    );

    // Natural gravity settling when excavator was jacked up on its bucket
    const controlsAtRest =
      Math.abs(this.valveBoom) < 0.02 &&
      Math.abs(this.valveStick) < 0.02 &&
      Math.abs(this.valveBucket) < 0.02 &&
      Math.abs(this.valveSwing) < 0.02 &&
      Math.abs(this.valveDrive) < 0.02;

    if (this.chassisJack > 0 && (!this.bucketOnGround || !controlsAtRest)) {
      this.chassisJack = Math.max(0, this.chassisJack - 0.56 * dt);
    }

    this.applyChassisJackTransform();

    // Sequential per-joint self & environment obstacle collision clamp (blocks vehicles, buildings, boulders, drums & standing palms)
    const checkArmEnv = !wasArmEnvBlocked;
    const checkTurretEnv = !this.hasTurretEnvironmentCollision();
    const armSpeedEstimate =
      Math.abs(this.valveSwing) * 4.2 +
      Math.abs(this.valveBoom) * 3.0 +
      Math.abs(this.valveStick) * 2.8 +
      Math.abs(this.valveBucket) * 2.4;

    let armObstacleHitKind: ObstacleHitKind | null = null;
    let jointsDirty = false;
    if (targetSwing !== prevSwing) {
      this.excavator.swingAngle = targetSwing;
      this.excavator.applyJointAngles(false);
      if (this.hasArmOrEnvironmentCollision(checkArmEnv, checkTurretEnv)) {
        if (!armObstacleHitKind) {
          armObstacleHitKind = this.findArmObstacleCollision() ?? (checkTurretEnv ? this.findTurretObstacleCollision() : null);
        }
        this.excavator.swingAngle = this.binaryResolveJoint(
          prevSwing,
          targetSwing,
          0,
          checkArmEnv,
          checkTurretEnv,
        );
      }
      jointsDirty = true;
    }

    if (targetBoom !== prevBoom) {
      this.excavator.boomAngle = targetBoom;
      this.excavator.applyJointAngles(false);
      if (this.hasArmOrEnvironmentCollision(checkArmEnv, checkTurretEnv)) {
        if (!armObstacleHitKind) {
          armObstacleHitKind = this.findArmObstacleCollision() ?? (checkTurretEnv ? this.findTurretObstacleCollision() : null);
        }
        this.excavator.boomAngle = this.binaryResolveJoint(
          prevBoom,
          targetBoom,
          1,
          checkArmEnv,
          checkTurretEnv,
        );
      }
      jointsDirty = true;
    }

    if (targetStick !== prevStick) {
      this.excavator.stickAngle = targetStick;
      this.excavator.applyJointAngles(false);
      if (this.hasArmOrEnvironmentCollision(checkArmEnv, checkTurretEnv)) {
        if (!armObstacleHitKind) {
          armObstacleHitKind = this.findArmObstacleCollision() ?? (checkTurretEnv ? this.findTurretObstacleCollision() : null);
        }
        this.excavator.stickAngle = this.binaryResolveJoint(
          prevStick,
          targetStick,
          2,
          checkArmEnv,
          checkTurretEnv,
        );
      }
      jointsDirty = true;
    }

    if (targetBucket !== prevBucket) {
      this.excavator.bucketAngle = targetBucket;
      this.excavator.applyJointAngles(false);
      if (this.hasArmOrEnvironmentCollision(checkArmEnv, checkTurretEnv)) {
        if (!armObstacleHitKind) {
          armObstacleHitKind = this.findArmObstacleCollision() ?? (checkTurretEnv ? this.findTurretObstacleCollision() : null);
        }
        this.excavator.bucketAngle = this.binaryResolveJoint(
          prevBucket,
          targetBucket,
          3,
          checkArmEnv,
          checkTurretEnv,
        );
      }
      jointsDirty = true;
    }

    // 3. Bucket-to-Soil Dynamic Physics, Machine Jacking, Dust & Terrain Contour Collision
    this.excavator.bucketTeethAnchor.getWorldPosition(_teethPos);
    this.excavator.bucketTeethLeftAnchor.getWorldPosition(_teethLeftPos);
    this.excavator.bucketTeethRightAnchor.getWorldPosition(_teethRightPos);
    this.excavator.bucketBottomAnchor.getWorldPosition(_bellyPos);
    this.excavator.bucketBottomLeftAnchor.getWorldPosition(_bellyLeftPos);
    this.excavator.bucketBottomRightAnchor.getWorldPosition(_bellyRightPos);
    this.excavator.bucketBackAnchor.getWorldPosition(_backPos);
    this.excavator.bucketDumpAnchor.getWorldPosition(_dumpPos);
    if (!this.hasPrevTeeth) {
      _prevTeethPos.copy(_teethPos);
      this.hasPrevTeeth = true;
    }
    if (!this.hasPrevBelly) {
      _prevBellyPos.copy(_bellyPos);
      this.hasPrevBelly = true;
    }

    if (armObstacleHitKind) {
      this.applyCollisionDamage(armObstacleHitKind, armSpeedEstimate, _teethPos.x, _teethPos.y, _teethPos.z);
    }

    // Oil Palm Replanting Physics (Tumbangkan -> Potong -> Cincang)
    this.populateArmWorldPoints();
    this.lastArmStrikeSpeed = armSpeedEstimate;
    const palmRes = this.environment.palmPlantation.applyPushesAndStrikes(
      dt,
      elapsedSec,
      this.excX,
      this.excZ,
      this.lastExcMoveSpeed,
      _armPoints,
      armSpeedEstimate,
    );
    if (palmRes.impactPos) {
      this.audio.triggerImpactSound(
        palmRes.mulchedNow > 0 || palmRes.cutNow > 0 ? 0.85 : 0.72,
        'wood',
      );
      this.dustSystem.emitBurst(
        palmRes.impactPos.x,
        palmRes.impactPos.y + 0.2,
        palmRes.impactPos.z,
        8,
        0.55,
        0.1,
        0.4,
        0.2,
        1.35,
        1.05,
        0.25,
        0.38,
      );
      if (palmRes.felledNow > 0) {
        this.setNotice('Pohon sawit tumbang! Pukul atau potong batangnya dengan bucket untuk memotong.');
      } else if (palmRes.cutNow > 0) {
        this.setNotice('Batang sawit terpotong menjadi log & pelepah! Cincang lagi untuk menghancurkan.');
      } else if (palmRes.mulchedNow > 0) {
        this.setNotice('Batang sawit selesai dicincang halus menjadi mulsa lahan!');
      }
    }

    // Destructible road barriers & fallable small trees
    this.environment.destructibleProps.resolveBodyAndArmImpacts(
      this.excX,
      this.excZ,
      this.lastExcMoveSpeed,
      _armPoints,
      armSpeedEstimate,
      this.truckX,
      this.truckZ,
      Math.abs(this.truckSpeed),
      this.terrain,
      this.destructibleHitResult,
    );
    if (this.destructibleHitResult.hitKind) {
      this.audio.triggerImpactSound(0.88, this.destructibleHitResult.soundKind);
      if (this.destructibleHitResult.impactPos) {
        this.dustSystem.emitBurst(
          this.destructibleHitResult.impactPos.x,
          this.destructibleHitResult.impactPos.y + 0.3,
          this.destructibleHitResult.impactPos.z,
          10,
          0.65,
          0.15,
          0.55,
          0.2,
          1.45,
          1.1,
          0.3,
          0.35,
        );
      }
      this.bodyImpactSeverity = Math.min(1, this.bodyImpactSeverity + 0.14);
      if (this.destructibleHitResult.brokenBarrierNow) {
        this.engineWearPct = Math.max(5, this.engineWearPct - 1.2);
        this.recentDamagedParts = ['engine'];
        this.recentDamageTimer = 6.0;
        this.setNotice('Pembatas jalan rusak & patah tertabrak alat berat!', 5.0);
      } else if (this.destructibleHitResult.felledTreeNow) {
        this.setNotice('Pohon kecil tumbang tertabrak alat berat!', 4.5);
      }
    }

    const invDt = 1 / Math.max(dt, 0.001);
    const teethVelX = (_teethPos.x - _prevTeethPos.x) * invDt;
    const teethVelZ = (_teethPos.z - _prevTeethPos.z) * invDt;
    const teethDownSpeed = Math.max(0, (_prevTeethPos.y - _teethPos.y) * invDt);
    const horizTeethSpeed = Math.hypot(teethVelX, teethVelZ);
    this.lastArmStrikeSpeed = Math.max(armSpeedEstimate, horizTeethSpeed, teethDownSpeed);

    const bellyVelX = (_bellyPos.x - _prevBellyPos.x) * invDt;
    const bellyVelZ = (_bellyPos.z - _prevBellyPos.z) * invDt;
    const bellyDownSpeed = Math.max(0, (_prevBellyPos.y - _bellyPos.y) * invDt);
    const horizBellySpeed = Math.hypot(bellyVelX, bellyVelZ);

    const groundAtTeeth = this.terrain.getHeightAt(_teethPos.x, _teethPos.z);
    this.currentSoilType = this.terrain.getSoilTypeAt(_teethPos.x, _teethPos.z);

    let activeDig = 0;
    let dugVolumeThisStep = 0;
    this.digResistance = THREE.MathUtils.damp(this.digResistance, 0, 8, dt);

    // Active digging happens when curling bucket (Keruk), pulling stick (Tarik), or sweeping teeth horizontally.
    // Diagonal downward boom + curl/pull still cuts smoothly into soft brown ground; pure downward boom press lifts the machine.
    const isActivelyCutting =
      !isGrappleEquipped &&
      (this.valveBucket < -0.04 || this.valveStick < -0.04 || horizTeethSpeed > 0.20);
    const teethNearSoil = _teethPos.y <= groundAtTeeth + 0.25;
    let allowedTeethSink = -0.02;
    let allowedBellySink = -0.025;

    if (!isGrappleEquipped && teethNearSoil && isActivelyCutting && this.bucketLoadM3 < bucketCapacityM3) {
      const penetration = Math.max(0, groundAtTeeth - _teethPos.y);
      const worldBucketYaw = this.excYaw + this.excavator.swingAngle;
      const bucketFwdX = Math.sin(worldBucketYaw);
      const bucketFwdZ = Math.cos(worldBucketYaw);
      const bSpec = BUCKET_TYPES[this.equippedBucketType];
      const res = this.terrain.excavateAt(
        _teethPos.x,
        _teethPos.z,
        _teethPos.y - 0.50,
        1.45,
        bucketCapacityM3 - this.bucketLoadM3,
        bucketFwdX,
        bucketFwdZ,
        this.getDigCutPowerMult(),
        bSpec.halfWidthM,
        bSpec.halfLengthM,
        bSpec.toothGrooveScale,
      );

      if (res.volumeM3 > 0.0004) {
        dugVolumeThisStep = res.volumeM3;
        this.environment.syncGravelAt(_teethPos.x, _teethPos.z, 2.2, this.terrain);
        this.bucketLoadM3 = Math.min(bucketCapacityM3, this.bucketLoadM3 + res.volumeM3);
        this.totalExcavatedM3 += res.volumeM3;
        if (res.goldMinedM3 > 0) {
          this.goldOreMinedM3 += res.goldMinedM3;
        }
        // Bucket teeth wear proportionally with excavated volume, ground hardness, and bucket armor
        const rockWearMult = (1 + res.resistance * 2.5 + (res.goldMinedM3 > 0 ? 0.6 : 0)) * bSpec.wearMult;
        this.teethWearPct = Math.max(0, this.teethWearPct - res.volumeM3 * 0.24 * rockWearMult);
        this.digResistance = res.resistance;
        activeDig = THREE.MathUtils.clamp(penetration * 1.4 + horizTeethSpeed * 0.25, 0.25, 1.0);
        allowedTeethSink = 0.46;
        allowedBellySink = 0.22;

        // Spawn flying soil crumbs & pebbles while cutting
        if (Math.random() < 0.72) {
          this.terrain.spawnSoilParticle(
            _teethPos.x + (Math.random() - 0.5) * 0.65,
            groundAtTeeth + 0.12,
            _teethPos.z + (Math.random() - 0.5) * 0.65,
            (Math.random() - 0.5) * 1.8 - teethVelX * 0.25,
            0.9 + Math.random() * 1.4,
            (Math.random() - 0.5) * 1.8 - teethVelZ * 0.25,
            0,
            false,
          );
        }

        // Emit billowing dust clouds around bucket teeth & side-cutters while excavating
        const digRate = 28 + THREE.MathUtils.clamp(res.volumeM3 * 160 + horizTeethSpeed * 6, 0, 28);
        this.dustDigAccum += dt * digRate;
        const moisture = THREE.MathUtils.clamp(res.resistance * 2.2, 0.18, 0.88);
        while (this.dustDigAccum >= 1) {
          this.dustDigAccum -= 1;
          const anchorPick = Math.random();
          const src =
            anchorPick < 0.44
              ? _teethPos
              : anchorPick < 0.72
                ? _teethLeftPos
                : _teethRightPos;
          const baseGround = Math.max(this.terrain.getHeightAt(src.x, src.z), src.y);
          this.dustSystem.emitPuff(
            src.x + (Math.random() - 0.5) * 0.42,
            baseGround + 0.08 + Math.random() * 0.22,
            src.z + (Math.random() - 0.5) * 0.42,
            (Math.random() - 0.5) * 1.35 - teethVelX * 0.28,
            0.55 + Math.random() * 0.95,
            (Math.random() - 0.5) * 1.35 - teethVelZ * 0.28,
            0.42 + Math.random() * 0.28,
            1.25 + Math.random() * 0.75,
            1.05 + Math.random() * 0.75,
            0.42 + Math.random() * 0.16,
            moisture,
          );
        }
      }
    } else {
      this.dustDigAccum = Math.min(this.dustDigAccum, 0.5);
    }

    // 3-Pass Contact Resolution:
    // - Pure downward pressure (without active digging) jacks the excavator UP on its bucket fulcrum.
    // - During active digging or lateral movement, Jacobian keeps boom above hard limits without blocking scoop bite.
    const MAX_CHASSIS_JACK = 0.36;
    const canJackChassis =
      !isActivelyCutting &&
      (isPressingHardDown || (this.chassisJack > 0 && this.valveBoom <= 0.02)) &&
      this.chassisJack < MAX_CHASSIS_JACK;

    let touchedGround = false;
    this.excavator.boomPivot.getWorldPosition(_boomOrigin);
    for (let pass = 0; pass < 3; pass++) {
      this.contactMaxDepth = 0;
      this.contactWorstR = 3.0;
      this.contactWorstLeverJack = 7.0;

      this.measureGroundAnchor(this.excavator.bucketTeethAnchor, allowedTeethSink);
      this.measureGroundAnchor(this.excavator.bucketTeethLeftAnchor, allowedTeethSink);
      this.measureGroundAnchor(this.excavator.bucketTeethRightAnchor, allowedTeethSink);
      this.measureGroundAnchor(this.excavator.bucketBottomAnchor, allowedBellySink);
      this.measureGroundAnchor(this.excavator.bucketBottomLeftAnchor, allowedBellySink);
      this.measureGroundAnchor(this.excavator.bucketBottomRightAnchor, allowedBellySink);
      this.measureGroundAnchor(this.excavator.bucketBackAnchor, -0.025);
      this.measureGroundAnchor(this.excavator.bucketPivot, -0.03);
      this.measureGroundAnchor(this.excavator.stickMidAnchor, -0.05);
      this.measureGroundAnchor(this.excavator.stickUpperAnchor, -0.05);
      this.measureGroundAnchor(this.excavator.stickPivot, -0.06);
      this.measureGroundAnchor(this.excavator.boomMidAnchor, -0.06);
      this.measureGroundAnchor(this.excavator.boomLowerAnchor, -0.06);

      if (this.contactMaxDepth > 0.0004) {
        touchedGround = true;
        if (canJackChassis && this.chassisJack < MAX_CHASSIS_JACK) {
          const jackDelta = Math.min(
            MAX_CHASSIS_JACK - this.chassisJack,
            this.contactMaxDepth / this.contactWorstLeverJack,
          );
          this.chassisJack += jackDelta;
          this.applyChassisJackTransform();
          this.excavator.applyJointAngles(false);
          jointsDirty = true;
        } else {
          this.excavator.boomAngle = Math.max(
            -0.95,
            this.excavator.boomAngle - this.contactMaxDepth / this.contactWorstR,
          );
          this.excavator.applyJointAngles(false);
          jointsDirty = true;
        }
      } else {
        break;
      }
    }

    if (jointsDirty) {
      this.excavator.applyJointAngles(true);
    }

    // Refresh bucket contact points after clamping & check ground friction/impact dust
    this.excavator.bucketTeethAnchor.getWorldPosition(_teethPos);
    this.excavator.bucketTeethLeftAnchor.getWorldPosition(_teethLeftPos);
    this.excavator.bucketTeethRightAnchor.getWorldPosition(_teethRightPos);
    this.excavator.bucketBottomAnchor.getWorldPosition(_bellyPos);
    this.excavator.bucketBottomLeftAnchor.getWorldPosition(_bellyLeftPos);
    this.excavator.bucketBottomRightAnchor.getWorldPosition(_bellyRightPos);
    this.excavator.bucketBackAnchor.getWorldPosition(_backPos);
    this.excavator.bucketDumpAnchor.getWorldPosition(_dumpPos);

    const groundAfterContact = this.terrain.getHeightAt(_teethPos.x, _teethPos.z);
    const teethClearance = _teethPos.y - groundAfterContact;
    const bellyGround = this.terrain.getHeightAt(_bellyPos.x, _bellyPos.z);
    const bellyClearance = _bellyPos.y - bellyGround;
    const backGround = this.terrain.getHeightAt(_backPos.x, _backPos.z);
    const backClearance = _backPos.y - backGround;

    this.bucketOnGround =
      touchedGround || Math.min(teethClearance, Math.min(bellyClearance, backClearance)) <= 0.055;

    // Ground touchdown impact dust ring when bucket hits earth with momentum
    if (!this.prevBucketOnGround && this.bucketOnGround) {
      const impactSpeed = Math.max(teethDownSpeed, bellyDownSpeed);
      if (impactSpeed > 0.25) {
        const useTeeth = teethClearance <= bellyClearance;
        const ix = useTeeth ? _teethPos.x : _bellyPos.x;
        const iz = useTeeth ? _teethPos.z : _bellyPos.z;
        const iy = (useTeeth ? groundAfterContact : bellyGround) + 0.08;
        const burstCount = Math.min(12, Math.max(5, Math.round(impactSpeed * 4.5)));
        this.dustSystem.emitBurst(
          ix,
          iy,
          iz,
          burstCount,
          0.55,
          0,
          0.25,
          0,
          THREE.MathUtils.clamp(impactSpeed * 0.65, 0.7, 2.2),
          0.95,
          0.16,
          0.44,
        );
      }
    }

    // Continuous surface-friction dust when bucket teeth, belly, or back scrape/rub across terrain
    const teethScraping = teethClearance <= 0.20;
    const bellyScraping = bellyClearance <= 0.20 || backClearance <= 0.20;
    const scrapeSpeed = Math.max(
      teethScraping ? horizTeethSpeed : 0,
      bellyScraping ? horizBellySpeed : 0,
    );
    const isSlidingOnEarth =
      (teethScraping || bellyScraping || this.bucketOnGround) &&
      (scrapeSpeed > 0.14 ||
        (Math.min(teethClearance, bellyClearance) <= 0.14 &&
          (Math.abs(this.valveBucket) > 0.15 ||
            Math.abs(this.valveStick) > 0.15 ||
            Math.abs(this.valveSwing) > 0.08 ||
            Math.abs(this.valveDrive) > 0.08)));

    if (isSlidingOnEarth && dugVolumeThisStep <= 0.002) {
      const scrapeRate = THREE.MathUtils.clamp(9 + scrapeSpeed * 12, 9, 34);
      this.dustScrapeAccum += dt * scrapeRate;
      const moveVelX = bellyScraping && horizBellySpeed >= horizTeethSpeed ? bellyVelX : teethVelX;
      const moveVelZ = bellyScraping && horizBellySpeed >= horizTeethSpeed ? bellyVelZ : teethVelZ;

      while (this.dustScrapeAccum >= 1) {
        this.dustScrapeAccum -= 1;
        let contactAnchor = _bellyPos;
        if (teethScraping && (!bellyScraping || Math.random() < 0.5)) {
          const r = Math.random();
          contactAnchor = r < 0.4 ? _teethPos : r < 0.7 ? _teethLeftPos : _teethRightPos;
        } else if (backClearance < bellyClearance && Math.random() < 0.35) {
          contactAnchor = _backPos;
        } else {
          const r = Math.random();
          contactAnchor = r < 0.4 ? _bellyPos : r < 0.7 ? _bellyLeftPos : _bellyRightPos;
        }
        const surfY = this.terrain.getHeightAt(contactAnchor.x, contactAnchor.z);
        this.dustSystem.emitPuff(
          contactAnchor.x + (Math.random() - 0.5) * 0.45,
          Math.max(surfY, contactAnchor.y) + 0.06 + Math.random() * 0.14,
          contactAnchor.z + (Math.random() - 0.5) * 0.45,
          (Math.random() - 0.5) * 1.15 - moveVelX * 0.32,
          0.32 + Math.random() * 0.65,
          (Math.random() - 0.5) * 1.15 - moveVelZ * 0.32,
          0.36 + Math.random() * 0.24,
          1.05 + Math.random() * 0.65,
          0.90 + Math.random() * 0.65,
          0.34 + Math.random() * 0.14,
          0.14,
        );
      }
    } else {
      this.dustScrapeAccum = Math.min(this.dustScrapeAccum, 0.4);
    }

    this.prevBucketOnGround = this.bucketOnGround;

    const targetJackLoad =
      this.chassisJack > 0.01 && isPressingHardDown
        ? THREE.MathUtils.clamp(0.45 + this.chassisJack * 1.5, 0.45, 1.0)
        : this.chassisJack > 0.02
          ? 0.20
          : 0;
    this.jackingLoad = THREE.MathUtils.damp(this.jackingLoad, targetJackLoad, 8, dt);

    // Dumping occurs when bucket tilts open downward past spill threshold (-0.55 rad) or player holds Dump
    const spillOpen =
      !isGrappleEquipped &&
      (this.excavator.bucketAngle < -0.55 || (this.valveBucket > 0.25 && this.excavator.bucketAngle < -0.15));
    if (spillOpen && this.bucketLoadM3 > 0.005 && _dumpPos.y > groundAfterContact + 0.15) {
      const pourRate = 1.45 * dt * (this.excavator.bucketAngle < -0.8 ? 1.5 : 0.9);
      const spilled = Math.min(this.bucketLoadM3, pourRate);
      this.bucketLoadM3 -= spilled;
      this.dumpAccumulator += spilled;

      // Subtle dust wisps drifting from pouring soil
      if (Math.random() < 0.45) {
        this.dustSystem.emitPuff(
          _dumpPos.x + (Math.random() - 0.5) * 0.45,
          _dumpPos.y - 0.1,
          _dumpPos.z + (Math.random() - 0.5) * 0.45,
          (Math.random() - 0.5) * 0.6,
          -0.25 + Math.random() * 0.45,
          (Math.random() - 0.5) * 0.6,
          0.34,
          0.95,
          0.85,
          0.26,
          0.28,
        );
      }

      // Spawn physical falling soil clod particles carrying the poured volume
      if (this.dumpAccumulator >= 0.032 || this.bucketLoadM3 <= 0.005) {
        const chunkVol = this.dumpAccumulator;
        this.dumpAccumulator = 0;
        this.terrain.spawnSoilParticle(
          _dumpPos.x + (Math.random() - 0.5) * 0.35,
          _dumpPos.y,
          _dumpPos.z + (Math.random() - 0.5) * 0.35,
          (Math.random() - 0.5) * 0.85,
          -0.6 - Math.random() * 0.7,
          (Math.random() - 0.5) * 0.85,
          chunkVol,
          false,
        );
        // Extra crumbled earth & gravel flake for a dense visible pour stream
        this.terrain.spawnSoilParticle(
          _dumpPos.x + (Math.random() - 0.5) * 0.42,
          _dumpPos.y - 0.05,
          _dumpPos.z + (Math.random() - 0.5) * 0.42,
          (Math.random() - 0.5) * 1.05,
          -0.8 - Math.random() * 0.8,
          (Math.random() - 0.5) * 1.05,
          0,
          false,
        );
      }
    }

    // Update bucket visual dirt mound OR hydraulic log grapple & timber haul physics
    if (isGrappleEquipped) {
      this.bucketLoadM3 = 0;
      this.excavator.setDirtLoadRatio(0);
    } else {
      this.excavator.setDirtLoadRatio(bucketCapacityM3 > 0.01 ? this.bucketLoadM3 / bucketCapacityM3 : 0);
    }

    this.grappleAnimRatio = THREE.MathUtils.damp(this.grappleAnimRatio, this.grappleClosed ? 1 : 0, 12, dt);
    this.excavator.setGrappleCloseRatio(this.grappleAnimRatio, this.environment.timberLogging.isHoldingLog());
    this.excavator.grappleGrabAnchor.getWorldPosition(_grapplePos);
    this.refreshFleetBlockers();
    this.environment.timberLogging.update(
      dt,
      elapsedSec,
      this.terrain,
      _grapplePos,
      this.excYaw + this.excavator.swingAngle,
      _fleetBlockers,
      this.handleWoodImpact,
    );

    // Step falling particles, deposit directly into Dump Truck bed mound & Trommel Gold Wash
    const truckTargetM3 = this.getTruckTargetM3();
    this.terrain.updateParticles(
      dt,
      (pos, vol) => {
        const capacityLeft = Math.max(0, truckTargetM3 + 2.0 - this.truckLoadedM3);
        const acceptVol = Math.min(vol, capacityLeft);
        if (this.environment.catchFallingSoilInTruck(pos, acceptVol)) {
          if (acceptVol > 0) {
            this.truckLoadedM3 += acceptVol;
            this.contractTruckProgressM3 += acceptVol;
            this.dustSystem.emitBurst(pos.x, pos.y + 0.05, pos.z, 2, 0.28, 0, 0.22, 0, 0.72, 0.72, 0.22, 0.28);
          }
          return true;
        }
        if (this.environment.isInsideGoldTrommel(pos)) {
          this.environment.triggerGoldTrommelWash();
          if (vol > 0) {
            this.goldOreMinedM3 += vol * 0.40;
          }
          for (let s = 0; s < 4; s++) {
            this.dustSystem.emitWaterSplash(
              pos.x + (Math.random() - 0.5) * 0.65,
              pos.y + 0.14,
              pos.z + (Math.random() - 0.5) * 0.65,
              (Math.random() - 0.5) * 1.6,
              0.75 + Math.random() * 0.85,
              (Math.random() - 0.5) * 1.6,
              0.24,
              0.68,
              0.52,
              0.42,
            );
          }
          this.dustSystem.emitBurst(pos.x, pos.y + 0.1, pos.z, 3, 0.35, 0, 0.3, 0, 0.85, 0.85, 0.18, 0.2);
          return true;
        }
        return false;
      },
      (pos) => {
        this.dustSystem.emitBurst(pos.x, pos.y + 0.06, pos.z, 2, 0.35, 0, 0.3, 0, 0.8, 0.75, 0.25, 0.3);
      },
    );

    this.dustSystem.update(dt, (x, z) => this.terrain.getHeightAt(x, z));

    _prevTeethPos.copy(_teethPos);
    _prevBellyPos.copy(_bellyPos);

    // 4. Audio Synthesis Update (strengthens engine diesel bark & turbo load when lifting/carrying soil)
    const hydroLoad = Math.min(
      1,
      Math.max(
        Math.abs(this.valveSwing),
        Math.abs(this.valveStick),
        Math.abs(this.valveBoom),
        Math.abs(this.valveBucket),
        this.jackingLoad,
      ),
    );
    const liftEffort = Math.min(
      1,
      Math.max(0, this.valveBoom) * 1.05 +
        Math.abs(this.valveStick) * 0.6 +
        Math.abs(this.valveSwing) * 0.45 +
        Math.max(0, -this.valveBucket) * 0.45,
    );
    const soilWeightLoad = THREE.MathUtils.clamp(
      payloadRatio * (0.28 + liftEffort * 0.85) +
        Math.max(this.digResistance * 0.5, this.jackingLoad * 0.65),
      0,
      1,
    );

    // 4a. Diesel Exhaust Plume Emission from Muffler Stack (Starter Crank, Idle, Digging/Drive Load & Engine Wear)
    if (this.engineState !== 'off' && this.fuelLiters > 0.05) {
      this.excavator.exhaustTipAnchor.getWorldPosition(_exhaustTipPos);
      this.excavator.exhaustDirAnchor.getWorldPosition(_exhaustDir);
      _exhaustDir.sub(_exhaustTipPos).normalize();

      if (this.engineState === 'starting') {
        // Rhythmic black diesel chug puffs while starter cranks
        const crankPulse = Math.sin(elapsedSec * 28) > -0.15 ? 1.0 : 0.25;
        this.exhaustSmokeAccum += dt * (18 * crankPulse);
        while (this.exhaustSmokeAccum >= 1) {
          this.exhaustSmokeAccum -= 1;
          const ejectSpd = 1.85 + Math.random() * 0.85;
          this.dustSystem.emitSmokePuff(
            _exhaustTipPos.x + (Math.random() - 0.5) * 0.05,
            _exhaustTipPos.y + 0.03,
            _exhaustTipPos.z + (Math.random() - 0.5) * 0.05,
            _exhaustDir.x * ejectSpd + (Math.random() - 0.5) * 0.45,
            _exhaustDir.y * ejectSpd + 0.45 + Math.random() * 0.35,
            _exhaustDir.z * ejectSpd + (Math.random() - 0.5) * 0.45,
            0.18 + Math.random() * 0.06,
            0.88 + Math.random() * 0.35,
            1.25 + Math.random() * 0.45,
            0.62 + Math.random() * 0.16,
            0.92,
          );
        }
      } else {
        const exhaustLoad = THREE.MathUtils.clamp(
          hydroLoad * 0.52 +
            Math.abs(this.valveDrive) * 0.48 +
            this.digSoundIntensity * 0.55 +
            soilWeightLoad * 0.45 +
            this.startupFlare * 0.9,
          0,
          1,
        );
        const wearSoot = THREE.MathUtils.clamp((85 - this.engineWearPct) / 70, 0, 0.45);
        const soot = THREE.MathUtils.clamp(
          exhaustLoad * 0.72 + wearSoot + (this.startupFlare > 0.06 ? 0.32 : 0),
          0,
          1,
        );
        const smokeRate = 9 + exhaustLoad * 24;
        this.exhaustSmokeAccum += dt * smokeRate;

        while (this.exhaustSmokeAccum >= 1) {
          this.exhaustSmokeAccum -= 1;
          const ejectSpd = 1.55 + exhaustLoad * 2.15 + Math.random() * 0.45;
          const baseAlpha = 0.22 + exhaustLoad * 0.36 + wearSoot * 0.16;
          this.dustSystem.emitSmokePuff(
            _exhaustTipPos.x + (Math.random() - 0.5) * 0.04,
            _exhaustTipPos.y + 0.02,
            _exhaustTipPos.z + (Math.random() - 0.5) * 0.04,
            _exhaustDir.x * ejectSpd + (Math.random() - 0.5) * (0.28 + exhaustLoad * 0.22),
            _exhaustDir.y * ejectSpd + 0.35 + exhaustLoad * 0.35,
            _exhaustDir.z * ejectSpd + (Math.random() - 0.5) * (0.28 + exhaustLoad * 0.22),
            0.15 + exhaustLoad * 0.08,
            0.78 + exhaustLoad * 0.55 + Math.random() * 0.28,
            1.10 + exhaustLoad * 0.45 + Math.random() * 0.35,
            Math.min(0.78, baseAlpha),
            soot,
          );
        }
      }
    } else {
      this.exhaustSmokeAccum = 0;
    }

    // Engine compartment overheat smoke & hydraulic oil leak drips when excavator components are damaged
    if (this.engineState === 'running' && this.engineWearPct < 78) {
      const severity = THREE.MathUtils.clamp((78 - this.engineWearPct) / 60, 0.15, 1.0);
      this.overheatSmokeAccum += dt * (4 + severity * 14);
      this.excavator.engineSmokeAnchor.getWorldPosition(_smokePos);
      while (this.overheatSmokeAccum >= 1) {
        this.overheatSmokeAccum -= 1;
        this.dustSystem.emitSmokePuff(
          _smokePos.x + (Math.random() - 0.5) * 0.32,
          _smokePos.y + 0.05,
          _smokePos.z + (Math.random() - 0.5) * 0.32,
          (Math.random() - 0.5) * 0.35,
          0.75 + severity * 0.75 + Math.random() * 0.35,
          (Math.random() - 0.5) * 0.35,
          0.22 + severity * 0.14,
          0.9 + Math.random() * 0.4,
          1.25 + severity * 0.45,
          0.32 + severity * 0.38,
          0.75 + severity * 0.25,
        );
      }
    } else {
      this.overheatSmokeAccum = 0;
    }

    if (this.hydraulicWearPct < 75 && this.engineState === 'running') {
      const leakSev = THREE.MathUtils.clamp((75 - this.hydraulicWearPct) / 55, 0.1, 1);
      this.hydraulicLeakAccum += dt * (2 + leakSev * 6);
      this.excavator.hydraulicLeakAnchor.getWorldPosition(_leakPos);
      while (this.hydraulicLeakAccum >= 1) {
        this.hydraulicLeakAccum -= 1;
        this.dustSystem.emitPuff(
          _leakPos.x + (Math.random() - 0.5) * 0.18,
          _leakPos.y,
          _leakPos.z + (Math.random() - 0.5) * 0.18,
          (Math.random() - 0.5) * 0.22,
          -0.45 - Math.random() * 0.35,
          (Math.random() - 0.5) * 0.22,
          0.09,
          0.22,
          0.55,
          0.42,
          0.85,
        );
      }
    } else {
      this.hydraulicLeakAccum = 0;
    }

    this.digSoundIntensity = THREE.MathUtils.damp(this.digSoundIntensity, activeDig, 12, dt);
    if (this.vehicleControlMode === 'excavator') {
      this.audio.update(
        dt,
        Math.min(1, hydroLoad + this.startupFlare * 0.55),
        this.valveDrive,
        this.digSoundIntensity,
        this.valveDrive < -0.15,
        soilWeightLoad,
        this.engineState,
      );
    } else {
      const maxTruckSpd = this.getTruckMaxSpeed();
      const truckSpeedNorm = THREE.MathUtils.clamp(Math.abs(this.truckSpeed) / maxTruckSpd, 0, 1);
      const bedHydEffort =
        this.truckBedTilt > 0.05 && this.truckBedTilt < 0.65 ? 0.55 : 0;
      this.audio.update(
        dt,
        Math.max(truckSpeedNorm * 0.65, bedHydEffort),
        this.truckSpeed / maxTruckSpd,
        0,
        this.truckSpeed < -0.35,
        THREE.MathUtils.clamp(this.truckLoadedM3 / truckTargetM3, 0, 1) * 0.75,
        this.fuelLiters > 0 ? 'running' : 'off',
      );
    }
  }

  private stepDumpTruck(dt: number, elapsedSec: number): void {
    const prevX = this.truckX;
    const prevZ = this.truckZ;
    let targetSpeed = 0;
    let targetSteer = 0;
    let targetBedTilt = this.truckBedTilt;
    let isBraking = false;
    const truckTargetM3 = this.getTruckTargetM3();
    const truckMaxSpeed = this.getTruckMaxSpeed();

    if (this.ambulanceRescue.isActive()) {
      targetSpeed = 0;
      targetSteer = 0;
      isBraking = true;
      this.truckSpeed = THREE.MathUtils.damp(this.truckSpeed, 0, 10, dt);
      this.environment.dumpTruck.updateVisuals(dt, this.truckSpeed, this.truckSteer, this.truckBedTilt, true, elapsedSec);
      return;
    }

    if (this.vehicleControlMode === 'truck') {
      this.truckHaulState = 'manual';
      const canDriveFuel = this.fuelLiters > 0.05;
      const driveCmd = canDriveFuel
        ? THREE.MathUtils.clamp(this.keyboardInput.drive + this.virtualInput.drive, -1, 1)
        : 0;
      const steerCmd = THREE.MathUtils.clamp(
        this.keyboardInput.steer + this.virtualInput.steer,
        -1,
        1,
      );
      const bedCmd = canDriveFuel
        ? THREE.MathUtils.clamp(
            (this.keyboardInput.bucket > 0.1 || this.keyboardInput.boom > 0.1 ? 1 : 0) -
              (this.keyboardInput.boom < -0.1 || this.keyboardInput.bucket < -0.1 ? 1 : 0) +
              this.truckManualBedInput,
            -1,
            1,
          )
        : 0;

      targetSpeed = driveCmd > 0 ? driveCmd * truckMaxSpeed : driveCmd * (truckMaxSpeed * 0.52);
      targetSteer = steerCmd * 0.44;
      isBraking =
        !canDriveFuel ||
        Math.abs(driveCmd) < 0.08 ||
        (Math.sign(driveCmd) !== Math.sign(this.truckSpeed) && Math.abs(this.truckSpeed) > 0.5);
      targetBedTilt = THREE.MathUtils.clamp(this.truckBedTilt + bedCmd * 0.55 * dt, 0, 0.72);
    } else if (this.truckHaulState === 'loading') {
      targetBedTilt = 0;
      isBraking = true;
      if (this.truckLoadedM3 >= truckTargetM3 - 0.05) {
        this.truckHaulState = 'full_ready';
        this.truckFullTimer = 1.8;
      }
    } else if (this.truckHaulState === 'full_ready') {
      targetBedTilt = 0;
      isBraking = true;
      this.truckFullTimer -= dt;
      if (this.truckFullTimer <= 0) {
        this.truckHaulState = 'hauling_out';
        this.truckWaypointIdx = 0;
      }
    } else if (this.truckHaulState === 'hauling_out') {
      targetBedTilt = 0;
      const wp = TRUCK_HAUL_WAYPOINTS[this.truckWaypointIdx];
      const dx = wp[0] - this.truckX;
      const dz = wp[1] - this.truckZ;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.2) {
        if (this.truckWaypointIdx < TRUCK_HAUL_WAYPOINTS.length - 1) {
          this.truckWaypointIdx++;
        } else {
          this.truckHaulState = 'tipping';
          this.truckSpeed = 0;
          isBraking = true;
        }
      }
      if (this.truckHaulState === 'hauling_out') {
        const desiredYaw = Math.atan2(dx, dz);
        let diff = desiredYaw - this.truckYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        targetSteer = THREE.MathUtils.clamp(diff * 1.4, -0.45, 0.45);
        targetSpeed = dist < 4.5 ? 3.2 : 6.4;
      }
    } else if (this.truckHaulState === 'tipping') {
      isBraking = true;
      targetSpeed = 0;
      targetSteer = 0;
      if (this.truckLoadedM3 > 0.04) {
        targetBedTilt = 0.68;
      } else {
        targetBedTilt = 0;
        if (this.truckBedTilt < 0.04) {
          this.truckBedTilt = 0;
          this.truckHaulState = 'returning';
          this.truckWaypointIdx = 0;
        }
      }
    } else if (this.truckHaulState === 'returning') {
      targetBedTilt = 0;
      const wp = TRUCK_RETURN_WAYPOINTS[this.truckWaypointIdx];
      const dx = wp[0] - this.truckX;
      const dz = wp[1] - this.truckZ;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.0) {
        if (this.truckWaypointIdx < TRUCK_RETURN_WAYPOINTS.length - 1) {
          this.truckWaypointIdx++;
        } else {
          const parkYaw = Math.PI * 0.18;
          let parkDiff = parkYaw - this.truckYaw;
          while (parkDiff > Math.PI) parkDiff -= Math.PI * 2;
          while (parkDiff < -Math.PI) parkDiff += Math.PI * 2;
          this.truckYaw += THREE.MathUtils.clamp(parkDiff, -2.0 * dt, 2.0 * dt);
          this.truckSpeed = THREE.MathUtils.damp(this.truckSpeed, 0, 10, dt);
          isBraking = true;
          if (Math.abs(parkDiff) < 0.04) {
            this.truckYaw = parkYaw;
            this.truckHaulState = 'loading';
          }
        }
      }
      if (this.truckHaulState === 'returning' && dist >= 1.5) {
        const desiredYaw = Math.atan2(dx, dz);
        let diff = desiredYaw - this.truckYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        targetSteer = THREE.MathUtils.clamp(diff * 1.4, -0.45, 0.45);
        targetSpeed = dist < 4.5 ? 3.2 : 6.8;
      }
    }

    // Forward yield check for automated Dump Truck hauling/returning so it brakes cleanly instead of ramming
    if (this.truckHaulState === 'hauling_out' || this.truckHaulState === 'returning') {
      setObb2D(_truckProbeObb, this.truckX, this.truckZ, this.truckYaw, 1.70, 3.8, 9.6);
      setObb2D(_excChassisObb, this.excX, this.excZ, this.excYaw, 1.66, -2.35, 2.35);
      setObb2D(
        _excTurretObb,
        this.excX,
        this.excZ,
        this.excYaw + this.excavator.swingAngle,
        1.46,
        -2.72,
        1.58,
      );
      let autoBlocked =
        solveObbOverlap2D(_truckProbeObb, _excChassisObb, _mtv) ||
        solveObbOverlap2D(_truckProbeObb, _excTurretObb, _mtv) ||
        solveObbOverlap2D(_truckProbeObb, _officeObb, _mtv);

      if (!autoBlocked) {
        this.populateArmWorldPoints();
        for (let i = 0; i < _armPoints.length; i++) {
          if (pointHitsObb3D(_armPoints[i], _truckProbeObb, this.truckY, 3.4, 0.25)) {
            autoBlocked = true;
            break;
          }
        }
      }
      if (!autoBlocked) {
        const fleetColliders = this.environment.getFleetColliders();
        for (let i = 0; i < fleetColliders.length; i++) {
          const fc = fleetColliders[i];
          setObb2D(_vehObb, fc.x, fc.z, fc.yaw, fc.halfW, fc.minL, fc.maxL);
          if (solveObbOverlap2D(_truckProbeObb, _vehObb, _mtv)) {
            autoBlocked = true;
            break;
          }
        }
      }
      if (!autoBlocked) {
        const buildings = this.environment.getStaticBuildingColliders();
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (b.maxY < 0.4) continue;
          setObb2D(_vehObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
          if (solveObbOverlap2D(_truckProbeObb, _vehObb, _mtv)) {
            autoBlocked = true;
            break;
          }
        }
      }
      if (!autoBlocked) {
        const boulders = this.environment.boulderObstacles;
        for (let i = 0; i < boulders.length; i++) {
          const bo = boulders[i];
          setObb2D(_vehObb, bo.x, bo.z, 0, bo.radius * 0.88, -bo.radius * 0.88, bo.radius * 0.88);
          if (solveObbOverlap2D(_truckProbeObb, _vehObb, _mtv)) {
            autoBlocked = true;
            break;
          }
        }
      }
      if (!autoBlocked) {
        const trees = this.environment.getPlayableTreeObstacles();
        for (let i = 0; i < trees.length; i++) {
          const tr = trees[i];
          setObb2D(_vehObb, tr.x, tr.z, 0, tr.radius, -tr.radius, tr.radius);
          if (solveObbOverlap2D(_truckProbeObb, _vehObb, _mtv)) {
            autoBlocked = true;
            break;
          }
        }
      }
      if (autoBlocked) {
        targetSpeed = 0;
        isBraking = true;
      }
    }

    const truckOnBridge = isOnHighwayBridge(this.truckX, this.truckZ);
    const truckInRiver =
      !truckOnBridge &&
      isOnRiverCorridor(this.truckX, this.truckZ, -0.1) &&
      this.truckY < getRiverSurfaceY(this.truckX) - 0.12;
    if (truckInRiver) {
      targetSpeed *= 0.72;
    }

    // Smooth acceleration, steering, and hydraulic bed tilt
    this.truckSpeed = THREE.MathUtils.damp(this.truckSpeed, targetSpeed, isBraking ? 7.5 : 3.8, dt);
    this.truckSteer = THREE.MathUtils.damp(this.truckSteer, targetSteer, 8.5, dt);
    this.truckBedTilt = THREE.MathUtils.damp(this.truckBedTilt, targetBedTilt, 3.2, dt);

    // Bicycle-model steering locomotion + solid OBB & obstacle collision against Excavator, Site Office, Fleet & Map Props
    const prevTruckYaw = this.truckYaw;
    const prevTruckSpeed = Math.abs(this.truckSpeed);
    const wasArmHitTruck = this.hasArmHitDumpTruck();
    let truckHitKind: ObstacleHitKind | null = null;

    if (Math.abs(this.truckSpeed) > 0.015) {
      const turnRate = (this.truckSpeed / 4.6) * Math.tan(this.truckSteer);
      this.truckYaw += turnRate * dt;
      let candTruckX = THREE.MathUtils.clamp(this.truckX + Math.sin(this.truckYaw) * this.truckSpeed * dt, -112, 112);
      let candTruckZ = THREE.MathUtils.clamp(this.truckZ + Math.cos(this.truckYaw) * this.truckSpeed * dt, -112, 112);

      // Block truck from driving up sheer cliff embankments (except bridge decks)
      if (!truckOnBridge && !isOnHighwayBridge(candTruckX, candTruckZ)) {
        const lookDir = Math.sign(this.truckSpeed);
        const lookX = THREE.MathUtils.clamp(candTruckX + Math.sin(this.truckYaw) * lookDir * 2.2, -112, 112);
        const lookZ = THREE.MathUtils.clamp(candTruckZ + Math.cos(this.truckYaw) * lookDir * 2.2, -112, 112);
        const hCurr = this.terrain.getDriveableSurfaceY(prevX, prevZ);
        const hLook = this.terrain.getDriveableSurfaceY(lookX, lookZ);
        const riseRun = (hLook - hCurr) / Math.max(0.5, Math.hypot(lookX - prevX, lookZ - prevZ));
        if (riseRun > 0.72) {
          candTruckX = prevX;
          candTruckZ = prevZ;
          this.truckSpeed = 0;
          truckHitKind = 'boulder';
        }
      }

      this.truckX = candTruckX;
      this.truckZ = candTruckZ;

      setObb2D(_excChassisObb, this.excX, this.excZ, this.excYaw, 1.66, -2.35, 2.35);
      setObb2D(
        _excTurretObb,
        this.excX,
        this.excZ,
        this.excYaw + this.excavator.swingAngle,
        1.46,
        -2.72,
        1.58,
      );
      const fleetColliders = this.environment.getFleetColliders();
      const highwayTrucks = this.environment.getHighwayTruckColliders();
      const buildings = this.environment.getStaticBuildingColliders();
      const boulders = this.environment.boulderObstacles;
      const palms = this.environment.getStandingPalmObstacles();
      const fallenPalms = this.environment.palmPlantation.getFallenTrunkObstacles();
      const trees = this.environment.getPlayableTreeObstacles();
      const drums = this.environment.getFuelDrumCenters();
      const poles = this.environment.getStaticPoleObstacles();
      const travelX = Math.sin(this.truckYaw) * Math.sign(this.truckSpeed || 1);
      const travelZ = Math.cos(this.truckYaw) * Math.sign(this.truckSpeed || 1);

      const solveTruckVsVeh = (kind: ObstacleHitKind): void => {
        setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.58, -4.12, 4.40);
        if (solveObbOverlap2D(_truckObb, _vehObb, _mtv)) {
          this.truckX += _mtv.x;
          this.truckZ += _mtv.z;
          this.truckSpeed = _mtv.x * travelX + _mtv.z * travelZ < -0.001 ? 0 : this.truckSpeed * 0.65;
          truckHitKind = truckHitKind ?? kind;
        }
      };

      for (let pass = 0; pass < 3; pass++) {
        setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.58, -4.12, 4.40);
        if (solveObbOverlap2D(_truckObb, _excChassisObb, _mtv)) {
          this.truckX += _mtv.x;
          this.truckZ += _mtv.z;
          this.truckSpeed = _mtv.x * travelX + _mtv.z * travelZ < -0.001 ? 0 : this.truckSpeed * 0.65;
          truckHitKind = 'vehicle';
        }
        setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.58, -4.12, 4.40);
        if (solveObbOverlap2D(_truckObb, _excTurretObb, _mtv)) {
          this.truckX += _mtv.x;
          this.truckZ += _mtv.z;
          this.truckSpeed = _mtv.x * travelX + _mtv.z * travelZ < -0.001 ? 0 : this.truckSpeed * 0.65;
          truckHitKind = 'vehicle';
        }
        setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.58, -4.12, 4.40);
        if (solveObbOverlap2D(_truckObb, _officeObb, _mtv)) {
          this.truckX += _mtv.x;
          this.truckZ += _mtv.z;
          this.truckSpeed = _mtv.x * travelX + _mtv.z * travelZ < -0.001 ? 0 : this.truckSpeed * 0.65;
          truckHitKind = truckHitKind ?? 'building';
        }
        for (let i = 0; i < fleetColliders.length; i++) {
          const fc = fleetColliders[i];
          setObb2D(_vehObb, fc.x, fc.z, fc.yaw, fc.halfW, fc.minL, fc.maxL);
          solveTruckVsVeh('vehicle');
        }
        for (let i = 0; i < highwayTrucks.length; i++) {
          const ht = highwayTrucks[i];
          setObb2D(_vehObb, ht.x, ht.z, ht.yaw, ht.halfW, ht.minL, ht.maxL);
          solveTruckVsVeh('vehicle');
        }
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (b.maxY < 0.4) continue;
          setObb2D(_vehObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
          solveTruckVsVeh('building');
        }
        for (let i = 0; i < boulders.length; i++) {
          const bo = boulders[i];
          const r = bo.radius * 0.88;
          setObb2D(_vehObb, bo.x, bo.z, 0, r, -r, r);
          solveTruckVsVeh('boulder');
        }
        for (let i = 0; i < palms.length; i++) {
          const p = palms[i];
          const r = p.radius * 0.92;
          setObb2D(_vehObb, p.x, p.z, 0, r, -r, r);
          solveTruckVsVeh('palm');
        }
        for (let i = 0; i < fallenPalms.length; i++) {
          const fp = fallenPalms[i];
          const r = fp.radius * 0.88;
          setObb2D(_vehObb, fp.x, fp.z, 0, r, -r, r);
          solveTruckVsVeh('palm');
        }
        for (let i = 0; i < trees.length; i++) {
          const tr = trees[i];
          const r = tr.radius * 0.92;
          setObb2D(_vehObb, tr.x, tr.z, 0, r, -r, r);
          solveTruckVsVeh('palm');
        }
        for (let i = 0; i < drums.length; i++) {
          const d = drums[i];
          setObb2D(_vehObb, d.x, d.z, 0, 0.44, -0.44, 0.44);
          solveTruckVsVeh('drum');
        }
        for (let i = 0; i < poles.length; i++) {
          const sp = poles[i];
          const r = sp.radius * 0.92;
          setObb2D(_vehObb, sp.x, sp.z, 0, r, -r, r);
          solveTruckVsVeh('building');
        }
      }

      // Hard anti-tunneling safety check: revert if wedged and still intersecting any solid obstacle
      setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.50, -4.04, 4.32);
      let stillOverlapped =
        solveObbOverlap2D(_truckObb, _excChassisObb, _mtv) ||
        solveObbOverlap2D(_truckObb, _excTurretObb, _mtv) ||
        solveObbOverlap2D(_truckObb, _officeObb, _mtv);
      if (!stillOverlapped) {
        for (let i = 0; i < fleetColliders.length; i++) {
          const fc = fleetColliders[i];
          setObb2D(_vehObb, fc.x, fc.z, fc.yaw, fc.halfW, fc.minL, fc.maxL);
          if (solveObbOverlap2D(_truckObb, _vehObb, _mtv)) {
            stillOverlapped = true;
            break;
          }
        }
      }
      if (!stillOverlapped) {
        for (let i = 0; i < highwayTrucks.length; i++) {
          const ht = highwayTrucks[i];
          setObb2D(_vehObb, ht.x, ht.z, ht.yaw, ht.halfW, ht.minL, ht.maxL);
          if (solveObbOverlap2D(_truckObb, _vehObb, _mtv)) {
            stillOverlapped = true;
            break;
          }
        }
      }
      if (!stillOverlapped) {
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (b.maxY < 0.4) continue;
          setObb2D(_vehObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
          if (solveObbOverlap2D(_truckObb, _vehObb, _mtv)) {
            stillOverlapped = true;
            break;
          }
        }
      }
      if (!stillOverlapped) {
        for (let i = 0; i < boulders.length; i++) {
          const bo = boulders[i];
          const r = bo.radius * 0.84;
          setObb2D(_vehObb, bo.x, bo.z, 0, r, -r, r);
          if (solveObbOverlap2D(_truckObb, _vehObb, _mtv)) {
            stillOverlapped = true;
            break;
          }
        }
      }
      if (!stillOverlapped) {
        for (let i = 0; i < trees.length; i++) {
          const tr = trees[i];
          const r = tr.radius * 0.86;
          setObb2D(_vehObb, tr.x, tr.z, 0, r, -r, r);
          if (solveObbOverlap2D(_truckObb, _vehObb, _mtv)) {
            stillOverlapped = true;
            break;
          }
        }
      }
      if (stillOverlapped) {
        this.truckX = prevX;
        this.truckZ = prevZ;
        this.truckYaw = prevTruckYaw;
        this.truckSpeed = 0;
      }
    }

    // Terrain conformance (4 corner wheel sampling, bridge-deck aware)
    const sinY = Math.sin(this.truckYaw);
    const cosY = Math.cos(this.truckYaw);
    _truckFwd.set(sinY, 0, cosY);
    _truckRight.set(cosY, 0, -sinY);
    const hl = 2.6;
    const hw = 1.2;
    const hF = this.terrain.getDriveableSurfaceY(this.truckX + _truckFwd.x * hl, this.truckZ + _truckFwd.z * hl);
    const hB = this.terrain.getDriveableSurfaceY(this.truckX - _truckFwd.x * hl, this.truckZ - _truckFwd.z * hl);
    const hL = this.terrain.getDriveableSurfaceY(this.truckX + _truckRight.x * hw, this.truckZ + _truckRight.z * hw);
    const hR = this.terrain.getDriveableSurfaceY(this.truckX - _truckRight.x * hw, this.truckZ - _truckRight.z * hw);
    const hC = this.terrain.getDriveableSurfaceY(this.truckX, this.truckZ);

    const targetY = Math.max(hC, (hF + hB + hL + hR) * 0.25);
    this.truckY = THREE.MathUtils.damp(this.truckY, targetY, 12, dt);
    this.truckPitch = THREE.MathUtils.damp(
      this.truckPitch,
      THREE.MathUtils.clamp(Math.atan2(hB - hF, hl * 2), -0.38, 0.38),
      10,
      dt,
    );
    this.truckRoll = THREE.MathUtils.damp(
      this.truckRoll,
      THREE.MathUtils.clamp(Math.atan2(hR - hL, hw * 2), -0.38, 0.38),
      10,
      dt,
    );

    this.environment.dumpTruckGroup.position.set(this.truckX, this.truckY, this.truckZ);
    this.environment.dumpTruckGroup.rotation.set(this.truckPitch, this.truckYaw, this.truckRoll);

    // Block Dump Truck from driving into excavator's lowered boom, stick, or bucket
    if (prevTruckSpeed > 0.04 && !wasArmHitTruck && this.hasArmHitDumpTruck()) {
      this.truckX = prevX;
      this.truckZ = prevZ;
      this.truckYaw = prevTruckYaw;
      this.truckSpeed = 0;
      this.environment.dumpTruckGroup.position.set(this.truckX, this.truckY, this.truckZ);
      this.environment.dumpTruckGroup.rotation.set(this.truckPitch, this.truckYaw, this.truckRoll);
      truckHitKind = 'vehicle';
    }

    if (truckHitKind && prevTruckSpeed >= 0.32) {
      if (truckHitKind === 'vehicle') {
        const hitSev = THREE.MathUtils.clamp(prevTruckSpeed * 0.36, 0.55, 1.35);
        this.environment.applyDamageToHitVehicle(
          _colPos.set(this.truckX, this.truckY + 1.1, this.truckZ),
          3.6,
          hitSev,
        );
      }
      if (this.vehicleControlMode === 'truck') {
        this.applyCollisionDamage(truckHitKind, prevTruckSpeed * 0.72, this.truckX, this.truckY + 1.1, this.truckZ);
      } else if (this.collisionSoundCooldown <= 0) {
        this.collisionSoundCooldown = 0.32;
        this.audio.triggerImpactSound(THREE.MathUtils.clamp(prevTruckSpeed * 0.2, 0.45, 0.95), 'metal');
        this.dustSystem.emitBurst(this.truckX, this.truckY + 0.9, this.truckZ, 5, 0.5, 0.1, 0.4, 0.15, 1.0, 0.85, 0.2, 0.25);
      }
    }

    // Pour dirt out the tailgate whenever bed tilts up with payload inside
    if (this.truckBedTilt > 0.34 && this.truckLoadedM3 > 0.02) {
      const pourRate = 3.2 * dt * THREE.MathUtils.clamp((this.truckBedTilt - 0.32) / 0.35, 0.3, 1.4);
      const poured = Math.min(this.truckLoadedM3, pourRate);
      this.truckLoadedM3 -= poured;
      this.truckTipAccum += poured;
      this.environment.setTruckFillRatio(this.truckLoadedM3 / truckTargetM3);

      this.environment.dumpTruck.getDumpTailWorldPos(_dumpPos);
      if (Math.random() < 0.65) {
        this.dustSystem.emitPuff(
          _dumpPos.x + (Math.random() - 0.5) * 1.1,
          _dumpPos.y - 0.15,
          _dumpPos.z + (Math.random() - 0.5) * 1.1,
          (Math.random() - 0.5) * 1.2 - _truckFwd.x * 0.6,
          0.25 + Math.random() * 0.55,
          (Math.random() - 0.5) * 1.2 - _truckFwd.z * 0.6,
          0.55,
          1.45,
          1.25,
          0.35,
          0.3,
        );
      }

      if (this.truckTipAccum >= 0.18 || this.truckLoadedM3 <= 0.02) {
        const chunkVol = this.truckTipAccum;
        this.truckTipAccum = 0;
        this.terrain.spawnSoilParticle(
          _dumpPos.x + (Math.random() - 0.5) * 0.9,
          _dumpPos.y,
          _dumpPos.z + (Math.random() - 0.5) * 0.9,
          -_truckFwd.x * 1.2 + (Math.random() - 0.5) * 1.1,
          -0.8 - Math.random() * 0.6,
          -_truckFwd.z * 1.2 + (Math.random() - 0.5) * 1.1,
          chunkVol,
          false,
        );
      }

      if (this.truckLoadedM3 <= 0.02) {
        this.truckLoadedM3 = 0;
        this.truckDeliveredLoads++;
        this.environment.setTruckFillRatio(0);
      }
    }

    // Tire water splash when wading stream, OR dust puffs when driving on dirt haul roads
    if (truckInRiver && Math.abs(this.truckSpeed) > 0.75) {
      this.truckSplashAccum += dt * Math.abs(this.truckSpeed) * 3.8;
      const waterY = getRiverSurfaceY(this.truckX) + 0.05;
      while (this.truckSplashAccum >= 1) {
        this.truckSplashAccum -= 1;
        const side = Math.random() < 0.5 ? -1.15 : 1.15;
        const tx = this.truckX - _truckFwd.x * 2.0 + _truckRight.x * side;
        const tz = this.truckZ - _truckFwd.z * 2.0 + _truckRight.z * side;
        this.dustSystem.emitWaterSplash(
          tx,
          waterY,
          tz,
          (Math.random() - 0.5) * 1.4,
          0.95 + Math.random() * 0.85,
          (Math.random() - 0.5) * 1.4,
          0.26,
          0.72,
          0.55,
          0.42,
        );
      }
      this.truckDustAccum = 0;
    } else if (Math.abs(this.truckSpeed) > 1.8) {
      this.truckSplashAccum = 0;
      this.truckDustAccum += dt * Math.abs(this.truckSpeed) * 2.2;
      while (this.truckDustAccum >= 1) {
        this.truckDustAccum -= 1;
        const side = Math.random() < 0.5 ? -1.15 : 1.15;
        const tx = this.truckX - _truckFwd.x * 2.2 + _truckRight.x * side;
        const tz = this.truckZ - _truckFwd.z * 2.2 + _truckRight.z * side;
        const ty = this.terrain.getDriveableSurfaceY(tx, tz) + 0.14;
        this.dustSystem.emitPuff(
          tx,
          ty,
          tz,
          (Math.random() - 0.5) * 0.8,
          0.35 + Math.random() * 0.45,
          (Math.random() - 0.5) * 0.8,
          0.42,
          1.15,
          1.1,
          0.26,
          0.16,
        );
      }
    }

    this.environment.dumpTruck.updateVisuals(
      dt,
      this.truckSpeed,
      this.truckSteer,
      this.truckBedTilt,
      isBraking,
      elapsedSec,
    );

    if (this.vehicleControlMode === 'truck' && (this.cameraMode === 'chase' || this.cameraMode === 'orbit')) {
      const dx = this.truckX - prevX;
      const dz = this.truckZ - prevZ;
      this.controls.target.x += dx;
      this.controls.target.z += dz;
      this.camera.position.x += dx;
      this.camera.position.z += dz;
    }
  }

  private updateCamera(dt: number): void {
    if (this.ambulanceRescue.isActive()) {
      this.camera.up.set(0, 1, 0);
      this.ambulanceRescue.getCameraFraming(this.terrain, _ambCamPos, _ambCamLook);
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _ambCamPos.x, 4.2, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _ambCamPos.y, 4.2, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _ambCamPos.z, 4.2, dt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _ambCamLook.x, 5.2, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _ambCamLook.y, 5.2, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _ambCamLook.z, 5.2, dt);
      this.camera.lookAt(this.controls.target);
      return;
    }

    const isTruckCam = this.vehicleControlMode === 'truck';

    if (this.cameraMode === 'cab') {
      this.cabLookYawSmooth = THREE.MathUtils.damp(this.cabLookYawSmooth, this.cabLookYaw, 14, dt);
      this.cabLookPitchSmooth = THREE.MathUtils.damp(this.cabLookPitchSmooth, this.cabLookPitch, 14, dt);
      this.cabZoomSmooth = THREE.MathUtils.damp(this.cabZoomSmooth, this.cabZoomOffset, 12, dt);
      this.applyCameraFov();

      if (isTruckCam) {
        this.environment.dumpTruck.cabCamAnchor.getWorldPosition(_camTargetPos);
        this.environment.dumpTruckGroup.getWorldQuaternion(_truckQuat);
        const cosP = Math.cos(this.cabLookPitchSmooth);
        _cabLookDir
          .set(
            Math.sin(this.cabLookYawSmooth) * cosP,
            Math.sin(this.cabLookPitchSmooth) - 0.08,
            Math.cos(this.cabLookYawSmooth) * cosP,
          )
          .applyQuaternion(_truckQuat);
        _cabUpVec.set(0, 1, 0).applyQuaternion(_truckQuat);
        this.camera.up.copy(_cabUpVec);
        this.camera.position.copy(_camTargetPos);
        _camLookTarget.copy(_camTargetPos).addScaledVector(_cabLookDir, 8.0);
        this.camera.lookAt(_camLookTarget);
        return;
      }

      this.excavator.cabCamAnchor.getWorldPosition(_camTargetPos);
      this.excavator.turret.getWorldQuaternion(_turretQuat);

      // Subtle natural head lean inside the cab when peeking sideways or zooming forward
      _cabHeadOffset.set(
        Math.sin(this.cabLookYawSmooth) * 0.09,
        0,
        Math.max(0, -this.cabZoomSmooth * 0.012) + Math.abs(Math.sin(this.cabLookYawSmooth)) * 0.04,
      );
      _cabHeadOffset.applyQuaternion(_turretQuat);
      _camTargetPos.add(_cabHeadOffset);

      // Gentle bucket-following pitch ONLY when looking near center; user head movement takes priority
      this.excavator.bucketDumpAnchor.getWorldPosition(_camLookTarget);
      const horizDist = Math.max(
        2.5,
        Math.hypot(_camLookTarget.x - _camTargetPos.x, _camLookTarget.z - _camTargetPos.z),
      );
      const bucketPitch = THREE.MathUtils.clamp(
        Math.atan2(_camLookTarget.y - _camTargetPos.y, horizDist),
        -0.42,
        -0.14,
      );
      const centerWeight = THREE.MathUtils.clamp(
        1 - Math.hypot(this.cabLookYawSmooth, this.cabLookPitchSmooth) * 1.4,
        0,
        1,
      );
      const basePitch = THREE.MathUtils.lerp(-0.24, bucketPitch * 0.65 - 0.10, centerWeight);
      const totalPitch = THREE.MathUtils.clamp(basePitch + this.cabLookPitchSmooth, -1.02, 0.62);

      const cosP = Math.cos(totalPitch);
      _cabLookDir.set(
        Math.sin(this.cabLookYawSmooth) * cosP,
        Math.sin(totalPitch),
        Math.cos(this.cabLookYawSmooth) * cosP,
      );
      _cabLookDir.applyQuaternion(_turretQuat);

      _cabUpVec.set(0, 1, 0).applyQuaternion(_turretQuat);
      this.camera.up.copy(_cabUpVec);
      this.camera.position.copy(_camTargetPos);
      _camLookTarget.copy(_camTargetPos).addScaledVector(_cabLookDir, 6.0);
      this.camera.lookAt(_camLookTarget);
      return;
    }

    this.camera.up.set(0, 1, 0);

    if (this.cameraMode === 'bucket' && !isTruckCam) {
      this.excavator.bucketCamAnchor.getWorldPosition(_camTargetPos);
      this.excavator.bucketTeethAnchor.getWorldPosition(_camLookTarget);
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camTargetPos.x, 8, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camTargetPos.y, 8, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camTargetPos.z, 8, dt);
      this.camera.lookAt(_camLookTarget);
      return;
    }

    if (this.cameraTransitionAlpha > 0.01) {
      if (isTruckCam) {
        _camTargetPos.set(
          this.truckX - Math.sin(this.truckYaw) * 13.5 + Math.cos(this.truckYaw) * 3.8,
          this.truckY + 6.4,
          this.truckZ - Math.cos(this.truckYaw) * 13.5 - Math.sin(this.truckYaw) * 3.8,
        );
        _camLookTarget.set(this.truckX, this.truckY + 1.9, this.truckZ);
      } else if (this.cameraMode === 'chase') {
        const worldSwing = this.excYaw + this.excavator.swingAngle;
        _camTargetPos.set(
          this.excX - Math.sin(worldSwing) * 14.5 + Math.cos(worldSwing) * 4.8,
          this.excY + 7.4,
          this.excZ - Math.cos(worldSwing) * 14.5 - Math.sin(worldSwing) * 4.8,
        );
        _camLookTarget.set(this.excX, this.excY + 2.2, this.excZ);
      } else {
        // orbit drone overview
        _camTargetPos.set(this.excX - 24, this.excY + 24, this.excZ - 24);
        _camLookTarget.set(this.excX, this.excY + 1.5, this.excZ);
      }

      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camTargetPos.x, 6, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camTargetPos.y, 6, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camTargetPos.z, 6, dt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _camLookTarget.x, 6, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _camLookTarget.y, 6, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _camLookTarget.z, 6, dt);

      if (this.camera.position.distanceTo(_camTargetPos) < 0.25) {
        this.cameraTransitionAlpha = 0;
      }
    }

    this.controls.update();
  }

  private evaluateActiveContract(contract: WorkContract): {
    progressPct: number;
    completed: boolean;
    metricText: string;
  } {
    const truckTargetM3 = this.getTruckTargetM3();
    if (contract.kind === 'quarry_trench') {
      const progressPct = this.terrain.evaluateTrenchProgress();
      return {
        progressPct,
        completed: progressPct >= 88,
        metricText: `${progressPct}% parit`,
      };
    }
    if (contract.kind === 'quarry_haul') {
      const effectiveM3 = Math.max(this.truckLoadedM3, this.contractTruckProgressM3);
      const loadsSinceStart = Math.max(0, this.truckDeliveredLoads - this.contractStartLoads);
      const completed = loadsSinceStart >= 1 || effectiveM3 >= truckTargetM3 - 0.05;
      const progressPct = completed
        ? 100
        : Math.min(100, Math.round((effectiveM3 / truckTargetM3) * 100));
      return {
        progressPct,
        completed,
        metricText: `${Math.min(truckTargetM3, effectiveM3).toFixed(1)} / ${truckTargetM3.toFixed(1)} m³`,
      };
    }
    if (contract.kind === 'quarry_grading') {
      const progressPct = this.terrain.evaluateGradingProgress();
      return {
        progressPct,
        completed: progressPct >= 88,
        metricText: `${progressPct}% rata`,
      };
    }
    if (contract.kind === 'quarry_basin') {
      const progressPct = this.terrain.evaluateBasinProgress();
      return {
        progressPct,
        completed: progressPct >= 85,
        metricText: `${progressPct}% kolam`,
      };
    }
    if (contract.kind === 'quarry_embankment') {
      const progressPct = this.terrain.evaluateEmbankmentProgress();
      return {
        progressPct,
        completed: progressPct >= 85,
        metricText: `${progressPct}% tanggul`,
      };
    }
    if (contract.kind === 'quarry_convoy') {
      const targetLoads = contract.targetAmount;
      const doneLoads = Math.max(0, this.truckDeliveredLoads - this.contractStartLoads);
      const partialLoad = Math.min(1, this.truckLoadedM3 / truckTargetM3) * 0.85;
      const progressPct = Math.min(
        100,
        Math.round(((doneLoads + (doneLoads >= targetLoads ? 0 : partialLoad)) / targetLoads) * 100),
      );
      return {
        progressPct,
        completed: doneLoads >= targetLoads,
        metricText: `${Math.min(targetLoads, doneLoads)}/${targetLoads} rit · ${this.truckLoadedM3.toFixed(1)} m³`,
      };
    }
    if (contract.kind === 'logging_haul' || contract.kind === 'logging_bulk') {
      const targetLogs = contract.targetAmount;
      const deliveredSinceStart = Math.max(
        0,
        this.environment.timberLogging.getTotalLogsDelivered() - this.contractStartLogsDelivered,
      );
      const progressPct = Math.min(100, Math.round((deliveredSinceStart / targetLogs) * 100));
      return {
        progressPct,
        completed: deliveredSinceStart >= targetLogs,
        metricText: `${Math.min(targetLogs, deliveredSinceStart)} / ${targetLogs} kayu`,
      };
    }
    if (contract.kind === 'palm_fell') {
      const targetPalms = contract.targetAmount;
      const counts = this.environment.palmPlantation.getProgressCounts();
      const done = Math.max(0, counts.felledOrMore - this.contractStartPalmsFelled);
      const progressPct = Math.min(100, Math.round((done / targetPalms) * 100));
      return {
        progressPct,
        completed: done >= targetPalms,
        metricText: `${Math.min(targetPalms, done)} / ${targetPalms} sawit tumbang`,
      };
    }
    if (contract.kind === 'palm_process') {
      const targetPalms = contract.targetAmount;
      const counts = this.environment.palmPlantation.getProgressCounts();
      const done = Math.max(0, counts.mulched - this.contractStartPalmsProcessed);
      const progressPct = Math.min(100, Math.round((done / targetPalms) * 100));
      return {
        progressPct,
        completed: done >= targetPalms,
        metricText: `${Math.min(targetPalms, done)} / ${targetPalms} tercincang`,
      };
    }
    // gold_extract or gold_bulk
    const targetGoldM3 = contract.targetAmount;
    const goldSinceStart = Math.max(0, this.goldOreMinedM3 - this.contractStartGoldM3);
    const progressPct = Math.min(100, Math.round((goldSinceStart / targetGoldM3) * 100));
    return {
      progressPct,
      completed: goldSinceStart >= targetGoldM3,
      metricText: `${goldSinceStart.toFixed(1)} / ${targetGoldM3.toFixed(1)} m³ Emas`,
    };
  }

  private emitTelemetry(): void {
    this.excavator.bucketTeethAnchor.getWorldPosition(_teethPos);
    const groundAtTeeth = this.terrain.getHeightAt(_teethPos.x, _teethPos.z);
    const digDepthM = Math.max(0, groundAtTeeth - _teethPos.y);
    const bucketCapacityM3 = this.getBucketCapacityM3();
    const truckTargetM3 = this.getTruckTargetM3();
    const fuelCapacityLiters = this.getFuelCapacityLiters();

    const hydroLoad = Math.min(
      1,
      Math.max(
        Math.abs(this.valveSwing),
        Math.abs(this.valveStick),
        Math.abs(this.valveBoom),
        Math.abs(this.valveBucket),
        this.jackingLoad,
      ),
    );
    const payloadRatio =
      bucketCapacityM3 > 0.01
        ? THREE.MathUtils.clamp(this.bucketLoadM3 / bucketCapacityM3, 0, 1)
        : this.environment.timberLogging.isHoldingLog()
          ? 0.45
          : 0;
    const liftEffort = Math.min(
      1,
      Math.max(0, this.valveBoom) * 1.05 +
        Math.abs(this.valveStick) * 0.6 +
        Math.abs(this.valveSwing) * 0.45 +
        Math.max(0, -this.valveBucket) * 0.45,
    );
    const soilWeightLoad = THREE.MathUtils.clamp(
      payloadRatio * (0.28 + liftEffort * 0.85) +
        Math.max(this.digResistance * 0.5, this.jackingLoad * 0.65),
      0,
      1,
    );
    const rpmUpgradeMult = 1 + (this.upgrades.engineLevel - 1) * 0.08;
    const engineRpm =
      this.engineState === 'off'
        ? 0
        : this.engineState === 'starting'
          ? Math.round(285 + Math.sin(performance.now() * 0.04) * 45)
          : Math.round(
              (850 +
                Math.min(
                  1.16,
                  hydroLoad * 0.58 +
                    Math.abs(this.valveDrive) * 0.42 +
                    soilWeightLoad * 0.52 +
                    this.startupFlare * 0.42,
                ) *
                  1250) *
                rpmUpgradeMult,
            );
    const hydraulicBar =
      this.engineState === 'off'
        ? 0
        : this.engineState === 'starting'
          ? 14
          : Math.round(
              (45 + hydroLoad * 215 + soilWeightLoad * 90) *
                (0.75 + 0.25 * (this.hydraulicWearPct / 100)) *
                (1 + (this.upgrades.hydraulicLevel - 1) * 0.08),
            );

    const activeContract = this.getActiveContract();
    const evalContract = this.evaluateActiveContract(activeContract);

    const slopeDeg = Math.round(
      THREE.MathUtils.radToDeg(
        this.vehicleControlMode === 'truck'
          ? Math.hypot(this.truckPitch, this.truckRoll)
          : Math.hypot(this.excPitch, this.excRoll),
      ),
    );

    const activeSpeedKmh =
      this.vehicleControlMode === 'truck'
        ? Math.abs(this.truckSpeed) * 3.6
        : Math.abs(this.valveDrive * 5.2 * this.getEnginePowerMult());

    const conditionPct = Math.round(
      (this.engineWearPct + this.hydraulicWearPct + this.teethWearPct) / 3,
    );
    const fuelPct = Math.round((this.fuelLiters / fuelCapacityLiters) * 100);
    const enginePerfPct = Math.round(this.getEnginePowerMult() * 100);

      const palmCounts = this.environment.palmPlantation.getProgressCounts();
      this.onTelemetry({
      bucketLoadM3: this.bucketLoadM3,
      bucketCapacityM3,
      totalExcavatedM3: this.totalExcavatedM3,
      truckLoadedM3: this.truckLoadedM3,
      truckTargetM3,
      digDepthM,
      engineRpm:
        this.vehicleControlMode === 'truck'
          ? this.fuelLiters > 0
            ? Math.round(900 + (Math.abs(this.truckSpeed) / this.getTruckMaxSpeed()) * 1450)
            : 0
          : engineRpm,
      hydraulicBar,
      boomAngleDeg: Math.round(THREE.MathUtils.radToDeg(this.excavator.boomAngle)),
      stickAngleDeg: Math.round(THREE.MathUtils.radToDeg(this.excavator.stickAngle)),
      bucketAngleDeg: Math.round(THREE.MathUtils.radToDeg(this.excavator.bucketAngle)),
      swingAngleDeg: Math.round(((THREE.MathUtils.radToDeg(this.excavator.swingAngle) % 360) + 360) % 360),
      groundSlopeDeg: slopeDeg,
      soilTypeLabel: this.currentSoilType,
      speedKmh: activeSpeedKmh,
      cabDoorOpen: this.cabDoorOpen,
      workLightsOn: this.excavator.getWorkLights(),
      wiperActive: this.wiperActive,
      engineState: this.engineState,
      vehicleControlMode: this.vehicleControlMode,
      truckHaulState: this.truckHaulState,
      truckDeliveredLoads: this.truckDeliveredLoads,
      goldOreMinedM3: this.goldOreMinedM3,
      moneyRp: this.moneyRp,
      fuelPct,
      fuelLiters: this.fuelLiters,
      fuelCapacityLiters,
      conditionPct,
      engineWearPct: Math.round(this.engineWearPct),
      hydraulicWearPct: Math.round(this.hydraulicWearPct),
      teethWearPct: Math.round(this.teethWearPct),
      enginePerfPct,
      upgrades: this.upgrades,
      equippedBucketType: this.equippedBucketType,
      unlockedBucketTypes: this.unlockedBucketTypes,
      activeContractId: this.activeContractId,
      contractProgressPct: evalContract.progressPct,
      contractCompleted: evalContract.completed,
      contractMetricText: evalContract.metricText,
      contractsCompletedCount: this.contractsCompletedCount,
      grappleClosed: this.grappleClosed,
      holdingLog: this.environment.timberLogging.isHoldingLog(),
      logsLoadedCount: this.environment.timberLogging.getLogsOnTruckCount(),
      logsTargetCount:
        activeContract.kind === 'logging_haul' || activeContract.kind === 'logging_bulk'
          ? activeContract.targetAmount
          : 6,
      palmsFelledCount: palmCounts.felledOrMore,
      palmsProcessedCount: palmCounts.mulched,
      palmsTargetCount:
        activeContract.kind === 'palm_fell' || activeContract.kind === 'palm_process'
          ? activeContract.targetAmount
          : 5,
      isTippedOver: this.isTippedOver,
      rescueCostRp: TIP_RESCUE_COST_RP,
      workersInjuredCount: this.environment.getInjuredWorkersCount(),
      lastNoticeText: this.lastNoticeText,
      recentDamagedParts: this.recentDamagedParts,
      emergencyActive: this.ambulanceStatus.active,
      emergencyRemainingSec: Math.ceil(this.ambulanceStatus.remainingSec),
      emergencyPhaseLabel: this.ambulanceStatus.phaseLabel,
    });
  }

  private applyChassisJackTransform(): void {
    const s = Math.sin(this.excavator.swingAngle);
    const c = Math.cos(this.excavator.swingAngle);
    const jPitch = -c * this.chassisJack;
    const jRoll = s * this.chassisJack * 0.65;
    const jLiftY = 1.85 * Math.abs(jPitch) + 1.25 * Math.abs(jRoll);
    this.excavator.root.position.set(this.excX, this.excY + jLiftY, this.excZ);
    this.excavator.root.rotation.y = this.excYaw;
    this.excavator.chassisPivot.rotation.set(
      THREE.MathUtils.clamp(this.excPitch + jPitch, -0.62, 0.62),
      0,
      THREE.MathUtils.clamp(this.excRoll + jRoll, -0.55, 0.55),
    );
  }

  private measureGroundAnchor(anchor: THREE.Object3D, allowedSink: number): void {
    anchor.getWorldPosition(_contactPos);
    const surfY = this.terrain.getHeightAt(_contactPos.x, _contactPos.z);
    const minY = surfY - allowedSink;
    if (_contactPos.y < minY) {
      const depth = minY - _contactPos.y;
      if (depth > this.contactMaxDepth) {
        this.contactMaxDepth = depth;
        this.contactWorstR = Math.max(
          1.8,
          Math.hypot(_contactPos.x - _boomOrigin.x, _contactPos.z - _boomOrigin.z),
        );
        const s = Math.sin(this.excavator.swingAngle);
        const c = Math.cos(this.excavator.swingAngle);
        const distCenter = Math.max(1.8, Math.hypot(_contactPos.x - this.excX, _contactPos.z - this.excZ));
        this.contactWorstLeverJack =
          1.85 * Math.abs(c) + 1.25 * 0.65 * Math.abs(s) + distCenter * (c * c + 0.65 * s * s);
      }
    }
  }

  private binaryResolveJoint(
    safeVal: number,
    targetVal: number,
    jointIdx: 0 | 1 | 2 | 3,
    checkArmVeh: boolean,
    checkTurretVeh: boolean,
  ): number {
    let lo = 0;
    let hi = 1;
    let best = safeVal;
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) * 0.5;
      const cand = safeVal + (targetVal - safeVal) * mid;
      if (jointIdx === 0) this.excavator.swingAngle = cand;
      else if (jointIdx === 1) this.excavator.boomAngle = cand;
      else if (jointIdx === 2) this.excavator.stickAngle = cand;
      else this.excavator.bucketAngle = cand;
      this.excavator.applyJointAngles(false);

      if (this.hasArmOrEnvironmentCollision(checkArmVeh, checkTurretVeh)) {
        hi = mid;
      } else {
        lo = mid;
        best = cand;
      }
    }
    if (jointIdx === 0) this.excavator.swingAngle = best;
    else if (jointIdx === 1) this.excavator.boomAngle = best;
    else if (jointIdx === 2) this.excavator.stickAngle = best;
    else this.excavator.bucketAngle = best;
    this.excavator.applyJointAngles(false);
    return best;
  }

  private populateArmWorldPoints(): void {
    this.excavator.bucketTeethAnchor.getWorldPosition(_armPoints[0]);
    this.excavator.bucketTeethLeftAnchor.getWorldPosition(_armPoints[1]);
    this.excavator.bucketTeethRightAnchor.getWorldPosition(_armPoints[2]);
    this.excavator.bucketBottomAnchor.getWorldPosition(_armPoints[3]);
    this.excavator.bucketBottomLeftAnchor.getWorldPosition(_armPoints[4]);
    this.excavator.bucketBottomRightAnchor.getWorldPosition(_armPoints[5]);
    this.excavator.bucketBackAnchor.getWorldPosition(_armPoints[6]);
    this.excavator.bucketPivot.getWorldPosition(_armPoints[7]);
    this.excavator.stickMidAnchor.getWorldPosition(_armPoints[8]);
    this.excavator.stickUpperAnchor.getWorldPosition(_armPoints[9]);
    this.excavator.stickPivot.getWorldPosition(_armPoints[10]);
    this.excavator.boomMidAnchor.getWorldPosition(_armPoints[11]);
    this.excavator.boomLowerAnchor.getWorldPosition(_armPoints[12]);
  }

  private pushOutCircleObstacle(cx: number, cz: number, minDist: number): boolean {
    const dx = this.excX - cx;
    const dz = this.excZ - cz;
    const dist = Math.hypot(dx, dz);
    if (dist < minDist) {
      const push = (minDist - dist) / Math.max(dist, 0.01);
      this.excX += dx * push;
      this.excZ += dz * push;
      return true;
    }
    return false;
  }

  private solveObbForExcavator(targetObb: Obb2D): boolean {
    let hit = false;
    setObb2D(_excChassisObb, this.excX, this.excZ, this.excYaw, 1.66, -2.35, 2.35);
    if (solveObbOverlap2D(_excChassisObb, targetObb, _mtv)) {
      this.excX += _mtv.x;
      this.excZ += _mtv.z;
      hit = true;
    }
    setObb2D(
      _excTurretObb,
      this.excX,
      this.excZ,
      this.excYaw + this.excavator.swingAngle,
      1.46,
      -2.72,
      1.58,
    );
    if (solveObbOverlap2D(_excTurretObb, targetObb, _mtv)) {
      this.excX += _mtv.x;
      this.excZ += _mtv.z;
      hit = true;
    }
    return hit;
  }

  private resolveExcavatorBodyCollisions(): ObstacleHitKind | null {
    setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.58, -4.12, 4.40);
    const fleetColliders = this.environment.getFleetColliders();
    const highwayTrucks = this.environment.getHighwayTruckColliders();
    const buildings = this.environment.getStaticBuildingColliders();
    const boulders = this.environment.boulderObstacles;
    const palms = this.environment.getStandingPalmObstacles();
    const fallenPalms = this.environment.palmPlantation.getFallenTrunkObstacles();
    const trees = this.environment.getPlayableTreeObstacles();
    const drums = this.environment.getFuelDrumCenters();
    const poles = this.environment.getStaticPoleObstacles();

    let hitKind: ObstacleHitKind | null = null;

    for (let pass = 0; pass < 3; pass++) {
      if (this.solveObbForExcavator(_truckObb)) {
        hitKind = 'vehicle';
      }
      if (this.solveObbForExcavator(_officeObb)) {
        hitKind = hitKind ?? 'building';
      }
      for (let i = 0; i < fleetColliders.length; i++) {
        const fc = fleetColliders[i];
        setObb2D(_vehObb, fc.x, fc.z, fc.yaw, fc.halfW, fc.minL, fc.maxL);
        if (this.solveObbForExcavator(_vehObb)) hitKind = 'vehicle';
      }
      for (let i = 0; i < highwayTrucks.length; i++) {
        const ht = highwayTrucks[i];
        setObb2D(_vehObb, ht.x, ht.z, ht.yaw, ht.halfW, ht.minL, ht.maxL);
        if (this.solveObbForExcavator(_vehObb)) hitKind = 'vehicle';
      }
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (b.maxY >= 0.4) {
          setObb2D(_vehObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
          if (this.solveObbForExcavator(_vehObb)) hitKind = hitKind ?? 'building';
        }
      }
      for (let i = 0; i < boulders.length; i++) {
        const bo = boulders[i];
        if (this.pushOutCircleObstacle(bo.x, bo.z, bo.radius + 1.62)) {
          hitKind = hitKind ?? 'boulder';
        }
      }
      for (let i = 0; i < palms.length; i++) {
        const p = palms[i];
        if (this.pushOutCircleObstacle(p.x, p.z, p.radius + 1.62)) {
          hitKind = hitKind ?? 'palm';
        }
      }
      for (let i = 0; i < fallenPalms.length; i++) {
        const fp = fallenPalms[i];
        if (this.pushOutCircleObstacle(fp.x, fp.z, fp.radius + 1.35)) {
          hitKind = hitKind ?? 'palm';
        }
      }
      for (let i = 0; i < trees.length; i++) {
        const tr = trees[i];
        if (this.pushOutCircleObstacle(tr.x, tr.z, tr.radius + 1.58)) {
          hitKind = hitKind ?? 'palm';
        }
      }
      for (let i = 0; i < drums.length; i++) {
        const d = drums[i];
        if (this.pushOutCircleObstacle(d.x, d.z, 0.44 + 1.56)) {
          hitKind = hitKind ?? 'drum';
        }
      }
      for (let i = 0; i < poles.length; i++) {
        const sp = poles[i];
        if (this.pushOutCircleObstacle(sp.x, sp.z, sp.radius + 1.54)) {
          hitKind = hitKind ?? 'building';
        }
      }
    }
    return hitKind;
  }

  private hasBodyEnvironmentCollision(): boolean {
    setObb2D(_excChassisObb, this.excX, this.excZ, this.excYaw, 1.66, -2.35, 2.35);
    setObb2D(
      _excTurretObb,
      this.excX,
      this.excZ,
      this.excYaw + this.excavator.swingAngle,
      1.46,
      -2.72,
      1.58,
    );
    setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.58, -4.12, 4.40);
    if (
      solveObbOverlap2D(_excChassisObb, _truckObb, _mtv) ||
      solveObbOverlap2D(_excChassisObb, _officeObb, _mtv) ||
      solveObbOverlap2D(_excTurretObb, _truckObb, _mtv) ||
      solveObbOverlap2D(_excTurretObb, _officeObb, _mtv)
    ) {
      return true;
    }
    const fleetColliders = this.environment.getFleetColliders();
    for (let i = 0; i < fleetColliders.length; i++) {
      const fc = fleetColliders[i];
      setObb2D(_vehObb, fc.x, fc.z, fc.yaw, fc.halfW, fc.minL, fc.maxL);
      if (solveObbOverlap2D(_excChassisObb, _vehObb, _mtv) || solveObbOverlap2D(_excTurretObb, _vehObb, _mtv)) {
        return true;
      }
    }
    const highwayTrucks = this.environment.getHighwayTruckColliders();
    for (let i = 0; i < highwayTrucks.length; i++) {
      const ht = highwayTrucks[i];
      setObb2D(_vehObb, ht.x, ht.z, ht.yaw, ht.halfW, ht.minL, ht.maxL);
      if (solveObbOverlap2D(_excChassisObb, _vehObb, _mtv) || solveObbOverlap2D(_excTurretObb, _vehObb, _mtv)) {
        return true;
      }
    }
    const buildings = this.environment.getStaticBuildingColliders();
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.maxY < 0.4) continue;
      setObb2D(_vehObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
      if (solveObbOverlap2D(_excChassisObb, _vehObb, _mtv) || solveObbOverlap2D(_excTurretObb, _vehObb, _mtv)) {
        return true;
      }
    }
    const boulders = this.environment.boulderObstacles;
    for (let i = 0; i < boulders.length; i++) {
      const bo = boulders[i];
      if (Math.hypot(this.excX - bo.x, this.excZ - bo.z) < bo.radius + 1.54) {
        return true;
      }
    }
    const trees = this.environment.getPlayableTreeObstacles();
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      if (Math.hypot(this.excX - tr.x, this.excZ - tr.z) < tr.radius + 1.50) {
        return true;
      }
    }
    const fallenPalms = this.environment.palmPlantation.getFallenTrunkObstacles();
    for (let i = 0; i < fallenPalms.length; i++) {
      const fp = fallenPalms[i];
      if (Math.hypot(this.excX - fp.x, this.excZ - fp.z) < fp.radius + 1.28) {
        return true;
      }
    }
    const drums = this.environment.getFuelDrumCenters();
    for (let i = 0; i < drums.length; i++) {
      const d = drums[i];
      if (Math.hypot(this.excX - d.x, this.excZ - d.z) < 0.42 + 1.52) {
        return true;
      }
    }
    const poles = this.environment.getStaticPoleObstacles();
    for (let i = 0; i < poles.length; i++) {
      const sp = poles[i];
      if (Math.hypot(this.excX - sp.x, this.excZ - sp.z) < sp.radius + 1.48) {
        return true;
      }
    }
    return false;
  }

  private findArmObstacleCollision(): ObstacleHitKind | null {
    this.populateArmWorldPoints();
    const officeY = this.terrain.getHeightAt(-24, -4);
    for (let i = 0; i < _armPoints.length; i++) {
      const pad = i < 8 ? 0.16 : i < 10 ? 0.24 : 0.30;
      const hit = this.environment.pointHitsObstacleKind(_armPoints[i], pad);
      if (hit) return hit;
      if (pointHitsObb3D(_armPoints[i], _officeObb, officeY, 3.0, pad)) {
        return 'building';
      }
    }
    return null;
  }

  private hasArmHitDumpTruck(): boolean {
    this.populateArmWorldPoints();
    for (let i = 0; i < 8; i++) {
      if (this.environment.dumpTruck.pointHitsTruck(_armPoints[i], 0.16)) return true;
    }
    for (let i = 8; i < 10; i++) {
      if (this.environment.dumpTruck.pointHitsTruck(_armPoints[i], 0.24)) return true;
    }
    for (let i = 10; i < 13; i++) {
      if (this.environment.dumpTruck.pointHitsTruck(_armPoints[i], 0.30)) return true;
    }
    return false;
  }

  private findTurretObstacleCollision(): ObstacleHitKind | null {
    setObb2D(
      _excTurretObb,
      this.excX,
      this.excZ,
      this.excYaw + this.excavator.swingAngle,
      1.46,
      -2.72,
      1.58,
    );
    setObb2D(_truckObb, this.truckX, this.truckZ, this.truckYaw, 1.58, -4.12, 4.40);
    if (solveObbOverlap2D(_excTurretObb, _truckObb, _mtv)) return 'vehicle';
    if (solveObbOverlap2D(_excTurretObb, _officeObb, _mtv)) return 'building';
    const fleetColliders = this.environment.getFleetColliders();
    for (let i = 0; i < fleetColliders.length; i++) {
      const fc = fleetColliders[i];
      setObb2D(_vehObb, fc.x, fc.z, fc.yaw, fc.halfW, fc.minL, fc.maxL);
      if (solveObbOverlap2D(_excTurretObb, _vehObb, _mtv)) return 'vehicle';
    }
    const highwayTrucks = this.environment.getHighwayTruckColliders();
    for (let i = 0; i < highwayTrucks.length; i++) {
      const ht = highwayTrucks[i];
      setObb2D(_vehObb, ht.x, ht.z, ht.yaw, ht.halfW, ht.minL, ht.maxL);
      if (solveObbOverlap2D(_excTurretObb, _vehObb, _mtv)) return 'vehicle';
    }
    const buildings = this.environment.getStaticBuildingColliders();
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.maxY <= 1.1) continue;
      setObb2D(_vehObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
      if (solveObbOverlap2D(_excTurretObb, _vehObb, _mtv)) return 'building';
    }
    const trees = this.environment.getPlayableTreeObstacles();
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      if (tr.topY < this.excY + 1.05) continue;
      setObb2D(_vehObb, tr.x, tr.z, 0, tr.radius, -tr.radius, tr.radius);
      if (solveObbOverlap2D(_excTurretObb, _vehObb, _mtv)) return 'palm';
    }
    return null;
  }

  private hasTurretEnvironmentCollision(): boolean {
    return this.findTurretObstacleCollision() !== null;
  }

  private hasArmOrEnvironmentCollision(checkArmEnv: boolean, checkTurretEnv: boolean): boolean {
    if (this.hasArmSelfCollision()) return true;
    if (checkTurretEnv && this.hasTurretEnvironmentCollision()) return true;
    if (checkArmEnv && this.findArmObstacleCollision() !== null) return true;
    return false;
  }

  private applyCollisionDamage(
    kind: ObstacleHitKind,
    impactSpeed: number,
    cx: number,
    cy: number,
    cz: number,
  ): void {
    if (impactSpeed < 0.14) return;

    const soundKind =
      kind === 'boulder' ? 'stone' : kind === 'palm' ? 'wood' : 'metal';

    // Always play impact sound cleanly even inside damage-cooldown window
    if (this.collisionSoundCooldown <= 0) {
      this.collisionSoundCooldown = 0.28;
      this.audio.triggerImpactSound(
        THREE.MathUtils.clamp(0.42 + impactSpeed * 0.28, 0.42, 1.15),
        soundKind,
      );
      this.dustSystem.emitBurst(cx, cy, cz, 7, 0.5, 0.1, 0.4, 0.15, 1.1, 0.9, 0.2, 0.3);
    }

    if (kind === 'palm') return;
    if (impactSpeed < 0.35 || this.collisionDamageCooldown > 0) return;

    const sev = THREE.MathUtils.clamp(impactSpeed * 0.55, 0.75, 1.85);
    const damagedList: ('engine' | 'hydraulic' | 'teeth')[] = [];
    this.bodyImpactSeverity = Math.min(
      1,
      this.bodyImpactSeverity + (kind === 'vehicle' ? 0.28 : 0.18) * sev,
    );

    if (kind === 'vehicle') {
      this.environment.applyDamageToHitVehicle(_colPos.set(cx, cy, cz), 2.85, sev);
      this.engineWearPct = Math.max(5, this.engineWearPct - 2.4 * sev);
      this.hydraulicWearPct = Math.max(5, this.hydraulicWearPct - 2.0 * sev);
      this.teethWearPct = Math.max(5, this.teethWearPct - 1.2 * sev);
      damagedList.push('engine', 'hydraulic', 'teeth');
      this.setNotice(
        `Tabrakan kendaraan! Bodi lecet/ringsek & komponen rusak: Mesin (${Math.round(this.engineWearPct)}%), Hidrolik (${Math.round(this.hydraulicWearPct)}%), Gigi Sekop (${Math.round(this.teethWearPct)}%).`,
        6.5,
      );
    } else if (kind === 'building') {
      this.engineWearPct = Math.max(5, this.engineWearPct - 2.0 * sev);
      this.hydraulicWearPct = Math.max(5, this.hydraulicWearPct - 2.2 * sev);
      damagedList.push('engine', 'hydraulic');
      this.setNotice(
        `Menabrak bangunan/properti! Komponen rusak: Mesin (${Math.round(this.engineWearPct)}%), Hidrolik (${Math.round(this.hydraulicWearPct)}%).`,
        6.5,
      );
    } else if (kind === 'drum') {
      this.engineWearPct = Math.max(5, this.engineWearPct - 2.5 * sev);
      this.teethWearPct = Math.max(5, this.teethWearPct - 1.6 * sev);
      damagedList.push('engine', 'teeth');
      this.setNotice(
        `Menabrak drum BBM proyek! Komponen rusak: Mesin (${Math.round(this.engineWearPct)}%), Gigi Sekop (${Math.round(this.teethWearPct)}%).`,
        6.5,
      );
    } else {
      // boulder
      if (impactSpeed < 0.58) return;
      this.teethWearPct = Math.max(5, this.teethWearPct - 1.8 * sev);
      this.hydraulicWearPct = Math.max(5, this.hydraulicWearPct - 1.4 * sev);
      damagedList.push('teeth', 'hydraulic');
      this.setNotice(
        `Benturan batu besar! Komponen rusak: Gigi Sekop (${Math.round(this.teethWearPct)}%), Hidrolik (${Math.round(this.hydraulicWearPct)}%).`,
        6.0,
      );
    }

    this.recentDamagedParts = damagedList;
    this.recentDamageTimer = 9.0;
    this.collisionDamageCooldown = 1.65;
    this.saveCareerState();
    this.emitTelemetry();
  }

  private hasArmSelfCollision(): boolean {
    return (
      this.anchorHitsMachine(this.excavator.bucketTeethAnchor, true) ||
      this.anchorHitsMachine(this.excavator.bucketTeethLeftAnchor, true) ||
      this.anchorHitsMachine(this.excavator.bucketTeethRightAnchor, true) ||
      this.anchorHitsMachine(this.excavator.bucketBottomAnchor, true) ||
      this.anchorHitsMachine(this.excavator.bucketBottomLeftAnchor, true) ||
      this.anchorHitsMachine(this.excavator.bucketBottomRightAnchor, true) ||
      this.anchorHitsMachine(this.excavator.bucketBackAnchor, true) ||
      this.anchorHitsMachine(this.excavator.bucketDumpAnchor, true) ||
      this.anchorHitsMachine(this.excavator.bucketPivot, false)
    );
  }

  private anchorHitsMachine(anchor: THREE.Object3D, checkBoomBody: boolean): boolean {
    anchor.getWorldPosition(_colPos);

    // 1. Collision against Boom Underside, Under-Boom Trunnion & Stick Cylinder
    if (checkBoomBody) {
      _localColPos.copy(_colPos);
      this.excavator.boomPivot.worldToLocal(_localColPos);
      if (Math.abs(_localColPos.x) < 0.85 && _localColPos.z >= -0.45 && _localColPos.z <= 5.15) {
        const boomUnderY =
          _localColPos.z < 2.45
            ? -0.35 + Math.max(0, _localColPos.z / 2.45) * 1.85
            : 1.50 + ((_localColPos.z - 2.45) / (5.15 - 2.45)) * 1.28;
        if (_localColPos.y > boomUnderY - 0.16) {
          return true;
        }
      }
    }

    // 2. Collision against Turret Pangkal, Hydraulic Manifold Towers & Left Cab
    _localColPos.copy(_colPos);
    this.excavator.turret.worldToLocal(_localColPos);
    if (
      Math.abs(_localColPos.x) < 1.52 &&
      _localColPos.z >= -2.75 &&
      _localColPos.z <= 1.62 &&
      _localColPos.y >= -0.18 &&
      _localColPos.y <= 2.38
    ) {
      return true;
    }

    // 3. Collision against Undercarriage & Track Shoes
    _localColPos.copy(_colPos);
    this.excavator.chassisPivot.worldToLocal(_localColPos);
    if (
      Math.abs(_localColPos.x) < 1.78 &&
      Math.abs(_localColPos.z) < 2.45 &&
      _localColPos.y >= -0.12 &&
      _localColPos.y <= 1.02
    ) {
      return true;
    }

    return false;
  }

  private getAmbulanceObstacleContext(): AmbulanceObstacleContext {
    return {
      excChassisObb: _excChassisObb,
      excTurretObb: _excTurretObb,
      truckObb: _truckObb,
      officeObb: _officeObb,
      armPoints: _armPoints,
      fleetColliders: this.environment.getFleetColliders(),
      highwayTruckColliders: this.environment.getHighwayTruckColliders(),
      staticBuildingColliders: this.environment.getStaticBuildingColliders(),
      boulderObstacles: this.environment.boulderObstacles,
      fuelDrumCenters: this.environment.getFuelDrumCenters(),
      standingPalms: this.environment.getStandingPalmObstacles(),
      fallenPalms: this.environment.palmPlantation.getFallenTrunkObstacles(),
      playableTrees: this.environment.getPlayableTreeObstacles(),
      barriers: this.environment.destructibleProps.getBarriers(),
      smallTrees: this.environment.destructibleProps.getSmallTrees(),
      staticPoles: this.environment.getStaticPoleObstacles(),
    };
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.handleCabPointerDown);
    this.renderer.domElement.removeEventListener('pointermove', this.handleCabPointerMove);
    this.renderer.domElement.removeEventListener('pointerup', this.handleCabPointerUp);
    this.renderer.domElement.removeEventListener('pointercancel', this.handleCabPointerUp);
    this.renderer.domElement.removeEventListener('wheel', this.handleCabWheel);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.controls.dispose();
    this.excavator.dispose();
    this.terrain.dispose();
    this.trackMarks.dispose();
    this.dustSystem.dispose();
    this.ambulanceRescue.dispose();
    this.environment.dispose();
    this.materials.dispose();
    this.audio.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
