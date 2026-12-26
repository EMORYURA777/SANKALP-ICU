import { auditPatientMedications } from './medicationSafety';
import {
  computeCockcroftGault,
  detectAllergyConflicts,
  evaluateAmsCheckpoint,
} from './renalAndSafety';
import {
  evaluateScopeWarnings,
  evaluateTdmTracker,
  interpretAbg,
} from './clinicalSafety';
import type {
  CareBundleAction,
  DeltaFinding,
  FacilityRecord,
  MedicationSafetyFlag,
  News2Component,
  ObservationPoint,
  PatientAssessment,
  PatientRecord,
  RiskTier,
  SofaComponent,
  Trajectory,
} from './types';

function isNum(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

function round(val: number, decimals = 2): number {
  const f = Math.pow(10, decimals);
  return Math.round(val * f) / f;
}

function normalizeBundlePct(val: boolean | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'boolean') return val ? 100 : 0;
  if (isNum(val)) {
    if (val <= 1 && val >= 0 && !Number.isInteger(val)) return Math.round(val * 100);
    return Math.max(0, Math.min(100, Math.round(val)));
  }
  return null;
}

function scoreRr(rr: number): number {
  if (rr <= 8) return 3;
  if (rr <= 11) return 1;
  if (rr <= 20) return 0;
  if (rr <= 24) return 2;
  return 3;
}

function scoreSpo2(spo2: number): number {
  if (spo2 <= 91) return 3;
  if (spo2 <= 93) return 2;
  if (spo2 <= 95) return 1;
  return 0;
}

/**
 * Royal College of Physicians NEWS2 SpO2 Scale 2 for hypercapnic respiratory failure
 * (target saturation 88–92%). Room air >= 93% scores 0; on supplemental O2 scores 1–3.
 */
export function scoreSpo2Scale2(spo2: number, onSuppO2: boolean): number {
  if (spo2 <= 83) return 3;
  if (spo2 <= 85) return 2;
  if (spo2 <= 87) return 1;
  if (spo2 <= 92) return 0;
  if (!onSuppO2) return 0;
  if (spo2 <= 94) return 1;
  if (spo2 <= 96) return 2;
  return 3;
}

function scoreSbp(sbp: number): number {
  if (sbp <= 90) return 3;
  if (sbp <= 100) return 2;
  if (sbp <= 110) return 1;
  if (sbp <= 219) return 0;
  return 3;
}

function scoreHr(hr: number): number {
  if (hr <= 40) return 3;
  if (hr <= 50) return 1;
  if (hr <= 90) return 0;
  if (hr <= 110) return 1;
  if (hr <= 130) return 2;
  return 3;
}

function scoreTemp(temp: number): number {
  if (temp <= 35.0) return 3;
  if (temp <= 36.0) return 1;
  if (temp <= 38.0) return 0;
  if (temp <= 39.0) return 1;
  return 2;
}

function scoreGcsNews2(gcs: number): number {
  return gcs < 15 ? 3 : 0;
}

function computeDelta(
  parameter: string,
  unit: string,
  prior: number | null | undefined,
  current: number | null | undefined,
  higherIsWorse: boolean,
  thresholdHigh: number,
  thresholdMod: number
): DeltaFinding | null {
  if (!isNum(prior) || !isNum(current)) return null;
  const delta = round(current - prior, 2);
  if (Math.abs(delta) < 0.001) {
    return {
      parameter,
      unit,
      prior: round(prior, 2),
      current: round(current, 2),
      delta: 0,
      direction: 'UNCHANGED',
      clinical_significance: 'LOW',
    };
  }
  const worsening = higherIsWorse ? delta > 0 : delta < 0;
  const absDelta = Math.abs(delta);
  const sig: DeltaFinding['clinical_significance'] =
    absDelta >= thresholdHigh ? 'HIGH' : absDelta >= thresholdMod ? 'MODERATE' : 'LOW';
  return {
    parameter,
    unit,
    prior: round(prior, 2),
    current: round(current, 2),
    delta,
    direction: worsening ? 'WORSENING' : 'IMPROVING',
    clinical_significance: sig,
  };
}

/**
 * Computes NEWS2-style physiological score strictly over present vitals.
 * Never imputes missing fields.
 */
