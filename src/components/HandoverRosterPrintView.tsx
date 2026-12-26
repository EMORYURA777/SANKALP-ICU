import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import type { PatientAssessment } from '../engine/types';

interface HandoverRosterPrintViewProps {
  datasetLabel: string;
  facilityFilterLabel: string;
  patients: PatientAssessment[];
  onClose: () => void;
}

export function HandoverRosterPrintView({
  datasetLabel,
  facilityFilterLabel,
  patients,
  onClose,
}: HandoverRosterPrintViewProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const cleanup = () => document.body.classList.remove('printing-roster');
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('afterprint', cleanup);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, [onClose]);

  const handlePrint = () => {
    document.body.classList.add('printing-roster');
    requestAnimationFrame(() => {
      window.print();
      window.setTimeout(() => {
        document.body.classList.remove('printing-roster');
      }, 1500);
    });
  };

  const generatedStamp = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const criticalCount = patients.filter((p) => p.risk_tier === 'CRITICAL').length;
  const highCount = patients.filter((p) => p.risk_tier === 'HIGH').length;
  const scopeCount = patients.filter((p) => p.scope_warnings.length > 0).length;
  const tdmCount = patients.filter(
    (p) => p.tdm_tracker.status === 'URGENT_AKI_TDM' || p.tdm_tracker.status === 'DUE_TROUGH'
  ).length;

  const content = (
    <div
      id="roster-print-root"
      className="fixed inset-0 z-50 bg-[#0F172A]/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Multi-Bed Ward Handover Roster Sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white text-[#0F172A] w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-lg border border-[#DDE3EA] shadow-xl">
        {/* Screen-only toolbar */}
        <div className="roster-modal-chrome sticky top-0 z-10 bg-white border-b border-[#DDE3EA] px-5 py-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-[#0F172A]">
              Multi-Bed Ward Handover Roster Preview
            </h2>
            <p className="text-xs text-[#5B6B7F]">
              {facilityFilterLabel} · {patients.length} pseudonymized beds · Zero raw PII or automated drug doses
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F3D5E] rounded-md hover:bg-[#0B2E47] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print Roster Sheet</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close handover roster preview"
              className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-[#F0F3F6] rounded-md cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Sheet Body */}
        <div className="p-6 space-y-4">
          <div className="border-b-2 border-[#0F3D5E] pb-3 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#0F3D5E] font-semibold">
                SANKALP-ICU · Multi-Bed Shift Handover Roster
              </div>
              <h1 className="text-lg font-bold mt-1">{datasetLabel}</h1>
              <div className="text-xs text-[#475569]">
                Scope: {facilityFilterLabel} · Generated {generatedStamp} · Sorted CRITICAL → LOW
              </div>
            </div>
            <div className="flex flex-wrap gap-4 font-mono text-xs tabular-nums text-right">
              <div>
                <div className="font-bold text-[#B91C1C]">{criticalCount}</div>
                <div className="text-[10px] text-[#5B6B7F]">CRITICAL</div>
              </div>
              <div>
                <div className="font-bold text-[#B45309]">{highCount}</div>
                <div className="text-[10px] text-[#5B6B7F]">HIGH</div>
              </div>
              <div>
                <div className="font-bold text-[#0F3D5E]">{scopeCount}</div>
                <div className="text-[10px] text-[#5B6B7F]">PEWS/MEOWS</div>
              </div>
              <div>
                <div className="font-bold text-[#B45309]">{tdmCount}</div>
                <div className="text-[10px] text-[#5B6B7F]">TDM DUE</div>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px] border-collapse border border-[#DDE3EA]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#DDE3EA] text-left font-semibold text-[#334155]">
                  <th className="py-2 px-2 border-r border-[#E2E8F0] whitespace-nowrap">Bed / Site</th>
                  <th className="py-2 px-2 border-r border-[#E2E8F0] whitespace-nowrap">Tier / Risk</th>
                  <th className="py-2 px-2 border-r border-[#E2E8F0]">Syndrome &amp; Scope</th>
                  <th className="py-2 px-2 border-r border-[#E2E8F0] whitespace-nowrap">Scores</th>
                  <th className="py-2 px-2 border-r border-[#E2E8F0]">ABG / Acid-Base</th>
                  <th className="py-2 px-2 border-r border-[#E2E8F0] whitespace-nowrap">CrCl / Allergies</th>
                  <th className="py-2 px-2 border-r border-[#E2E8F0]">AMS / TDM / Gaps</th>
                  <th className="py-2 px-2 w-28 whitespace-nowrap">Sign-off</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE3EA]">
                {patients.map((pt) => {
                  const amsShort =
                    pt.ams_checkpoint.status === 'NO_ANTIMICROBIAL'
                      ? 'No abx'
                      : pt.ams_checkpoint.status.replace(/_/g, ' ');
                  const tdmShort =
                    pt.tdm_tracker.status === 'NOT_APPLICABLE'
                      ? ''
                      : pt.tdm_tracker.status === 'URGENT_AKI_TDM'
                        ? 'TDM: URGENT AKI'
                        : pt.tdm_tracker.status === 'DUE_TROUGH'
                          ? 'TDM: DUE TROUGH'
                          : 'TDM: BASELINE';
                  return (
                    <tr key={`${pt.facility_id}::${pt.bed_token}`} className="print-break-avoid align-top">
                      <td className="py-2 px-2 border-r border-[#E2E8F0] font-mono whitespace-nowrap">
                        <div className="font-bold text-[#0F172A]">{pt.bed_token}</div>
                        <div className="text-[10px] text-[#5B6B7F]">
                          {pt.facility_id} · {pt.facility_tier}
                        </div>
                      </td>
                      <td className="py-2 px-2 border-r border-[#E2E8F0] font-mono whitespace-nowrap">
                        <div
                          className={`font-bold ${
                            pt.risk_tier === 'CRITICAL'
                              ? 'text-[#B91C1C]'
                              : pt.risk_tier === 'HIGH'
                                ? 'text-[#B45309]'
                                : 'text-[#0F172A]'
                          }`}
                        >
                          {pt.risk_tier}
                        </div>
                        <div className="text-[10px] text-[#475569] tabular-nums">
                          Risk {pt.composite_risk_score}
                        </div>
                      </td>
                      <td className="py-2 px-2 border-r border-[#E2E8F0]">
                        <div className="font-medium text-[#0F172A]">{pt.primary_syndrome}</div>
                        <div className="text-[10px] text-[#5B6B7F]">
                          Vent: {pt.vent_mode}
                          {pt.vasopressor_mcg_kg_min ? ` · Vaso ${pt.vasopressor_mcg_kg_min}` : ''}
                        </div>
                        {pt.scope_warnings.map((w) => (
                          <div
                            key={w.scope}
                            className="text-[10px] font-mono font-semibold text-[#B45309] mt-0.5"
                          >
                            {w.scope === 'MATERNAL' ? '⚠ MEOWS REVIEW' : '⚠ PEWS REVIEW'}
                          </div>
                        ))}
                      </td>
                      <td className="py-2 px-2 border-r border-[#E2E8F0] font-mono tabular-nums whitespace-nowrap">
                        <div>N{pt.news2_score}{pt.spo2_scale_2 ? ' (S2)' : ''}</div>
                        <div>SOFA {pt.sofa_proxy_score}</div>
                        <div className="text-[10px] text-[#5B6B7F]">
                          q{pt.qsofa_score} · C{pt.confidence_score.toFixed(2)}
                        </div>
                      </td>
                      <td className="py-2 px-2 border-r border-[#E2E8F0]">
                        <div
                          className={`font-medium ${
                            pt.abg_interpretation.status === 'CRITICAL'
                              ? 'text-[#B91C1C]'
                              : pt.abg_interpretation.status === 'ABNORMAL'
                                ? 'text-[#B45309]'
                                : 'text-[#334155]'
                          }`}
                        >
                          {pt.abg_interpretation.acid_base_label}
                        </div>
                        <div className="font-mono text-[10px] text-[#5B6B7F] tabular-nums">
                          pH {pt.labs_snapshot.ph ?? '—'} · P/F {pt.labs_snapshot.pao2_fio2_ratio ?? '—'} · Lac{' '}
                          {pt.labs_snapshot.lactate_mmol_l ?? '—'}
                        </div>
                      </td>
                      <td className="py-2 px-2 border-r border-[#E2E8F0] font-mono text-[10px]">
                        <div
                          className={
                            pt.crcl.status === 'CRITICAL' || pt.crcl.status === 'SEVERE'
                              ? 'text-[#B91C1C] font-semibold'
                              : pt.crcl.crcl_ml_min === null
                                ? 'text-[#B45309]'
                                : 'text-[#0F172A]'
                          }
                        >
                          CrCl: {pt.crcl.crcl_ml_min !== null ? `${pt.crcl.crcl_ml_min}` : 'MISSING'}
                        </div>
                        <div className="text-[#475569] mt-0.5">
                          {pt.allergies.length > 0 ? pt.allergies.join(', ') : 'NKDA / Unlisted'}
                        </div>
                        {pt.allergy_conflicts.length > 0 && (
                          <div className="text-[#B91C1C] font-semibold">
                            {pt.allergy_conflicts.length} conflict
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 border-r border-[#E2E8F0] text-[10px] space-y-0.5">
                        <div className="font-mono text-[#334155]">{amsShort}</div>
                        {tdmShort && (
                          <div
                            className={`font-mono font-semibold ${
                              pt.tdm_tracker.status === 'URGENT_AKI_TDM'
                                ? 'text-[#B91C1C]'
                                : 'text-[#B45309]'
                            }`}
                          >
                            {tdmShort}
                          </div>
                        )}
                        {pt.bundle_gaps.length > 0 && (
                          <div className="text-[#78350F]">{pt.bundle_gaps[0]}</div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-[10px] text-[#64748B]">
                        <div className="h-6 border-b border-dashed border-[#94A3B8]" />
                        <div className="mt-1">Time: ______</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="print-break-avoid grid grid-cols-3 gap-6 pt-4 text-xs">
            {[
              'Outgoing Charge Nurse / Time',
              'Incoming Intensivist / Time',
              'Clinical Pharmacist Review / Time',
            ].map((label) => (
              <div key={label} className="space-y-3">
                <div className="border-b border-[#0F172A]/40 h-7" />
                <div className="text-[11px] text-[#5B6B7F]">{label}</div>
              </div>
            ))}
          </div>

          <p className="text-[10px] text-[#5B6B7F] border-t border-[#E2E8F0] pt-2">
            Governance notice: Pseudonymized handover sheet generated strictly for decision support and shift communication. Do not write raw patient names, Aadhaar, phone numbers, or MRN/UHID on exported sheets. Confirm all clinical orders directly at bedside.
          </p>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : null;
}
