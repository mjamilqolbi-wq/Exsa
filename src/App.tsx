import { useCallback, useEffect, useRef, useState } from 'react';
import { SimulatorEngine } from './sim/SimulatorEngine';
import { SimulatorHUD } from './components/SimulatorHUD';
import {
  BucketTypeId,
  CameraMode,
  HydraulicInputState,
  HydraulicSpeedMode,
  TIP_RESCUE_COST_RP,
  TelemetrySnapshot,
  TimeOfDay,
  UpgradeKey,
  WORK_CONTRACTS,
} from './types/simulator';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  bucketLoadM3: 0,
  bucketCapacityM3: 1.85,
  totalExcavatedM3: 0,
  truckLoadedM3: 0,
  truckTargetM3: 8.0,
  digDepthM: 0,
  engineRpm: 0,
  hydraulicBar: 0,
  boomAngleDeg: -22,
  stickAngleDeg: 39,
  bucketAngleDeg: -20,
  swingAngleDeg: 0,
  groundSlopeDeg: 0,
  soilTypeLabel: 'Tanah Merah Gembur',
  speedKmh: 0,
  cabDoorOpen: false,
  workLightsOn: true,
  wiperActive: false,
  engineState: 'off',
  vehicleControlMode: 'excavator',
  truckHaulState: 'loading',
  truckDeliveredLoads: 0,
  goldOreMinedM3: 0,
  moneyRp: 350000,
  fuelPct: 86,
  fuelLiters: 155,
  fuelCapacityLiters: 180,
  conditionPct: 95,
  engineWearPct: 95,
  hydraulicWearPct: 96,
  teethWearPct: 94,
  enginePerfPct: 98,
  upgrades: {
    engineLevel: 1,
    hydraulicLevel: 1,
    bucketLevel: 1,
    tankLevel: 1,
  },
  equippedBucketType: 'standard',
  unlockedBucketTypes: ['standard', 'log_grapple'],
  grappleClosed: false,
  holdingLog: false,
  logsLoadedCount: 0,
  logsTargetCount: 4,
  palmsFelledCount: 0,
  palmsProcessedCount: 0,
  palmsTargetCount: 5,
  isTippedOver: false,
  rescueCostRp: TIP_RESCUE_COST_RP,
  workersInjuredCount: 0,
  activeContractId: WORK_CONTRACTS[0].id,
  contractProgressPct: 0,
  contractCompleted: false,
  contractMetricText: '0% parit',
  contractsCompletedCount: 0,
  lastNoticeText: '',
  recentDamagedParts: [],
  emergencyActive: false,
  emergencyRemainingSec: 0,
  emergencyPhaseLabel: '',
};

const EMPTY_INPUT: HydraulicInputState = {
  swing: 0,
  stick: 0,
  boom: 0,
  bucket: 0,
  drive: 0,
  steer: 0,
};

