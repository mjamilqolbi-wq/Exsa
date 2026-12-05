import * as THREE from 'three';
import { MaterialLibrary } from './materials';
import {
  DynamicTerrain,
  getHighwayCenterX,
  getRiverCenterZ,
  getRiverHalfWidth,
  getRiverSurfaceY,
} from './terrainPhysics';
import { SceneryObbCollider } from './indonesianScenery';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _localPos = new THREE.Vector3();

interface AnimatedMinerRig {
  root: THREE.Group;
  torso: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  toolGroup: THREE.Group;
  mode: 'pan' | 'shovel';
  phaseOffset: number;
}

interface WaterSprayDrop {
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  phase: number;
  speed: number;
}

function createRiverWaterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#4d7c7e');
  grad.addColorStop(0.18, '#1f6f78');
  grad.addColorStop(0.5, '#155e75');
  grad.addColorStop(0.82, '#1f6f78');
  grad.addColorStop(1, '#4d7c7e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  let seed = 7331;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Current streaks & sun-lit river ripples flowing along +U
  for (let i = 0; i < 240; i++) {
    const x = rand() * 512;
    const y = 14 + rand() * 228;
    const len = 18 + rand() * 54;
    const h = 1.5 + rand() * 3.0;
    const bright = rand() > 0.35;
    ctx.fillStyle = bright
      ? `rgba(186, 230, 253, ${0.10 + rand() * 0.18})`
      : `rgba(14, 74, 92, ${0.14 + rand() * 0.16})`;
    ctx.beginPath();
    ctx.ellipse(x, y, len * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Foamy whitewater flecks near center rapids & bank edges
  for (let i = 0; i < 90; i++) {
    const x = rand() * 512;
    const edgeBand = rand() < 0.55;
    const y = edgeBand ? (rand() < 0.5 ? 6 + rand() * 24 : 226 + rand() * 24) : 90 + rand() * 76;
    const len = 8 + rand() * 22;
    ctx.fillStyle = `rgba(240, 249, 255, ${0.18 + rand() * 0.28})`;
    ctx.fillRect(x, y, len, 2 + rand() * 2.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(16, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createArtisanalSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 236);

  ctx.fillStyle = '#facc15';
  ctx.textAlign = 'center';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('TAMBANG EMAS RAKYAT', 256, 86);

  ctx.fillStyle = '#e0f2fe';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('PENDULANGAN TRADISIONAL', 256, 142);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('PALONG · DULANG · ALKON SUNGAI', 256, 196);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class RiverAndArtisanalMine {
  public readonly group = new THREE.Group();

  private readonly riverWaterTex: THREE.CanvasTexture;
  private readonly sluiceWaterTex: THREE.CanvasTexture;
  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];
  private readonly ownTextures: THREE.Texture[] = [];

  private readonly structureEntries: Array<{ obj: THREE.Object3D; col: SceneryObbCollider }> = [];
  private readonly structureColliders: SceneryObbCollider[] = [];
  private readonly miners: AnimatedMinerRig[] = [];
  private readonly sprayDrops: WaterSprayDrop[] = [];
  private readonly foamStrips: THREE.Mesh[] = [];

  constructor(materials: MaterialLibrary, terrain: DynamicTerrain) {
    this.riverWaterTex = createRiverWaterTexture();
    this.sluiceWaterTex = createRiverWaterTexture();
    this.sluiceWaterTex.repeat.set(2.5, 1);
    this.ownTextures.push(this.riverWaterTex, this.sluiceWaterTex);

    // 1. Flowing River Water Ribbon + Riverbank Cobbles + Whitewater Rapids Foam
    this.buildFlowingRiverSurface(materials, terrain);

    // 2. Traditional Indonesian Alluvial Gold Mining Camp ("Tambang Rakyat Sungai")
    this.buildArtisanalMineCamp(materials, terrain);
  }

  private buildFlowingRiverSurface(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const xStart = -132;
    const xEnd = 128;
    const segs = 96;

    const vertCount = (segs + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = THREE.MathUtils.lerp(xStart, xEnd, t);
      const cz = getRiverCenterZ(x);
      const wy = getRiverSurfaceY(x);
      const hw = getRiverHalfWidth(x) + 0.85;

      // Water flows East -> West (xEnd -> xStart) so +U runs downstream
      const u = (xEnd - x) / 14;
      const vi = i * 2;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = wy;
      positions[vi * 3 + 2] = cz - hw;

      positions[(vi + 1) * 3] = x;
      positions[(vi + 1) * 3 + 1] = wy;
      positions[(vi + 1) * 3 + 2] = cz + hw;

      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = 0;
      uvs[(vi + 1) * 2] = u;
      uvs[(vi + 1) * 2 + 1] = 1;

      if (i < segs) {
        indices.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
      }
    }

    const waterGeo = new THREE.BufferGeometry();
    waterGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    waterGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    waterGeo.setIndex(indices);
    waterGeo.computeVertexNormals();

    const waterMat = new THREE.MeshPhysicalMaterial({
      map: this.riverWaterTex,
      color: 0xbbe8f2,
      roughness: 0.16,
      metalness: 0.08,
      clearcoat: 0.85,
      clearcoatRoughness: 0.18,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    this.ownGeometries.push(waterGeo);
    this.ownMaterials.push(waterMat);

    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.receiveShadow = true;
    waterMesh.renderOrder = 3;
    this.group.add(waterMesh);

    // Subtle whitewater rapids foam patches downstream of shallow riffles
    const foamGeo = new THREE.PlaneGeometry(3.8, 1.4);
    foamGeo.rotateX(-Math.PI / 2);
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.ownGeometries.push(foamGeo);
    this.ownMaterials.push(foamMat);

    [110, 96, 84, 62, 34, -8, -48].forEach((fx, idx) => {
      const foam = new THREE.Mesh(foamGeo, foamMat);
      const fz = getRiverCenterZ(fx) + (idx % 2 === 0 ? -1.1 : 1.1);
      foam.position.set(fx, getRiverSurfaceY(fx) + 0.03, fz);
      foam.rotation.y = 0.11;
      foam.renderOrder = 4;
      this.group.add(foam);
      this.foamStrips.push(foam);
    });

    // Smooth wet river cobbles lining banks & shallow riffles (InstancedMesh)
    const cobbleCount = 190;
    const cobbleGeo = new THREE.DodecahedronGeometry(0.32, 1);
    const cobbleMat = materials.rockMaterial.clone();
    cobbleMat.roughness = 0.42;
    this.ownGeometries.push(cobbleGeo);
    this.ownMaterials.push(cobbleMat);

    const cobbles = new THREE.InstancedMesh(cobbleGeo, cobbleMat, cobbleCount);
    cobbles.castShadow = true;
    cobbles.receiveShadow = true;

    let seed = 6109;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    let attempts = 0;
    while (placed < cobbleCount && attempts < 900) {
      attempts++;
      const x = -114 + rand() * 228;
      // Keep highway bridge deck zone unobstructed above bridge piers
      if (Math.abs(x - getHighwayCenterX(getRiverCenterZ(x))) < 3.5 && rand() < 0.6) continue;

      const cz = getRiverCenterZ(x);
      const rhw = getRiverHalfWidth(x);
      const side = rand() < 0.5 ? -1 : 1;
      const offsetZ = side * (rhw * 0.58 + rand() * 2.6);
      const z = cz + offsetZ;

      // Leave clear workspace right around the sluice chute mouth
      if (x >= 87 && x <= 99 && z >= 39 && z <= 45.5 && rand() < 0.75) continue;

      const gy = terrain.getHeightAt(THREE.MathUtils.clamp(x, -118, 118), THREE.MathUtils.clamp(z, -118, 118));
      const s = 0.55 + rand() * 1.45;
      _dummy.position.set(x, gy + s * 0.08, z);
      _dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      _dummy.scale.set(s * (0.9 + rand() * 0.45), s * (0.45 + rand() * 0.25), s * (0.85 + rand() * 0.4));
      _dummy.updateMatrix();
      cobbles.setMatrixAt(placed, _dummy.matrix);

      const v = 0.52 + rand() * 0.35;
      _color.setRGB(v * 0.92, v * 0.94, v * 0.98);
      cobbles.setColorAt(placed, _color);
      placed++;
    }
    cobbles.count = placed;
    cobbles.instanceMatrix.needsUpdate = true;
    if (cobbles.instanceColor) cobbles.instanceColor.needsUpdate = true;
    cobbles.computeBoundingSphere();
    this.group.add(cobbles);
  }

  private buildArtisanalMineCamp(materials: MaterialLibrary, terrain: DynamicTerrain): void {
    const blueTarpMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const carpetMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.96,
    });
    const sackMat = new THREE.MeshStandardMaterial({
      color: 0xe7e5e4,
      roughness: 0.88,
    });
    const sackYellowMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      roughness: 0.84,
    });
    const bambooMat = new THREE.MeshStandardMaterial({
      color: 0xa17c47,
      roughness: 0.82,
    });
    const hoseBlueMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.55,
    });
    const pumpRedMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.38,
      metalness: 0.45,
    });
    const sluiceWaterMat = new THREE.MeshPhysicalMaterial({
      map: this.sluiceWaterTex,
      color: 0xcbe9f2,
      roughness: 0.18,
      transparent: true,
      opacity: 0.78,
    });
    const dulangMat = new THREE.MeshStandardMaterial({
      color: 0x7c4a26,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const signTex = createArtisanalSignTexture();
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.45,
    });
    this.ownTextures.push(signTex);
    this.ownMaterials.push(
      blueTarpMat,
      carpetMat,
      sackMat,
      sackYellowMat,
      bambooMat,
      hoseBlueMat,
      pumpRedMat,
      sluiceWaterMat,
      dulangMat,
      signMat,
    );

    // A. Info Signboard at the alluvial river mine overlook (83.2, 37.8)
    const signX = 83.2;
    const signZ = 37.8;
    const signY = terrain.getHeightAt(signX, signZ);
    const signGrp = new THREE.Group();
    signGrp.position.set(signX, signY, signZ);
    signGrp.rotation.y = -0.52;
    const signPostGeo = new THREE.CylinderGeometry(0.055, 0.065, 2.7, 8);
    const signBoardGeo = new THREE.BoxGeometry(2.6, 1.3, 0.08);
    this.ownGeometries.push(signPostGeo, signBoardGeo);
    [-0.95, 0.95].forEach((px) => {
      const p = new THREE.Mesh(signPostGeo, materials.darkChassis);
      p.position.set(px, 1.35, 0);
      p.castShadow = true;
      signGrp.add(p);
    });
    const sb = new THREE.Mesh(signBoardGeo, signMat);
    sb.position.set(0, 2.15, 0);
    sb.castShadow = true;
    signGrp.add(sb);
    this.group.add(signGrp);
    const signCol: SceneryObbCollider = {
      x: signX,
      z: signZ,
      yaw: signGrp.rotation.y,
      halfW: 1.4,
      minL: -0.3,
      maxL: 0.3,
      maxY: 2.9,
    };
    this.structureColliders.push(signCol);
    this.structureEntries.push({ obj: signGrp, col: signCol });

    // B. Blue Tarp Miner Shelter ("Tenda Pendulang") + Stacked Ore Sacks ("Karung") at (88.5, 40.5)
    const sx = 88.5;
    const sz = 40.5;
    const sy = terrain.getHeightAt(sx, sz);
    const camp = new THREE.Group();
    camp.position.set(sx, sy, sz);
    camp.rotation.y = 0.14;

    const poleGeo = new THREE.CylinderGeometry(0.055, 0.07, 2.45, 7);
    const tarpRoofGeo = new THREE.BoxGeometry(3.8, 0.05, 3.0);
    const tableGeo = new THREE.BoxGeometry(1.85, 0.72, 0.88);
    const sackGeo = new THREE.DodecahedronGeometry(0.32, 1);
    const crateGeo = new THREE.BoxGeometry(0.9, 0.45, 0.65);
    this.ownGeometries.push(poleGeo, tarpRoofGeo, tableGeo, sackGeo, crateGeo);

    [
      [-1.55, -1.15, 2.35],
      [1.55, -1.15, 2.35],
      [-1.55, 1.15, 1.95],
      [1.55, 1.15, 1.95],
    ].forEach(([px, pz, h]) => {
      const pole = new THREE.Mesh(poleGeo, bambooMat);
      pole.scale.y = h / 2.45;
      pole.position.set(px, h * 0.5, pz);
      pole.castShadow = true;
      camp.add(pole);
    });

    const tarpRoof = new THREE.Mesh(tarpRoofGeo, blueTarpMat);
    tarpRoof.position.set(0, 2.22, 0);
    tarpRoof.rotation.x = 0.18;
    tarpRoof.castShadow = true;
    tarpRoof.receiveShadow = true;
    camp.add(tarpRoof);

    const workTable = new THREE.Mesh(tableGeo, materials.woodTimber);
    workTable.position.set(-0.55, 0.36, -0.35);
    workTable.castShadow = true;
    camp.add(workTable);

    const goldPanBowlGeo = new THREE.ConeGeometry(0.28, 0.12, 16, 1, true);
    this.ownGeometries.push(goldPanBowlGeo);
    const panOnTable = new THREE.Mesh(goldPanBowlGeo, dulangMat);
    panOnTable.position.set(-0.6, 0.78, -0.3);
    panOnTable.rotation.x = Math.PI;
    const goldSpeckGeo = new THREE.OctahedronGeometry(0.055, 0);
    this.ownGeometries.push(goldSpeckGeo);
    const panGold = new THREE.Mesh(goldSpeckGeo, materials.goldMetal);
    panGold.position.set(-0.6, 0.76, -0.3);
    camp.add(panOnTable, panGold);

    // Stacked woven sacks filled with alluvial ore beside shelter
    [
      [1.05, 0.18, 0.4, 0],
      [1.52, 0.18, 0.45, 0.4],
      [1.24, 0.18, -0.05, -0.3],
      [1.26, 0.46, 0.28, 0.2],
      [-1.35, 0.18, 0.62, 0.7],
    ].forEach(([kx, ky, kz, rot], idx) => {
      const sack = new THREE.Mesh(sackGeo, idx % 2 === 0 ? sackMat : sackYellowMat);
      sack.position.set(kx, ky, kz);
      sack.rotation.set(0.08, rot, 0.12);
      sack.scale.set(1.05, 0.62, 1.35);
      sack.castShadow = true;
      camp.add(sack);
    });

    const woodCrate = new THREE.Mesh(crateGeo, materials.woodTimber);
    woodCrate.position.set(0.35, 0.225, 0.55);
    camp.add(woodCrate);

    this.group.add(camp);
    const campCol: SceneryObbCollider = {
      x: sx,
      z: sz,
      yaw: camp.rotation.y,
      halfW: 2.0,
      minL: -1.5,
      maxL: 1.5,
      maxY: 2.5,
    };
    this.structureColliders.push(campCol);
    this.structureEntries.push({ obj: camp, col: campCol });

    // C. 2× Traditional Wooden Sluice Boxes ("Palong / Kasbok") + Bamboo Ayakan Screen at (94.5, 42.0) & (99.0, 41.2)
    const boxBottomGeo = new THREE.BoxGeometry(0.92, 0.08, 3.6);
    const boxSideGeo = new THREE.BoxGeometry(0.08, 0.34, 3.6);
    const riffleGeo = new THREE.BoxGeometry(0.82, 0.07, 0.06);
    const carpetGeo = new THREE.BoxGeometry(0.80, 0.025, 3.2);
    const flowStripGeo = new THREE.PlaneGeometry(0.78, 3.25);
    flowStripGeo.rotateX(-Math.PI / 2);
    const trestleLegGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.55, 6);
    const headBoxGeo = new THREE.BoxGeometry(1.08, 0.44, 0.92);
    const goldFlakeGeo = new THREE.BoxGeometry(0.09, 0.03, 0.05);
    this.ownGeometries.push(
      boxBottomGeo,
      boxSideGeo,
      riffleGeo,
      carpetGeo,
      flowStripGeo,
      trestleLegGeo,
      headBoxGeo,
      goldFlakeGeo,
    );

    const sluiceSites = [
      { x: 94.4, z: 42.2, yaw: 0.10 },
      { x: 98.8, z: 41.3, yaw: -0.06 },
    ];

    sluiceSites.forEach(({ x, z, yaw }, sIdx) => {
      const py = terrain.getHeightAt(x, z);
      const palong = new THREE.Group();
      palong.position.set(x, py, z);
      palong.rotation.y = yaw;

      // Support timber A-frame trestles (higher at -Z inland, sloping toward +Z river)
      [-1.3, 0.25, 1.4].forEach((tz, tIdx) => {
        const legH = tIdx === 0 ? 1.48 : tIdx === 1 ? 1.05 : 0.62;
        [-0.45, 0.45].forEach((lx) => {
          const leg = new THREE.Mesh(trestleLegGeo, materials.woodTimber);
          leg.scale.y = legH / 1.55;
          leg.position.set(lx, legH * 0.5, tz);
          leg.castShadow = true;
          palong.add(leg);
        });
      });

      const chutePivot = new THREE.Group();
      chutePivot.position.set(0, 1.05, 0);
      chutePivot.rotation.x = 0.25; // Tilts down toward the river (+Z)

      const bottom = new THREE.Mesh(boxBottomGeo, materials.woodTimber);
      bottom.castShadow = true;
      const sideL = new THREE.Mesh(boxSideGeo, materials.woodTimber);
      sideL.position.set(-0.46, 0.17, 0);
      const sideR = new THREE.Mesh(boxSideGeo, materials.woodTimber);
      sideR.position.set(0.46, 0.17, 0);
      const carpet = new THREE.Mesh(carpetGeo, carpetMat);
      carpet.position.set(0, 0.052, 0.12);

      const flowPlane = new THREE.Mesh(flowStripGeo, sluiceWaterMat);
      flowPlane.position.set(0, 0.105, 0.14);

      const header = new THREE.Mesh(headBoxGeo, materials.woodTimber);
      header.position.set(0, 0.22, -1.65);
      header.castShadow = true;

      chutePivot.add(bottom, sideL, sideR, carpet, flowPlane, header);

      // Transverse wooden/bamboo riffle bars + trapped alluvial gold specks
      for (let r = 0; r < 8; r++) {
        const rz = -1.0 + r * 0.36;
        const riffle = new THREE.Mesh(riffleGeo, bambooMat);
        riffle.position.set(0, 0.088, rz);
        chutePivot.add(riffle);

        if (r < 5) {
          const flake = new THREE.Mesh(goldFlakeGeo, materials.goldMetal);
          flake.position.set(((r + sIdx) % 2 === 0 ? -0.18 : 0.18), 0.075, rz - 0.05);
          chutePivot.add(flake);
        }
      }

      palong.add(chutePivot);
      this.group.add(palong);

      const palongCol: SceneryObbCollider = {
        x,
        z,
        yaw,
        halfW: 0.72,
        minL: -2.0,
        maxL: 2.0,
        maxY: 1.85,
      };
      this.structureColliders.push(palongCol);
      this.structureEntries.push({ obj: palong, col: palongCol });
    });

    // D. Bamboo Classifier Screen ("Ayakan Pasir Emas") + Wet Gravel Heap at (96.5, 40.3)
    const ayakanGrp = new THREE.Group();
    const ayX = 96.5;
    const ayZ = 40.3;
    ayakanGrp.position.set(ayX, terrain.getHeightAt(ayX, ayZ), ayZ);
    ayakanGrp.rotation.y = 0.32;
    const frameBarGeo = new THREE.CylinderGeometry(0.032, 0.036, 1.35, 6);
    const meshPlateGeo = new THREE.BoxGeometry(0.95, 0.04, 1.15);
    const gravelHeapGeo = new THREE.ConeGeometry(0.95, 0.45, 10);
    this.ownGeometries.push(frameBarGeo, meshPlateGeo, gravelHeapGeo);

    const heap = new THREE.Mesh(gravelHeapGeo, materials.rockMaterial);
    heap.position.set(0, 0.18, 0);
    heap.scale.set(1.1, 1.0, 1.0);
    const screen = new THREE.Mesh(meshPlateGeo, bambooMat);
    screen.position.set(0, 0.65, 0);
    screen.rotation.x = 0.55;
    [-0.48, 0.48].forEach((bx) => {
      const leg = new THREE.Mesh(frameBarGeo, bambooMat);
      leg.position.set(bx, 0.52, -0.35);
      leg.rotation.x = 0.25;
      ayakanGrp.add(leg);
    });
    ayakanGrp.add(heap, screen);
    this.group.add(ayakanGrp);

    // E. Diesel Water Pump ("Mesin Alkon Tambang") + River Suction Hose & Sluice Spray Jet
    const pumpX = 92.2;
    const pumpZ = 43.3;
    const pumpY = terrain.getHeightAt(pumpX, pumpZ);
    const pumpGrp = new THREE.Group();
    pumpGrp.position.set(pumpX, pumpY, pumpZ);
    pumpGrp.rotation.y = -0.22;

    const skidGeo = new THREE.BoxGeometry(0.95, 0.10, 0.72);
    const motorGeo = new THREE.BoxGeometry(0.42, 0.38, 0.36);
    const tankGeo = new THREE.BoxGeometry(0.32, 0.16, 0.24);
    const voluteGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.14, 12);
    voluteGeo.rotateZ(Math.PI / 2);
    this.ownGeometries.push(skidGeo, motorGeo, tankGeo, voluteGeo);

    const pSkid = new THREE.Mesh(skidGeo, materials.darkChassis);
    pSkid.position.y = 0.05;
    const pMotor = new THREE.Mesh(motorGeo, materials.gunmetalSteel);
    pMotor.position.set(-0.14, 0.28, 0);
    pMotor.castShadow = true;
    const pTank = new THREE.Mesh(tankGeo, pumpRedMat);
    pTank.position.set(-0.14, 0.53, 0);
    const pVolute = new THREE.Mesh(voluteGeo, materials.chromeRod);
    pVolute.position.set(0.24, 0.26, 0);
    pumpGrp.add(pSkid, pMotor, pTank, pVolute);
    this.group.add(pumpGrp);

    const pumpCol: SceneryObbCollider = {
      x: pumpX,
      z: pumpZ,
      yaw: pumpGrp.rotation.y,
      halfW: 0.65,
      minL: -0.5,
      maxL: 0.5,
      maxY: 0.9,
    };
    this.structureColliders.push(pumpCol);
    this.structureEntries.push({ obj: pumpGrp, col: pumpCol });

    // Suction hose from pump into river & discharge hose up to Palong #1 header
    const suctionCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(pumpX + 0.22, pumpY + 0.28, pumpZ),
      new THREE.Vector3(92.4, pumpY + 0.18, 44.4),
      new THREE.Vector3(92.8, getRiverSurfaceY(92.8) - 0.18, 46.2),
    ]);
    const suctionGeo = new THREE.TubeGeometry(suctionCurve, 14, 0.055, 7, false);
    const dischargeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(pumpX + 0.22, pumpY + 0.42, pumpZ - 0.05),
      new THREE.Vector3(92.7, pumpY + 0.35, 41.6),
      new THREE.Vector3(94.2, terrain.getHeightAt(94.4, 42.2) + 1.65, 40.65),
    ]);
    const dischargeGeo = new THREE.TubeGeometry(dischargeCurve, 16, 0.048, 7, false);
    this.ownGeometries.push(suctionGeo, dischargeGeo);
    this.group.add(
      new THREE.Mesh(suctionGeo, materials.hydraulicHose),
      new THREE.Mesh(dischargeGeo, hoseBlueMat),
    );

    // Animated water splash droplets spraying from Alkon hose into the two Palong chutes
    const dropGeo = new THREE.SphereGeometry(0.055, 6, 5);
    const dropMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.78,
    });
    this.ownGeometries.push(dropGeo);
    this.ownMaterials.push(dropMat);
    for (let i = 0; i < 10; i++) {
      const drop = new THREE.Mesh(dropGeo, dropMat);
      const basePos =
        i < 6
          ? new THREE.Vector3(94.25, terrain.getHeightAt(94.4, 42.2) + 1.56, 40.75)
          : new THREE.Vector3(98.75, terrain.getHeightAt(98.8, 41.3) + 1.52, 39.85);
      drop.position.copy(basePos);
      this.group.add(drop);
      this.sprayDrops.push({
        mesh: drop,
        origin: basePos,
        phase: (i / 10) * Math.PI * 2,
        speed: 3.4 + (i % 3) * 0.7,
      });
    }

    // F. 3 Animated Traditional Indonesian Gold Miners ("Pendulang Emas" with Caping & Dulang)
    this.buildAnimatedMiners(materials, terrain, dulangMat, bambooMat);
  }

  private buildAnimatedMiners(
    materials: MaterialLibrary,
    terrain: DynamicTerrain,
    dulangMat: THREE.MeshStandardMaterial,
    bambooMat: THREE.MeshStandardMaterial,
  ): void {
    const shirtColors = [0x1d4ed8, 0x15803d, 0xb45309];
    const legGeo = new THREE.CylinderGeometry(0.075, 0.065, 0.76, 8);
    const torsoGeo = new THREE.BoxGeometry(0.38, 0.48, 0.24);
    const armGeo = new THREE.CylinderGeometry(0.05, 0.044, 0.50, 7);
    const headGeo = new THREE.SphereGeometry(0.115, 10, 8);
    const capingGeo = new THREE.ConeGeometry(0.32, 0.16, 14);
    const dulangGeo = new THREE.ConeGeometry(0.32, 0.12, 16, 1, true);
    const shovelHandleGeo = new THREE.CylinderGeometry(0.022, 0.024, 1.15, 6);
    const shovelBladeGeo = new THREE.BoxGeometry(0.22, 0.03, 0.26);
    this.ownGeometries.push(
      legGeo,
      torsoGeo,
      armGeo,
      headGeo,
      capingGeo,
      dulangGeo,
      shovelHandleGeo,
      shovelBladeGeo,
    );

    const configs: Array<{ x: number; z: number; yaw: number; mode: 'pan' | 'shovel'; phase: number }> = [
      { x: 93.4, z: 44.35, yaw: 0.2, mode: 'pan', phase: 0.0 },
      { x: 96.8, z: 44.05, yaw: -0.25, mode: 'pan', phase: 2.1 },
      { x: 95.3, z: 41.3, yaw: -1.1, mode: 'shovel', phase: 1.0 },
    ];

    configs.forEach((cfg, idx) => {
      const shirtMat = new THREE.MeshStandardMaterial({
        color: shirtColors[idx % shirtColors.length],
        roughness: 0.82,
      });
      this.ownMaterials.push(shirtMat);

      const root = new THREE.Group();
      const gy = terrain.getHeightAt(cfg.x, cfg.z);
      root.position.set(cfg.x, gy, cfg.z);
      root.rotation.y = cfg.yaw;

      [-0.12, 0.12].forEach((lx) => {
        const leg = new THREE.Mesh(legGeo, materials.operatorSuit);
        leg.position.set(lx, 0.38, 0);
        leg.castShadow = true;
        root.add(leg);
      });

      const torso = new THREE.Group();
      torso.position.set(0, 0.78, 0);
      const chest = new THREE.Mesh(torsoGeo, shirtMat);
      chest.position.y = 0.22;
      chest.castShadow = true;
      torso.add(chest);

      const head = new THREE.Mesh(headGeo, materials.operatorSkin);
      head.position.set(0, 0.58, 0.02);
      const caping = new THREE.Mesh(capingGeo, bambooMat);
      caping.position.set(0, 0.69, 0.02);
      caping.castShadow = true;
      torso.add(head, caping);

      const armL = new THREE.Group();
      armL.position.set(-0.23, 0.40, 0);
      const armLMesh = new THREE.Mesh(armGeo, shirtMat);
      armLMesh.position.y = -0.22;
      armL.add(armLMesh);

      const armR = new THREE.Group();
      armR.position.set(0.23, 0.40, 0);
      const armRMesh = new THREE.Mesh(armGeo, shirtMat);
      armRMesh.position.y = -0.22;
      armR.add(armRMesh);

      torso.add(armL, armR);
      root.add(torso);

      const toolGroup = new THREE.Group();
      if (cfg.mode === 'pan') {
        const dulang = new THREE.Mesh(dulangGeo, dulangMat);
        dulang.rotation.x = Math.PI;
        dulang.castShadow = true;
        const goldSand = new THREE.Mesh(
          new THREE.CircleGeometry(0.11, 10),
          materials.goldMetal,
        );
        goldSand.rotation.x = -Math.PI / 2;
        goldSand.position.y = -0.02;
        this.ownGeometries.push(goldSand.geometry);
        toolGroup.add(dulang, goldSand);
        toolGroup.position.set(0, 0.72, 0.44);
        torso.rotation.x = 0.52;
        armL.rotation.x = -0.78;
        armR.rotation.x = -0.78;
      } else {
        const handle = new THREE.Mesh(shovelHandleGeo, materials.woodTimber);
        handle.rotation.x = 0.85;
        handle.position.set(0, 0.15, 0.25);
        const blade = new THREE.Mesh(shovelBladeGeo, materials.gunmetalSteel);
        blade.position.set(0, -0.22, 0.68);
        blade.rotation.x = 0.35;
        toolGroup.add(handle, blade);
        toolGroup.position.set(0.16, 0.86, 0.18);
      }
      root.add(toolGroup);

      this.group.add(root);
      this.miners.push({
        root,
        torso,
        armL,
        armR,
        toolGroup,
        mode: cfg.mode,
        phaseOffset: cfg.phase,
      });
    });
  }

  public getStructureColliders(): readonly SceneryObbCollider[] {
    return this.structureColliders;
  }

  public pointHitsStructure(worldPos: THREE.Vector3, pad: number): boolean {
    for (let i = 0; i < this.structureEntries.length; i++) {
      const entry = this.structureEntries[i];
      const dx = worldPos.x - entry.obj.position.x;
      const dz = worldPos.z - entry.obj.position.z;
      if (dx * dx + dz * dz > 24) continue;
      entry.obj.updateWorldMatrix(true, false);
      _localPos.copy(worldPos);
      entry.obj.worldToLocal(_localPos);
      const col = entry.col;
      if (
        Math.abs(_localPos.x) < col.halfW + pad &&
        _localPos.z > col.minL - pad &&
        _localPos.z < col.maxL + pad &&
        _localPos.y > -0.35 &&
        _localPos.y < col.maxY + pad
      ) {
        return true;
      }
    }
    return false;
  }

  public update(dt: number, elapsedSec: number, isEmergencyPaused = false): void {
    // Scroll river flow & sluice wash water continuously
    this.riverWaterTex.offset.x = (this.riverWaterTex.offset.x + dt * 0.44) % 1;
    this.sluiceWaterTex.offset.x = (this.sluiceWaterTex.offset.x + dt * 1.15) % 1;

    for (let i = 0; i < this.foamStrips.length; i++) {
      const s = 0.88 + 0.18 * Math.sin(elapsedSec * 2.8 + i * 1.4);
      this.foamStrips[i].scale.set(s, 1, 0.85 + 0.2 * Math.cos(elapsedSec * 3.1 + i));
    }

    if (isEmergencyPaused) return;

    // Animate Alkon pump spray into Palong sluice boxes
    for (let i = 0; i < this.sprayDrops.length; i++) {
      const d = this.sprayDrops[i];
      const u = ((elapsedSec * d.speed + d.phase) % 1);
      d.mesh.position.set(
        d.origin.x + Math.sin(d.phase * 5) * 0.14 * u,
        d.origin.y - u * u * 0.42 + 0.08 * u,
        d.origin.z + u * 0.58,
      );
      d.mesh.scale.setScalar(1.0 - u * 0.45);
    }

    // Animate traditional gold miners swirling dulang pans & shoveling gravel
    for (let i = 0; i < this.miners.length; i++) {
      const m = this.miners[i];
      const t = elapsedSec * 2.6 + m.phaseOffset;
      if (m.mode === 'pan') {
        const swirlX = Math.cos(t * 2.1) * 0.11;
        const swirlZ = Math.sin(t * 2.1) * 0.11;
        m.toolGroup.position.set(swirlX, 0.72 + Math.sin(t * 4.2) * 0.025, 0.44 + swirlZ);
        m.toolGroup.rotation.z = swirlX * 1.8;
        m.toolGroup.rotation.x = swirlZ * 1.4;
        m.torso.rotation.y = swirlX * 1.4;
        m.armL.rotation.z = -swirlX * 1.5;
        m.armR.rotation.z = -swirlX * 1.5;
      } else {
        const scoop = Math.sin(t * 0.9);
        m.torso.rotation.x = 0.22 + Math.max(0, scoop) * 0.34;
        m.torso.rotation.y = Math.cos(t * 0.9) * 0.42;
        m.toolGroup.position.set(0.16 + Math.cos(t * 0.9) * 0.18, 0.82 - Math.max(0, scoop) * 0.18, 0.22);
        m.toolGroup.rotation.y = m.torso.rotation.y;
        m.armL.rotation.x = -0.55 - scoop * 0.35;
        m.armR.rotation.x = -0.65 - scoop * 0.35;
      }
    }
  }

  public dispose(): void {
    this.ownGeometries.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
    this.ownTextures.forEach((t) => t.dispose());
  }
}
