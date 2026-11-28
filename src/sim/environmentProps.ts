import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import { DynamicTerrain } from './terrainPhysics';
import { DumpTruckRig, ProjectFleetManager, ProjectObstacle } from './projectVehicles';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

interface GravelRecord {
  x: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  sx: number;
  sy: number;
  sz: number;
  sinkOffset: number;
}

export class QuarryEnvironment {
  public readonly group = new THREE.Group();
  public readonly dumpTruck: DumpTruckRig;
  public readonly dumpTruckGroup: THREE.Group;
  public readonly fleet: ProjectFleetManager;

  private readonly trenchGroup = new THREE.Group();
  private readonly truckMarkerGroup = new THREE.Group();
  private readonly gradingGroup = new THREE.Group();

  private readonly treeTrunksMesh: THREE.InstancedMesh;
  private readonly treeCanopyLowerMesh: THREE.InstancedMesh;
  private readonly treeCanopyUpperMesh: THREE.InstancedMesh;
  private readonly bouldersMesh: THREE.InstancedMesh;
  private readonly gravelPebblesMesh: THREE.InstancedMesh;
  private readonly gravelRecords: GravelRecord[] = [];

  public readonly truckWorldPos = new THREE.Vector3(10.5, 0, -14.5);
  public readonly truckYaw = Math.PI * 0.18;

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    // 1. Realistic 10-Wheel Heavy Haul Dump Truck at Zone B (with driver & hydraulic bed)
    this.dumpTruck = new DumpTruckRig(materials);
    this.dumpTruckGroup = this.dumpTruck.group;
    const gy = terrain.getHeightAt(this.truckWorldPos.x, this.truckWorldPos.z);
    this.dumpTruckGroup.position.set(this.truckWorldPos.x, gy, this.truckWorldPos.z);
    this.dumpTruckGroup.rotation.order = 'YXZ';
    this.dumpTruckGroup.rotation.y = this.truckYaw;
    this.group.add(this.dumpTruckGroup);

    // 2. Additional Project Vehicles (Tanker Truck, Wheel Loader, Vibratory Compactor, 4x4 Pickup)
    this.fleet = new ProjectFleetManager(materials, terrain);
    this.group.add(this.fleet.group);

    // 3. Site Office Container & Fuel Drums
    this.buildSiteOffice(materials, terrain);

    // 4. Mission Zone Survey Stakes & Markers
    this.buildZoneMarkers(materials, terrain);

    // 5. Quarry Boulders (InstancedMesh)
    this.bouldersMesh = this.buildBoulders(materials, terrain);
    this.group.add(this.bouldersMesh);

    // 6. Small Gravel Stones / Kerikil Kecil scattered in natural soil patches
    this.gravelPebblesMesh = this.buildGravelPebbles(materials, terrain);
    this.group.add(this.gravelPebblesMesh);

