import type { DrugAuditEntry, PatientRecord } from './types';

function isNum(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

const RENAL_CLEARED_DRUGS = [
  'vancomycin',
  'meropenem',
  'imipenem',
  'ertapenem',
  'piperacillin-tazobactam',
  'cefepime',
  'ceftazidime',
  'amikacin',
  'gentamicin',
  'colistin',
  'enoxaparin',
  'levofloxacin',
  'ciprofloxacin',
  'fluconazole',
  'acyclovir',
  'metformin',
];

const AMINOGLYCOSIDES = ['amikacin', 'gentamicin', 'tobramycin'];
const LOOP_DIURETICS = ['furosemide', 'torsemide', 'bumetanide'];
const NSAIDS = ['ibuprofen', 'diclofenac', 'ketorolac', 'naproxen', 'piroxicam'];
const ANTICOAGULANTS = ['enoxaparin', 'heparin', 'ufh', 'lmwh', 'apixaban', 'rivaroxaban', 'warfarin', 'fondaparinux'];
const ANTIPLATELETS = ['aspirin', 'clopidogrel', 'ticagrelor', 'prasugrel'];
const HEPATIC_CLEARANCE_DRUGS = [
  'midazolam',
  'fentanyl',
  'morphine',
  'propofol',
  'voriconazole',
  'amiodarone',
  'metronidazole',
  'valproate',
  'paracetamol',
  'acetaminophen',
  'clindamycin',
];
const CARBAPENEMS = ['meropenem', 'imipenem', 'ertapenem', 'doripenem'];
const QTC_DRUGS = [
  'amiodarone',
  'levofloxacin',
  'ciprofloxacin',
  'moxifloxacin',
  'azithromycin',
  'haloperidol',
  'ondansetron',
  'fluconazole',
  'metoclopramide',
  'quetiapine',
];
const VASOPRESSOR_DRUGS = ['norepinephrine', 'noradrenaline', 'epinephrine', 'adrenaline', 'vasopressin', 'dopamine', 'phenylephrine'];
const BROAD_SPECTRUM_DRUGS = [
  'meropenem',
  'imipenem',
  'colistin',
  'vancomycin',
  'linezolid',
  'piperacillin-tazobactam',
  'polymyxin',
];

function matchAny(medsLower: string[], catalog: string[]): string[] {
  const hits: string[] = [];
  for (const med of medsLower) {
    for (const key of catalog) {
      if (med.includes(key) && !hits.includes(med)) {
        hits.push(med);
        break;
      }
    }
  }
  return hits;
}

function titleCaseDrug(name: string): string {
  return name
    .split('-')
    .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part))
    .join('-');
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

/**
 * Deterministic Clinical Pharmacist Medication-Safety & Drug-Renal Audit.
 * Strictly advisory decision support — NEVER emits fabricated drug doses.
 */
