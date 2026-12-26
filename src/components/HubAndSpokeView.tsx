import { useState } from 'react';
import { Wind } from 'lucide-react';
import type {
  CommandSynthesisResult,
  FacilitySummary,
  PatientAssessment,
  TransferStatus,
} from '../engine/types';
import {
  AmbulanceO2Calculator,
  type AmbulanceO2Prefill,
} from './AmbulanceO2Calculator';
import { oxygenStatusLabel, oxygenTextClass } from './formatters';

interface HubAndSpokeViewProps {
  synthesis: CommandSynthesisResult;
  transferStatuses: Record<string, TransferStatus>;
  onUpdateTransferStatus: (transferId: string, status: TransferStatus) => void;
  onSelectPatient: (patient: PatientAssessment) => void;
  onSelectFacility: (facility: FacilitySummary) => void;
}

const TRANSFER_STATUS_OPTIONS: { value: TransferStatus; label: string }[] = [
  { value: 'PROPOSED', label: 'Proposed' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'IN_TRANSIT', label: 'In Transit' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'DEFERRED', label: 'Deferred' },
];

function transferStatusTone(status: TransferStatus): string {
  switch (status) {
    case 'ACCEPTED':
      return 'border-[#0369A1] text-[#0369A1] bg-[#F0F9FF]';
    case 'IN_TRANSIT':
      return 'border-[#B45309] text-[#B45309] bg-[#FFFBEB]';
    case 'COMPLETED':
      return 'border-[#15803D] text-[#15803D] bg-[#F0FDF4]';
    case 'DEFERRED':
      return 'border-[#94A3B8] text-[#475569] bg-[#F8FAFC]';
    default:
      return 'border-[#CBD5E1] text-[#0F3D5E] bg-white';
  }
}

function hubNodeColor(f: FacilitySummary): { stroke: string; fill: string; label: string } {
  if (f.status_summary === 'CRITICAL_CAPACITY') {
    return { stroke: '#B91C1C', fill: '#FEF2F2', label: '#991B1B' };
  }
  if (f.status_summary === 'STRAINED') {
    return { stroke: '#B45309', fill: '#FFFBEB', label: '#92400E' };
  }
  if (f.tier === 'MC') {
    return { stroke: '#0F3D5E', fill: '#EAF1F6', label: '#0F3D5E' };
  }
  return { stroke: '#475569', fill: '#FFFFFF', label: '#0F172A' };
}

