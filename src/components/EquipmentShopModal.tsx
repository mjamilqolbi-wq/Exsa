import React, { useEffect, useState } from 'react';
import { Check, Fuel, Gauge, Pickaxe, Settings2, ShoppingBag, Wrench, X } from 'lucide-react';
import {
  BUCKET_TYPES,
  BucketTypeId,
  DIESEL_PRICE_PER_LITER_RP,
  SPAREPART_SHOP_ITEMS,
  TelemetrySnapshot,
  UPGRADE_SPECS,
  UpgradeKey,
  formatRupiah,
} from '../types/simulator';

export type ShopTabId = 'bbm_parts' | 'sekop' | 'mesin';

interface EquipmentShopModalProps {
  telemetry: TelemetrySnapshot;
  initialTab?: ShopTabId;
  onBuyFuel: (mode: 'partial' | 'full') => void;
  onBuyEmergencyFuel: () => void;
  onBuySparepart: (partId: 'teeth' | 'hydraulic' | 'engine' | 'full_overhaul') => void;
  onBuyUpgrade: (key: UpgradeKey) => void;
  onSelectOrBuyBucket: (bucketType: BucketTypeId) => void;
  onClose: () => void;
}

const UPGRADE_ORDER: UpgradeKey[] = [
  'engineLevel',
  'hydraulicLevel',
  'bucketLevel',
  'tankLevel',
];

const BUCKET_ORDER: BucketTypeId[] = [
  'standard',
  'trenching',
  'grading',
  'rock_heavy',
  'log_grapple',
];

const SHOP_PHOTO_SOLAR = '/src/assets/images/shop_solar_fuel_1796481386438.jpg';
const SHOP_PHOTO_TEETH = '/src/assets/images/shop_bucket_teeth_1796481385772.jpg';
const SHOP_PHOTO_HYDRAULIC = '/src/assets/images/shop_hydraulic_hose_1796481386198.jpg';
const SHOP_PHOTO_ENGINE = '/src/assets/images/shop_diesel_engine_1796481387157.jpg';
const SHOP_PHOTO_ROCK_BUCKET = '/src/assets/images/shop_rock_bucket_1796481387909.jpg';
const SHOP_PHOTO_LOG_GRAPPLE = '/src/assets/images/shop_log_grapple_1796481386923.jpg';

