import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Cloud,
  GitCompareArrows,
  LogIn,
  Minus,
  RefreshCw,
} from 'lucide-react';
import { MONSOON_SURGE_PREV_SHIFT } from '../engine/scenarios';
import { compareShifts } from '../engine/shiftComparison';
import { runCommandSynthesis } from '../engine/synthesis';
import type {
  CommandSynthesisResult,
  FacilityRecord,
  PatientRecord,
  RiskTier,
} from '../engine/types';
import {
  listUserShifts,
  loadShiftById,
  type SavedShiftSummary,
} from '../lib/firestoreShifts';
import { useFirebaseAuth } from './FirebaseProvider';

interface ShiftComparisonViewProps {
  currentSynthesis: CommandSynthesisResult;
  onSelectPatient: (facilityId: string, bedToken: string) => void;
}

const PRESET_BASELINE_ID = '__preset_t8h__';
const CURRENT_WORKSPACE_ID = '__current_workspace__';

const TIER_ORDER: RiskTier[] = ['CRITICAL', 'HIGH', 'MODERATE', 'LOW'];
const TIER_COLORS: Record<RiskTier, string> = {
  CRITICAL: '#B91C1C',
  HIGH: '#B45309',
  MODERATE: '#0369A1',
  LOW: '#15803D',
};

function fmtSigned(n: number | null, suffix = ''): string {
  if (n === null) return '—';
  if (n === 0) return `0${suffix}`;
  return `${n > 0 ? '+' : ''}${n}${suffix}`;
}

