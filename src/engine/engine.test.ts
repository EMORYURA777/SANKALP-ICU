import test from 'node:test';
import assert from 'node:assert/strict';
import { scrubPiiText, scrubJsonObject } from './pii';
import { assessPatient, scoreSpo2Scale2, sortAssessments } from './scoring';
import { parseTelemetryInput } from './parser';
import { makeBedKey, runCommandSynthesis } from './synthesis';
import { generateFullMarkdownReport, generateMachineReadablePayload } from './report';
import {
  MONSOON_SURGE_JSON,
  MONSOON_SURGE_PREV_SHIFT,
  SHIFT_LOG_SCENARIO,
  HL7_SCENARIO,
  CSV_SCENARIO,
} from './scenarios';
import { auditPatientMedications } from './medicationSafety';
import {
  computeCockcroftGault,
  detectAllergyConflicts,
  evaluateAmsCheckpoint,
} from './renalAndSafety';
import { computeAmbulanceO2Reserve } from './ambulanceO2';
import { compareShifts } from './shiftComparison';
import {
  buildDefaultFacilityStock,
  evaluateScopeWarnings,
  evaluateTdmTracker,
  interpretAbg,
} from './clinicalSafety';
import type { FacilityRecord, PatientRecord, PiiRedactionEntry } from './types';

test('PII scrubber masks Aadhaar, phone, MRN, email, and patient names without leaking raw values', () => {
  const raw =
    'Patient Name: Rajesh Kumar | Aadhaar: 4821 7743 9012 | Phone: +91 98301 55421 | UHID: HOSP-99102 | email: test@example.org';
  const res = scrubPiiText(raw, 'unit_test');
  assert.equal(res.sanitizedText.includes('Rajesh Kumar'), false);
  assert.equal(res.sanitizedText.includes('4821 7743 9012'), false);
  assert.equal(res.sanitizedText.includes('98301 55421'), false);
  assert.equal(res.sanitizedText.includes('HOSP-99102'), false);
  assert.equal(res.sanitizedText.includes('test@example.org'), false);
  const categories = new Set(res.redactions.map((r) => r.category));
  assert.ok(categories.has('NAME'));
  assert.ok(categories.has('AADHAAR'));
  assert.ok(categories.has('PHONE'));
  assert.ok(categories.has('MRN_UHID'));
  assert.ok(categories.has('EMAIL'));
});

test('PII JSON scrubber removes prohibited identifier keys and preserves bed_token', () => {
  const redactions: PiiRedactionEntry[] = [];
  const scrubbed = scrubJsonObject(
    { bed_token: 'DH02-B03', patient_name: 'Anita Das', aadhaar: '123456789012', hr: 120 },
    redactions
  ) as Record<string, unknown>;
  assert.equal(scrubbed.bed_token, 'DH02-B03');
  assert.equal(scrubbed.patient_name, '[REDACTED_NAME]');
  assert.equal(scrubbed.aadhaar, '[REDACTED_AADHAAR]');
  assert.equal(scrubbed.hr, 120);
  assert.equal(redactions.length, 2);
});

test('Scoring never imputes missing labs/vitals and caps confidence proportionally', () => {
  const fac: FacilityRecord = {
    facility_id: 'TEST-DH-1',
    facility_name: 'Test DH',
    facility_tier: 'DH',
    active_icu_beds: 8,
    total_icu_beds: 10,
    ventilator_avail: 2,
    nurse_to_patient_ratio: 2.5,
    oxygen_status: 'NORMAL',
    minutes_since_last_report: 150, // stale > 120m
  };
  const pt: PatientRecord = {
    facility_id: 'TEST-DH-1',
    bed_token: 'T-B01',
    primary_syndrome: 'Undifferentiated shock',
    vent_mode: 'none',
    vitals: { hr: 118, rr: 24, sbp: 92, spo2: 94, temp_c: 38.4, gcs: null, map: null, urine_output_ml_kg_hr: null },
    labs: { lactate_mmol_l: null, pao2_fio2_ratio: null, ph: null, paco2: null, creatinine_mg_dl: null, platelets_10e9_l: null, bilirubin_mg_dl: null, wbc_10e9_l: null },
    bundles: {},
  };
  const a = assessPatient(pt, fac);
  assert.ok(a.missing_fields.includes('lactate_mmol_l'));
  assert.ok(a.missing_fields.includes('pao2_fio2_ratio'));
  assert.ok(a.missing_fields.includes('gcs'));
  assert.ok(a.confidence_score < 0.4, `Expected confidence < 0.4, got ${a.confidence_score}`);
  const lacSofa = a.sofa_components.find((c) => c.parameter === 'Lactate');
  assert.equal(lacSofa?.status, 'MISSING');
  assert.equal(lacSofa?.score, null);
});