export function auditPatientMedications(patient: PatientRecord): DrugAuditEntry[] {
  const rawMeds = patient.active_medications ?? [];
  const medsLower = Array.from(
    new Set(
      rawMeds
        .map((m) => String(m).trim().toLowerCase())
        .filter(Boolean)
    )
  );
  const audits: DrugAuditEntry[] = [];
  const v = patient.vitals;
  const l = patient.labs;
  const cr = isNum(l.creatinine_mg_dl) ? l.creatinine_mg_dl : null;
  const uop = isNum(v.urine_output_ml_kg_hr) ? v.urine_output_ml_kg_hr : null;
  const plt = isNum(l.platelets_10e9_l) ? l.platelets_10e9_l : null;
  const bili = isNum(l.bilirubin_mg_dl) ? l.bilirubin_mg_dl : null;
  const vaso = isNum(patient.vasopressor_mcg_kg_min) ? patient.vasopressor_mcg_kg_min : null;
  const sepsisPct = normalizeBundlePct(patient.bundles.sepsis_bundle_completed);

  const pushAudit = (
    suffix: string,
    entry: Omit<DrugAuditEntry, 'id'>
  ) => {
    audits.push({
      id: `${patient.bed_token}-RX-${suffix}`,
      ...entry,
    });
  };

  // 1. Drug-Renal Adjustment Audit
  const renalHits = matchAny(medsLower, RENAL_CLEARED_DRUGS);
  const hasRenalImpairment = (cr !== null && cr >= 1.5) || (uop !== null && uop < 0.5);
  if (hasRenalImpairment && renalHits.length > 0) {
    const severe = (cr !== null && cr >= 3.0) || (uop !== null && uop < 0.3);
    pushAudit('RENAL', {
      category: 'DRUG_RENAL',
      severity: severe ? 'HIGH' : 'MODERATE',
      drugs: renalHits.map(titleCaseDrug),
      trigger: `Cr ${cr !== null ? `${cr} mg/dL` : 'missing'} · UOP ${uop !== null ? `${uop} mL/kg/hr` : 'missing'}`,
      finding: `${renalHits.length} renally eliminated agent(s) active during acute renal impairment or oliguria.`,
      pharmacist_action:
        'Verify eGFR/CrCl trend, therapeutic drug monitoring (TDM) eligibility, and renal-interval review with licensed physician. (No automated dose calculated.)',
    });
  }

  // 2. Nephrotoxic Pairs
  const hasVanco = medsLower.some((m) => m.includes('vancomycin'));
  const hasPipTazo = medsLower.some((m) => m.includes('piperacillin') || m.includes('pip-tazo'));
  const hasColistin = medsLower.some((m) => m.includes('colistin') || m.includes('polymyxin'));
  const aminos = matchAny(medsLower, AMINOGLYCOSIDES);
  const loops = matchAny(medsLower, LOOP_DIURETICS);
  const nsaids = matchAny(medsLower, NSAIDS);

  if (hasVanco && hasPipTazo) {
    pushAudit('VANC-PIPTAZO', {
      category: 'NEPHROTOXIC_PAIR',
      severity: cr !== null && cr >= 1.5 ? 'HIGH' : 'MODERATE',
      drugs: ['Vancomycin', 'Piperacillin-Tazobactam'],
      trigger: cr !== null ? `Concurrent nephrotoxic pair · Cr ${cr} mg/dL` : 'Concurrent nephrotoxic pair',
      finding: 'Concomitant vancomycin + piperacillin-tazobactam elevates acute kidney injury (AKI) risk compared with alternative beta-lactams.',
      pharmacist_action:
        'Evaluate culture-guided narrowing, daily creatinine/UOP surveillance, and TDM trough/AUC review with intensivist.',
    });
  }

  if (aminos.length > 0 && (hasVanco || hasColistin || loops.length > 0)) {
    const pair = [...aminos];
    if (hasVanco) pair.push('vancomycin');
    if (hasColistin) pair.push('colistin');
    if (loops.length > 0) pair.push(...loops);
    pushAudit('AMINO-NEPHRO', {
      category: 'NEPHROTOXIC_PAIR',
      severity: 'HIGH',
      drugs: Array.from(new Set(pair)).map(titleCaseDrug),
      trigger: `Additive nephrotoxicity${cr !== null ? ` · Cr ${cr} mg/dL` : ''}`,
      finding: 'Aminoglycoside combined with concurrent nephrotoxin or loop diuretic markedly increases AKI and ototoxicity risk.',
      pharmacist_action:
        'Confirm microbiological necessity, review safer alternatives, and intensify renal/urine-output monitoring.',
    });
  }

  if (nsaids.length > 0 && (hasRenalImpairment || loops.length > 0)) {
    pushAudit('NSAID-AKI', {
      category: 'NEPHROTOXIC_PAIR',
      severity: 'HIGH',
      drugs: [...nsaids, ...loops].map(titleCaseDrug),
      trigger: hasRenalImpairment ? `Active renal strain (Cr ${cr ?? 'missing'})` : 'NSAID + loop diuretic combination',
      finding: 'NSAID exposure blunts afferent glomerular perfusion and worsens AKI risk in critically ill or diuretic-exposed patients.',
      pharmacist_action:
        'Flag for prescriber review of non-NSAID analgesia options and fluid/electrolyte balance.',
    });
  }

  // 3. Bleeding & Thrombocytopenia Interaction
  const anticoag = matchAny(medsLower, ANTICOAGULANTS);
  const antiplat = matchAny(medsLower, ANTIPLATELETS);
  const bleedingAgents = Array.from(new Set([...anticoag, ...antiplat, ...nsaids]));

  if (plt !== null && plt < 100 && bleedingAgents.length > 0) {
    pushAudit('BLEED-PLT', {
      category: 'BLEEDING_INTERACTION',
      severity: plt < 50 ? 'HIGH' : 'MODERATE',
      drugs: bleedingAgents.map(titleCaseDrug),
      trigger: `Platelets ${Math.round(plt)} ×10⁹/L`,
      finding:
        plt < 50
          ? 'Antithrombotic or NSAID therapy active during severe thrombocytopenia (<50 ×10⁹/L).'
          : 'Antithrombotic or NSAID therapy active during moderate thrombocytopenia (<100 ×10⁹/L).',
      pharmacist_action:
        'Reconcile VTE prophylaxis indication (consider mechanical prophylaxis discussion), bleeding signs, and repeat CBC with intensivist.',
    });
  } else if (anticoag.length > 0 && (antiplat.length > 0 || nsaids.length > 0)) {
    pushAudit('BLEED-COMBO', {
      category: 'BLEEDING_INTERACTION',
      severity: 'MODERATE',
      drugs: bleedingAgents.map(titleCaseDrug),
      trigger: `Dual antithrombotic/NSAID exposure${plt !== null ? ` · Plt ${Math.round(plt)}` : ''}`,
      finding: 'Combined anticoagulant plus antiplatelet or NSAID increases GI and ICU major bleeding risk.',
      pharmacist_action:
        'Confirm ongoing indication for dual therapy and check stress-ulcer gastroprotection appropriateness.',
    });
  }

  // 4. Hepatic Clearance Audit
  const hepaticHits = matchAny(medsLower, HEPATIC_CLEARANCE_DRUGS);
  if (bili !== null && bili >= 2.0 && hepaticHits.length > 0) {
    pushAudit('HEPATIC', {
      category: 'HEPATIC_CLEARANCE',
      severity: bili >= 6.0 ? 'HIGH' : 'MODERATE',
      drugs: hepaticHits.map(titleCaseDrug),
      trigger: `Bilirubin ${bili.toFixed(1)} mg/dL`,
      finding: `${hepaticHits.length} hepatically cleared agent(s) active with elevated bilirubin (accumulation/toxicity risk).`,
      pharmacist_action:
        'Audit sedation depth/delirium, transaminase panel, and hepatically cleared therapy duration with physician team.',
    });
  }

  // 5. Carbapenem + Valproate Interaction
  const carbapenems = matchAny(medsLower, CARBAPENEMS);
  const hasValproate = medsLower.some((m) => m.includes('valproate') || m.includes('valproic'));
  if (carbapenems.length > 0 && hasValproate) {
    pushAudit('CARBA-VALP', {
      category: 'CARBAPENEM_VALPROATE',
      severity: 'HIGH',
      drugs: [...carbapenems.map(titleCaseDrug), 'Valproate'],
      trigger: 'Major drug-drug interaction',
      finding: 'Carbapenems rapidly reduce serum valproate concentrations and risk breakthrough seizures in ICU patients.',
      pharmacist_action:
        'Alert intensivist and neurology immediately to evaluate alternative antimicrobial or anticonvulsant coverage.',
    });
  }

  // 6. QTc Prolongation Stacking
  const qtcHits = matchAny(medsLower, QTC_DRUGS);
  if (qtcHits.length >= 2) {
    pushAudit('QTC-PAIR', {
      category: 'QTC_RISK',
      severity: qtcHits.length >= 3 || qtcHits.some((d) => d.includes('amiodarone')) ? 'HIGH' : 'MODERATE',
      drugs: qtcHits.map(titleCaseDrug),
      trigger: `${qtcHits.length} QTc-prolonging agents`,
      finding: 'Concurrent QTc-prolonging medications raise risk of torsades de pointes, especially with electrolyte shifts.',
      pharmacist_action:
        'Confirm baseline/serial 12-lead ECG QTc interval and verify serum potassium and magnesium monitoring.',
    });
  }

  // 7. High-Alert Vasopressor Infusion Safety
  const vasoMeds = matchAny(medsLower, VASOPRESSOR_DRUGS);
  if ((vaso !== null && vaso >= 0.05) || vasoMeds.length > 0) {
    pushAudit('VASO-SAFETY', {
      category: 'HIGH_ALERT_INFUSION',
      severity: vaso !== null && vaso >= 0.1 ? 'HIGH' : 'MODERATE',
      drugs: vasoMeds.length > 0 ? vasoMeds.map(titleCaseDrug) : ['Vasopressor infusion'],
      trigger: vaso !== null ? `${vaso.toFixed(2)} mcg/kg/min` : 'Active vasopressor agent listed',
      finding: 'High-alert vasoactive infusion requires double-checked concentration, dedicated lumen, and extravasation monitoring.',
      pharmacist_action:
        'Perform independent pump-library verification, confirm central-line access, and audit MAP titration documentation.',
    });
  }

  // 8. Antimicrobial Stewardship & De-escalation
  const broadHits = matchAny(medsLower, BROAD_SPECTRUM_DRUGS);
  const synLower = patient.primary_syndrome.toLowerCase();
  const isSepsis = synLower.includes('sepsis') || synLower.includes('shock');
  const admDays = isNum(patient.admission_days) ? patient.admission_days : null;
  if (broadHits.length > 0 && ((isSepsis && (sepsisPct === null || sepsisPct < 100)) || (admDays !== null && admDays >= 3))) {
    pushAudit('AMS-REVIEW', {
      category: 'ANTIMICROBIAL_STEWARDSHIP',
      severity: isSepsis && (sepsisPct === null || sepsisPct < 100) ? 'HIGH' : 'LOW',
      drugs: broadHits.map(titleCaseDrug),
      trigger:
        isSepsis && (sepsisPct === null || sepsisPct < 100)
          ? `Sepsis bundle ${sepsisPct === null ? 'undocumented' : `${sepsisPct}%`}`
          : `ICU Day ${admDays} on broad-spectrum therapy`,
      finding:
        isSepsis && (sepsisPct === null || sepsisPct < 100)
          ? 'Broad-spectrum antimicrobial therapy active with incomplete sepsis bundle documentation.'
          : 'Broad-spectrum antimicrobials continued past 48–72h stewardship checkpoint.',
      pharmacist_action:
        'Verify paired blood cultures, time-to-first-dose audit, and culture-guided de-escalation or duration plan.',
    });
  }

  return audits;
}
