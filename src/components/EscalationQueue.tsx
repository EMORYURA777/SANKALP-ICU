import { useMemo, useState } from 'react';
import { Search, ChevronRight, Printer } from 'lucide-react';
import type { FacilitySummary, PatientAssessment, RiskTier, Trajectory } from '../engine/types';
import { riskTierSurfaceClass, trajectoryLabel, trajectoryTextClass } from './formatters';

interface EscalationQueueProps {
  patients: PatientAssessment[];
  facilities: FacilitySummary[];
  initialFacility?: string;
  initialTier?: RiskTier | 'ALL';
  onSelectPatient: (patient: PatientAssessment) => void;
  onOpenRoster?: (filteredPatients: PatientAssessment[], scopeLabel: string) => void;
}

const TIER_FILTERS: (RiskTier | 'ALL')[] = ['ALL', 'CRITICAL', 'HIGH', 'MODERATE', 'LOW'];

export function EscalationQueue({
  patients,
  facilities,
  initialFacility = 'ALL',
  initialTier = 'ALL',
  onSelectPatient,
  onOpenRoster,
}: EscalationQueueProps) {
  const [tierFilter, setTierFilter] = useState<RiskTier | 'ALL'>(initialTier);
  const [facilityFilter, setFacilityFilter] = useState<string>(initialFacility);
  const [trajectoryFilter, setTrajectoryFilter] = useState<Trajectory | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return patients.filter((p) => {
      if (tierFilter !== 'ALL' && p.risk_tier !== tierFilter) return false;
      if (facilityFilter !== 'ALL' && p.facility_id !== facilityFilter) return false;
      if (trajectoryFilter !== 'ALL' && p.trajectory !== trajectoryFilter) return false;
      if (q) {
        const hay = `${p.bed_token} ${p.facility_id} ${p.facility_name} ${p.primary_syndrome} ${p.vent_mode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [patients, tierFilter, facilityFilter, trajectoryFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      ALL: patients.length,
      CRITICAL: patients.filter((p) => p.risk_tier === 'CRITICAL').length,
      HIGH: patients.filter((p) => p.risk_tier === 'HIGH').length,
      MODERATE: patients.filter((p) => p.risk_tier === 'MODERATE').length,
      LOW: patients.filter((p) => p.risk_tier === 'LOW').length,
    };
  }, [patients]);

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <div className="bg-white border border-[#DDE3EA] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filter queue by risk tier"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F0F3F6] rounded-md"
        >
          {TIER_FILTERS.map((t) => {
            const active = tierFilter === t;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTierFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-[#5B6B7F] hover:text-[#0F172A]'
                }`}
              >
                {t === 'ALL' ? 'All' : t === 'MODERATE' ? 'MOD' : t} <span className="font-mono tabular-nums opacity-75">{counts[t]}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-initial min-w-[215px]">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bed or syndrome"
              aria-label="Search bed or syndrome"
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#CBD5E1] rounded-md bg-white text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-2 focus:outline-[#0F3D5E]"
            />
          </div>

          <select
            value={facilityFilter}
            onChange={(e) => setFacilityFilter(e.target.value)}
            aria-label="Filter by facility"
            className="px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-md bg-white text-[#0F172A] focus:outline-2 focus:outline-[#0F3D5E]"
          >
            <option value="ALL">All Facilities ({facilities.length})</option>
            {facilities.map((f) => (
              <option key={f.facility_id} value={f.facility_id}>
                {f.facility_id} ({f.tier})
              </option>
            ))}
          </select>

          <select
            value={trajectoryFilter}
            onChange={(e) => setTrajectoryFilter(e.target.value as Trajectory | 'ALL')}
            aria-label="Filter by trajectory"
            className="px-3 py-1.5 text-xs border border-[#CBD5E1] rounded-md bg-white text-[#0F172A] focus:outline-2 focus:outline-[#0F3D5E]"
          >
            <option value="ALL">All Trajectories</option>
            <option value="RAPID_DETERIORATION">Rapid Deterioration</option>
            <option value="DRIFTING">Drifting</option>
            <option value="STABLE">Stable</option>
            <option value="IMPROVING">Improving</option>
          </select>
        </div>
      </div>

      {/* Prioritized Queue Table */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E8EDF2] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Prioritized Patient Escalation Queue</h2>
            <span className="font-mono text-xs text-[#5B6B7F] tabular-nums">
              Showing {filtered.length} of {patients.length} beds · Ordered CRITICAL → LOW
            </span>
          </div>
          {onOpenRoster && (
            <button
              type="button"
              onClick={() => {
                const label = `${facilityFilter === 'ALL' ? 'All Facilities' : facilityFilter}${
                  tierFilter === 'ALL' ? '' : ` · ${tierFilter}`
                }`;
                onOpenRoster(filtered, label);
              }}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] bg-white rounded-md hover:bg-[#EAF1F6] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print Roster</span>
            </button>
          )}
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-[#334155]">No ICU beds match the selected filters.</p>
            <button
              type="button"
              onClick={() => {
                setTierFilter('ALL');
                setFacilityFilter('ALL');
                setTrajectoryFilter('ALL');
                setSearchQuery('');
              }}
              className="mt-3 px-4 py-2 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse min-w-[920px]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E8EDF2] text-left text-xs font-medium text-[#5B6B7F]">
                  <th className="py-2.5 px-4">Risk Tier</th>
                  <th className="py-2.5 px-3">Bed Token / Facility</th>
                  <th className="py-2.5 px-3">Syndrome / Support</th>
                  <th className="py-2.5 px-3 text-right">Score</th>
                  <th className="py-2.5 px-3 text-right">NEWS2 / SOFA</th>
                  <th className="py-2.5 px-3">Trajectory</th>
                  <th className="py-2.5 px-3">Top Adverse Deltas</th>
                  <th className="py-2.5 px-3 text-right">Missing / Conf</th>
                  <th className="py-2.5 px-4">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {filtered.map((p) => {
                  const significantWorsening = p.deltas.filter(
                    (d) => d.direction === 'WORSENING' && d.clinical_significance !== 'LOW'
                  );
                  const worsening = significantWorsening.slice(0, 2);
                  return (
                    <tr
                      key={`${p.facility_id}-${p.bed_token}`}
                      onClick={() => onSelectPatient(p)}
                      className="hover:bg-[#F5F8FA] transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`px-2 py-0.5 text-[11px] font-semibold rounded ${riskTierSurfaceClass(p.risk_tier)}`}>
                          {p.risk_tier}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-[#0F172A]">{p.bed_token}</div>
                        <div className="text-[11px] text-[#5B6B7F]">{p.facility_id} · {p.facility_tier}</div>
                      </td>
                      <td className="py-3 px-3 max-w-[230px]">
                        <div className="text-xs font-medium text-[#0F172A] truncate">{p.primary_syndrome}</div>
                        <div className="text-[11px] text-[#5B6B7F]">
                          {p.vent_mode === 'none' ? 'No vent' : p.vent_mode}
                          {p.vasopressor_mcg_kg_min ? ` · Vaso ${p.vasopressor_mcg_kg_min}` : ''}
                        </div>
                        {(p.scope_warnings.length > 0 || p.abg_interpretation.status === 'CRITICAL') && (
                          <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] font-mono font-semibold">
                            {p.scope_warnings.map((w) => (
                              <span key={w.scope} className="text-[#B45309]">
                                {w.scope === 'MATERNAL' ? 'MEOWS' : 'PEWS'} review
                              </span>
                            ))}
                            {p.abg_interpretation.status === 'CRITICAL' && (
                              <span className="text-[#B91C1C]">ABG critical</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-sm font-semibold tabular-nums text-[#0F172A] whitespace-nowrap">
                        {p.composite_risk_score}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-[#334155] whitespace-nowrap">
                        N{p.news2_score} · S{p.sofa_proxy_score} · q{p.qsofa_score}
                      </td>
                      <td className={`py-3 px-3 text-xs whitespace-nowrap ${trajectoryTextClass(p.trajectory)}`}>
                        {trajectoryLabel(p.trajectory)}
                      </td>
                      <td className="py-3 px-3 max-w-[210px]">
                        {worsening.length > 0 ? (
                          <div className="font-mono text-[11px] text-[#B91C1C] tabular-nums space-y-0.5">
                            {worsening.map((d) => (
                              <div key={d.parameter} className="truncate">
                                {d.parameter} {d.delta > 0 ? `+${d.delta}` : d.delta}{d.unit}
                              </div>
                            ))}
                          </div>
                        ) : p.bundle_gaps.length > 0 ? (
                          <div className="text-[11px] text-[#B45309] truncate">{p.bundle_gaps[0]}</div>
                        ) : (
                          <span className="text-[11px] text-[#64748B]">None recorded</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        <div className={p.missing_fields.length >= 4 ? 'text-[#B45309] font-semibold' : 'text-[#475569]'}>
                          {p.missing_fields.length} miss
                        </div>
                        <div className="text-[11px] text-[#5B6B7F]">{p.confidence_score.toFixed(2)}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectPatient(p);
                          }}
                          aria-label={`Audit bed ${p.bed_token}`}
                          className="inline-flex items-center gap-0.5 text-xs font-medium text-[#0F3D5E] hover:underline cursor-pointer"
                        >
                          <span>Review</span>
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
