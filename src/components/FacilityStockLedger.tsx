import { Package } from 'lucide-react';
import { buildDefaultFacilityStock } from '../engine/clinicalSafety';
import type { FacilityStockState, FacilityStockStatus, OxygenStatus } from '../engine/types';

interface FacilityStockLedgerProps {
  facilityId: string;
  oxygenStatus: OxygenStatus;
  stockState?: FacilityStockState;
  onUpdateItemStatus: (facilityId: string, itemId: string, status: FacilityStockStatus) => void;
  onUpdateO2Hours: (facilityId: string, hours: string) => void;
}

const STATUS_OPTIONS: { value: FacilityStockStatus; label: string }[] = [
  { value: 'ADEQUATE', label: 'Adequate' },
  { value: 'LOW', label: 'Low' },
  { value: 'CRITICAL_OUT', label: 'Critical / Out' },
];

export function FacilityStockLedger({
  facilityId,
  oxygenStatus,
  stockState,
  onUpdateItemStatus,
  onUpdateO2Hours,
}: FacilityStockLedgerProps) {
  const defaults = buildDefaultFacilityStock(oxygenStatus);
  const items = defaults.map((def) => ({
    ...def,
    status: stockState?.items?.[def.id] ?? def.status,
  }));

  const criticalCount = items.filter((i) => i.status === 'CRITICAL_OUT').length;
  const lowCount = items.filter((i) => i.status === 'LOW').length;

  return (
    <section className="border border-[#E8EDF2] rounded-md p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Package className="w-4 h-4 text-[#0F3D5E]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Essential ICU Drug &amp; Oxygen Stock Ledger
          </h3>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#5B6B7F]">
          {criticalCount > 0 ? (
            <span className="text-[#B91C1C] font-semibold">{criticalCount} critical</span>
          ) : (
            <span className="text-[#15803D]">0 critical</span>
          )}
          {' · '}
          {lowCount > 0 ? (
            <span className="text-[#B45309] font-semibold">{lowCount} low</span>
          ) : (
            <span>0 low</span>
          )}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3 py-2 text-xs">
        <label htmlFor={`o2-hours-${facilityId}`} className="font-medium text-[#334155]">
          Estimated Liquid / Manifold O2 Reserve (hours)
        </label>
        <input
          id={`o2-hours-${facilityId}`}
          type="number"
          min="0"
          step="1"
          placeholder="e.g., 18"
          value={stockState?.o2_reserve_hours ?? ''}
          onChange={(e) => onUpdateO2Hours(facilityId, e.target.value)}
          className="w-24 px-2 py-1 font-mono text-xs text-right bg-white border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0F3D5E]"
        />
      </div>

      <div className="divide-y divide-[#EEF2F6] border border-[#E8EDF2] rounded-md overflow-hidden">
        {items.map((item) => {
          const selectTone =
            item.status === 'CRITICAL_OUT'
              ? 'text-[#B91C1C] font-semibold border-[#FCA5A5] bg-[#FEF2F2]'
              : item.status === 'LOW'
                ? 'text-[#B45309] font-semibold border-[#FDE68A] bg-[#FFFBEB]'
                : 'text-[#15803D] font-medium border-[#CBD5E1] bg-white';
          return (
            <div
              key={item.id}
              className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
            >
              <div className="min-w-0">
                <div className="font-medium text-[#0F172A] truncate">{item.label}</div>
                <div className="font-mono text-[10px] text-[#5B6B7F]">{item.category}</div>
              </div>
              <select
                aria-label={`${item.label} stock status for ${facilityId}`}
                value={item.status}
                onChange={(e) =>
                  onUpdateItemStatus(
                    facilityId,
                    item.id,
                    e.target.value as FacilityStockStatus
                  )
                }
                className={`px-2 py-1 text-[11px] border rounded focus:outline-none cursor-pointer shrink-0 ${selectTone}`}
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-[#5B6B7F]">
        Site-level readiness tracker saved locally. Escalate any CRITICAL / LOW item via District Drug Store or Hub replenishment protocol.
      </p>
    </section>
  );
}
