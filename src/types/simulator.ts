export type CameraMode = 'chase' | 'cab' | 'bucket' | 'orbit';

export type HydraulicSpeedMode = 'precision' | 'standard' | 'turbo';

export type TimeOfDay = 'daylight' | 'golden' | 'dusk';

export type EngineState = 'off' | 'starting' | 'running';

export type VehicleControlMode = 'excavator' | 'truck';

export type TruckHaulState =
  | 'loading'
  | 'full_ready'
  | 'hauling_out'
  | 'tipping'
  | 'returning'
  | 'manual';

export type WorkContractCategory = 'proyek' | 'tambang';

export type WorkContractKind =
  | 'quarry_trench'
  | 'quarry_haul'
  | 'quarry_grading'
  | 'quarry_basin'
  | 'quarry_embankment'
  | 'quarry_convoy'
  | 'logging_haul'
  | 'logging_bulk'
  | 'palm_fell'
  | 'palm_process'
  | 'gold_extract'
  | 'gold_bulk';

export interface WorkContract {
  id: string;
  kind: WorkContractKind;
  category: WorkContractCategory;
  title: string;
  locationLabel: string;
  description: string;
  targetLabel: string;
  unit: string;
  targetAmount: number;
  rewardRp: number;
}

export type UpgradeKey = 'engineLevel' | 'hydraulicLevel' | 'bucketLevel' | 'tankLevel';

export type BucketTypeId = 'standard' | 'trenching' | 'rock_heavy' | 'grading' | 'log_grapple';

export interface BucketTypeSpec {
  id: BucketTypeId;
  name: string;
  shortName: string;
  widthLabel: string;
  teethLabel: string;
  description: string;
  priceRp: number;
  capacityMult: number;
  cutPowerMult: number;
  halfWidthM: number;
  halfLengthM: number;
  toothGrooveScale: number;
  wearMult: number;
}

export const BUCKET_TYPES: Record<BucketTypeId, BucketTypeSpec> = {
  standard: {
    id: 'standard',
    name: 'Sekop Standar GP (5 Gigi)',
    shortName: 'Standar GP',
    widthLabel: '1.08 m',
    teethLabel: '5 Gigi Baja',
    description: 'Sekop serbaguna bawaan pabrik. Seimbang untuk penggalian tanah merah, parit, maupun pemuatan truk.',
    priceRp: 0,
    capacityMult: 1.0,
    cutPowerMult: 1.0,
    halfWidthM: 0.62,
    halfLengthM: 0.76,
    toothGrooveScale: 1.0,
    wearMult: 1.0,
  },
  trenching: {
    id: 'trenching',
    name: 'Sekop Parit Sempit (3 Gigi)',
    shortName: 'Parit 3-Gigi',
    widthLabel: '0.62 m',
    teethLabel: '3 Gigi Tajam',
    description: 'Desain ramping berprofil dalam dengan 3 gigi tempa. Tekanan potong +28% untuk parit drainase presisi.',
    priceRp: 300000,
    capacityMult: 0.78,
    cutPowerMult: 1.28,
    halfWidthM: 0.36,
    halfLengthM: 0.84,
    toothGrooveScale: 0.85,
    wearMult: 0.9,
  },
  grading: {
    id: 'grading',
    name: 'Sekop Perataan Lebar (Rata)',
    shortName: 'Perataan Lebar',
    widthLabel: '1.72 m',
    teethLabel: 'Bilah Rata Tanpa Gigi',
    description: 'Sekop lebar berkapasitas +34% tanpa gigi untuk meratakan pondasi, kolam, dan memuat tanah ke truk lebih cepat.',
    priceRp: 540000,
    capacityMult: 1.34,
    cutPowerMult: 0.95,
    halfWidthM: 0.96,
    halfLengthM: 0.74,
    toothGrooveScale: 0.0,
    wearMult: 1.05,
  },
  rock_heavy: {
    id: 'rock_heavy',
    name: 'Sekop Tambang & Batu V-Edge',
    shortName: 'Batu V-Edge',
    widthLabel: '1.24 m',
    teethLabel: '6 Gigi Berat V-Nose',
    description: 'Pelat baja pelindung samping & ujung V-nose 6 gigi raksasa. Daya tembus +42% pada bijih emas kuarsa & batu keras.',
    priceRp: 720000,
    capacityMult: 1.2,
    cutPowerMult: 1.42,
    halfWidthM: 0.72,
    halfLengthM: 0.8,
    toothGrooveScale: 1.25,
    wearMult: 0.65,
  },
  log_grapple: {
    id: 'log_grapple',
    name: 'Penjepit Kayu Hidrolik (Grapple)',
    shortName: 'Penjepit Kayu',
    widthLabel: 'Capit 1.45 m',
    teethLabel: '2 Capit Baja Kembar',
    description: 'Alat penjepit kayu gelondongan berputar untuk mencengkeram log hutan & memuatkannya ke truk pengangkut kayu (tekan Spasi).',
    priceRp: 0,
    capacityMult: 0,
    cutPowerMult: 0,
    halfWidthM: 0.45,
    halfLengthM: 0.45,
    toothGrooveScale: 0,
    wearMult: 0.35,
  },
};

