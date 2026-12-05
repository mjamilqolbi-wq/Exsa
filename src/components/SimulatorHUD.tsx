import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Crosshair,
  DoorOpen,
  Fuel,
  HelpCircle,
  KeyRound,
  Lightbulb,
  MapPin,
  Menu,
  Pickaxe,
  Power,
  RotateCcw,
  ShoppingBag,
  Siren,
  Sun,
  Truck,
  Volume2,
  VolumeX,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import {
  BUCKET_TYPES,
  BucketTypeId,
  CameraMode,
  EngineState,
  HydraulicInputState,
  HydraulicSpeedMode,
  TelemetrySnapshot,
  TimeOfDay,
  UpgradeKey,
  WORK_CONTRACTS,
  formatRupiah,
} from '../types/simulator';
import { JoystickControl } from './JoystickControl';
import { ContractBoardModal } from './ContractBoardModal';
import { EquipmentShopModal, ShopTabId } from './EquipmentShopModal';

interface SimulatorHUDProps {
  telemetry: TelemetrySnapshot;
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
  onSelectContract: (contractId: string) => void;
  onClaimContractReward: () => void;
  onTeleportContract: () => void;
  onBuyFuel: (mode: 'partial' | 'full') => void;
  onBuyEmergencyFuel: () => void;
  onBuySparepart: (partId: 'teeth' | 'hydraulic' | 'engine' | 'full_overhaul') => void;
  onBuyUpgrade: (key: UpgradeKey) => void;
  onSelectOrBuyBucket: (bucketType: BucketTypeId) => void;
  onCameraMode: (mode: CameraMode) => void;
  onSpeedMode: (mode: HydraulicSpeedMode) => void;
  onTimeOfDay: (tod: TimeOfDay) => void;
  onToggleWorkLights: () => void;
  onToggleCabDoor: () => void;
  onToggleWiper: () => void;
  onToggleStarter: () => void;
  onToggleVehicleControl: () => void;
  onToggleGrapple: () => void;
  onRescueExcavator: () => void;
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
  onSelectContract,
  onClaimContractReward,
  onTeleportContract,
  onBuyFuel,
  onBuyEmergencyFuel,
  onBuySparepart,
  onBuyUpgrade,
  onSelectOrBuyBucket,
  onCameraMode,
  onSpeedMode,
  onTimeOfDay,
  onToggleWorkLights,
  onToggleCabDoor,
  onToggleWiper,
  onToggleStarter,
  onToggleVehicleControl,
  onToggleGrapple,
  onRescueExcavator,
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
  const [showContractsModal, setShowContractsModal] = useState(false);
  const [showShopModal, setShowShopModal] = useState(false);
  const [shopInitialTab, setShopInitialTab] = useState<ShopTabId>('bbm_parts');
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [mobileDriveMode, setMobileDriveMode] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  const openShop = (tab: ShopTabId = 'bbm_parts') => {
    setShopInitialTab(tab);
    setShowShopModal(true);
  };

