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
              {/* Solar Fuel Station */}
              <section className="rounded-lg border border-white/10 bg-slate-900/75 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Fuel className="w-4 h-4 text-amber-400" />
                    <h3 className="font-display text-sm font-bold text-white">
                      Pengisian Bahan Bakar Solar Industri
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
                        className="rounded-lg border border-white/10 bg-slate-900/80 p-3.5 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <h4 className="font-display text-sm font-bold text-slate-100">
                            {item.title}
                          </h4>
                          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                            {item.subtitle}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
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
                      className={`rounded-lg border p-4 flex flex-col justify-between gap-3 ${
                        equipped
                          ? 'bg-amber-500/10 border-amber-500/60'
                          : 'bg-slate-900/85 border-white/10'
                      }`}
                    >
                      <div>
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

                      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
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

                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-white/10 bg-slate-900/85 p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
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

                      {nextTier ? (
                        <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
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
                        <div className="pt-2 border-t border-white/10 text-xs font-semibold text-emerald-400">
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