export interface MachineUpgrades {
  engineLevel: number; // 1..4
  hydraulicLevel: number; // 1..4
  bucketLevel: number; // 1..4
  tankLevel: number; // 1..4
}

export interface UpgradeTierInfo {
  level: number;
  name: string;
  specLabel: string;
  costRp: number;
}

export interface UpgradeSpec {
  key: UpgradeKey;
  title: string;
  subtitle: string;
  tiers: UpgradeTierInfo[];
}

export interface HydraulicInputState {
  // Left joystick
  swing: number; // -1 (right/CW) .. +1 (left/CCW)
  stick: number; // -1 (retract/in) .. +1 (extend/out)
  // Right joystick
  boom: number; // -1 (lower) .. +1 (raise)
  bucket: number; // -1 (curl/dig) .. +1 (dump/open)
  // Undercarriage drive
  drive: number; // -1 (reverse) .. +1 (forward)
  steer: number; // -1 (right) .. +1 (left)
}

export interface TelemetrySnapshot {
  bucketLoadM3: number;
  bucketCapacityM3: number;
  totalExcavatedM3: number;
  truckLoadedM3: number;
  truckTargetM3: number;
  digDepthM: number;
  engineRpm: number;
  hydraulicBar: number;
  boomAngleDeg: number;
  stickAngleDeg: number;
  bucketAngleDeg: number;
  swingAngleDeg: number;
  groundSlopeDeg: number;
  soilTypeLabel: string;
  speedKmh: number;
  cabDoorOpen: boolean;
  workLightsOn: boolean;
  wiperActive: boolean;
  engineState: EngineState;
  vehicleControlMode: VehicleControlMode;
  truckHaulState: TruckHaulState;
  truckDeliveredLoads: number;
  goldOreMinedM3: number;
  // Project & Mining Economy + Machine Maintenance
  moneyRp: number;
  fuelPct: number;
  fuelLiters: number;
  fuelCapacityLiters: number;
  conditionPct: number;
  engineWearPct: number;
  hydraulicWearPct: number;
  teethWearPct: number;
  enginePerfPct: number;
  upgrades: MachineUpgrades;
  equippedBucketType: BucketTypeId;
  unlockedBucketTypes: BucketTypeId[];
  grappleClosed: boolean;
  holdingLog: boolean;
  logsLoadedCount: number;
  logsTargetCount: number;
  // Oil Palm Clearing, Rollover Rescue & Safety Compliance
  palmsFelledCount: number;
  palmsProcessedCount: number;
  palmsTargetCount: number;
  isTippedOver: boolean;
  rescueCostRp: number;
  workersInjuredCount: number;
  activeContractId: string;
  contractProgressPct: number;
  contractCompleted: boolean;
  contractMetricText: string;
  contractsCompletedCount: number;
  lastNoticeText: string;
  recentDamagedParts: ('engine' | 'hydraulic' | 'teeth')[];
  // Emergency Ambulance Evacuation Stoppage
  emergencyActive: boolean;
  emergencyRemainingSec: number;
  emergencyPhaseLabel: string;
}