    // 7. Perimeter Pine Forest (InstancedMesh)
    const { trunks, lowerCanopy, upperCanopy } = this.buildPineForest(terrain);
    this.treeTrunksMesh = trunks;
    this.treeCanopyLowerMesh = lowerCanopy;
    this.treeCanopyUpperMesh = upperCanopy;
    this.group.add(trunks, lowerCanopy, upperCanopy);
  }

  public setTruckFillRatio(ratio: number): void {
    this.dumpTruck.setFillRatio(ratio);
  }

  public isInsideTruckBed(worldPos: THREE.Vector3): boolean {
    return this.dumpTruck.isInsideBed(worldPos);
  }

  public updateFleet(dt: number, elapsedSec: number, terrain: DynamicTerrain): void {
    this.fleet.update(dt, elapsedSec, terrain);
  }

  public getVehicleObstacles(): ProjectObstacle[] {
    return this.fleet.getObstacles();
  }



  private buildSiteOffice(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const ox = -24;
    const oz = -4;
    const oy = terrain.getHeightAt(ox, oz);

    const yard = new THREE.Group();
    yard.position.set(ox, oy, oz);
    yard.rotation.y = 0.35;
    this.group.add(yard);

    // Shipping container site office
    const containerMat = new THREE.MeshStandardMaterial({
      color: 0x2b4560,
      roughness: 0.62,
      metalness: 0.45,
    });
    const container = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.75, 2.65), containerMat);
    container.position.set(0, 1.375, 0);
    container.castShadow = true;
    container.receiveShadow = true;
    yard.add(container);

    // Office door & window
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.1, 0.08), materials.darkChassis);
    door.position.set(-1.6, 1.05, 1.35);
    yard.add(door);

    const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.08), materials.cabGlass);
    win.position.set(0.8, 1.55, 1.35);
    yard.add(win);

    // Safety fuel drums
    const drumMat = new THREE.MeshStandardMaterial({
      color: 0xc2410c,
      roughness: 0.45,
      metalness: 0.5,
    });
    const drumGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.95, 14);
    [
      [4.2, -0.4],
      [4.95, -0.35],
      [4.55, 0.35],
    ].forEach(([dx, dz]) => {
      const drum = new THREE.Mesh(drumGeo, drumMat);
      drum.position.set(dx, 0.475, dz);
      drum.castShadow = true;
      yard.add(drum);
    });

    // Jersey safety barriers
    const barrierGeo = new THREE.BoxGeometry(2.4, 0.85, 0.45);
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.88 });
    [-3.2, -0.6, 2.0].forEach((bx) => {
      const b = new THREE.Mesh(barrierGeo, barrierMat);
      b.position.set(bx, 0.425, 3.8);
      b.castShadow = true;
      b.receiveShadow = true;
      yard.add(b);
    });
  }

  private buildZoneMarkers(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const createStake = (x: number, z: number) => {
      const g = new THREE.Group();
      const gy = terrain.getHeightAt(x, z);
      g.position.set(x, gy, z);
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 1.45, 8),
        materials.surveyStakeWhite,
      );
      pole.position.y = 0.725;
      pole.castShadow = true;
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.068, 0.32, 8),
        materials.surveyStakeRed,
      );
      cap.position.y = 1.32;
      g.add(pole, cap);
      return g;
    };

    // Zone A: Trench stakes (-15, 16)
    const tc = DynamicTerrain.TRENCH_CENTER;
    const hl = DynamicTerrain.TRENCH_HALF_LEN + 0.5;
    const hw = DynamicTerrain.TRENCH_HALF_WID + 0.5;
    [
      [tc.x - hl, tc.y - hw],
      [tc.x, tc.y - hw],
      [tc.x + hl, tc.y - hw],
      [tc.x - hl, tc.y + hw],
      [tc.x, tc.y + hw],
      [tc.x + hl, tc.y + hw],
    ].forEach(([sx, sz]) => this.trenchGroup.add(createStake(sx, sz)));

    // Translucent dashed outline frame above Zone A
    const frameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(hl * 2, 0.05, hw * 2));
    const frameMat = new THREE.LineBasicMaterial({ color: 0xf59e0b });
    const outline = new THREE.LineSegments(frameGeo, frameMat);
    outline.position.set(tc.x, terrain.getHeightAt(tc.x, tc.y) + 0.15, tc.y);
    this.trenchGroup.add(outline);
    this.group.add(this.trenchGroup);

    // Zone B: Truck loading zone beacon
    const ringGeo = new THREE.RingGeometry(4.2, 4.5, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(
      this.truckWorldPos.x,
      terrain.getHeightAt(this.truckWorldPos.x, this.truckWorldPos.z) + 0.08,
      this.truckWorldPos.z,
    );
    this.truckMarkerGroup.add(ring);
    this.group.add(this.truckMarkerGroup);

    // Zone C: Grading stakes (18, 17)
    const gc = DynamicTerrain.GRADING_CENTER;
    const gr = DynamicTerrain.GRADING_RADIUS + 0.6;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.gradingGroup.add(createStake(gc.x + Math.cos(a) * gr, gc.y + Math.sin(a) * gr));
    }
    this.group.add(this.gradingGroup);
  }

  private buildBoulders(materials: MaterialLibrary, terrain: DynamicTerrain): THREE.InstancedMesh {
    const count = 80;
    const geo = new THREE.DodecahedronGeometry(1.0, 1);
    const mesh = new THREE.InstancedMesh(geo, materials.rockMaterial, count);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    let seed = 9001;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      const angle = rand() * Math.PI * 2;
      const dist = 42 + rand() * 34;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const y = terrain.getHeightAt(x, z);

      const s = 0.6 + rand() * 1.65;
      _dummy.position.set(x, y + s * 0.35, z);
      _dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      _dummy.scale.set(s * (0.8 + rand() * 0.5), s * (0.6 + rand() * 0.4), s * (0.8 + rand() * 0.5));
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);

      const tint = 0.8 + rand() * 0.35;
      _color.setRGB(tint, tint * 0.98, tint * 0.94);
      mesh.setColorAt(i, _color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  private buildGravelPebbles(materials: MaterialLibrary, terrain: DynamicTerrain): THREE.InstancedMesh {
    const count = 720;
    const rawGeo = new THREE.DodecahedronGeometry(0.11, 0);
    const pos = rawGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const h = Math.sin(px * 41.3 + py * 29.7 + pz * 37.1) * 0.5 + 0.5;
      const flatBottom = py < 0 ? 0.52 : 0.78;
      pos.setXYZ(i, px * (0.68 + h * 0.65), py * flatBottom * (0.7 + h * 0.5), pz * (0.68 + h * 0.65));
    }
    const geo = rawGeo.toNonIndexed();
    rawGeo.dispose();
    geo.computeVertexNormals();

    const mesh = new THREE.InstancedMesh(geo, materials.gravelMaterial, count);
    mesh.castShadow = false;
    mesh.receiveShadow = true;

    // Concentrated natural gravel clusters across quarry slopes, banks, and work zones (sebagian tanah berkerikil)
    const clusters = [
      { cx: -14, cz: 15, r: 9.5 },  // Near Zone A trench bank
      { cx: 21, cz: -12, r: 10.5 }, // NE earth embankment
      { cx: 17, cz: 16, r: 9.0 },   // Zone C grading mound slopes
      { cx: -21, cz: -18, r: 11.0 },// NW stockpile mound
      { cx: 4, cz: 9, r: 6.5 },     // Forward work patch in front of excavator spawn
      { cx: -6, cz: -10, r: 8.0 },  // Central quarry gravel vein
      { cx: 28, cz: 4, r: 11.0 },   // East bank gravel slope
      { cx: -28, cz: 26, r: 12.0 }, // SW hillside gravel scatter
    ];

    let seed = 5521;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      let x = 0;
      let z = 0;
      if (i < count * 0.78) {
        const c = clusters[i % clusters.length];
        const a = rand() * Math.PI * 2;
        const d = Math.pow(rand(), 0.72) * c.r;
        x = c.cx + Math.cos(a) * d;
        z = c.cz + Math.sin(a) * d;
      } else {
        const a = rand() * Math.PI * 2;
        const d = 5 + rand() * 52;
        x = Math.cos(a) * d;
        z = Math.sin(a) * d;
      }

      // Keep clear of dump truck & site office footprints
      if (Math.hypot(x - 10.5, z + 14.5) < 4.5 || Math.hypot(x + 24, z + 4) < 5.0) {
        x += 8.5;
      }

      const s = 0.55 + Math.pow(rand(), 1.4) * 1.35;
      const sx = s * (0.85 + rand() * 0.55);
      const sy = s * (0.48 + rand() * 0.38);
      const sz = s * (0.85 + rand() * 0.55);
      const rec: GravelRecord = {
        x,
        z,
        rotX: (rand() - 0.5) * 0.5,
        rotY: rand() * Math.PI * 2,
        rotZ: (rand() - 0.5) * 0.5,
        sx,
        sy,
        sz,
        sinkOffset: sy * 0.038,
      };
      this.gravelRecords.push(rec);

      const y = terrain.getHeightAt(x, z);
      _dummy.position.set(x, y + rec.sinkOffset, z);
      _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);

      // Natural mineral pebble shades: slate grey, warm river sandstone, dark basalt, earthy ochre
      const palette = i % 4;
      const v = 0.78 + rand() * 0.34;
      if (palette === 0) _color.setRGB(0.56 * v, 0.54 * v, 0.50 * v);
      else if (palette === 1) _color.setRGB(0.68 * v, 0.58 * v, 0.45 * v);
      else if (palette === 2) _color.setRGB(0.38 * v, 0.36 * v, 0.34 * v);
      else _color.setRGB(0.60 * v, 0.47 * v, 0.35 * v);
      mesh.setColorAt(i, _color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  public syncGravelAt(wx: number, wz: number, radius: number, terrain: DynamicTerrain): void {
    const rSq = radius * radius;
    let changed = false;
    for (let i = 0; i < this.gravelRecords.length; i++) {
      const rec = this.gravelRecords[i];
      const dx = rec.x - wx;
      const dz = rec.z - wz;
      if (dx * dx + dz * dz <= rSq) {
        const y = terrain.getHeightAt(rec.x, rec.z);
        _dummy.position.set(rec.x, y + rec.sinkOffset, rec.z);
        _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
        _dummy.scale.set(rec.sx, rec.sy, rec.sz);
        _dummy.updateMatrix();
        this.gravelPebblesMesh.setMatrixAt(i, _dummy.matrix);
        changed = true;
      }
    }
    if (changed) {
      this.gravelPebblesMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public syncAllGravel(terrain: DynamicTerrain): void {
    for (let i = 0; i < this.gravelRecords.length; i++) {
      const rec = this.gravelRecords[i];
      const y = terrain.getHeightAt(rec.x, rec.z);
      _dummy.position.set(rec.x, y + rec.sinkOffset, rec.z);
      _dummy.rotation.set(rec.rotX, rec.rotY, rec.rotZ);
      _dummy.scale.set(rec.sx, rec.sy, rec.sz);
      _dummy.updateMatrix();
      this.gravelPebblesMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.gravelPebblesMesh.instanceMatrix.needsUpdate = true;
  }

  private buildPineForest(terrain: DynamicTerrain) {
    const count = 135;
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.2, 7);
    trunkGeo.translate(0, 1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.95 });

    const lowerGeo = new THREE.ConeGeometry(1.8, 4.2, 8);
    lowerGeo.translate(0, 4.2, 0);
    const upperGeo = new THREE.ConeGeometry(1.3, 3.4, 8);
    upperGeo.translate(0, 6.4, 0);
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x2d4c2b,
      roughness: 0.88,
      flatShading: true,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const lowerCanopy = new THREE.InstancedMesh(lowerGeo, foliageMat, count);
    const upperCanopy = new THREE.InstancedMesh(upperGeo, foliageMat, count);
    trunks.castShadow = true;
    lowerCanopy.castShadow = true;
    upperCanopy.castShadow = true;
    lowerCanopy.receiveShadow = true;

    let seed = 7711;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      const dist = 62 + rand() * 68;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;

      // Sample inner terrain if within 78m, otherwise approximate rim elevation
      let y = 11.5 + Math.max(0, dist - 78) * 0.22;
      if (Math.abs(x) < 78 && Math.abs(z) < 78) {
        y = terrain.getHeightAt(x, z);
      }

      const scale = 0.85 + rand() * 0.65;
      _dummy.position.set(x, y - 0.15, z);
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      _dummy.scale.setScalar(scale);
      _dummy.updateMatrix();

      trunks.setMatrixAt(i, _dummy.matrix);
      lowerCanopy.setMatrixAt(i, _dummy.matrix);
      upperCanopy.setMatrixAt(i, _dummy.matrix);

      const g = 0.82 + rand() * 0.34;
      _color.setRGB(g * 0.86, g, g * 0.82);
      lowerCanopy.setColorAt(i, _color);
      upperCanopy.setColorAt(i, _color);
    }

    trunks.instanceMatrix.needsUpdate = true;
    lowerCanopy.instanceMatrix.needsUpdate = true;
    upperCanopy.instanceMatrix.needsUpdate = true;
    if (lowerCanopy.instanceColor) lowerCanopy.instanceColor.needsUpdate = true;
    if (upperCanopy.instanceColor) upperCanopy.instanceColor.needsUpdate = true;

    trunks.computeBoundingSphere();
    lowerCanopy.computeBoundingSphere();
    upperCanopy.computeBoundingSphere();

    return { trunks, lowerCanopy, upperCanopy };
  }

  public dispose(): void {
    this.dumpTruck.dispose();
    this.fleet.dispose();
    this.bouldersMesh.geometry.dispose();
    this.gravelPebblesMesh.geometry.dispose();
    this.treeTrunksMesh.geometry.dispose();
    (this.treeTrunksMesh.material as THREE.Material).dispose();
    this.treeCanopyLowerMesh.geometry.dispose();
    this.treeCanopyUpperMesh.geometry.dispose();
    (this.treeCanopyLowerMesh.material as THREE.Material).dispose();
  }
}
