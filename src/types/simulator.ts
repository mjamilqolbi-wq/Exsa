export type CameraMode = 'chase' | 'cab' | 'bucket' | 'orbit';

export type HydraulicSpeedMode = 'precision' | 'standard' | 'turbo';

export type MissionId = 'sandbox' | 'trench' | 'truck' | 'grading';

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

export interface MissionDefinition {
  id: MissionId;
  title: string;
  subtitle: string;
  targetLabel: string;
  unit: string;
  targetAmount: number;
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
  missionProgressPct: number;
  missionCompleted: boolean;
  missionMetricText: string;
  speedKmh: number;
  cabDoorOpen: boolean;
  workLightsOn: boolean;
  wiperActive: boolean;
  engineState: EngineState;
  vehicleControlMode: VehicleControlMode;
  truckHaulState: TruckHaulState;
  truckDeliveredLoads: number;
}

export const MISSIONS: MissionDefinition[] = [
  {
    id: 'sandbox',
    title: 'Eksplorasi Kuari Bebas',
    subtitle: 'Gali parit, bentuk gundukan, dan uji fisika tanah secara bebas di peta 160m × 160m.',
    targetLabel: 'Total Galian',
    unit: 'm³',
    targetAmount: 25,
  },
  {
    id: 'trench',
    title: 'Misi 01: Parit Drainase',
    subtitle: 'Gali jalur parit di Zona A di antara patok survei hingga kedalaman target -1.6 m.',
    targetLabel: 'Progres Parit',
    unit: '%',
    targetAmount: 100,
  },
  {
    id: 'truck',
    title: 'Misi 02: Muat Dump Truck',
    subtitle: 'Keruk tanah dari tebing tambang lalu tuangkan ke bak Dump Truck di Zona B.',
    targetLabel: 'Muatan Truk',
    unit: 'm³',
    targetAmount: 8.0,
  },
  {
    id: 'grading',
    title: 'Misi 03: Perataan Pondasi',
    subtitle: 'Ratakan gundukan tanah di Area Pondasi Zona C agar rata dengan elevasi target.',
    targetLabel: 'Area Rata',
    unit: '%',
    targetAmount: 100,
  },
];
