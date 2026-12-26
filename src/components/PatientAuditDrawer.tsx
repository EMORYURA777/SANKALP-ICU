import { useEffect, useState } from 'react';
import {
  X,
  AlertCircle,
  AlertTriangle,
  CheckSquare,
  Square,
  Pill,
  Printer,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';
import type { BedLiveOverride, PatientAssessment, VentMode } from '../engine/types';
import {
  drugAuditCategoryLabel,
  riskTierSurfaceClass,
  trajectoryLabel,
  trajectoryTextClass,
} from './formatters';
import { PatientTrendCharts } from './PatientTrendCharts';

interface PatientAuditDrawerProps {
  patient: PatientAssessment | null;
  checkedActionIds: string[];
  reviewedAuditIds: Record<string, boolean>;
  pharmacistNote: string;
  onClose: () => void;
  onToggleSpo2Scale2: (bedKey: string, enabled: boolean) => void;
  onApplyBedOverride: (bedKey: string, override: BedLiveOverride) => void;
  onResetBedOverride: (bedKey: string) => void;
  onToggleChecklistAction: (bedKey: string, actionId: string) => void;
  onToggleAuditReviewed: (bedKey: string, auditId: string) => void;
  onSavePharmacistNote: (bedKey: string, note: string) => void;
  onOpenSbar: (patient: PatientAssessment) => void;
}

interface EditFormState {
  hr: string;
  rr: string;
  sbp: string;
  map: string;
  spo2: string;
  temp_c: string;
  gcs: string;
  uop: string;
  lactate: string;
  pf: string;
  ph: string;
  paco2: string;
  creatinine: string;
  platelets: string;
  bilirubin: string;
  vasopressor: string;
  vent_mode: VentMode;
  meds: string;
  sex: '' | 'M' | 'F';
  weight_kg: string;
  allergies: string;
  antimicrobial_start_day: string;
}

function numToStr(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isFinite(n) ? String(n) : '';
}

function strToNumOrNull(s: string): number | null {
  const trimmed = s.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function buildFormFromPatient(p: PatientAssessment): EditFormState {
  return {
    hr: numToStr(p.vitals_snapshot.hr),
    rr: numToStr(p.vitals_snapshot.rr),
    sbp: numToStr(p.vitals_snapshot.sbp),
    map: numToStr(p.vitals_snapshot.map),
    spo2: numToStr(p.vitals_snapshot.spo2),
    temp_c: numToStr(p.vitals_snapshot.temp_c),
    gcs: numToStr(p.vitals_snapshot.gcs),
    uop: numToStr(p.vitals_snapshot.urine_output_ml_kg_hr),
    lactate: numToStr(p.labs_snapshot.lactate_mmol_l),
    pf: numToStr(p.labs_snapshot.pao2_fio2_ratio),
    ph: numToStr(p.labs_snapshot.ph),
    paco2: numToStr(p.labs_snapshot.paco2),
    creatinine: numToStr(p.labs_snapshot.creatinine_mg_dl),
    platelets: numToStr(p.labs_snapshot.platelets_10e9_l),
    bilirubin: numToStr(p.labs_snapshot.bilirubin_mg_dl),
    vasopressor: numToStr(p.vasopressor_mcg_kg_min),
    vent_mode: p.vent_mode,
    meds: p.active_medications.join(', '),
    sex: p.sex ?? '',
    weight_kg: numToStr(p.weight_kg),
    allergies: p.allergies.join(', '),
    antimicrobial_start_day: numToStr(p.antimicrobial_start_day),
  };
}

export function PatientAuditDrawer({
  patient,
  checkedActionIds,
  reviewedAuditIds,
  pharmacistNote,
  onClose,
  onToggleSpo2Scale2,
  onApplyBedOverride,
  onResetBedOverride,
  onToggleChecklistAction,
  onToggleAuditReviewed,
  onSavePharmacistNote,
  onOpenSbar,
}: PatientAuditDrawerProps) {
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState<EditFormState | null>(null);
  const [noteDraft, setNoteDraft] = useState(pharmacistNote);

  useEffect(() => {
    setNoteDraft(pharmacistNote);
  }, [pharmacistNote, patient?.bed_token, patient?.facility_id]);

  useEffect(() => {
    if (patient) {
      setForm(buildFormFromPatient(patient));
    } else {
      setForm(null);
      setEditOpen(false);
    }
  }, [patient]);

  useEffect(() => {
    if (!patient) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [patient, onClose]);

  if (!patient || !form) return null;

  const bedKey = `${patient.facility_id}::${patient.bed_token}`;
  const checkedSet = new Set(checkedActionIds);

  const handleApplyEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const override: BedLiveOverride = {
      spo2_scale_2: patient.spo2_scale_2,
      vent_mode: form.vent_mode,
      vasopressor_mcg_kg_min: strToNumOrNull(form.vasopressor),
      vitals: {
        hr: strToNumOrNull(form.hr),
        rr: strToNumOrNull(form.rr),
        sbp: strToNumOrNull(form.sbp),
        map: strToNumOrNull(form.map),
        spo2: strToNumOrNull(form.spo2),
        temp_c: strToNumOrNull(form.temp_c),
        gcs: strToNumOrNull(form.gcs),
        urine_output_ml_kg_hr: strToNumOrNull(form.uop),
      },
      labs: {
        lactate_mmol_l: strToNumOrNull(form.lactate),
        pao2_fio2_ratio: strToNumOrNull(form.pf),
        ph: strToNumOrNull(form.ph),
        paco2: strToNumOrNull(form.paco2),
        creatinine_mg_dl: strToNumOrNull(form.creatinine),
        platelets_10e9_l: strToNumOrNull(form.platelets),
        bilirubin_mg_dl: strToNumOrNull(form.bilirubin),
      },
      active_medications: form.meds
        .split(/[;,]/)
        .map((m) => m.trim())
        .filter(Boolean),
      sex: form.sex === 'M' || form.sex === 'F' ? form.sex : null,
      weight_kg: strToNumOrNull(form.weight_kg),
      allergies: form.allergies
        .split(/[;,]/)
        .map((a) => a.trim())
        .filter(Boolean),
      antimicrobial_start_day: strToNumOrNull(form.antimicrobial_start_day),
    };
    onApplyBedOverride(bedKey, override);
    setEditOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/40"
      role="dialog"
      aria-modal="true"
      aria-label={`Clinical Audit for ${patient.bed_token}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-2xl h-full overflow-y-auto border-l border-[#DDE3EA] flex flex-col">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-[#E8EDF2] px-6 py-4 flex items-start justify-between gap-4 z-10">
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="font-mono text-lg font-semibold text-[#0F172A]">{patient.bed_token}</h2>
              <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
              <span className="text-sm text-[#334155]">
                {patient.facility_id} ({patient.facility_tier})
              </span>
              <span className={`px-2 py-0.5 text-[11px] font-semibold rounded ${riskTierSurfaceClass(patient.risk_tier)}`}>
                {patient.risk_tier}
              </span>
              {patient.has_live_override && (
                <span className="text-[10px] font-mono font-semibold text-[#0369A1]">
                  LIVE RE-SCORED
                </span>
              )}
            </div>
            <p className="text-xs text-[#5B6B7F] mt-1">
              {patient.primary_syndrome} · Vent: {patient.vent_mode}
              {patient.age_yrs !== null ? ` · Age ${patient.age_yrs}y` : ''}
              {patient.admission_days !== null ? ` · ICU Day ${patient.admission_days}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenSbar(patient)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] bg-white rounded-md hover:bg-[#EAF1F6] cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>SBAR Packet</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close clinical audit drawer"
              className="p-2 text-[#475569] hover:text-[#0F172A] hover:bg-[#F0F3F6] rounded-md transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Physician Confirmation Notice */}
          <div className="bg-[#F5F8FA] border border-[#DDE3EA] rounded-md px-4 py-3 text-xs text-[#334155]">
            <strong className="font-semibold text-[#0F172A]">Decision support only:</strong>{' '}
            {patient.escalation_window}. Licensed intensivist/physician confirmation required before orders or transfer.
          </div>

          {/* Maternal / Pediatric Scoring Scope Warning Banners */}
          {patient.scope_warnings.map((w) => (
            <div
              key={w.scope}
              role="alert"
              className="bg-[#FFFBEB] border border-[#FDE68A] rounded-md px-4 py-3 flex items-start gap-2.5 text-xs text-[#78350F]"
            >
              <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold text-[#92400E]">{w.title}</p>
                <p className="mt-0.5 leading-relaxed">{w.detail}</p>
              </div>
            </div>
          ))}

          {/* NEWS2 SpO2 Scale 2 Toggle + Live Bedside Edit Trigger */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-4 py-3">
            <label className="flex items-center gap-2.5 text-xs text-[#0F172A] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={patient.spo2_scale_2}
                onChange={(e) => onToggleSpo2Scale2(bedKey, e.target.checked)}
                className="w-4 h-4 rounded border-[#CBD5E1] text-[#0F3D5E] focus:ring-[#0F3D5E]"
              />
              <span>
                <strong className="font-semibold">NEWS2 SpO2 Scale 2</strong>{' '}
                <span className="text-[#5B6B7F]">(COPD / hypercapnic target 88–92%)</span>
              </span>
            </label>

            <div className="flex items-center gap-2">
              {patient.has_live_override && (
                <button
                  type="button"
                  onClick={() => onResetBedOverride(bedKey)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#475569] border border-[#CBD5E1] bg-white rounded-md hover:bg-[#F0F3F6] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditOpen((v) => !v)}
                aria-expanded={editOpen}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] bg-white rounded-md hover:bg-[#EAF1F6] cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{editOpen ? 'Cancel Edit' : 'Edit Bedside Values'}</span>
              </button>
            </div>
          </div>

          {/* Collapsible Editable Bedside Vitals & Labs Form */}
          {editOpen && (
            <form
              onSubmit={handleApplyEdit}
              className="border border-[#0F3D5E]/30 bg-[#F8FAFC] rounded-md p-4 space-y-4"
            >
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0F3D5E]">
                  Live Bedside Re-Scoring Form
                </h3>
                <p className="text-[11px] text-[#5B6B7F] mt-0.5">
                  Leave any field blank to keep it explicitly flagged as MISSING (never silently imputed).
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                {[
                  { key: 'hr' as const, label: 'HR (bpm)' },
                  { key: 'rr' as const, label: 'RR (/min)' },
                  { key: 'sbp' as const, label: 'SBP (mmHg)' },
                  { key: 'map' as const, label: 'MAP (mmHg)' },
                  { key: 'spo2' as const, label: 'SpO2 (%)' },
                  { key: 'temp_c' as const, label: 'Temp (°C)' },
                  { key: 'gcs' as const, label: 'GCS (3–15)' },
                  { key: 'uop' as const, label: 'UOP (mL/kg/h)' },
                  { key: 'lactate' as const, label: 'Lactate' },
                  { key: 'pf' as const, label: 'PaO2/FiO2' },
                  { key: 'ph' as const, label: 'pH' },
                  { key: 'paco2' as const, label: 'PaCO2' },
                  { key: 'creatinine' as const, label: 'Creatinine' },
                  { key: 'platelets' as const, label: 'Platelets' },
                  { key: 'bilirubin' as const, label: 'Bilirubin' },
                  { key: 'vasopressor' as const, label: 'Vaso (mcg/kg/m)' },
                ].map((f) => (
                  <label key={f.key} className="block">
                    <span className="text-[10px] font-medium text-[#475569]">{f.label}</span>
                    <input
                      type="number"
                      step="any"
                      value={form[f.key]}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      placeholder="MISSING"
                      className="mt-0.5 w-full px-2 py-1 font-mono text-xs bg-white border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0F3D5E]"
                    />
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <label className="block">
                  <span className="text-[10px] font-medium text-[#475569]">Vent Mode</span>
                  <select
                    value={form.vent_mode}
                    onChange={(e) => setForm({ ...form, vent_mode: e.target.value as VentMode })}
                    className="mt-0.5 w-full px-2 py-1 text-xs bg-white border border-[#CBD5E1] rounded"
                  >
                    <option value="none">none</option>
                    <option value="NIV">NIV</option>
                    <option value="invasive">invasive</option>
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[10px] font-medium text-[#475569]">
                    Active Medications (comma-separated, no doses)
                  </span>
                  <input
                    type="text"
                    value={form.meds}
                    onChange={(e) => setForm({ ...form, meds: e.target.value })}
                    placeholder="e.g., Vancomycin, Meropenem, Enoxaparin"
                    className="mt-0.5 w-full px-2 py-1 text-xs bg-white border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0F3D5E]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <label className="block">
                  <span className="text-[10px] font-medium text-[#475569]">Sex (CrCl)</span>
                  <select
                    value={form.sex}
                    onChange={(e) => setForm({ ...form, sex: e.target.value as '' | 'M' | 'F' })}
                    className="mt-0.5 w-full px-2 py-1 text-xs bg-white border border-[#CBD5E1] rounded"
                  >
                    <option value="">MISSING</option>
                    <option value="M">Male (M)</option>
                    <option value="F">Female (F)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[10px] font-medium text-[#475569]">Weight (kg)</span>
                  <input
                    type="number"
                    step="any"
                    value={form.weight_kg}
                    onChange={(e) => setForm({ ...form, weight_kg: e.target.value })}
                    placeholder="MISSING"
                    className="mt-0.5 w-full px-2 py-1 font-mono text-xs bg-white border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0F3D5E]"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-medium text-[#475569]">Abx Start Day</span>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={form.antimicrobial_start_day}
                    onChange={(e) => setForm({ ...form, antimicrobial_start_day: e.target.value })}
                    placeholder="e.g., 1"
                    className="mt-0.5 w-full px-2 py-1 font-mono text-xs bg-white border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0F3D5E]"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-medium text-[#475569]">Allergies</span>
                  <input
                    type="text"
                    value={form.allergies}
                    onChange={(e) => setForm({ ...form, allergies: e.target.value })}
                    placeholder="e.g., Penicillin"
                    className="mt-0.5 w-full px-2 py-1 text-xs bg-white border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0F3D5E]"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-[#475569] border border-[#CBD5E1] bg-white rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F3D5E] rounded-md hover:bg-[#0B2E47] cursor-pointer"
                >
                  Apply &amp; Re-Score Live
                </button>
              </div>
            </form>
          )}

          {/* Deterministic Score Summary */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-[#E8EDF2] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[#E8EDF2]">
            <div className="p-3">
              <div className="text-[11px] text-[#5B6B7F]">Composite Risk</div>
              <div className="font-mono text-xl font-semibold text-[#0F172A] tabular-nums mt-0.5">
                {patient.composite_risk_score}
                <span className="text-xs font-normal text-[#5B6B7F]">/100</span>
              </div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[#5B6B7F]">
                NEWS2 {patient.spo2_scale_2 ? '(Scale 2)' : '(Scale 1)'}
              </div>
              <div className="font-mono text-xl font-semibold text-[#0F172A] tabular-nums mt-0.5">
                {patient.news2_score}
                <span className="text-xs font-normal text-[#5B6B7F]">/{patient.news2_max_available}</span>
              </div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[#5B6B7F]">SOFA / qSOFA</div>
              <div className="font-mono text-xl font-semibold text-[#0F172A] tabular-nums mt-0.5">
                {patient.sofa_proxy_score}
                <span className="text-xs font-normal text-[#5B6B7F]"> · q{patient.qsofa_score}</span>
              </div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[#5B6B7F]">Confidence</div>
              <div className="font-mono text-xl font-semibold text-[#0F3D5E] tabular-nums mt-0.5">
                {patient.confidence_score.toFixed(2)}
              </div>
            </div>
          </section>

          {/* Multi-Observation Trend Charts */}
          <section>
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Multi-Observation Vitals &amp; Lab Trends
              </h3>
              <span className={`text-xs ${trajectoryTextClass(patient.trajectory)}`}>
                {trajectoryLabel(patient.trajectory)}
              </span>
            </div>
            <p className="text-xs text-[#475569] mb-3">{patient.trajectory_rationale}</p>
            <PatientTrendCharts
              history={patient.observation_history}
              spo2Scale2={patient.spo2_scale_2}
            />
          </section>

          {/* Prior-to-Current Deltas Table */}
          {patient.deltas.length > 0 && (
            <section>
              <h3 className="text-sm font-semibold text-[#0F172A] mb-2">Observed Deltas vs Prior Window</h3>
              <div className="overflow-x-auto border border-[#E8EDF2] rounded-md">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E8EDF2] text-left text-[#5B6B7F]">
                      <th className="py-2 px-3">Parameter</th>
                      <th className="py-2 px-3 text-right">Prior</th>
                      <th className="py-2 px-3 text-right">Current</th>
                      <th className="py-2 px-3 text-right">Delta</th>
                      <th className="py-2 px-3">Trend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F6] font-mono tabular-nums">
                    {patient.deltas.map((d) => (
                      <tr key={d.parameter}>
                        <td className="py-2 px-3 font-sans text-[#0F172A]">{d.parameter}</td>
                        <td className="py-2 px-3 text-right text-[#5B6B7F]">{d.prior}{d.unit}</td>
                        <td className="py-2 px-3 text-right text-[#0F172A] font-medium">{d.current}{d.unit}</td>
                        <td className={`py-2 px-3 text-right font-semibold ${d.direction === 'WORSENING' ? 'text-[#B91C1C]' : d.direction === 'IMPROVING' ? 'text-[#15803D]' : 'text-[#5B6B7F]'}`}>
                          {d.delta > 0 ? `+${d.delta}` : d.delta}{d.unit}
                        </td>
                        <td className="py-2 px-3 font-sans text-[#475569]">
                          {d.direction === 'WORSENING' ? 'Worsening' : d.direction === 'IMPROVING' ? 'Improving' : 'Unchanged'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* ABG & Acid-Base Interpretation Helper */}
          <section
            className={`border rounded-md p-4 space-y-2 ${
              patient.abg_interpretation.status === 'CRITICAL'
                ? 'bg-[#FEF2F2] border-[#FECACA]'
                : patient.abg_interpretation.status === 'ABNORMAL'
                  ? 'bg-[#FFFBEB] border-[#FDE68A]'
                  : 'bg-[#F8FAFC] border-[#E2E8F0]'
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                ABG &amp; Acid-Base Interpretation Helper
              </h3>
              <span
                className={`font-mono text-[11px] font-semibold ${
                  patient.abg_interpretation.status === 'CRITICAL'
                    ? 'text-[#B91C1C]'
                    : patient.abg_interpretation.status === 'ABNORMAL'
                      ? 'text-[#B45309]'
                      : patient.abg_interpretation.status === 'NORMAL'
                        ? 'text-[#15803D]'
                        : 'text-[#5B6B7F]'
                }`}
              >
                {patient.abg_interpretation.status.replace(/_/g, ' ')}
              </span>
            </div>
            <p className="text-xs font-medium text-[#0F172A]">
              {patient.abg_interpretation.summary}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums pt-1">
              <div>
                <span className="text-[#5B6B7F] block text-[10px]">pH</span>
                <span className={typeof patient.labs_snapshot.ph === 'number' ? 'text-[#0F172A] font-semibold' : 'text-[#B45309]'}>
                  {typeof patient.labs_snapshot.ph === 'number' ? patient.labs_snapshot.ph.toFixed(2) : 'MISSING'}
                </span>
              </div>
              <div>
                <span className="text-[#5B6B7F] block text-[10px]">PaCO2 (mmHg)</span>
                <span className={typeof patient.labs_snapshot.paco2 === 'number' ? 'text-[#0F172A] font-semibold' : 'text-[#B45309]'}>
                  {typeof patient.labs_snapshot.paco2 === 'number' ? Math.round(patient.labs_snapshot.paco2) : 'MISSING'}
                </span>
              </div>
              <div>
                <span className="text-[#5B6B7F] block text-[10px]">P/F Ratio</span>
                <span className={typeof patient.labs_snapshot.pao2_fio2_ratio === 'number' ? 'text-[#0F172A] font-semibold' : 'text-[#B45309]'}>
                  {typeof patient.labs_snapshot.pao2_fio2_ratio === 'number'
                    ? `${Math.round(patient.labs_snapshot.pao2_fio2_ratio)} (${patient.abg_interpretation.hypoxemia_band})`
                    : 'MISSING'}
                </span>
              </div>
              <div>
                <span className="text-[#5B6B7F] block text-[10px]">Lactate (mmol/L)</span>
                <span className={typeof patient.labs_snapshot.lactate_mmol_l === 'number' ? 'text-[#0F172A] font-semibold' : 'text-[#B45309]'}>
                  {typeof patient.labs_snapshot.lactate_mmol_l === 'number'
                    ? `${patient.labs_snapshot.lactate_mmol_l.toFixed(1)} (${patient.abg_interpretation.lactate_status})`
                    : 'MISSING'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-[#475569]">{patient.abg_interpretation.note}</p>
          </section>

          {/* NEWS2 Sub-scores */}
          <section>
            <h3 className="text-sm font-semibold text-[#0F172A] mb-2">
              NEWS2-Style Physiological Breakdown {patient.spo2_scale_2 ? '(SpO2 Scale 2 Active)' : ''}
            </h3>
            <div className="overflow-x-auto border border-[#E8EDF2] rounded-md">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E8EDF2] text-left text-[#5B6B7F]">
                    <th className="py-2 px-3">Parameter</th>
                    <th className="py-2 px-3">Observed Value</th>
                    <th className="py-2 px-3 text-right">Sub-score</th>
                    <th className="py-2 px-3">Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {patient.news2_components.map((c) => (
                    <tr key={c.parameter}>
                      <td className="py-1.5 px-3 text-[#0F172A]">
                        {c.parameter}
                        {c.note && <span className="block text-[10px] text-[#0369A1]">{c.note}</span>}
                      </td>
                      <td className={`py-1.5 px-3 font-mono tabular-nums ${c.status === 'MISSING' ? 'text-[#B45309] italic' : 'text-[#334155]'}`}>
                        {c.value_display}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[#0F172A]">
                        {c.score === null ? '—' : c.score}
                      </td>
                      <td className={`py-1.5 px-3 font-medium ${c.status === 'TRIGGER' ? 'text-[#B91C1C]' : c.status === 'MISSING' ? 'text-[#B45309]' : 'text-[#15803D]'}`}>
                        {c.status === 'TRIGGER' ? 'Trigger' : c.status === 'MISSING' ? 'Not imputed' : 'OK'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* SOFA-proxy Organ Systems */}
          <section>
            <h3 className="text-sm font-semibold text-[#0F172A] mb-2">SOFA-Proxy Organ Dysfunction &amp; Perfusion</h3>
            <div className="overflow-x-auto border border-[#E8EDF2] rounded-md">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E8EDF2] text-left text-[#5B6B7F]">
                    <th className="py-2 px-3">Organ System</th>
                    <th className="py-2 px-3">Indicator</th>
                    <th className="py-2 px-3">Value</th>
                    <th className="py-2 px-3 text-right">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {patient.sofa_components.map((c) => (
                    <tr key={`${c.system}-${c.parameter}`}>
                      <td className="py-1.5 px-3 text-[#0F172A]">{c.system}</td>
                      <td className="py-1.5 px-3 text-[#475569]">{c.parameter}</td>
                      <td className={`py-1.5 px-3 font-mono tabular-nums ${c.status === 'MISSING' ? 'text-[#B45309] italic' : c.status === 'SEVERE' ? 'text-[#B91C1C] font-semibold' : 'text-[#334155]'}`}>
                        {c.value_display}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                        {c.score === null ? '—' : c.score}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Clinical Pharmacist Drug-Renal & Interaction Checklist */}
          <section>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <Pill className="w-4 h-4 text-[#0F3D5E]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Clinical Pharmacist Drug-Renal &amp; Interaction Checklist
                </h3>
              </div>
              <span className="text-[11px] font-mono text-[#5B6B7F]">
                {patient.drug_audits.length} flag{patient.drug_audits.length === 1 ? '' : 's'}
              </span>
            </div>

            {/* CrCl, AMS 48h/72h Stewardship & TDM Tracker Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
              <div className="border border-[#E2E8F0] bg-[#F8FAFC] rounded-md p-3">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#5B6B7F]">
                  CrCl Estimator (Cockcroft-Gault)
                </div>
                {patient.crcl.crcl_ml_min !== null ? (
                  <div className="mt-1 flex items-baseline gap-2">
                    <span
                      className={`font-mono text-lg font-bold tabular-nums ${
                        patient.crcl.status === 'CRITICAL' || patient.crcl.status === 'SEVERE'
                          ? 'text-[#B91C1C]'
                          : patient.crcl.status === 'MODERATE'
                            ? 'text-[#B45309]'
                            : 'text-[#15803D]'
                      }`}
                    >
                      {patient.crcl.crcl_ml_min} mL/min
                    </span>
                    <span className="font-mono text-[11px] text-[#475569]">
                      {patient.crcl.status}
                    </span>
                  </div>
                ) : (
                  <div className="mt-1 text-xs font-mono text-[#B45309]">
                    WITHHELD — missing: {patient.crcl.missing_inputs.join(', ')}
                  </div>
                )}
                <p className="text-[11px] text-[#5B6B7F] mt-1">{patient.crcl.formula_note}</p>
              </div>

              <div className="border border-[#E2E8F0] bg-[#F8FAFC] rounded-md p-3">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#5B6B7F]">
                  Antimicrobial Stewardship Checkpoint
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span
                    className={`font-mono text-xs font-bold ${
                      patient.ams_checkpoint.status === 'OVERDUE_72H'
                        ? 'text-[#B91C1C]'
                        : patient.ams_checkpoint.status === 'DUE_72H' ||
                            patient.ams_checkpoint.status === 'DUE_48H'
                          ? 'text-[#B45309]'
                          : 'text-[#0F3D5E]'
                    }`}
                  >
                    {patient.ams_checkpoint.status.replace(/_/g, ' ')}
                  </span>
                  {patient.ams_checkpoint.therapy_days !== null && (
                    <span className="font-mono text-[11px] text-[#475569]">
                      Day {patient.ams_checkpoint.therapy_days}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#475569] mt-1">
                  {patient.ams_checkpoint.next_action}
                </p>
              </div>
            </div>

            {patient.tdm_tracker.status !== 'NOT_APPLICABLE' && (
              <div
                className={`mb-3 border rounded-md p-3 text-xs ${
                  patient.tdm_tracker.status === 'URGENT_AKI_TDM'
                    ? 'bg-[#FEF2F2] border-[#FECACA]'
                    : 'bg-[#FFFBEB] border-[#FDE68A]'
                }`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider font-semibold text-[#475569]">
                    TDM Reminder — {patient.tdm_tracker.tracked_agents.join(', ')}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      patient.tdm_tracker.status === 'URGENT_AKI_TDM'
                        ? 'text-[#B91C1C]'
                        : 'text-[#B45309]'
                    }`}
                  >
                    {patient.tdm_tracker.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-[#0F172A] mt-1">{patient.tdm_tracker.rationale}</p>
                <p className="text-[11px] text-[#475569] mt-0.5">
                  {patient.tdm_tracker.next_action}
                </p>
              </div>
            )}

            {/* Allergy & Cross-Reactivity Flags */}
            {patient.allergy_conflicts.length > 0 && (
              <div className="mb-3 border border-[#FECACA] bg-[#FEF2F2] rounded-md p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#991B1B]">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Allergy &amp; Cross-Reactivity Flags ({patient.allergy_conflicts.length})</span>
                </div>
                {patient.allergy_conflicts.map((ac, i) => (
                  <div key={`${ac.allergen}-${ac.medication}-${i}`} className="text-xs text-[#7F1D1D]">
                    <strong>{ac.allergen} → {ac.medication}</strong>{' '}
                    <span className="font-mono text-[11px]">
                      ({ac.match_type.replace('_', ' ')} · {ac.severity})
                    </span>
                    : {ac.guidance}
                  </div>
                ))}
              </div>
            )}

            <div className="text-[11px] text-[#475569] mb-2 space-y-0.5">
              {patient.allergies.length > 0 && (
                <p>
                  <span className="font-semibold text-[#991B1B]">Documented allergies:</span>{' '}
                  {patient.allergies.join(', ')}
                </p>
              )}
              {patient.active_medications.length > 0 && (
                <p>
                  <span className="font-semibold text-[#0F172A]">Active regimen:</span>{' '}
                  {patient.active_medications.join(', ')}
                </p>
              )}
            </div>

            {patient.drug_audits.length === 0 ? (
              <p className="text-xs text-[#5B6B7F] border border-[#E8EDF2] rounded-md px-4 py-3">
                No automated renal, hepatic, bleeding, QTc, or interaction flags triggered for current inputs.
              </p>
            ) : (
              <ul className="divide-y divide-[#E8EDF2] border border-[#E8EDF2] rounded-md">
                {patient.drug_audits.map((audit) => {
                  const done = Boolean(reviewedAuditIds[audit.id]);
                  return (
                    <li key={audit.id}>
                      <button
                        type="button"
                        onClick={() => onToggleAuditReviewed(bedKey, audit.id)}
                        className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-[#F8FAFC] cursor-pointer"
                      >
                        {done ? (
                          <CheckSquare className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <Square className="w-4 h-4 text-[#94A3B8] shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                            <span className={`font-semibold ${done ? 'line-through text-[#64748B]' : 'text-[#0F172A]'}`}>
                              {drugAuditCategoryLabel(audit.category)} — {audit.drugs.join(', ')}
                            </span>
                            <span className={`font-mono text-[11px] shrink-0 ${audit.severity === 'HIGH' ? 'text-[#B91C1C] font-semibold' : audit.severity === 'MODERATE' ? 'text-[#B45309]' : 'text-[#5B6B7F]'}`}>
                              {audit.severity} · {audit.trigger}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#334155] mt-1">{audit.finding}</p>
                          <p className="text-[11px] text-[#0F3D5E] mt-0.5">
                            Prompt: {audit.pharmacist_action}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Pharmacist Review Note */}
            <div className="mt-3 space-y-1.5">
              <label htmlFor={`rx-note-${patient.bed_token}`} className="block text-[11px] font-medium text-[#475569]">
                Bedside Pharmacist / Clinician Note (pseudonymized only)
              </label>
              <div className="flex gap-2">
                <input
                  id={`rx-note-${patient.bed_token}`}
                  type="text"
                  maxLength={400}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onBlur={() => {
                    if (noteDraft !== pharmacistNote) onSavePharmacistNote(bedKey, noteDraft);
                  }}
                  placeholder="Record reconciliation note (no patient name/MRN)"
                  className="flex-1 px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0F3D5E]"
                />
                <button
                  type="button"
                  onClick={() => onSavePharmacistNote(bedKey, noteDraft)}
                  className="px-3 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] rounded-md hover:bg-[#F0F3F6] cursor-pointer whitespace-nowrap"
                >
                  Save Note
                </button>
              </div>
            </div>
          </section>

          {/* Actionable Care Bundle Checklist */}
          <section>
            <h3 className="text-sm font-semibold text-[#0F172A] mb-2">
              Actionable Care-Bundle Checklist
            </h3>
            <p className="text-[11px] text-[#5B6B7F] mb-3">
              Guideline-aligned verification prompts (no automated drug dosing).
            </p>
            <ul className="divide-y divide-[#E8EDF2] border border-[#E8EDF2] rounded-md">
              {patient.care_bundle_checklist.map((item) => {
                const done = checkedSet.has(item.id);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onToggleChecklistAction(bedKey, item.id)}
                      className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      {done ? (
                        <CheckSquare className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <Square className="w-4 h-4 text-[#94A3B8] shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className={`text-xs font-medium ${done ? 'line-through text-[#64748B]' : 'text-[#0F172A]'}`}>
                            {item.action}
                          </span>
                          <span className={`font-mono text-[10px] shrink-0 ${item.priority === 'IMMEDIATE' ? 'text-[#B91C1C] font-semibold' : item.priority === 'URGENT' ? 'text-[#B45309]' : 'text-[#5B6B7F]'}`}>
                            {item.priority}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5B6B7F] mt-0.5">{item.rationale}</p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Explicit Missing Data Disclosure */}
          {patient.missing_fields.length > 0 && (
            <section className="border border-[#FDE68A] bg-[#FFFBEB] rounded-md px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E]">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Missing Fields Flagged ({patient.missing_fields.length} not imputed)</span>
              </div>
              <p className="font-mono text-[11px] text-[#78350F] mt-1.5 break-words">
                {patient.missing_fields.join(', ')}
              </p>
              <p className="text-[11px] text-[#92400E] mt-1">
                Data completeness: {patient.data_completeness_pct}% · Confidence capped at {patient.confidence_score.toFixed(2)}.
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
