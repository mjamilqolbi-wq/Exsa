import React from 'react';
import { CheckCircle2, Hammer, Mountain, Pickaxe, X } from 'lucide-react';
import { WORK_CONTRACTS, WorkContract, formatRupiah } from '../types/simulator';

interface ContractBoardModalProps {
  activeContractId: string;
  contractCompleted: boolean;
  contractsCompletedCount: number;
  onSelectContract: (contractId: string) => void;
  onClaimReward: () => void;
  onClose: () => void;
}

export const ContractBoardModal: React.FC<ContractBoardModalProps> = ({
  activeContractId,
  contractCompleted,
  contractsCompletedCount,
  onSelectContract,
  onClaimReward,
  onClose,
}) => {
  const proyekList = WORK_CONTRACTS.filter((c) => c.category === 'proyek');
  const tambangList = WORK_CONTRACTS.filter((c) => c.category === 'tambang');

  const renderCard = (contract: WorkContract) => {
    const isActive = contract.id === activeContractId;
    return (
      <div
        key={contract.id}
        className={`rounded-lg border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
          isActive
            ? 'bg-amber-500/10 border-amber-500/50'
            : 'bg-slate-900/90 border-white/10 hover:border-white/25'
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-medium text-slate-400">
                {contract.locationLabel}
              </div>
              <h3 className="font-display text-sm font-bold text-slate-100 mt-0.5">
                {contract.title}
              </h3>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[10px] text-slate-400">Upah Kontrak</div>
              <div className="font-mono-num text-sm font-bold text-emerald-400 whitespace-nowrap">
                {formatRupiah(contract.rewardRp)}
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-400 mt-2 leading-relaxed">{contract.description}</p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
          <span className="font-mono-num text-[11px] text-slate-300">
            Target: {contract.targetLabel} ({contract.targetAmount} {contract.unit})
          </span>

          {isActive && contractCompleted ? (
            <button
              type="button"
              onClick={() => {
                onClaimReward();
              }}
              className="min-h-[38px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Klaim Upah
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onSelectContract(contract.id);
                onClose();
              }}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isActive
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-white/10'
              }`}
            >
              {isActive ? 'Sedang Dikerjakan' : 'Ambil Tugas'}
            </button>
          )}
        </div>
      </div>
    );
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
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-slate-900/60">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Hammer className="w-4 h-4 text-amber-400" />
              Kontrak Tugas Proyek &amp; Tambang Emas
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Pilih pekerjaan di area proyek atau tambang emas bukit timur · Kontrak selesai:{' '}
              <span className="font-mono-num text-slate-200 font-semibold">
                {contractsCompletedCount}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Tutup Daftar Tugas"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* Proyek Sipil Kuari */}
          <section>
            <div className="flex items-center gap-2 mb-2.5">
              <Pickaxe className="w-4 h-4 text-amber-400" />
              <h3 className="font-display text-sm font-bold text-amber-300 uppercase tracking-wide">
                Tugas Proyek Sipil &amp; Kuari (Zona A – E)
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {proyekList.map(renderCard)}
            </div>
          </section>

          {/* Tambang Emas */}
          <section>
            <div className="flex items-center gap-2 mb-2.5">
              <Mountain className="w-4 h-4 text-yellow-400" />
              <h3 className="font-display text-sm font-bold text-yellow-300 uppercase tracking-wide">
                Tugas Tambang Emas Bukit Timur
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {tambangList.map(renderCard)}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