test('Trajectory classification detects RAPID_DETERIORATION and IMPROVING accurately', () => {
  const fac: FacilityRecord = {
    facility_id: 'MC-1',
    facility_name: 'Test MC',
    facility_tier: 'MC',
    active_icu_beds: 10,
    total_icu_beds: 20,
    ventilator_avail: 5,
    nurse_to_patient_ratio: 2,
    oxygen_status: 'NORMAL',
    minutes_since_last_report: 15,
  };
  const worseningPt: PatientRecord = {
    facility_id: 'MC-1',
    bed_token: 'B-WORSE',
    primary_syndrome: 'Septic shock',
    vent_mode: 'invasive',
    vasopressor_mcg_kg_min: 0.22,
    prior_vasopressor_mcg_kg_min: 0.08,
    vitals: { hr: 134, rr: 28, sbp: 84, map: 59, spo2: 89, temp_c: 39.2, gcs: 10, urine_output_ml_kg_hr: 0.2 },
    prior_vitals: { hr: 104, rr: 20, sbp: 106, map: 74, spo2: 95, temp_c: 37.9, gcs: 14, urine_output_ml_kg_hr: 0.6 },
    labs: { lactate_mmol_l: 5.2, pao2_fio2_ratio: 130, ph: 7.21, creatinine_mg_dl: 3.1, platelets_10e9_l: 45, bilirubin_mg_dl: 2.3, paco2: 46, wbc_10e9_l: 20 },
    prior_labs: { lactate_mmol_l: 2.8, pao2_fio2_ratio: 200, creatinine_mg_dl: 1.9, platelets_10e9_l: 95 },
    bundles: { sepsis_bundle_completed: 60, ventilator_bundle_completed: 80, last_abg_mins_ago: 220 },
  };
  const improvingPt: PatientRecord = {
    facility_id: 'MC-1',
    bed_token: 'B-IMP',
    primary_syndrome: 'ARDS weaning',
    vent_mode: 'NIV',
    vasopressor_mcg_kg_min: 0,
    prior_vasopressor_mcg_kg_min: 0.08,
    vitals: { hr: 84, rr: 17, sbp: 122, map: 88, spo2: 97, temp_c: 36.9, gcs: 15, urine_output_ml_kg_hr: 1.0 },
    prior_vitals: { hr: 112, rr: 25, sbp: 98, map: 69, spo2: 91, temp_c: 38.4, gcs: 13, urine_output_ml_kg_hr: 0.4 },
    labs: { lactate_mmol_l: 1.2, pao2_fio2_ratio: 310, ph: 7.40, creatinine_mg_dl: 0.9, platelets_10e9_l: 210, bilirubin_mg_dl: 0.7, paco2: 39, wbc_10e9_l: 10 },
    prior_labs: { lactate_mmol_l: 3.2, pao2_fio2_ratio: 190 },
    bundles: { sepsis_bundle_completed: 100, ventilator_bundle_completed: 100, last_abg_mins_ago: 60 },
  };

  const w = assessPatient(worseningPt, fac);
  const i = assessPatient(improvingPt, fac);
  assert.equal(w.trajectory, 'RAPID_DETERIORATION');
  assert.equal(w.risk_tier, 'CRITICAL');
  assert.ok(w.medication_safety_flags.some((f) => f.category === 'HIGH_ALERT_VASOPRESSOR'));
  assert.ok(w.medication_safety_flags.some((f) => f.category === 'ANTICOAGULATION_RISK'));
  assert.equal(i.trajectory, 'IMPROVING');
  assert.ok(i.composite_risk_score < w.composite_risk_score);

  const sorted = sortAssessments([i, w]);
  assert.equal(sorted[0].bed_token, 'B-WORSE');
});

