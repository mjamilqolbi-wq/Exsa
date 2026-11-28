import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  DoorOpen,
  HelpCircle,
  KeyRound,
  Lightbulb,
  MapPin,
  Menu,
  Power,
  RotateCcw,
  Sun,
  Truck,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import {
  CameraMode,
  EngineState,
  HydraulicInputState,
  HydraulicSpeedMode,
  MissionId,
  MISSIONS,
  TelemetrySnapshot,
  TimeOfDay,
} from '../types/simulator';
import { JoystickControl } from './JoystickControl';

interface SimulatorHUDProps {
  telemetry: TelemetrySnapshot;
  activeMission: MissionId;
  cameraMode: CameraMode;
  speedMode: HydraulicSpeedMode;
  timeOfDay: TimeOfDay;
  workLightsOn: boolean;
  cabDoorOpen: boolean;
  wiperActive: boolean;
  engineState: EngineState;
  muted: boolean;
  hudCollapsed: boolean;
  inputMirror: HydraulicInputState;
  onSelectMission: (id: MissionId) => void;
  onTeleportMission: () => void;
  onCameraMode: (mode: CameraMode) => void;
  onSpeedMode: (mode: HydraulicSpeedMode) => void;
  onTimeOfDay: (tod: TimeOfDay) => void;
  onToggleWorkLights: () => void;
  onToggleCabDoor: () => void;
  onToggleWiper: () => void;
  onToggleStarter: () => void;
  onToggleVehicleControl: () => void;
  onTruckBedDump: (dir: number) => void;
  onToggleMute: () => void;
  onResetPose: () => void;
  onResetTerrain: () => void;
  onResetCabLook: () => void;
  onToggleHud: () => void;
  onLeftStick: (x: number, y: number) => void;
  onRightStick: (x: number, y: number) => void;
  onDrivePad: (drive: number, steer: number) => void;
}

interface TouchHoldButtonProps {
  label: string;
  active: boolean;
  className?: string;
  onPressChange: (pressed: boolean) => void;
}

const TouchHoldButton: React.FC<TouchHoldButtonProps> = ({
  label,
  active,
  className = '',
  onPressChange,
}) => {
  const pointerIdRef = useRef<number | null>(null);

  const handleDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (pointerIdRef.current !== null) return;
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    onPressChange(true);
  };

  const handleEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    pointerIdRef.current = null;
    onPressChange(false);
  };

  return (
    <button
      type="button"
      onPointerDown={handleDown}
      onPointerUp={handleEnd}
      onPointerCancel={handleEnd}
      onLostPointerCapture={handleEnd}
      onContextMenu={(e) => e.preventDefault()}
      className={`touch-none select-none cursor-pointer transition-colors ${
        active
          ? 'bg-amber-500 text-slate-950 font-bold border-amber-300'
          : 'bg-slate-800/95 text-slate-100 hover:bg-slate-700 border-white/15'
      } ${className}`}
    >
      {label}
    </button>
  );
};

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Eksterior',
  cab: 'Kabin',
  bucket: 'Bucket',
  orbit: 'Drone',
};

const CAMERA_ORDER: CameraMode[] = ['chase', 'cab', 'bucket', 'orbit'];