export function HubAndSpokeView({
  synthesis,
  transferStatuses,
  onUpdateTransferStatus,
  onSelectPatient,
  onSelectFacility,
}: HubAndSpokeViewProps) {
  const { facility_summaries: facilities, transfer_recommendations: transfers } = synthesis;
  const [o2Prefill, setO2Prefill] = useState<AmbulanceO2Prefill | null>(null);

  const hub =
    facilities.find((f) => f.tier === 'MC') ??
    [...facilities].sort((a, b) => b.total_icu_beds - a.total_icu_beds)[0];
  const spokes = facilities.filter((f) => f.facility_id !== hub?.facility_id);

  // Calculate radial spoke positions on a spacious 940x460 SVG canvas
  const cx = 470;
  const cy = 230;
  const rx = 342;
  const ry = 160;
  const hubW = 196;
  const hubH = 82;
  const spokeW = 176;
  const spokeH = 68;

  const findPatient = (facilityId: string, bedToken: string) =>
    synthesis.patient_assessments.find((p) => p.facility_id === facilityId && p.bed_token === bedToken);

  const spokePositions = spokes.map((sp, i) => {
    const angle = spokes.length === 1 ? Math.PI : (i / spokes.length) * Math.PI * 2 - Math.PI / 2;
    const sx = cx + Math.cos(angle) * rx;
    const sy = cy + Math.sin(angle) * ry;
    const dx = sx - cx;
    const dy = sy - cy;
    // Distance from center to rectangle border along (dx, dy)
    const hubEdgeT = Math.min(
      Math.abs(dx) > 0.001 ? (hubW / 2) / Math.abs(dx) : Infinity,
      Math.abs(dy) > 0.001 ? (hubH / 2) / Math.abs(dy) : Infinity
    );
    const spokeEdgeT = Math.min(
      Math.abs(dx) > 0.001 ? (spokeW / 2) / Math.abs(dx) : Infinity,
      Math.abs(dy) > 0.001 ? (spokeH / 2) / Math.abs(dy) : Infinity
    );
    const midT = (hubEdgeT + (1 - spokeEdgeT)) / 2;
    return {
      sp,
      sx,
      sy,
      bx: cx + dx * midT,
      by: cy + dy * midT,
      hasUrgent: transfers.some(
        (t) => t.source_facility_id === sp.facility_id && (t.priority === 'IMMEDIATE' || t.priority === 'URGENT')
      ),
      trfCount: transfers.filter((t) => t.source_facility_id === sp.facility_id).length,
    };
  });

  return (
    <div className="space-y-6">
      {/* Topology Diagram */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Hub-and-Spoke Escalation Grid</h2>
            <p className="text-xs text-[#5B6B7F] mt-0.5">
              Click any hub or spoke node to inspect oxygen, ventilator reserve, staffing ratio, and admitted beds
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-[#475569]">
            <span>Hub: Medical College</span>
            <span aria-hidden="true">·</span>
            <span>Spokes: DH / SDH / CCB</span>
          </div>
        </div>

        {hub ? (
          <div className="overflow-x-auto">
            <svg
              viewBox="0 0 940 460"
              className="w-full min-w-[680px] h-auto"
              role="img"
              aria-label="Hub-and-spoke ICU facility capacity and transfer network diagram"
            >
              {/* Layer 1: Connecting lines */}
              {spokePositions.map(({ sp, sx, sy, hasUrgent }) => (
                <line
                  key={`link-${sp.facility_id}`}
                  x1={cx}
                  y1={cy}
                  x2={sx}
                  y2={sy}
                  stroke={hasUrgent ? '#B91C1C' : '#CBD5E1'}
                  strokeWidth={hasUrgent ? 2.2 : 1.2}
                  strokeDasharray={hasUrgent ? undefined : '4 4'}
                />
              ))}

              {/* Layer 2: Center Hub Node */}
              {(() => {
                const c = hubNodeColor(hub);
                return (
                  <g
                    transform={`translate(${cx - hubW / 2}, ${cy - hubH / 2})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect ${hub.facility_name} capacity and resources`}
                    onClick={() => onSelectFacility(hub)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectFacility(hub);
                      }
                    }}
                    className="cursor-pointer focus:outline-none group"
                  >
                    <rect
                      width={hubW}
                      height={hubH}
                      rx="8"
                      fill={c.fill}
                      stroke={c.stroke}
                      strokeWidth="2"
                      className="transition-all group-hover:stroke-[#0F3D5E] group-hover:stroke-[2.5] group-focus:stroke-[#0F3D5E] group-focus:stroke-[3]"
                    />
                    <text x={hubW / 2} y="22" textAnchor="middle" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill={c.label} fontWeight="600">
                      {hub.facility_id} · HUB ({hub.tier})
                    </text>
                    <text x={hubW / 2} y="41" textAnchor="middle" fontSize="12" fontFamily="Plus Jakarta Sans, sans-serif" fill="#0F172A" fontWeight="600">
                      {hub.available_icu_beds} bed(s) · {hub.ventilator_avail} vent free
                    </text>
                    <text x={hubW / 2} y="58" textAnchor="middle" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill="#475569">
                      Occ {hub.occupancy_pct}% · 1:{hub.nurse_to_patient_ratio.toFixed(1)} nurse
                    </text>
                    <text x={hubW / 2} y="73" textAnchor="middle" fontSize="10" fontFamily="Public Sans, sans-serif" fill={hub.oxygen_status === 'NORMAL' ? '#15803D' : '#B91C1C'}>
                      O2: {oxygenStatusLabel(hub.oxygen_status)}
                    </text>
                  </g>
                );
              })()}

              {/* Layer 3: Spoke Nodes */}
              {spokePositions.map(({ sp, sx, sy }) => {
                const c = hubNodeColor(sp);
                return (
                  <g
                    key={sp.facility_id}
                    transform={`translate(${sx - spokeW / 2}, ${sy - spokeH / 2})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect ${sp.facility_name} capacity and resources`}
                    onClick={() => onSelectFacility(sp)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectFacility(sp);
                      }
                    }}
                    className="cursor-pointer focus:outline-none group"
                  >
                    <rect
                      width={spokeW}
                      height={spokeH}
                      rx="6"
                      fill={c.fill}
                      stroke={c.stroke}
                      strokeWidth="1.5"
                      className="transition-all group-hover:stroke-[#0F3D5E] group-hover:stroke-[2.5] group-focus:stroke-[#0F3D5E] group-focus:stroke-[3]"
                    />
                    <text x={spokeW / 2} y="20" textAnchor="middle" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill={c.label} fontWeight="600">
                      {sp.facility_id} ({sp.tier})
                    </text>
                    <text x={spokeW / 2} y="37" textAnchor="middle" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill="#0F172A">
                      {sp.occupancy_pct}% occ · {sp.ventilator_avail} vent free
                    </text>
                    <text x={spokeW / 2} y="53" textAnchor="middle" fontSize="10" fontFamily="Public Sans, sans-serif" fill="#475569">
                      {sp.critical_count} crit · O2 {oxygenStatusLabel(sp.oxygen_status)}
                      {sp.distance_to_hub_km ? ` · ${sp.distance_to_hub_km}km` : ''}
                    </text>
                  </g>
                );
              })}

              {/* Layer 4: Referral Count Badges centered in clear edge-to-edge gap */}
              {spokePositions.map(({ sp, bx, by, hasUrgent, trfCount }) => {
                if (trfCount <= 0) return null;
                return (
                  <g key={`badge-${sp.facility_id}`} transform={`translate(${bx}, ${by})`}>
                    <rect
                      x="-40"
                      y="-11"
                      width="80"
                      height="22"
                      rx="4"
                      fill="#FFFFFF"
                      stroke={hasUrgent ? '#B91C1C' : '#B45309'}
                      strokeWidth="1.2"
                    />
                    <text
                      textAnchor="middle"
                      y="4"
                      fontSize="10"
                      fontFamily="IBM Plex Mono, monospace"
                      fill={hasUrgent ? '#B91C1C' : '#B45309'}
                      fontWeight="600"
                    >
                      {trfCount} referral{trfCount > 1 ? 's' : ''}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        ) : (
          <p className="text-sm text-[#5B6B7F]">No facilities available to render topology.</p>
        )}
      </section>

      {/* Transfer Recommendations */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E8EDF2] flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Resource & Transfer Recommendations</h2>
            <p className="text-xs text-[#5B6B7F] mt-0.5">
              Every referral requires accepting hub intensivist confirmation and pre-transit stabilization
            </p>
          </div>
          <span className="font-mono text-xs text-[#5B6B7F] tabular-nums">
            {transfers.length} candidate(s)
          </span>
        </div>

        {transfers.length === 0 ? (
          <div className="px-6 py-10 text-sm text-[#5B6B7F]">
            No cross-facility referrals triggered under current acuity, ventilator reserve, and oxygen status.
          </div>
        ) : (
          <div className="divide-y divide-[#EEF2F6]">
            {transfers.map((t) => {
              const pt = findPatient(t.source_facility_id, t.bed_token);
              const status: TransferStatus = transferStatuses[t.id] ?? 'PROPOSED';
              const estTransitMins = t.distance_km
                ? Math.min(360, Math.max(20, Math.round((t.distance_km / 40) * 60)))
                : 45;
              const estFlowLpm =
                pt?.vent_mode === 'invasive' ? 15 : pt?.vent_mode === 'NIV' ? 12 : 8;
              return (
                <div key={t.id} className="p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            t.priority === 'IMMEDIATE'
                              ? 'text-[#B91C1C]'
                              : t.priority === 'URGENT'
                                ? 'text-[#B45309]'
                                : 'text-[#0369A1]'
                          }`}
                        >
                          {t.priority}
                        </span>
                        <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                        <span className="font-mono text-sm font-semibold text-[#0F172A]">{t.bed_token}</span>
                        <span className="text-xs text-[#475569]">
                          {t.source_facility_id} ({t.source_tier}) → {t.target_hub_id ?? 'Regional Hub'}
                          {t.distance_km ? ` · ${t.distance_km} km` : ''}
                        </span>
                      </div>
                      <p className="text-xs text-[#334155] mt-1">
                        {t.primary_syndrome} · {t.risk_tier} tier · Composite score {t.composite_risk_score}/100
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        aria-label={`Transfer status for ${t.bed_token}`}
                        value={status}
                        onChange={(e) =>
                          onUpdateTransferStatus(t.id, e.target.value as TransferStatus)
                        }
                        className={`px-2 py-1.5 text-xs font-mono font-medium border rounded-md cursor-pointer focus:outline-none ${transferStatusTone(status)}`}
                      >
                        {TRANSFER_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setO2Prefill({
                            label: `${t.bed_token} (${t.distance_km ?? '?'} km)`,
                            distanceKm: t.distance_km,
                            transitMins: estTransitMins,
                            flowLpm: estFlowLpm,
                          });
                          document
                            .getElementById('ambulance-o2-calculator')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] rounded-md hover:bg-[#EAF1F6] whitespace-nowrap cursor-pointer"
                      >
                        <Wind className="w-3.5 h-3.5" aria-hidden="true" />
                        Estimate O2
                      </button>
                      {pt && (
                        <button
                          type="button"
                          onClick={() => onSelectPatient(pt)}
                          className="px-3 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] whitespace-nowrap cursor-pointer"
                        >
                          Audit Bed
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-[#1E293B] mt-3 leading-relaxed">
                    <strong className="font-semibold">Justification:</strong> {t.justification}
                  </p>
                  <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
                    <strong className="font-semibold text-[#0F172A]">Trade-off:</strong> {t.clinical_tradeoff}
                  </p>
                  <div className="mt-3 pt-3 border-t border-[#F0F3F6] flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#5B6B7F]">
                    {t.stabilization_prerequisites.map((req, idx) => (
                      <span key={idx}>• {req}</span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Ambulance Oxygen Reserve Calculator */}
      <AmbulanceO2Calculator prefill={o2Prefill} />

      {/* Facility Capacity Reserve Matrix */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg px-6 py-4">
        <h3 className="text-sm font-semibold text-[#0F172A] mb-3">Facility Oxygen & Ventilator Reserve</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {facilities.map((f) => (
            <button
              key={f.facility_id}
              type="button"
              onClick={() => onSelectFacility(f)}
              className="text-left border border-[#E8EDF2] rounded-md p-3.5 hover:border-[#0F3D5E]/50 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-[#0F172A]">{f.facility_id}</span>
                <span className={`text-[11px] ${oxygenTextClass(f.oxygen_status)}`}>
                  {oxygenStatusLabel(f.oxygen_status)}
                </span>
              </div>
              <div className="text-xs text-[#475569] truncate mt-0.5">{f.facility_name}</div>
              <div className="mt-2 font-mono text-[11px] text-[#334155] tabular-nums">
                {f.available_icu_beds} open bed(s) · {f.ventilator_avail}/{f.ventilator_total} vent free · 1:{f.nurse_to_patient_ratio.toFixed(1)} nurse
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