export const TIP_RESCUE_COST_RP = 180000;
export const WORKER_FINE_RP = 350000;

export const WORK_CONTRACTS: WorkContract[] = [
  {
    id: 'proyek_parit',
    kind: 'quarry_trench',
    category: 'proyek',
    title: 'Gali Parit Drainase Proyek',
    locationLabel: 'Proyek Kuari · Zona A',
    description:
      'Gali saluran drainase di antara patok survei Zona A hingga kedalaman target -2.2 m.',
    targetLabel: 'Progres Parit',
    unit: '%',
    targetAmount: 100,
    rewardRp: 450000,
  },
  {
    id: 'proyek_muat_truk',
    kind: 'quarry_haul',
    category: 'proyek',
    title: 'Muat Tanah Dump Truck',
    locationLabel: 'Proyek Kuari · Zona B',
    description:
      'Keruk tanah timbunan tebing lalu tuangkan penuh ke bak Dump Truck di Zona B.',
    targetLabel: 'Muatan Bak',
    unit: 'm³',
    targetAmount: 8.0,
    rewardRp: 550000,
  },
  {
    id: 'proyek_pondasi',
    kind: 'quarry_grading',
    category: 'proyek',
    title: 'Perataan Lahan Pondasi',
    locationLabel: 'Proyek Kuari · Zona C',
    description:
      'Ratakan gundukan tanah merah di area pondasi bangunan Zona C agar datar sesuai patok.',
    targetLabel: 'Kerataan Lahan',
    unit: '%',
    targetAmount: 100,
    rewardRp: 500000,
  },
  {
    id: 'proyek_kolam',
    kind: 'quarry_basin',
    category: 'proyek',
    title: 'Galian Kolam Penampung',
    locationLabel: 'Proyek Kuari · Zona D',
    description:
      'Keruk cekungan kolam retensi air hujan di Zona D hingga mencapai kedalaman rata -2.5 m.',
    targetLabel: 'Volume Kolam',
    unit: '%',
    targetAmount: 100,
    rewardRp: 650000,
  },
  {
    id: 'proyek_tanggul',
    kind: 'quarry_embankment',
    category: 'proyek',
    title: 'Bangun Tanggul Pengaman',
    locationLabel: 'Proyek Kuari · Zona E',
    description:
      'Ambil tanah dari gundukan samping lalu timbun ke jalur tanggul Zona E hingga +1.15 m.',
    targetLabel: 'Tinggi Tanggul',
    unit: '%',
    targetAmount: 100,
    rewardRp: 600000,
  },
  {
    id: 'proyek_borongan_rit',
    kind: 'quarry_convoy',
    category: 'proyek',
    title: 'Borongan Angkut 2 Rit Truk',
    locationLabel: 'Proyek Kuari · Zona B → Pembuangan',
    description:
      'Selesaikan pengiriman 2 rit penuh Dump Truck (otomatis atau kemudi manual tekan T).',
    targetLabel: 'Rit Terkirim',
    unit: 'rit',
    targetAmount: 2,
    rewardRp: 1150000,
  },
  {
    id: 'proyek_kayu',
    kind: 'logging_haul',
    category: 'proyek',
    title: 'Jepit & Angkut Kayu Log',
    locationLabel: 'Zona Hutan · Sektor Barat Daya',
    description:
      'Pasang Penjepit Kayu, cengkeram 4 batang kayu gelondongan (Spasi) dan muatkan ke Mobil Pengangkut Kayu.',
    targetLabel: 'Kayu Termuat',
    unit: 'batang',
    targetAmount: 4,
    rewardRp: 750000,
  },
  {
    id: 'proyek_kayu_besar',
    kind: 'logging_bulk',
    category: 'proyek',
    title: 'Muatan Penuh Truk Kayu',
    locationLabel: 'Zona Hutan · Pengiriman Sawmill',
    description:
      'Penuhi seluruh rak bak Mobil Pengangkut Kayu sebanyak 6 batang kayu log agar truk berangkat mengirim.',
    targetLabel: 'Kayu Termuat',
    unit: 'batang',
    targetAmount: 6,
    rewardRp: 1250000,
  },
  {
    id: 'proyek_sawit_tumbang',
    kind: 'palm_fell',
    category: 'proyek',
    title: 'Tumbangkan Pohon Sawit Tua',
    locationLabel: 'Kebun Sawit · Sektor Barat Laut',
    description:
      'Dorong & tumbangkan 5 pohon kelapa sawit tua menggunakan lengan/sekop ekskavator untuk replanting lahan.',
    targetLabel: 'Sawit Tumbang',
    unit: 'pohon',
    targetAmount: 5,
    rewardRp: 850000,
  },
  {
    id: 'proyek_sawit_cincang',
    kind: 'palm_process',
    category: 'proyek',
    title: 'Potong & Cincang Batang Sawit',
    locationLabel: 'Kebun Sawit · Replanting Penuh',
    description:
      'Tumbangkan pohon sawit, potong batang & pelepahnya, lalu cincang hingga hancur menjadi mulsa lahan.',
    targetLabel: 'Sawit Tercincang',
    unit: 'pohon',
    targetAmount: 4,
    rewardRp: 1450000,
  },
  {
    id: 'tambang_emas_bijih',
    kind: 'gold_extract',
    category: 'tambang',
    title: 'Tambang Bijih Emas Kuarsa',
    locationLabel: 'Tambang Emas · Bukit Timur',
    description:
      'Naik ke area tambang emas sebelah jalan raya gunung & keruk 5.0 m³ bijih emas kuarsa.',
    targetLabel: 'Bijih Emas',
    unit: 'm³',
    targetAmount: 5.0,
    rewardRp: 950000,
  },
  {
    id: 'tambang_emas_urat',
    kind: 'gold_bulk',
    category: 'tambang',
    title: 'Kontrak Ekstraksi Urat Emas',
    locationLabel: 'Tambang Emas · Terowongan & Trommel',
    description:
      'Operasi penambangan emas skala besar: gali 10.0 m³ bijih emas berurat kuarsa kaya.',
    targetLabel: 'Bijih Emas',
    unit: 'm³',
    targetAmount: 10.0,
    rewardRp: 2050000,
  },
];

