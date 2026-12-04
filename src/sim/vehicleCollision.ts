import * as THREE from 'three';

export interface Obb2D {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  fx: number;
  fz: number;
  hw: number;
  hl: number;
}

export interface Mtv2D {
  x: number;
  z: number;
}

export function createObb2D(): Obb2D {
  return { cx: 0, cz: 0, rx: 1, rz: 0, fx: 0, fz: 1, hw: 1, hl: 1 };
}

/**
 * Populates an oriented 2D bounding box in XZ from base (x, z), yaw,
 * symmetric half-width (halfW), and asymmetric local Z span [minL, maxL].
 */
export function setObb2D(
  out: Obb2D,
  x: number,
  z: number,
  yaw: number,
  halfW: number,
  minL: number,
  maxL: number,
): void {
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const midL = (minL + maxL) * 0.5;
  out.fx = sinY;
  out.fz = cosY;
  out.rx = cosY;
  out.rz = -sinY;
  out.cx = x + sinY * midL;
  out.cz = z + cosY * midL;
  out.hw = halfW;
  out.hl = (maxL - minL) * 0.5;
}

/**
 * Zero-GC 2D Separating Axis Theorem (SAT) overlap test between two OBBs.
 * If overlapping, writes the Minimum Translation Vector into `outMtv` that pushes `a` out of `b`.
 */
export function solveObbOverlap2D(a: Obb2D, b: Obb2D, outMtv: Mtv2D): boolean {
  const dx = a.cx - b.cx;
  const dz = a.cz - b.cz;

  let minOverlap = Infinity;
  let minAx = 0;
  let minAz = 0;
  let minSign = 1;

  // Test 4 separating axes: a.right, a.forward, b.right, b.forward
  for (let pass = 0; pass < 4; pass++) {
    let ux: number;
    let uz: number;
    if (pass === 0) {
      ux = a.rx;
      uz = a.rz;
    } else if (pass === 1) {
      ux = a.fx;
      uz = a.fz;
    } else if (pass === 2) {
      ux = b.rx;
      uz = b.rz;
    } else {
      ux = b.fx;
      uz = b.fz;
    }

    const dist = dx * ux + dz * uz;
    const projA =
      a.hw * Math.abs(a.rx * ux + a.rz * uz) + a.hl * Math.abs(a.fx * ux + a.fz * uz);
    const projB =
      b.hw * Math.abs(b.rx * ux + b.rz * uz) + b.hl * Math.abs(b.fx * ux + b.fz * uz);

    const overlap = projA + projB - Math.abs(dist);
    if (overlap <= 0) {
      return false;
    }

    if (overlap < minOverlap) {
      minOverlap = overlap;
      minAx = ux;
      minAz = uz;
      minSign = dist >= 0 ? 1 : -1;
    }
  }

  outMtv.x = minAx * minSign * minOverlap;
  outMtv.z = minAz * minSign * minOverlap;
  return true;
}

/**
 * Checks if a world-space point (with spherical radius `pad`) intersects an OBB2D footprint + Y ceiling.
 */
export function pointHitsObb3D(
  worldPos: THREE.Vector3,
  obb: Obb2D,
  baseY: number,
  maxHeight: number,
  pad: number,
): boolean {
  if (worldPos.y < baseY - 0.15 - pad || worldPos.y > baseY + maxHeight + pad) {
    return false;
  }
  const dx = worldPos.x - obb.cx;
  const dz = worldPos.z - obb.cz;
  const localX = dx * obb.rx + dz * obb.rz;
  const localZ = dx * obb.fx + dz * obb.fz;
  return Math.abs(localX) < obb.hw + pad && Math.abs(localZ) < obb.hl + pad;
}