function DeltaBadge({
  value,
  adversePositive = true,
  suffix = '',
}: {
  value: number | null;
  adversePositive?: boolean;
  suffix?: string;
}) {
  if (value === null) return <span className="font-mono text-ink-muted">—</span>;
  if (value === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 font-mono tabular-nums text-ink-muted">
        <Minus className="w-3 h-3" />0{suffix}
      </span>
    );
  }
  const isBad = adversePositive ? value > 0 : value < 0;
  const Icon = value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 font-mono font-semibold tabular-nums ${
        isBad ? 'text-[#B91C1C]' : 'text-[#15803D]'
      }`}
    >
      <Icon className="w-3 h-3" />
      {value > 0 ? '+' : ''}
      {value}
      {suffix}
    </span>
  );
}

export function ShiftComparisonView({
  currentSynthesis,
  onSelectPatient,
}: ShiftComparisonViewProps) {
  const { user, signInWithGoogle } = useFirebaseAuth();
  const [cloudShifts, setCloudShifts] = useState<SavedShiftSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [baselineId, setBaselineId] = useState<string>(PRESET_BASELINE_ID);
  const [targetId, setTargetId] = useState<string>(CURRENT_WORKSPACE_ID);
  const [loadedBaseline, setLoadedBaseline] = useState<CommandSynthesisResult | null>(null);
  const [loadedTarget, setLoadedTarget] = useState<CommandSynthesisResult | null>(null);
  const [changeFilter, setChangeFilter] = useState<string>('ALL');

  const presetBaselineSynthesis = useMemo(
    () =>
      runCommandSynthesis({
        datasetLabel: MONSOON_SURGE_PREV_SHIFT.dataset_label,
        facilities: MONSOON_SURGE_PREV_SHIFT.facilities as FacilityRecord[],
        patients: MONSOON_SURGE_PREV_SHIFT.patients as PatientRecord[],
        piiRedactions: [],
        detectedFormats: ['JSON'],
        generatedAtIso: MONSOON_SURGE_PREV_SHIFT.generated_at_iso,
      }),
    []
  );

  const refreshCloudList = useCallback(async () => {
    if (!user) {
      setCloudShifts([]);
      return;
    }
    setLoadingList(true);
    setCloudError(null);
    try {
      const items = await listUserShifts();
      setCloudShifts(items);
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Unable to load saved cloud shifts.');
    } finally {
      setLoadingList(false);
    }
  }, [user]);

  useEffect(() => {
    void refreshCloudList();
  }, [refreshCloudList]);

  useEffect(() => {
    let active = true;
    const loadSelected = async () => {
      const needBaseline = baselineId !== PRESET_BASELINE_ID && baselineId !== CURRENT_WORKSPACE_ID;
      const needTarget = targetId !== PRESET_BASELINE_ID && targetId !== CURRENT_WORKSPACE_ID;
      if (!needBaseline && !needTarget) {
        setLoadedBaseline(null);
        setLoadedTarget(null);
        return;
      }
      setLoadingDocs(true);
      setCloudError(null);
      try {
        const [bDoc, tDoc] = await Promise.all([
          needBaseline ? loadShiftById(baselineId) : Promise.resolve(null),
          needTarget ? loadShiftById(targetId) : Promise.resolve(null),
        ]);
        if (!active) return;
        setLoadedBaseline(
          bDoc
            ? runCommandSynthesis({
                datasetLabel: bDoc.shiftLabel,
                facilities: bDoc.facilities,
                patients: bDoc.patients,
                piiRedactions: [],
                detectedFormats: bDoc.sourceFormats,
                generatedAtIso: bDoc.updatedAtIso ?? new Date().toISOString(),
              })
            : null
        );
        setLoadedTarget(
          tDoc
            ? runCommandSynthesis({
                datasetLabel: tDoc.shiftLabel,
                facilities: tDoc.facilities,
                patients: tDoc.patients,
                piiRedactions: [],
                detectedFormats: tDoc.sourceFormats,
                generatedAtIso: tDoc.updatedAtIso ?? new Date().toISOString(),
              })
            : null
        );
      } catch (err) {
        if (!active) return;
        setCloudError(err instanceof Error ? err.message : 'Failed to load selected cloud shift.');
      } finally {
        if (active) setLoadingDocs(false);
      }
    };
    void loadSelected();
    return () => {
      active = false;
    };
  }, [baselineId, targetId]);

  const resolvedBaseline =
    baselineId === PRESET_BASELINE_ID
      ? presetBaselineSynthesis
      : baselineId === CURRENT_WORKSPACE_ID
        ? currentSynthesis
        : loadedBaseline ?? presetBaselineSynthesis;

  const resolvedTarget =
    targetId === CURRENT_WORKSPACE_ID
      ? currentSynthesis
      : targetId === PRESET_BASELINE_ID
        ? presetBaselineSynthesis
        : loadedTarget ?? currentSynthesis;

  const delta = useMemo(
    () => compareShifts(resolvedBaseline, resolvedTarget),
    [resolvedBaseline, resolvedTarget]
  );

  const filteredPatients = useMemo(() => {
    if (changeFilter === 'ALL') return delta.patient_deltas;
    return delta.patient_deltas.filter((p) => p.change_type === changeFilter);
  }, [delta.patient_deltas, changeFilter]);

  const maxTierCount = Math.max(
    1,
    ...TIER_ORDER.flatMap((t) => [delta.baseline_tiers[t], delta.current_tiers[t]])
  );

  const currentBedKeySet = useMemo(
    () =>
      new Set(
        currentSynthesis.patient_assessments.map((p) => `${p.facility_id}::${p.bed_token}`)
      ),
    [currentSynthesis.patient_assessments]
  );

  return (
    <div className="space-y-5">
      {/* Selector & Cloud comparison bar */}
      <section className="bg-surface border border-border-hairline rounded-md p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GitCompareArrows className="w-4 h-4 text-command shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Shift-to-Shift Comparison &amp; Longitudinal Analytics
              </h2>
              <p className="text-xs text-ink-muted">
                Compare the active grid against the T-8h baseline preset or any two saved cloud shifts side by side.
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => void refreshCloudList()}
              disabled={loadingList}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-border-hairline rounded bg-white text-ink hover:bg-[#F0F3F6] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              Refresh Cloud Shifts ({cloudShifts.length})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-command text-white rounded hover:bg-command-hover cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in for Cloud Shifts
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <label className="block">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted mb-1">
              Baseline Shift (Earlier / Reference)
            </span>
            <select
              value={baselineId}
              onChange={(e) => setBaselineId(e.target.value)}
              className="w-full h-9 px-2.5 text-sm bg-white border border-border-hairline rounded text-ink focus:outline-none focus:border-command"
            >
              <option value={PRESET_BASELINE_ID}>Monsoon Surge Grid — T-8h Baseline (Preset)</option>
              <option value={CURRENT_WORKSPACE_ID}>Active Workspace — {currentSynthesis.dataset_label}</option>
              {cloudShifts.map((s) => (
                <option key={`b-${s.id}`} value={s.id}>
                  Cloud: {s.shiftLabel} ({s.patientCount} beds · {s.criticalCount} critical)
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted mb-1">
              Comparison Shift (Later / Target)
            </span>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full h-9 px-2.5 text-sm bg-white border border-border-hairline rounded text-ink focus:outline-none focus:border-command"
            >
              <option value={CURRENT_WORKSPACE_ID}>Active Workspace — {currentSynthesis.dataset_label}</option>
              <option value={PRESET_BASELINE_ID}>Monsoon Surge Grid — T-8h Baseline (Preset)</option>
              {cloudShifts.map((s) => (
                <option key={`t-${s.id}`} value={s.id}>
                  Cloud: {s.shiftLabel} ({s.patientCount} beds · {s.criticalCount} critical)
                </option>
              ))}
            </select>
          </label>
        </div>

        {!user && (
          <div className="flex items-center gap-2 text-xs text-ink-secondary bg-[#F8FAFC] border border-border-hairline rounded px-3 py-2">
            <Cloud className="w-3.5 h-3.5 text-command shrink-0" />
            <span>
              Viewing T-8h baseline preset vs active grid. Sign in with Google to compare any two saved Firestore shifts across devices.
            </span>
          </div>
        )}

        {loadingDocs && (
          <div className="text-xs font-mono text-command">Loading selected cloud shift snapshot…</div>
        )}
        {cloudError && (
          <div className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded px-3 py-2">
            {cloudError}
          </div>
        )}
      </section>

      {/* KPI Delta Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          {
            label: 'Critical Beds',
            curr: resolvedTarget.equity_quality_kpis.critical_patients,
            deltaVal: delta.kpi_deltas.critical,
            adversePositive: true,
          },
          {
            label: 'High-Risk Beds',
            curr: resolvedTarget.equity_quality_kpis.high_patients,
            deltaVal: delta.kpi_deltas.high,
            adversePositive: true,
          },
          {
            label: 'Active Referrals',
            curr: resolvedTarget.transfer_recommendations.length,
            deltaVal: delta.kpi_deltas.referrals,
            adversePositive: true,
          },
          {
            label: 'Drug-Audit Flags',
            curr: resolvedTarget.equity_quality_kpis.total_drug_audits,
            deltaVal: delta.kpi_deltas.drug_audits,
            adversePositive: true,
          },
          {
            label: 'Missing Lab Rate',
            curr: `${resolvedTarget.equity_quality_kpis.overall_missing_lab_rate_pct}%`,
            deltaVal: delta.kpi_deltas.missing_lab_pct,
            adversePositive: true,
            suffix: 'pp',
          },
          {
            label: 'Mean Confidence',
            curr: resolvedTarget.equity_quality_kpis.avg_confidence_score.toFixed(2),
            deltaVal: delta.kpi_deltas.avg_confidence,
            adversePositive: false,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-surface border border-border-hairline rounded-md p-3.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              {kpi.label}
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <span className="text-xl font-semibold font-mono tabular-nums text-ink">
                {kpi.curr}
              </span>
              <span className="text-xs">
                <DeltaBadge
                  value={kpi.deltaVal}
                  adversePositive={kpi.adversePositive}
                  suffix={kpi.suffix}
                />
              </span>
            </div>
          </div>
        ))}
      </section>

      {/* Risk-Tier Distribution Chart + Movement Counts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-surface border border-border-hairline rounded-md p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-ink">Risk-Tier Shift Distribution</h3>
            <div className="flex items-center gap-4 text-[11px] font-mono text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#CBD5E1] inline-block" />
                Baseline
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-command inline-block" />
                Target
              </span>
            </div>
          </div>

          <svg viewBox="0 0 480 176" className="w-full h-44" role="img" aria-label="Risk tier comparison bar chart">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const y = 138 - f * 112;
              return (
                <line
                  key={f}
                  x1={32}
                  y1={y}
                  x2={464}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeWidth={1}
                />
              );
            })}
            {TIER_ORDER.map((tier, idx) => {
              const xBase = 58 + idx * 102;
              const bVal = delta.baseline_tiers[tier];
              const cVal = delta.current_tiers[tier];
              const bH = Math.round((bVal / maxTierCount) * 112);
              const cH = Math.round((cVal / maxTierCount) * 112);
              return (
                <g key={tier}>
                  <rect x={xBase} y={138 - bH} width={28} height={bH} fill="#CBD5E1" rx={2} />
                  <text
                    x={xBase + 14}
                    y={133 - bH}
                    textAnchor="middle"
                    fontSize={11}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#475569"
                  >
                    {bVal}
                  </text>
                  <rect x={xBase + 34} y={138 - cH} width={28} height={cH} fill={TIER_COLORS[tier]} rx={2} />
                  <text
                    x={xBase + 48}
                    y={133 - cH}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#0F172A"
                  >
                    {cVal}
                  </text>
                  <text
                    x={xBase + 31}
                    y={158}
                    textAnchor="middle"
                    fontSize={11}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#334155"
                  >
                    {tier}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="lg:col-span-5 bg-surface border border-border-hairline rounded-md p-4 flex flex-col justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ink mb-2">Cohort Movement Summary</h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              Escalated requires +5 composite risk or +2 NEWS2 points between snapshots. Improved
              reflects -5 risk or -2 NEWS2 points.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
            <div className="border border-[#FECACA] bg-[#FEF2F2] rounded p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#B91C1C]">Escalated</div>
              <div className="text-2xl font-bold text-[#B91C1C] mt-0.5">{delta.escalated_count}</div>
            </div>
            <div className="border border-[#BBF7D0] bg-[#F0FDF4] rounded p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#15803D]">Improved</div>
              <div className="text-2xl font-bold text-[#15803D] mt-0.5">{delta.improved_count}</div>
            </div>
            <div className="border border-border-hairline bg-[#F8FAFC] rounded p-3">
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">New Admissions</div>
              <div className="text-2xl font-bold text-command mt-0.5">{delta.new_count}</div>
            </div>
            <div className="border border-border-hairline bg-[#F8FAFC] rounded p-3">
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">Discharged / Out</div>
              <div className="text-2xl font-bold text-ink-secondary mt-0.5">{delta.discharged_count}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Facility-by-Facility Shift Deltas */}
      <section className="bg-surface border border-border-hairline rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-border-hairline bg-[#F8FAFC]">
          <h3 className="text-sm font-semibold text-ink">Facility Capacity &amp; Acuity Shifts</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-ink-muted font-medium">
                <th className="py-2.5 px-4">Facility</th>
                <th className="py-2.5 px-3">Tier</th>
                <th className="py-2.5 px-3 text-right">Occupancy</th>
                <th className="py-2.5 px-3 text-right">Vents Free</th>
                <th className="py-2.5 px-3 text-right">Median Risk</th>
                <th className="py-2.5 px-3">O2 Status Shift</th>
                <th className="py-2.5 px-3 text-right">Nurse Ratio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline font-mono tabular-nums">
              {delta.facility_deltas.map((f) => (
                <tr key={f.facility_id} className="hover:bg-[#F8FAFC]">
                  <td className="py-2.5 px-4 font-sans">
                    <div className="font-medium text-ink">{f.facility_name}</div>
                    <div className="text-[11px] font-mono text-ink-muted">{f.facility_id}</div>
                  </td>
                  <td className="py-2.5 px-3 text-ink-secondary">{f.tier}</td>
                  <td className="py-2.5 px-3 text-right">
                    <div>
                      {f.occupancy_prev !== null ? `${f.occupancy_prev}%` : '—'} →{' '}
                      <strong>{f.occupancy_curr !== null ? `${f.occupancy_curr}%` : '—'}</strong>
                    </div>
                    <div className="text-[11px]">
                      <DeltaBadge value={f.occupancy_delta} adversePositive suffix="pp" />
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <div>
                      {f.vents_free_prev ?? '—'} → <strong>{f.vents_free_curr ?? '—'}</strong>
                    </div>
                    <div className="text-[11px]">
                      <DeltaBadge value={f.vents_free_delta} adversePositive={false} />
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <div>
                      {f.median_risk_prev ?? '—'} → <strong>{f.median_risk_curr ?? '—'}</strong>
                    </div>
                    <div className="text-[11px]">
                      <DeltaBadge value={f.median_risk_delta} adversePositive />
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-[11px]">
                    <span className="text-ink-muted">{f.oxygen_prev?.replace(/_/g, ' ') ?? '—'}</span>
                    {' → '}
                    <span
                      className={
                        f.oxygen_curr && f.oxygen_curr !== 'NORMAL'
                          ? 'text-[#B91C1C] font-semibold'
                          : 'text-[#15803D]'
                      }
                    >
                      {f.oxygen_curr?.replace(/_/g, ' ') ?? '—'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right text-ink-secondary">
                    {f.nurse_ratio_prev !== null ? `1:${f.nurse_ratio_prev.toFixed(1)}` : '—'} →{' '}
                    <strong>{f.nurse_ratio_curr !== null ? `1:${f.nurse_ratio_curr.toFixed(1)}` : '—'}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Patient-by-Patient Longitudinal Table */}
      <section className="bg-surface border border-border-hairline rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-border-hairline bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">
            Bed-Level Longitudinal Changes ({filteredPatients.length})
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {['ALL', 'ESCALATED', 'NEW_ADMISSION', 'IMPROVED', 'DISCHARGED', 'UNCHANGED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setChangeFilter(st)}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border cursor-pointer transition-colors ${
                  changeFilter === st
                    ? 'bg-command text-white border-command'
                    : 'bg-white text-ink-secondary border-border-hairline hover:bg-[#F0F3F6]'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-ink-muted font-medium">
                <th className="py-2.5 px-4">Bed Token</th>
                <th className="py-2.5 px-3">Syndrome</th>
                <th className="py-2.5 px-3">Change</th>
                <th className="py-2.5 px-3">Tier Shift</th>
                <th className="py-2.5 px-3 text-right">Risk Δ</th>
                <th className="py-2.5 px-3 text-right">NEWS2 Δ</th>
                <th className="py-2.5 px-3 text-right">SOFA Δ</th>
                <th className="py-2.5 px-3 text-right">Lactate Δ</th>
                <th className="py-2.5 px-3 text-right">Cr Δ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline font-mono tabular-nums">
              {filteredPatients.map((p) => {
                const canOpen = currentBedKeySet.has(p.bed_key);
                const changeColor =
                  p.change_type === 'ESCALATED'
                    ? 'text-[#B91C1C]'
                    : p.change_type === 'IMPROVED'
                      ? 'text-[#15803D]'
                      : p.change_type === 'NEW_ADMISSION'
                        ? 'text-command'
                        : 'text-ink-muted';
                return (
                  <tr
                    key={p.bed_key}
                    onClick={() => canOpen && onSelectPatient(p.facility_id, p.bed_token)}
                    className={canOpen ? 'hover:bg-[#EAF1F6]/50 cursor-pointer' : 'opacity-75'}
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-command">{p.bed_token}</div>
                      <div className="text-[11px] text-ink-muted">{p.facility_id}</div>
                    </td>
                    <td className="py-2.5 px-3 font-sans text-ink-secondary max-w-[220px] truncate">
                      {p.primary_syndrome}
                    </td>
                    <td className={`py-2.5 px-3 font-semibold ${changeColor}`}>
                      {p.change_type.replace('_', ' ')}
                    </td>
                    <td className="py-2.5 px-3 text-ink-secondary">
                      {p.tier_prev ?? '—'} → <strong className="text-ink">{p.tier_curr ?? '—'}</strong>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <DeltaBadge value={p.risk_delta} adversePositive />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <DeltaBadge value={p.news2_delta} adversePositive />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <DeltaBadge value={p.sofa_delta} adversePositive />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span
                        className={
                          p.lactate_delta === null
                            ? 'text-ink-muted'
                            : p.lactate_delta > 0
                              ? 'text-[#B91C1C] font-semibold'
                              : p.lactate_delta < 0
                                ? 'text-[#15803D] font-semibold'
                                : 'text-ink-muted'
                        }
                      >
                        {fmtSigned(p.lactate_delta)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span
                        className={
                          p.creatinine_delta === null
                            ? 'text-ink-muted'
                            : p.creatinine_delta > 0
                              ? 'text-[#B91C1C] font-semibold'
                              : p.creatinine_delta < 0
                                ? 'text-[#15803D] font-semibold'
                                : 'text-ink-muted'
                        }
                      >
                        {fmtSigned(p.creatinine_delta)}
                      </span>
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