test('Multi-format parser handles JSON, Shift Log, HL7 v2, CSV, and rejects empty/invalid inputs', () => {
  const empty = parseTelemetryInput('   ');
  assert.ok(empty.errors.length > 0);
  assert.equal(empty.patients.length, 0);

  const badJson = parseTelemetryInput('{ invalid json');
  assert.ok(badJson.errors.length > 0);

  const shift = parseTelemetryInput(SHIFT_LOG_SCENARIO);
  assert.equal(shift.errors.length, 0);
  assert.ok(shift.detected_formats.includes('SHIFT_LOG'));
  assert.equal(shift.patients.length, 2);
  assert.ok(shift.pii_redactions.length >= 2);
  assert.equal(shift.patients[0].vitals.hr, 136);
  assert.equal(shift.patients[0].prior_vitals?.hr, 108);

  const hl7 = parseTelemetryInput(HL7_SCENARIO);
  assert.equal(hl7.errors.length, 0);
  assert.ok(hl7.detected_formats.includes('HL7_V2'));
  assert.equal(hl7.patients.length, 1);
  assert.equal(hl7.patients[0].vitals.hr, 132);
  assert.equal(hl7.patients[0].labs.lactate_mmol_l, 4.6);

  const csv = parseTelemetryInput(CSV_SCENARIO);
  assert.equal(csv.errors.length, 0);
  assert.ok(csv.detected_formats.includes('CSV'));
  assert.equal(csv.patients.length, 3);
  assert.ok(csv.pii_redactions.length >= 1);
});

test('Full Monsoon Surge synthesis produces heatmap, blind spots, referrals, markdown, and valid JSON', () => {
  const parsed = parseTelemetryInput(JSON.stringify(MONSOON_SURGE_JSON));
  assert.equal(parsed.errors.length, 0);
  assert.ok(parsed.pii_redactions.length >= 4);

  const synth = runCommandSynthesis({
    datasetLabel: 'Monsoon Surge Test',
    facilities: parsed.facilities,
    patients: parsed.patients,
    piiRedactions: parsed.pii_redactions,
    detectedFormats: parsed.detected_formats,
    parseWarnings: parsed.warnings,
    generatedAtIso: '2026-12-25T23:00:00.000Z',
  });

  assert.equal(synth.facility_summaries.length, 6);
  assert.equal(synth.patient_assessments.length, 12);
  assert.ok(synth.equity_quality_kpis.critical_patients >= 2);
  assert.ok(synth.blind_spots.some((b) => b.category === 'STALE_REPORTING'));
  assert.ok(synth.blind_spots.some((b) => b.category === 'OXYGEN_VENT_BOTTLENECK'));
  assert.ok(synth.transfer_recommendations.length >= 2);
  assert.ok(synth.executive_brief.length >= 3 && synth.executive_brief.length <= 5);

  const md = generateFullMarkdownReport(synth);
  assert.ok(md.includes('## 1. Executive Command Brief'));
  assert.ok(md.includes('## 2. Multi-Facility Summary Table'));
  assert.ok(md.includes('## 3. Prioritized Patient Escalation Queue'));
  assert.ok(md.includes('## 4. Governance & Data Quality Appendix'));
  assert.ok(md.includes('## 5. Machine-Readable Payload'));
  // Ensure zero raw PII leaked into Markdown report
  assert.equal(md.includes('Rajesh Kumar'), false);
  assert.equal(md.includes('4821 7743 9012'), false);
  assert.equal(md.includes('UHID-2026-88412'), false);

  const payload = generateMachineReadablePayload(synth);
  assert.equal(payload.requires_physician_confirmation, true);
  assert.equal(payload.facility_summaries.length, 6);
  // Pluralization check for 1 stale facility
  const briefJoined = synth.executive_brief.join(' ');
  assert.equal(briefJoined.includes('1 facility feed exceeds'), true);
});

