import type { ObservationPoint } from '../engine/types';

interface SeriesSpec {
  key: string;
  label: string;
  unit: string;
  getValue: (pt: ObservationPoint) => number | null | undefined;
  higherIsWorse: boolean;
  refLine?: number;
  decimals?: number;
}

const VITAL_SERIES: SeriesSpec[] = [
  { key: 'hr', label: 'Heart Rate', unit: 'bpm', getValue: (p) => p.vitals?.hr, higherIsWorse: true, refLine: 110, decimals: 0 },
  { key: 'rr', label: 'Resp. Rate', unit: '/min', getValue: (p) => p.vitals?.rr, higherIsWorse: true, refLine: 22, decimals: 0 },
  { key: 'sbp', label: 'Systolic BP', unit: 'mmHg', getValue: (p) => p.vitals?.sbp, higherIsWorse: false, refLine: 100, decimals: 0 },
  { key: 'spo2', label: 'SpO2', unit: '%', getValue: (p) => p.vitals?.spo2, higherIsWorse: false, refLine: 92, decimals: 0 },
];

const LAB_SERIES: SeriesSpec[] = [
  { key: 'lac', label: 'Lactate', unit: 'mmol/L', getValue: (p) => p.labs?.lactate_mmol_l, higherIsWorse: true, refLine: 2.0, decimals: 1 },
  { key: 'pf', label: 'PaO2/FiO2', unit: 'mmHg', getValue: (p) => p.labs?.pao2_fio2_ratio, higherIsWorse: false, refLine: 200, decimals: 0 },
  { key: 'cr', label: 'Creatinine', unit: 'mg/dL', getValue: (p) => p.labs?.creatinine_mg_dl, higherIsWorse: true, refLine: 1.5, decimals: 2 },
  { key: 'plt', label: 'Platelets', unit: '×10⁹/L', getValue: (p) => p.labs?.platelets_10e9_l, higherIsWorse: false, refLine: 100, decimals: 0 },
];

