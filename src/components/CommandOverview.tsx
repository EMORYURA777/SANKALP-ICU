import { ArrowRight, AlertTriangle, ShieldCheck } from 'lucide-react';
import type {
  CommandSynthesisResult,
  FacilitySummary,
  PatientAssessment,
  UserRoleView,
} from '../engine/types';
import { formatReportAge, oxygenStatusLabel, oxygenTextClass, riskTierBarClass, riskTierTextClass } from './formatters';

interface CommandOverviewProps {
  synthesis: CommandSynthesisResult;
  roleView?: UserRoleView;
  onNavigateQueue: (facilityId?: string, tier?: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW') => void;
  onNavigateHub: () => void;
  onSelectPatient: (patient: PatientAssessment) => void;
}

function statusLabel(s: FacilitySummary['status_summary']): { text: string; cls: string } {
  switch (s) {
    case 'CRITICAL_CAPACITY':
      return { text: 'Critical Load', cls: 'text-[#B91C1C] font-semibold' };
    case 'STRAINED':
      return { text: 'Strained', cls: 'text-[#B45309] font-semibold' };
    case 'WATCH':
      return { text: 'Watch', cls: 'text-[#0369A1] font-medium' };
    case 'STABLE':
      return { text: 'Stable', cls: 'text-[#15803D]' };
  }
}

export function CommandOverview({
  synthesis,
  roleView = 'NODAL_OFFICER',
  onNavigateQueue,
  onNavigateHub,
  onSelectPatient,
}: CommandOverviewProps) {
  const { equity_quality_kpis: kpis, facility_summaries: facilities, blind_spots: blindSpots, transfer_recommendations: transfers } = synthesis;
  const topCritical = synthesis.patient_assessments.slice(0, 3);
  const roleLabel =
    roleView === 'INTENSIVIST'
      ? 'Intensivist clinical briefing'
      : roleView === 'PHARMACIST'
        ? 'Clinical pharmacist safety briefing'
        : 'State Nodal Officer summary';
  const scopeWarningCount = synthesis.patient_assessments.filter((p) => p.scope_warnings.length > 0).length;

  return (
    <div className="space-y-8">
      {/* Executive Command Brief */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-4 border-b border-[#E8EDF2]">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A]">Executive Command Brief</h2>
            <p className="text-xs text-[#5B6B7F] mt-0.5">
              {roleLabel} · {synthesis.dataset_label} · {kpis.total_facilities} facilities · {kpis.total_patients} ICU bed tokens
              {scopeWarningCount > 0 ? ` · ${scopeWarningCount} PEWS/MEOWS scope check${scopeWarningCount === 1 ? '' : 's'}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#475569]">
            <ShieldCheck className="w-4 h-4 text-[#0F3D5E]" aria-hidden="true" />
            <span>
              {synthesis.governance_audit.total_redactions > 0
                ? `${synthesis.governance_audit.total_redactions} PII item(s) redacted at intake`
                : 'Zero prohibited PII retained'}
            </span>
          </div>
        </div>
        <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#1E293B]">
          {synthesis.executive_brief.map((bullet, idx) => (
            <li key={idx} className="flex items-start gap-3">
              <span className="font-mono text-xs text-[#5B6B7F] tabular-nums pt-0.5 shrink-0">
                0{idx + 1}.
              </span>
              <span>{bullet}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Key Metrics Strip (flat, hairline-separated) */}
      <section
        aria-label="Systemic ICU KPIs"
        className="bg-white border border-[#DDE3EA] rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E8EDF2]"
      >
        <button
          type="button"
          onClick={() => onNavigateQueue(undefined, 'CRITICAL')}
          className="text-left p-5 hover:bg-[#F8FAFC] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0F3D5E] focus-visible:outline-offset-[-2px]"
        >
          <p className="text-xs font-medium text-[#5B6B7F]">Critical Escalation Queue</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#B91C1C]">
            {kpis.critical_patients}
          </p>
          <p className="mt-1 text-xs text-[#475569] tabular-nums">
            {kpis.high_patients} high · {kpis.standardized_mortality_flags} mortality flag{kpis.standardized_mortality_flags === 1 ? '' : 's'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateHub()}
          className="text-left p-5 hover:bg-[#F8FAFC] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0F3D5E] focus-visible:outline-offset-[-2px]"
        >
          <p className="text-xs font-medium text-[#5B6B7F]">Hub-and-Spoke Referrals</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#0F172A]">
            {transfers.length}
          </p>
          <p className="mt-1 text-xs text-[#475569] tabular-nums">
            {transfers.filter((t) => t.priority === 'IMMEDIATE').length} immediate · {kpis.strained_facilities_count} strained site{kpis.strained_facilities_count === 1 ? '' : 's'}
          </p>
        </button>

        <div className="p-5">
          <p className="text-xs font-medium text-[#5B6B7F]">Pharmacist Rx Safety &amp; Bundles</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#B45309]">
            {kpis.total_drug_audits}
          </p>
          <p className="mt-1 text-xs text-[#475569] tabular-nums">
            {kpis.high_severity_drug_audits} high severity · {kpis.sepsis_bundle_gap_count} sepsis gap{kpis.sepsis_bundle_gap_count === 1 ? '' : 's'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#5B6B7F]">Data Integrity & Confidence</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#0F3D5E]">
            {kpis.avg_confidence_score.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-[#475569] tabular-nums">
            {kpis.overall_missing_lab_rate_pct}% labs missing · {kpis.stale_facilities_count} stale feed{kpis.stale_facilities_count === 1 ? '' : 's'}
          </p>
        </div>
      </section>

      {/* Facility Risk Heatmap Table */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-[#E8EDF2]">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Facility Risk Heatmap</h2>
            <p className="text-xs text-[#5B6B7F] mt-0.5">
              Ordered by critical patient load, median composite risk score, and bed occupancy
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateHub}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F3D5E] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Open Hub-and-Spoke Map</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E8EDF2] text-left text-xs font-medium text-[#5B6B7F]">
                <th className="py-2.5 px-4">Facility</th>
                <th className="py-2.5 px-3">Tier</th>
                <th className="py-2.5 px-3 text-right">Occupancy</th>
                <th className="py-2.5 px-3 text-right">Crit / High</th>
                <th className="py-2.5 px-3">Median Risk</th>
                <th className="py-2.5 px-3">Staffing</th>
                <th className="py-2.5 px-3">Oxygen / Vents</th>
                <th className="py-2.5 px-3 text-right">Bundles</th>
                <th className="py-2.5 px-3 text-right">Report Age</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {facilities.map((f) => {
                const st = statusLabel(f.status_summary);
                const riskBarColor =
                  f.median_risk_score >= 60
                    ? 'bg-[#B91C1C]'
                    : f.median_risk_score >= 40
                      ? 'bg-[#B45309]'
                      : 'bg-[#0F3D5E]';
                return (
                  <tr
                    key={f.facility_id}
                    onClick={() => onNavigateQueue(f.facility_id)}
                    className="hover:bg-[#F5F8FA] transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#0F172A]">{f.facility_name}</div>
                      <div className="font-mono text-[11px] text-[#5B6B7F]">{f.facility_id} · {f.district}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[#334155]">{f.tier}</td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                      <span className={f.occupancy_pct >= 90 ? 'text-[#B91C1C] font-semibold' : 'text-[#0F172A]'}>
                        {f.occupancy_pct}%
                      </span>
                      <span className="text-[#5B6B7F]"> ({f.active_icu_beds}/{f.total_icu_beds})</span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                      <span className={f.critical_count > 0 ? 'text-[#B91C1C] font-semibold' : 'text-[#5B6B7F]'}>
                        {f.critical_count}
                      </span>
                      <span className="text-[#94A3B8]"> / </span>
                      <span className={f.high_count > 0 ? 'text-[#B45309] font-semibold' : 'text-[#5B6B7F]'}>
                        {f.high_count}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1.5 bg-[#E2E8F0] rounded-sm overflow-hidden shrink-0">
                          <div
                            className={`h-full ${riskBarColor}`}
                            style={{ width: `${Math.min(100, f.median_risk_score)}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[#0F172A]">
                          {f.median_risk_score}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs tabular-nums">
                      <span className={f.staffing_strain_flag ? 'text-[#B45309] font-semibold' : 'text-[#334155]'}>
                        1:{f.nurse_to_patient_ratio.toFixed(1)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <div className={oxygenTextClass(f.oxygen_status)}>{oxygenStatusLabel(f.oxygen_status)}</div>
                      <div className="font-mono text-[11px] text-[#5B6B7F] tabular-nums">
                        {f.ventilator_avail} vent free
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-[#334155]">
                      {f.bundle_compliance_pct !== null ? `${f.bundle_compliance_pct}%` : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                      <span className={f.stale_flag ? 'text-[#B91C1C] font-semibold' : 'text-[#475569]'}>
                        {formatReportAge(f.minutes_since_last_report)}
                      </span>
                    </td>
                    <td className={`py-3 px-4 text-xs whitespace-nowrap ${st.cls}`}>{st.text}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Two-Column Operational Split: Top Priority Patients + Cross-Facility Blind Spots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Top Priority Beds */}
        <section className="bg-white border border-[#DDE3EA] rounded-lg flex flex-col">
          <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[#E8EDF2]">
            <h2 className="text-base font-semibold text-[#0F172A]">Highest-Acuity Beds</h2>
            <button
              type="button"
              onClick={() => onNavigateQueue()}
              className="text-xs font-medium text-[#0F3D5E] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View full queue
            </button>
          </div>
          <div className="divide-y divide-[#EEF2F6] flex-1">
            {topCritical.map((pt) => (
              <button
                key={`${pt.facility_id}-${pt.bed_token}`}
                type="button"
                onClick={() => onSelectPatient(pt)}
                className="w-full text-left px-6 py-4 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono text-sm font-semibold text-[#0F172A]">{pt.bed_token}</span>
                    <span className="mx-2 text-[#CBD5E1]" aria-hidden="true">·</span>
                    <span className="text-xs text-[#475569]">{pt.facility_id}</span>
                  </div>
                  <span className={`text-xs whitespace-nowrap shrink-0 ${riskTierTextClass(pt.risk_tier)}`}>
                    {pt.risk_tier} · {pt.composite_risk_score}
                  </span>
                </div>
                <p className="text-xs text-[#334155] mt-1">{pt.primary_syndrome}</p>
                <div className="mt-2 h-1 bg-[#E2E8F0] rounded-sm overflow-hidden">
                  <div
                    className={`h-full ${riskTierBarClass(pt.risk_tier)}`}
                    style={{ width: `${pt.composite_risk_score}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[#5B6B7F] tabular-nums">
                  <span>NEWS2 {pt.news2_score}</span>
                  <span>SOFA-p {pt.sofa_proxy_score}</span>
                  <span>Conf {pt.confidence_score.toFixed(2)}</span>
                  <span>{pt.missing_fields.length} missing</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Cross-Facility Blind Spots */}
        <section className="bg-white border border-[#DDE3EA] rounded-lg flex flex-col">
          <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[#E8EDF2]">
            <h2 className="text-base font-semibold text-[#0F172A]">Cross-Facility Blind Spots</h2>
            <span className="font-mono text-xs text-[#5B6B7F] tabular-nums">{blindSpots.length} active</span>
          </div>
          <div className="divide-y divide-[#EEF2F6] flex-1 max-h-[360px] overflow-y-auto">
            {blindSpots.length === 0 ? (
              <div className="px-6 py-10 text-sm text-[#5B6B7F]">
                No reporting staleness, missing-lab thresholds, or oxygen/ventilator bottlenecks detected.
              </div>
            ) : (
              blindSpots.map((b) => (
                <div key={b.id} className="px-6 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${b.severity === 'HIGH' ? 'text-[#B91C1C]' : 'text-[#B45309]'}`}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-semibold text-[#0F172A] truncate">
                        {b.facility_id} · {b.category === 'OXYGEN_VENT_BOTTLENECK'
                          ? 'Oxygen & Vent Bottleneck'
                          : b.category === 'STALE_REPORTING'
                            ? 'Stale Reporting'
                            : b.category === 'MISSING_LABS'
                              ? 'Missing Labs'
                              : b.category === 'STAFFING_STRAIN'
                                ? 'Staffing Strain'
                                : 'Equipment Alert'}
                      </span>
                    </div>
                    <span className={`font-mono text-[11px] whitespace-nowrap shrink-0 tabular-nums ${b.severity === 'HIGH' ? 'text-[#B91C1C] font-semibold' : 'text-[#B45309]'}`}>
                      {b.metric}
                    </span>
                  </div>
                  <p className="text-xs text-[#475569] mt-1 leading-relaxed">{b.detail}</p>
                  <p className="text-[11px] text-[#0F3D5E] mt-1">{b.recommended_action}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Equity & Quality KPIs Strip */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg px-6 py-4">
        <h2 className="text-sm font-semibold text-[#0F172A] mb-3">Equity & Quality Benchmarks</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-[#5B6B7F]">Sepsis Bundle Adherence</div>
            <div className="font-mono text-base font-semibold text-[#0F172A] mt-0.5 tabular-nums">
              {kpis.avg_sepsis_bundle_pct !== null ? `${kpis.avg_sepsis_bundle_pct}%` : 'Undocumented'}
            </div>
          </div>
          <div>
            <div className="text-[#5B6B7F]">Ventilator / VAP Bundle</div>
            <div className="font-mono text-base font-semibold text-[#0F172A] mt-0.5 tabular-nums">
              {kpis.avg_vent_bundle_pct !== null ? `${kpis.avg_vent_bundle_pct}%` : 'Undocumented'}
            </div>
          </div>
          <div>
            <div className="text-[#5B6B7F]">Pharmacist Rx Audit Flags</div>
            <div className="font-mono text-base font-semibold text-[#0F172A] mt-0.5 tabular-nums">
              {kpis.total_drug_audits} open ({kpis.high_severity_drug_audits} high)
            </div>
          </div>
          <div>
            <div className="text-[#5B6B7F]">Equipment Maintenance Alerts</div>
            <div className="font-mono text-base font-semibold text-[#0F172A] mt-0.5 tabular-nums">
              {kpis.equipment_alerts_count} active
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
