import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckSquare,
  Printer,
  Search,
  ShieldAlert,
  Square,
} from 'lucide-react';
import type {
  CommandSynthesisResult,
  DrugAuditCategory,
  DrugAuditEntry,
  PatientAssessment,
} from '../engine/types';
import { drugAuditCategoryLabel, riskTierTextClass } from './formatters';

interface PharmacistAuditViewProps {
  synthesis: CommandSynthesisResult;
  reviewedAuditIds: Record<string, boolean>;
  onToggleAuditReviewed: (bedKey: string, auditId: string) => void;
  onSelectPatient: (patient: PatientAssessment) => void;
}

interface FlatAuditRow {
  bedKey: string;
  patient: PatientAssessment;
  audit: DrugAuditEntry;
  reviewed: boolean;
}

export function PharmacistAuditView({
  synthesis,
  reviewedAuditIds,
  onToggleAuditReviewed,
  onSelectPatient,
}: PharmacistAuditViewProps) {
  const [search, setSearch] = useState('');
  const [facilityFilter, setFacilityFilter] = useState('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'HIGH' | 'MODERATE' | 'LOW'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DrugAuditCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'REVIEWED'>('ALL');

  useEffect(() => {
    const cleanup = () => document.body.classList.remove('printing-rx');
    window.addEventListener('afterprint', cleanup);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, []);

  const handlePrintRxSummary = () => {
    document.body.classList.add('printing-rx');
    requestAnimationFrame(() => {
      window.print();
      window.setTimeout(() => {
        document.body.classList.remove('printing-rx');
      }, 1500);
    });
  };

  const allRows: FlatAuditRow[] = useMemo(() => {
    const rows: FlatAuditRow[] = [];
    for (const pt of synthesis.patient_assessments) {
      const bedKey = `${pt.facility_id}::${pt.bed_token}`;
      for (const audit of pt.drug_audits) {
        rows.push({
          bedKey,
          patient: pt,
          audit,
          reviewed: Boolean(reviewedAuditIds[audit.id]),
        });
      }
    }
    const sevOrder = { HIGH: 0, MODERATE: 1, LOW: 2 };
    rows.sort((a, b) => {
      if (a.reviewed !== b.reviewed) return a.reviewed ? 1 : -1;
      const sd = sevOrder[a.audit.severity] - sevOrder[b.audit.severity];
      if (sd !== 0) return sd;
      return b.patient.composite_risk_score - a.patient.composite_risk_score;
    });
    return rows;
  }, [synthesis.patient_assessments, reviewedAuditIds]);

  const categoriesPresent = useMemo(() => {
    return Array.from(new Set(allRows.map((r) => r.audit.category)));
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((r) => {
      if (facilityFilter !== 'ALL' && r.patient.facility_id !== facilityFilter) return false;
      if (severityFilter !== 'ALL' && r.audit.severity !== severityFilter) return false;
      if (categoryFilter !== 'ALL' && r.audit.category !== categoryFilter) return false;
      if (statusFilter === 'OPEN' && r.reviewed) return false;
      if (statusFilter === 'REVIEWED' && !r.reviewed) return false;
      if (q) {
        const hay = `${r.patient.bed_token} ${r.patient.facility_id} ${r.audit.drugs.join(' ')} ${r.audit.finding} ${r.audit.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, search, facilityFilter, severityFilter, categoryFilter, statusFilter]);

  const highCount = allRows.filter((r) => r.audit.severity === 'HIGH').length;
  const renalCount = allRows.filter(
    (r) => r.audit.category === 'DRUG_RENAL' || r.audit.category === 'NEPHROTOXIC_PAIR'
  ).length;
  const reviewedCount = allRows.filter((r) => r.reviewed).length;
  const reviewedPct = allRows.length > 0 ? Math.round((reviewedCount / allRows.length) * 100) : 0;

  const allergyRows = useMemo(
    () =>
      synthesis.patient_assessments.flatMap((pt) =>
        pt.allergy_conflicts.map((conflict, idx) => ({
          key: `${pt.facility_id}::${pt.bed_token}::${idx}`,
          patient: pt,
          conflict,
        }))
      ),
    [synthesis.patient_assessments]
  );

  const amsActionCount = useMemo(
    () =>
      synthesis.patient_assessments.filter((p) =>
        ['DUE_48H', 'DUE_72H', 'OVERDUE_72H'].includes(p.ams_checkpoint.status)
      ).length,
    [synthesis.patient_assessments]
  );

  const tdmDueCount = useMemo(
    () =>
      synthesis.patient_assessments.filter(
        (p) => p.tdm_tracker.status === 'URGENT_AKI_TDM' || p.tdm_tracker.status === 'DUE_TROUGH'
      ).length,
    [synthesis.patient_assessments]
  );

  const generatedStamp = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const rxPrintPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <div id="rx-print-root" className="hidden bg-white text-[#0F172A] p-6 space-y-5">
            <div className="border-b-2 border-[#0F3D5E] pb-3 flex items-start justify-between gap-4">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#0F3D5E] font-semibold">
                  SANKALP-ICU · Clinical Pharmacist Intervention &amp; Acceptance Summary
                </div>
                <h1 className="text-lg font-bold mt-1">{synthesis.dataset_label}</h1>
                <div className="text-xs text-[#475569]">
                  Generated {generatedStamp} · Pseudonymized beds only · Zero automated drug doses
                </div>
              </div>
              <div className="text-right font-mono tabular-nums text-xs">
                <div className="font-bold text-base text-[#0F3D5E]">
                  {reviewedCount}/{allRows.length} ({reviewedPct}%)
                </div>
                <div className="text-[#5B6B7F]">Reviewed / Acceptance</div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-3 border border-[#DDE3EA] rounded p-3 bg-[#F8FAFC] font-mono tabular-nums text-xs">
              <div>
                <div className="text-[10px] uppercase text-[#5B6B7F]">Open Drug Flags</div>
                <div className="font-bold text-base">{allRows.length}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#5B6B7F]">High Severity</div>
                <div className="font-bold text-base text-[#B91C1C]">{highCount}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#5B6B7F]">Allergy Conflicts</div>
                <div className="font-bold text-base text-[#B91C1C]">{allergyRows.length}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#5B6B7F]">AMS / TDM Due</div>
                <div className="font-bold text-base text-[#B45309]">
                  {amsActionCount} / {tdmDueCount}
                </div>
              </div>
            </div>

            {allergyRows.length > 0 && (
              <div className="print-break-avoid space-y-1.5">
                <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#B91C1C]">
                  Allergy &amp; Cross-Reactivity Alerts ({allergyRows.length})
                </h2>
                <table className="w-full text-xs border-collapse border border-[#DDE3EA]">
                  <thead>
                    <tr className="bg-[#FEF2F2] text-left border-b border-[#FECACA]">
                      <th className="py-1.5 px-2">Bed</th>
                      <th className="py-1.5 px-2">Allergen → Medication</th>
                      <th className="py-1.5 px-2">Match</th>
                      <th className="py-1.5 px-2">Guidance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {allergyRows.map((ar) => (
                      <tr key={ar.key}>
                        <td className="py-1.5 px-2 font-mono font-semibold">{ar.patient.bed_token}</td>
                        <td className="py-1.5 px-2 font-medium">
                          {ar.conflict.allergen} → {ar.conflict.medication}
                        </td>
                        <td className="py-1.5 px-2 font-mono">
                          {ar.conflict.match_type.replace('_', ' ')} ({ar.conflict.severity})
                        </td>
                        <td className="py-1.5 px-2">{ar.conflict.guidance}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="space-y-1.5">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#0F3D5E]">
                Drug-Renal &amp; Safety Audit Interventions ({allRows.length})
              </h2>
              <table className="w-full text-[11px] border-collapse border border-[#DDE3EA]">
                <thead>
                  <tr className="bg-[#F8FAFC] text-left border-b border-[#DDE3EA]">
                    <th className="py-1.5 px-2">Status</th>
                    <th className="py-1.5 px-2">Bed</th>
                    <th className="py-1.5 px-2">Severity</th>
                    <th className="py-1.5 px-2">Agents</th>
                    <th className="py-1.5 px-2">Action Prompt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {allRows.map((r) => (
                    <tr key={`pr-${r.audit.id}`}>
                      <td className="py-1.5 px-2 font-mono">{r.reviewed ? 'REVIEWED' : 'OPEN'}</td>
                      <td className="py-1.5 px-2 font-mono">{r.patient.bed_token}</td>
                      <td className="py-1.5 px-2 font-mono">{r.audit.severity}</td>
                      <td className="py-1.5 px-2">{r.audit.drugs.join(', ')}</td>
                      <td className="py-1.5 px-2">{r.audit.pharmacist_action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="print-break-avoid grid grid-cols-2 gap-6 pt-5 text-xs">
              {['Clinical Pharmacist Signature & Timestamp', 'Attending Intensivist Acceptance'].map(
                (label) => (
                  <div key={label} className="space-y-4">
                    <div className="border-b border-[#0F172A]/40 h-7" />
                    <div className="text-[11px] text-[#5B6B7F]">{label}</div>
                  </div>
                )
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="space-y-6">
      {rxPrintPortal}

      {/* Header & Governance Notice */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F172A]">
            Clinical Pharmacist Medication-Safety Audit
          </h2>
          <p className="text-sm text-[#475569] mt-0.5">
            Cockcroft-Gault CrCl checks, allergy cross-reactivity, 48h/72h antimicrobial stewardship, and drug-renal safety audits.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePrintRxSummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0F3D5E] rounded-md hover:bg-[#0B2E47] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print Rx Summary</span>
          </button>
          <div className="flex items-center gap-2 bg-[#FFFBEB] border border-[#FDE68A] rounded-md px-3 py-2 text-xs text-[#92400E] max-w-sm">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Advisory only — zero automated drug doses generated.</span>
          </div>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#DDE3EA] rounded-md p-4">
          <p className="text-xs font-medium text-[#5B6B7F]">Active Audit Flags</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {allRows.length}
          </p>
          <p className="mt-1 text-xs text-[#5B6B7F]">
            Across {new Set(allRows.map((r) => r.bedKey)).size} ICU beds
          </p>
        </div>
        <div className="bg-white border border-[#DDE3EA] rounded-md p-4">
          <p className="text-xs font-medium text-[#5B6B7F]">High Severity Flags</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#B91C1C] tabular-nums">
            {highCount}
          </p>
          <p className="mt-1 text-xs text-[#5B6B7F]">Priority pharmacist review</p>
        </div>
        <div className="bg-white border border-[#DDE3EA] rounded-md p-4">
          <p className="text-xs font-medium text-[#5B6B7F]">Drug-Renal & AKI Pairs</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#B45309] tabular-nums">
            {renalCount}
          </p>
          <p className="mt-1 text-xs text-[#5B6B7F]">Cr / UOP renal clearance checks</p>
        </div>
        <div className="bg-white border border-[#DDE3EA] rounded-md p-4">
          <p className="text-xs font-medium text-[#5B6B7F]">Audit Review Progress</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#0F3D5E] tabular-nums">
            {reviewedCount}/{allRows.length}
          </p>
          <div className="mt-2 h-1.5 w-full bg-[#E2E8F0] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F3D5E] transition-all"
              style={{ width: `${reviewedPct}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-[#5B6B7F]">
            {allergyRows.length} allergy · {amsActionCount} AMS · {tdmDueCount} TDM due
          </p>
        </div>
      </div>

      {/* Allergy & Cross-Reactivity Conflict Alerts */}
      {allergyRows.length > 0 && (
        <section className="bg-[#FEF2F2] border border-[#FECACA] rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#FECACA] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#991B1B]">
                Allergy &amp; Class Cross-Reactivity Alerts ({allergyRows.length})
              </h3>
            </div>
            <span className="text-[11px] font-mono text-[#991B1B]">
              Verify against bedside chart before administration
            </span>
          </div>
          <div className="divide-y divide-[#FECACA]/80">
            {allergyRows.map(({ key, patient, conflict }) => (
              <div
                key={key}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono font-semibold text-[#0F172A]">
                      {patient.bed_token}
                    </span>
                    <span className="text-[#991B1B] font-semibold">
                      {conflict.allergen} → {conflict.medication}
                    </span>
                    <span className="font-mono text-[11px] text-[#7F1D1D]">
                      {conflict.match_type.replace('_', ' ')} · {conflict.severity}
                    </span>
                  </div>
                  <p className="text-[#7F1D1D] mt-0.5">{conflict.guidance}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectPatient(patient)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#991B1B] bg-white border border-[#FCA5A5] rounded hover:bg-[#FEE2E2] cursor-pointer shrink-0"
                >
                  Open Bed
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filters Toolbar */}
      <div className="bg-white border border-[#DDE3EA] rounded-md p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bed, drug, or interaction"
            aria-label="Search medication audits"
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-[#CBD5E1] rounded-md bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F3D5E]/20 focus:border-[#0F3D5E]"
          />
        </div>

        <select
          aria-label="Filter by facility"
          value={facilityFilter}
          onChange={(e) => setFacilityFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs font-medium border border-[#CBD5E1] rounded-md bg-white text-[#334155]"
        >
          <option value="ALL">All Facilities</option>
          {synthesis.facility_summaries.map((f) => (
            <option key={f.facility_id} value={f.facility_id}>
              {f.facility_id} ({f.tier})
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by audit category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | DrugAuditCategory)}
          className="px-2.5 py-1.5 text-xs font-medium border border-[#CBD5E1] rounded-md bg-white text-[#334155]"
        >
          <option value="ALL">All Categories</option>
          {categoriesPresent.map((c) => (
            <option key={c} value={c}>
              {drugAuditCategoryLabel(c)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value as 'ALL' | 'HIGH' | 'MODERATE' | 'LOW')}
          className="px-2.5 py-1.5 text-xs font-medium border border-[#CBD5E1] rounded-md bg-white text-[#334155]"
        >
          <option value="ALL">All Severities</option>
          <option value="HIGH">High</option>
          <option value="MODERATE">Moderate</option>
          <option value="LOW">Low</option>
        </select>

        <select
          aria-label="Filter by review status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'OPEN' | 'REVIEWED')}
          className="px-2.5 py-1.5 text-xs font-medium border border-[#CBD5E1] rounded-md bg-white text-[#334155]"
        >
          <option value="ALL">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="REVIEWED">Reviewed</option>
        </select>
      </div>

      {/* Audit Table */}
      <div className="bg-white border border-[#DDE3EA] rounded-md overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-[#5B6B7F]">
            No medication-safety flags match the active filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DDE3EA] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-[#5B6B7F]">
                  <th className="py-2.5 px-4 w-12">Done</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Bed / Facility</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Audit Category</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Severity</th>
                  <th className="py-2.5 px-3">Active Agents</th>
                  <th className="py-2.5 px-3">Trigger &amp; Pharmacist Action</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {filteredRows.map((row) => (
                  <tr
                    key={row.audit.id}
                    className={`transition-colors ${row.reviewed ? 'bg-[#F8FAFC]/80 text-[#64748B]' : 'hover:bg-[#F8FAFC]'}`}
                  >
                    <td className="py-3 px-4 align-top">
                      <button
                        type="button"
                        onClick={() => onToggleAuditReviewed(row.bedKey, row.audit.id)}
                        aria-label={`Mark ${row.patient.bed_token} ${drugAuditCategoryLabel(row.audit.category)} as ${row.reviewed ? 'open' : 'reviewed'}`}
                        aria-pressed={row.reviewed}
                        className="p-0.5 text-[#0F3D5E] hover:text-[#0B2E47] cursor-pointer"
                      >
                        {row.reviewed ? (
                          <CheckSquare className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
                        ) : (
                          <Square className="w-4 h-4 text-[#94A3B8]" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-[#0F172A]">
                        {row.patient.bed_token}
                      </div>
                      <div className="text-[11px] text-[#5B6B7F] mt-0.5">
                        {row.patient.facility_id} ·{' '}
                        <span className={riskTierTextClass(row.patient.risk_tier)}>
                          {row.patient.risk_tier}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <span className="text-xs font-semibold text-[#0F172A]">
                        {drugAuditCategoryLabel(row.audit.category)}
                      </span>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <span
                        className={`text-xs font-mono font-semibold ${
                          row.audit.severity === 'HIGH'
                            ? 'text-[#B91C1C]'
                            : row.audit.severity === 'MODERATE'
                              ? 'text-[#B45309]'
                              : 'text-[#475569]'
                        }`}
                      >
                        {row.audit.severity}
                      </span>
                    </td>
                    <td className="py-3 px-3 align-top">
                      <p className="text-xs font-medium text-[#0F172A] leading-snug">
                        {row.audit.drugs.join(', ')}
                      </p>
                      <p className="text-[11px] font-mono text-[#5B6B7F] mt-0.5 tabular-nums">
                        {row.audit.trigger}
                      </p>
                    </td>
                    <td className="py-3 px-3 align-top max-w-[360px]">
                      <p className={`text-xs leading-snug ${row.reviewed ? 'line-through' : 'text-[#334155]'}`}>
                        {row.audit.finding}
                      </p>
                      <p className="text-[11px] text-[#0F3D5E] mt-1 leading-snug">
                        Action: {row.audit.pharmacist_action}
                      </p>
                    </td>
                    <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectPatient(row.patient)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0F3D5E] hover:underline cursor-pointer"
                      >
                        <span>Open Bed</span>
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Drug-Renal Matrix per Patient */}
      <section className="bg-white border border-[#DDE3EA] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#DDE3EA] bg-[#F8FAFC]">
          <h3 className="font-display text-sm font-semibold text-[#0F172A]">
            Renal &amp; Organ Clearance Snapshot by Bed
          </h3>
          <p className="text-xs text-[#5B6B7F] mt-0.5">
            Active medication list cross-referenced against creatinine, urine output, platelets, and bilirubin (missing values shown explicitly).
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DDE3EA] text-[11px] font-semibold uppercase tracking-wide text-[#5B6B7F]">
                <th className="py-2 px-4 whitespace-nowrap">Bed</th>
                <th className="py-2 px-3 whitespace-nowrap">Cr (mg/dL)</th>
                <th className="py-2 px-3 whitespace-nowrap">CrCl (mL/min)</th>
                <th className="py-2 px-3 whitespace-nowrap">UOP (mL/kg/h)</th>
                <th className="py-2 px-3 whitespace-nowrap">Plt (×10⁹/L)</th>
                <th className="py-2 px-3 whitespace-nowrap">AMS Check</th>
                <th className="py-2 px-3 whitespace-nowrap">TDM Track</th>
                <th className="py-2 px-3">Active Medications</th>
                <th className="py-2 px-4 text-right whitespace-nowrap">Flags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-xs">
              {synthesis.patient_assessments.map((pt) => {
                const cr = pt.labs_snapshot.creatinine_mg_dl;
                const uop = pt.vitals_snapshot.urine_output_ml_kg_hr;
                const plt = pt.labs_snapshot.platelets_10e9_l;
                const ams = pt.ams_checkpoint;
                const amsTone =
                  ams.status === 'OVERDUE_72H'
                    ? 'text-[#B91C1C] font-semibold'
                    : ams.status === 'DUE_72H' || ams.status === 'DUE_48H'
                      ? 'text-[#B45309] font-semibold'
                      : 'text-[#475569]';
                return (
                  <tr
                    key={`${pt.facility_id}::${pt.bed_token}`}
                    onClick={() => onSelectPatient(pt)}
                    className="hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    <td className="py-2.5 px-4 whitespace-nowrap font-mono font-semibold text-[#0F172A]">
                      <div>{pt.bed_token}</div>
                      {pt.allergy_conflicts.length > 0 && (
                        <div className="text-[10px] text-[#B91C1C] font-semibold">
                          {pt.allergy_conflicts.length} allergy alert
                        </div>
                      )}
                    </td>
                    <td className={`py-2.5 px-3 font-mono tabular-nums ${typeof cr === 'number' && cr >= 2 ? 'text-[#B91C1C] font-semibold' : typeof cr === 'number' && cr >= 1.5 ? 'text-[#B45309] font-medium' : 'text-[#334155]'}`}>
                      {typeof cr === 'number' ? cr.toFixed(2) : 'MISSING'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                      {pt.crcl.crcl_ml_min !== null ? (
                        <span
                          className={
                            pt.crcl.status === 'CRITICAL' || pt.crcl.status === 'SEVERE'
                              ? 'text-[#B91C1C] font-semibold'
                              : pt.crcl.status === 'MODERATE'
                                ? 'text-[#B45309] font-medium'
                                : 'text-[#334155]'
                          }
                        >
                          {pt.crcl.crcl_ml_min}
                        </span>
                      ) : (
                        <span className="text-[#B45309] text-[11px]" title={`Missing: ${pt.crcl.missing_inputs.join(', ')}`}>
                          MISSING ({pt.crcl.missing_inputs.join('/')})
                        </span>
                      )}
                    </td>
                    <td className={`py-2.5 px-3 font-mono tabular-nums ${typeof uop === 'number' && uop < 0.5 ? 'text-[#B91C1C] font-semibold' : 'text-[#334155]'}`}>
                      {typeof uop === 'number' ? uop.toFixed(2) : 'MISSING'}
                    </td>
                    <td className={`py-2.5 px-3 font-mono tabular-nums ${typeof plt === 'number' && plt < 50 ? 'text-[#B91C1C] font-semibold' : typeof plt === 'number' && plt < 100 ? 'text-[#B45309] font-medium' : 'text-[#334155]'}`}>
                      {typeof plt === 'number' ? Math.round(plt) : 'MISSING'}
                    </td>
                    <td className={`py-2.5 px-3 font-mono text-[11px] whitespace-nowrap ${amsTone}`}>
                      {ams.status === 'NO_ANTIMICROBIAL'
                        ? '—'
                        : `${ams.status.replace(/_/g, ' ')}${ams.therapy_days !== null ? ` (D${ams.therapy_days})` : ''}`}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">
                      {pt.tdm_tracker.status === 'NOT_APPLICABLE' ? (
                        <span className="text-[#94A3B8]">—</span>
                      ) : (
                        <span
                          className={
                            pt.tdm_tracker.status === 'URGENT_AKI_TDM'
                              ? 'text-[#B91C1C] font-semibold'
                              : pt.tdm_tracker.status === 'DUE_TROUGH'
                                ? 'text-[#B45309] font-semibold'
                                : 'text-[#0F3D5E]'
                          }
                          title={pt.tdm_tracker.next_action}
                        >
                          {pt.tdm_tracker.status === 'URGENT_AKI_TDM'
                            ? 'URGENT AKI'
                            : pt.tdm_tracker.status === 'DUE_TROUGH'
                              ? 'DUE TROUGH'
                              : 'BASELINE'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[#334155]">
                      {pt.active_medications.length > 0 ? pt.active_medications.join(', ') : <span className="text-[#94A3B8]">Not listed</span>}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {pt.drug_audits.length > 0 ? (
                        <span className={pt.drug_audits.some((d) => d.severity === 'HIGH') ? 'text-[#B91C1C]' : 'text-[#B45309]'}>
                          {pt.drug_audits.length}
                        </span>
                      ) : (
                        <span className="text-[#15803D]">0</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