export const UPGRADE_SPECS: Record<UpgradeKey, UpgradeSpec> = {
  engineLevel: {
    key: 'engineLevel',
    title: 'Kualitas Mesin Diesel',
    subtitle: 'Menambah tenaga gali batuan keras, torsi putar, dan efisiensi solar.',
    tiers: [
      { level: 1, name: 'Diesel Standar 190 HP', specLabel: 'Tenaga 100% · Konsumsi Normal', costRp: 0 },
      { level: 2, name: 'Turbo Intercooler 240 HP', specLabel: 'Tenaga +12% · Hemat BBM 10%', costRp: 650000 },
      { level: 3, name: 'Heavy Quarry 300 HP', specLabel: 'Tenaga +24% · Hemat BBM 20%', costRp: 1450000 },
      { level: 4, name: 'Pro Mining V8 360 HP', specLabel: 'Tenaga +36% · Hemat BBM 30%', costRp: 2650000 },
    ],
  },
  hydraulicLevel: {
    key: 'hydraulicLevel',
    title: 'Pompa & Sistem Hidrolik',
    subtitle: 'Mempercepat respon boom, stick, bucket, dan putaran kabin saat bermuatan.',
    tiers: [
      { level: 1, name: 'Pompa Piston Standar', specLabel: 'Respon Hidrolik 100%', costRp: 0 },
      { level: 2, name: 'High-Flow Valve Block', specLabel: 'Kecepatan Lengan +14%', costRp: 550000 },
      { level: 3, name: 'Twin-Pump Tekanan Tinggi', specLabel: 'Kecepatan Lengan +28%', costRp: 1300000 },
      { level: 4, name: 'Pro Electro-Hydraulic', specLabel: 'Kecepatan Lengan +42%', costRp: 2400000 },
    ],
  },
  bucketLevel: {
    key: 'bucketLevel',
    title: 'Bucket & Gigi Baja Tambang',
    subtitle: 'Memperbesar kapasitas keruk bucket dan ketajaman potong bijih emas keras.',
    tiers: [
      { level: 1, name: 'Bucket Umum 1.85 m³', specLabel: 'Kapasitas 1.85 m³', costRp: 0 },
      { level: 2, name: 'Bucket Proyek 2.35 m³', specLabel: 'Kapasitas 2.35 m³ (+27%)', costRp: 600000 },
      { level: 3, name: 'Heavy Rock Bucket 2.85 m³', specLabel: 'Kapasitas 2.85 m³ (+54%)', costRp: 1350000 },
      { level: 4, name: 'Mega Quarry Bucket 3.35 m³', specLabel: 'Kapasitas 3.35 m³ (+81%)', costRp: 2500000 },
    ],
  },
  tankLevel: {
    key: 'tankLevel',
    title: 'Tangki Solar & Bak Dump Truck',
    subtitle: 'Memperbesar tangki bahan bakar, daya tahan komponen, dan kapasitas angkut truk.',
    tiers: [
      { level: 1, name: 'Tangki 180 L · Bak 8.0 m³', specLabel: '180 L Solar · Truk 8.0 m³', costRp: 0 },
      { level: 2, name: 'Tangki 230 L · Bak 9.5 m³', specLabel: '230 L Solar · Truk 9.5 m³', costRp: 500000 },
      { level: 3, name: 'Tangki 280 L · Bak 11.0 m³', specLabel: '280 L Solar · Truk 11.0 m³', costRp: 1200000 },
      { level: 4, name: 'Tangki 340 L · Bak 12.5 m³', specLabel: '340 L Solar · Truk 12.5 m³', costRp: 2250000 },
    ],
  },
};