export function assessPatient(
  patient: PatientRecord,
  facility: FacilityRecord
): PatientAssessment {
  const v = patient.vitals;
  const pv = patient.prior_vitals ?? {};
  const l = patient.labs;
  const pl = patient.prior_labs ?? {};

  const missingFields: string[] = [];
  const triggeringParameters: string[] = [];

  // Derive MAP only if explicitly provided; do not silently impute unless flagging
  const effectiveMap = isNum(v.map) ? v.map : null;
  if (!isNum(v.map)) missingFields.push('map');

  // --- 1. NEWS2-style Physiological Components ---
  const news2Components: News2Component[] = [];
  const addNews2 = (
    param: string,
    val: number | null | undefined,
    unit: string,
    scorer: (n: number) => number,
    missingKey: string,
    note?: string
  ) => {
    if (!isNum(val)) {
      missingFields.push(missingKey);
      news2Components.push({
        parameter: param,
        value_display: 'MISSING',
        score: null,
        status: 'MISSING',
        note: 'Not imputed; confidence capped',
      });
      return;
    }
    const s = scorer(val);
    if (s >= 2) {
      triggeringParameters.push(`${param} ${val}${unit} (NEWS2 +${s})`);
    }
    news2Components.push({
      parameter: param,
      value_display: `${round(val, 1)}${unit}`,
      score: s,
      status: s >= 2 ? 'TRIGGER' : 'OK',
      note,
    });
  };

  // Supplemental O2 / respiratory support determined before SpO2 so Scale 2 works accurately
  const onSuppO2 =
    patient.vent_mode === 'invasive' ||
    patient.vent_mode === 'NIV' ||
    v.supplemental_o2 === true;
  const o2Known =
    patient.vent_mode === 'invasive' ||
    patient.vent_mode === 'NIV' ||
    typeof v.supplemental_o2 === 'boolean' ||
    patient.vent_mode === 'none';
  const useScale2 = patient.spo2_scale_2 === true;
  const spo2Scorer = (val: number) => (useScale2 ? scoreSpo2Scale2(val, onSuppO2) : scoreSpo2(val));

  addNews2('RR', v.rr, '/min', scoreRr, 'rr');
  addNews2(
    useScale2 ? 'SpO2 (Scale 2)' : 'SpO2',
    v.spo2,
    '%',
    spo2Scorer,
    'spo2',
    useScale2 ? 'Hypercapnic target 88–92%' : undefined
  );

  if (o2Known) {
    const s = onSuppO2 ? 2 : 0;
    news2Components.push({
      parameter: 'O2 / Vent',
      value_display:
        patient.vent_mode === 'invasive'
          ? 'Invasive vent'
          : patient.vent_mode === 'NIV'
            ? 'NIV'
            : onSuppO2
              ? 'Supplemental O2'
              : 'Room air',
      score: s,
      status: s >= 2 ? 'TRIGGER' : 'OK',
    });
    if (s >= 2) {
      triggeringParameters.push(`Vent/O2 support: ${patient.vent_mode}`);
    }
  } else {
    missingFields.push('supplemental_o2');
    news2Components.push({
      parameter: 'O2 / Vent',
      value_display: 'MISSING',
      score: null,
      status: 'MISSING',
    });
  }

  addNews2('SBP', v.sbp, ' mmHg', scoreSbp, 'sbp');
  addNews2('HR', v.hr, ' bpm', scoreHr, 'hr');
  addNews2('GCS (Consciousness)', v.gcs, '', scoreGcsNews2, 'gcs');
  addNews2('Temp', v.temp_c, ' °C', scoreTemp, 'temp_c');

  if (!isNum(v.urine_output_ml_kg_hr)) {
    missingFields.push('urine_output_ml_kg_hr');
  } else if (v.urine_output_ml_kg_hr < 0.5) {
    triggeringParameters.push(`Oliguria: UOP ${v.urine_output_ml_kg_hr} mL/kg/hr`);
  }

  const news2Score = news2Components.reduce((acc, c) => acc + (c.score ?? 0), 0);
  const news2PresentCount = news2Components.filter((c) => c.score !== null).length;
  const news2MaxAvailable = news2PresentCount === 7 ? 20 : news2PresentCount * 3;
  const news2SingleParam3 = news2Components.some((c) => c.score === 3);

  // --- 2. qSOFA-proxy (strictly on available fields) ---
  let qsofaScore = 0;
  let qsofaAvailable = 0;
  if (isNum(v.rr)) {
    qsofaAvailable++;
    if (v.rr >= 22) qsofaScore++;
  }
  if (isNum(v.sbp)) {
    qsofaAvailable++;
    if (v.sbp <= 100) qsofaScore++;
  }
  if (isNum(v.gcs)) {
    qsofaAvailable++;
    if (v.gcs < 15) qsofaScore++;
  }

  // --- 3. SOFA-proxy Organ-Dysfunction Indicators ---
  const sofaComponents: SofaComponent[] = [];
  const addSofa = (
    system: string,
    parameter: string,
    valDisplay: string,
    score: number | null,
    missingKey?: string
  ) => {
    if (score === null && missingKey) {
      missingFields.push(missingKey);
    }
    sofaComponents.push({
      system,
      parameter,
      value_display: score === null ? 'MISSING' : valDisplay,
      score,
      status:
        score === null
          ? 'MISSING'
          : score >= 3
            ? 'SEVERE'
            : score >= 1
              ? 'ELEVATED'
              : 'OK',
    });
  };

  // Respiratory (PaO2/FiO2)
  if (isNum(l.pao2_fio2_ratio)) {
    const pf = l.pao2_fio2_ratio;
    const s = pf < 100 ? 4 : pf < 200 ? 3 : pf < 300 ? 2 : pf < 400 ? 1 : 0;
    if (s >= 2) triggeringParameters.push(`PaO2/FiO2 ${round(pf, 0)} (SOFA +${s})`);
    addSofa('Respiratory', 'PaO2/FiO2', `${round(pf, 0)} mmHg`, s);
  } else {
    addSofa('Respiratory', 'PaO2/FiO2', 'MISSING', null, 'pao2_fio2_ratio');
  }

  // Coagulation (Platelets)
  if (isNum(l.platelets_10e9_l)) {
    const plt = l.platelets_10e9_l;
    const s = plt < 20 ? 4 : plt < 50 ? 3 : plt < 100 ? 2 : plt < 150 ? 1 : 0;
    if (s >= 2) triggeringParameters.push(`Platelets ${round(plt, 0)} x10^9/L (SOFA +${s})`);
    addSofa('Coagulation', 'Platelets', `${round(plt, 0)} x10^9/L`, s);
  } else {
    addSofa('Coagulation', 'Platelets', 'MISSING', null, 'platelets_10e9_l');
  }

  // Liver (Bilirubin)
  if (isNum(l.bilirubin_mg_dl)) {
    const bil = l.bilirubin_mg_dl;
    const s = bil >= 12 ? 4 : bil >= 6 ? 3 : bil >= 2 ? 2 : bil >= 1.2 ? 1 : 0;
    if (s >= 2) triggeringParameters.push(`Bilirubin ${round(bil, 1)} mg/dL (SOFA +${s})`);
    addSofa('Liver', 'Bilirubin', `${round(bil, 1)} mg/dL`, s);
  } else {
    addSofa('Liver', 'Bilirubin', 'MISSING', null, 'bilirubin_mg_dl');
  }

  // Cardiovascular (MAP & vasopressor dose)
  const vaso = isNum(patient.vasopressor_mcg_kg_min) ? patient.vasopressor_mcg_kg_min : null;
  if (vaso !== null && vaso > 0) {
    const s = vaso > 0.1 ? 4 : 3;
    triggeringParameters.push(`Vasopressor ${round(vaso, 2)} mcg/kg/min (SOFA +${s})`);
    addSofa('Cardiovascular', 'MAP / Vasopressor', `Vaso ${round(vaso, 2)} mcg/kg/min`, s);
  } else if (effectiveMap !== null) {
    const s = effectiveMap < 70 ? 1 : 0;
    if (s >= 1) triggeringParameters.push(`MAP ${round(effectiveMap, 0)} mmHg (<70)`);
    addSofa('Cardiovascular', 'MAP', `${round(effectiveMap, 0)} mmHg`, s);
  } else {
    addSofa('Cardiovascular', 'MAP / Vasopressor', 'MISSING', null);
  }

  // CNS (GCS)
  if (isNum(v.gcs)) {
    const gcs = v.gcs;
    const s = gcs < 6 ? 4 : gcs <= 9 ? 3 : gcs <= 12 ? 2 : gcs <= 14 ? 1 : 0;
    if (s >= 2) triggeringParameters.push(`GCS ${gcs}/15 (SOFA +${s})`);
    addSofa('CNS', 'GCS', `${gcs}/15`, s);
  } else {
    addSofa('CNS', 'GCS', 'MISSING', null);
  }

  // Renal (Creatinine)
  if (isNum(l.creatinine_mg_dl)) {
    const cr = l.creatinine_mg_dl;
    const s = cr >= 5.0 ? 4 : cr >= 3.5 ? 3 : cr >= 2.0 ? 2 : cr >= 1.2 ? 1 : 0;
    if (s >= 2) triggeringParameters.push(`Creatinine ${round(cr, 2)} mg/dL (SOFA +${s})`);
    addSofa('Renal', 'Creatinine', `${round(cr, 2)} mg/dL`, s);
  } else {
    addSofa('Renal', 'Creatinine', 'MISSING', null, 'creatinine_mg_dl');
  }

  // Lactate perfusion proxy
  if (isNum(l.lactate_mmol_l)) {
    const lac = l.lactate_mmol_l;
    const s = lac >= 4.0 ? 4 : lac >= 2.5 ? 2 : lac >= 2.0 ? 1 : 0;
    if (lac >= 2.0) triggeringParameters.push(`Lactate ${round(lac, 1)} mmol/L`);
    addSofa('Perfusion', 'Lactate', `${round(lac, 1)} mmol/L`, s);
  } else {
    addSofa('Perfusion', 'Lactate', 'MISSING', null, 'lactate_mmol_l');
  }

  // Acid-base flags
  if (!isNum(l.ph)) {
    missingFields.push('ph');
  } else if (l.ph < 7.25) {
    triggeringParameters.push(`Severe acidemia: pH ${round(l.ph, 2)}`);
  } else if (l.ph < 7.35) {
    triggeringParameters.push(`Acidemia: pH ${round(l.ph, 2)}`);
  }

  if (!isNum(l.paco2)) {
    missingFields.push('paco2');
  } else if (l.paco2 > 50) {
    triggeringParameters.push(`Hypercapnia: PaCO2 ${round(l.paco2, 0)} mmHg`);
  }

  if (!isNum(l.wbc_10e9_l)) {
    missingFields.push('wbc_10e9_l');
  }

  const sofaStandardSystems = sofaComponents.filter((c) => c.system !== 'Perfusion');
  const sofaProxyScore = sofaStandardSystems.reduce((acc, c) => acc + (c.score ?? 0), 0);
  const sofaMaxAvailable = sofaStandardSystems.filter((c) => c.score !== null).length * 4;

  // --- 4. Deltas vs Prior Window ---
  const rawDeltas: (DeltaFinding | null)[] = [
    computeDelta('HR', ' bpm', pv.hr, v.hr, true, 20, 10),
    computeDelta('RR', '/min', pv.rr, v.rr, true, 6, 3),
    computeDelta('SBP', ' mmHg', pv.sbp, v.sbp, false, 20, 10),
    computeDelta('MAP', ' mmHg', pv.map, v.map, false, 12, 6),
    computeDelta('SpO2', '%', pv.spo2, v.spo2, false, 4, 2),
    computeDelta('Temp', ' °C', pv.temp_c, v.temp_c, true, 1.0, 0.5),
    computeDelta('GCS', '', pv.gcs, v.gcs, false, 2, 1),
    computeDelta('Urine Output', ' mL/kg/hr', pv.urine_output_ml_kg_hr, v.urine_output_ml_kg_hr, false, 0.3, 0.15),
    computeDelta('Lactate', ' mmol/L', pl.lactate_mmol_l, l.lactate_mmol_l, true, 1.0, 0.4),
    computeDelta('PaO2/FiO2', ' mmHg', pl.pao2_fio2_ratio, l.pao2_fio2_ratio, false, 60, 30),
    computeDelta('Creatinine', ' mg/dL', pl.creatinine_mg_dl, l.creatinine_mg_dl, true, 0.5, 0.25),
    computeDelta('Platelets', ' x10^9/L', pl.platelets_10e9_l, l.platelets_10e9_l, false, 40, 20),
    computeDelta('Vasopressor', ' mcg/kg/min', patient.prior_vasopressor_mcg_kg_min, vaso, true, 0.08, 0.03),
  ];

  const deltas = rawDeltas.filter((d): d is DeltaFinding => d !== null);

  // Pairwise comparable NEWS2 delta for trajectory classification
  let priorNewsSum = 0;
  let currNewsSum = 0;
  let comparableVitals = 0;
  const comparePair = (
    priorVal: number | null | undefined,
    currVal: number | null | undefined,
    scorer: (n: number) => number
  ) => {
    if (isNum(priorVal) && isNum(currVal)) {
      priorNewsSum += scorer(priorVal);
      currNewsSum += scorer(currVal);
      comparableVitals++;
    }
  };
  comparePair(pv.rr, v.rr, scoreRr);
  comparePair(pv.spo2, v.spo2, spo2Scorer);
  comparePair(pv.sbp, v.sbp, scoreSbp);
  comparePair(pv.hr, v.hr, scoreHr);
  comparePair(pv.gcs, v.gcs, scoreGcsNews2);
  comparePair(pv.temp_c, v.temp_c, scoreTemp);

  const highWorseningDeltas = deltas.filter(
    (d) => d.direction === 'WORSENING' && d.clinical_significance === 'HIGH'
  );
  const modWorseningDeltas = deltas.filter(
    (d) => d.direction === 'WORSENING' && d.clinical_significance === 'MODERATE'
  );
  const improvingDeltas = deltas.filter(
    (d) => d.direction === 'IMPROVING' && d.clinical_significance !== 'LOW'
  );

  let trajectory: Trajectory = 'STABLE';
  let trajectoryRationale = 'No significant adverse change vs prior window.';
  const newsDelta = comparableVitals > 0 ? currNewsSum - priorNewsSum : 0;

  if (deltas.length === 0) {
    trajectory = 'STABLE';
    trajectoryRationale = 'Single observation window only (no prior trend baseline provided).';
  } else if (
    newsDelta >= 3 ||
    highWorseningDeltas.length >= 2 ||
    (highWorseningDeltas.length >= 1 && modWorseningDeltas.length >= 2)
  ) {
    trajectory = 'RAPID_DETERIORATION';
    const drivers = highWorseningDeltas.slice(0, 3).map((d) => `${d.parameter} ${d.delta > 0 ? '+' : ''}${d.delta}${d.unit}`);
    trajectoryRationale = `Rapid adverse shift (NEWS2 Δ +${newsDelta} across ${comparableVitals} paired vitals${drivers.length ? `; ${drivers.join(', ')}` : ''}).`;
  } else if (newsDelta >= 1 || highWorseningDeltas.length >= 1 || modWorseningDeltas.length >= 2) {
    trajectory = 'DRIFTING';
    const drivers = [...highWorseningDeltas, ...modWorseningDeltas]
      .slice(0, 2)
      .map((d) => `${d.parameter} ${d.delta > 0 ? '+' : ''}${d.delta}${d.unit}`);
    trajectoryRationale = `Adverse physiological drift (${drivers.join(', ') || `NEWS2 Δ +${newsDelta}`}).`;
  } else if (newsDelta <= -2 || (improvingDeltas.length >= 2 && highWorseningDeltas.length === 0)) {
    trajectory = 'IMPROVING';
    const drivers = improvingDeltas.slice(0, 2).map((d) => `${d.parameter} ${d.delta > 0 ? '+' : ''}${d.delta}${d.unit}`);
    trajectoryRationale = `Sustained improvement vs prior window (${drivers.join(', ') || `NEWS2 Δ ${newsDelta}`}).`;
  }

  // --- 5. Composite Risk Score (0-100) & Risk Tier ---
  let score = 0;
  // NEWS2 contribution (up to 38 pts)
  score += Math.min(38, news2Score * 2.7);
  // SOFA-proxy contribution (up to 34 pts)
  score += Math.min(34, sofaProxyScore * 2.4);
  // qSOFA bonus (up to 8 pts)
  score += qsofaScore * 2.6;
  // Lactate / acid-base / oliguria acute crisis signals
  if (isNum(l.lactate_mmol_l)) {
    if (l.lactate_mmol_l >= 4.0) score += 12;
    else if (l.lactate_mmol_l >= 2.5) score += 6;
    else if (l.lactate_mmol_l >= 2.0) score += 3;
  }
  if (isNum(l.ph) && l.ph < 7.25) score += 8;
  else if (isNum(l.ph) && l.ph < 7.35) score += 4;
  if (vaso !== null && vaso >= 0.1) score += 9;
  else if (vaso !== null && vaso > 0) score += 5;
  if (isNum(v.urine_output_ml_kg_hr) && v.urine_output_ml_kg_hr < 0.3) score += 6;
  else if (isNum(v.urine_output_ml_kg_hr) && v.urine_output_ml_kg_hr < 0.5) score += 3;

  // Trajectory modifier
  if (trajectory === 'RAPID_DETERIORATION') score += 10;
  else if (trajectory === 'DRIFTING') score += 4;
  else if (trajectory === 'IMPROVING') score -= 4;

  const compositeRiskScore = Math.max(0, Math.min(100, Math.round(score)));

  let riskTier: RiskTier = 'LOW';
  let escalationWindow = 'Routine ICU monitoring';
  if (
    compositeRiskScore >= 68 ||
    (news2Score >= 11 && (isNum(l.lactate_mmol_l) && l.lactate_mmol_l >= 4.0 || (vaso !== null && vaso >= 0.1))) ||
    (trajectory === 'RAPID_DETERIORATION' && compositeRiskScore >= 58)
  ) {
    riskTier = 'CRITICAL';
    escalationWindow = 'Immediate bedside escalation (<6h deterioration risk)';
  } else if (
    compositeRiskScore >= 46 ||
    news2Score >= 7 ||
    news2SingleParam3 ||
    sofaProxyScore >= 6 ||
    trajectory === 'RAPID_DETERIORATION'
  ) {
    riskTier = 'HIGH';
    escalationWindow = 'Intensivist review < 30 min; serial labs/ABG';
  } else if (compositeRiskScore >= 24 || news2Score >= 5 || trajectory === 'DRIFTING') {
    riskTier = 'MODERATE';
    escalationWindow = 'Increased nursing cadence; repeat vitals <= 1h';
  }

  // --- 6. Data Completeness & Confidence Capping (0.00 - 1.00) ---
  const uniqueMissing = Array.from(new Set(missingFields));
  const trackedFieldCount = 16; // 8 vitals/MAP/UOP + 8 labs/ABG
  const presentCount = Math.max(0, trackedFieldCount - uniqueMissing.length);
  const dataCompletenessPct = Math.round((presentCount / trackedFieldCount) * 100);

  let confidence = presentCount / trackedFieldCount;
  // Additional penalties for high-impact missing parameters
  if (!isNum(l.lactate_mmol_l)) confidence -= 0.06;
  if (!isNum(l.pao2_fio2_ratio)) confidence -= 0.05;
  if (!isNum(v.gcs)) confidence -= 0.06;
  if (!isNum(v.map) && !(vaso !== null && vaso > 0)) confidence -= 0.05;
  if (deltas.length === 0) confidence -= 0.08;
  if (facility.minutes_since_last_report > 120) confidence -= 0.12;
  const confidenceScore = round(Math.max(0.2, Math.min(0.98, confidence)), 2);

  // --- 7. Process Bundles & Medication-Safety Flags ---
  const sepsisBundlePct = normalizeBundlePct(patient.bundles.sepsis_bundle_completed);
  const ventBundlePct = normalizeBundlePct(patient.bundles.ventilator_bundle_completed);
  const lastAbgMins = isNum(patient.bundles.last_abg_mins_ago) ? patient.bundles.last_abg_mins_ago : null;
  const bundleGaps: string[] = [];

  const synLower = patient.primary_syndrome.toLowerCase();
  if (synLower.includes('sepsis') || synLower.includes('shock')) {
    if (sepsisBundlePct === null) bundleGaps.push('Sepsis bundle status undocumented');
    else if (sepsisBundlePct < 100) bundleGaps.push(`Sepsis bundle incomplete (${sepsisBundlePct}%)`);
  }
  if (patient.vent_mode === 'invasive' || patient.vent_mode === 'NIV') {
    if (ventBundlePct === null) bundleGaps.push('Ventilator/VAP bundle status undocumented');
    else if (ventBundlePct < 100) bundleGaps.push(`Ventilator/VAP bundle incomplete (${ventBundlePct}%)`);
  }
  if (
    (riskTier === 'CRITICAL' || riskTier === 'HIGH') &&
    (lastAbgMins === null || lastAbgMins > 180)
  ) {
    bundleGaps.push(
      lastAbgMins === null ? 'No ABG timestamp recorded' : `ABG overdue (${lastAbgMins} min ago)`
    );
  }

  const medFlags: MedicationSafetyFlag[] = [];
  if (
    (isNum(l.creatinine_mg_dl) && l.creatinine_mg_dl >= 2.0) ||
    (isNum(v.urine_output_ml_kg_hr) && v.urine_output_ml_kg_hr < 0.5)
  ) {
    medFlags.push({
      category: 'RENAL_DOSE',
      severity: isNum(l.creatinine_mg_dl) && l.creatinine_mg_dl >= 3.5 ? 'HIGH' : 'MODERATE',
      summary: 'Clinical pharmacist renal-dose adjustment & nephrotoxin reconciliation required.',
      trigger: `Cr ${isNum(l.creatinine_mg_dl) ? `${l.creatinine_mg_dl} mg/dL` : 'missing'} / UOP ${isNum(v.urine_output_ml_kg_hr) ? `${v.urine_output_ml_kg_hr} mL/kg/hr` : 'missing'}`,
    });
  }
  if (vaso !== null && vaso >= 0.1) {
    medFlags.push({
      category: 'HIGH_ALERT_VASOPRESSOR',
      severity: 'HIGH',
      summary: 'Audit central-line patency, infusion pump concentration double-check, and titration target.',
      trigger: `Vasopressor ${round(vaso, 2)} mcg/kg/min`,
    });
  }
  if (isNum(l.platelets_10e9_l) && l.platelets_10e9_l < 50) {
    medFlags.push({
      category: 'ANTICOAGULATION_RISK',
      severity: 'HIGH',
      summary: 'Review VTE prophylaxis, antiplatelets, and bleeding risk due to severe thrombocytopenia.',
      trigger: `Platelets ${round(l.platelets_10e9_l, 0)} x10^9/L`,
    });
  }
  if (isNum(l.bilirubin_mg_dl) && l.bilirubin_mg_dl >= 2.0) {
    medFlags.push({
      category: 'HEPATIC_CLEARANCE',
      severity: l.bilirubin_mg_dl >= 6.0 ? 'HIGH' : 'MODERATE',
      summary: 'Review hepatically cleared sedatives, analgesics, and antimicrobial exposure.',
      trigger: `Bilirubin ${round(l.bilirubin_mg_dl, 1)} mg/dL`,
    });
  }
  if (
    (synLower.includes('sepsis') || synLower.includes('shock')) &&
    (sepsisBundlePct === null || sepsisBundlePct < 100)
  ) {
    medFlags.push({
      category: 'ANTIMICROBIAL_TIMING',
      severity: 'HIGH',
      summary: 'Verify blood culture collection and empiric antimicrobial timing/spectrum audit.',
      trigger: `Sepsis bundle ${sepsisBundlePct === null ? 'undocumented' : `${sepsisBundlePct}%`}`,
    });
  }
  if (isNum(l.ph) && l.ph < 7.25) {
    medFlags.push({
      category: 'ACID_BASE_REVIEW',
      severity: 'HIGH',
      summary: 'Physician & pharmacist review of acidemia etiology and electrolyte/buffer safety.',
      trigger: `pH ${round(l.ph, 2)}`,
    });
  }

  // --- 8. Actionable Care Bundle Checklist (No fabricated drug doses) ---
  const checklist: CareBundleAction[] = [];
  if (isNum(v.spo2) && v.spo2 <= 93 || (isNum(l.pao2_fio2_ratio) && l.pao2_fio2_ratio < 200)) {
    checklist.push({
      id: `${patient.bed_token}-airway`,
      category: 'RESPIRATORY',
      priority: 'IMMEDIATE',
      action: 'Airway, ventilator circuit, and oxygenation strategy review with on-duty intensivist.',
      rationale: `SpO2 ${isNum(v.spo2) ? `${v.spo2}%` : 'missing'} / PaO2:FiO2 ${isNum(l.pao2_fio2_ratio) ? l.pao2_fio2_ratio : 'missing'}.`,
    });
  }
  if (isNum(l.lactate_mmol_l) && l.lactate_mmol_l >= 2.0) {
    checklist.push({
      id: `${patient.bed_token}-lactate`,
      category: 'LABS_ABG',
      priority: l.lactate_mmol_l >= 4.0 ? 'IMMEDIATE' : 'URGENT',
      action: 'Schedule repeat serum lactate clearance check and perfusion reassessment.',
      rationale: `Current lactate ${round(l.lactate_mmol_l, 1)} mmol/L.`,
    });
  }
  if (lastAbgMins === null || lastAbgMins > 180 || (isNum(l.ph) && l.ph < 7.35) || (isNum(l.paco2) && l.paco2 > 50)) {
    checklist.push({
      id: `${patient.bed_token}-abg`,
      category: 'LABS_ABG',
      priority: isNum(l.ph) && l.ph < 7.25 ? 'IMMEDIATE' : 'URGENT',
      action: 'Obtain/verify updated ABG for acid-base and ventilation titration.',
      rationale: lastAbgMins === null ? 'No prior ABG timestamp.' : `Last ABG ${lastAbgMins} min ago.`,
    });
  }
  if (
    (effectiveMap !== null && effectiveMap < 70) ||
    (vaso !== null && vaso > 0) ||
    (isNum(v.sbp) && v.sbp <= 100)
  ) {
    checklist.push({
      id: `${patient.bed_token}-hemo`,
      category: 'HEMODYNAMIC',
      priority: riskTier === 'CRITICAL' ? 'IMMEDIATE' : 'URGENT',
      action: 'Fluid-responsiveness and vasopressor perfusion-target review by licensed physician.',
      rationale: `SBP ${isNum(v.sbp) ? `${v.sbp} mmHg` : 'missing'} · MAP ${effectiveMap !== null ? `${effectiveMap} mmHg` : 'missing'} · Vaso ${vaso !== null ? `${vaso} mcg/kg/min` : 'none'}.`,
    });
  }
  if (synLower.includes('sepsis') && (sepsisBundlePct === null || sepsisBundlePct < 100)) {
    checklist.push({
      id: `${patient.bed_token}-sepsis-bundle`,
      category: 'SEPSIS',
      priority: 'URGENT',
      action: 'Close remaining sepsis hour-1/3 bundle elements (cultures, source control, lactate).',
      rationale: `Current completion: ${sepsisBundlePct === null ? 'undocumented' : `${sepsisBundlePct}%`}.`,
    });
  }
  if (patient.vent_mode === 'invasive' && (ventBundlePct === null || ventBundlePct < 100)) {
    checklist.push({
      id: `${patient.bed_token}-vap`,
      category: 'RESPIRATORY',
      priority: 'URGENT',
      action: 'Complete VAP prevention audit (head elevation, oral care, sedation/SBT screen).',
      rationale: `Ventilator bundle: ${ventBundlePct === null ? 'undocumented' : `${ventBundlePct}%`}.`,
    });
  }
  if (medFlags.length > 0) {
    checklist.push({
      id: `${patient.bed_token}-pharm`,
      category: 'MEDICATION_SAFETY',
      priority: medFlags.some((f) => f.severity === 'HIGH') ? 'URGENT' : 'ROUTINE',
      action: `Clinical pharmacist medication-safety audit (${medFlags.length} active flag${medFlags.length > 1 ? 's' : ''}).`,
      rationale: medFlags.map((f) => f.category.replace(/_/g, ' ').toLowerCase()).join(', '),
    });
  }
  if (uniqueMissing.length >= 4) {
    checklist.push({
      id: `${patient.bed_token}-docs`,
      category: 'DOCUMENTATION',
      priority: 'ROUTINE',
      action: 'Backfill missing critical labs/vitals at bedside to improve scoring confidence.',
      rationale: `${uniqueMissing.length} tracked parameters missing (confidence ${confidenceScore.toFixed(2)}).`,
    });
  }
  if (checklist.length === 0) {
    checklist.push({
      id: `${patient.bed_token}-routine`,
      category: 'DOCUMENTATION',
      priority: 'ROUTINE',
      action: 'Continue routine ICU monitoring cadence and scheduled shift reassessment.',
      rationale: 'No acute physiological triggers or bundle gaps identified.',
    });
  }

  const mortalityRiskFlag =
    riskTier === 'CRITICAL' ||
    (isNum(l.lactate_mmol_l) && l.lactate_mmol_l >= 4.0) ||
    sofaProxyScore >= 10;

  const drugAudits = auditPatientMedications(patient);
  const observationHistory: ObservationPoint[] =
    patient.observation_history && patient.observation_history.length > 0
      ? [
          ...patient.observation_history.slice(0, -1),
          {
            label: patient.observation_history[patient.observation_history.length - 1].label,
            vitals: v,
            labs: l,
            vasopressor_mcg_kg_min: vaso,
          },
        ]
      : [
          ...(patient.prior_vitals || patient.prior_labs
            ? [
                {
                  label: 'Prior',
                  vitals: patient.prior_vitals,
                  labs: patient.prior_labs,
                  vasopressor_mcg_kg_min: patient.prior_vasopressor_mcg_kg_min ?? null,
                },
              ]
            : []),
          {
            label: 'Current',
            vitals: v,
            labs: l,
            vasopressor_mcg_kg_min: vaso,
          },
        ];

  const crcl = computeCockcroftGault({
    ageYrs: isNum(patient.age_yrs) ? patient.age_yrs : null,
    weightKg: isNum(patient.weight_kg) ? patient.weight_kg : null,
    sex: patient.sex === 'M' || patient.sex === 'F' ? patient.sex : null,
    creatinineMgDl: isNum(l.creatinine_mg_dl) ? l.creatinine_mg_dl : null,
  });
  const allergyConflicts = detectAllergyConflicts(patient.allergies, patient.active_medications);
  const amsCheckpoint = evaluateAmsCheckpoint({
    admissionDays: isNum(patient.admission_days) ? patient.admission_days : null,
    antimicrobialStartDay: isNum(patient.antimicrobial_start_day) ? patient.antimicrobial_start_day : null,
    activeMedications: patient.active_medications,
    sepsisBundlePct,
  });
  const scopeWarnings = evaluateScopeWarnings({
    ageYrs: isNum(patient.age_yrs) ? patient.age_yrs : null,
    primarySyndrome: patient.primary_syndrome,
  });
  const abgInterpretation = interpretAbg({
    ph: l.ph,
    paco2: l.paco2,
    lactate_mmol_l: l.lactate_mmol_l,
    pao2_fio2_ratio: l.pao2_fio2_ratio,
  });
  const tdmTracker = evaluateTdmTracker({
    activeMedications: patient.active_medications,
    admissionDays: isNum(patient.admission_days) ? patient.admission_days : null,
    antimicrobialStartDay: isNum(patient.antimicrobial_start_day) ? patient.antimicrobial_start_day : null,
    creatinineMgDl: isNum(l.creatinine_mg_dl) ? l.creatinine_mg_dl : null,
    urineOutputMlKgHr: isNum(v.urine_output_ml_kg_hr) ? v.urine_output_ml_kg_hr : null,
  });

  return {
    facility_id: facility.facility_id,
    facility_name: facility.facility_name,
    facility_tier: facility.facility_tier,
    bed_token: patient.bed_token,
    age_yrs: isNum(patient.age_yrs) ? patient.age_yrs : null,
    sex: patient.sex === 'M' || patient.sex === 'F' ? patient.sex : null,
    weight_kg: isNum(patient.weight_kg) ? patient.weight_kg : null,
    admission_days: isNum(patient.admission_days) ? patient.admission_days : null,
    antimicrobial_start_day: isNum(patient.antimicrobial_start_day) ? patient.antimicrobial_start_day : null,
    primary_syndrome: patient.primary_syndrome,
    vent_mode: patient.vent_mode,
    spo2_scale_2: useScale2,
    vasopressor_mcg_kg_min: vaso,

    news2_score: news2Score,
    news2_max_available: news2MaxAvailable,
    news2_components: news2Components,
    news2_single_param_3: news2SingleParam3,

    qsofa_score: qsofaScore,
    qsofa_available: qsofaAvailable,

    sofa_proxy_score: sofaProxyScore,
    sofa_proxy_max_available: sofaMaxAvailable,
    sofa_components: sofaComponents,

    composite_risk_score: compositeRiskScore,
    risk_tier: riskTier,
    escalation_window: escalationWindow,
    trajectory,
    trajectory_rationale: trajectoryRationale,

    deltas,
    triggering_parameters: Array.from(new Set(triggeringParameters)),
    missing_fields: uniqueMissing,
    data_completeness_pct: dataCompletenessPct,
    confidence_score: confidenceScore,

    sepsis_bundle_pct: sepsisBundlePct,
    ventilator_bundle_pct: ventBundlePct,
    last_abg_mins_ago: lastAbgMins,
    bundle_gaps: bundleGaps,

    active_medications: patient.active_medications ?? [],
    allergies: patient.allergies ?? [],
    crcl,
    allergy_conflicts: allergyConflicts,
    ams_checkpoint: amsCheckpoint,
    scope_warnings: scopeWarnings,
    abg_interpretation: abgInterpretation,
    tdm_tracker: tdmTracker,
    medication_safety_flags: medFlags,
    drug_audits: drugAudits,
    care_bundle_checklist: checklist,
    vitals_snapshot: v,
    labs_snapshot: l,
    prior_vitals: patient.prior_vitals,
    prior_labs: patient.prior_labs,
    observation_history: observationHistory,
    requires_physician_confirmation: true,
    mortality_risk_flag: mortalityRiskFlag,
  };
}

const TIER_ORDER: Record<RiskTier, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MODERATE: 2,
  LOW: 3,
};

export function sortAssessments(assessments: PatientAssessment[]): PatientAssessment[] {
  return [...assessments].sort((a, b) => {
    const tierDiff = TIER_ORDER[a.risk_tier] - TIER_ORDER[b.risk_tier];
    if (tierDiff !== 0) return tierDiff;
    if (b.composite_risk_score !== a.composite_risk_score) {
      return b.composite_risk_score - a.composite_risk_score;
    }
    const trajOrder: Record<Trajectory, number> = {
      RAPID_DETERIORATION: 0,
      DRIFTING: 1,
      STABLE: 2,
      IMPROVING: 3,
    };
    return trajOrder[a.trajectory] - trajOrder[b.trajectory];
  });
}