test('NEWS2 SpO2 Scale 2 scores hypercapnic target 88-92% accurately and re-scores NEWS2 live', () => {
  assert.equal(scoreSpo2Scale2(83, false), 3);
  assert.equal(scoreSpo2Scale2(85, true), 2);
  assert.equal(scoreSpo2Scale2(87, true), 1);
  assert.equal(scoreSpo2Scale2(91, true), 0);
  assert.equal(scoreSpo2Scale2(94, true), 1);
  assert.equal(scoreSpo2Scale2(96, true), 2);
  assert.equal(scoreSpo2Scale2(98, true), 3);
  assert.equal(scoreSpo2Scale2(98, false), 0);

  const fac: FacilityRecord = {
    facility_id: 'WB-DH-02',
    facility_name: 'Howrah DH',
    facility_tier: 'DH',
    active_icu_beds: 12,
    total_icu_beds: 16,
    ventilator_avail: 1,
    nurse_to_patient_ratio: 2.5,
    oxygen_status: 'NORMAL',
    minutes_since_last_report: 20,
  };
  const copdBase: PatientRecord = {
    facility_id: 'WB-DH-02',
    bed_token: 'COPD-01',
    primary_syndrome: 'COPD hypercapnic failure',
    vent_mode: 'NIV',
    vitals: { hr: 96, rr: 22, sbp: 120, map: 88, spo2: 91, temp_c: 37.2, gcs: 15, urine_output_ml_kg_hr: 0.8 },
    labs: { lactate_mmol_l: 1.8, pao2_fio2_ratio: 210, ph: 7.28, paco2: 64, creatinine_mg_dl: 1.0, platelets_10e9_l: 200, bilirubin_mg_dl: 0.8, wbc_10e9_l: 11 },
    bundles: {},
  };

  const scale1 = assessPatient({ ...copdBase, spo2_scale_2: false }, fac);
  const scale2 = assessPatient({ ...copdBase, spo2_scale_2: true }, fac);
  assert.equal(scale2.news2_score, scale1.news2_score - 3);
  assert.equal(scale2.spo2_scale_2, true);
});

test('Clinical pharmacist drug-renal & interaction engine flags high-risk pairs with zero fabricated doses', () => {
  const pt: PatientRecord = {
    facility_id: 'WB-DH-02',
    bed_token: 'RX-01',
    admission_days: 4,
    primary_syndrome: 'Septic shock',
    vent_mode: 'invasive',
    vasopressor_mcg_kg_min: 0.16,
    active_medications: [
      'Vancomycin',
      'Piperacillin-Tazobactam',
      'Amikacin',
      'Meropenem',
      'Valproate',
      'Amiodarone',
      'Ondansetron',
      'Enoxaparin',
      'Midazolam',
    ],
    vitals: { hr: 122, rr: 26, sbp: 88, spo2: 92, temp_c: 38.9, gcs: 11, urine_output_ml_kg_hr: 0.25 },
    labs: { lactate_mmol_l: 4.1, creatinine_mg_dl: 3.4, platelets_10e9_l: 42, bilirubin_mg_dl: 3.2 },
    bundles: { sepsis_bundle_completed: 60 },
  };
  const audits = auditPatientMedications(pt);
  const cats = new Set(audits.map((a) => a.category));
  assert.ok(cats.has('DRUG_RENAL'));
  assert.ok(cats.has('NEPHROTOXIC_PAIR'));
  assert.ok(cats.has('BLEEDING_INTERACTION'));
  assert.ok(cats.has('HEPATIC_CLEARANCE'));
  assert.ok(cats.has('CARBAPENEM_VALPROATE'));
  assert.ok(cats.has('QTC_RISK'));
  assert.ok(cats.has('HIGH_ALERT_INFUSION'));
  assert.ok(cats.has('ANTIMICROBIAL_STEWARDSHIP'));
  // Ensure zero fabricated numeric mg/unit doses appear in pharmacist actions
  for (const a of audits) {
    assert.equal(/\b\d+\s*(mg|g|mcg|iu|ml)\b/i.test(a.pharmacist_action), false);
  }
});

