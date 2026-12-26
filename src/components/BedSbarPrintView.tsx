import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Printer, ShieldCheck, X } from 'lucide-react';
import type { PatientAssessment, TransferRecommendation } from '../engine/types';

function fmtNum(val: number | null | undefined, suffix = ''): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'MISSING';
  return `${val}${suffix}`;
}

function fmtScore(score: number, maxAvailable: number): string {
  return `${score}/${maxAvailable}`;
}

interface BedSbarPrintViewProps {
  patient: PatientAssessment;
  transfer?: TransferRecommendation | null;
  pharmacistNote?: string;
  onClose: () => void;
}

export function BedSbarPrintView({
  patient,
  transfer,
  pharmacistNote,
  onClose,
}: BedSbarPrintViewProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const cleanup = () => document.body.classList.remove('printing-sbar');
    window.addEventListener('afterprint', cleanup);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, []);

  const handlePrint = () => {
    document.body.classList.add('printing-sbar');
    requestAnimationFrame(() => {
      window.print();
      window.setTimeout(() => {
        document.body.classList.remove('printing-sbar');
      }, 1500);
    });
  };

  const generatedStamp = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const v = patient.vitals_snapshot;
  const l = patient.labs_snapshot;
  const crclText =
    patient.crcl.crcl_ml_min !== null
      ? `${patient.crcl.crcl_ml_min} mL/min (${patient.crcl.status})`
      : `Withheld — missing ${patient.crcl.missing_inputs.join(', ')}`;

  const modalContent = (
    <div
      id="sbar-print-root"
      role="dialog"
      aria-modal="true"
      aria-label={`Printable SBAR handover packet for ${patient.bed_token}`}
      className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-start justify-center overflow-y-auto p-4 sm:p-6"
    >
      <div className="w-full max-w-4xl bg-white border border-border-hairline rounded-md shadow-xl overflow-hidden my-auto">
        {/* Screen-only toolbar */}
        <div className="sbar-modal-chrome px-5 py-3 bg-[#F8FAFC] border-b border-border-hairline flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              SBAR Handover &amp; Transfer Packet — {patient.bed_token}
            </h2>
            <p className="text-xs text-ink-muted">
              Pseudonymized single-bed briefing · Zero raw PII · Zero automated drug doses
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-command text-white rounded hover:bg-command-hover transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print SBAR Packet
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close SBAR packet"
              className="inline-flex items-center justify-center w-8 h-8 border border-border-hairline rounded bg-white text-ink-secondary hover:bg-[#F0F3F6] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable body */}
        <div className="p-6 sm:p-8 space-y-5 text-ink">
          {/* Header block */}
          <div className="border-b-2 border-[#0F3D5E] pb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-command font-semibold">
                SANKALP-ICU · Bedside SBAR Clinical Handover Packet
              </div>
              <h1 className="text-xl font-bold text-ink mt-1">
                {patient.facility_id} / {patient.bed_token}
              </h1>
              <div className="text-xs text-ink-secondary mt-0.5">
                {patient.facility_name} ({patient.facility_tier}) · Generated {generatedStamp}
              </div>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">Risk Tier</div>
              <div
                className={`text-lg font-bold ${
                  patient.risk_tier === 'CRITICAL'
                    ? 'text-[#B91C1C]'
                    : patient.risk_tier === 'HIGH'
                      ? 'text-[#B45309]'
                      : patient.risk_tier === 'MODERATE'
                        ? 'text-[#0369A1]'
                        : 'text-[#15803D]'
                }`}
              >
                {patient.risk_tier} ({patient.composite_risk_score}/100)
              </div>
              <div className="text-[11px] text-ink-muted">
                Window: {patient.escalation_window}
              </div>
            </div>
          </div>

          {/* Score summary strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 border border-border-hairline rounded p-3 bg-[#F8FAFC] font-mono tabular-nums">
            <div>
              <div className="text-[10px] uppercase text-ink-muted">
                NEWS2 ({patient.spo2_scale_2 ? 'Scale 2' : 'Scale 1'})
              </div>
              <div className="text-base font-semibold text-ink">
                {fmtScore(patient.news2_score, patient.news2_max_available)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-ink-muted">qSOFA</div>
              <div className="text-base font-semibold text-ink">
                {fmtScore(patient.qsofa_score, patient.qsofa_available)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-ink-muted">SOFA-Proxy</div>
              <div className="text-base font-semibold text-ink">
                {fmtScore(patient.sofa_proxy_score, patient.sofa_proxy_max_available)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-ink-muted">Trajectory</div>
              <div className="text-xs font-semibold text-ink mt-1">
                {patient.trajectory.replace(/_/g, ' ')}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-ink-muted">Confidence</div>
              <div className="text-base font-semibold text-ink">
                {patient.confidence_score.toFixed(2)} ({patient.data_completeness_pct}%)
              </div>
            </div>
          </div>

          {/* S - Situation */}
          <div className="print-break-avoid border border-border-hairline rounded p-3.5 space-y-1.5">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-command">
              S — Situation
            </h3>
            <p className="text-xs leading-relaxed text-ink">
              Pseudonymized bed token <strong>{patient.bed_token}</strong> at{' '}
              <strong>{patient.facility_name}</strong> ({patient.facility_tier}) presenting with{' '}
              <strong>{patient.primary_syndrome}</strong>. Current support mode:{' '}
              <span className="font-mono">{patient.vent_mode}</span>
              {patient.vasopressor_mcg_kg_min !== null
                ? `, norepinephrine/vasopressor ${patient.vasopressor_mcg_kg_min} mcg/kg/min`
                : ', no vasopressor recorded'}
              . Escalation window: <strong>{patient.escalation_window}</strong>.
            </p>
            {transfer && (
              <p className="text-xs text-[#B91C1C] font-medium">
                Active Referral ({transfer.priority}): Transfer candidate to {transfer.target_hub_name}
                {transfer.distance_km !== null ? ` (~${transfer.distance_km} km)` : ''}.
              </p>
            )}
          </div>

          {/* B - Background */}
          <div className="print-break-avoid border border-border-hairline rounded p-3.5 space-y-2">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-command">
              B — Background &amp; Medication Profile
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div>
                <span className="text-ink-muted block text-[10px] uppercase">Age / Sex</span>
                <span className="font-mono">
                  {patient.age_yrs ?? '—'} yrs / {patient.sex ?? 'Not recorded'}
                </span>
              </div>
              <div>
                <span className="text-ink-muted block text-[10px] uppercase">Weight</span>
                <span className="font-mono">
                  {patient.weight_kg !== null ? `${patient.weight_kg} kg` : 'Not recorded'}
                </span>
              </div>
              <div>
                <span className="text-ink-muted block text-[10px] uppercase">ICU Day</span>
                <span className="font-mono">{patient.admission_days ?? '—'}</span>
              </div>
              <div>
                <span className="text-ink-muted block text-[10px] uppercase">CrCl (Cockcroft-Gault)</span>
                <span className="font-mono">{crclText}</span>
              </div>
            </div>

            <div className="text-xs">
              <span className="text-ink-muted font-medium">Documented Allergies: </span>
              <span className={patient.allergies.length > 0 ? 'font-semibold text-[#B91C1C]' : 'text-ink-secondary'}>
                {patient.allergies.length > 0 ? patient.allergies.join(', ') : 'None recorded (verify at bedside)'}
              </span>
            </div>

            <div className="text-xs">
              <span className="text-ink-muted font-medium">Active Medications: </span>
              <span className="text-ink">
                {patient.active_medications.length > 0
                  ? patient.active_medications.join(', ')
                  : 'None recorded'}
              </span>
            </div>

            <div className="text-xs">
              <span className="text-ink-muted font-medium">Antimicrobial Stewardship Checkpoint: </span>
              <span className="font-mono">{patient.ams_checkpoint.status.replace(/_/g, ' ')}</span>
              {patient.ams_checkpoint.therapy_days !== null && (
                <span className="font-mono text-ink-secondary">
                  {' '}(Day {patient.ams_checkpoint.therapy_days})
                </span>
              )}
              {' — '}
              <span className="text-ink-secondary">{patient.ams_checkpoint.next_action}</span>
            </div>
          </div>

          {/* A - Assessment */}
          <div className="print-break-avoid border border-border-hairline rounded p-3.5 space-y-2.5">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-command">
              A — Assessment (Current Telemetry &amp; Deltas)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 text-xs font-mono tabular-nums">
              <div>HR: <strong>{fmtNum(v.hr, ' bpm')}</strong></div>
              <div>RR: <strong>{fmtNum(v.rr, '/min')}</strong></div>
              <div>SBP / MAP: <strong>{fmtNum(v.sbp)} / {fmtNum(v.map, ' mmHg')}</strong></div>
              <div>SpO2: <strong>{fmtNum(v.spo2, '%')}</strong></div>
              <div>Temp: <strong>{fmtNum(v.temp_c, ' °C')}</strong></div>
              <div>GCS: <strong>{fmtNum(v.gcs)}</strong></div>
              <div>UOP: <strong>{fmtNum(v.urine_output_ml_kg_hr, ' mL/kg/h')}</strong></div>
              <div>Lactate: <strong>{fmtNum(l.lactate_mmol_l, ' mmol/L')}</strong></div>
              <div>P/F Ratio: <strong>{fmtNum(l.pao2_fio2_ratio)}</strong></div>
              <div>pH / PaCO2: <strong>{fmtNum(l.ph)} / {fmtNum(l.paco2)}</strong></div>
              <div>Creatinine: <strong>{fmtNum(l.creatinine_mg_dl, ' mg/dL')}</strong></div>
              <div>Platelets: <strong>{fmtNum(l.platelets_10e9_l, ' ×10⁹/L')}</strong></div>
            </div>

            <p className="text-xs text-ink-secondary leading-relaxed">
              <strong>Trajectory Rationale:</strong> {patient.trajectory_rationale}
            </p>

            {patient.allergy_conflicts.length > 0 && (
              <div className="border border-[#FECACA] bg-[#FEF2F2] rounded p-2.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#B91C1C]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Allergy &amp; Cross-Reactivity Alerts ({patient.allergy_conflicts.length})
                </div>
                {patient.allergy_conflicts.map((ac, i) => (
                  <div key={`${ac.allergen}-${ac.medication}-${i}`} className="text-xs text-[#7F1D1D]">
                    <strong>{ac.allergen} → {ac.medication}</strong> ({ac.match_type.replace('_', ' ')},{' '}
                    {ac.severity}): {ac.guidance}
                  </div>
                ))}
              </div>
            )}

            {patient.missing_fields.length > 0 && (
              <div className="text-[11px] font-mono text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded px-2.5 py-1.5">
                Missing / unrecorded fields (not imputed): {patient.missing_fields.join(', ')}
              </div>
            )}
          </div>

          {/* R - Recommendation */}
          <div className="print-break-avoid border border-border-hairline rounded p-3.5 space-y-2">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-command">
              R — Recommendations &amp; Stabilization Prerequisites
            </h3>
            <ul className="space-y-1 text-xs text-ink list-disc pl-4">
              {patient.care_bundle_checklist.slice(0, 6).map((item) => (
                <li key={item.id}>
                  <span className="font-mono text-[10px] uppercase text-ink-muted mr-1">
                    [{item.priority}]
                  </span>
                  {item.action}
                </li>
              ))}
              {transfer?.stabilization_prerequisites.map((pre, i) => (
                <li key={`pre-${i}`}>
                  <span className="font-mono text-[10px] uppercase text-command mr-1">
                    [TRANSFER]
                  </span>
                  {pre}
                </li>
              ))}
            </ul>

            {patient.drug_audits.length > 0 && (
              <div className="pt-2 border-t border-border-hairline">
                <div className="text-[11px] font-semibold text-ink mb-1">
                  Open Clinical Pharmacist Flags ({patient.drug_audits.length}) — No automated doses
                </div>
                <ul className="space-y-1 text-xs text-ink-secondary list-disc pl-4">
                  {patient.drug_audits.slice(0, 5).map((da) => (
                    <li key={da.id}>
                      <strong>{da.drugs.join(' + ')}</strong> ({da.severity}): {da.pharmacist_action}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {pharmacistNote && pharmacistNote.trim() && (
              <div className="pt-2 border-t border-border-hairline text-xs">
                <span className="font-semibold text-ink">Pharmacist Handover Note: </span>
                <span className="text-ink-secondary">{pharmacistNote}</span>
              </div>
            )}
          </div>

          {/* Governance disclaimer & sign-off */}
          <div className="print-break-avoid space-y-4 pt-1">
            <div className="flex items-start gap-2 text-[11px] text-ink-secondary border border-border-hairline bg-[#F8FAFC] rounded p-2.5">
              <ShieldCheck className="w-4 h-4 text-command shrink-0 mt-0.5" />
              <span>
                Decision support only — never an autonomous diagnosis or final medical order. No raw
                patient names, Aadhaar, MRN, or phone numbers are included. Licensed intensivist and
                clinical pharmacist bedside confirmation required before any intervention or transfer.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-4 text-xs">
              {['Sending Intensivist / Physician', 'Clinical Pharmacist Review', 'Receiving Hub Officer / Escort'].map(
                (role) => (
                  <div key={role} className="space-y-5">
                    <div className="border-b border-ink/40 h-7" />
                    <div className="flex justify-between text-[11px] text-ink-muted">
                      <span>{role}</span>
                      <span className="font-mono">Date / Time</span>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