export const SimulatorHUD: React.FC<SimulatorHUDProps> = ({
  telemetry,
  activeMission,
  cameraMode,
  speedMode,
  timeOfDay,
  workLightsOn,
  cabDoorOpen,
  wiperActive,
  engineState,
  muted,
  hudCollapsed,
  inputMirror,
  onSelectMission,
  onTeleportMission,
  onCameraMode,
  onSpeedMode,
  onTimeOfDay,
  onToggleWorkLights,
  onToggleCabDoor,
  onToggleWiper,
  onToggleStarter,
  onToggleVehicleControl,
  onTruckBedDump,
  onToggleMute,
  onResetPose,
  onResetTerrain,
  onResetCabLook,
  onToggleHud,
  onLeftStick,
  onRightStick,
  onDrivePad,
}) => {
  const [showHelp, setShowHelp] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [mobileDriveMode, setMobileDriveMode] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    const checkViewport = () => {
      const mobile = window.innerWidth < 860 || window.innerHeight < 540;
      setIsMobileViewport(mobile);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  const mission = MISSIONS.find((m) => m.id === activeMission) ?? MISSIONS[0];
  const bucketPct = Math.round((telemetry.bucketLoadM3 / telemetry.bucketCapacityM3) * 100);
  const isDrivingTruck = telemetry.vehicleControlMode === 'truck';
  const canDriveTruck =
    telemetry.truckLoadedM3 >= telemetry.truckTargetM3 - 0.05 ||
    telemetry.truckHaulState !== 'loading';

  const truckStatusLabel =
    telemetry.truckHaulState === 'full_ready'
      ? 'Muatan Penuh · Bersiap Jalan'
      : telemetry.truckHaulState === 'hauling_out'
        ? 'Mengangkut ke Area Buang'
        : telemetry.truckHaulState === 'tipping'
          ? 'Menumpahkan Muatan...'
          : telemetry.truckHaulState === 'returning'
            ? 'Kembali ke Zona B'
            : telemetry.truckHaulState === 'manual'
              ? 'Mode Kemudi Manual'
              : 'Menunggu Muatan';

  const cycleCamera = () => {
    const next = CAMERA_ORDER[(CAMERA_ORDER.indexOf(cameraMode) + 1) % CAMERA_ORDER.length];
    onCameraMode(next);
  };

  const cycleTime = () => {
    const order: TimeOfDay[] = ['daylight', 'golden', 'dusk'];
    const next = order[(order.indexOf(timeOfDay) + 1) % order.length];
    onTimeOfDay(next);
  };

  // Handle left joystick change depending on mobileDriveMode
  const handleMobileLeftStick = (x: number, y: number) => {
    if (mobileDriveMode) {
      onLeftStick(0, 0);
      onDrivePad(y, -x);
    } else {
      onDrivePad(0, 0);
      onLeftStick(-x, y);
    }
  };

  const switchMobileDriveMode = (driveMode: boolean) => {
    onLeftStick(0, 0);
    onDrivePad(0, 0);
    setMobileDriveMode(driveMode);
  };

  // ============================================================================
  // ANDROID / MOBILE TOUCH-FIRST LAYOUT
  // ============================================================================
  if (isMobileViewport) {
    return (
      <div
        className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Top Header Group: Compact Status Bar + Main-Screen Stop Kontak Saklar Strip */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="pointer-events-auto flex items-center gap-2 bg-[#0d1117]/90 border border-white/12 rounded-lg px-2.5 min-h-[44px] flex-1 min-w-0 shadow-lg">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="font-display font-bold text-amber-400 whitespace-nowrap">
                    EX-320
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="text-slate-200 font-medium truncate">{mission.title}</span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        telemetry.missionCompleted ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${telemetry.missionProgressPct}%` }}
                    />
                  </div>
                  <span className="font-mono-num text-[11px] text-slate-200 whitespace-nowrap">
                    {telemetry.missionMetricText}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={onTeleportMission}
                className="min-h-[36px] px-2.5 rounded bg-slate-800 active:bg-slate-700 text-[11px] font-medium text-amber-300 border border-white/10 whitespace-nowrap shrink-0 flex items-center gap-1"
              >
                <MapPin className="w-3.5 h-3.5" />
                Zona
              </button>
            </div>

            <div className="pointer-events-auto flex items-center gap-1 bg-[#0d1117]/90 border border-white/12 rounded-lg p-1 shadow-lg shrink-0">
              <button
                type="button"
                onClick={cycleCamera}
                className="min-w-[44px] min-h-[38px] px-2 rounded flex items-center justify-center gap-1 text-[11px] font-medium text-slate-200 active:bg-slate-800"
                aria-label="Ganti Kamera"
              >
                <Camera className="w-4 h-4 text-amber-400" />
                <span className="hidden sm:inline">{CAMERA_LABELS[cameraMode]}</span>
              </button>

              {cameraMode === 'cab' && (
                <button
                  type="button"
                  onClick={onResetCabLook}
                  className="min-w-[38px] min-h-[38px] rounded flex items-center justify-center text-sky-300 active:bg-slate-800"
                  aria-label="Pusatkan Pandangan Kabin"
                  title="Pusatkan Pandangan Kabin"
                >
                  <Crosshair className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onToggleMute}
                className="min-w-[40px] min-h-[38px] rounded flex items-center justify-center text-slate-200 active:bg-slate-800"
                aria-label={muted ? 'Nyalakan Suara' : 'Bisukan Suara'}
              >
                {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setShowMobileMenu((v) => !v)}
                className={`min-w-[42px] min-h-[38px] rounded flex items-center justify-center transition-colors ${
                  showMobileMenu ? 'bg-amber-500 text-slate-950' : 'text-slate-100 active:bg-slate-800'
                }`}
                aria-label="Menu Pengaturan"
              >
                {showMobileMenu ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Mobile Top Stop Kontak Starter Mesin & Switch Dump Truck */}
          <div className="flex justify-end items-center gap-1.5 flex-wrap">
            {(canDriveTruck || isDrivingTruck) && (
              <button
                type="button"
                onClick={onToggleVehicleControl}
                className={`pointer-events-auto min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 shadow-lg transition-colors whitespace-nowrap ${
                  isDrivingTruck
                    ? 'bg-sky-500 text-slate-950 border-sky-300'
                    : 'bg-[#0d1117]/92 text-sky-300 border-sky-500/60'
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                <span>{isDrivingTruck ? 'Ke Ekskavator' : 'Kemudikan Truk'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleStarter}
              className={`pointer-events-auto min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-2 shadow-lg transition-colors whitespace-nowrap ${
                engineState === 'running'
                  ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/50'
                  : engineState === 'starting'
                    ? 'bg-amber-500 text-slate-950 border-amber-300 animate-pulse'
                    : 'bg-[#0d1117]/92 text-amber-300 border-amber-500/60 ring-1 ring-amber-400/35'
              }`}
              aria-label="Stop Kontak Starter Mesin"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  engineState === 'running'
                    ? 'bg-emerald-400'
                    : engineState === 'starting'
                      ? 'bg-slate-950'
                      : 'bg-rose-500'
                }`}
              />
              <KeyRound className="w-3.5 h-3.5" />
              <span>
                {engineState === 'running'
                  ? 'Mesin Hidup · Matikan'
                  : engineState === 'starting'
                    ? 'Menyalakan...'
                    : 'Starter Mesin'}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile Drawer Sheet for Missions, Camera, Time, Speed & Reset */}
        {showMobileMenu && (
          <div className="pointer-events-auto self-center my-auto w-full max-w-md max-h-[75vh] overflow-y-auto bg-[#0d1117]/96 border border-white/15 rounded-2xl p-4 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="font-display text-sm font-bold text-white">
                Pengaturan Simulator
              </span>
              <button
                type="button"
                onClick={() => setShowMobileMenu(false)}
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-400"
                aria-label="Tutup Menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Misi */}
            <div>
              <div className="text-[11px] font-medium text-slate-400 mb-1.5">Pilih Misi</div>
              <div className="grid grid-cols-2 gap-1.5">
                {MISSIONS.map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onSelectMission(m.id);
                      setShowMobileMenu(false);
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium text-left border ${
                      activeMission === m.id
                        ? 'bg-amber-500 text-slate-950 font-semibold border-amber-400'
                        : 'bg-slate-900 text-slate-200 border-white/10'
                    }`}
                  >
                    {idx === 0 ? 'Kuari Bebas' : `Misi ${idx}: ${m.title.replace(/^Misi \d+:\s*/, '')}`}
                  </button>
                ))}
              </div>
            </div>

            {/* Kamera & Kecepatan Hidrolik */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] font-medium text-slate-400 mb-1.5">Kamera</div>
                <div className="grid grid-cols-2 gap-1">
                  {CAMERA_ORDER.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onCameraMode(mode)}
                      className={`min-h-[40px] rounded-lg text-xs font-medium border ${
                        cameraMode === mode
                          ? 'bg-slate-700 text-amber-300 border-amber-500/40'
                          : 'bg-slate-900 text-slate-300 border-white/10'
                      }`}
                    >
                      {CAMERA_LABELS[mode]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-medium text-slate-400 mb-1.5">Kecepatan Hidrolik</div>
                <div className="flex flex-col gap-1">
                  {(
                    [
                      ['precision', 'Presisi'],
                      ['standard', 'Normal'],
                      ['turbo', 'Cepat'],
                    ] as [HydraulicSpeedMode, string][]
                  ).map(([sm, label]) => (
                    <button
                      key={sm}
                      type="button"
                      onClick={() => onSpeedMode(sm)}
                      className={`min-h-[34px] rounded-lg text-xs font-medium border ${
                        speedMode === sm
                          ? 'bg-slate-700 text-amber-300 border-amber-500/40'
                          : 'bg-slate-900 text-slate-300 border-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Stop Kontak Kabin, Pencahayaan, Reset */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={onToggleCabDoor}
                className={`min-h-[44px] rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  cabDoorOpen
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                    : 'bg-slate-900 text-slate-300 border-white/10'
                }`}
              >
                <DoorOpen className="w-4 h-4" />
                Pintu: {cabDoorOpen ? 'Terbuka' : 'Tutup'}
              </button>
              <button
                type="button"
                onClick={onToggleWorkLights}
                className={`min-h-[44px] rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  workLightsOn
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-slate-900 text-slate-300 border-white/10'
                }`}
              >
                <Lightbulb className="w-4 h-4" />
                Lampu: {workLightsOn ? 'Nyala' : 'Mati'}
              </button>
              <button
                type="button"
                onClick={onToggleWiper}
                className={`min-h-[44px] rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  wiperActive
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-900 text-slate-300 border-white/10'
                }`}
              >
                <Wind className="w-4 h-4" />
                Wiper: {wiperActive ? 'Aktif' : 'Mati'}
              </button>
              <button
                type="button"
                onClick={cycleTime}
                className="min-h-[44px] rounded-lg bg-slate-900 border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5"
              >
                <Sun className="w-4 h-4 text-amber-400" />
                Waktu: {timeOfDay === 'daylight' ? 'Siang' : timeOfDay === 'golden' ? 'Senja' : 'Malam'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetPose();
                  setShowMobileMenu(false);
                }}
                className="min-h-[44px] rounded-lg bg-slate-800 border border-white/10 text-xs font-medium text-slate-200"
              >
                Reset Lengan
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetTerrain();
                  setShowMobileMenu(false);
                }}
                className="min-h-[44px] rounded-lg bg-slate-800 border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Peta
              </button>
            </div>

            <div className="text-[11px] text-slate-400 bg-slate-900/80 rounded-lg p-2.5 border border-white/5 leading-relaxed">
              <strong className="text-slate-200">Tips Layar Sentuh:</strong> Tekan tombol <strong className="text-amber-300">Starter Mesin</strong> di pojok kanan atas untuk menyalakan mesin diesel excavator. Anda juga dapat mengetuk langsung kunci starter &amp; saklar Pintu/Lampu/Wiper di dalam kabin.
            </div>
          </div>
        )}

        {/* Ergonomic Android Thumb-Zone Bottom Controls */}
        <div className="flex flex-col items-center gap-1.5">
          {hudCollapsed ? (
            <button
              type="button"
              onClick={onToggleHud}
              className="pointer-events-auto min-h-[44px] px-4 rounded-full bg-[#0d1117]/90 border border-white/15 text-xs font-medium text-slate-200 flex items-center gap-1.5 shadow-lg"
            >
              <ChevronUp className="w-4 h-4 text-amber-400" />
              Tampilkan Tuas
            </button>
          ) : isDrivingTruck ? (
            <div className="w-full flex items-end justify-between gap-2">
              <div className="pointer-events-auto">
                <JoystickControl
                  compact
                  accentColor="sky"
                  title="Kemudi Dump Truck"
                  xLabelLeft="Kiri"
                  xLabelRight="Kanan"
                  yLabelUp="Maju"
                  yLabelDown="Mundur"
                  externalX={-inputMirror.steer}
                  externalY={inputMirror.drive}
                  onChange={(x, y) => onDrivePad(y, -x)}
                />
              </div>

              <div className="pointer-events-auto flex flex-col items-center gap-1.5 pb-1">
                <div className="bg-[#0d1117]/90 border border-sky-500/30 rounded-lg px-2.5 py-1 flex items-center gap-2 text-[11px] font-mono-num">
                  <span className="text-sky-300 font-semibold">
                    {telemetry.truckLoadedM3.toFixed(1)}m³
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-200">{telemetry.speedKmh.toFixed(0)} km/j</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <TouchHoldButton
                    label="▲ Tuang Bak"
                    active={false}
                    onPressChange={(p) => onTruckBedDump(p ? 1 : 0)}
                    className="min-h-[44px] px-3 rounded-lg border text-xs font-semibold"
                  />
                  <TouchHoldButton
                    label="▼ Turun Bak"
                    active={false}
                    onPressChange={(p) => onTruckBedDump(p ? -1 : 0)}
                    className="min-h-[44px] px-3 rounded-lg border text-xs font-medium"
                  />
                </div>
                <button
                  type="button"
                  onClick={onToggleHud}
                  className="text-[10px] text-slate-400 px-2 py-0.5 flex items-center gap-0.5"
                >
                  <ChevronDown className="w-3 h-3" />
                  Sembunyikan
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full flex items-end justify-between gap-1.5">
              {/* Left Thumb Joystick: Swing/Stick OR Track Drive */}
              <div className="pointer-events-auto">
                <JoystickControl
                  compact
                  accentColor={mobileDriveMode ? 'sky' : 'amber'}
                  title={mobileDriveMode ? 'Kemudi Track' : 'Putar · Lengan'}
                  xLabelLeft={mobileDriveMode ? 'Kiri' : 'Putar ↺'}
                  xLabelRight={mobileDriveMode ? 'Kanan' : 'Putar ↻'}
                  yLabelUp={mobileDriveMode ? 'Maju' : 'Julur'}
                  yLabelDown={mobileDriveMode ? 'Mundur' : 'Tarik'}
                  externalX={mobileDriveMode ? -inputMirror.steer : -inputMirror.swing}
                  externalY={mobileDriveMode ? inputMirror.drive : inputMirror.stick}
                  onChange={handleMobileLeftStick}
                />
              </div>

              {/* Center Mobile Cluster: Live Telemetry + Mode Switch + Quick Maju/Mundur */}
              <div className="pointer-events-auto flex flex-col items-center gap-1.5 pb-1 min-w-0">
                {/* Compact Telemetry Strip */}
                <div className="bg-[#0d1117]/90 border border-white/10 rounded-lg px-2.5 py-1 flex items-center gap-2 text-[11px] font-mono-num">
                  <span className="text-amber-400 font-semibold whitespace-nowrap">
                    {telemetry.bucketLoadM3.toFixed(1)}m³
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-slate-200 whitespace-nowrap">
                    -{telemetry.digDepthM.toFixed(1)}m
                  </span>
                </div>

                {/* Mode Switch: Gali vs Jalan */}
                <div className="flex items-center bg-[#0d1117]/90 border border-white/15 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => switchMobileDriveMode(false)}
                    className={`min-h-[38px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      !mobileDriveMode
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300'
                    }`}
                  >
                    Gali
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMobileDriveMode(true)}
                    className={`min-h-[38px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      mobileDriveMode
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-300'
                    }`}
                  >
                    Jalan
                  </button>
                </div>

                {/* Quick Forward / Reverse Nudge Pedals (44px touch height) when in Gali Mode */}
                {!mobileDriveMode && (
                  <div className="flex items-center gap-1.5">
                    <TouchHoldButton
                      label="▲ Maju"
                      active={inputMirror.drive > 0.1}
                      onPressChange={(p) => onDrivePad(p ? 1 : 0, 0)}
                      className="min-h-[42px] px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap"
                    />
                    <TouchHoldButton
                      label="▼ Mundur"
                      active={inputMirror.drive < -0.1}
                      onPressChange={(p) => onDrivePad(p ? -1 : 0, 0)}
                      className="min-h-[42px] px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={onToggleHud}
                  className="text-[10px] text-slate-400 px-2 py-0.5 flex items-center gap-0.5"
                >
                  <ChevronDown className="w-3 h-3" />
                  Sembunyikan
                </button>
              </div>

              {/* Right Thumb Joystick: Boom & Bucket */}
              <div className="pointer-events-auto">
                <JoystickControl
                  compact
                  title="Boom · Bucket"
                  xLabelLeft="Keruk"
                  xLabelRight="Tumpah"
                  yLabelUp="Angkat"
                  yLabelDown="Turun"
                  externalX={inputMirror.bucket}
                  externalY={inputMirror.boom}
                  onChange={(x, y) => onRightStick(x, y)}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // DESKTOP / LARGE TABLET LAYOUT
  // ============================================================================
  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4">
      {/* Top Bar: Minimal left identity & mission bar + compact right utility strip */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Compact Telemetry & Mission Strip */}
        <div className="pointer-events-auto bg-[#0d1117]/90 border border-white/10 rounded-lg px-4 py-2.5 max-w-lg shadow-lg">
          <div className="flex items-center gap-2.5 text-xs text-slate-300">
            <span className="font-display font-bold text-sm tracking-wide text-amber-400 whitespace-nowrap">
              TERRAFORGE EX-320
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-300 font-medium truncate">{mission.title}</span>
            {telemetry.missionCompleted && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-emerald-400 font-semibold whitespace-nowrap">Selesai</span>
              </>
            )}
          </div>

          <p className="text-xs text-slate-400 mt-1 leading-snug">{mission.subtitle}</p>

          <div className="mt-2 flex items-center gap-3">
            <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${
                  telemetry.missionCompleted ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                style={{ width: `${telemetry.missionProgressPct}%` }}
              />
            </div>
            <span className="font-mono-num text-xs text-slate-200 whitespace-nowrap">
              {telemetry.missionMetricText}
            </span>
            <button
              type="button"
              onClick={onTeleportMission}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Pindahkan ekskavator ke titik awal misi"
            >
              <MapPin className="w-3.5 h-3.5 text-amber-400" />
              Ke Zona
            </button>
          </div>
        </div>

        {/* Top-Right Compact Stop Kontak Starter, Truck Switch & Utility Actions */}
        <div className="pointer-events-auto flex items-center gap-1.5 bg-[#0d1117]/90 border border-white/10 rounded-lg p-1.5 shadow-lg">
          {(canDriveTruck || isDrivingTruck) && (
            <button
              type="button"
              onClick={onToggleVehicleControl}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isDrivingTruck
                  ? 'bg-sky-500 text-slate-950 border-sky-300 hover:bg-sky-400'
                  : 'bg-sky-500/20 text-sky-300 border-sky-500/50 hover:bg-sky-500/30'
              }`}
              title={`Ganti Kemudi Dump Truck (T) · ${truckStatusLabel}`}
            >
              <Truck className="w-3.5 h-3.5" />
              {isDrivingTruck ? 'Ke Ekskavator (T)' : 'Kemudikan Truk (T)'}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleStarter}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              engineState === 'running'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/30'
                : engineState === 'starting'
                  ? 'bg-amber-500 text-slate-950 border-amber-300 animate-pulse'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/50 hover:bg-amber-500/25'
            }`}
            title="Stop Kontak Starter Mesin (P)"
          >
            <Power className="w-3.5 h-3.5" />
            {engineState === 'running'
              ? 'Mesin ON'
              : engineState === 'starting'
                ? 'Menyalakan...'
                : 'Starter Mesin'}
          </button>

          <button
            type="button"
            onClick={cycleTime}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-l border-white/10 pl-2.5"
            title="Ubah Pencahayaan Waktu"
          >
            <Sun className="w-3.5 h-3.5 text-amber-400" />
            {timeOfDay === 'daylight' ? 'Siang' : timeOfDay === 'golden' ? 'Senja' : 'Malam'}
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
            aria-label={muted ? 'Nyalakan Suara' : 'Bisukan Suara'}
            title={muted ? 'Nyalakan Suara (M)' : 'Bisukan Suara (M)'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setShowHelp((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showHelp ? 'bg-amber-500 text-slate-950' : 'text-slate-200 hover:bg-slate-800'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Kontrol
          </button>
        </div>
      </div>

      {/* Keyboard & Mechanical Controls Modal */}
      {showHelp && (
        <div className="pointer-events-auto self-center my-auto w-full max-w-xl bg-[#0d1117]/95 border border-white/15 rounded-xl p-5 shadow-2xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="font-display text-base font-bold text-white">
              Panduan Kontrol Operator Ekskavator
            </h2>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Tutup panduan"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-amber-400">Rantai Track & Penggerak</div>
              <div className="flex justify-between text-slate-300">
                <span>Maju / Mundur</span>
                <span className="font-mono-num text-slate-100">W / S</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Belok Kiri / Kanan</span>
                <span className="font-mono-num text-slate-100">A / D</span>
              </div>

              <div className="font-semibold text-amber-400 pt-2">Tuas Kiri (Swing & Lengan)</div>
              <div className="flex justify-between text-slate-300">
                <span>Putar Kabin Kiri / Kanan</span>
                <span className="font-mono-num text-slate-100">← / → atau J / L</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Julur / Tarik Lengan (Stick)</span>
                <span className="font-mono-num text-slate-100">↑ / ↓ atau I / K</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-amber-400">Tuas Kanan (Boom & Bucket)</div>
              <div className="flex justify-between text-slate-300">
                <span>Angkat / Turunkan Boom</span>
                <span className="font-mono-num text-slate-100">R / F</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Keruk (Tutup) / Tumpah (Buka)</span>
                <span className="font-mono-num text-slate-100">Q / E</span>
              </div>

              <div className="font-semibold text-amber-400 pt-2">Kamera & Utilitas</div>
              <div className="flex justify-between text-slate-300">
                <span>Putar Kamera / Menoleh di Kabin</span>
                <span className="font-mono-num text-slate-100">Seret Mouse / Sentuh</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Zoom / Pusatkan Pandangan Kabin</span>
                <span className="font-mono-num text-slate-100">Scroll / Klik 2x</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Ganti Kamera / Sembunyikan HUD</span>
                <span className="font-mono-num text-slate-100">C / H</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Stop Kontak Starter Mesin</span>
                <span className="font-mono-num text-slate-100">P</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Pintu / Lampu / Wiper (Kabin)</span>
                <span className="font-mono-num text-slate-100">O / N / U</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Kemudikan Dump Truck (saat penuh)</span>
                <span className="font-mono-num text-slate-100">T</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Angkat / Turunkan Bak Truk</span>
                <span className="font-mono-num text-slate-100">E / Q</span>
              </div>
            </div>
          </div>

          <p className="mt-4 pt-3 border-t border-white/10 text-xs text-slate-400">
            Tips menggali: Turunkan Boom (<span className="text-slate-200">F</span>), julurkan Lengan (<span className="text-slate-200">↑</span>), tempelkan gigi bucket ke tanah lalu tarik Lengan (<span className="text-slate-200">↓</span>) sambil menutup Bucket (<span className="text-slate-200">Q</span>). Angkat dan tekan (<span className="text-slate-200">E</span>) untuk menumpahkan tanah.
          </p>
        </div>
      )}

      {/* Collapsible Bottom Control Dock (Zero Viewport Center Occlusion) */}
      <div className="flex flex-col items-center">
        <button
          type="button"
          onClick={onToggleHud}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-1 rounded-t-lg bg-[#0d1117]/90 border border-b-0 border-white/10 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          {hudCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5 text-amber-400" />
              Tampilkan Kontrol (H)
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5 text-amber-400" />
              Mode Sinema (H)
            </>
          )}
        </button>

        {!hudCollapsed && (
          <div className="pointer-events-auto w-full max-w-[980px] bg-[#0d1117]/92 border border-white/12 rounded-xl px-4 py-3 shadow-2xl">
            {/* Top Row of Dock: Mission Tabs, Camera Modes, Speed & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-white/10">
              {/* Mission Switcher */}
              <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-white/5">
                {MISSIONS.map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMission(m.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeMission === m.id
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {idx === 0 ? 'Bebas' : `Misi ${idx}`}
                  </button>
                ))}
              </div>

              {/* Camera Mode Switcher */}
              <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-white/5">
                <Camera className="w-3.5 h-3.5 text-slate-400 ml-2 mr-1" />
                {CAMERA_ORDER.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onCameraMode(mode)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      cameraMode === mode
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {CAMERA_LABELS[mode]}
                  </button>
                ))}
                {cameraMode === 'cab' && (
                  <button
                    type="button"
                    onClick={onResetCabLook}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-sky-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Pusatkan Pandangan Kabin (atau Ketuk 2x Layar)"
                  >
                    <Crosshair className="w-3 h-3" />
                    Pusat
                  </button>
                )}
              </div>

              {/* Hydraulic Sensitivity + Reset Actions */}
              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-0.5 bg-slate-900 p-0.5 rounded-lg border border-white/5">
                  {(
                    [
                      ['precision', 'Presisi'],
                      ['standard', 'Normal'],
                      ['turbo', 'Cepat'],
                    ] as [HydraulicSpeedMode, string][]
                  ).map(([sm, label]) => (
                    <button
                      key={sm}
                      type="button"
                      onClick={() => onSpeedMode(sm)}
                      className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        speedMode === sm
                          ? 'bg-slate-700 text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onResetPose}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-white/10 transition-colors whitespace-nowrap cursor-pointer"
                  title="Reset Posisi Lengan"
                >
                  Reset Lengan
                </button>
                <button
                  type="button"
                  onClick={onResetTerrain}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-white/10 transition-colors whitespace-nowrap cursor-pointer"
                  title="Reset Peta & Tanah"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Peta
                </button>
              </div>
            </div>

            {/* Bottom Row of Dock: Excavator Dual Joysticks OR Dump Truck Driving Deck */}
            {isDrivingTruck ? (
              <div className="pt-2.5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-sky-300">Kemudi Truk (WASD):</span>
                  <TouchHoldButton
                    label="A ↺"
                    active={inputMirror.steer > 0.1}
                    onPressChange={(p) => onDrivePad(0, p ? 1 : 0)}
                    className="px-3.5 py-2 rounded-lg text-xs font-mono-num border"
                  />
                  <TouchHoldButton
                    label="W Maju"
                    active={inputMirror.drive > 0.1}
                    onPressChange={(p) => onDrivePad(p ? 1 : 0, 0)}
                    className="px-3.5 py-2 rounded-lg text-xs font-mono-num border"
                  />
                  <TouchHoldButton
                    label="S Mundur"
                    active={inputMirror.drive < -0.1}
                    onPressChange={(p) => onDrivePad(p ? -1 : 0, 0)}
                    className="px-3.5 py-2 rounded-lg text-xs font-mono-num border"
                  />
                  <TouchHoldButton
                    label="D ↻"
                    active={inputMirror.steer < -0.1}
                    onPressChange={(p) => onDrivePad(0, p ? -1 : 0)}
                    className="px-3.5 py-2 rounded-lg text-xs font-mono-num border"
                  />
                </div>

                <div className="flex items-center gap-5 bg-slate-900/90 rounded-lg px-4 py-2 border border-white/5 text-center">
                  <div>
                    <div className="text-[10px] text-slate-400">Muatan Bak</div>
                    <div className="font-mono-num text-sm font-semibold text-amber-400">
                      {telemetry.truckLoadedM3.toFixed(1)} / {telemetry.truckTargetM3.toFixed(0)} m³
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Kecepatan</div>
                    <div className="font-mono-num text-sm font-semibold text-slate-100">
                      {telemetry.speedKmh.toFixed(1)} km/j
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Rit Selesai</div>
                    <div className="font-mono-num text-sm font-semibold text-emerald-400">
                      {telemetry.truckDeliveredLoads} rit
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <TouchHoldButton
                    label="▲ Tuang Bak (E)"
                    active={false}
                    onPressChange={(p) => onTruckBedDump(p ? 1 : 0)}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-amber-500/40 text-amber-300"
                  />
                  <TouchHoldButton
                    label="▼ Turunkan Bak (Q)"
                    active={false}
                    onPressChange={(p) => onTruckBedDump(p ? -1 : 0)}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium border"
                  />
                </div>
              </div>
            ) : (
              <div className="pt-2.5 flex flex-wrap items-center justify-between gap-4">
                {/* Left Joystick: Swing & Stick */}
                <JoystickControl
                  title="Tuas Kiri (J/L · I/K)"
                  xLabelLeft="Putar ↺"
                  xLabelRight="Putar ↻"
                  yLabelUp="Julur"
                  yLabelDown="Tarik"
                  externalX={-inputMirror.swing}
                  externalY={inputMirror.stick}
                  onChange={(x, y) => onLeftStick(-x, y)}
                />

                {/* Center Telemetry Readout & Track Pad */}
                <div className="flex-1 min-w-[230px] flex flex-col gap-2">
                  <div className="grid grid-cols-4 gap-2 text-center bg-slate-900/90 rounded-lg px-3 py-2 border border-white/5">
                    <div>
                      <div className="text-[10px] text-slate-400">Muatan Bucket</div>
                      <div className="font-mono-num text-sm font-semibold text-amber-400">
                        {telemetry.bucketLoadM3.toFixed(2)} m³
                      </div>
                      <div className="text-[10px] font-mono-num text-slate-500">{bucketPct}% penuh</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Kedalaman</div>
                      <div className="font-mono-num text-sm font-semibold text-slate-100">
                        {telemetry.digDepthM.toFixed(2)} m
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">{telemetry.soilTypeLabel.split(' ')[0]}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Tekanan Hidrolik</div>
                      <div className="font-mono-num text-sm font-semibold text-slate-100">
                        {telemetry.hydraulicBar} bar
                      </div>
                      <div className="text-[10px] font-mono-num text-slate-500">{telemetry.engineRpm} RPM</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Kemiringan</div>
                      <div className="font-mono-num text-sm font-semibold text-slate-100">
                        {telemetry.groundSlopeDeg}°
                      </div>
                      <div className="text-[10px] font-mono-num text-slate-500">
                        {telemetry.speedKmh.toFixed(1)} km/j
                      </div>
                    </div>
                  </div>

                  {/* Track Drive Pad (WASD) */}
                  <div className="flex items-center justify-center gap-2">
                    <span className="text-[11px] text-slate-400 mr-1">Track (WASD):</span>
                    <TouchHoldButton
                      label="A ↺"
                      active={inputMirror.steer > 0.1}
                      onPressChange={(p) => onDrivePad(0, p ? 1 : 0)}
                      className="px-3 py-1 rounded text-xs font-mono-num border"
                    />
                    <TouchHoldButton
                      label="W Maju"
                      active={inputMirror.drive > 0.1}
                      onPressChange={(p) => onDrivePad(p ? 1 : 0, 0)}
                      className="px-3 py-1 rounded text-xs font-mono-num border"
                    />
                    <TouchHoldButton
                      label="S Mundur"
                      active={inputMirror.drive < -0.1}
                      onPressChange={(p) => onDrivePad(p ? -1 : 0, 0)}
                      className="px-3 py-1 rounded text-xs font-mono-num border"
                    />
                    <TouchHoldButton
                      label="D ↻"
                      active={inputMirror.steer < -0.1}
                      onPressChange={(p) => onDrivePad(0, p ? -1 : 0)}
                      className="px-3 py-1 rounded text-xs font-mono-num border"
                    />
                  </div>
                </div>

                {/* Right Joystick: Boom & Bucket */}
                <JoystickControl
                  title="Tuas Kanan (Q/E · R/F)"
                  xLabelLeft="Keruk"
                  xLabelRight="Tumpah"
                  yLabelUp="Angkat"
                  yLabelDown="Turun"
                  externalX={inputMirror.bucket}
                  externalY={inputMirror.boom}
                  onChange={(x, y) => onRightStick(x, y)}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
