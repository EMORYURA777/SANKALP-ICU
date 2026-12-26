import type {
  CommandSynthesisResult,
  FacilityShiftDelta,
  PatientAssessment,
  PatientShiftDelta,
  ShiftDeltaSummary,
} from './types';

function round(val: number, dec = 1): number {
  const f = Math.pow(10, dec);
  return Math.round(val * f) / f;
}

function tierCounts(patients: PatientAssessment[]) {
  return {
    CRITICAL: patients.filter((p) => p.risk_tier === 'CRITICAL').length,
    HIGH: patients.filter((p) => p.risk_tier === 'HIGH').length,
    MODERATE: patients.filter((p) => p.risk_tier === 'MODERATE').length,
    LOW: patients.filter((p) => p.risk_tier === 'LOW').length,
  };
}

/**
 * Computes deterministic longitudinal deltas between a baseline shift and current shift.
 */
export function compareShifts(
  baseline: CommandSynthesisResult,
  current: CommandSynthesisResult
): ShiftDeltaSummary {
  const bKpi = baseline.equity_quality_kpis;
  const cKpi = current.equity_quality_kpis;

  // Facility deltas
  const bFacMap = new Map(baseline.facility_summaries.map((f) => [f.facility_id, f]));
  const cFacMap = new Map(current.facility_summaries.map((f) => [f.facility_id, f]));
  const allFacIds = Array.from(new Set([...cFacMap.keys(), ...bFacMap.keys()]));

  const facilityDeltas: FacilityShiftDelta[] = allFacIds.map((fid) => {
    const b = bFacMap.get(fid);
    const c = cFacMap.get(fid);
    return {
      facility_id: fid,
      facility_name: c?.facility_name ?? b?.facility_name ?? fid,
      tier: c?.tier ?? b?.tier ?? 'DH',
      occupancy_prev: b?.occupancy_pct ?? null,
      occupancy_curr: c?.occupancy_pct ?? null,
      occupancy_delta: b && c ? c.occupancy_pct - b.occupancy_pct : null,
      vents_free_prev: b?.ventilator_avail ?? null,
      vents_free_curr: c?.ventilator_avail ?? null,
      vents_free_delta: b && c ? c.ventilator_avail - b.ventilator_avail : null,
      median_risk_prev: b?.median_risk_score ?? null,
      median_risk_curr: c?.median_risk_score ?? null,
      median_risk_delta: b && c ? c.median_risk_score - b.median_risk_score : null,
      oxygen_prev: b?.oxygen_status ?? null,
      oxygen_curr: c?.oxygen_status ?? null,
      nurse_ratio_prev: b?.nurse_to_patient_ratio ?? null,
      nurse_ratio_curr: c?.nurse_to_patient_ratio ?? null,
    };
  });

  facilityDeltas.sort((a, b) => {
    const da = Math.abs(b.median_risk_delta ?? 0) - Math.abs(a.median_risk_delta ?? 0);
    if (da !== 0) return da;
    return (b.median_risk_curr ?? 0) - (a.median_risk_curr ?? 0);
  });

  // Patient longitudinal deltas keyed by facility_id::bed_token
  const bPtMap = new Map(
    baseline.patient_assessments.map((p) => [`${p.facility_id}::${p.bed_token}`, p])
  );
  const cPtMap = new Map(
    current.patient_assessments.map((p) => [`${p.facility_id}::${p.bed_token}`, p])
  );
  const allBedKeys = Array.from(new Set([...cPtMap.keys(), ...bPtMap.keys()]));

  const patientDeltas: PatientShiftDelta[] = allBedKeys.map((key) => {
    const b = bPtMap.get(key);
    const c = cPtMap.get(key);
    const riskDelta = b && c ? c.composite_risk_score - b.composite_risk_score : null;
    const newsDelta = b && c ? c.news2_score - b.news2_score : null;
    const sofaDelta = b && c ? c.sofa_proxy_score - b.sofa_proxy_score : null;

    const bLac = b?.labs_snapshot.lactate_mmol_l;
    const cLac = c?.labs_snapshot.lactate_mmol_l;
    const lacDelta =
      typeof bLac === 'number' && typeof cLac === 'number' ? round(cLac - bLac, 1) : null;

    const bCr = b?.labs_snapshot.creatinine_mg_dl;
    const cCr = c?.labs_snapshot.creatinine_mg_dl;
    const crDelta =
      typeof bCr === 'number' && typeof cCr === 'number' ? round(cCr - bCr, 2) : null;

    let changeType: PatientShiftDelta['change_type'] = 'UNCHANGED';
    if (!b && c) changeType = 'NEW_ADMISSION';
    else if (b && !c) changeType = 'DISCHARGED';
    else if (riskDelta !== null && riskDelta >= 5) changeType = 'ESCALATED';
    else if (newsDelta !== null && newsDelta >= 2) changeType = 'ESCALATED';
    else if (riskDelta !== null && riskDelta <= -5) changeType = 'IMPROVED';
    else if (newsDelta !== null && newsDelta <= -2) changeType = 'IMPROVED';

    return {
      bed_key: key,
      facility_id: c?.facility_id ?? b?.facility_id ?? '',
      bed_token: c?.bed_token ?? b?.bed_token ?? '',
      primary_syndrome: c?.primary_syndrome ?? b?.primary_syndrome ?? '',
      change_type: changeType,
      tier_prev: b?.risk_tier ?? null,
      tier_curr: c?.risk_tier ?? null,
      risk_prev: b?.composite_risk_score ?? null,
      risk_curr: c?.composite_risk_score ?? null,
      risk_delta: riskDelta,
      news2_delta: newsDelta,
      sofa_delta: sofaDelta,
      lactate_delta: lacDelta,
      creatinine_delta: crDelta,
    };
  });

  const order: Record<PatientShiftDelta['change_type'], number> = {
    ESCALATED: 0,
    NEW_ADMISSION: 1,
    UNCHANGED: 2,
    IMPROVED: 3,
    DISCHARGED: 4,
  };
  patientDeltas.sort((a, b) => {
    const od = order[a.change_type] - order[b.change_type];
    if (od !== 0) return od;
    return (b.risk_delta ?? 0) - (a.risk_delta ?? 0);
  });

  return {
    baseline_label: baseline.dataset_label,
    current_label: current.dataset_label,
    baseline_at_iso: baseline.generated_at_iso,
    current_at_iso: current.generated_at_iso,
    kpi_deltas: {
      critical: cKpi.critical_patients - bKpi.critical_patients,
      high: cKpi.high_patients - bKpi.high_patients,
      total_patients: cKpi.total_patients - bKpi.total_patients,
      referrals: current.transfer_recommendations.length - baseline.transfer_recommendations.length,
      drug_audits: cKpi.total_drug_audits - bKpi.total_drug_audits,
      missing_lab_pct: cKpi.overall_missing_lab_rate_pct - bKpi.overall_missing_lab_rate_pct,
      avg_confidence: round(cKpi.avg_confidence_score - bKpi.avg_confidence_score, 2),
      stale_facilities: cKpi.stale_facilities_count - bKpi.stale_facilities_count,
    },
    baseline_tiers: tierCounts(baseline.patient_assessments),
    current_tiers: tierCounts(current.patient_assessments),
    facility_deltas: facilityDeltas,
    patient_deltas: patientDeltas,
    escalated_count: patientDeltas.filter((p) => p.change_type === 'ESCALATED').length,
    improved_count: patientDeltas.filter((p) => p.change_type === 'IMPROVED').length,
    new_count: patientDeltas.filter((p) => p.change_type === 'NEW_ADMISSION').length,
    discharged_count: patientDeltas.filter((p) => p.change_type === 'DISCHARGED').length,
  };
}
