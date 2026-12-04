import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain } from './terrainPhysics';

const MAX_TRACK_MARKS = 640;
const TRACK_STAMP_STEP = 0.28; // Stamp every 28 cm of crawler movement
const TRACK_HALF_GAUGE = 1.19; // Exact track centerline X offset in excavator chassis space

// Reusable zero-GC math helpers
const _dummy = new THREE.Object3D();
const _up = new THREE.Vector3(0, 1, 0);
const _normal = new THREE.Vector3();
const _qTilt = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();

interface TrackChannel {
  hasPrev: boolean;
  lastX: number;
  lastZ: number;
}

export class ExcavatorTrackMarks {
  public readonly mesh: THREE.InstancedMesh;
  private readonly geometry: THREE.BufferGeometry;

  private cursor = 0;
  private activeCount = 0;

  private readonly leftTrack: TrackChannel = { hasPrev: false, lastX: 0, lastZ: 0 };
  private readonly rightTrack: TrackChannel = { hasPrev: false, lastX: 0, lastZ: 0 };

  constructor(materials: MaterialLibrary) {
    this.geometry = new THREE.PlaneGeometry(0.76, 0.50);
    this.geometry.rotateX(-Math.PI / 2);

    this.mesh = new THREE.InstancedMesh(this.geometry, materials.trackImprint, MAX_TRACK_MARKS);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
  }

  /**
   * Called each physics frame with the excavator's current center pose.
   * Stamps terrain-conforming grouser tread marks for both crawler tracks whenever moved >= 28 cm.
   */
  public recordStep(excX: number, excZ: number, excYaw: number, terrain: DynamicTerrain): void {
    const rightX = Math.cos(excYaw);
    const rightZ = -Math.sin(excYaw);

    const lx = excX + rightX * TRACK_HALF_GAUGE;
    const lz = excZ + rightZ * TRACK_HALF_GAUGE;
    const rx = excX - rightX * TRACK_HALF_GAUGE;
    const rz = excZ - rightZ * TRACK_HALF_GAUGE;

    this.updateChannel(this.leftTrack, lx, lz, excYaw, terrain);
    this.updateChannel(this.rightTrack, rx, rz, excYaw, terrain);
  }

  private updateChannel(
    chan: TrackChannel,
    wx: number,
    wz: number,
    yaw: number,
    terrain: DynamicTerrain,
  ): void {
    if (!chan.hasPrev) {
      chan.hasPrev = true;
      chan.lastX = wx;
      chan.lastZ = wz;
      return;
    }

    const dx = wx - chan.lastX;
    const dz = wz - chan.lastZ;
    const dist = Math.hypot(dx, dz);
    if (dist < TRACK_STAMP_STEP) return;

    // Compact any loose dirt slightly under crawler grousers
    terrain.compactTrackAt(wx, wz, 0.52);

    // Stamp intermediate marks smoothly if frame skipped slightly > step
    const steps = Math.min(3, Math.floor(dist / TRACK_STAMP_STEP));
    let anyStamped = false;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = chan.lastX + dx * t;
      const sz = chan.lastZ + dz * t;
      this.stampAt(sx, sz, yaw, terrain);
      anyStamped = true;
    }

    chan.lastX = wx;
    chan.lastZ = wz;
    if (anyStamped) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private stampAt(wx: number, wz: number, yaw: number, terrain: DynamicTerrain): void {
    const y = terrain.getHeightAt(wx, wz) + 0.032;
    terrain.getNormalAt(wx, wz, _normal);

    _qTilt.setFromUnitVectors(_up, _normal);
    _qYaw.setFromAxisAngle(_up, yaw);

    _dummy.position.set(wx, y, wz);
    _dummy.quaternion.copy(_qTilt).multiply(_qYaw);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();

    this.mesh.setMatrixAt(this.cursor, _dummy.matrix);
    this.cursor = (this.cursor + 1) % MAX_TRACK_MARKS;
    if (this.activeCount < MAX_TRACK_MARKS) {
      this.activeCount++;
      this.mesh.count = this.activeCount;
    }
  }

  public reset(): void {
    this.cursor = 0;
    this.activeCount = 0;
    this.mesh.count = 0;
    this.leftTrack.hasPrev = false;
    this.rightTrack.hasPrev = false;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}
