import { useEffect, useMemo, useState } from 'react';
import { Gauge, Wind } from 'lucide-react';
import {
  computeAmbulanceO2Reserve,
  OXYGEN_CYLINDER_SPECS,
  type CylinderType,
} from '../engine/ambulanceO2';

export interface AmbulanceO2Prefill {
  label: string;
  distanceKm: number | null;
  transitMins: number;
  flowLpm: number;
}

interface AmbulanceO2CalculatorProps {
  prefill?: AmbulanceO2Prefill | null;
}

const CYLINDER_ORDER: CylinderType[] = ['E_TYPE', 'B_TYPE', 'D_TYPE', 'JUMBO_D', 'H_TYPE'];

export function AmbulanceO2Calculator({ prefill }: AmbulanceO2CalculatorProps) {
  const [flowLpm, setFlowLpm] = useState<string>('12');
  const [transitMins, setTransitMins] = useState<string>('45');
  const [cylinderType, setCylinderType] = useState<CylinderType>('D_TYPE');
  const [cylindersAvailable, setCylindersAvailable] = useState<string>('2');
  const [reserveMultiplier, setReserveMultiplier] = useState<string>('2');

  useEffect(() => {
    if (!prefill) return;
    setTransitMins(String(prefill.transitMins));
    setFlowLpm(String(prefill.flowLpm));
  }, [prefill]);

  const result = useMemo(
    () =>
      computeAmbulanceO2Reserve({
        flowLpm: Number(flowLpm),
        transitMins: Number(transitMins),
        cylinderType,
        cylindersAvailable: Number(cylindersAvailable),
        reserveMultiplier: Number(reserveMultiplier),
      }),
    [flowLpm, transitMins, cylinderType, cylindersAvailable, reserveMultiplier]
  );

  const statusTone =
    result.status === 'SUFFICIENT'
      ? 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]'
      : result.status === 'TIGHT'
        ? 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]'
        : 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]';

  const demandBarMax = Math.max(result.buffered_liters_needed, result.available_liters, 1);
  const availWidthPct = Math.min(100, Math.round((result.available_liters / demandBarMax) * 100));
  const baseMarkerPct = Math.min(100, Math.round((result.base_liters_needed / demandBarMax) * 100));
  const targetMarkerPct = Math.min(100, Math.round((result.buffered_liters_needed / demandBarMax) * 100));

  return (
    <section
      id="ambulance-o2-calculator"
      className="bg-surface border border-border-hairline rounded-md overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-border-hairline flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC]">
        <div className="flex items-center gap-2">
          <Wind className="w-4 h-4 text-command shrink-0" />
          <h3 className="text-sm font-semibold text-ink">
            Ambulance O2 Cylinder Reserve Calculator
          </h3>
        </div>
        <span className="text-xs font-mono text-ink-muted">
          {prefill ? `Pre-filled: ${prefill.label}` : 'Planning estimate · Verify pressure gauge physically'}
        </span>
      </div>

      <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted mb-1">
              Flow Rate (L/min)
            </span>
            <input
              type="number"
              min={1}
              max={60}
              step={1}
              value={flowLpm}
              onChange={(e) => setFlowLpm(e.target.value)}
              className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-border-hairline rounded text-ink focus:outline-none focus:border-command"
            />
          </label>

          <label className="block">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted mb-1">
              Transit Time (min)
            </span>
            <input
              type="number"
              min={5}
              max={480}
              step={5}
              value={transitMins}
              onChange={(e) => setTransitMins(e.target.value)}
              className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-border-hairline rounded text-ink focus:outline-none focus:border-command"
            />
          </label>

          <label className="block">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted mb-1">
              Safety Reserve
            </span>
            <select
              value={reserveMultiplier}
              onChange={(e) => setReserveMultiplier(e.target.value)}
              className="w-full h-9 px-2 text-sm font-mono bg-white border border-border-hairline rounded text-ink focus:outline-none focus:border-command"
            >
              <option value="1.5">1.5× margin</option>
              <option value="2">2.0× (Recommended)</option>
              <option value="2.5">2.5× margin</option>
              <option value="3">3.0× (Mountain/Rain)</option>
            </select>
          </label>

          <label className="block col-span-2">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted mb-1">
              Cylinder Type
            </span>
            <select
              value={cylinderType}
              onChange={(e) => setCylinderType(e.target.value as CylinderType)}
              className="w-full h-9 px-2.5 text-sm bg-white border border-border-hairline rounded text-ink focus:outline-none focus:border-command"
            >
              {CYLINDER_ORDER.map((cid) => {
                const spec = OXYGEN_CYLINDER_SPECS[cid];
                return (
                  <option key={cid} value={cid}>
                    {spec.label} — {spec.nominalLiters.toLocaleString()} L
                  </option>
                );
              })}
            </select>
          </label>

          <label className="block">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted mb-1">
              Cylinders Onboard
            </span>
            <input
              type="number"
              min={0}
              max={20}
              step={1}
              value={cylindersAvailable}
              onChange={(e) => setCylindersAvailable(e.target.value)}
              className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-border-hairline rounded text-ink focus:outline-none focus:border-command"
            />
          </label>
        </div>

        <div className="lg:col-span-5 border border-border-hairline rounded-md p-3.5 bg-[#F8FAFC] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
              <Gauge className="w-3.5 h-3.5 text-command" />
              <span>Reserve Readiness</span>
            </div>
            <span
              className={`px-2 py-0.5 text-[11px] font-mono font-semibold uppercase tracking-wide border rounded ${statusTone}`}
            >
              {result.status}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-0.5">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">Single-Leg</div>
              <div className="text-sm font-mono font-semibold tabular-nums text-ink">
                {result.base_liters_needed.toLocaleString()} L
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">
                {reserveMultiplier}× Target
              </div>
              <div className="text-sm font-mono font-semibold tabular-nums text-ink">
                {result.buffered_liters_needed.toLocaleString()} L
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">Onboard</div>
              <div className="text-sm font-mono font-semibold tabular-nums text-command">
                {result.available_liters.toLocaleString()} L
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="relative h-2.5 bg-[#E2E8F0] rounded-sm overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${
                  result.status === 'SUFFICIENT'
                    ? 'bg-[#15803D]'
                    : result.status === 'TIGHT'
                      ? 'bg-[#B45309]'
                      : 'bg-[#B91C1C]'
                }`}
                style={{ width: `${availWidthPct}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#0F172A]/60"
                style={{ left: `${baseMarkerPct}%` }}
                title={`Single-leg demand: ${result.base_liters_needed} L`}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#0F3D5E]"
                style={{ left: `${targetMarkerPct}%` }}
                title={`Buffered reserve target: ${result.buffered_liters_needed} L`}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-ink-muted">
              <span>Duration: {result.duration_mins_available} min</span>
              <span>Min cylinders: {result.cylinders_required}</span>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-ink-secondary">{result.advisory}</p>
        </div>
      </div>
    </section>
  );
}