  useEffect(() => {
    const checkViewport = () => {
      const mobile = window.innerWidth < 860 || window.innerHeight < 540;
      setIsMobileViewport(mobile);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  const activeContract =
    WORK_CONTRACTS.find((c) => c.id === telemetry.activeContractId) ?? WORK_CONTRACTS[0];
  const isGrappleActive = telemetry.equippedBucketType === 'log_grapple';
  const bucketPct =
    telemetry.bucketCapacityM3 > 0.01
      ? Math.round((telemetry.bucketLoadM3 / telemetry.bucketCapacityM3) * 100)
      : 0;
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

  const componentHealthList = [
    { id: 'engine' as const, label: 'Mesin', shortLabel: 'Msn', pct: telemetry.engineWearPct },
    { id: 'hydraulic' as const, label: 'Hidrolik', shortLabel: 'Hid', pct: telemetry.hydraulicWearPct },
    { id: 'teeth' as const, label: 'Gigi Sekop', shortLabel: 'Gigi', pct: telemetry.teethWearPct },
  ];
  const hasRecentDamage = telemetry.recentDamagedParts.length > 0;
  const anyComponentDamaged = componentHealthList.some(
    (c) => c.pct < 85 || telemetry.recentDamagedParts.includes(c.id),
  );

  const cycleCamera = () => {
    const next = CAMERA_ORDER[(CAMERA_ORDER.indexOf(cameraMode) + 1) % CAMERA_ORDER.length];
    onCameraMode(next);
  };

  const cycleTime = () => {
    const order: TimeOfDay[] = ['daylight', 'golden', 'dusk'];
    const next = order[(order.indexOf(timeOfDay) + 1) % order.length];
    onTimeOfDay(next);
  };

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

  const formatEmergencyTime = (sec: number) => {
    const clamped = Math.max(0, Math.ceil(sec));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const renderEmergencyBanner = () =>
    telemetry.emergencyActive ? (
      <div className="pointer-events-auto w-full max-w-2xl mx-auto rounded-xl bg-[#0d1117]/96 border-2 border-rose-500/85 shadow-2xl px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-rose-600/25 border border-rose-500/60 flex items-center justify-center shrink-0">
            <Siren className="w-5 h-5 text-rose-400" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs font-bold">
              <span className="text-rose-300 uppercase tracking-wide">
                Aktivitas Proyek Dihentikan
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="text-emerald-300 whitespace-nowrap">
                RS ISLAM · RUMAH SEHAT
              </span>
            </div>
            <div className="text-[11px] sm:text-xs text-slate-200 truncate mt-0.5">
              {telemetry.emergencyPhaseLabel || 'Ambulans mengevakuasi pekerja yang tertabrak'}
            </div>
          </div>
        </div>
        <div className="px-2.5 py-1 rounded-lg bg-rose-950/90 border border-rose-400/50 text-center shrink-0">
          <div className="text-[9px] uppercase tracking-wider text-rose-300 font-semibold">
            Sisa Waktu
          </div>
          <div className="font-mono-num text-sm sm:text-base font-bold text-white leading-tight">
            {formatEmergencyTime(telemetry.emergencyRemainingSec)}
          </div>
        </div>
      </div>
    ) : null;

  const renderSharedModals = () => (
    <>
      {telemetry.isTippedOver && (
        <div className="pointer-events-auto fixed inset-x-0 top-1/2 -translate-y-1/2 z-20 flex justify-center px-4">
          <div className="w-full max-w-md bg-[#0d1117]/98 border-2 border-rose-500/80 rounded-xl p-5 shadow-2xl text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-rose-300">
                Ekskavator Terguling!
              </h3>
              <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                Kemiringan tanah terlalu curam sehingga alat berat terjatuh dan mesin otomatis mati. Panggil unit ekskavator derek untuk mengangkatnya tegak kembali.
              </p>
            </div>
            <button
              type="button"
              onClick={onRescueExcavator}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm cursor-pointer transition-colors"
            >
              {telemetry.moneyRp >= telemetry.rescueCostRp
                ? `Panggil Ekskavator Derek (${formatRupiah(telemetry.rescueCostRp)})`
                : 'Bantuan Derek Darurat (Gratis — Saldo Minim)'}
            </button>
          </div>
        </div>
      )}

      {showContractsModal && (
        <ContractBoardModal
          activeContractId={telemetry.activeContractId}
          contractCompleted={telemetry.contractCompleted}
          contractsCompletedCount={telemetry.contractsCompletedCount}
          onSelectContract={onSelectContract}
          onClaimReward={onClaimContractReward}
          onClose={() => setShowContractsModal(false)}
        />
      )}

      {showShopModal && (
        <EquipmentShopModal
          telemetry={telemetry}
          initialTab={shopInitialTab}
          onBuyFuel={onBuyFuel}
          onBuyEmergencyFuel={onBuyEmergencyFuel}
          onBuySparepart={onBuySparepart}
          onBuyUpgrade={onBuyUpgrade}
          onSelectOrBuyBucket={onSelectOrBuyBucket}
          onClose={() => setShowShopModal(false)}
        />
      )}
    </>
  );

  // ============================================================================
  // ANDROID / MOBILE TOUCH-FIRST LAYOUT
  // ============================================================================
  if (isMobileViewport) {
    return (
      <div
        className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Top Header Group */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            {/* Active Contract Compact Card */}
            <div className="pointer-events-auto flex items-center gap-2 bg-[#0d1117]/92 border border-white/12 rounded-lg px-2.5 py-1.5 min-h-[44px] flex-1 min-w-0 shadow-lg">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="font-mono-num font-bold text-emerald-400 whitespace-nowrap">
                    {formatRupiah(telemetry.moneyRp)}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="text-slate-200 font-medium truncate">
                    {activeContract.title}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        telemetry.contractCompleted ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${telemetry.contractProgressPct}%` }}
                    />
                  </div>
                  <span className="font-mono-num text-[11px] text-slate-200 whitespace-nowrap">
                    {telemetry.contractMetricText}
                  </span>
                </div>
              </div>

              {telemetry.contractCompleted ? (
                <button
                  type="button"
                  onClick={onClaimContractReward}
                  className="min-h-[36px] px-2.5 rounded bg-emerald-500 active:bg-emerald-400 text-[11px] font-bold text-slate-950 whitespace-nowrap shrink-0 flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Klaim
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onTeleportContract}
                  className="min-h-[36px] px-2.5 rounded bg-slate-800 active:bg-slate-700 text-[11px] font-medium text-amber-300 border border-white/10 whitespace-nowrap shrink-0 flex items-center gap-1"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Lokasi
                </button>
              )}
            </div>

            <div className="pointer-events-auto flex items-center gap-1 bg-[#0d1117]/92 border border-white/12 rounded-lg p-1 shadow-lg shrink-0">
              <button
                type="button"
                onClick={cycleCamera}
                className="min-w-[42px] min-h-[38px] px-2 rounded flex items-center justify-center gap-1 text-[11px] font-medium text-slate-200 active:bg-slate-800"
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
                >
                  <Crosshair className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onToggleMute}
                className="min-w-[38px] min-h-[38px] rounded flex items-center justify-center text-slate-200 active:bg-slate-800"
                aria-label={muted ? 'Nyalakan Suara' : 'Bisukan Suara'}
              >
                {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setShowMobileMenu((v) => !v)}
                className={`min-w-[40px] min-h-[38px] rounded flex items-center justify-center transition-colors ${
                  showMobileMenu ? 'bg-amber-500 text-slate-950' : 'text-slate-100 active:bg-slate-800'
                }`}
                aria-label="Menu Pengaturan"
              >
                {showMobileMenu ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Mobile Action Bar: Tugas, Toko Alat (Fuel/Parts), Truck & Starter */}
          <div className="flex justify-between items-center gap-1.5 flex-wrap">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowContractsModal(true)}
                className="pointer-events-auto min-h-[38px] px-2.5 rounded-lg bg-[#0d1117]/92 border border-white/15 text-[11px] font-semibold text-amber-300 flex items-center gap-1.5 whitespace-nowrap"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                Tugas
              </button>

              <button
                type="button"
                onClick={() => openShop('bbm_parts')}
                className={`pointer-events-auto min-h-[38px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap font-mono-num ${
                  telemetry.fuelPct <= 15 || telemetry.conditionPct < 45
                    ? 'bg-rose-950/90 border-rose-500/60 text-rose-200'
                    : 'bg-[#0d1117]/92 border-white/15 text-slate-100'
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5 text-amber-400" />
                <span>Toko</span>
                <span className="text-slate-500">·</span>
                <span>BBM {telemetry.fuelPct}%</span>
              </button>

              <button
                type="button"
                onClick={() => openShop('sekop')}
                className="pointer-events-auto min-h-[38px] px-2.5 rounded-lg bg-[#0d1117]/92 border border-white/15 text-[11px] font-semibold text-amber-300 flex items-center gap-1 whitespace-nowrap"
              >
                <Pickaxe className="w-3.5 h-3.5" />
                {BUCKET_TYPES[telemetry.equippedBucketType].shortName}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {(canDriveTruck || isDrivingTruck) && (
                <button
                  type="button"
                  onClick={onToggleVehicleControl}
                  className={`pointer-events-auto min-h-[38px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 shadow-lg whitespace-nowrap ${
                    isDrivingTruck
                      ? 'bg-sky-500 text-slate-950 border-sky-300'
                      : 'bg-[#0d1117]/92 text-sky-300 border-sky-500/60'
                  }`}
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>{isDrivingTruck ? 'Ekskavator' : 'Truk'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleStarter}
                className={`pointer-events-auto min-h-[38px] px-3 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 shadow-lg whitespace-nowrap ${
                  engineState === 'running'
                    ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/50'
                    : engineState === 'starting'
                      ? 'bg-amber-500 text-slate-950 border-amber-300'
                      : 'bg-[#0d1117]/92 text-amber-300 border-amber-500/60'
                }`}
                aria-label="Stop Kontak Starter Mesin"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  {engineState === 'running'
                    ? 'Mesin ON'
                    : engineState === 'starting'
                      ? 'Starter...'
                      : 'Nyalakan'}
                </span>
              </button>
            </div>
          </div>

          {(hasRecentDamage || anyComponentDamaged) && (
            <button
              type="button"
              onClick={() => openShop('bbm_parts')}
              className={`pointer-events-auto w-full rounded-lg px-2.5 py-1.5 border text-left shadow-lg flex items-center justify-between gap-2 ${
                hasRecentDamage
                  ? 'bg-rose-950/92 border-rose-500/70'
                  : 'bg-[#0d1117]/92 border-amber-500/40'
              }`}
            >
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <Wrench
                  className={`w-3.5 h-3.5 shrink-0 ${
                    hasRecentDamage ? 'text-rose-400' : 'text-amber-400'
                  }`}
                />
                <div className="grid grid-cols-3 gap-2 flex-1 min-w-0">
                  {componentHealthList.map((part) => {
                    const hitNow = telemetry.recentDamagedParts.includes(part.id);
                    const isCritical = part.pct < 45;
                    const isWarn = part.pct < 80;
                    return (
                      <div key={part.id} className="min-w-0">
                        <div className="flex items-center justify-between gap-1 text-[10px] leading-tight">
                          <span
                            className={`truncate font-semibold ${
                              hitNow || isCritical
                                ? 'text-rose-300'
                                : isWarn
                                  ? 'text-amber-300'
                                  : 'text-slate-300'
                            }`}
                          >
                            {part.shortLabel}
                          </span>
                          <span
                            className={`font-mono-num font-bold ${
                              hitNow || isCritical
                                ? 'text-rose-300'
                                : isWarn
                                  ? 'text-amber-300'
                                  : 'text-emerald-300'
                            }`}
                          >
                            {part.pct}%
                          </span>
                        </div>
                        <div className="mt-0.5 h-1 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${
                              hitNow || isCritical
                                ? 'bg-rose-500'
                                : isWarn
                                  ? 'bg-amber-400'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${part.pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 whitespace-nowrap shrink-0">
                Servis
              </span>
            </button>
          )}

          {telemetry.lastNoticeText && (
            <div
              className={`pointer-events-auto self-start rounded-lg px-3 py-1.5 text-[11px] shadow-lg flex items-center gap-2 border ${
                hasRecentDamage
                  ? 'bg-rose-950/95 border-rose-500/65 text-rose-100'
                  : 'bg-[#0d1117]/95 border-amber-500/40 text-amber-200'
              }`}
            >
              <span>{telemetry.lastNoticeText}</span>
              {hasRecentDamage && (
                <button
                  type="button"
                  onClick={() => openShop('bbm_parts')}
                  className="underline font-bold text-amber-300 whitespace-nowrap"
                >
                  Perbaiki
                </button>
              )}
              {telemetry.fuelPct <= 5 && (
                <button
                  type="button"
                  onClick={() => openShop('bbm_parts')}
                  className="underline font-bold text-amber-400 whitespace-nowrap"
                >
                  Buka Toko
                </button>
              )}
            </div>
          )}

          {renderEmergencyBanner()}
        </div>

        {/* Mobile Drawer Sheet for Settings, Camera, Time, Speed & Reset */}
        {showMobileMenu && (
          <div className="pointer-events-auto self-center my-auto w-full max-w-md max-h-[75vh] overflow-y-auto bg-[#0d1117]/96 border border-white/15 rounded-2xl p-4 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="font-display text-sm font-bold text-white">
                Pengaturan Simulator &amp; Alat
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

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowMobileMenu(false);
                  setShowContractsModal(true);
                }}
                className="min-h-[44px] rounded-lg bg-amber-500 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <ClipboardList className="w-4 h-4" />
                Daftar Tugas
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMenu(false);
                  openShop('bbm_parts');
                }}
                className="min-h-[44px] rounded-lg bg-slate-800 border border-white/15 text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <ShoppingBag className="w-4 h-4" />
                Toko BBM &amp; Mesin
              </button>
            </div>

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
                Reset Tanah
              </button>
            </div>
          </div>
        )}

        {/* Ergonomic Android Thumb-Zone Bottom Controls */}
        <div
          className={`flex flex-col items-center gap-1.5 ${
            telemetry.emergencyActive ? 'opacity-45 pointer-events-none' : ''
          }`}
        >
          {hudCollapsed ? (
            <button
              type="button"
              onClick={onToggleHud}
              className="pointer-events-auto min-h-[44px] px-4 rounded-lg bg-[#0d1117]/92 border border-white/15 text-xs font-medium text-slate-200 flex items-center gap-1.5 shadow-lg"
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

              <div className="pointer-events-auto flex flex-col items-center gap-1.5 pb-1 min-w-0">
                <div className="bg-[#0d1117]/90 border border-white/10 rounded-lg px-2.5 py-1 flex items-center gap-2 text-[11px] font-mono-num">
                  {isGrappleActive ? (
                    <>
                      <span className="text-amber-400 font-semibold whitespace-nowrap">
                        Kayu {telemetry.logsLoadedCount}/{telemetry.logsTargetCount}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-emerald-300 whitespace-nowrap">
                        {telemetry.holdingLog ? 'Terjepit' : telemetry.grappleClosed ? 'Tutup' : 'Buka'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-amber-400 font-semibold whitespace-nowrap">
                        {telemetry.bucketLoadM3.toFixed(1)}m³
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-slate-200 whitespace-nowrap">
                        -{telemetry.digDepthM.toFixed(1)}m
                      </span>
                    </>
                  )}
                </div>

                {isGrappleActive && (
                  <button
                    type="button"
                    onClick={onToggleGrapple}
                    className={`min-h-[40px] px-3.5 rounded-lg border text-[11px] font-bold whitespace-nowrap transition-colors ${
                      telemetry.holdingLog
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                        : telemetry.grappleClosed
                          ? 'bg-amber-500 text-slate-950 border-amber-300'
                          : 'bg-slate-800 text-amber-300 border-amber-500/50'
                    }`}
                  >
                    {telemetry.grappleClosed ? 'Lepas Kayu' : 'Jepit Kayu'}
                  </button>
                )}

                <div className="flex items-center bg-[#0d1117]/90 border border-white/15 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => switchMobileDriveMode(false)}
                    className={`min-h-[38px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      !mobileDriveMode ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    {isGrappleActive ? 'Capit' : 'Gali'}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMobileDriveMode(true)}
                    className={`min-h-[38px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      mobileDriveMode ? 'bg-sky-400 text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    Jalan
                  </button>
                </div>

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

        {renderSharedModals()}
      </div>
    );
  }

  // ============================================================================
  // DESKTOP / LARGE TABLET LAYOUT
  // ============================================================================
  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4">
      {/* Top Bar */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Compact Project & Mining Contract Card */}
        <div className="pointer-events-auto bg-[#0d1117]/92 border border-white/10 rounded-lg px-4 py-2.5 max-w-xl shadow-lg">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span className="font-display font-bold text-sm tracking-wide text-amber-400 whitespace-nowrap">
              TERRAFORGE EX-320
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-100 font-semibold truncate">{activeContract.title}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono-num text-emerald-400 font-bold whitespace-nowrap">
              Upah {formatRupiah(activeContract.rewardRp)}
            </span>
          </div>

          <p className="text-xs text-slate-400 mt-1 leading-snug">
            <span className="text-amber-300/90 font-medium">{activeContract.locationLabel}</span>
            {' — '}
            {activeContract.description}
          </p>

          <div className="mt-2.5 flex items-center gap-2.5">
            <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${
                  telemetry.contractCompleted ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                style={{ width: `${telemetry.contractProgressPct}%` }}
              />
            </div>
            <span className="font-mono-num text-xs text-slate-200 whitespace-nowrap">
              {telemetry.contractMetricText}
            </span>

            {telemetry.contractCompleted && (
              <button
                type="button"
                onClick={onClaimContractReward}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Klaim Upah
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowContractsModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Buka Daftar Tugas Proyek & Tambang Emas"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Daftar Tugas
            </button>

            <button
              type="button"
              onClick={onTeleportContract}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Pindahkan ekskavator ke lokasi tugas aktif"
            >
              <MapPin className="w-3.5 h-3.5 text-amber-400" />
              Ke Zona
            </button>
          </div>
        </div>

        {/* Top-Right: Wallet, Fuel, Condition, Toko Alat, Truck Switch & Starter */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 bg-[#0d1117]/92 border border-white/10 rounded-lg p-1.5 shadow-lg">
            {/* Wallet & Consumables Readout */}
            <div className="flex items-center gap-2.5 px-2.5 py-1 border-r border-white/10 text-xs font-mono-num">
              <span className="font-bold text-emerald-400 whitespace-nowrap">
                {formatRupiah(telemetry.moneyRp)}
              </span>
              <span className="text-slate-600">·</span>
              <span
                className={`inline-flex items-center gap-1 whitespace-nowrap ${
                  telemetry.fuelPct <= 15
                    ? 'text-rose-400 font-bold'
                    : telemetry.fuelPct <= 35
                      ? 'text-amber-300 font-semibold'
                      : 'text-slate-200'
                }`}
                title={`Sisa solar ${telemetry.fuelLiters.toFixed(1)} / ${telemetry.fuelCapacityLiters} liter`}
              >
                <Fuel className="w-3.5 h-3.5 text-amber-400" />
                {telemetry.fuelPct}%
              </span>
              <span className="text-slate-600">·</span>
              <span
                className={`inline-flex items-center gap-1 whitespace-nowrap ${
                  telemetry.conditionPct < 45
                    ? 'text-rose-400 font-bold'
                    : telemetry.conditionPct < 75
                      ? 'text-amber-300 font-semibold'
                      : 'text-slate-200'
                }`}
                title={`Kondisi rata-rata suku cadang · Performa Mesin ${telemetry.enginePerfPct}%`}
              >
                <Wrench className="w-3.5 h-3.5 text-sky-400" />
                {telemetry.conditionPct}%
              </span>
            </div>

            <button
              type="button"
              onClick={() => openShop('bbm_parts')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                telemetry.fuelPct <= 10 || telemetry.conditionPct < 45
                  ? 'bg-amber-500 text-slate-950 border-amber-300 hover:bg-amber-400'
                  : 'bg-slate-800 text-amber-300 border-amber-500/40 hover:bg-slate-700'
              }`}
              title="Beli solar, jenis sekop, ganti suku cadang, atau upgrade kualitas mesin"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Toko Alat
            </button>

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
                    ? 'bg-amber-500 text-slate-950 border-amber-300'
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

          {(hasRecentDamage || anyComponentDamaged) && (
            <button
              type="button"
              onClick={() => openShop('bbm_parts')}
              className={`pointer-events-auto rounded-lg px-3 py-2 border shadow-lg text-left transition-colors cursor-pointer min-w-[330px] ${
                hasRecentDamage
                  ? 'bg-rose-950/95 border-rose-500/75 hover:border-rose-400'
                  : 'bg-[#0d1117]/92 border-amber-500/45 hover:border-amber-400'
              }`}
              title="Klik untuk memperbaiki komponen yang rusak di Toko Alat"
            >
              <div className="flex items-center justify-between gap-3 mb-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${
                    hasRecentDamage ? 'text-rose-200' : 'text-amber-300'
                  }`}
                >
                  <Wrench className="w-3.5 h-3.5" />
                  {hasRecentDamage ? 'Komponen Terdampak Benturan!' : 'Kondisi Komponen Alat'}
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 whitespace-nowrap">
                  Perbaiki
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {componentHealthList.map((part) => {
                  const hitNow = telemetry.recentDamagedParts.includes(part.id);
                  const isCritical = part.pct < 45;
                  const isWarn = part.pct < 85;
                  return (
                    <div
                      key={part.id}
                      className={`rounded px-2 py-1 border ${
                        hitNow
                          ? 'bg-rose-900/50 border-rose-400/70'
                          : isCritical
                            ? 'bg-rose-950/60 border-rose-500/50'
                            : isWarn
                              ? 'bg-amber-950/35 border-amber-500/40'
                              : 'bg-slate-900/70 border-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="text-slate-200 font-medium truncate">{part.label}</span>
                        <span
                          className={`font-mono-num font-bold ${
                            hitNow || isCritical
                              ? 'text-rose-300'
                              : isWarn
                                ? 'text-amber-300'
                                : 'text-emerald-400'
                          }`}
                        >
                          {part.pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            hitNow || isCritical
                              ? 'bg-rose-500'
                              : isWarn
                                ? 'bg-amber-400'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${part.pct}%` }}
                        />
                      </div>
                      {(hitNow || isCritical || isWarn) && (
                        <div
                          className={`mt-0.5 text-[9px] font-bold uppercase tracking-wide ${
                            hitNow || isCritical ? 'text-rose-300' : 'text-amber-300'
                          }`}
                        >
                          {isCritical ? 'Kritis' : hitNow ? 'Rusak' : 'Aus'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </button>
          )}

          {telemetry.groundSlopeDeg >= 22 && !telemetry.isTippedOver && (
            <div className="pointer-events-auto bg-rose-950/95 border border-rose-500/70 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-rose-200 shadow-lg flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              <span>Peringatan Kemiringan ({telemetry.groundSlopeDeg}°): Risiko Terguling!</span>
            </div>
          )}

          {telemetry.lastNoticeText && (
            <div
              className={`pointer-events-auto rounded-lg px-3.5 py-1.5 text-xs shadow-lg flex items-center gap-3 border ${
                hasRecentDamage
                  ? 'bg-rose-950/95 border-rose-500/70 text-rose-100'
                  : 'bg-[#0d1117]/95 border-amber-500/45 text-amber-200'
              }`}
            >
              {hasRecentDamage && <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
              <span>{telemetry.lastNoticeText}</span>
              {hasRecentDamage && (
                <button
                  type="button"
                  onClick={() => openShop('bbm_parts')}
                  className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] whitespace-nowrap cursor-pointer"
                >
                  Servis Alat
                </button>
              )}
              {telemetry.fuelPct <= 5 && (
                <button
                  type="button"
                  onClick={() => openShop('bbm_parts')}
                  className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-bold text-[11px] whitespace-nowrap cursor-pointer"
                >
                  Isi Solar Sekarang
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {telemetry.emergencyActive && (
        <div className="self-center w-full flex justify-center mt-2">
          {renderEmergencyBanner()}
        </div>
      )}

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
              <div className="font-semibold text-amber-400">Rantai Track &amp; Penggerak</div>
              <div className="flex justify-between text-slate-300">
                <span>Maju / Mundur</span>
                <span className="font-mono-num text-slate-100">W / S</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Belok Kiri / Kanan</span>
                <span className="font-mono-num text-slate-100">A / D</span>
              </div>

              <div className="font-semibold text-amber-400 pt-2">Tuas Kiri (Swing &amp; Lengan)</div>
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
              <div className="font-semibold text-amber-400">Tuas Kanan (Boom &amp; Bucket)</div>
              <div className="flex justify-between text-slate-300">
                <span>Angkat / Turunkan Boom</span>
                <span className="font-mono-num text-slate-100">R / F</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Keruk (Tutup) / Tumpah (Buka)</span>
                <span className="font-mono-num text-slate-100">Q / E</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Jepit / Lepas Kayu (Mode Penjepit)</span>
                <span className="font-mono-num text-slate-100">Spasi</span>
              </div>

              <div className="font-semibold text-amber-400 pt-2">Kamera &amp; Utilitas</div>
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
            Selesaikan tugas proyek atau tambang emas untuk memperoleh upah Rupiah. Gunakan upah di{' '}
            <strong className="text-amber-300">Toko Alat</strong> untuk mengisi solar, servis suku cadang yang aus, serta meningkatkan kualitas mesin diesel &amp; hidrolik.
          </p>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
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
          <div
            className={`pointer-events-auto w-full max-w-[1140px] bg-[#0d1117]/92 border border-white/12 rounded-xl px-4 py-3 shadow-2xl ${
              telemetry.emergencyActive ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            {/* Top Row of Dock: Contract Quick Buttons, Camera Modes, Speed & Reset Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-white/10">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowContractsModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs font-semibold text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  Pilih Tugas ({telemetry.contractsCompletedCount} selesai)
                </button>
                <button
                  type="button"
                  onClick={() => openShop('sekop')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs font-semibold text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  title="Ganti atau beli jenis sekop ekskavator"
                >
                  <Pickaxe className="w-3.5 h-3.5" />
                  Sekop: {BUCKET_TYPES[telemetry.equippedBucketType].shortName}
                </button>
                <button
                  type="button"
                  onClick={() => openShop('bbm_parts')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs font-semibold text-emerald-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  Toko BBM &amp; Mesin (Lv.{telemetry.upgrades.engineLevel})
                </button>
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
                  Reset Tanah
                </button>
              </div>
            </div>

            {/* Bottom Row of Dock */}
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
                      {telemetry.truckLoadedM3.toFixed(1)} / {telemetry.truckTargetM3.toFixed(1)} m³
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

                <div className="flex-1 min-w-[230px] flex flex-col gap-2">
                  <div className="grid grid-cols-4 gap-2 text-center bg-slate-900/90 rounded-lg px-3 py-2 border border-white/5">
                    {isGrappleActive ? (
                      <div>
                        <div className="text-[10px] text-slate-400">Muatan Kayu</div>
                        <div className="font-mono-num text-sm font-semibold text-amber-400">
                          {telemetry.logsLoadedCount} / {telemetry.logsTargetCount} btg
                        </div>
                        <div className="text-[10px] font-mono-num text-emerald-400">
                          {telemetry.holdingLog
                            ? 'Kayu Terjepit'
                            : telemetry.grappleClosed
                              ? 'Penjepit Tutup'
                              : 'Penjepit Buka'}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div className="text-[10px] text-slate-400">Muatan Bucket</div>
                        <div className="font-mono-num text-sm font-semibold text-amber-400">
                          {telemetry.bucketLoadM3.toFixed(2)} m³
                        </div>
                        <div className="text-[10px] font-mono-num text-slate-500">{bucketPct}% penuh</div>
                      </div>
                    )}
                    <div>
                      <div className="text-[10px] text-slate-400">Kedalaman</div>
                      <div className="font-mono-num text-sm font-semibold text-slate-100">
                        {telemetry.digDepthM.toFixed(2)} m
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {telemetry.soilTypeLabel.split(' ')[0]}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Tekanan Hidrolik</div>
                      <div className="font-mono-num text-sm font-semibold text-slate-100">
                        {telemetry.hydraulicBar} bar
                      </div>
                      <div className="text-[10px] font-mono-num text-slate-500">
                        {telemetry.engineRpm} RPM
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openShop('bbm_parts')}
                      className="text-center hover:bg-slate-800/70 rounded px-1 transition-colors cursor-pointer"
                      title="Klik untuk melihat & memperbaiki komponen yang rusak"
                    >
                      <div className="text-[10px] text-slate-400">Solar &amp; Komponen</div>
                      <div className="font-mono-num text-sm font-semibold text-slate-100">
                        {telemetry.fuelLiters.toFixed(0)} L ({telemetry.fuelPct}%)
                      </div>
                      <div className="text-[10px] font-mono-num flex items-center justify-center gap-1.5">
                        <span
                          className={
                            telemetry.recentDamagedParts.includes('engine') || telemetry.engineWearPct < 65
                              ? 'text-rose-400 font-bold'
                              : telemetry.engineWearPct < 85
                                ? 'text-amber-300'
                                : 'text-slate-400'
                          }
                        >
                          Msn {telemetry.engineWearPct}%
                        </span>
                        <span className="text-slate-600">·</span>
                        <span
                          className={
                            telemetry.recentDamagedParts.includes('hydraulic') || telemetry.hydraulicWearPct < 65
                              ? 'text-rose-400 font-bold'
                              : telemetry.hydraulicWearPct < 85
                                ? 'text-amber-300'
                                : 'text-slate-400'
                          }
                        >
                          Hid {telemetry.hydraulicWearPct}%
                        </span>
                        <span className="text-slate-600">·</span>
                        <span
                          className={
                            telemetry.recentDamagedParts.includes('teeth') || telemetry.teethWearPct < 65
                              ? 'text-rose-400 font-bold'
                              : telemetry.teethWearPct < 85
                                ? 'text-amber-300'
                                : 'text-slate-400'
                          }
                        >
                          Gigi {telemetry.teethWearPct}%
                        </span>
                      </div>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {isGrappleActive && (
                      <button
                        type="button"
                        onClick={onToggleGrapple}
                        className={`px-3.5 py-1 rounded text-xs font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                          telemetry.holdingLog
                            ? 'bg-emerald-500 text-slate-950 border-emerald-300 hover:bg-emerald-400'
                            : telemetry.grappleClosed
                              ? 'bg-amber-500 text-slate-950 border-amber-300 hover:bg-amber-400'
                              : 'bg-slate-800 text-amber-300 border-amber-500/50 hover:bg-slate-700'
                        }`}
                      >
                        {telemetry.grappleClosed ? 'Lepas Kayu (Spasi)' : 'Jepit Kayu (Spasi)'}
                      </button>
                    )}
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

      {renderSharedModals()}
    </div>
  );
};
