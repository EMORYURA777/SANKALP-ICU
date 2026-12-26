import { useEffect } from 'react';
import { X, Wind, Users, AlertTriangle, ArrowRight, Activity } from 'lucide-react';
import type {
  FacilityStockState,
  FacilityStockStatus,
  FacilitySummary,
  PatientAssessment,
  TransferRecommendation,
} from '../engine/types';
import {
  formatReportAge,
  oxygenStatusLabel,
  oxygenTextClass,
  riskTierTextClass,
} from './formatters';
import { FacilityStockLedger } from './FacilityStockLedger';

interface FacilityResourceDrawerProps {
  facility: FacilitySummary | null;
  patients: PatientAssessment[];
  transfers: TransferRecommendation[];
  stockState?: FacilityStockState;
  onUpdateStockItem: (facilityId: string, itemId: string, status: FacilityStockStatus) => void;
  onUpdateO2Hours: (facilityId: string, hours: string) => void;
  onClose: () => void;
  onSelectPatient: (patient: PatientAssessment) => void;
  onOpenFacilityInQueue: (facilityId: string) => void;
}

export function FacilityResourceDrawer({
  facility,
  patients,
  transfers,
  stockState,
  onUpdateStockItem,
  onUpdateO2Hours,
  onClose,
  onSelectPatient,
  onOpenFacilityInQueue,
}: FacilityResourceDrawerProps) {
  useEffect(() => {
    if (!facility) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [facility, onClose]);

  if (!facility) return null;

  const facilityPatients = patients.filter((p) => p.facility_id === facility.facility_id);
  const outgoingTransfers = transfers.filter((t) => t.source_facility_id === facility.facility_id);
  const incomingTransfers = transfers.filter((t) => t.target_hub_id === facility.facility_id);
  const ventInUse = Math.max(0, facility.ventilator_total - facility.ventilator_avail);
  const ventUtilPct =
    facility.ventilator_total > 0
      ? Math.round((ventInUse / facility.ventilator_total) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/40"
      role="dialog"
      aria-modal="true"
      aria-label={`Facility Capacity Drawer for ${facility.facility_name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-[#DDE3EA] flex flex-col">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-[#E8EDF2] px-6 py-4 flex items-start justify-between gap-4 z-10">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="font-mono text-base font-bold text-[#0F172A]">
                {facility.facility_id}
              </h2>
              <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
              <span className="text-xs font-semibold text-[#0F3D5E]">
                {facility.tier === 'MC' ? 'Medical College Hub' : `${facility.tier} Spoke`}
              </span>
              {facility.stale_flag && (
                <span className="text-[11px] font-mono font-semibold text-[#B45309]">
                  Stale ({formatReportAge(facility.minutes_since_last_report)})
                </span>
              )}
            </div>
            <p className="text-sm text-[#334155] font-medium mt-0.5 truncate">
              {facility.facility_name}
            </p>
            <p className="text-xs text-[#5B6B7F] mt-0.5">
              District: {facility.district} · Last report {formatReportAge(facility.minutes_since_last_report)}
              {facility.distance_to_hub_km !== null ? ` · ${facility.distance_to_hub_km} km from hub` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close facility drawer"
            className="p-2 text-[#475569] hover:text-[#0F172A] hover:bg-[#F0F3F6] rounded-md cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Resource Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="border border-[#DDE3EA] rounded-md p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-[#5B6B7F]">
                <Activity className="w-3.5 h-3.5 text-[#0F3D5E]" aria-hidden="true" />
                <span>ICU Occupancy</span>
              </div>
              <div className="font-mono text-lg font-bold text-[#0F172A] tabular-nums mt-1">
                {facility.active_icu_beds}/{facility.total_icu_beds}
              </div>
              <div className="text-[11px] text-[#5B6B7F] mt-0.5 tabular-nums">
                {facility.occupancy_pct}% full · {facility.available_icu_beds} open
              </div>
            </div>

            <div className="border border-[#DDE3EA] rounded-md p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-[#5B6B7F]">
                <Wind className="w-3.5 h-3.5 text-[#0F3D5E]" aria-hidden="true" />
                <span>Oxygen Status</span>
              </div>
              <div className={`text-sm font-semibold mt-1.5 ${oxygenTextClass(facility.oxygen_status)}`}>
                {oxygenStatusLabel(facility.oxygen_status)}
              </div>
              <div className="text-[11px] text-[#5B6B7F] mt-1">
                {facility.oxygen_status === 'NORMAL'
                  ? 'Manifold pressure stable'
                  : 'Staging / replenishment advised'}
              </div>
            </div>

            <div className="border border-[#DDE3EA] rounded-md p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-[#5B6B7F]">
                <Users className="w-3.5 h-3.5 text-[#0F3D5E]" aria-hidden="true" />
                <span>Nurse Ratio</span>
              </div>
              <div
                className={`font-mono text-lg font-bold tabular-nums mt-1 ${
                  facility.staffing_strain_flag ? 'text-[#B91C1C]' : 'text-[#15803D]'
                }`}
              >
                1:{facility.nurse_to_patient_ratio.toFixed(1)}
              </div>
              <div className="text-[11px] text-[#5B6B7F] mt-0.5">
                Benchmark: 1:2.0 ICU
              </div>
            </div>
          </div>

          {/* Ventilator Breakdown */}
          <section className="border border-[#E8EDF2] rounded-md p-4">
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#5B6B7F]">
                Ventilator Fleet Utilization
              </h3>
              <span className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                {facility.ventilator_avail} free of {facility.ventilator_total} ({ventUtilPct}% in use)
              </span>
            </div>
            <div className="h-2.5 w-full bg-[#E2E8F0] rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${
                  facility.ventilator_avail === 0
                    ? 'bg-[#B91C1C]'
                    : ventUtilPct >= 80
                      ? 'bg-[#B45309]'
                      : 'bg-[#0F3D5E]'
                }`}
                style={{ width: `${Math.min(100, ventUtilPct)}%` }}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#475569] tabular-nums">
              <span>Bundle compliance: {facility.bundle_compliance_pct !== null ? `${facility.bundle_compliance_pct}%` : 'Undocumented'}</span>
              <span>Missing labs: {facility.missing_lab_rate_pct}%</span>
              <span>Med flags: {facility.medication_safety_alerts}</span>
            </div>
          </section>

          {/* Maintenance & Equipment Alerts */}
          {facility.maintenance_alerts.length > 0 && (
            <section className="bg-[#FFFBEB] border border-[#FDE68A] rounded-md p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E] mb-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Equipment &amp; Manifold Alerts ({facility.maintenance_alerts.length})</span>
              </div>
              <ul className="space-y-1 text-xs text-[#78350F] list-disc list-inside">
                {facility.maintenance_alerts.map((alert, i) => (
                  <li key={i}>{alert}</li>
                ))}
              </ul>
            </section>
          )}

          {/* Essential ICU Drug & Oxygen Stock Ledger */}
          <FacilityStockLedger
            facilityId={facility.facility_id}
            oxygenStatus={facility.oxygen_status}
            stockState={stockState}
            onUpdateItemStatus={onUpdateStockItem}
            onUpdateO2Hours={onUpdateO2Hours}
          />

          {/* Referral Links */}
          {(outgoingTransfers.length > 0 || incomingTransfers.length > 0) && (
            <section>
              <h3 className="text-sm font-semibold text-[#0F172A] mb-2">
                {facility.tier === 'MC'
                  ? `Incoming Spoke Referrals (${incomingTransfers.length})`
                  : `Outgoing Hub Referrals (${outgoingTransfers.length})`}
              </h3>
              <div className="divide-y divide-[#EEF2F6] border border-[#E8EDF2] rounded-md">
                {(facility.tier === 'MC' ? incomingTransfers : outgoingTransfers).map((t) => (
                  <div key={t.id} className="px-4 py-2.5 text-xs flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className={`font-mono font-semibold mr-2 ${t.priority === 'IMMEDIATE' ? 'text-[#B91C1C]' : 'text-[#B45309]'}`}>
                        {t.priority}
                      </span>
                      <span className="font-mono font-semibold text-[#0F172A]">{t.bed_token}</span>
                      <span className="text-[#5B6B7F] ml-1.5">
                        {facility.tier === 'MC' ? `from ${t.source_facility_id}` : `to ${t.target_hub_id ?? 'Hub'}`}
                      </span>
                    </div>
                    <span className="font-mono text-[#475569] tabular-nums shrink-0">
                      Risk {t.composite_risk_score}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Admitted Monitored Beds */}
          <section>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Monitored Bed Tokens ({facilityPatients.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFacilityInQueue(facility.facility_id);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F3D5E] hover:underline cursor-pointer"
              >
                <span>View in Escalation Queue</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {facilityPatients.length === 0 ? (
              <p className="text-xs text-[#5B6B7F] italic border border-[#E8EDF2] rounded-md px-4 py-3">
                No pseudonymized patient bed feeds currently attached to this facility.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF2F6] border border-[#E8EDF2] rounded-md">
                {facilityPatients.map((pt) => (
                  <button
                    key={pt.bed_token}
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectPatient(pt);
                    }}
                    className="w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[#0F172A]">
                          {pt.bed_token}
                        </span>
                        <span className={`text-[11px] ${riskTierTextClass(pt.risk_tier)}`}>
                          {pt.risk_tier}
                        </span>
                        {pt.spo2_scale_2 && (
                          <span className="text-[10px] font-mono text-[#0369A1]">Scale 2</span>
                        )}
                      </div>
                      <p className="text-xs text-[#5B6B7F] truncate mt-0.5">{pt.primary_syndrome}</p>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums shrink-0">
                      <div className="font-semibold text-[#0F172A]">{pt.composite_risk_score}</div>
                      <div className="text-[10px] text-[#5B6B7F]">NEWS2 {pt.news2_score}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
