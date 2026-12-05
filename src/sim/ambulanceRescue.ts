import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import {
  DynamicTerrain,
  GOLD_MINE_CENTER,
  HIGHWAY_HALF_WIDTH,
  getHighwayCenterX,
  getHighwayElevationY,
  isOnHighwayBridge,
  isOnRiverCorridor,
} from './terrainPhysics';
import { Obb2D, createObb2D, setObb2D, solveObbOverlap2D } from './vehicleCollision';
import { FleetVehicleCollider } from './projectVehicles';
import { PlayableTreeObstacle, SceneryObbCollider, StaticPoleObstacle } from './indonesianScenery';
import { PalmObstacle } from './palmPlantation';
import { DestructibleBarrierItem, FallableSmallTreeItem } from './destructibleProps';

export const EMERGENCY_DURATION_SEC = 60;

export interface DownedVictimSnapshot {
  x: number;
  z: number;
  yaw: number;
  helmet: 'white' | 'yellow' | 'blue';
  vest: 'orange' | 'lime';
}

export type AmbulancePhaseId =
  | 'idle'
  | 'arriving'
  | 'deploying'
  | 'loading'
  | 'closing'
  | 'departing';

export interface AmbulanceStatus {
  active: boolean;
  phase: AmbulancePhaseId;
  phaseLabel: string;
  remainingSec: number;
  victimLoadedOnStretcher: boolean;
  ambulanceX: number;
  ambulanceZ: number;
  victimX: number;
  victimZ: number;
  distanceToExcavator: number;
}

export interface AmbulanceObstacleContext {
  excChassisObb: Obb2D;
  excTurretObb: Obb2D;
  truckObb: Obb2D;
  officeObb: Obb2D;
  armPoints: readonly THREE.Vector3[];
  fleetColliders: readonly FleetVehicleCollider[];
  highwayTruckColliders: readonly SceneryObbCollider[];
  staticBuildingColliders: readonly SceneryObbCollider[];
  boulderObstacles: readonly { x: number; z: number; radius: number }[];
  fuelDrumCenters: readonly { x: number; y: number; z: number }[];
  standingPalms: readonly PalmObstacle[];
  fallenPalms?: readonly PalmObstacle[];
  playableTrees?: readonly PlayableTreeObstacle[];
  barriers: readonly DestructibleBarrierItem[];
  smallTrees: readonly FallableSmallTreeItem[];
  staticPoles: readonly StaticPoleObstacle[];
}

interface RoutePoint {
  x: number;
  z: number;
  maxSpeed: number;
  reverse: boolean;
}

const AMBULANCE_HALF_W = 1.15;
const AMBULANCE_MIN_L = -2.98;
const AMBULANCE_MAX_L = 3.00;

// Pre-allocated A* buffers (Quarry 81x89 = 7209 nodes max -> zero per-frame GC)
const Q_CELL = 1.5;
const Q_MIN_X = -75;
const Q_MIN_Z = -66;
const Q_COLS = 81; // -75 .. +45
const Q_ROWS = 89; // -66 .. +66
const G_CELL = 1.5;
const G_MIN_X = 72;
const G_MIN_Z = 0;
const G_COLS = 29; // 72 .. 114
const G_ROWS = 29; // 0 .. 42
const MAX_GRID_NODES = Q_COLS * Q_ROWS;

const _gridBlocked = new Uint8Array(MAX_GRID_NODES);
const _gridPenalty = new Float32Array(MAX_GRID_NODES);
const _gScore = new Float32Array(MAX_GRID_NODES);
const _fScore = new Float32Array(MAX_GRID_NODES);
const _parentIdx = new Int32Array(MAX_GRID_NODES);
const _closedSet = new Uint8Array(MAX_GRID_NODES);
const _heapNodes = new Int32Array(MAX_GRID_NODES);
let _heapSize = 0;

const _ambObb = createObb2D();
const _obsObb = createObb2D();
const _mtv = { x: 0, z: 0 };

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _vA = new THREE.Vector3();