const CAMERA_CYCLE: CameraMode[] = ['chase', 'cab', 'bucket', 'orbit'];

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<SimulatorEngine | null>(null);
  const keysPressedRef = useRef<Record<string, boolean>>({});

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [speedMode, setSpeedMode] = useState<HydraulicSpeedMode>('standard');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('daylight');
  const [muted, setMuted] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [inputMirror, setInputMirror] = useState<HydraulicInputState>(EMPTY_INPUT);

  const lastInputMirrorRef = useRef<HydraulicInputState>(EMPTY_INPUT);

  const syncKeyboardInputs = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const k = keysPressedRef.current;

    const swing = (k['ArrowLeft'] || k['KeyJ'] ? 1 : 0) - (k['ArrowRight'] || k['KeyL'] ? 1 : 0);
    const stick = (k['ArrowUp'] || k['KeyI'] ? 1 : 0) - (k['ArrowDown'] || k['KeyK'] ? 1 : 0);
    const boom = (k['KeyR'] ? 1 : 0) - (k['KeyF'] ? 1 : 0);
    const bucket = (k['KeyE'] ? 1 : 0) - (k['KeyQ'] ? 1 : 0);
    const drive = (k['KeyW'] ? 1 : 0) - (k['KeyS'] ? 1 : 0);
    const steer = (k['KeyA'] ? 1 : 0) - (k['KeyD'] ? 1 : 0);

    eng.keyboardInput.swing = swing;
    eng.keyboardInput.stick = stick;
    eng.keyboardInput.boom = boom;
    eng.keyboardInput.bucket = bucket;
    eng.keyboardInput.drive = drive;
    eng.keyboardInput.steer = steer;

    const next: HydraulicInputState = {
      swing: Math.max(-1, Math.min(1, swing + eng.virtualInput.swing)),
      stick: Math.max(-1, Math.min(1, stick + eng.virtualInput.stick)),
      boom: Math.max(-1, Math.min(1, boom + eng.virtualInput.boom)),
      bucket: Math.max(-1, Math.min(1, bucket + eng.virtualInput.bucket)),
      drive: Math.max(-1, Math.min(1, drive + eng.virtualInput.drive)),
      steer: Math.max(-1, Math.min(1, steer + eng.virtualInput.steer)),
    };
    const prev = lastInputMirrorRef.current;
    const changed =
      Math.abs(next.swing - prev.swing) > 0.02 ||
      Math.abs(next.stick - prev.stick) > 0.02 ||
      Math.abs(next.boom - prev.boom) > 0.02 ||
      Math.abs(next.bucket - prev.bucket) > 0.02 ||
      Math.abs(next.drive - prev.drive) > 0.02 ||
      Math.abs(next.steer - prev.steer) > 0.02 ||
      (next.swing === 0 && prev.swing !== 0) ||
      (next.stick === 0 && prev.stick !== 0) ||
      (next.boom === 0 && prev.boom !== 0) ||
      (next.bucket === 0 && prev.bucket !== 0) ||
      (next.drive === 0 && prev.drive !== 0) ||
      (next.steer === 0 && prev.steer !== 0);

    if (changed) {
      lastInputMirrorRef.current = next;
      setInputMirror(next);
    }
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new SimulatorEngine(
      container,
      (snap) => setTelemetry(snap),
      (lost) => setContextLost(lost),
    );
    engineRef.current = engine;

    const initAudioOnInteraction = () => {
      engine.audio.init();
    };
    window.addEventListener('pointerdown', initAudioOnInteraction, { once: true });
    window.addEventListener('click', initAudioOnInteraction, { once: true });
    window.addEventListener('keydown', initAudioOnInteraction, { once: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      keysPressedRef.current[e.code] = true;

      if (e.code === 'KeyC') {
        setCameraMode((prev) => {
          const next = CAMERA_CYCLE[(CAMERA_CYCLE.indexOf(prev) + 1) % CAMERA_CYCLE.length];
          engine.setCameraMode(next);
          return next;
        });
      } else if (e.code === 'KeyH') {
        setHudCollapsed((v) => !v);
      } else if (e.code === 'KeyM') {
        const nextMuted = !engine.audio.isMuted();
        engine.audio.setMuted(nextMuted);
        setMuted(nextMuted);
      } else if (e.code === 'KeyO') {
        engine.toggleCabDoor();
      } else if (e.code === 'KeyN') {
        engine.toggleWorkLights();
      } else if (e.code === 'KeyU') {
        engine.toggleWiper();
      } else if (e.code === 'KeyP') {
        engine.toggleEngineStarter();
      } else if (e.code === 'KeyT') {
        engine.toggleVehicleControl();
      } else if (e.code === 'Space') {
        engine.toggleGrappleClamp();
      }

      syncKeyboardInputs();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysPressedRef.current[e.code] = false;
      syncKeyboardInputs();
    };

    const onBlur = () => {
      keysPressedRef.current = {};
      syncKeyboardInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('pointerdown', initAudioOnInteraction);
      window.removeEventListener('click', initAudioOnInteraction);
      window.removeEventListener('keydown', initAudioOnInteraction);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      engine.dispose();
      engineRef.current = null;
    };
  }, [syncKeyboardInputs]);

  const handleSelectContract = (contractId: string) => {
    engineRef.current?.selectContract(contractId, true);
  };

  const handleClaimContractReward = () => {
    engineRef.current?.claimContractReward();
  };

  const handleTeleportContract = () => {
    engineRef.current?.teleportToActiveContract();
  };

  const handleBuyFuel = (mode: 'partial' | 'full') => {
    engineRef.current?.buyFuel(mode);
  };

  const handleBuyEmergencyFuel = () => {
    engineRef.current?.buyFreeEmergencyFuel();
  };

  const handleBuySparepart = (partId: 'teeth' | 'hydraulic' | 'engine' | 'full_overhaul') => {
    engineRef.current?.buySparepartService(partId);
  };

  const handleBuyUpgrade = (key: UpgradeKey) => {
    engineRef.current?.buyUpgrade(key);
  };

  const handleSelectOrBuyBucket = (bucketType: BucketTypeId) => {
    engineRef.current?.selectOrBuyBucketType(bucketType);
  };

  const handleCameraMode = (mode: CameraMode) => {
    setCameraMode(mode);
    engineRef.current?.setCameraMode(mode);
  };

  const handleSpeedMode = (mode: HydraulicSpeedMode) => {
    setSpeedMode(mode);
    engineRef.current?.setSpeedMode(mode);
  };

  const handleTimeOfDay = (tod: TimeOfDay) => {
    setTimeOfDay(tod);
    engineRef.current?.setTimeOfDay(tod);
  };

  const handleToggleWorkLights = () => {
    engineRef.current?.toggleWorkLights();
  };

  const handleToggleCabDoor = () => {
    engineRef.current?.toggleCabDoor();
  };

  const handleToggleWiper = () => {
    engineRef.current?.toggleWiper();
  };

  const handleToggleStarter = () => {
    engineRef.current?.toggleEngineStarter();
  };

  const handleToggleVehicleControl = () => {
    engineRef.current?.toggleVehicleControl();
  };

  const handleTruckBedDump = (dir: number) => {
    engineRef.current?.setTruckBedDumpInput(dir);
  };

  const handleToggleMute = () => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.audio.init();
    const next = !eng.audio.isMuted();
    eng.audio.setMuted(next);
    setMuted(next);
  };

  const handleLeftStick = (swing: number, stick: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.audio.init();
    eng.virtualInput.swing = swing;
    eng.virtualInput.stick = stick;
    syncKeyboardInputs();
  };

  const handleRightStick = (bucket: number, boom: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.audio.init();
    eng.virtualInput.bucket = bucket;
    eng.virtualInput.boom = boom;
    syncKeyboardInputs();
  };

  const handleDrivePad = (drive: number, steer: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.audio.init();
    eng.virtualInput.drive = drive;
    eng.virtualInput.steer = steer;
    syncKeyboardInputs();
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0d1117]">
      {/* Dedicated WebGL Mount Container */}
      <div
        ref={mountRef}
        className={`absolute inset-0 w-full h-full ${
          cameraMode !== 'bucket' ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      />

      {/* Graceful WebGL Context Loss Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0d1117]/95 text-center p-6">
          <h2 className="font-display text-xl font-bold text-amber-400">
            Koneksi Grafis 3D Terputus
          </h2>
          <p className="text-sm text-slate-300 mt-2 max-w-md">
            Konteks WebGL sedang dipulihkan oleh peramban. Muat ulang halaman jika tampilan tidak kembali otomatis.
          </p>
        </div>
      )}

      {/* Clean Floating & Collapsible Simulator HUD */}
      <SimulatorHUD
        telemetry={telemetry}
        cameraMode={cameraMode}
        speedMode={speedMode}
        timeOfDay={timeOfDay}
        workLightsOn={telemetry.workLightsOn}
        cabDoorOpen={telemetry.cabDoorOpen}
        wiperActive={telemetry.wiperActive}
        engineState={telemetry.engineState}
        muted={muted}
        hudCollapsed={hudCollapsed}
        inputMirror={inputMirror}
        onSelectContract={handleSelectContract}
        onClaimContractReward={handleClaimContractReward}
        onTeleportContract={handleTeleportContract}
        onBuyFuel={handleBuyFuel}
        onBuyEmergencyFuel={handleBuyEmergencyFuel}
        onBuySparepart={handleBuySparepart}
        onBuyUpgrade={handleBuyUpgrade}
        onSelectOrBuyBucket={handleSelectOrBuyBucket}
        onCameraMode={handleCameraMode}
        onSpeedMode={handleSpeedMode}
        onTimeOfDay={handleTimeOfDay}
        onToggleWorkLights={handleToggleWorkLights}
        onToggleCabDoor={handleToggleCabDoor}
        onToggleWiper={handleToggleWiper}
        onToggleStarter={handleToggleStarter}
        onToggleVehicleControl={handleToggleVehicleControl}
        onToggleGrapple={() => engineRef.current?.toggleGrappleClamp()}
        onRescueExcavator={() => engineRef.current?.rescueTippedExcavator()}
        onTruckBedDump={handleTruckBedDump}
        onToggleMute={handleToggleMute}
        onResetPose={() => engineRef.current?.resetExcavatorPose()}
        onResetTerrain={() => engineRef.current?.resetTerrainAndProgress()}
        onResetCabLook={() => engineRef.current?.resetCabLook()}
        onToggleHud={() => setHudCollapsed((v) => !v)}
        onLeftStick={handleLeftStick}
        onRightStick={handleRightStick}
        onDrivePad={handleDrivePad}
      />
    </div>
  );
}