test('Live bedOverrides re-score deterministically without mutating source records', () => {
  const parsed = parseTelemetryInput(JSON.stringify(MONSOON_SURGE_JSON));
  const target = parsed.patients.find((p) => p.bed_token === 'MC01-B19')!;
  const key = makeBedKey(target.facility_id, target.bed_token);
  const before = runCommandSynthesis({
    datasetLabel: 'Before Override',
    facilities: parsed.facilities,
    patients: parsed.patients,
    piiRedactions: parsed.pii_redactions,
    detectedFormats: parsed.detected_formats,
  });
  const after = runCommandSynthesis({
    datasetLabel: 'After Override',
    facilities: parsed.facilities,
    patients: parsed.patients,
    piiRedactions: parsed.pii_redactions,
    detectedFormats: parsed.detected_formats,
    bedOverrides: {
      [key]: {
        vitals: { hr: 138, sbp: 82, spo2: 88, rr: 30 },
        labs: { lactate_mmol_l: 5.5 },
      },
    },
  });
  const bPt = before.patient_assessments.find((p) => p.bed_token === 'MC01-B19')!;
  const aPt = after.patient_assessments.find((p) => p.bed_token === 'MC01-B19')!;
  assert.ok(aPt.composite_risk_score > bPt.composite_risk_score + 20);
  assert.equal(aPt.has_live_override, true);
  assert.equal(target.vitals.hr, 72); // source untouched
});

test('Cockcroft-Gault CrCl computes accurately and withholds when any input is missing', () => {
  const missing = computeCockcroftGault({
    ageYrs: 39,
    weightKg: null,
    sex: 'F',
    creatinineMgDl: 2.1,
  });
  assert.equal(missing.crcl_ml_min, null);
  assert.equal(missing.status, 'MISSING_INPUTS');
  assert.deepEqual(missing.missing_inputs, ['weight_kg']);

  const male = computeCockcroftGault({
    ageYrs: 62,
    weightKg: 68,
    sex: 'M',
    creatinineMgDl: 3.7,
  });
  assert.equal(male.status, 'SEVERE');
  assert.ok(male.crcl_ml_min !== null && male.crcl_ml_min > 19 && male.crcl_ml_min < 21);

  const female = computeCockcroftGault({
    ageYrs: 50,
    weightKg: 60,
    sex: 'F',
    creatinineMgDl: 1.0,
  });
  assert.equal(female.status, 'MILD');
  assert.ok(female.crcl_ml_min !== null && female.crcl_ml_min > 63 && female.crcl_ml_min < 65);
});

test('Allergy conflict detector catches direct and class cross-reactivity without emitting drug doses', () => {
  const conflicts = detectAllergyConflicts(
    ['Penicillin', 'Naproxen'],
    ['Piperacillin-Tazobactam', 'Diclofenac', 'Pantoprazole']
  );
  assert.equal(conflicts.length, 2);
  assert.ok(conflicts.some((c) => c.medication === 'Piperacillin-Tazobactam' && c.severity === 'HIGH'));
  assert.ok(conflicts.some((c) => c.medication === 'Diclofenac' && c.match_type === 'CROSS_REACTIVITY'));
  for (const c of conflicts) {
    assert.equal(/\b\d+\s*(mg|g|mcg|iu|ml)\b/i.test(c.guidance), false);
  }
});