export const DIESEL_PRICE_PER_LITER_RP = 1800;

export const SPAREPART_SHOP_ITEMS = [
  {
    id: 'teeth' as const,
    title: 'Ganti Kuku Bucket & Gigi Baja',
    subtitle: 'Memulihkan ketajaman gigi bucket ke 100% untuk penggalian tanah keras & bijih emas.',
    costRp: 95000,
  },
  {
    id: 'hydraulic' as const,
    title: 'Ganti Seal & Selang Hidrolik',
    subtitle: 'Memulihkan tekanan pompa dan kecepatan gerak boom/stick/bucket ke 100%.',
    costRp: 135000,
  },
  {
    id: 'engine' as const,
    title: 'Servis Mesin, Filter Solar & Oli',
    subtitle: 'Memulihkan performa mesin diesel ke 100% dan menghentikan pemborosan BBM.',
    costRp: 160000,
  },
  {
    id: 'full_overhaul' as const,
    title: 'Paket Overhaul & Suku Cadang Lengkap',
    subtitle: 'Mengganti semua kuku bucket, selang hidrolik, dan servis mesin sekaligus (Hemat Rp 70rb).',
    costRp: 320000,
  },
];

export function formatRupiah(amount: number): string {
  return `Rp ${Math.max(0, Math.round(amount)).toLocaleString('id-ID')}`;
}