function wrapAngleRad(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function pointNearObb2D(px: number, pz: number, obb: Obb2D, pad: number): boolean {
  const dx = px - obb.cx;
  const dz = pz - obb.cz;
  const localX = dx * obb.rx + dz * obb.rz;
  const localZ = dx * obb.fx + dz * obb.fz;
  return Math.abs(localX) < obb.hw + pad && Math.abs(localZ) < obb.hl + pad;
}

function isOnQuarryAccessRoad(x: number, z: number): boolean {
  return x >= 33.5 && x <= getHighwayCenterX(z) - 5.0 && Math.abs(z + 12) <= 4.3;
}

function isOnGoldMineAccessRamp(x: number, z: number): boolean {
  return x >= getHighwayCenterX(z) + 5.0 && x <= 93.0 && Math.abs(z - GOLD_MINE_CENTER.y) <= 3.8;
}

function isOnHighwayDeck(x: number, z: number): boolean {
  return Math.abs(x - getHighwayCenterX(z)) <= HIGHWAY_HALF_WIDTH - 0.85;
}

function createCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  anisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, w, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

function drawIslamicHospitalCrest(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
): void {
  // Emerald Islamic medallion circle
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#059669';
  ctx.fill();
  ctx.lineWidth = Math.max(3, r * 0.09);
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  // Subtle inner gold ring
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(2, r * 0.045);
  ctx.strokeStyle = '#fde68a';
  ctx.stroke();

  // White crescent moon (bulan sabit)
  ctx.beginPath();
  ctx.arc(cx - r * 0.08, cy, r * 0.48, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + r * 0.14, cy - r * 0.06, r * 0.39, 0, Math.PI * 2);
  ctx.fillStyle = '#059669';
  ctx.fill();

  // 8-point gold Islamic star beside crescent
  const sx = cx + r * 0.30;
  const sy = cy - r * 0.14;
  const srOuter = r * 0.20;
  const srInner = r * 0.085;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const rad = i % 2 === 0 ? srOuter : srInner;
    const ang = (i * Math.PI) / 8 - Math.PI / 2;
    const px = sx + Math.cos(ang) * rad;
    const py = sy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#fef08a';
  ctx.fill();

  // Small medical cross accent below crescent
  const mx = cx + r * 0.24;
  const my = cy + r * 0.30;
  const cw = r * 0.26;
  const ct = r * 0.09;
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(mx - cw * 0.5, my - ct * 0.5, cw, ct);
  ctx.fillRect(mx - ct * 0.5, my - cw * 0.5, ct, cw);
  ctx.restore();
}

export class AmbulanceRescueSystem {
  public readonly group = new THREE.Group();

  private readonly ambulanceGroup = new THREE.Group();
  private readonly leftRearDoorPivot = new THREE.Group();
  private readonly rightRearDoorPivot = new THREE.Group();
  private readonly wheels: THREE.Group[] = [];
  private readonly frontSteers: THREE.Group[] = [];

  // Flashing red emergency siren lights
  private readonly leftRedLightMat: THREE.MeshStandardMaterial;
  private readonly rightRedLightMat: THREE.MeshStandardMaterial;
  private readonly redSirenPointLight: THREE.PointLight;

  // Paramedic crew & stretcher ("brankar") + patient dummy
  private readonly stretcherGroup = new THREE.Group();
  private readonly patientOnStretcher = new THREE.Group();
  private readonly patientVestMesh: THREE.Mesh;
  private readonly patientHelmetMesh: THREE.Mesh;
  private readonly medicFront: THREE.Group;
  private readonly medicRear: THREE.Group;
  private readonly medicFrontLegL!: THREE.Group;
  private readonly medicFrontLegR!: THREE.Group;
  private readonly medicRearLegL!: THREE.Group;
  private readonly medicRearLegR!: THREE.Group;

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];
  private readonly ownTextures: THREE.Texture[] = [];

  private active = false;
  private phase: AmbulancePhaseId = 'idle';
  private timer = 0;
  private phaseTimer = 0;
  private victimX = 0;
  private victimZ = 0;
  private victimInGoldMine = false;

  private parkX = 0;
  private parkZ = 0;
  private parkYaw = 0;
  private ambYaw = 0;

  private curX = 0;
  private curZ = 0;
  private curSpeed = 0;
  private wheelSpin = 0;
  private steerAngle = 0;
  private victimLoaded = false;

  private readonly activePath: RoutePoint[] = [];
  private pathIdx = 0;
  private blockedTimer = 0;
  private replanCooldown = 0;
  private departRouteBuilt = false;

  constructor(materials: MaterialLibrary, maxAnisotropy: number) {
    this.group.visible = false;

    const whiteBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.08,
      roughness: 0.22,
      clearcoat: 0.85,
    });
    const emeraldTrimMat = new THREE.MeshStandardMaterial({
      color: 0x059669,
      roughness: 0.36,
      metalness: 0.14,
    });
    const redStripeMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.34,
      metalness: 0.14,
    });
    const interiorWallMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.65,
    });
    const chromeSteelMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      metalness: 0.82,
      roughness: 0.22,
    });

    this.leftRedLightMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff1111,
      emissiveIntensity: 0.2,
      roughness: 0.14,
      metalness: 0.1,
    });
    this.rightRedLightMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff1111,
      emissiveIntensity: 0.2,
      roughness: 0.14,
      metalness: 0.1,
    });

    // Dynamic canvas decals ("RS ISLAM" crest + "RUMAH SEHAT" rear & side typography)
    const sideDecalTex = createCanvasTexture(
      1024,
      384,
      (ctx, w, h) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);

        // Top & bottom crisp emergency bands
        ctx.fillStyle = '#059669';
        ctx.fillRect(0, 14, w, 28);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(0, h - 56, w, 26);
        ctx.fillStyle = '#059669';
        ctx.fillRect(0, h - 24, w, 16);

        // Islamic Hospital crest on the left
        drawIslamicHospitalCrest(ctx, 148, 192, 92);

        // Typography
        ctx.fillStyle = '#dc2626';
        ctx.font = '900 58px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('AMBULANS GAWAT DARURAT', 274, 128);

        ctx.fillStyle = '#065f46';
        ctx.font = '900 72px system-ui, -apple-system, sans-serif';
        ctx.fillText('RS ISLAM', 274, 214);

        ctx.fillStyle = '#0f172a';
        ctx.font = '800 54px system-ui, -apple-system, sans-serif';
        ctx.fillText('RUMAH SEHAT', 274, 286);
      },
      maxAnisotropy,
    );

    const rearDoorLeftTex = createCanvasTexture(
      512,
      768,
      (ctx, w, h) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);

        // Emergency stripes top & bottom
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(0, 26, w, 66);
        ctx.fillStyle = '#059669';
        ctx.fillRect(0, h - 120, w, 44);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(0, h - 68, w, 40);

        // Tinted rear door window upper area
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(46, 126, w - 92, 196);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 10;
        ctx.strokeRect(46, 126, w - 92, 196);

        // Left half of Islamic crest + text
        drawIslamicHospitalCrest(ctx, w * 0.5, 424, 72);

        ctx.fillStyle = '#065f46';
        ctx.font = '900 62px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('RS ISLAM', w * 0.5, 558);

        ctx.fillStyle = '#dc2626';
        ctx.font = '900 54px system-ui, -apple-system, sans-serif';
        ctx.fillText('RUMAH', w * 0.5, 622);
      },
      maxAnisotropy,
    );

    const rearDoorRightTex = createCanvasTexture(
      512,
      768,
      (ctx, w, h) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = '#dc2626';
        ctx.fillRect(0, 26, w, 66);
        ctx.fillStyle = '#059669';
        ctx.fillRect(0, h - 120, w, 44);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(0, h - 68, w, 40);

        ctx.fillStyle = '#1e293b';
        ctx.fillRect(46, 126, w - 92, 196);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 10;
        ctx.strokeRect(46, 126, w - 92, 196);

        drawIslamicHospitalCrest(ctx, w * 0.5, 424, 72);

        ctx.fillStyle = '#dc2626';
        ctx.font = '900 60px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('AMBULANS', w * 0.5, 558);

        ctx.fillStyle = '#0f172a';
        ctx.font = '900 56px system-ui, -apple-system, sans-serif';
        ctx.fillText('SEHAT', w * 0.5, 622);
      },
      maxAnisotropy,
    );

    const rearFullBannerTex = createCanvasTexture(
      1024,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#059669';
        ctx.fillRect(0, 0, w, 24);
        ctx.fillRect(0, h - 24, w, 24);
        drawIslamicHospitalCrest(ctx, 130, h * 0.5, 76);
        ctx.fillStyle = '#065f46';
        ctx.font = '900 74px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('RUMAH SEHAT · RS ISLAM', w * 0.55, 114);
        ctx.fillStyle = '#dc2626';
        ctx.font = '900 54px system-ui, -apple-system, sans-serif';
        ctx.fillText('AMBULANS 118 / 119', w * 0.55, 192);
      },
      maxAnisotropy,
    );

    const frontHoodTex = createCanvasTexture(
      512,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        drawIslamicHospitalCrest(ctx, w * 0.5, 72, 48);
        ctx.fillStyle = '#dc2626';
        ctx.font = '900 56px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('AMBULANS', w * 0.5, 174);
        ctx.fillStyle = '#059669';
        ctx.font = '800 34px system-ui, -apple-system, sans-serif';
        ctx.fillText('RS ISLAM · RUMAH SEHAT', w * 0.5, 224);
      },
      maxAnisotropy,
    );

    const sideDecalMat = new THREE.MeshStandardMaterial({ map: sideDecalTex, roughness: 0.30 });
    const rearLeftMat = new THREE.MeshStandardMaterial({ map: rearDoorLeftTex, roughness: 0.30 });
    const rearRightMat = new THREE.MeshStandardMaterial({ map: rearDoorRightTex, roughness: 0.30 });
    const rearBannerMat = new THREE.MeshStandardMaterial({ map: rearFullBannerTex, roughness: 0.30 });
    const hoodDecalMat = new THREE.MeshStandardMaterial({ map: frontHoodTex, roughness: 0.30 });
    const medicUniformMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
    const medicVestMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.55 });
    const stretcherMattressMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.65 });
    const patientVestMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.62 });
    const patientHelmetMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.28 });

    this.ownTextures.push(
      sideDecalTex,
      rearDoorLeftTex,
      rearDoorRightTex,
      rearFullBannerTex,
      frontHoodTex,
    );
    this.ownMaterials.push(
      whiteBodyMat,
      emeraldTrimMat,
      redStripeMat,
      interiorWallMat,
      chromeSteelMat,
      this.leftRedLightMat,
      this.rightRedLightMat,
      sideDecalMat,
      rearLeftMat,
      rearRightMat,
      rearBannerMat,
      hoodDecalMat,
      medicUniformMat,
      medicVestMat,
      stretcherMattressMat,
      patientVestMat,
      patientHelmetMat,
    );

    // Build Composite White Ambulance (+Z forward, -Z rear double doors)
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownGeometries.push(g);
      return g;
    };

    // Ground shadow
    const shadow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(3.5, 7.6).rotateX(-Math.PI / 2)),
      materials.contactShadow,
    );
    shadow.position.set(0, 0.04, 0.05);
    this.ambulanceGroup.add(shadow);

    // Lower ladder chassis & rear step bumper
    const chassis = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.02, 0.26, 6.20)), materials.darkChassis);
    chassis.position.set(0, 0.52, -0.05);
    chassis.castShadow = true;
    this.ambulanceGroup.add(chassis);

    const frontBumper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.26, 0.30, 0.24)), materials.darkChassis);
    frontBumper.position.set(0, 0.56, 3.06);
    const rearStepBumper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.26, 0.20, 0.30)), chromeSteelMat);
    rearStepBumper.position.set(0, 0.50, -3.14);
    this.ambulanceGroup.add(frontBumper, rearStepBumper);

    // Front Cab (+Z = +1.35 .. +3.02)
    const cabLower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.20, 0.92, 1.72)), whiteBodyMat);
    cabLower.position.set(0, 1.08, 2.16);
    cabLower.castShadow = true;
    const cabHoodDecal = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.48, 0.74)), hoodDecalMat);
    cabHoodDecal.position.set(0, 1.548, 2.52);
    cabHoodDecal.rotation.x = -Math.PI / 2;

    const cabBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.18, 1.05, 0.24)), whiteBodyMat);
    cabBack.position.set(0, 1.98, 1.38);
    const cabRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.16, 0.16, 1.24)), whiteBodyMat);
    cabRoof.position.set(0, 2.46, 1.88);
    cabRoof.castShadow = true;

    const windshield = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.94, 0.84)), materials.cabGlass);
    windshield.position.set(0, 1.96, 2.48);
    windshield.rotation.x = -0.34;
    const grille = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.42, 0.42, 0.08)), materials.darkChassis);
    grille.position.set(0, 0.96, 3.04);

    // Front headlights + dual flashing red grille strobes
    [-0.84, 0.84].forEach((hx) => {
      const hl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.18, 0.07)), materials.workLightEmissive);
      hl.position.set(hx, 1.02, 3.04);
      const mir = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.28, 0.12)), materials.darkChassis);
      mir.position.set(hx * 1.40, 1.84, 2.28);
      this.ambulanceGroup.add(hl, mir);
    });
    const frontLeftRedStrobe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.10, 0.06)),
      this.leftRedLightMat,
    );
    frontLeftRedStrobe.position.set(-0.34, 1.04, 3.07);
    const frontRightRedStrobe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.10, 0.06)),
      this.rightRedLightMat,
    );
    frontRightRedStrobe.position.set(0.34, 1.04, 3.07);
    this.ambulanceGroup.add(
      cabLower,
      cabHoodDecal,
      cabBack,
      cabRoof,
      windshield,
      grille,
      frontLeftRedStrobe,
      frontRightRedStrobe,
    );

    // Hollow Rear Patient Box Module (-3.02 .. +1.28, width 2.28, height 1.98) so doors open into a lit cabin!
    const boxLeftWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 1.96, 4.30)), whiteBodyMat);
    boxLeftWall.position.set(1.08, 1.62, -0.87);
    boxLeftWall.castShadow = true;
    const boxRightWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 1.96, 4.30)), whiteBodyMat);
    boxRightWall.position.set(-1.08, 1.62, -0.87);
    boxRightWall.castShadow = true;
    const boxFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.28, 0.14, 4.30)), interiorWallMat);
    boxFloor.position.set(0, 0.70, -0.87);
    const boxRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.30, 0.16, 4.32)), whiteBodyMat);
    boxRoof.position.set(0, 2.66, -0.87);
    boxRoof.castShadow = true;
    const boxFrontWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.26, 1.96, 0.14)), whiteBodyMat);
    boxFrontWall.position.set(0, 1.62, 1.22);

    // Side decals ("RS ISLAM / RUMAH SEHAT" + crescent-star emblem)
    const sidePanelGeo = trackGeo(new THREE.PlaneGeometry(4.06, 1.54));
    const sideRightPanel = new THREE.Mesh(sidePanelGeo, sideDecalMat);
    sideRightPanel.position.set(-1.148, 1.66, -0.87);
    sideRightPanel.rotation.y = -Math.PI / 2;
    const sideLeftPanel = new THREE.Mesh(sidePanelGeo, sideDecalMat);
    sideLeftPanel.position.set(1.148, 1.66, -0.87);
    sideLeftPanel.rotation.y = Math.PI / 2;

    // Upper rear roof fascia header ("RUMAH SEHAT · RS ISLAM") always visible even when doors swing wide open!
    const rearHeaderBanner = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(2.14, 0.44)),
      rearBannerMat,
    );
    rearHeaderBanner.position.set(0, 2.52, -3.038);
    rearHeaderBanner.rotation.y = Math.PI;

    // Patient cabinet + bright interior cabin lamp
    const interiorCabinet = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.46, 1.38, 3.6)),
      interiorWallMat,
    );
    interiorCabinet.position.set(-0.76, 1.44, -0.85);
    const interiorStripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.48, 0.12, 3.6)),
      emeraldTrimMat,
    );
    interiorStripe.position.set(-0.75, 1.38, -0.85);

    this.ambulanceGroup.add(
      boxLeftWall,
      boxRightWall,
      boxFloor,
      boxRoof,
      boxFrontWall,
      sideRightPanel,
      sideLeftPanel,
      rearHeaderBanner,
      interiorCabinet,
      interiorStripe,
    );

    // Hinged Double Rear Doors (-Z = -3.02)
    this.leftRearDoorPivot.position.set(1.06, 1.56, -3.01);
    const lDoorBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.04, 1.72, 0.08)), whiteBodyMat);
    lDoorBody.position.set(-0.52, 0, 0);
    lDoorBody.castShadow = true;
    const lDoorFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.00, 1.68)), rearLeftMat);
    lDoorFace.position.set(-0.52, 0, -0.044);
    lDoorFace.rotation.y = Math.PI;
    this.leftRearDoorPivot.add(lDoorBody, lDoorFace);

    this.rightRearDoorPivot.position.set(-1.06, 1.56, -3.01);
    const rDoorBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.04, 1.72, 0.08)), whiteBodyMat);
    rDoorBody.position.set(0.52, 0, 0);
    rDoorBody.castShadow = true;
    const rDoorFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.00, 1.68)), rearRightMat);
    rDoorFace.position.set(0.52, 0, -0.044);
    rDoorFace.rotation.y = Math.PI;
    this.rightRearDoorPivot.add(rDoorBody, rDoorFace);

    this.ambulanceGroup.add(this.leftRearDoorPivot, this.rightRearDoorPivot);

    // Flashing Alternating Red Roof Lightbar ("lampu sirine kelap kelip merah") + Rear Red Strobes
    const lightbarBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.76, 0.08, 0.34)),
      materials.darkChassis,
    );
    lightbarBase.position.set(0, 2.76, 1.06);
    const redPodGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.16, 0.32));
    const roofPodLeft = new THREE.Mesh(redPodGeo, this.leftRedLightMat);
    roofPodLeft.position.set(-0.54, 2.84, 1.06);
    const roofPodRight = new THREE.Mesh(redPodGeo, this.rightRedLightMat);
    roofPodRight.position.set(0.54, 2.84, 1.06);

    const rearStrobeGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.08));
    const rearStrobeL = new THREE.Mesh(rearStrobeGeo, this.leftRedLightMat);
    rearStrobeL.position.set(-0.88, 2.74, -3.05);
    const rearStrobeR = new THREE.Mesh(rearStrobeGeo, this.rightRedLightMat);
    rearStrobeR.position.set(0.88, 2.74, -3.05);

    this.redSirenPointLight = new THREE.PointLight(0xff1e1e, 0, 22, 1.7);
    this.redSirenPointLight.position.set(0, 3.25, 1.06);
    this.ambulanceGroup.add(
      lightbarBase,
      roofPodLeft,
      roofPodRight,
      rearStrobeL,
      rearStrobeR,
      this.redSirenPointLight,
    );

    // 4 Ambulance Wheels
    const tireGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 18).rotateZ(Math.PI / 2));
    const rimGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.30, 14).rotateZ(Math.PI / 2));
    [
      [-1.02, 2.15, true],
      [1.02, 2.15, true],
      [-1.02, -1.75, false],
      [1.02, -1.75, false],
    ].forEach(([wx, wz, isFront]) => {
      const steer = new THREE.Group();
      steer.position.set(wx as number, 0.42, wz as number);
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, materials.tireRubber);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, chromeSteelMat);
      wg.add(tire, rim);
      steer.add(wg);
      this.ambulanceGroup.add(steer);
      this.wheels.push(wg);
      if (isFront) this.frontSteers.push(steer);
    });

    this.group.add(this.ambulanceGroup);

    // Stretcher ("Brankar") + Carried Patient Silhouette + 2 Paramedics
    const frameMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.68, 0.08, 1.98)),
      chromeSteelMat,
    );
    frameMesh.position.y = 0.72;
    const mattress = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.62, 0.12, 1.88)),
      stretcherMattressMat,
    );
    mattress.position.y = 0.80;
    const pillow = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.44, 0.10, 0.34)),
      medicUniformMat,
    );
    pillow.position.set(0, 0.90, 0.72);
    [
      [-0.28, 0.72],
      [0.28, 0.72],
      [-0.28, -0.72],
      [0.28, -0.72],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.68, 8)), chromeSteelMat);
      leg.position.set(lx, 0.36, lz);
      const sw = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 10).rotateZ(Math.PI / 2)),
        materials.darkChassis,
      );
      sw.position.set(lx, 0.075, lz);
      this.stretcherGroup.add(leg, sw);
    });
    this.stretcherGroup.add(frameMesh, mattress, pillow);

    // Patient dummy lying on stretcher (matching injured worker vest & helmet)
    const pLegs = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.18, 0.86)), materials.operatorSuit);
    pLegs.position.set(0, 0.94, -0.34);
    this.patientVestMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.38, 0.22, 0.56)),
      patientVestMat,
    );
    this.patientVestMesh.position.set(0, 0.96, 0.32);
    const pHead = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 10, 8)), materials.operatorSkin);
    pHead.position.set(0, 0.99, 0.70);
    this.patientHelmetMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.125, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)),
      patientHelmetMat,
    );
    this.patientHelmetMesh.position.set(0, 1.01, 0.72);
    this.patientOnStretcher.add(pLegs, this.patientVestMesh, pHead, this.patientHelmetMesh);
    this.patientOnStretcher.visible = false;
    this.stretcherGroup.add(this.patientOnStretcher);

    // Helper to build animated paramedic
    const buildParamedic = (): {
      root: THREE.Group;
      legL: THREE.Group;
      legR: THREE.Group;
    } => {
      const root = new THREE.Group();
      const legGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.054, 0.76, 8).translate(0, -0.38, 0));
      const legL = new THREE.Group();
      legL.position.set(0.10, 0.78, 0);
      legL.add(new THREE.Mesh(legGeo, materials.darkChassis));
      const legR = new THREE.Group();
      legR.position.set(-0.10, 0.78, 0);
      legR.add(new THREE.Mesh(legGeo, materials.darkChassis));

      const torso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.52, 0.24)), medicUniformMat);
      torso.position.set(0, 1.06, 0);
      torso.castShadow = true;
      const vest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.40, 0.40, 0.26)), medicVestMat);
      vest.position.set(0, 1.04, 0);

      const armGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.040, 0.50, 8).rotateX(Math.PI * 0.38));
      const armL = new THREE.Mesh(armGeo, medicUniformMat);
      armL.position.set(0.24, 1.12, 0.18);
      const armR = new THREE.Mesh(armGeo, medicUniformMat);
      armR.position.set(-0.24, 1.12, 0.18);

      const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 10, 8)), materials.operatorSkin);
      head.position.set(0, 1.44, 0);
      const cap = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.115, 0.118, 0.10, 10)),
        medicVestMat,
      );
      cap.position.set(0, 1.52, 0);
      root.add(legL, legR, torso, vest, armL, armR, head, cap);
      return { root, legL, legR };
    };

    const m1 = buildParamedic();
    this.medicFront = m1.root;
    this.medicFrontLegL = m1.legL;
    this.medicFrontLegR = m1.legR;

    const m2 = buildParamedic();
    this.medicRear = m2.root;
    this.medicRearLegL = m2.legL;
    this.medicRearLegR = m2.legR;

    this.group.add(this.stretcherGroup, this.medicFront, this.medicRear);
  }

  public startEvacuation(
    victim: DownedVictimSnapshot,
    terrain: DynamicTerrain,
    obstacles?: AmbulanceObstacleContext,
  ): void {
    this.active = true;
    this.phase = 'arriving';
    this.timer = 0;
    this.phaseTimer = 0;
    this.victimLoaded = false;
    this.victimX = victim.x;
    this.victimZ = victim.z;
    this.victimInGoldMine = victim.x > 74;
    this.curSpeed = 9.0;
    this.steerAngle = 0;
    this.blockedTimer = 0;
    this.replanCooldown = 0;
    this.departRouteBuilt = false;

    (this.patientVestMesh.material as THREE.MeshStandardMaterial).color.setHex(
      victim.vest === 'lime' ? 0xa3e635 : 0xf97316,
    );
    (this.patientHelmetMesh.material as THREE.MeshStandardMaterial).color.setHex(
      victim.helmet === 'white' ? 0xf8fafc : victim.helmet === 'blue' ? 0x0284c7 : 0xfacc15,
    );

    // Build real road approach starting from Jalan Raya Southbound (left/west lane, z = -96)
    this.buildArrivingPath(terrain, obstacles);

    const startPt = this.activePath[0];
    this.curX = startPt ? startPt.x : getHighwayCenterX(-96) - 3.25;
    this.curZ = startPt ? startPt.z : -96;
    const nextPt = this.activePath[1];
    this.ambYaw = nextPt ? Math.atan2(nextPt.x - this.curX, nextPt.z - this.curZ) : 0;
    this.pathIdx = this.activePath.length > 1 ? 1 : 0;

    this.snapAmbulanceToTerrain(terrain);
    this.leftRearDoorPivot.rotation.y = 0;
    this.rightRearDoorPivot.rotation.y = 0;
    this.stretcherGroup.visible = false;
    this.medicFront.visible = false;
    this.medicRear.visible = false;
    this.patientOnStretcher.visible = false;
    this.group.visible = true;
  }

  private pushHeap(idx: number): void {
    let i = _heapSize++;
    _heapNodes[i] = idx;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (_fScore[_heapNodes[p]] <= _fScore[_heapNodes[i]]) break;
      const tmp = _heapNodes[p];
      _heapNodes[p] = _heapNodes[i];
      _heapNodes[i] = tmp;
      i = p;
    }
  }

  private popHeap(): number {
    const top = _heapNodes[0];
    const last = _heapNodes[--_heapSize];
    if (_heapSize > 0) {
      _heapNodes[0] = last;
      let i = 0;
      const half = _heapSize >> 1;
      while (i < half) {
        let left = (i << 1) + 1;
        const right = left + 1;
        if (right < _heapSize && _fScore[_heapNodes[right]] < _fScore[_heapNodes[left]]) {
          left = right;
        }
        if (_fScore[last] <= _fScore[_heapNodes[left]]) break;
        _heapNodes[i] = _heapNodes[left];
        i = left;
      }
      _heapNodes[i] = last;
    }
    return top;
  }

  private isPointBlockedByObstacles(
    px: number,
    pz: number,
    pad: number,
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
    allowVictimMargin: boolean,
  ): boolean {
    if (!isOnHighwayBridge(px, pz) && isOnRiverCorridor(px, pz, 0.9)) {
      return true;
    }
    if (!allowVictimMargin && Math.hypot(px - this.victimX, pz - this.victimZ) < 1.95) {
      return true;
    }
    if (!obstacles) return false;

    if (
      pointNearObb2D(px, pz, obstacles.excChassisObb, pad) ||
      pointNearObb2D(px, pz, obstacles.excTurretObb, pad) ||
      pointNearObb2D(px, pz, obstacles.truckObb, pad) ||
      pointNearObb2D(px, pz, obstacles.officeObb, pad)
    ) {
      return true;
    }

    for (let i = 0; i < obstacles.fleetColliders.length; i++) {
      const f = obstacles.fleetColliders[i];
      if (Math.hypot(px - f.x, pz - f.z) > 8.0) continue;
      setObb2D(_obsObb, f.x, f.z, f.yaw, f.halfW, f.minL, f.maxL);
      if (pointNearObb2D(px, pz, _obsObb, pad)) return true;
    }

    for (let i = 0; i < obstacles.staticBuildingColliders.length; i++) {
      const b = obstacles.staticBuildingColliders[i];
      if (Math.hypot(px - b.x, pz - b.z) > 10.0) continue;
      setObb2D(_obsObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
      if (pointNearObb2D(px, pz, _obsObb, pad)) return true;
    }

    for (let i = 0; i < obstacles.barriers.length; i++) {
      const br = obstacles.barriers[i];
      if (br.damaged) continue;
      if (Math.hypot(px - br.baseX, pz - br.baseZ) > 5.0) continue;
      setObb2D(_obsObb, br.baseX, br.baseZ, br.baseYaw, br.halfW, -br.halfD, br.halfD);
      if (pointNearObb2D(px, pz, _obsObb, pad)) return true;
    }

    for (let i = 0; i < obstacles.armPoints.length; i++) {
      const pt = obstacles.armPoints[i];
      const gy = terrain.getHeightAt(pt.x, pt.z);
      if (pt.y > gy + 2.75) continue;
      if (Math.hypot(px - pt.x, pz - pt.z) < 0.65 + pad) return true;
    }

    for (let i = 0; i < obstacles.boulderObstacles.length; i++) {
      const b = obstacles.boulderObstacles[i];
      if (Math.hypot(px - b.x, pz - b.z) < b.radius + pad) return true;
    }

    for (let i = 0; i < obstacles.fuelDrumCenters.length; i++) {
      const d = obstacles.fuelDrumCenters[i];
      if (Math.hypot(px - d.x, pz - d.z) < 0.48 + pad) return true;
    }

    for (let i = 0; i < obstacles.standingPalms.length; i++) {
      const p = obstacles.standingPalms[i];
      if (Math.hypot(px - p.x, pz - p.z) < p.radius + pad) return true;
    }

    if (obstacles.fallenPalms) {
      for (let i = 0; i < obstacles.fallenPalms.length; i++) {
        const fp = obstacles.fallenPalms[i];
        if (Math.hypot(px - fp.x, pz - fp.z) < fp.radius + pad) return true;
      }
    }

    if (obstacles.playableTrees) {
      for (let i = 0; i < obstacles.playableTrees.length; i++) {
        const tr = obstacles.playableTrees[i];
        if (Math.hypot(px - tr.x, pz - tr.z) < tr.radius + pad) return true;
      }
    }

    for (let i = 0; i < obstacles.smallTrees.length; i++) {
      const t = obstacles.smallTrees[i];
      if (t.felled) continue;
      if (Math.hypot(px - t.x, pz - t.z) < t.radius + pad) return true;
    }

    for (let i = 0; i < obstacles.staticPoles.length; i++) {
      const sp = obstacles.staticPoles[i];
      if (Math.hypot(px - sp.x, pz - sp.z) < sp.radius + pad) return true;
    }

    return false;
  }

  private isObbClear(
    cx: number,
    cz: number,
    yaw: number,
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
    extraPad = 0.14,
  ): boolean {
    setObb2D(
      _ambObb,
      cx,
      cz,
      yaw,
      AMBULANCE_HALF_W + extraPad,
      AMBULANCE_MIN_L - extraPad,
      AMBULANCE_MAX_L + extraPad,
    );

    // Check terrain slope across corners so ambulance never parks inside cliff, river channel or deep cut wall
    if (!isOnHighwayBridge(cx, cz) && isOnRiverCorridor(cx, cz, 1.35)) {
      return false;
    }
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const hl = 2.4;
    const hw = 1.05;
    const hF = terrain.getDriveableSurfaceY(cx + sinY * hl, cz + cosY * hl);
    const hB = terrain.getDriveableSurfaceY(cx - sinY * hl, cz - cosY * hl);
    const hL = terrain.getDriveableSurfaceY(cx + cosY * hw, cz - sinY * hw);
    const hR = terrain.getDriveableSurfaceY(cx - cosY * hw, cz + sinY * hw);
    const maxSpanDiff = Math.max(Math.abs(hF - hB), Math.abs(hL - hR) * 1.45);
    if (maxSpanDiff > 1.25 && !isOnQuarryAccessRoad(cx, cz) && !isOnGoldMineAccessRamp(cx, cz)) {
      return false;
    }

    // Highway guardrail & mountain wall protection
    const roadX = getHighwayCenterX(cz);
    const inQuarryGap = cz >= -18.5 && cz <= -5.5;
    if (!inQuarryGap && Math.abs(cx - (roadX - HIGHWAY_HALF_WIDTH - 0.45)) < AMBULANCE_HALF_W + 0.35) {
      return false;
    }
    if (cx > roadX + HIGHWAY_HALF_WIDTH + 0.55 && Math.abs(cz - GOLD_MINE_CENTER.y) > 3.6 && cx < 82) {
      return false;
    }

    // Never park directly over the victim
    if (pointNearObb2D(this.victimX, this.victimZ, _ambObb, 0.75)) {
      return false;
    }

    if (!obstacles) return true;

    if (
      solveObbOverlap2D(_ambObb, obstacles.excChassisObb, _mtv) ||
      solveObbOverlap2D(_ambObb, obstacles.excTurretObb, _mtv) ||
      solveObbOverlap2D(_ambObb, obstacles.truckObb, _mtv) ||
      solveObbOverlap2D(_ambObb, obstacles.officeObb, _mtv)
    ) {
      return false;
    }

    for (let i = 0; i < obstacles.fleetColliders.length; i++) {
      const f = obstacles.fleetColliders[i];
      if (Math.hypot(cx - f.x, cz - f.z) > 10) continue;
      setObb2D(_obsObb, f.x, f.z, f.yaw, f.halfW, f.minL, f.maxL);
      if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) return false;
    }

    for (let i = 0; i < obstacles.staticBuildingColliders.length; i++) {
      const b = obstacles.staticBuildingColliders[i];
      if (Math.hypot(cx - b.x, cz - b.z) > 12) continue;
      setObb2D(_obsObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
      if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) return false;
    }

    for (let i = 0; i < obstacles.barriers.length; i++) {
      const br = obstacles.barriers[i];
      if (br.damaged) continue;
      if (Math.hypot(cx - br.baseX, cz - br.baseZ) > 7) continue;
      setObb2D(_obsObb, br.baseX, br.baseZ, br.baseYaw, br.halfW, -br.halfD, br.halfD);
      if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) return false;
    }

    const ambBaseY = terrain.getDriveableSurfaceY(cx, cz);
    for (let i = 0; i < obstacles.armPoints.length; i++) {
      const pt = obstacles.armPoints[i];
      if (pt.y > ambBaseY + 2.75) continue;
      if (pointNearObb2D(pt.x, pt.z, _ambObb, 0.35)) return false;
    }

    for (let i = 0; i < obstacles.boulderObstacles.length; i++) {
      const b = obstacles.boulderObstacles[i];
      if (Math.hypot(cx - b.x, cz - b.z) > 6.5) continue;
      if (pointNearObb2D(b.x, b.z, _ambObb, b.radius)) return false;
    }

    for (let i = 0; i < obstacles.fuelDrumCenters.length; i++) {
      const d = obstacles.fuelDrumCenters[i];
      if (Math.hypot(cx - d.x, cz - d.z) > 5.0) continue;
      if (pointNearObb2D(d.x, d.z, _ambObb, 0.45)) return false;
    }

    for (let i = 0; i < obstacles.standingPalms.length; i++) {
      const p = obstacles.standingPalms[i];
      if (Math.hypot(cx - p.x, cz - p.z) > 5.5) continue;
      if (pointNearObb2D(p.x, p.z, _ambObb, p.radius)) return false;
    }

    if (obstacles.fallenPalms) {
      for (let i = 0; i < obstacles.fallenPalms.length; i++) {
        const fp = obstacles.fallenPalms[i];
        if (Math.hypot(cx - fp.x, cz - fp.z) > 5.5) continue;
        if (pointNearObb2D(fp.x, fp.z, _ambObb, fp.radius)) return false;
      }
    }

    if (obstacles.playableTrees) {
      for (let i = 0; i < obstacles.playableTrees.length; i++) {
        const tr = obstacles.playableTrees[i];
        if (Math.hypot(cx - tr.x, cz - tr.z) > 5.5) continue;
        if (pointNearObb2D(tr.x, tr.z, _ambObb, tr.radius)) return false;
      }
    }

    for (let i = 0; i < obstacles.smallTrees.length; i++) {
      const t = obstacles.smallTrees[i];
      if (t.felled) continue;
      if (Math.hypot(cx - t.x, cz - t.z) > 5.5) continue;
      if (pointNearObb2D(t.x, t.z, _ambObb, t.radius)) return false;
    }

    for (let i = 0; i < obstacles.staticPoles.length; i++) {
      const sp = obstacles.staticPoles[i];
      if (Math.hypot(cx - sp.x, cz - sp.z) > 5.0) continue;
      if (pointNearObb2D(sp.x, sp.z, _ambObb, sp.radius)) return false;
    }

    return true;
  }

  private isSegmentClear(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    pad: number,
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
    isGoldMine: boolean,
  ): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(dist / 0.75));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const roadX = getHighwayCenterX(pz);
      const onAccess = isOnQuarryAccessRoad(px, pz) || isOnGoldMineAccessRamp(px, pz);

      if (!isGoldMine && px > roadX - HIGHWAY_HALF_WIDTH - 0.8 && !onAccess) return false;
      if (!isOnHighwayBridge(px, pz) && isOnRiverCorridor(px, pz, 0.9)) return false;
      if (this.isPointBlockedByObstacles(px, pz, pad, terrain, obstacles, false)) return false;

      if (!onAccess) {
        const hc = terrain.getDriveableSurfaceY(px, pz);
        const h1 = terrain.getDriveableSurfaceY(px + 1.2, pz);
        const h2 = terrain.getDriveableSurfaceY(px - 1.2, pz);
        const h3 = terrain.getDriveableSurfaceY(px, pz + 1.2);
        const h4 = terrain.getDriveableSurfaceY(px, pz - 1.2);
        const diff = Math.max(Math.abs(hc - h1), Math.abs(hc - h2), Math.abs(hc - h3), Math.abs(hc - h4));
        if (diff > 0.72) return false;
      }
    }
    return true;
  }

  private buildGridAndRunAStar(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
    pad: number,
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
    isGoldMine: boolean,
    outPoints: Array<{ x: number; z: number }>,
  ): boolean {
    outPoints.length = 0;
    const minX = isGoldMine ? G_MIN_X : Q_MIN_X;
    const minZ = isGoldMine ? G_MIN_Z : Q_MIN_Z;
    const cols = isGoldMine ? G_COLS : Q_COLS;
    const rows = isGoldMine ? G_ROWS : Q_ROWS;
    const cell = isGoldMine ? G_CELL : Q_CELL;
    const total = cols * rows;

    const sc = THREE.MathUtils.clamp(Math.round((startX - minX) / cell), 0, cols - 1);
    const sr = THREE.MathUtils.clamp(Math.round((startZ - minZ) / cell), 0, rows - 1);
    const gc = THREE.MathUtils.clamp(Math.round((goalX - minX) / cell), 0, cols - 1);
    const gr = THREE.MathUtils.clamp(Math.round((goalZ - minZ) / cell), 0, rows - 1);
    const sIdx = sr * cols + sc;
    const gIdx = gr * cols + gc;

    for (let r = 0; r < rows; r++) {
      const wz = minZ + r * cell;
      const roadX = getHighwayCenterX(wz);
      for (let c = 0; c < cols; c++) {
        const wx = minX + c * cell;
        const idx = r * cols + c;
        _closedSet[idx] = 0;
        _gScore[idx] = 1e9;
        _parentIdx[idx] = -1;

        const onAccess = isOnQuarryAccessRoad(wx, wz) || isOnGoldMineAccessRamp(wx, wz);
        let blocked = false;
        let penalty = 0;

        if (!isGoldMine && wx > roadX - HIGHWAY_HALF_WIDTH - 0.8 && !onAccess) {
          blocked = true;
        } else if (isGoldMine && wx < roadX + HIGHWAY_HALF_WIDTH && !onAccess) {
          blocked = true;
        } else if (!isOnHighwayBridge(wx, wz) && isOnRiverCorridor(wx, wz, 0.9)) {
          blocked = true;
        }

        if (!blocked) {
          const hc = terrain.getDriveableSurfaceY(wx, wz);
          const hx1 = terrain.getDriveableSurfaceY(wx + cell, wz);
          const hx2 = terrain.getDriveableSurfaceY(wx - cell, wz);
          const hz1 = terrain.getDriveableSurfaceY(wx, wz + cell);
          const hz2 = terrain.getDriveableSurfaceY(wx, wz - cell);
          const diff = Math.max(
            Math.abs(hc - hx1),
            Math.abs(hc - hx2),
            Math.abs(hc - hz1),
            Math.abs(hc - hz2),
          );
          if (diff > 0.78 && !onAccess) {
            blocked = true;
          } else {
            penalty = diff * 4.2 + (hc < -0.8 ? Math.min(7.5, (-0.8 - hc) * 3.5) : 0);
          }
        }

        if (!blocked && this.isPointBlockedByObstacles(wx, wz, pad, terrain, obstacles, false)) {
          blocked = true;
        }

        _gridBlocked[idx] = blocked ? 1 : 0;
        _gridPenalty[idx] = penalty;
      }
    }

    // Ensure start & goal cells themselves are never deadlocked if slightly inside padding
    _gridBlocked[sIdx] = 0;
    _gridBlocked[gIdx] = 0;

    _heapSize = 0;
    _gScore[sIdx] = 0;
    _fScore[sIdx] = Math.hypot((gc - sc) * cell, (gr - sr) * cell);
    this.pushHeap(sIdx);

    const dirs: ReadonlyArray<readonly [number, number, number]> = [
      [1, 0, cell],
      [-1, 0, cell],
      [0, 1, cell],
      [0, -1, cell],
      [1, 1, cell * 1.4142],
      [1, -1, cell * 1.4142],
      [-1, 1, cell * 1.4142],
      [-1, -1, cell * 1.4142],
    ];

    let found = false;
    while (_heapSize > 0) {
      const cur = this.popHeap();
      if (cur === gIdx) {
        found = true;
        break;
      }
      if (_closedSet[cur]) continue;
      _closedSet[cur] = 1;

      const cr = Math.floor(cur / cols);
      const cc = cur - cr * cols;
      const curG = _gScore[cur];

      for (let d = 0; d < 8; d++) {
        const dc = dirs[d][0];
        const dr = dirs[d][1];
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nIdx = nr * cols + nc;
        if (_closedSet[nIdx] || _gridBlocked[nIdx]) continue;
        // Prevent cutting corners diagonally through adjacent blocked cells
        if (dc !== 0 && dr !== 0) {
          if (_gridBlocked[cr * cols + nc] || _gridBlocked[nr * cols + cc]) continue;
        }

        const stepCost = dirs[d][2] + _gridPenalty[nIdx] * 0.45;
        const tentG = curG + stepCost;
        if (tentG < _gScore[nIdx]) {
          _gScore[nIdx] = tentG;
          _parentIdx[nIdx] = cur;
          _fScore[nIdx] = tentG + Math.hypot((gc - nc) * cell, (gr - nr) * cell);
          this.pushHeap(nIdx);
        }
      }
    }

    if (!found || total === 0) return false;

    const raw: Array<{ x: number; z: number }> = [];
    let trace = gIdx;
    let guard = 0;
    while (trace !== -1 && guard++ < total) {
      const tr = Math.floor(trace / cols);
      const tc = trace - tr * cols;
      raw.push({ x: minX + tc * cell, z: minZ + tr * cell });
      if (trace === sIdx) break;
      trace = _parentIdx[trace];
    }
    raw.reverse();
    if (raw.length > 0) {
      raw[0] = { x: startX, z: startZ };
      raw[raw.length - 1] = { x: goalX, z: goalZ };
    }

    // String-pull smoothing preserving continuous obstacle clearance
    if (raw.length <= 2) {
      for (let i = 0; i < raw.length; i++) outPoints.push(raw[i]);
      return true;
    }

    let anchor = 0;
    outPoints.push(raw[0]);
    while (anchor < raw.length - 1) {
      let furthest = anchor + 1;
      for (let probe = raw.length - 1; probe > anchor + 1; probe--) {
        if (
          this.isSegmentClear(
            raw[anchor].x,
            raw[anchor].z,
            raw[probe].x,
            raw[probe].z,
            pad,
            terrain,
            obstacles,
            isGoldMine,
          )
        ) {
          furthest = probe;
          break;
        }
      }
      outPoints.push(raw[furthest]);
      anchor = furthest;
    }

    return true;
  }

  private buildArrivingPath(
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
  ): void {
    this.activePath.length = 0;
    const isGold = this.victimInGoldMine;

    // 1. Jalan Raya Southbound approach (Indonesian left/west lane matches Southbound highway trucks)
    if (isGold) {
      const zStops = [-96, -80, -64, -48, -32, -16, -2, 10, 18.5];
      for (let i = 0; i < zStops.length; i++) {
        const z = zStops[i];
        this.activePath.push({
          x: getHighwayCenterX(z) - 3.25,
          z,
          maxSpeed: i >= zStops.length - 2 ? 9.5 : 14.0,
          reverse: false,
        });
      }
      // Cross highway into Gold Mine Ramp at z = 22
      this.activePath.push(
        { x: getHighwayCenterX(21.6) + 0.5, z: 21.6, maxSpeed: 7.5, reverse: false },
        { x: getHighwayCenterX(22.0) + 4.5, z: 22.0, maxSpeed: 6.5, reverse: false },
        { x: 82.5, z: 22.0, maxSpeed: 5.5, reverse: false },
        { x: 89.5, z: 22.0, maxSpeed: 5.0, reverse: false },
      );
    } else {
      const zStops = [-96, -80, -64, -48, -34, -22, -14.8];
      for (let i = 0; i < zStops.length; i++) {
        const z = zStops[i];
        this.activePath.push({
          x: getHighwayCenterX(z) - 3.25,
          z,
          maxSpeed: i >= zStops.length - 2 ? 9.5 : 14.0,
          reverse: false,
        });
      }
      // Turn right onto paved bell-mouth & Quarry Access Connector Road (z = -12)
      this.activePath.push(
        { x: getHighwayCenterX(-12.4) - 5.4, z: -12.3, maxSpeed: 8.5, reverse: false },
        { x: getHighwayCenterX(-12.0) - 8.5, z: -12.0, maxSpeed: 8.0, reverse: false },
        { x: 52.5, z: -12.0, maxSpeed: 8.0, reverse: false },
        { x: 43.0, z: -12.0, maxSpeed: 7.5, reverse: false },
        { x: 35.5, z: -12.0, maxSpeed: 6.8, reverse: false },
      );
    }

    const hub = this.activePath[this.activePath.length - 1];
    const baseAngleToHub = Math.atan2(hub.z - this.victimZ, hub.x - this.victimX);

    // 2. Search best obstacle-free parking slot around victim + valid A* route from road hub
    const radii = [5.4, 6.5, 7.8, 9.4, 11.2];
    const pads = [1.45, 1.24];
    const aStarPts: Array<{ x: number; z: number }> = [];

    let chosen = false;
    let chosenParkX = hub.x;
    let chosenParkZ = hub.z;
    let chosenParkYaw = 0;
    let chosenUseReversePark = false;
    let chosenPath: Array<{ x: number; z: number }> = [];

    for (let pPass = 0; pPass < pads.length && !chosen; pPass++) {
      const pad = pads[pPass];
      for (let rIdx = 0; rIdx < radii.length && !chosen; rIdx++) {
        const r = radii[rIdx];
        for (let aStep = 0; aStep < 16; aStep++) {
          const offsetAng = (aStep % 2 === 0 ? 1 : -1) * Math.ceil(aStep / 2) * ((Math.PI * 2) / 16);
          const ang = baseAngleToHub + offsetAng;
          const px = this.victimX + Math.cos(ang) * r;
          const pz = this.victimZ + Math.sin(ang) * r;

          if (isGold) {
            if (px < 78 || px > 110 || pz < 4 || pz > 38) continue;
          } else {
            if (px < -70 || px > 40 || pz < -60 || pz > 60) continue;
          }

          // Ideal parking yaw faces AWAY from victim so rear doors (-Z) open directly toward victim
          const pYaw = Math.atan2(px - this.victimX, pz - this.victimZ);
          if (!this.isObbClear(px, pz, pYaw, terrain, obstacles, 0.16)) continue;

          // Verify stretcher line-of-sight between rear double doors and victim is clear
          const rearX = px - Math.sin(pYaw) * 3.2;
          const rearZ = pz - Math.cos(pYaw) * 3.2;
          if (!this.isSegmentClear(rearX, rearZ, this.victimX, this.victimZ, 0.45, terrain, obstacles, isGold)) {
            continue;
          }

          // Prefer reverse-in parking via a 4.4m forward staging point so rear doors aim at victim
          const stX = px + Math.sin(pYaw) * 4.4;
          const stZ = pz + Math.cos(pYaw) * 4.4;
          if (
            this.isObbClear(stX, stZ, pYaw, terrain, obstacles, 0.14) &&
            this.isSegmentClear(stX, stZ, px, pz, pad * 0.92, terrain, obstacles, isGold) &&
            this.buildGridAndRunAStar(hub.x, hub.z, stX, stZ, pad, terrain, obstacles, isGold, aStarPts)
          ) {
            chosen = true;
            chosenParkX = px;
            chosenParkZ = pz;
            chosenParkYaw = pYaw;
            chosenUseReversePark = true;
            chosenPath = aStarPts.slice();
            break;
          }

          // Fallback: pull directly forward into park spot if backing staging was against a bank/wall
          if (this.buildGridAndRunAStar(hub.x, hub.z, px, pz, pad, terrain, obstacles, isGold, aStarPts)) {
            chosen = true;
            chosenParkX = px;
            chosenParkZ = pz;
            chosenParkYaw = pYaw;
            chosenUseReversePark = false;
            chosenPath = aStarPts.slice();
            break;
          }
        }
      }
    }

    if (chosen) {
      this.parkX = chosenParkX;
      this.parkZ = chosenParkZ;
      this.parkYaw = chosenParkYaw;
      for (let i = 1; i < chosenPath.length; i++) {
        this.activePath.push({
          x: chosenPath[i].x,
          z: chosenPath[i].z,
          maxSpeed: i === chosenPath.length - 1 ? 4.2 : 6.2,
          reverse: false,
        });
      }
      if (chosenUseReversePark) {
        this.activePath.push({
          x: chosenParkX,
          z: chosenParkZ,
          maxSpeed: 2.3,
          reverse: true,
        });
      }
    } else {
      // Safe fallback: stop at the closest road-connected clear spot (never clip any obstacle!)
      this.parkX = hub.x;
      this.parkZ = hub.z;
      this.parkYaw = Math.atan2(hub.x - this.victimX, hub.z - this.victimZ);
    }
  }

  private buildDepartingPath(
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
  ): void {
    this.activePath.length = 0;
    const isGold = this.victimInGoldMine;
    const hubX = isGold ? 89.5 : 35.5;
    const hubZ = isGold ? 22.0 : -12.0;

    // Pull out cleanly along current heading before A* turn if needed
    const sinY = Math.sin(this.ambYaw);
    const cosY = Math.cos(this.ambYaw);
    let aStarStartX = this.curX;
    let aStarStartZ = this.curZ;

    const fwdOutX = this.curX + sinY * 4.0;
    const fwdOutZ = this.curZ + cosY * 4.0;
    const backOutX = this.curX - sinY * 4.0;
    const backOutZ = this.curZ - cosY * 4.0;

    if (this.isObbClear(fwdOutX, fwdOutZ, this.ambYaw, terrain, obstacles, 0.12)) {
      this.activePath.push({ x: fwdOutX, z: fwdOutZ, maxSpeed: 3.6, reverse: false });
      aStarStartX = fwdOutX;
      aStarStartZ = fwdOutZ;
    } else if (this.isObbClear(backOutX, backOutZ, this.ambYaw, terrain, obstacles, 0.12)) {
      this.activePath.push({ x: backOutX, z: backOutZ, maxSpeed: 2.6, reverse: true });
      aStarStartX = backOutX;
      aStarStartZ = backOutZ;
    }

    const aStarPts: Array<{ x: number; z: number }> = [];
    const found =
      this.buildGridAndRunAStar(aStarStartX, aStarStartZ, hubX, hubZ, 1.42, terrain, obstacles, isGold, aStarPts) ||
      this.buildGridAndRunAStar(aStarStartX, aStarStartZ, hubX, hubZ, 1.22, terrain, obstacles, isGold, aStarPts);

    if (found) {
      for (let i = 1; i < aStarPts.length; i++) {
        this.activePath.push({
          x: aStarPts[i].x,
          z: aStarPts[i].z,
          maxSpeed: 6.4,
          reverse: false,
        });
      }
    } else {
      this.activePath.push({ x: hubX, z: hubZ, maxSpeed: 5.5, reverse: false });
    }

    if (isGold) {
      // Descend Gold Mine Ramp back onto Jalan Raya Northbound (+3.25 lane going -Z)
      this.activePath.push(
        { x: 82.5, z: 22.0, maxSpeed: 5.8, reverse: false },
        { x: getHighwayCenterX(22.0) + 4.5, z: 22.0, maxSpeed: 6.5, reverse: false },
        { x: getHighwayCenterX(18.0) + 3.25, z: 18.0, maxSpeed: 9.5, reverse: false },
      );
      const zExit = [8, -4, -18, -34, -52, -70, -88, -106];
      for (let i = 0; i < zExit.length; i++) {
        const z = zExit[i];
        this.activePath.push({
          x: getHighwayCenterX(z) + 3.25,
          z,
          maxSpeed: 14.0,
          reverse: false,
        });
      }
    } else {
      // Exit East along Quarry Access Road (z = -12) onto Jalan Raya Northbound (+3.25 lane going -Z)
      this.activePath.push(
        { x: 43.0, z: -12.0, maxSpeed: 7.5, reverse: false },
        { x: 52.5, z: -12.0, maxSpeed: 8.2, reverse: false },
        { x: getHighwayCenterX(-12.0) - 8.0, z: -12.0, maxSpeed: 8.5, reverse: false },
        { x: getHighwayCenterX(-12.4) - 2.0, z: -12.5, maxSpeed: 8.5, reverse: false },
        { x: getHighwayCenterX(-16.0) + 3.25, z: -16.0, maxSpeed: 10.5, reverse: false },
      );
      const zExit = [-26, -40, -56, -72, -88, -106];
      for (let i = 0; i < zExit.length; i++) {
        const z = zExit[i];
        this.activePath.push({
          x: getHighwayCenterX(z) + 3.25,
          z,
          maxSpeed: 14.0,
          reverse: false,
        });
      }
    }

    this.pathIdx = 0;
  }

  private resolveAmbulanceCollisions(
    prevX: number,
    prevZ: number,
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
  ): boolean {
    let collided = false;

    const pushOutCircle = (cx: number, cz: number, r: number): boolean => {
      setObb2D(_ambObb, this.curX, this.curZ, this.ambYaw, AMBULANCE_HALF_W, AMBULANCE_MIN_L, AMBULANCE_MAX_L);
      const dx = cx - _ambObb.cx;
      const dz = cz - _ambObb.cz;
      if (dx * dx + dz * dz > (r + 3.8) * (r + 3.8)) return false;

      const localX = dx * _ambObb.rx + dz * _ambObb.rz;
      const localZ = dx * _ambObb.fx + dz * _ambObb.fz;
      const clampX = THREE.MathUtils.clamp(localX, -_ambObb.hw, _ambObb.hw);
      const clampZ = THREE.MathUtils.clamp(localZ, -_ambObb.hl, _ambObb.hl);
      const nearX = _ambObb.cx + clampX * _ambObb.rx + clampZ * _ambObb.fx;
      const nearZ = _ambObb.cz + clampX * _ambObb.rz + clampZ * _ambObb.fz;

      const ox = nearX - cx;
      const oz = nearZ - cz;
      const dist = Math.hypot(ox, oz);
      if (dist < r) {
        if (dist > 0.0001) {
          const push = r - dist;
          this.curX += (ox / dist) * push;
          this.curZ += (oz / dist) * push;
        } else {
          this.curX = prevX;
          this.curZ = prevZ;
        }
        return true;
      }
      return false;
    };

    for (let iter = 0; iter < 3; iter++) {
      // Highway W-Beam guardrail (west edge outside junction [-19.5 .. -4.5]) & East curb outside Gold Mine ramp
      const roadX = getHighwayCenterX(this.curZ);
      const guardX = roadX - HIGHWAY_HALF_WIDTH - 0.45;
      const inGap = this.curZ >= -19.0 && this.curZ <= -5.0;
      if (!inGap && Math.abs(this.curX - guardX) < AMBULANCE_HALF_W + 0.35 && isOnHighwayDeck(prevX, prevZ)) {
        const pushX = guardX + AMBULANCE_HALF_W + 0.38;
        if (this.curX < pushX) {
          this.curX = pushX;
          collided = true;
        }
      }
      const inGoldRamp = Math.abs(this.curZ - GOLD_MINE_CENTER.y) <= 3.8;
      const eastCurbX = roadX + HIGHWAY_HALF_WIDTH + 0.38;
      if (!inGoldRamp && Math.abs(this.curX - eastCurbX) < AMBULANCE_HALF_W + 0.35 && isOnHighwayDeck(prevX, prevZ)) {
        const pushEastX = eastCurbX - AMBULANCE_HALF_W - 0.38;
        if (this.curX > pushEastX) {
          this.curX = pushEastX;
          collided = true;
        }
      }

      // Victim protection bubble (never drive through the injured worker!)
      if (pushOutCircle(this.victimX, this.victimZ, 1.45)) {
        collided = true;
      }

      if (!obstacles) continue;

      const solveObb = (obb: Obb2D): void => {
        setObb2D(_ambObb, this.curX, this.curZ, this.ambYaw, AMBULANCE_HALF_W, AMBULANCE_MIN_L, AMBULANCE_MAX_L);
        if (solveObbOverlap2D(_ambObb, obb, _mtv)) {
          this.curX += _mtv.x;
          this.curZ += _mtv.z;
          collided = true;
        }
      };

      solveObb(obstacles.excChassisObb);
      solveObb(obstacles.excTurretObb);
      solveObb(obstacles.truckObb);
      solveObb(obstacles.officeObb);

      for (let i = 0; i < obstacles.fleetColliders.length; i++) {
        const f = obstacles.fleetColliders[i];
        if (Math.hypot(this.curX - f.x, this.curZ - f.z) > 10.5) continue;
        setObb2D(_obsObb, f.x, f.z, f.yaw, f.halfW, f.minL, f.maxL);
        solveObb(_obsObb);
      }

      for (let i = 0; i < obstacles.highwayTruckColliders.length; i++) {
        const h = obstacles.highwayTruckColliders[i];
        if (Math.hypot(this.curX - h.x, this.curZ - h.z) > 10.5) continue;
        setObb2D(_obsObb, h.x, h.z, h.yaw, h.halfW, h.minL, h.maxL);
        solveObb(_obsObb);
      }

      for (let i = 0; i < obstacles.staticBuildingColliders.length; i++) {
        const b = obstacles.staticBuildingColliders[i];
        if (Math.hypot(this.curX - b.x, this.curZ - b.z) > 12.0) continue;
        setObb2D(_obsObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
        solveObb(_obsObb);
      }

      for (let i = 0; i < obstacles.barriers.length; i++) {
        const br = obstacles.barriers[i];
        if (br.damaged) continue;
        if (Math.hypot(this.curX - br.baseX, this.curZ - br.baseZ) > 7.5) continue;
        setObb2D(_obsObb, br.baseX, br.baseZ, br.baseYaw, br.halfW, -br.halfD, br.halfD);
        solveObb(_obsObb);
      }

      const ambY = terrain.getDriveableSurfaceY(this.curX, this.curZ);
      for (let i = 0; i < obstacles.armPoints.length; i++) {
        const pt = obstacles.armPoints[i];
        if (pt.y > ambY + 2.75) continue;
        if (pushOutCircle(pt.x, pt.z, 0.42)) collided = true;
      }

      for (let i = 0; i < obstacles.boulderObstacles.length; i++) {
        const b = obstacles.boulderObstacles[i];
        if (pushOutCircle(b.x, b.z, b.radius + 0.08)) collided = true;
      }

      for (let i = 0; i < obstacles.fuelDrumCenters.length; i++) {
        const d = obstacles.fuelDrumCenters[i];
        if (pushOutCircle(d.x, d.z, 0.48)) collided = true;
      }

      for (let i = 0; i < obstacles.standingPalms.length; i++) {
        const p = obstacles.standingPalms[i];
        if (pushOutCircle(p.x, p.z, p.radius + 0.12)) collided = true;
      }

      if (obstacles.fallenPalms) {
        for (let i = 0; i < obstacles.fallenPalms.length; i++) {
          const fp = obstacles.fallenPalms[i];
          if (pushOutCircle(fp.x, fp.z, fp.radius + 0.12)) collided = true;
        }
      }

      if (obstacles.playableTrees) {
        for (let i = 0; i < obstacles.playableTrees.length; i++) {
          const tr = obstacles.playableTrees[i];
          if (pushOutCircle(tr.x, tr.z, tr.radius + 0.12)) collided = true;
        }
      }

      for (let i = 0; i < obstacles.smallTrees.length; i++) {
        const t = obstacles.smallTrees[i];
        if (t.felled) continue;
        if (pushOutCircle(t.x, t.z, t.radius + 0.10)) collided = true;
      }

      for (let i = 0; i < obstacles.staticPoles.length; i++) {
        const sp = obstacles.staticPoles[i];
        if (pushOutCircle(sp.x, sp.z, sp.radius + 0.08)) collided = true;
      }
    }

    // Hard final verification: if any solid OBB, river corridor (off-bridge), or boulder/palm/tree still overlaps, revert position
    setObb2D(_ambObb, this.curX, this.curZ, this.ambYaw, AMBULANCE_HALF_W - 0.08, AMBULANCE_MIN_L + 0.08, AMBULANCE_MAX_L - 0.08);
    let residualHit = !isOnHighwayBridge(this.curX, this.curZ) && isOnRiverCorridor(this.curX, this.curZ, 0.75);
    if (!residualHit && obstacles) {
      if (
        solveObbOverlap2D(_ambObb, obstacles.excChassisObb, _mtv) ||
        solveObbOverlap2D(_ambObb, obstacles.excTurretObb, _mtv) ||
        solveObbOverlap2D(_ambObb, obstacles.truckObb, _mtv) ||
        solveObbOverlap2D(_ambObb, obstacles.officeObb, _mtv)
      ) {
        residualHit = true;
      }
      if (!residualHit) {
        for (let i = 0; i < obstacles.highwayTruckColliders.length; i++) {
          const h = obstacles.highwayTruckColliders[i];
          if (Math.hypot(this.curX - h.x, this.curZ - h.z) > 10.0) continue;
          setObb2D(_obsObb, h.x, h.z, h.yaw, h.halfW, h.minL, h.maxL);
          if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) {
            residualHit = true;
            break;
          }
        }
      }
      if (!residualHit) {
        for (let i = 0; i < obstacles.fleetColliders.length; i++) {
          const f = obstacles.fleetColliders[i];
          if (Math.hypot(this.curX - f.x, this.curZ - f.z) > 10.0) continue;
          setObb2D(_obsObb, f.x, f.z, f.yaw, f.halfW, f.minL, f.maxL);
          if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) {
            residualHit = true;
            break;
          }
        }
      }
      if (!residualHit) {
        for (let i = 0; i < obstacles.staticBuildingColliders.length; i++) {
          const b = obstacles.staticBuildingColliders[i];
          if (Math.hypot(this.curX - b.x, this.curZ - b.z) > 12.0) continue;
          setObb2D(_obsObb, b.x, b.z, b.yaw, b.halfW, b.minL, b.maxL);
          if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) {
            residualHit = true;
            break;
          }
        }
      }
      if (!residualHit) {
        for (let i = 0; i < obstacles.barriers.length; i++) {
          const br = obstacles.barriers[i];
          if (br.damaged) continue;
          if (Math.hypot(this.curX - br.baseX, this.curZ - br.baseZ) > 7.5) continue;
          setObb2D(_obsObb, br.baseX, br.baseZ, br.baseYaw, br.halfW, -br.halfD, br.halfD);
          if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) {
            residualHit = true;
            break;
          }
        }
      }
      if (!residualHit && obstacles.playableTrees) {
        for (let i = 0; i < obstacles.playableTrees.length; i++) {
          const tr = obstacles.playableTrees[i];
          if (Math.hypot(this.curX - tr.x, this.curZ - tr.z) > 5.0) continue;
          if (pointNearObb2D(tr.x, tr.z, _ambObb, tr.radius * 0.92)) {
            residualHit = true;
            break;
          }
        }
      }
      if (!residualHit && obstacles.fallenPalms) {
        for (let i = 0; i < obstacles.fallenPalms.length; i++) {
          const fp = obstacles.fallenPalms[i];
          if (Math.hypot(this.curX - fp.x, this.curZ - fp.z) > 5.0) continue;
          if (pointNearObb2D(fp.x, fp.z, _ambObb, fp.radius * 0.92)) {
            residualHit = true;
            break;
          }
        }
      }
    }
    if (residualHit) {
      this.curX = prevX;
      this.curZ = prevZ;
      this.curSpeed = 0;
      return true;
    }

    return collided;
  }

  private hasForwardDynamicBlocker(
    isReversing: boolean,
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
  ): boolean {
    if (!obstacles) return false;
    const dir = isReversing ? -1 : 1;
    const sinY = Math.sin(this.ambYaw);
    const cosY = Math.cos(this.ambYaw);
    const probeX = this.curX + sinY * dir * 4.8;
    const probeZ = this.curZ + cosY * dir * 4.8;

    setObb2D(_ambObb, probeX, probeZ, this.ambYaw, AMBULANCE_HALF_W + 0.15, -1.8, 1.8);

    if (
      solveObbOverlap2D(_ambObb, obstacles.excChassisObb, _mtv) ||
      solveObbOverlap2D(_ambObb, obstacles.truckObb, _mtv) ||
      solveObbOverlap2D(_ambObb, obstacles.officeObb, _mtv)
    ) {
      return true;
    }

    for (let i = 0; i < obstacles.highwayTruckColliders.length; i++) {
      const h = obstacles.highwayTruckColliders[i];
      if (Math.hypot(probeX - h.x, probeZ - h.z) > 9.5) continue;
      setObb2D(_obsObb, h.x, h.z, h.yaw, h.halfW + 0.25, h.minL - 0.5, h.maxL + 0.5);
      if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) return true;
    }

    for (let i = 0; i < obstacles.fleetColliders.length; i++) {
      const f = obstacles.fleetColliders[i];
      if (Math.hypot(probeX - f.x, probeZ - f.z) > 9.5) continue;
      setObb2D(_obsObb, f.x, f.z, f.yaw, f.halfW + 0.15, f.minL - 0.3, f.maxL + 0.3);
      if (solveObbOverlap2D(_ambObb, _obsObb, _mtv)) return true;
    }

    const ambY = terrain.getDriveableSurfaceY(this.curX, this.curZ);
    for (let i = 0; i < obstacles.armPoints.length; i++) {
      const pt = obstacles.armPoints[i];
      if (pt.y > ambY + 2.75) continue;
      if (pointNearObb2D(pt.x, pt.z, _ambObb, 0.35)) return true;
    }

    return false;
  }

  private stepPathFollower(
    dt: number,
    terrain: DynamicTerrain,
    obstacles: AmbulanceObstacleContext | undefined,
  ): { reachedEnd: boolean; driveSpeed: number } {
    if (this.pathIdx >= this.activePath.length) {
      this.curSpeed = 0;
      this.steerAngle = THREE.MathUtils.damp(this.steerAngle, 0, 8, dt);
      return { reachedEnd: true, driveSpeed: 0 };
    }

    let wp = this.activePath[this.pathIdx];
    let dist = Math.hypot(wp.x - this.curX, wp.z - this.curZ);
    const isFinal = this.pathIdx >= this.activePath.length - 1;
    const arriveThresh = isFinal ? 0.42 : 1.55;

    while (dist < arriveThresh && this.pathIdx < this.activePath.length - 1) {
      this.pathIdx++;
      wp = this.activePath[this.pathIdx];
      dist = Math.hypot(wp.x - this.curX, wp.z - this.curZ);
    }

    if (this.pathIdx === this.activePath.length - 1 && dist < 0.42) {
      this.curSpeed = 0;
      this.steerAngle = THREE.MathUtils.damp(this.steerAngle, 0, 8, dt);
      return { reachedEnd: true, driveSpeed: 0 };
    }

    const isReversing = wp.reverse;
    const rawBearing = isReversing
      ? Math.atan2(this.curX - wp.x, this.curZ - wp.z)
      : Math.atan2(wp.x - this.curX, wp.z - this.curZ);
    const yawDiff = wrapAngleRad(rawBearing - this.ambYaw);

    const turnRate = (Math.abs(this.curSpeed) > 1.2 ? 3.2 : 2.1) * dt;
    this.ambYaw = wrapAngleRad(this.ambYaw + THREE.MathUtils.clamp(yawDiff, -turnRate, turnRate));

    const targetSteer = THREE.MathUtils.clamp((isReversing ? -yawDiff : yawDiff) * 0.65, -0.48, 0.48);
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 10, dt);

    // Check live dynamic forward blockers (highway trucks, halted vehicles)
    const forwardBlocked = this.hasForwardDynamicBlocker(isReversing, terrain, obstacles);
    let desiredSpeed = wp.maxSpeed;
    if (forwardBlocked) {
      desiredSpeed = 0;
      this.blockedTimer += dt;
    } else {
      this.blockedTimer = Math.max(0, this.blockedTimer - dt * 2);
    }

    // Slow smoothly into tight turns & final stop
    if (Math.abs(yawDiff) > 0.65) {
      desiredSpeed = Math.min(desiredSpeed, 4.2);
    }
    if (this.pathIdx === this.activePath.length - 1 && dist < 5.5) {
      desiredSpeed = Math.min(desiredSpeed, Math.max(1.4, dist * 1.1));
    }

    const accel = desiredSpeed > this.curSpeed ? 6.5 : 11.0;
    this.curSpeed = THREE.MathUtils.damp(this.curSpeed, desiredSpeed, accel, dt);

    const prevX = this.curX;
    const prevZ = this.curZ;
    const moveDir = isReversing ? -1 : 1;
    const moveStep = this.curSpeed * dt;
    this.curX += Math.sin(this.ambYaw) * moveDir * moveStep;
    this.curZ += Math.cos(this.ambYaw) * moveDir * moveStep;

    const hitSolid = this.resolveAmbulanceCollisions(prevX, prevZ, terrain, obstacles);
    if (hitSolid) {
      this.blockedTimer += dt;
      this.curSpeed *= 0.35;
    }

    // If blocked off-highway inside quarry/mine for > 1.3s, replan around dynamic obstacle
    this.replanCooldown = Math.max(0, this.replanCooldown - dt);
    if (this.blockedTimer > 1.35 && this.replanCooldown <= 0 && !isOnHighwayDeck(this.curX, this.curZ)) {
      this.blockedTimer = 0;
      this.replanCooldown = 2.0;
      const finalPt = this.activePath[this.activePath.length - 1];
      const replanPts: Array<{ x: number; z: number }> = [];
      if (
        this.buildGridAndRunAStar(
          this.curX,
          this.curZ,
          finalPt.x,
          finalPt.z,
          1.3,
          terrain,
          obstacles,
          this.victimInGoldMine,
          replanPts,
        ) &&
        replanPts.length > 1
      ) {
        this.activePath.length = 0;
        for (let i = 1; i < replanPts.length; i++) {
          this.activePath.push({
            x: replanPts[i].x,
            z: replanPts[i].z,
            maxSpeed: i === replanPts.length - 1 ? 3.5 : 5.8,
            reverse: false,
          });
        }
        this.pathIdx = 0;
      }
    }

    const actualMoved = Math.hypot(this.curX - prevX, this.curZ - prevZ);
    const actualSpeed = actualMoved / Math.max(0.001, dt);

    for (let i = 0; i < this.frontSteers.length; i++) {
      this.frontSteers[i].rotation.y = this.steerAngle;
    }
    if (actualSpeed > 0.04) {
      this.wheelSpin += ((isReversing ? -1 : 1) * actualSpeed * dt) / 0.42;
      for (let i = 0; i < this.wheels.length; i++) {
        this.wheels[i].rotation.x = this.wheelSpin;
      }
    }

    return { reachedEnd: false, driveSpeed: actualSpeed };
  }

  private getRemainingPathDistance(): number {
    if (this.pathIdx >= this.activePath.length) return 0;
    let total = Math.hypot(
      this.activePath[this.pathIdx].x - this.curX,
      this.activePath[this.pathIdx].z - this.curZ,
    );
    for (let i = this.pathIdx; i < this.activePath.length - 1; i++) {
      total += Math.hypot(
        this.activePath[i + 1].x - this.activePath[i].x,
        this.activePath[i + 1].z - this.activePath[i].z,
      );
    }
    return total;
  }

  private snapAmbulanceToTerrain(terrain: DynamicTerrain): void {
    const sinY = Math.sin(this.ambYaw);
    const cosY = Math.cos(this.ambYaw);
    _fwd.set(sinY, 0, cosY);
    _right.set(cosY, 0, -sinY);

    const hl = 2.1;
    const hw = 1.05;
    const hF = terrain.getDriveableSurfaceY(this.curX + _fwd.x * hl, this.curZ + _fwd.z * hl);
    const hB = terrain.getDriveableSurfaceY(this.curX - _fwd.x * hl, this.curZ - _fwd.z * hl);
    const hL = terrain.getDriveableSurfaceY(this.curX + _right.x * hw, this.curZ + _right.z * hw);
    const hR = terrain.getDriveableSurfaceY(this.curX - _right.x * hw, this.curZ - _right.z * hw);
    const hC = terrain.getDriveableSurfaceY(this.curX, this.curZ);

    const isHighway = isOnHighwayDeck(this.curX, this.curZ);
    const baseY = isHighway
      ? Math.max(hC, getHighwayElevationY(this.curZ) + 0.08)
      : Math.max(hC, (hF + hB + hL + hR) * 0.25);

    this.ambulanceGroup.position.set(this.curX, baseY, this.curZ);
    this.ambulanceGroup.rotation.order = 'YXZ';
    this.ambulanceGroup.rotation.y = this.ambYaw;
    this.ambulanceGroup.rotation.x = THREE.MathUtils.clamp(Math.atan2(hB - hF, hl * 2), -0.28, 0.28);
    this.ambulanceGroup.rotation.z = THREE.MathUtils.clamp(Math.atan2(hR - hL, hw * 2), -0.28, 0.28);
  }

  public update(
    dt: number,
    elapsedSec: number,
    excX: number,
    excZ: number,
    terrain: DynamicTerrain,
    obstacles?: AmbulanceObstacleContext,
  ): { completedJustNow: boolean; status: AmbulanceStatus } {
    if (!this.active) {
      return {
        completedJustNow: false,
        status: {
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
        },
      };
    }

    this.timer += dt;
    this.phaseTimer += dt;
    let phaseLabel = 'Ambulans RS Islam Rumah Sehat menuju lokasi kecelakaan';

    const sinY = Math.sin(this.ambYaw);
    const cosY = Math.cos(this.ambYaw);
    // Rear entry point just outside open double doors
    const rearEntryX = this.curX - sinY * 3.65;
    const rearEntryZ = this.curZ - cosY * 3.65;
    const insideBayX = this.curX - sinY * 0.95;
    const insideBayZ = this.curZ - cosY * 0.95;

    // Alternating flashing red roof & grille strobes (kelap kelip merah)
    const flashTick = Math.sin(elapsedSec * 22.0) >= 0;
    const leftBright = flashTick ? 5.2 : 0.22;
    const rightBright = flashTick ? 0.22 : 5.2;
    this.leftRedLightMat.emissiveIntensity = leftBright;
    this.rightRedLightMat.emissiveIntensity = rightBright;
    this.redSirenPointLight.intensity = 6.5;
    this.redSirenPointLight.position.x = flashTick ? -0.54 : 0.54;

    let doorOpenAmt = 0;
    let remainingSec = 0;

    if (this.phase === 'arriving') {
      const onHwy = isOnHighwayDeck(this.curX, this.curZ);
      phaseLabel = onHwy
        ? 'Ambulans RS Islam melaju di Jalan Raya menuju lokasi proyek'
        : 'Ambulans RS Islam masuk jalan akses menuju lokasi korban';
      this.stretcherGroup.visible = false;
      this.medicFront.visible = false;
      this.medicRear.visible = false;
      this.victimLoaded = false;

      const step = this.stepPathFollower(dt, terrain, obstacles);
      const remDist = this.getRemainingPathDistance();
      remainingSec = Math.min(62, remDist / 9.2 + 25.5 + 16.5);

      if (step.reachedEnd || this.phaseTimer >= 28.0) {
        // Gently align yaw toward parkYaw if clear, then start deploying brankar
        const alignDiff = wrapAngleRad(this.parkYaw - this.ambYaw);
        if (Math.abs(alignDiff) < 0.25 && this.isObbClear(this.curX, this.curZ, this.parkYaw, terrain, obstacles, 0.08)) {
          this.ambYaw = this.parkYaw;
        }
        this.parkX = this.curX;
        this.parkZ = this.curZ;
        this.curSpeed = 0;
        for (let i = 0; i < this.frontSteers.length; i++) {
          this.frontSteers[i].rotation.y = 0;
        }
        this.phase = 'deploying';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'deploying') {
      phaseLabel = 'Tim medis menurunkan brankar menuju korban';
      const doorU = THREE.MathUtils.clamp(this.phaseTimer / 1.6, 0, 1);
      doorOpenAmt = THREE.MathUtils.smoothstep(doorU, 0, 1);

      const walkU = THREE.MathUtils.clamp((this.phaseTimer - 1.4) / 6.1, 0, 1);
      const sx = THREE.MathUtils.lerp(rearEntryX, this.victimX, walkU);
      const sz = THREE.MathUtils.lerp(rearEntryZ, this.victimZ, walkU);
      const sy = terrain.getHeightAt(sx, sz);
      const walkYaw = Math.atan2(this.victimX - rearEntryX, this.victimZ - rearEntryZ);
      const wSin = Math.sin(walkYaw);
      const wCos = Math.cos(walkYaw);

      this.stretcherGroup.visible = true;
      this.stretcherGroup.position.set(sx, sy, sz);
      this.stretcherGroup.rotation.set(0, walkYaw, 0);
      this.patientOnStretcher.visible = false;
      this.victimLoaded = false;

      this.medicFront.visible = true;
      this.medicRear.visible = true;
      this.medicFront.position.set(sx + wSin * 1.12, sy, sz + wCos * 1.12);
      this.medicFront.rotation.set(0, walkYaw, 0);
      this.medicRear.position.set(sx - wSin * 1.12, sy, sz - wCos * 1.12);
      this.medicRear.rotation.set(0, walkYaw, 0);

      const stepAnim = Math.sin(this.timer * 7.5) * 0.42;
      this.medicFrontLegL.rotation.x = stepAnim;
      this.medicFrontLegR.rotation.x = -stepAnim;
      this.medicRearLegL.rotation.x = -stepAnim;
      this.medicRearLegR.rotation.x = stepAnim;

      remainingSec = Math.max(0, 7.5 - this.phaseTimer) + 14.5 + 3.5 + 16.5;
      if (this.phaseTimer >= 7.5) {
        this.phase = 'loading';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'loading') {
      phaseLabel = 'Mengangkat & memasukkan korban ke ambulans';
      doorOpenAmt = 1;
      const tSub = this.phaseTimer;
      this.stretcherGroup.visible = true;
      this.medicFront.visible = true;
      this.medicRear.visible = true;

      if (tSub < 4.0) {
        const liftU = THREE.MathUtils.clamp((tSub - 1.4) / 2.4, 0, 1);
        this.victimLoaded = tSub >= 1.6;
        this.patientOnStretcher.visible = this.victimLoaded;
        const sy = terrain.getHeightAt(this.victimX, this.victimZ) + liftU * 0.14;
        const walkYaw = Math.atan2(rearEntryX - this.victimX, rearEntryZ - this.victimZ);
        const wSin = Math.sin(walkYaw);
        const wCos = Math.cos(walkYaw);
        this.stretcherGroup.position.set(this.victimX, sy, this.victimZ);
        this.stretcherGroup.rotation.set(0, walkYaw, 0);
        this.medicFront.position.set(this.victimX + wSin * 1.12, sy, this.victimZ + wCos * 1.12);
        this.medicFront.rotation.set(0, walkYaw, 0);
        this.medicRear.position.set(this.victimX - wSin * 1.12, sy, this.victimZ - wCos * 1.12);
        this.medicRear.rotation.set(0, walkYaw, 0);
        this.medicFrontLegL.rotation.x = 0;
        this.medicFrontLegR.rotation.x = 0;
        this.medicRearLegL.rotation.x = 0;
        this.medicRearLegR.rotation.x = 0;
      } else if (tSub < 10.5) {
        this.victimLoaded = true;
        this.patientOnStretcher.visible = true;
        const carryU = THREE.MathUtils.clamp((tSub - 4.0) / 6.5, 0, 1);
        const sx = THREE.MathUtils.lerp(this.victimX, rearEntryX, carryU);
        const sz = THREE.MathUtils.lerp(this.victimZ, rearEntryZ, carryU);
        const sy = terrain.getHeightAt(sx, sz);
        const walkYaw = Math.atan2(rearEntryX - this.victimX, rearEntryZ - this.victimZ);
        const wSin = Math.sin(walkYaw);
        const wCos = Math.cos(walkYaw);

        this.stretcherGroup.position.set(sx, sy, sz);
        this.stretcherGroup.rotation.set(0, walkYaw, 0);
        this.medicFront.position.set(sx + wSin * 1.12, sy, sz + wCos * 1.12);
        this.medicFront.rotation.set(0, walkYaw, 0);
        this.medicRear.position.set(sx - wSin * 1.12, sy, sz - wCos * 1.12);
        this.medicRear.rotation.set(0, walkYaw, 0);

        const stepAnim = Math.sin(this.timer * 7.2) * 0.38;
        this.medicFrontLegL.rotation.x = stepAnim;
        this.medicFrontLegR.rotation.x = -stepAnim;
        this.medicRearLegL.rotation.x = -stepAnim;
        this.medicRearLegR.rotation.x = stepAnim;
      } else {
        this.victimLoaded = true;
        this.patientOnStretcher.visible = true;
        const slideU = THREE.MathUtils.clamp((tSub - 10.5) / 4.0, 0, 1);
        const sx = THREE.MathUtils.lerp(rearEntryX, insideBayX, slideU);
        const sz = THREE.MathUtils.lerp(rearEntryZ, insideBayZ, slideU);
        const baseY = terrain.getHeightAt(this.curX, this.curZ);
        const sy = THREE.MathUtils.lerp(baseY, baseY + 0.08, slideU);
        this.stretcherGroup.position.set(sx, sy, sz);
        this.stretcherGroup.rotation.set(0, this.ambYaw, 0);
        this.medicFront.visible = false;
        this.medicRear.position.set(rearEntryX - sinY * 0.45, baseY, rearEntryZ - cosY * 0.45);
        this.medicRear.rotation.set(0, this.ambYaw, 0);
        this.medicRearLegL.rotation.x = 0;
        this.medicRearLegR.rotation.x = 0;
      }

      remainingSec = Math.max(0, 14.5 - this.phaseTimer) + 3.5 + 16.5;
      if (this.phaseTimer >= 14.5) {
        this.phase = 'closing';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'closing') {
      phaseLabel = 'Menutup pintu ambulans · Korban siap diberangkatkan ke RS';
      this.victimLoaded = true;
      this.medicFront.visible = false;
      this.medicRear.visible = false;
      this.stretcherGroup.visible = false;

      const closeU = THREE.MathUtils.clamp(this.phaseTimer / 2.6, 0, 1);
      doorOpenAmt = 1 - THREE.MathUtils.smoothstep(closeU, 0, 1);
      remainingSec = Math.max(0, 3.5 - this.phaseTimer) + 16.5;

      if (this.phaseTimer >= 3.5) {
        this.phase = 'departing';
        this.phaseTimer = 0;
        this.curSpeed = 2.0;
        this.blockedTimer = 0;
        this.buildDepartingPath(terrain, obstacles);
        this.departRouteBuilt = true;
      }
    } else if (this.phase === 'departing') {
      if (!this.departRouteBuilt) {
        this.buildDepartingPath(terrain, obstacles);
        this.departRouteBuilt = true;
      }
      const onHwy = isOnHighwayDeck(this.curX, this.curZ);
      phaseLabel = onHwy
        ? 'Ambulans kembali ke Jalan Raya menuju RS Islam Rumah Sehat'
        : 'Ambulans keluar lokasi proyek menuju Jalan Raya';
      this.victimLoaded = true;
      doorOpenAmt = 0;
      this.medicFront.visible = false;
      this.medicRear.visible = false;
      this.stretcherGroup.visible = false;

      const step = this.stepPathFollower(dt, terrain, obstacles);
      const remDist = this.getRemainingPathDistance();
      remainingSec = Math.max(1, remDist / 10.0);

      if (step.reachedEnd || (onHwy && this.curZ <= -100) || this.phaseTimer >= 26.0) {
        this.stopAndHide();
        return {
          completedJustNow: true,
          status: {
            active: false,
            phase: 'idle',
            phaseLabel: '',
            remainingSec: 0,
            victimLoadedOnStretcher: true,
            ambulanceX: this.curX,
            ambulanceZ: this.curZ,
            victimX: this.victimX,
            victimZ: this.victimZ,
            distanceToExcavator: Math.hypot(this.curX - excX, this.curZ - excZ),
          },
        };
      }
    }

    // Apply rear door swing angles
    this.leftRearDoorPivot.rotation.y = doorOpenAmt * 2.02;
    this.rightRearDoorPivot.rotation.y = -doorOpenAmt * 2.02;
    this.snapAmbulanceToTerrain(terrain);

    const distToExc = Math.hypot(this.curX - excX, this.curZ - excZ);

    return {
      completedJustNow: false,
      status: {
        active: this.active,
        phase: this.phase,
        phaseLabel,
        remainingSec,
        victimLoadedOnStretcher: this.victimLoaded,
        ambulanceX: this.curX,
        ambulanceZ: this.curZ,
        victimX: this.victimX,
        victimZ: this.victimZ,
        distanceToExcavator: distToExc,
      },
    };
  }

  public getCameraFraming(
    terrain: DynamicTerrain,
    outCamPos: THREE.Vector3,
    outLookAt: THREE.Vector3,
  ): void {
    const sinY = Math.sin(this.ambYaw);
    const cosY = Math.cos(this.ambYaw);
    const sideX = cosY;
    const sideZ = -sinY;

    const distToVictim = Math.hypot(this.curX - this.victimX, this.curZ - this.victimZ);

    if (this.phase === 'arriving' && distToVictim > 18.0) {
      // Dynamic roadside chase angle so player watches ambulance drive down Jalan Raya & quarry road
      const curY = this.ambulanceGroup.position.y;
      const camX = this.curX - sinY * 11.5 - sideX * 6.5;
      const camZ = this.curZ - cosY * 11.5 - sideZ * 6.5;
      const camY = Math.max(terrain.getHeightAt(camX, camZ) + 2.2, curY + 5.6);
      outCamPos.set(camX, camY, camZ);
      outLookAt.set(this.curX + sinY * 4.5, curY + 1.4, this.curZ + cosY * 4.5);
      _vA.copy(outLookAt);
      return;
    }

    if (this.phase === 'departing') {
      // Track rear RS ISLAM RUMAH SEHAT doors exiting back out onto Jalan Raya
      const curY = this.ambulanceGroup.position.y;
      const camX = this.curX - sinY * 12.0 + sideX * 6.0;
      const camZ = this.curZ - cosY * 12.0 + sideZ * 6.0;
      const camY = Math.max(terrain.getHeightAt(camX, camZ) + 2.2, curY + 5.4);
      outCamPos.set(camX, camY, camZ);
      outLookAt.set(this.curX + sinY * 2.5, curY + 1.35, this.curZ + cosY * 2.5);
      _vA.copy(outLookAt);
      return;
    }

    // Frame victim/paramedics, open/closed RUMAH SEHAT rear doors, and watching site workers
    const blendToAmb = this.phase === 'closing' ? 0.85 : 0.48;
    const midX = THREE.MathUtils.lerp(this.victimX, this.curX, blendToAmb);
    const midZ = THREE.MathUtils.lerp(this.victimZ, this.curZ, blendToAmb);
    const midY = terrain.getHeightAt(midX, midZ);

    const swingOffset = Math.sin(this.timer * 0.14) * 3.6;
    const camX = midX - sinY * 10.5 + sideX * (7.2 + swingOffset);
    const camZ = midZ - cosY * 10.5 + sideZ * (7.2 + swingOffset);
    const camY = Math.max(terrain.getHeightAt(camX, camZ) + 2.4, midY + 5.2);

    outCamPos.set(camX, camY, camZ);
    outLookAt.set(midX, midY + 1.15, midZ);
    _vA.copy(outLookAt);
  }

  public stopAndHide(): void {
    this.active = false;
    this.phase = 'idle';
    this.timer = 0;
    this.phaseTimer = 0;
    this.curSpeed = 0;
    this.victimLoaded = false;
    this.activePath.length = 0;
    this.group.visible = false;
    this.redSirenPointLight.intensity = 0;
  }

  public isActive(): boolean {
    return this.active;
  }

  public dispose(): void {
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
    this.ownTextures.forEach((t) => t.dispose());
  }
}
