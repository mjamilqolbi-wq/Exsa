import * as THREE from 'three';

export interface MaterialLibrary {
  yellowPaint: THREE.MeshPhysicalMaterial;
  yellowAccent: THREE.MeshStandardMaterial;
  darkChassis: THREE.MeshStandardMaterial;
  gunmetalSteel: THREE.MeshStandardMaterial;
  chromeRod: THREE.MeshPhysicalMaterial;
  hydraulicHose: THREE.MeshStandardMaterial;
  rubberTrack: THREE.MeshStandardMaterial;
  trackShoeSteel: THREE.MeshStandardMaterial;
  bucketSteel: THREE.MeshStandardMaterial;
  bucketTeeth: THREE.MeshStandardMaterial;
  hazardStripe: THREE.MeshStandardMaterial;
  brandDecal: THREE.MeshPhysicalMaterial;
  rearWarningDecal: THREE.MeshStandardMaterial;
  louverPanel: THREE.MeshStandardMaterial;
  treadPlate: THREE.MeshStandardMaterial;
  cabMonitor: THREE.MeshStandardMaterial;
  beaconAmber: THREE.MeshStandardMaterial;
  mirrorGlass: THREE.MeshPhysicalMaterial;
  cabGlass: THREE.MeshPhysicalMaterial;
  cabInterior: THREE.MeshStandardMaterial;
  workLightEmissive: THREE.MeshStandardMaterial;
  brakeLightEmissive: THREE.MeshStandardMaterial;
  terrainMaterial: THREE.MeshStandardMaterial;
  outerTerrainMaterial: THREE.MeshStandardMaterial;
  rockMaterial: THREE.MeshStandardMaterial;
  truckBodyPaint: THREE.MeshPhysicalMaterial;
  truckBedSteel: THREE.MeshStandardMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  dirtPayload: THREE.MeshStandardMaterial;
  crushedDirtMaterial: THREE.MeshStandardMaterial;
  gravelMaterial: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  surveyStakeRed: THREE.MeshStandardMaterial;
  surveyStakeWhite: THREE.MeshStandardMaterial;
  operatorSkin: THREE.MeshStandardMaterial;
  operatorVest: THREE.MeshStandardMaterial;
  operatorSuit: THREE.MeshStandardMaterial;
  safetyHelmet: THREE.MeshStandardMaterial;
  brassFitting: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function createNoiseBumpTexture(size = 256, contrast = 32): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < data.length; i += 4) {
    const n = 128 + (rand() - 0.5) * contrast * 2;
    const v = Math.max(0, Math.min(255, n));
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function createSoilDetailTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c49d76';
  ctx.fillRect(0, 0, size, size);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 7200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * 2.5;
    const shade = 146 + (rand() - 0.5) * 78;
    const red = Math.max(0, Math.min(255, Math.floor(shade + 18)));
    const green = Math.max(0, Math.min(255, Math.floor(shade - 6)));
    const blue = Math.max(0, Math.min(255, Math.floor(shade - 28)));
    ctx.fillStyle = `rgb(${red}, ${green}, ${blue})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scattered fine mineral gravel grit specks on soil texture
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rw = 1.2 + rand() * 2.4;
    const rh = 0.9 + rand() * 1.8;
    const gShade = Math.floor(110 + rand() * 75);
    ctx.fillStyle = `rgba(${gShade + 8}, ${gShade + 2}, ${gShade - 8}, 0.55)`;
    ctx.fillRect(x, y, rw, rh);
  }

  ctx.strokeStyle = 'rgba(78, 48, 24, 0.16)';
  for (let i = 0; i < 120; i++) {
    const y = rand() * size;
    ctx.lineWidth = 1 + rand() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + (rand() - 0.5) * 18, size * 0.66, y + (rand() - 0.5) * 18, size, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHazardStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#18181b';
  for (let i = -256; i < 512; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 24, 0);
    ctx.lineTo(i - 232, 256);
    ctx.lineTo(i - 256, 256);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrandDecalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#eb9f05';
  ctx.fillRect(0, 0, 512, 160);

  // Dark industrial stripe
  ctx.fillStyle = '#181b20';
  ctx.beginPath();
  ctx.moveTo(0, 32);
  ctx.lineTo(420, 32);
  ctx.lineTo(392, 128);
  ctx.lineTo(0, 128);
  ctx.closePath();
  ctx.fill();

  // Accent red/orange slash
  ctx.fillStyle = '#d9480f';
  ctx.beginPath();
  ctx.moveTo(432, 32);
  ctx.lineTo(465, 32);
  ctx.lineTo(437, 128);
  ctx.lineTo(404, 128);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText('TERRAFORGE', 24, 82);

  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('EX-320D  HYDRAULIC', 26, 114);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRearWarningTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#eb9f05';
  ctx.fillRect(0, 0, 512, 160);

  ctx.fillStyle = '#18181b';
  ctx.fillRect(28, 22, 456, 116);

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 30, 440, 100);

  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TERRAFORGE  320', 256, 78);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('AWAS RADIUS PUTAR  ·  JAGA JARAK', 256, 112);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLouverTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 12; y < 244; y += 16) {
    ctx.fillStyle = '#101216';
    ctx.fillRect(16, y, 224, 8);
    ctx.fillStyle = '#3b414c';
    ctx.fillRect(16, y + 8, 224, 3);
  }
  ctx.strokeStyle = '#3b414c';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 248);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTreadPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#262a32';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#474f5c';
  for (let y = 8; y < 128; y += 16) {
    for (let x = 8; x < 128; x += 16) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(((x + y) / 16) % 2 === 0 ? Math.PI / 4 : -Math.PI / 4);
      ctx.fillRect(-4, -1.5, 8, 3);
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCabMonitorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#09111a';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#0ea5e9';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 244, 180);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('EX-320 MONITOR', 20, 34);

  // Gauges
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(20, 54, 150, 14);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(20, 84, 120, 14);
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(20, 114, 180, 14);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '14px monospace';
  ctx.fillText('TEMP  84C   OIL OK', 20, 156);
  ctx.fillText('HYD  265 BAR', 20, 174);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTrackTreadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b1d21';
  ctx.fillRect(0, 0, 128, 256);

  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(8, y + 4, 112, 16);
    ctx.fillStyle = '#121316';
    ctx.fillRect(54, y + 4, 20, 16);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMaterialLibrary(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): MaterialLibrary {
  const maxAniso = isSoftwareGl ? 1 : Math.min(4, renderer.capabilities.getMaxAnisotropy());

  const soilTex = createSoilDetailTexture(512);
  soilTex.anisotropy = maxAniso;

  const soilBump = createNoiseBumpTexture(256, 48);
  soilBump.anisotropy = maxAniso;

  const hazardTex = createHazardStripeTexture();
  hazardTex.anisotropy = maxAniso;

  const brandTex = createBrandDecalTexture();
  brandTex.anisotropy = maxAniso;

  const rearWarnTex = createRearWarningTexture();
  rearWarnTex.anisotropy = maxAniso;

  const louverTex = createLouverTexture();
  louverTex.anisotropy = maxAniso;

  const treadTex = createTreadPlateTexture();
  treadTex.anisotropy = maxAniso;

  const monitorTex = createCabMonitorTexture();
  monitorTex.anisotropy = maxAniso;

  const trackTex = createTrackTreadTexture();
  trackTex.anisotropy = maxAniso;

  const shadowTex = createContactShadowTexture();

  const yellowPaint = new THREE.MeshPhysicalMaterial({
    color: 0xeb9f05,
    metalness: 0.2,
    roughness: 0.32,
    clearcoat: 0.72,
    clearcoatRoughness: 0.22,
  });

  const yellowAccent = new THREE.MeshStandardMaterial({
    color: 0xd48500,
    metalness: 0.3,
    roughness: 0.44,
  });

  const darkChassis = new THREE.MeshStandardMaterial({
    color: 0x1c2026,
    metalness: 0.58,
    roughness: 0.56,
  });

  const gunmetalSteel = new THREE.MeshStandardMaterial({
    color: 0x3b424c,
    metalness: 0.78,
    roughness: 0.36,
  });

  const chromeRod = new THREE.MeshPhysicalMaterial({
    color: 0xe6ecf2,
    metalness: 0.95,
    roughness: 0.10,
    clearcoat: 0.35,
  });

  const hydraulicHose = new THREE.MeshStandardMaterial({
    color: 0x141619,
    metalness: 0.08,
    roughness: 0.85,
  });

  const rubberTrack = new THREE.MeshStandardMaterial({
    map: trackTex,
    roughness: 0.86,
    metalness: 0.22,
  });

  const trackShoeSteel = new THREE.MeshStandardMaterial({
    color: 0x2a2f37,
    metalness: 0.72,
    roughness: 0.48,
  });

  const bucketSteel = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    metalness: 0.8,
    roughness: 0.42,
  });

  const bucketTeeth = new THREE.MeshStandardMaterial({
    color: 0x9aa3b0,
    metalness: 0.9,
    roughness: 0.24,
  });

  const hazardStripe = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.42,
    metalness: 0.2,
  });

  const brandDecal = new THREE.MeshPhysicalMaterial({
    map: brandTex,
    roughness: 0.3,
    metalness: 0.15,
    clearcoat: 0.6,
  });

  const rearWarningDecal = new THREE.MeshStandardMaterial({
    map: rearWarnTex,
    roughness: 0.38,
    metalness: 0.15,
  });

  const louverPanel = new THREE.MeshStandardMaterial({
    map: louverTex,
    roughness: 0.55,
    metalness: 0.55,
  });

  const treadPlate = new THREE.MeshStandardMaterial({
    map: treadTex,
    roughness: 0.5,
    metalness: 0.7,
  });

  const cabMonitor = new THREE.MeshStandardMaterial({
    map: monitorTex,
    emissive: 0x38bdf8,
    emissiveMap: monitorTex,
    emissiveIntensity: 0.95,
    roughness: 0.2,
  });

  const beaconAmber = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.6,
    roughness: 0.2,
    transparent: true,
    opacity: 0.9,
  });

  const mirrorGlass = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    metalness: 0.98,
    roughness: 0.04,
  });

  const cabGlass = new THREE.MeshPhysicalMaterial({
    color: 0x99c4d6,
    metalness: 0.14,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 0.92,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });

  const cabInterior = new THREE.MeshStandardMaterial({
    color: 0x2a303a,
    metalness: 0.18,
    roughness: 0.78,
  });

  const workLightEmissive = new THREE.MeshStandardMaterial({
    color: 0xfff8e7,
    emissive: 0xffe4a8,
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.1,
  });

  const brakeLightEmissive = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.4,
    roughness: 0.3,
  });

  const terrainMaterial = new THREE.MeshStandardMaterial({
    map: soilTex,
    bumpMap: soilBump,
    bumpScale: 0.08,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });

  const outerTerrainMaterial = new THREE.MeshStandardMaterial({
    map: soilTex,
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
  });

  const rockMaterial = new THREE.MeshStandardMaterial({
    color: 0x766454,
    bumpMap: soilBump,
    bumpScale: 0.1,
    roughness: 0.9,
    metalness: 0.06,
    flatShading: true,
  });

  const truckBodyPaint = new THREE.MeshPhysicalMaterial({
    color: 0xd9480f,
    metalness: 0.25,
    roughness: 0.32,
    clearcoat: 0.65,
    clearcoatRoughness: 0.2,
  });

  const truckBedSteel = new THREE.MeshStandardMaterial({
    color: 0x4b515c,
    metalness: 0.65,
    roughness: 0.52,
  });

  const tireRubber = new THREE.MeshStandardMaterial({
    color: 0x18191c,
    roughness: 0.9,
    metalness: 0.08,
  });

  const dirtPayload = new THREE.MeshStandardMaterial({
    map: soilTex,
    color: 0x8c5c36,
    bumpMap: soilBump,
    bumpScale: 0.09,
    roughness: 0.95,
    metalness: 0.02,
    flatShading: true,
  });

  const crushedDirtMaterial = new THREE.MeshStandardMaterial({
    map: soilTex,
    bumpMap: soilBump,
    bumpScale: 0.11,
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.01,
    flatShading: true,
  });

  const gravelMaterial = new THREE.MeshStandardMaterial({
    color: 0xd6cfc4,
    bumpMap: soilBump,
    bumpScale: 0.08,
    roughness: 0.88,
    metalness: 0.07,
    flatShading: true,
  });

  const contactShadow = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.52,
  });

  const surveyStakeRed = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.45,
    metalness: 0.1,
  });

  const surveyStakeWhite = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.5,
    metalness: 0.05,
  });

  const operatorSkin = new THREE.MeshStandardMaterial({
    color: 0xd49c74,
    roughness: 0.72,
    metalness: 0.02,
  });

  const operatorVest = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.75,
    metalness: 0.04,
  });

  const operatorSuit = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.82,
    metalness: 0.05,
  });

  const safetyHelmet = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.28,
    metalness: 0.12,
  });

  const brassFitting = new THREE.MeshStandardMaterial({
    color: 0xd4a442,
    roughness: 0.28,
    metalness: 0.85,
  });

  const allMaterials = [
    yellowPaint,
    yellowAccent,
    darkChassis,
    gunmetalSteel,
    chromeRod,
    hydraulicHose,
    rubberTrack,
    trackShoeSteel,
    bucketSteel,
    bucketTeeth,
    hazardStripe,
    brandDecal,
    rearWarningDecal,
    louverPanel,
    treadPlate,
    cabMonitor,
    beaconAmber,
    mirrorGlass,
    cabGlass,
    cabInterior,
    workLightEmissive,
    brakeLightEmissive,
    terrainMaterial,
    outerTerrainMaterial,
    rockMaterial,
    truckBodyPaint,
    truckBedSteel,
    tireRubber,
    dirtPayload,
    crushedDirtMaterial,
    gravelMaterial,
    contactShadow,
    surveyStakeRed,
    surveyStakeWhite,
    operatorSkin,
    operatorVest,
    operatorSuit,
    safetyHelmet,
    brassFitting,
  ];
  const allTextures = [
    soilTex,
    soilBump,
    hazardTex,
    brandTex,
    rearWarnTex,
    louverTex,
    treadTex,
    monitorTex,
    trackTex,
    shadowTex,
  ];

  return {
    yellowPaint,
    yellowAccent,
    darkChassis,
    gunmetalSteel,
    chromeRod,
    hydraulicHose,
    rubberTrack,
    trackShoeSteel,
    bucketSteel,
    bucketTeeth,
    hazardStripe,
    brandDecal,
    rearWarningDecal,
    louverPanel,
    treadPlate,
    cabMonitor,
    beaconAmber,
    mirrorGlass,
    cabGlass,
    cabInterior,
    workLightEmissive,
    brakeLightEmissive,
    terrainMaterial,
    outerTerrainMaterial,
    rockMaterial,
    truckBodyPaint,
    truckBedSteel,
    tireRubber,
    dirtPayload,
    crushedDirtMaterial,
    gravelMaterial,
    contactShadow,
    surveyStakeRed,
    surveyStakeWhite,
    operatorSkin,
    operatorVest,
    operatorSuit,
    safetyHelmet,
    brassFitting,
    dispose() {
      allMaterials.forEach((m) => m.dispose());
      allTextures.forEach((t) => t.dispose());
    },
  };
}