test('AMS 48h/72h checkpoint classifies NO_ANTIMICROBIAL, BASELINE_48H, DUE_48H, DUE_72H, and OVERDUE_72H', () => {
  assert.equal(
    evaluateAmsCheckpoint({ admissionDays: 3, activeMedications: ['Pantoprazole'] }).status,
    'NO_ANTIMICROBIAL'
  );
  assert.equal(
    evaluateAmsCheckpoint({ admissionDays: 1, antimicrobialStartDay: 1, activeMedications: ['Meropenem'] }).status,
    'BASELINE_48H'
  );
  assert.equal(
    evaluateAmsCheckpoint({ admissionDays: 2, antimicrobialStartDay: 1, activeMedications: ['Meropenem'] }).status,
    'DUE_48H'
  );
  assert.equal(
    evaluateAmsCheckpoint({ admissionDays: 3, antimicrobialStartDay: 1, activeMedications: ['Meropenem'] }).status,
    'DUE_72H'
  );
  assert.equal(
    evaluateAmsCheckpoint({ admissionDays: 5, antimicrobialStartDay: 1, activeMedications: ['Vancomycin'] }).status,
    'OVERDUE_72H'
  );
});

test('Ambulance O2 reserve calculator differentiates SUFFICIENT, TIGHT, and SHORTFALL states', () => {
  const suf = computeAmbulanceO2Reserve({
    flowLpm: 10,
    transitMins: 60,
    cylinderType: 'D_TYPE',
    cylindersAvailable: 1,
    reserveMultiplier: 2,
  });
  assert.equal(suf.status, 'SUFFICIENT');
  assert.equal(suf.base_liters_needed, 600);
  assert.equal(suf.buffered_liters_needed, 1200);

  const tight = computeAmbulanceO2Reserve({
    flowLpm: 15,
    transitMins: 60,
    cylinderType: 'D_TYPE',
    cylindersAvailable: 1,
    reserveMultiplier: 2,
  });
  assert.equal(tight.status, 'TIGHT');
  assert.equal(tight.cylinders_required, 2);

  const short = computeAmbulanceO2Reserve({
    flowLpm: 15,
    transitMins: 120,
    cylinderType: 'E_TYPE',
    cylindersAvailable: 1,
    reserveMultiplier: 2,
  });
  assert.equal(short.status, 'SHORTFALL');
  assert.ok(short.cylinders_required >= 5);
});

test('Shift comparison detects escalated, improved, new admission, and discharged patients with KPI deltas', () => {
  const prevSynth = runCommandSynthesis({
    datasetLabel: MONSOON_SURGE_PREV_SHIFT.dataset_label,
    facilities: MONSOON_SURGE_PREV_SHIFT.facilities as FacilityRecord[],
    patients: MONSOON_SURGE_PREV_SHIFT.patients as PatientRecord[],
    piiRedactions: [],
    detectedFormats: ['JSON'],
    generatedAtIso: MONSOON_SURGE_PREV_SHIFT.generated_at_iso,
  });
  const currParsed = parseTelemetryInput(JSON.stringify(MONSOON_SURGE_JSON));
  const currSynth = runCommandSynthesis({
    datasetLabel: 'Current Shift',
    facilities: currParsed.facilities,
    patients: currParsed.patients,
    piiRedactions: currParsed.pii_redactions,
    detectedFormats: currParsed.detected_formats,
  });

  const delta = compareShifts(prevSynth, currSynth);
  assert.ok(delta.escalated_count >= 2);
  assert.ok(delta.improved_count >= 1);
  assert.ok(delta.new_count >= 1);
  assert.ok(delta.discharged_count >= 1);
  assert.ok(delta.facility_deltas.length === 6);
  assert.equal(delta.kpi_deltas.total_patients, currSynth.patient_assessments.length - prevSynth.patient_assessments.length);
});