const BucketIllustration: React.FC<{ variant: 'standard' | 'trenching' | 'grading' }> = ({ variant }) => {
  if (variant === 'trenching') {
    return (
      <svg viewBox="0 0 320 240" className="w-full h-full bg-[#0b1017]" aria-hidden="true">
        <defs>
          <radialGradient id="bgTrench" cx="50%" cy="46%" r="55%">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#090d14" />
          </radialGradient>
        </defs>
        <rect width="320" height="240" fill="url(#bgTrench)" />
        <ellipse cx="160" cy="204" rx="82" ry="12" fill="#000000" opacity="0.55" />
        {/* Mounting ears */}
        <path d="M132 54 L152 54 L156 88 L128 88 Z" fill="#475569" stroke="#94a3b8" strokeWidth="2" />
        <path d="M170 54 L190 54 L194 88 L166 88 Z" fill="#475569" stroke="#94a3b8" strokeWidth="2" />
        <circle cx="142" cy="67" r="6" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
        <circle cx="180" cy="67" r="6" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
        {/* Narrow deep profile body */}
        <path
          d="M126 88 L196 88 L206 164 C206 184 186 196 156 196 L112 192 L106 152 Z"
          fill="#d97706"
          stroke="#fbbf24"
          strokeWidth="2.5"
        />
        <path
          d="M138 96 L186 96 L194 158 C194 176 176 184 152 184 L122 180 Z"
          fill="#1f2937"
        />
        {/* Cutting edge & 3 sharp teeth */}
        <path d="M104 182 L156 188 L152 198 L98 192 Z" fill="#64748b" />
        <polygon points="98,188 76,196 104,196" fill="#e2e8f0" stroke="#475569" strokeWidth="1.5" />
        <polygon points="118,191 96,202 126,200" fill="#cbd5e1" stroke="#475569" strokeWidth="1.5" />
        <polygon points="140,193 119,205 148,202" fill="#94a3b8" stroke="#334155" strokeWidth="1.5" />
      </svg>
    );
  }

  if (variant === 'grading') {
    return (
      <svg viewBox="0 0 320 240" className="w-full h-full bg-[#0b1017]" aria-hidden="true">
        <defs>
          <radialGradient id="bgGrade" cx="50%" cy="46%" r="58%">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#090d14" />
          </radialGradient>
        </defs>
        <rect width="320" height="240" fill="url(#bgGrade)" />
        <ellipse cx="160" cy="200" rx="115" ry="14" fill="#000000" opacity="0.55" />
        {/* Mounting frame */}
        <rect x="116" y="54" width="22" height="36" rx="3" fill="#475569" stroke="#94a3b8" strokeWidth="2" />
        <rect x="182" y="54" width="22" height="36" rx="3" fill="#475569" stroke="#94a3b8" strokeWidth="2" />
        <circle cx="127" cy="68" r="5.5" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
        <circle cx="193" cy="68" r="5.5" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
        {/* Wide grading shell */}
        <path
          d="M66 96 L254 96 L264 168 L224 192 L96 192 L56 168 Z"
          fill="#d97706"
          stroke="#fbbf24"
          strokeWidth="2.5"
        />
        <path
          d="M78 108 L242 108 L248 162 L214 180 L106 180 L72 162 Z"
          fill="#1e293b"
        />
        {/* Smooth flat bolt-on cutting blade */}
        <rect x="64" y="180" width="192" height="14" rx="2" fill="#cbd5e1" stroke="#475569" strokeWidth="2" />
        <line x1="82" y1="187" x2="238" y2="187" stroke="#64748b" strokeWidth="2" strokeDasharray="10 8" />
        {/* Side drainage slots */}
        <rect x="96" y="122" width="128" height="7" rx="3" fill="#334155" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 320 240" className="w-full h-full bg-[#0b1017]" aria-hidden="true">
      <defs>
        <radialGradient id="bgStd" cx="50%" cy="46%" r="56%">
          <stop offset="0%" stopColor="#1f2937" />
          <stop offset="100%" stopColor="#090d14" />
        </radialGradient>
      </defs>
      <rect width="320" height="240" fill="url(#bgStd)" />
      <ellipse cx="160" cy="202" rx="95" ry="13" fill="#000000" opacity="0.55" />
      {/* Bracket lugs */}
      <path d="M120 50 L144 50 L148 88 L116 88 Z" fill="#475569" stroke="#94a3b8" strokeWidth="2" />
      <path d="M176 50 L200 50 L204 88 L172 88 Z" fill="#475569" stroke="#94a3b8" strokeWidth="2" />
      <circle cx="132" cy="64" r="5.5" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
      <circle cx="188" cy="64" r="5.5" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
      {/* Curved GP bucket shell */}
      <path
        d="M96 88 L224 88 L242 158 C242 182 214 194 160 194 C106 194 78 182 78 158 Z"
        fill="#f59e0b"
        stroke="#fcd34d"
        strokeWidth="2.5"
      />
      <path
        d="M110 100 L210 100 L224 152 C224 170 202 180 160 180 C118 180 96 170 96 152 Z"
        fill="#1e293b"
      />
      {/* Heavy lip + 5 forged teeth */}
      <rect x="86" y="178" width="148" height="12" rx="2" fill="#475569" />
      {[96, 126, 156, 186, 216].map((tx) => (
        <polygon
          key={tx}
          points={`${tx - 6},188 ${tx + 6},188 ${tx + 2},208 ${tx - 4},208`}
          fill="#cbd5e1"
          stroke="#334155"
          strokeWidth="1.5"
        />
      ))}
    </svg>
  );
};

export const EquipmentShopModal: React.FC<EquipmentShopModalProps> = ({
  telemetry,
  initialTab = 'bbm_parts',
  onBuyFuel,
  onBuyEmergencyFuel,
  onBuySparepart,
  onBuyUpgrade,
  onSelectOrBuyBucket,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<ShopTabId>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const missingFuelLiters = Math.max(0, telemetry.fuelCapacityLiters - telemetry.fuelLiters);
  const partialLiters = Math.min(missingFuelLiters, telemetry.fuelCapacityLiters * 0.35);
  const partialCost = missingFuelLiters > 0.4 ? Math.max(1000, Math.round(partialLiters * DIESEL_PRICE_PER_LITER_RP)) : 0;
  const fullCost = missingFuelLiters > 0.4 ? Math.max(1000, Math.round(missingFuelLiters * DIESEL_PRICE_PER_LITER_RP)) : 0;

  const canClaimEmergencyFuel =
    telemetry.fuelPct <= 6 && telemetry.moneyRp < partialCost;

  const sparepartPhotoById: Record<'teeth' | 'hydraulic' | 'engine', string> = {
    teeth: SHOP_PHOTO_TEETH,
    hydraulic: SHOP_PHOTO_HYDRAULIC,
    engine: SHOP_PHOTO_ENGINE,
  };

  const upgradePhotoByKey: Record<UpgradeKey, { src: string; alt: string }> = {
    engineLevel: { src: SHOP_PHOTO_ENGINE, alt: 'Upgrade Mesin Turbo Diesel Alat Berat' },
    hydraulicLevel: { src: SHOP_PHOTO_HYDRAULIC, alt: 'Upgrade Pompa & Selang Hidrolik' },
    bucketLevel: { src: SHOP_PHOTO_ROCK_BUCKET, alt: 'Upgrade Kapasitas Sekop Tambang' },
    tankLevel: { src: SHOP_PHOTO_SOLAR, alt: 'Upgrade Tangki Solar & Bak Dump Truck' },
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-6 bg-black/70"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-[#0d1117] border border-white/15 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10 bg-slate-900/70">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-amber-400" />
              Toko &amp; Bengkel Alat Berat EX-320
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Isi bahan bakar solar, ganti jenis sekop, servis suku cadang aus, dan tingkatkan kualitas mesin.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-[10px] text-slate-400">Saldo Kas Proyek</div>
              <div className="font-mono-num text-base font-bold text-emerald-400 whitespace-nowrap">
                {formatRupiah(telemetry.moneyRp)}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Tutup Toko"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Status Summary Strip + Shop Tabs */}
        <div className="px-5 py-3 border-b border-white/10 bg-slate-900/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono-num">
            <div>
              <span className="text-slate-400">Solar: </span>
              <span
                className={`font-bold ${
                  telemetry.fuelPct <= 15
                    ? 'text-rose-400'
                    : telemetry.fuelPct <= 35
                      ? 'text-amber-300'
                      : 'text-slate-100'
                }`}
              >
                {telemetry.fuelLiters.toFixed(0)}/{telemetry.fuelCapacityLiters} L ({telemetry.fuelPct}%)
              </span>
            </div>
            <span className="text-slate-600">·</span>
            <div>
              <span className="text-slate-400">Kondisi: </span>
              <span
                className={`font-bold ${
                  telemetry.conditionPct < 45
                    ? 'text-rose-400'
                    : telemetry.conditionPct < 75
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                }`}
              >
                {telemetry.conditionPct}%
              </span>
            </div>
            <span className="text-slate-600">·</span>
            <div>
              <span className="text-slate-400">Sekop: </span>
              <span className="font-bold text-amber-300">
                {BUCKET_TYPES[telemetry.equippedBucketType].shortName}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
            <button
              type="button"
              onClick={() => setActiveTab('bbm_parts')}
              className={`min-h-[36px] px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'bbm_parts'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Fuel className="w-3.5 h-3.5" />
              BBM &amp; Suku Cadang
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('sekop')}
              className={`min-h-[36px] px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'sekop'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Pickaxe className="w-3.5 h-3.5" />
              Jenis Sekop
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mesin')}
              className={`min-h-[36px] px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'mesin'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              Kualitas Mesin
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto p-4 sm:p-5 space-y-5">
          {activeTab === 'bbm_parts' ? (
            <>
              {/* Solar Fuel Station with Product Photo */}
              <section className="rounded-lg border border-white/10 bg-slate-900/75 p-4">
                <div className="flex flex-col sm:flex-row gap-4 items-stretch">
                  <div className="w-full sm:w-48 shrink-0 aspect-[4/3] rounded-lg overflow-hidden border border-white/10 bg-slate-950">
                    <img
                      src={SHOP_PHOTO_SOLAR}
                      alt="Drum dan Nozzle Solar Industri Alat Berat"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Fuel className="w-4 h-4 text-amber-400" />
                          <h3 className="font-display text-sm font-bold text-white">
                            Bahan Bakar Solar Industri (Biosolar B35)
                          </h3>
                        </div>
                        <span className="font-mono-num text-xs text-slate-400">
                          Tarif: {formatRupiah(DIESEL_PRICE_PER_LITER_RP)} / liter
                        </span>
                      </div>

                      <div className="mt-3 h-2.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            telemetry.fuelPct <= 15
                              ? 'bg-rose-500'
                              : telemetry.fuelPct <= 35
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${telemetry.fuelPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="text-xs text-slate-300">
                        Sisa tangki:{' '}
                        <span className="font-mono-num font-bold text-white">
                          {telemetry.fuelLiters.toFixed(1)} / {telemetry.fuelCapacityLiters} L
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canClaimEmergencyFuel && (
                          <button
                            type="button"
                            onClick={onBuyEmergencyFuel}
                            className="min-h-[40px] px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold whitespace-nowrap cursor-pointer"
                          >
                            BBM Darurat Gratis (+25%)
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={missingFuelLiters <= 0.4 || telemetry.moneyRp < partialCost}
                          onClick={() => onBuyFuel('partial')}
                          className="min-h-[40px] px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-slate-100 border border-white/15 text-xs font-semibold whitespace-nowrap cursor-pointer font-mono-num"
                        >
                          {missingFuelLiters <= 0.4
                            ? 'Tangki Penuh'
                            : `Isi +${partialLiters.toFixed(0)} L · ${formatRupiah(partialCost)}`}
                        </button>

                        <button
                          type="button"
                          disabled={missingFuelLiters <= 0.4 || telemetry.moneyRp < fullCost}
                          onClick={() => onBuyFuel('full')}
                          className="min-h-[40px] px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 text-xs font-bold whitespace-nowrap cursor-pointer font-mono-num"
                        >
                          {missingFuelLiters <= 0.4
                            ? 'Penuh'
                            : `Isi Penuh (+${missingFuelLiters.toFixed(0)} L) · ${formatRupiah(fullCost)}`}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Component Health Bars */}
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-amber-400" />
                  <h3 className="font-display text-sm font-bold text-white">
                    Suku Cadang &amp; Perawatan Komponen
                  </h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-lg border border-white/10 bg-slate-900/70 p-3">
                    <div className="flex justify-between text-slate-300">
                      <span>Kuku &amp; Gigi Bucket</span>
                      <span className="font-mono-num font-bold text-white">{telemetry.teethWearPct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${telemetry.teethWearPct < 45 ? 'bg-rose-500' : 'bg-amber-400'}`}
                        style={{ width: `${telemetry.teethWearPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-slate-900/70 p-3">
                    <div className="flex justify-between text-slate-300">
                      <span>Selang &amp; Pompa Hidrolik</span>
                      <span className="font-mono-num font-bold text-white">{telemetry.hydraulicWearPct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${telemetry.hydraulicWearPct < 45 ? 'bg-rose-500' : 'bg-sky-400'}`}
                        style={{ width: `${telemetry.hydraulicWearPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-slate-900/70 p-3">
                    <div className="flex justify-between text-slate-300">
                      <span>Filter Solar &amp; Oli Mesin</span>
                      <span className="font-mono-num font-bold text-white">{telemetry.engineWearPct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${telemetry.engineWearPct < 45 ? 'bg-rose-500' : 'bg-emerald-400'}`}
                        style={{ width: `${telemetry.engineWearPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {SPAREPART_SHOP_ITEMS.map((item) => {
                    const isPrime =
                      (item.id === 'teeth' && telemetry.teethWearPct >= 99) ||
                      (item.id === 'hydraulic' && telemetry.hydraulicWearPct >= 99) ||
                      (item.id === 'engine' && telemetry.engineWearPct >= 99) ||
                      (item.id === 'full_overhaul' &&
                        telemetry.teethWearPct >= 99 &&
                        telemetry.hydraulicWearPct >= 99 &&
                        telemetry.engineWearPct >= 99);
                    const disabled = isPrime || telemetry.moneyRp < item.costRp;

                    return (
                      <div
                        key={item.id}
                        className="rounded-lg border border-white/10 bg-slate-900/80 overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          <div className="w-full aspect-[4/3] max-h-44 overflow-hidden bg-slate-950 border-b border-white/10">
                            {item.id === 'full_overhaul' ? (
                              <div className="w-full h-full grid grid-cols-3 gap-0.5 bg-slate-950">
                                <img
                                  src={SHOP_PHOTO_TEETH}
                                  alt="Kuku Bucket Baja"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                                <img
                                  src={SHOP_PHOTO_HYDRAULIC}
                                  alt="Selang & Pompa Hidrolik"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                                <img
                                  src={SHOP_PHOTO_ENGINE}
                                  alt="Mesin & Filter Diesel"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            ) : (
                              <img
                                src={sparepartPhotoById[item.id]}
                                alt={item.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            )}
                          </div>

                          <div className="p-3.5 pb-2">
                            <h4 className="font-display text-sm font-bold text-slate-100">
                              {item.title}
                            </h4>
                            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                              {item.subtitle}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-t border-white/10 bg-slate-950/35">
                          <span className="font-mono-num text-sm font-bold text-amber-300">
                            {formatRupiah(item.costRp)}
                          </span>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => onBuySparepart(item.id)}
                            className="min-h-[38px] px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-slate-100 border border-white/15 text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            {isPrime ? 'Kondisi 100%' : 'Servis Sekarang'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          ) : activeTab === 'sekop' ? (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Pickaxe className="w-4 h-4 text-amber-400" />
                <h3 className="font-display text-sm font-bold text-white">
                  Pilihan Sekop / Bucket Ekskavator
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {BUCKET_ORDER.map((id) => {
                  const spec = BUCKET_TYPES[id];
                  const unlocked = telemetry.unlockedBucketTypes.includes(id);
                  const equipped = telemetry.equippedBucketType === id;
                  const canAfford = telemetry.moneyRp >= spec.priceRp;

                  return (
                    <div
                      key={id}
                      className={`rounded-lg border overflow-hidden flex flex-col justify-between ${
                        equipped
                          ? 'bg-amber-500/10 border-amber-500/60'
                          : 'bg-slate-900/85 border-white/10'
                      }`}
                    >
                      <div>
                        <div className="w-full aspect-[4/3] max-h-48 overflow-hidden bg-slate-950 border-b border-white/10">
                          {id === 'rock_heavy' ? (
                            <img
                              src={SHOP_PHOTO_ROCK_BUCKET}
                              alt={spec.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : id === 'log_grapple' ? (
                            <img
                              src={SHOP_PHOTO_LOG_GRAPPLE}
                              alt={spec.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <BucketIllustration variant={id} />
                          )}
                        </div>

                        <div className="p-4 pb-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="font-display text-sm font-bold text-white">
                                {spec.name}
                              </h4>
                              <div className="font-mono-num text-[11px] text-amber-300 mt-0.5">
                                Lebar {spec.widthLabel} · {spec.teethLabel}
                              </div>
                            </div>
                            {equipped && (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400 whitespace-nowrap">
                                <Check className="w-3.5 h-3.5" />
                                Terpasang
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                            {spec.description}
                          </p>

                          <div className="mt-3 grid grid-cols-2 gap-2 rounded bg-slate-950/70 border border-white/5 px-3 py-2 text-[11px] font-mono-num">
                            {id === 'log_grapple' ? (
                              <>
                                <div>
                                  <span className="text-slate-400">Fungsi: </span>
                                  <span className="text-slate-100 font-semibold">Angkat Kayu</span>
                                </div>
                                <div>
                                  <span className="text-slate-400">Kontrol: </span>
                                  <span className="text-emerald-400 font-semibold">Spasi / Tombol</span>
                                </div>
                              </>
                            ) : (
                              <>
                                <div>
                                  <span className="text-slate-400">Kapasitas: </span>
                                  <span className="text-slate-100 font-semibold">
                                    {Math.round(spec.capacityMult * 100)}%
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-400">Daya Potong: </span>
                                  <span className="text-emerald-400 font-semibold">
                                    {Math.round(spec.cutPowerMult * 100)}%
                                  </span>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="px-4 py-3 border-t border-white/10 bg-slate-950/35 flex items-center justify-between gap-2">
                        <span className="font-mono-num text-sm font-bold text-amber-300">
                          {unlocked ? 'Sudah Dimiliki' : formatRupiah(spec.priceRp)}
                        </span>

                        {equipped ? (
                          <button
                            type="button"
                            disabled
                            className="min-h-[38px] px-3.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-bold whitespace-nowrap cursor-default"
                          >
                            Sedang Dipakai
                          </button>
                        ) : unlocked ? (
                          <button
                            type="button"
                            onClick={() => onSelectOrBuyBucket(id)}
                            className="min-h-[38px] px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-white/15 text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Pasang Sekop
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => onSelectOrBuyBucket(id)}
                            className="min-h-[38px] px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 text-xs font-bold whitespace-nowrap cursor-pointer font-mono-num"
                          >
                            Beli &amp; Pasang
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-amber-400" />
                <h3 className="font-display text-sm font-bold text-white">
                  Peningkatan Kualitas Mesin &amp; Performa Alat Berat
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {UPGRADE_ORDER.map((key) => {
                  const spec = UPGRADE_SPECS[key];
                  const curLv = telemetry.upgrades[key];
                  const curTier = spec.tiers[curLv - 1];
                  const nextTier = curLv < 4 ? spec.tiers[curLv] : null;
                  const canAfford = nextTier ? telemetry.moneyRp >= nextTier.costRp : false;
                  const photo = upgradePhotoByKey[key];

                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-white/10 bg-slate-900/85 overflow-hidden flex flex-col justify-between"
                    >
                      <div>
                        <div className="w-full aspect-[4/3] max-h-44 overflow-hidden bg-slate-950 border-b border-white/10">
                          <img
                            src={photo.src}
                            alt={photo.alt}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>

                        <div className="p-4 pb-3">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="font-display text-sm font-bold text-white">
                              {spec.title}
                            </h4>
                            <span className="font-mono-num text-xs font-bold text-amber-400">
                              Lv {curLv}/4
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                            {spec.subtitle}
                          </p>

                          <div className="mt-3 rounded bg-slate-950/70 border border-white/5 px-3 py-2 space-y-1 text-xs">
                            <div className="text-slate-300">
                              Terpasang:{' '}
                              <span className="font-semibold text-white">{curTier.name}</span>
                            </div>
                            <div className="font-mono-num text-[11px] text-emerald-400">
                              {curTier.specLabel}
                            </div>
                          </div>
                        </div>
                      </div>

                      {nextTier ? (
                        <div className="px-4 py-3 border-t border-white/10 bg-slate-950/35 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] text-slate-300 truncate">
                              Berikutnya: {nextTier.name}
                            </div>
                            <div className="font-mono-num text-[11px] text-amber-300">
                              {nextTier.specLabel}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => onBuyUpgrade(key)}
                            className="min-h-[40px] px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer font-mono-num"
                          >
                            {formatRupiah(nextTier.costRp)}
                          </button>
                        </div>
                      ) : (
                        <div className="px-4 py-3 border-t border-white/10 bg-slate-950/35 text-xs font-semibold text-emerald-400">
                          Kualitas Maksimal (Lv 4/4)
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
