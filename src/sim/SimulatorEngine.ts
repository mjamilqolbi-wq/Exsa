import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraMode,
  EngineState,
  HydraulicInputState,
  HydraulicSpeedMode,
  MissionId,
  MISSIONS,
  TelemetrySnapshot,
  TimeOfDay,
  TruckHaulState,
  VehicleControlMode,
} from '../types/simulator';
import { createMaterialLibrary, MaterialLibrary } from './materials';
import { DynamicTerrain } from './terrainPhysics';
import { ExcavatorModel } from './excavatorModel';
import { QuarryEnvironment } from './environmentProps';
import { ExcavatorAudioEngine } from './audioEngine';
import { BucketDustSystem } from './dustParticles';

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

const BUCKET_CAPACITY_M3 = 1.85;
const TRUCK_TARGET_M3 = 8.0;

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
  public readonly audio: ExcavatorAudioEngine;

  // Lighting & Sky
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    topColor: { value: THREE.Color };
    bottomColor: { value: THREE.Color };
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
  private truckLoadedM3 = 0;
  private dumpAccumulator = 0;
  private digResistance = 0;
  private digSoundIntensity = 0;
  private currentSoilType = 'Tanah Lapisan Atas (Loam)';
  private hasPrevTeeth = false;
  private hasPrevBelly = false;
  private prevBucketOnGround = false;
  private dustDigAccum = 0;
  private dustScrapeAccum = 0;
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
  private activeMission: MissionId = 'sandbox';
  private timeOfDay: TimeOfDay = 'daylight';
  private cameraTransitionAlpha = 0;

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
      topColor: { value: new THREE.Color(0x3b78b8) },
      bottomColor: { value: new THREE.Color(0xc9dae6) },
    };
    this.scene.background = new THREE.Color(0xc9dae6);
    this.scene.fog = new THREE.FogExp2(0xc9dae6, 0.0042);

    const skyGeo = new THREE.SphereGeometry(420, 24, 16);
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
        varying vec3 vWorldPosition;
        void main() {
          float h = normalize(vWorldPosition).y;
          float t = pow(max(h, 0.0), 0.55);
          gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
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
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.08, 650);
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
    this.controls.maxDistance = 85;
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

  public setMission(id: MissionId): void {
    this.activeMission = id;
    this.emitTelemetry();
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    this.applyTimeOfDay(tod);
  }

  private applyTimeOfDay(tod: TimeOfDay): void {
    if (tod === 'daylight') {
      this.skyUniforms.topColor.value.setHex(0x3b78b8);
      this.skyUniforms.bottomColor.value.setHex(0xc9dae6);
      (this.scene.background as THREE.Color).setHex(0xc9dae6);
      (this.scene.fog as THREE.FogExp2).color.setHex(0xc9dae6);
      (this.scene.fog as THREE.FogExp2).density = 0.004;
      this.sunLight.color.setHex(0xfff1d6);
      this.sunLight.intensity = 2.35;
      this.sunLight.position.set(42, 58, 36);
      this.hemiLight.color.setHex(0xa3cef1);
      this.hemiLight.groundColor.setHex(0x6b533b);
      this.hemiLight.intensity = 0.72;
      this.renderer.toneMappingExposure = 1.08;
    } else if (tod === 'golden') {
      this.skyUniforms.topColor.value.setHex(0x2c4a7a);
      this.skyUniforms.bottomColor.value.setHex(0xe8a87c);
      (this.scene.background as THREE.Color).setHex(0xe2a882);
      (this.scene.fog as THREE.FogExp2).color.setHex(0xe2a882);
      (this.scene.fog as THREE.FogExp2).density = 0.0046;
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
      (this.scene.background as THREE.Color).setHex(0x1f2d42);
      (this.scene.fog as THREE.FogExp2).color.setHex(0x1f2d42);
      (this.scene.fog as THREE.FogExp2).density = 0.0052;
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
    if (this.engineState === 'off') {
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

    if (this.vehicleControlMode === 'excavator') {
      if (this.truckLoadedM3 >= TRUCK_TARGET_M3 - 0.05 || this.truckHaulState !== 'loading') {
        this.vehicleControlMode = 'truck';
        this.truckHaulState = 'manual';
        this.truckManualBedInput = 0;
        this.cameraTransitionAlpha = 1;
        this.controls.target.set(this.truckX, this.truckY + 2.0, this.truckZ);
      }
    } else {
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
      } else if (this.truckLoadedM3 >= TRUCK_TARGET_M3 - 0.05) {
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

  public teleportToMissionZone(missionId: MissionId): void {
    if (missionId === 'trench') {
      this.excX = -15;
      this.excZ = 10.5;
      this.excYaw = 0;
      this.excavator.swingAngle = 0;
    } else if (missionId === 'truck') {
      this.excX = 16.5;
      this.excZ = -13.5;
      this.excYaw = -Math.PI * 0.45;
      this.excavator.swingAngle = 0;
    } else if (missionId === 'grading') {
      this.excX = 11.5;
      this.excZ = 17;
      this.excYaw = Math.PI * 0.5;
      this.excavator.swingAngle = 0;
    } else {
      this.excX = 0;
      this.excZ = 0;
      this.excYaw = Math.PI * 0.15;
      this.excavator.swingAngle = 0;
    }
    this.excY = this.terrain.getHeightAt(this.excX, this.excZ);
    this.excavator.root.position.set(this.excX, this.excY, this.excZ);
    this.excavator.root.rotation.y = this.excYaw;
    this.resetExcavatorPose();
    this.cameraTransitionAlpha = 1;
    this.controls.target.set(this.excX, this.excY + 2.0, this.excZ);
  }

  public resetTerrainAndProgress(): void {
    this.terrain.resetTerrain();
    this.dustSystem.reset();
    this.environment.syncAllGravel(this.terrain);
    this.bucketLoadM3 = 0;
    this.totalExcavatedM3 = 0;
    this.truckLoadedM3 = 0;
    this.truckDeliveredLoads = 0;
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
    this.teleportToMissionZone(this.activeMission);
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

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min((now - this.lastTimeMs) / 1000, 0.05);
    this.lastTimeMs = now;

    this.stepPhysics(dt);
    this.stepDumpTruck(dt, now / 1000);
    this.environment.updateFleet(dt, now / 1000, this.terrain);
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

  private stepPhysics(dt: number): void {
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

    const speedMult = this.speedMode === 'precision' ? 0.55 : this.speedMode === 'turbo' ? 1.45 : 1.0;
    const truckDriving = this.vehicleControlMode === 'truck';
    const excHydActive = this.engineState === 'running' && !truckDriving ? 1 : 0;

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
    const turnSpeed = 0.85 * speedMult * trackTraction;
    const driveSpeed = 4.6 * speedMult * trackTraction;

    this.excYaw += this.valveSteer * turnSpeed * dt;
    const fwdStep = this.valveDrive * driveSpeed * dt;
    this.excX += Math.sin(this.excYaw) * fwdStep;
    this.excZ += Math.cos(this.excYaw) * fwdStep;

    // Clamp inside quarry playable basin
    this.excX = THREE.MathUtils.clamp(this.excX, -68, 68);
    this.excZ = THREE.MathUtils.clamp(this.excZ, -68, 68);

    // Soft collision with dynamic Dump Truck, Site Office, and Project Fleet Vehicles
    const distTruck = Math.hypot(this.excX - this.truckX, this.excZ - this.truckZ);
    if (distTruck < 5.2) {
      const push = (5.2 - distTruck) / Math.max(distTruck, 0.01);
      this.excX += (this.excX - this.truckX) * push;
      this.excZ += (this.excZ - this.truckZ) * push;
    }
    const distOffice = Math.hypot(this.excX + 24, this.excZ + 4);
    if (distOffice < 5.4) {
      const push = (5.4 - distOffice) / Math.max(distOffice, 0.01);
      this.excX += (this.excX + 24) * push;
      this.excZ += (this.excZ + 4) * push;
    }
    const obstacles = this.environment.getVehicleObstacles();
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const dx = this.excX - obs.x;
      const dz = this.excZ - obs.z;
      const d = Math.hypot(dx, dz);
      if (d < obs.radius) {
        const push = (obs.radius - d) / Math.max(d, 0.01);
        this.excX += dx * push;
        this.excZ += dz * push;
      }
    }

    // Track UV tread scrolling
    const leftTrackMove = fwdStep - this.valveSteer * turnSpeed * dt * 1.25;
    const rightTrackMove = fwdStep + this.valveSteer * turnSpeed * dt * 1.25;
    this.excavator.scrollTracks(leftTrackMove, rightTrackMove);

    // Tracked chassis terrain conformance (sample 4 track corners)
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

    const hFL = this.terrain.getHeightAt(_vFL.x, _vFL.z);
    const hFR = this.terrain.getHeightAt(_vFR.x, _vFR.z);
    const hBL = this.terrain.getHeightAt(_vBL.x, _vBL.z);
    const hBR = this.terrain.getHeightAt(_vBR.x, _vBR.z);
    const hCenter = this.terrain.getHeightAt(this.excX, this.excZ);

    const avgY = Math.max(hCenter, (hFL + hFR + hBL + hBR) * 0.25);
    const targetPitch = Math.atan2((hBL + hBR) * 0.5 - (hFL + hFR) * 0.5, hl * 2);
    const targetRoll = Math.atan2((hFR + hBR) * 0.5 - (hFL + hBL) * 0.5, hw * 2);

    this.excY = THREE.MathUtils.damp(this.excY, avgY, 12, dt);
    this.excPitch = THREE.MathUtils.damp(this.excPitch, THREE.MathUtils.clamp(targetPitch, -0.45, 0.45), 10, dt);
    this.excRoll = THREE.MathUtils.damp(this.excRoll, THREE.MathUtils.clamp(targetRoll, -0.45, 0.45), 10, dt);

    // Move Chase/Orbit target along with excavator translation when operating excavator
    if (this.vehicleControlMode === 'excavator' && (this.cameraMode === 'chase' || this.cameraMode === 'orbit')) {
      const dx = this.excX - prevX;
      const dz = this.excZ - prevZ;
      this.controls.target.x += dx;
      this.controls.target.z += dz;
      this.camera.position.x += dx;
      this.camera.position.z += dz;
    }

    // 2. Hydraulic Arm Articulation (with subtle soil, 32-ton lift & physical self-collision stops)
    const resistSlowdown = 1 - this.digResistance * 0.07;
    const jackLoadSlowdown = this.chassisJack > 0.01 && isBoomPressingDown ? 0.68 : 1.0;
    const payloadRatio = THREE.MathUtils.clamp(this.bucketLoadM3 / BUCKET_CAPACITY_M3, 0, 1);
    const payloadLiftSlowdown = this.valveBoom > 0.02 ? 1 - payloadRatio * 0.22 : 1.0;

    const prevSwing = this.excavator.swingAngle;
    const prevBoom = this.excavator.boomAngle;
    const prevStick = this.excavator.stickAngle;
    const prevBucket = this.excavator.bucketAngle;

    const targetSwing = prevSwing + this.valveSwing * 0.92 * speedMult * dt;
    const targetBoom = THREE.MathUtils.clamp(
      prevBoom - this.valveBoom * 0.65 * speedMult * resistSlowdown * jackLoadSlowdown * payloadLiftSlowdown * dt,
      -0.95,
      0.88,
    );
    const targetStick = THREE.MathUtils.clamp(
      prevStick - this.valveStick * 0.85 * speedMult * resistSlowdown * dt,
      -0.35,
      1.16,
    );
    const targetBucket = THREE.MathUtils.clamp(
      prevBucket - this.valveBucket * 1.28 * speedMult * resistSlowdown * dt,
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

    // Sequential per-joint self-collision clamp (skip full-tree cylinder update until settled)
    let jointsDirty = false;
    if (targetSwing !== prevSwing) {
      this.excavator.swingAngle = targetSwing;
      this.excavator.applyJointAngles(false);
      if (this.hasArmSelfCollision()) {
        this.excavator.swingAngle = this.binaryResolveJoint(prevSwing, targetSwing, 0);
      }
      jointsDirty = true;
    }

    if (targetBoom !== prevBoom) {
      this.excavator.boomAngle = targetBoom;
      this.excavator.applyJointAngles(false);
      if (this.hasArmSelfCollision()) {
        this.excavator.boomAngle = this.binaryResolveJoint(prevBoom, targetBoom, 1);
      }
      jointsDirty = true;
    }

    if (targetStick !== prevStick) {
      this.excavator.stickAngle = targetStick;
      this.excavator.applyJointAngles(false);
      if (this.hasArmSelfCollision()) {
        this.excavator.stickAngle = this.binaryResolveJoint(prevStick, targetStick, 2);
      }
      jointsDirty = true;
    }

    if (targetBucket !== prevBucket) {
      this.excavator.bucketAngle = targetBucket;
      this.excavator.applyJointAngles(false);
      if (this.hasArmSelfCollision()) {
        this.excavator.bucketAngle = this.binaryResolveJoint(prevBucket, targetBucket, 3);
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

    const invDt = 1 / Math.max(dt, 0.001);
    const teethVelX = (_teethPos.x - _prevTeethPos.x) * invDt;
    const teethVelZ = (_teethPos.z - _prevTeethPos.z) * invDt;
    const teethDownSpeed = Math.max(0, (_prevTeethPos.y - _teethPos.y) * invDt);
    const horizTeethSpeed = Math.hypot(teethVelX, teethVelZ);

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
      this.valveBucket < -0.04 || this.valveStick < -0.04 || horizTeethSpeed > 0.20;
    const teethNearSoil = _teethPos.y <= groundAtTeeth + 0.22;
    let allowedTeethSink = -0.02;
    let allowedBellySink = -0.025;

    if (teethNearSoil && isActivelyCutting && this.bucketLoadM3 < BUCKET_CAPACITY_M3) {
      const penetration = Math.max(0, groundAtTeeth - _teethPos.y);
      const worldBucketYaw = this.excYaw + this.excavator.swingAngle;
      const bucketFwdX = Math.sin(worldBucketYaw);
      const bucketFwdZ = Math.cos(worldBucketYaw);
      const res = this.terrain.excavateAt(
        _teethPos.x,
        _teethPos.z,
        _teethPos.y - 0.34,
        1.38,
        BUCKET_CAPACITY_M3 - this.bucketLoadM3,
        bucketFwdX,
        bucketFwdZ,
      );

      if (res.volumeM3 > 0.0004) {
        dugVolumeThisStep = res.volumeM3;
        this.environment.syncGravelAt(_teethPos.x, _teethPos.z, 2.2, this.terrain);
        this.bucketLoadM3 = Math.min(BUCKET_CAPACITY_M3, this.bucketLoadM3 + res.volumeM3);
        this.totalExcavatedM3 += res.volumeM3;
        this.digResistance = res.resistance;
        activeDig = THREE.MathUtils.clamp(penetration * 1.4 + horizTeethSpeed * 0.25, 0.25, 1.0);
        allowedTeethSink = 0.32;
        allowedBellySink = 0.14;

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
    const spillOpen = this.excavator.bucketAngle < -0.55 || (this.valveBucket > 0.25 && this.excavator.bucketAngle < -0.15);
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
      if (this.dumpAccumulator >= 0.055 || this.bucketLoadM3 <= 0.005) {
        const chunkVol = this.dumpAccumulator;
        this.dumpAccumulator = 0;
        this.terrain.spawnSoilParticle(
          _dumpPos.x + (Math.random() - 0.5) * 0.35,
          _dumpPos.y,
          _dumpPos.z + (Math.random() - 0.5) * 0.35,
          (Math.random() - 0.5) * 0.9,
          -0.6 - Math.random() * 0.7,
          (Math.random() - 0.5) * 0.9,
          chunkVol,
          false,
        );
      }
    }

    // Update bucket visual dirt mound
    this.excavator.setDirtLoadRatio(this.bucketLoadM3 / BUCKET_CAPACITY_M3);

    // Step falling particles, check Dump Truck cargo deposits & kick up landing dust
    this.terrain.updateParticles(
      dt,
      (pos, vol) => {
        if (this.environment.isInsideTruckBed(pos)) {
          this.truckLoadedM3 = Math.min(TRUCK_TARGET_M3 + 2.0, this.truckLoadedM3 + vol);
          this.environment.setTruckFillRatio(this.truckLoadedM3 / TRUCK_TARGET_M3);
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
      const truckSpeedNorm = THREE.MathUtils.clamp(Math.abs(this.truckSpeed) / 9.5, 0, 1);
      const bedHydEffort =
        this.truckBedTilt > 0.05 && this.truckBedTilt < 0.65 ? 0.55 : 0;
      this.audio.update(
        dt,
        Math.max(truckSpeedNorm * 0.65, bedHydEffort),
        this.truckSpeed / 9.5,
        0,
        this.truckSpeed < -0.35,
        THREE.MathUtils.clamp(this.truckLoadedM3 / TRUCK_TARGET_M3, 0, 1) * 0.75,
        'running',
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

    if (this.vehicleControlMode === 'truck') {
      this.truckHaulState = 'manual';
      const driveCmd = THREE.MathUtils.clamp(
        this.keyboardInput.drive + this.virtualInput.drive,
        -1,
        1,
      );
      const steerCmd = THREE.MathUtils.clamp(
        this.keyboardInput.steer + this.virtualInput.steer,
        -1,
        1,
      );
      const bedCmd = THREE.MathUtils.clamp(
        (this.keyboardInput.bucket > 0.1 || this.keyboardInput.boom > 0.1 ? 1 : 0) -
          (this.keyboardInput.boom < -0.1 || this.keyboardInput.bucket < -0.1 ? 1 : 0) +
          this.truckManualBedInput,
        -1,
        1,
      );

      targetSpeed = driveCmd > 0 ? driveCmd * 9.5 : driveCmd * 5.0;
      targetSteer = steerCmd * 0.44;
      isBraking = Math.abs(driveCmd) < 0.08 || (Math.sign(driveCmd) !== Math.sign(this.truckSpeed) && Math.abs(this.truckSpeed) > 0.5);
      targetBedTilt = THREE.MathUtils.clamp(this.truckBedTilt + bedCmd * 0.55 * dt, 0, 0.72);
    } else if (this.truckHaulState === 'loading') {
      targetBedTilt = 0;
      isBraking = true;
      if (this.truckLoadedM3 >= TRUCK_TARGET_M3 - 0.05) {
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

    // Smooth acceleration, steering, and hydraulic bed tilt
    this.truckSpeed = THREE.MathUtils.damp(this.truckSpeed, targetSpeed, isBraking ? 6.5 : 3.8, dt);
    this.truckSteer = THREE.MathUtils.damp(this.truckSteer, targetSteer, 8.5, dt);
    this.truckBedTilt = THREE.MathUtils.damp(this.truckBedTilt, targetBedTilt, 3.2, dt);

    // Bicycle-model steering locomotion
    if (Math.abs(this.truckSpeed) > 0.04) {
      const turnRate = (this.truckSpeed / 4.6) * Math.tan(this.truckSteer);
      this.truckYaw += turnRate * dt;
      this.truckX += Math.sin(this.truckYaw) * this.truckSpeed * dt;
      this.truckZ += Math.cos(this.truckYaw) * this.truckSpeed * dt;

      this.truckX = THREE.MathUtils.clamp(this.truckX, -66, 66);
      this.truckZ = THREE.MathUtils.clamp(this.truckZ, -66, 66);

      // Soft collision with Excavator, Site Office & Project Fleet
      const dExc = Math.hypot(this.truckX - this.excX, this.truckZ - this.excZ);
      if (dExc < 5.3) {
        const push = (5.3 - dExc) / Math.max(dExc, 0.01);
        this.truckX += (this.truckX - this.excX) * push;
        this.truckZ += (this.truckZ - this.excZ) * push;
        this.truckSpeed *= 0.35;
      }
      const dOff = Math.hypot(this.truckX + 24, this.truckZ + 4);
      if (dOff < 5.8) {
        const push = (5.8 - dOff) / Math.max(dOff, 0.01);
        this.truckX += (this.truckX + 24) * push;
        this.truckZ += (this.truckZ + 4) * push;
      }
      const obstacles = this.environment.getVehicleObstacles();
      for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        const dx = this.truckX - obs.x;
        const dz = this.truckZ - obs.z;
        const d = Math.hypot(dx, dz);
        if (d < obs.radius + 1.0) {
          const push = (obs.radius + 1.0 - d) / Math.max(d, 0.01);
          this.truckX += dx * push;
          this.truckZ += dz * push;
        }
      }
    }

    // Terrain conformance (4 corner wheel sampling)
    const sinY = Math.sin(this.truckYaw);
    const cosY = Math.cos(this.truckYaw);
    _truckFwd.set(sinY, 0, cosY);
    _truckRight.set(cosY, 0, -sinY);
    const hl = 2.6;
    const hw = 1.2;
    const hF = this.terrain.getHeightAt(this.truckX + _truckFwd.x * hl, this.truckZ + _truckFwd.z * hl);
    const hB = this.terrain.getHeightAt(this.truckX - _truckFwd.x * hl, this.truckZ - _truckFwd.z * hl);
    const hL = this.terrain.getHeightAt(this.truckX + _truckRight.x * hw, this.truckZ + _truckRight.z * hw);
    const hR = this.terrain.getHeightAt(this.truckX - _truckRight.x * hw, this.truckZ - _truckRight.z * hw);
    const hC = this.terrain.getHeightAt(this.truckX, this.truckZ);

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

    // Pour dirt out the tailgate whenever bed tilts up with payload inside
    if (this.truckBedTilt > 0.34 && this.truckLoadedM3 > 0.02) {
      const pourRate = 3.2 * dt * THREE.MathUtils.clamp((this.truckBedTilt - 0.32) / 0.35, 0.3, 1.4);
      const poured = Math.min(this.truckLoadedM3, pourRate);
      this.truckLoadedM3 -= poured;
      this.truckTipAccum += poured;
      this.environment.setTruckFillRatio(this.truckLoadedM3 / TRUCK_TARGET_M3);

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

    // Tire dust puffs when truck drives swiftly over dirt haul roads
    if (Math.abs(this.truckSpeed) > 1.8) {
      this.truckDustAccum += dt * Math.abs(this.truckSpeed) * 2.2;
      while (this.truckDustAccum >= 1) {
        this.truckDustAccum -= 1;
        const side = Math.random() < 0.5 ? -1.15 : 1.15;
        const tx = this.truckX - _truckFwd.x * 2.2 + _truckRight.x * side;
        const tz = this.truckZ - _truckFwd.z * 2.2 + _truckRight.z * side;
        const ty = this.terrain.getHeightAt(tx, tz) + 0.14;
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

  private emitTelemetry(): void {
    this.excavator.bucketTeethAnchor.getWorldPosition(_teethPos);
    const groundAtTeeth = this.terrain.getHeightAt(_teethPos.x, _teethPos.z);
    const digDepthM = Math.max(0, groundAtTeeth - _teethPos.y);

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
    const payloadRatio = THREE.MathUtils.clamp(this.bucketLoadM3 / BUCKET_CAPACITY_M3, 0, 1);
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
    const engineRpm =
      this.engineState === 'off'
        ? 0
        : this.engineState === 'starting'
          ? Math.round(285 + Math.sin(performance.now() * 0.04) * 45)
          : Math.round(
              850 +
                Math.min(
                  1.16,
                  hydroLoad * 0.58 +
                    Math.abs(this.valveDrive) * 0.42 +
                    soilWeightLoad * 0.52 +
                    this.startupFlare * 0.42,
                ) *
                  1250,
            );
    const hydraulicBar =
      this.engineState === 'off'
        ? 0
        : this.engineState === 'starting'
          ? 14
          : Math.round(45 + hydroLoad * 215 + soilWeightLoad * 90);

    let missionProgressPct = 0;
    let missionCompleted = false;
    let missionMetricText = `${this.totalExcavatedM3.toFixed(1)} m³`;

    if (this.activeMission === 'sandbox') {
      const def = MISSIONS[0];
      missionProgressPct = Math.min(100, Math.round((this.totalExcavatedM3 / def.targetAmount) * 100));
      missionCompleted = this.totalExcavatedM3 >= def.targetAmount;
      missionMetricText = `${this.totalExcavatedM3.toFixed(1)} / ${def.targetAmount} m³`;
    } else if (this.activeMission === 'trench') {
      missionProgressPct = this.terrain.evaluateTrenchProgress();
      missionCompleted = missionProgressPct >= 88;
      missionMetricText = `${missionProgressPct}%`;
    } else if (this.activeMission === 'truck') {
      const effectivePct =
        this.truckDeliveredLoads >= 1
          ? 100
          : Math.min(100, Math.round((this.truckLoadedM3 / TRUCK_TARGET_M3) * 100));
      missionProgressPct = effectivePct;
      missionCompleted = this.truckDeliveredLoads >= 1 || this.truckLoadedM3 >= TRUCK_TARGET_M3;
      missionMetricText =
        this.truckDeliveredLoads > 0
          ? `${this.truckLoadedM3.toFixed(1)} / ${TRUCK_TARGET_M3.toFixed(1)} m³ · ${this.truckDeliveredLoads} rit`
          : `${this.truckLoadedM3.toFixed(1)} / ${TRUCK_TARGET_M3.toFixed(1)} m³`;
    } else if (this.activeMission === 'grading') {
      missionProgressPct = this.terrain.evaluateGradingProgress();
      missionCompleted = missionProgressPct >= 88;
      missionMetricText = `${missionProgressPct}%`;
    }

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
        : Math.abs(this.valveDrive * 5.2);

    this.onTelemetry({
      bucketLoadM3: this.bucketLoadM3,
      bucketCapacityM3: BUCKET_CAPACITY_M3,
      totalExcavatedM3: this.totalExcavatedM3,
      truckLoadedM3: this.truckLoadedM3,
      truckTargetM3: TRUCK_TARGET_M3,
      digDepthM,
      engineRpm:
        this.vehicleControlMode === 'truck'
          ? Math.round(900 + (Math.abs(this.truckSpeed) / 9.5) * 1450)
          : engineRpm,
      hydraulicBar,
      boomAngleDeg: Math.round(THREE.MathUtils.radToDeg(this.excavator.boomAngle)),
      stickAngleDeg: Math.round(THREE.MathUtils.radToDeg(this.excavator.stickAngle)),
      bucketAngleDeg: Math.round(THREE.MathUtils.radToDeg(this.excavator.bucketAngle)),
      swingAngleDeg: Math.round(((THREE.MathUtils.radToDeg(this.excavator.swingAngle) % 360) + 360) % 360),
      groundSlopeDeg: slopeDeg,
      soilTypeLabel: this.currentSoilType,
      missionProgressPct,
      missionCompleted,
      missionMetricText,
      speedKmh: activeSpeedKmh,
      cabDoorOpen: this.cabDoorOpen,
      workLightsOn: this.excavator.getWorkLights(),
      wiperActive: this.wiperActive,
      engineState: this.engineState,
      vehicleControlMode: this.vehicleControlMode,
      truckHaulState: this.truckHaulState,
      truckDeliveredLoads: this.truckDeliveredLoads,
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

  private binaryResolveJoint(safeVal: number, targetVal: number, jointIdx: 0 | 1 | 2 | 3): number {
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

      if (this.hasArmSelfCollision()) {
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
    this.dustSystem.dispose();
    this.environment.dispose();
    this.materials.dispose();
    this.audio.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