test('Scope warning detector flags pediatric (<16y) and maternal/obstetric syndromes cleanly', () => {
  const ped = evaluateScopeWarnings({ ageYrs: 11, primarySyndrome: 'Severe dengue' });
  assert.equal(ped.length, 1);
  assert.equal(ped[0].scope, 'PEDIATRIC');

  const mat = evaluateScopeWarnings({ ageYrs: 29, primarySyndrome: 'Post-op obstetric hemorrhage recovery' });
  assert.equal(mat.length, 1);
  assert.equal(mat[0].scope, 'MATERNAL');

  const both = evaluateScopeWarnings({ ageYrs: 15, primarySyndrome: 'Severe preeclampsia with pulmonary edema' });
  assert.equal(both.length, 2);

  const adult = evaluateScopeWarnings({ ageYrs: 54, primarySyndrome: 'Septic shock' });
  assert.equal(adult.length, 0);
});

test('ABG interpreter classifies patterns accurately without imputing missing values or emitting drug doses', () => {
  const allMissing = interpretAbg({ ph: null, paco2: null, lactate_mmol_l: null, pao2_fio2_ratio: null });
  assert.equal(allMissing.status, 'MISSING_DATA');
  assert.equal(allMissing.missing_fields.length, 4);

  const mixed = interpretAbg({ ph: 7.21, paco2: 56, lactate_mmol_l: 4.8, pao2_fio2_ratio: 92 });
  assert.equal(mixed.status, 'CRITICAL');
  assert.equal(mixed.acid_base_pattern, 'MIXED_ACIDOSIS');
  assert.equal(mixed.hypoxemia_band, 'SEVERE');
  assert.equal(mixed.lactate_status, 'SEVERE');
  assert.equal(/\b\d+\s*(mg|g|mcg|iu|ml|meq)\b/i.test(mixed.summary + ' ' + mixed.note), false);

  const metComp = interpretAbg({ ph: 7.31, paco2: 29, lactate_mmol_l: 3.1, pao2_fio2_ratio: 240 });
  assert.equal(metComp.acid_base_pattern, 'METABOLIC_ACIDOSIS_COMPENSATING');
  assert.equal(metComp.hypoxemia_band, 'MILD');
  assert.equal(metComp.status, 'ABNORMAL');

  const partial = interpretAbg({ ph: 7.39, paco2: null, lactate_mmol_l: 1.1, pao2_fio2_ratio: null });
  assert.equal(partial.acid_base_pattern, 'INCOMPLETE');
  assert.ok(partial.missing_fields.includes('paco2'));
  assert.ok(partial.missing_fields.includes('pao2_fio2_ratio'));
});

test('TDM tracker flags vancomycin/aminoglycosides with zero automated doses and reflects facility O2 status defaults', () => {
  const none = evaluateTdmTracker({ activeMedications: ['Ceftriaxone', 'Pantoprazole'], admissionDays: 3 });
  assert.equal(none.status, 'NOT_APPLICABLE');

  const urgentAki = evaluateTdmTracker({
    activeMedications: ['Vancomycin', 'Meropenem'],
    admissionDays: 3,
    antimicrobialStartDay: 1,
    creatinineMgDl: 3.7,
    urineOutputMlKgHr: 0.2,
  });
  assert.equal(urgentAki.status, 'URGENT_AKI_TDM');
  assert.deepEqual(urgentAki.tracked_agents, ['Vancomycin']);
  assert.equal(/\b\d+\s*(mg|g|mcg|iu|ml)\b/i.test(urgentAki.next_action), false);

  const due = evaluateTdmTracker({
    activeMedications: ['Amikacin'],
    admissionDays: 2,
    antimicrobialStartDay: 1,
    creatinineMgDl: 0.9,
    urineOutputMlKgHr: 0.9,
  });
  assert.equal(due.status, 'DUE_TROUGH');

  const base = evaluateTdmTracker({
    activeMedications: ['Gentamicin'],
    admissionDays: 1,
    antimicrobialStartDay: 1,
    creatinineMgDl: 0.9,
    urineOutputMlKgHr: 1.0,
  });
  assert.equal(base.status, 'BASELINE_CHECK');

  const stock = buildDefaultFacilityStock('PRESSURE_LOW');
  const o2 = stock.find((s) => s.id === 'o2_manifold');
  assert.equal(o2?.status, 'LOW');
});

