export type CylinderType = 'B_TYPE' | 'D_TYPE' | 'E_TYPE' | 'JUMBO_D' | 'H_TYPE';

export interface CylinderSpec {
  id: CylinderType;
  label: string;
  nominalLiters: number;
  note: string;
}

export const OXYGEN_CYLINDER_SPECS: Record<CylinderType, CylinderSpec> = {
  B_TYPE: { id: 'B_TYPE', label: 'B-Type (Small portable)', nominalLiters: 460, note: 'Standard bedside/short-corridor cylinder (~460 L full)' },
  E_TYPE: { id: 'E_TYPE', label: 'E-Type (Transport trolley)', nominalLiters: 680, note: 'Ambulance trolley cylinder (~680 L full)' },
  D_TYPE: { id: 'D_TYPE', label: 'D-Type (Bulk ambulance)', nominalLiters: 1700, note: 'Bulk medical D-type (~1,700 L full)' },
  JUMBO_D: { id: 'JUMBO_D', label: 'Jumbo-D (High-flow transit)', nominalLiters: 3000, note: 'Extended high-flow transport (~3,000 L full)' },
  H_TYPE: { id: 'H_TYPE', label: 'H-Type (Manifold backup)', nominalLiters: 6900, note: 'Large stationary backup (~6,900 L full)' },
};

export interface AmbulanceO2Input {
  flowLpm: number;
  transitMins: number;
  cylinderType: CylinderType;
  cylindersAvailable: number;
  reserveMultiplier?: number; // default 2x safety buffer
}

export interface AmbulanceO2Result {
  base_liters_needed: number;
  buffered_liters_needed: number;
  available_liters: number;
  cylinders_required: number;
  duration_mins_available: number;
  surplus_liters: number;
  status: 'SUFFICIENT' | 'TIGHT' | 'SHORTFALL';
  advisory: string;
}

/**
 * Pure ambulance oxygen cylinder reserve calculator for inter-facility ICU transfers.
 * Planning estimate only — bedside pressure-gauge verification required before departure.
 */
export function computeAmbulanceO2Reserve(input: AmbulanceO2Input): AmbulanceO2Result {
  const flow = Math.max(1, Number.isFinite(input.flowLpm) ? input.flowLpm : 1);
  const mins = Math.max(5, Number.isFinite(input.transitMins) ? input.transitMins : 5);
  const mult = Math.max(1, Number.isFinite(input.reserveMultiplier) ? input.reserveMultiplier! : 2);
  const spec = OXYGEN_CYLINDER_SPECS[input.cylinderType];
  const count = Math.max(0, Math.floor(Number.isFinite(input.cylindersAvailable) ? input.cylindersAvailable : 0));

  const baseLiters = Math.round(flow * mins);
  const bufferedLiters = Math.round(baseLiters * mult);
  const availableLiters = count * spec.nominalLiters;
  const cylindersRequired = Math.max(1, Math.ceil(bufferedLiters / spec.nominalLiters));
  const durationMins = Math.round(availableLiters / flow);
  const surplus = availableLiters - bufferedLiters;

  let status: AmbulanceO2Result['status'] = 'SUFFICIENT';
  let advisory = `Meets ${mult}× transit reserve margin. Verify manifold/pressure gauges physically prior to departure.`;
  if (availableLiters < baseLiters) {
    status = 'SHORTFALL';
    advisory = `Critical shortfall: carries less than single-leg transit demand (${baseLiters.toLocaleString()} L). Stage at least ${cylindersRequired} × ${spec.label} cylinders before transfer.`;
  } else if (availableLiters < bufferedLiters) {
    status = 'TIGHT';
    advisory = `Covers single-leg transit but below ${mult}× safety reserve (${bufferedLiters.toLocaleString()} L). Add backup cylinder(s) to reach ${cylindersRequired} total.`;
  }

  return {
    base_liters_needed: baseLiters,
    buffered_liters_needed: bufferedLiters,
    available_liters: availableLiters,
    cylinders_required: cylindersRequired,
    duration_mins_available: durationMins,
    surplus_liters: surplus,
    status,
    advisory,
  };
}