function TrendCard({ spec, history }: { spec: SeriesSpec; history: ObservationPoint[] }) {
  const points = history.map((obs, idx) => {
    const raw = spec.getValue(obs);
    return {
      idx,
      label: obs.label,
      value: typeof raw === 'number' && Number.isFinite(raw) ? raw : null,
    };
  });

  const valid = points.filter((p): p is { idx: number; label: string; value: number } => p.value !== null);
  const latest = valid.length > 0 ? valid[valid.length - 1] : null;
  const first = valid.length >= 2 ? valid[0] : null;
  const delta = latest && first ? latest.value - first.value : null;
  const isWorsening = delta !== null && (spec.higherIsWorse ? delta > 0.05 : delta < -0.05);
  const isImproving = delta !== null && (spec.higherIsWorse ? delta < -0.05 : delta > 0.05);

  const strokeColor = isWorsening ? '#B91C1C' : isImproving ? '#15803D' : '#0F3D5E';

  // Compute SVG geometry — strictly gap missing points without imputing!
  const width = 200;
  const height = 52;
  const padX = 12;
  const padY = 8;

  const scaleVals = valid.map((v) => v.value);
  if (spec.refLine !== undefined && valid.length > 0) scaleVals.push(spec.refLine);
  const minVal = scaleVals.length > 0 ? Math.min(...scaleVals) : 0;
  const maxVal = scaleVals.length > 0 ? Math.max(...scaleVals) : 1;
  const span = maxVal - minVal || Math.max(Math.abs(maxVal) * 0.2, 1);
  const yMin = minVal - span * 0.15;
  const yMax = maxVal + span * 0.15;

  const xForIdx = (idx: number) =>
    points.length <= 1 ? width / 2 : padX + (idx / (points.length - 1)) * (width - padX * 2);
  const yForVal = (val: number) =>
    height - padY - ((val - yMin) / (yMax - yMin)) * (height - padY * 2);

  // Build contiguous polyline segments broken cleanly across missing values
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let currentSeg: Array<{ x: number; y: number }> = [];
  for (const pt of points) {
    if (pt.value === null) {
      if (currentSeg.length > 0) {
        segments.push(currentSeg);
        currentSeg = [];
      }
    } else {
      currentSeg.push({ x: xForIdx(pt.idx), y: yForVal(pt.value) });
    }
  }
  if (currentSeg.length > 0) segments.push(currentSeg);

  const refY = spec.refLine !== undefined && valid.length > 0 ? yForVal(spec.refLine) : null;
  const dec = spec.decimals ?? 1;

  return (
    <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-medium text-[#475569]">{spec.label}</span>
        <span
          className={`font-mono text-xs font-semibold tabular-nums ${
            latest === null ? 'text-[#94A3B8]' : isWorsening ? 'text-[#B91C1C]' : isImproving ? 'text-[#15803D]' : 'text-[#0F172A]'
          }`}
        >
          {latest === null ? 'MISSING' : `${latest.value.toFixed(dec)}`}
          {latest !== null && <span className="ml-0.5 text-[10px] font-normal text-[#64748B]">{spec.unit}</span>}
        </span>
      </div>

      {valid.length === 0 ? (
        <div className="h-[52px] flex items-center justify-center text-[11px] text-[#94A3B8]">
          No recorded values
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-[52px] mt-1 overflow-visible"
          role="img"
          aria-label={`${spec.label} trajectory across ${points.length} observations`}
        >
          {refY !== null && refY >= 2 && refY <= height - 2 && (
            <line
              x1={padX}
              x2={width - padX}
              y1={refY}
              y2={refY}
              stroke="#CBD5E1"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          )}
          {segments.map((seg, i) =>
            seg.length >= 2 ? (
              <polyline
                key={i}
                fill="none"
                stroke={strokeColor}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                points={seg.map((p) => `${p.x},${p.y}`).join(' ')}
              />
            ) : null
          )}
          {points.map((pt) =>
            pt.value !== null ? (
              <circle
                key={pt.idx}
                cx={xForIdx(pt.idx)}
                cy={yForVal(pt.value)}
                r={pt.idx === latest?.idx ? 3.5 : 2.5}
                fill={pt.idx === latest?.idx ? strokeColor : '#FFFFFF'}
                stroke={strokeColor}
                strokeWidth={1.75}
              />
            ) : (
              <text
                key={pt.idx}
                x={xForIdx(pt.idx)}
                y={height / 2 + 3}
                textAnchor="middle"
                fontSize={9}
                fill="#94A3B8"
                fontFamily="IBM Plex Mono, monospace"
              >
                ×
              </text>
            )
          )}
        </svg>
      )}

      <div className="flex items-center justify-between text-[10px] text-[#64748B] font-mono tabular-nums mt-0.5">
        <span>{points[0]?.label ?? ''}</span>
        {delta !== null ? (
          <span className={isWorsening ? 'text-[#B91C1C] font-medium' : isImproving ? 'text-[#15803D] font-medium' : ''}>
            Δ {delta > 0 ? '+' : ''}
            {delta.toFixed(dec)}
          </span>
        ) : (
          <span>single pt</span>
        )}
        <span>{points.length > 1 ? points[points.length - 1]?.label : ''}</span>
      </div>
    </div>
  );
}

export function PatientTrendCharts({
  history,
  spo2Scale2,
}: {
  history: ObservationPoint[];
  spo2Scale2?: boolean;
}) {
  if (!history || history.length === 0) return null;

  const vitalSpecs = VITAL_SERIES.map((s) =>
    s.key === 'spo2' && spo2Scale2 ? { ...s, label: 'SpO2 (Target 88–92%)', refLine: 88 } : s
  );

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] mb-2">
          Vitals Trajectory ({history.length} observations · missing values gapped)
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          {vitalSpecs.map((spec) => (
            <TrendCard key={spec.key} spec={spec} history={history} />
          ))}
        </div>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] mb-2">
          Labs & Organ-Function Trajectory
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          {LAB_SERIES.map((spec) => (
            <TrendCard key={spec.key} spec={spec} history={history} />
          ))}
        </div>
      </div>
    </div>
  );
}
