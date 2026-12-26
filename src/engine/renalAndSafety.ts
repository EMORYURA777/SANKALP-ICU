import type { AmsCheckpoint, AllergyConflict, CrClResult } from './types';

function isNum(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

/**
 * Cockcroft-Gault creatinine clearance estimator (mL/min).
 * Strictly NEVER imputes missing age, weight, sex, or serum creatinine.
 */
export function computeCockcroftGault(params: {
  ageYrs?: number | null;
  weightKg?: number | null;
  sex?: 'M' | 'F' | null;
  creatinineMgDl?: number | null;
}): CrClResult {
  const missing: string[] = [];
  if (!isNum(params.ageYrs) || params.ageYrs <= 0) missing.push('age_yrs');
  if (!isNum(params.weightKg) || params.weightKg <= 0) missing.push('weight_kg');
  if (params.sex !== 'M' && params.sex !== 'F') missing.push('sex');
  if (!isNum(params.creatinineMgDl) || params.creatinineMgDl <= 0) missing.push('creatinine_mg_dl');

  if (missing.length > 0) {
    return {
      crcl_ml_min: null,
      status: 'MISSING_INPUTS',
      missing_inputs: missing,
      formula_note: `Cockcroft-Gault withheld; missing: ${missing.join(', ')}.`,
    };
  }

  const raw = ((140 - params.ageYrs!) * params.weightKg!) / (72 * params.creatinineMgDl!);
  const crcl = Math.round((params.sex === 'F' ? raw * 0.85 : raw) * 10) / 10;

  let status: CrClResult['status'] = 'NORMAL';
  if (crcl < 15) status = 'CRITICAL';
  else if (crcl < 30) status = 'SEVERE';
  else if (crcl < 50) status = 'MODERATE';
  else if (crcl < 90) status = 'MILD';

  return {
    crcl_ml_min: crcl,
    status,
    missing_inputs: [],
    formula_note: `Cockcroft-Gault (${params.sex === 'F' ? '×0.85 female factor' : 'male'} · actual body weight ${params.weightKg} kg · verify stability in AKI).`,
  };
}

interface CrossReactivityRule {
  allergenKeys: string[];
  classLabel: string;
  drugKeys: string[];
  severity: 'HIGH' | 'MODERATE';
  guidance: string;
}

const ALLERGY_RULES: CrossReactivityRule[] = [
  {
    allergenKeys: ['penicillin', 'ampicillin', 'amoxicillin', 'piperacillin'],
    classLabel: 'Penicillin / Beta-Lactam',
    drugKeys: ['piperacillin', 'pip-tazo', 'amoxicillin', 'ampicillin', 'meropenem', 'imipenem', 'ertapenem', 'ceftriaxone', 'cefepime', 'cefazolin'],
    severity: 'HIGH',
    guidance: 'Confirm prior reaction severity (IgE/anaphylaxis vs delayed rash) before any beta-lactam exposure; consult intensivist & pharmacist for safe alternative class.',
  },
  {
    allergenKeys: ['cephalosporin', 'ceftriaxone', 'cefepime', 'cefazolin'],
    classLabel: 'Cephalosporin',
    drugKeys: ['ceftriaxone', 'cefepime', 'ceftazidime', 'cefazolin'],
    severity: 'HIGH',
    guidance: 'Avoid same-class cephalosporin pending documented reaction history and side-chain review.',
  },
  {
    allergenKeys: ['sulfa', 'sulfonamide', 'cotrimoxazole', 'tmp-smx'],
    classLabel: 'Sulfonamide',
    drugKeys: ['cotrimoxazole', 'sulfamethoxazole', 'furosemide', 'torsemide', 'acetazolamide'],
    severity: 'MODERATE',
    guidance: 'Review allergy history carefully; cross-reactivity risk is highest with sulfonamide antimicrobials.',
  },
  {
    allergenKeys: ['nsaid', 'aspirin', 'diclofenac', 'ibuprofen', 'ketorolac', 'naproxen'],
    classLabel: 'NSAID / Salicylate',
    drugKeys: ['aspirin', 'diclofenac', 'ibuprofen', 'ketorolac', 'naproxen', 'piroxicam'],
    severity: 'HIGH',
    guidance: 'Avoid NSAID/salicylate exposure pending allergy verification (bronchospasm/anaphylaxis risk).',
  },
  {
    allergenKeys: ['fluoroquinolone', 'ciprofloxacin', 'levofloxacin', 'moxifloxacin'],
    classLabel: 'Fluoroquinolone',
    drugKeys: ['ciprofloxacin', 'levofloxacin', 'moxifloxacin', 'ofloxacin'],
    severity: 'HIGH',
    guidance: 'Flag documented fluoroquinolone allergy and review non-quinolone antimicrobial options.',
  },
  {
    allergenKeys: ['vancomycin', 'red man'],
    classLabel: 'Glycopeptide (Vancomycin)',
    drugKeys: ['vancomycin'],
    severity: 'HIGH',
    guidance: 'Differentiate infusion reaction from true IgE hypersensitivity with physician before continuation.',
  },
  {
    allergenKeys: ['carbapenem', 'meropenem', 'imipenem'],
    classLabel: 'Carbapenem',
    drugKeys: ['meropenem', 'imipenem', 'ertapenem', 'doripenem'],
    severity: 'HIGH',
    guidance: 'Contraindication alert pending allergy history verification.',
  },
];

/**
 * Checks documented patient allergies against active medications for direct and class cross-reactivity risks.
 * Zero automated drug doses emitted.
 */
export function detectAllergyConflicts(
  allergies: string[] | undefined,
  activeMedications: string[] | undefined
): AllergyConflict[] {
  const allergyList = (allergies ?? []).map((a) => a.trim()).filter(Boolean);
  const medList = (activeMedications ?? []).map((m) => m.trim()).filter(Boolean);
  if (allergyList.length === 0 || medList.length === 0) return [];

  const conflicts: AllergyConflict[] = [];
  const seen = new Set<string>();

  for (const allergen of allergyList) {
    const aLow = allergen.toLowerCase();
    // Direct name match
    for (const med of medList) {
      const mLow = med.toLowerCase();
      if (mLow.includes(aLow) || aLow.includes(mLow)) {
        const key = `${aLow}::${mLow}`;
        if (!seen.has(key)) {
          seen.add(key);
          conflicts.push({
            allergen,
            medication: med,
            severity: 'HIGH',
            match_type: 'DIRECT',
            guidance: `Direct match between documented allergy (${allergen}) and active agent (${med}). Hold verification with licensed prescriber.`,
          });
        }
      }
    }

    // Class cross-reactivity rules
    for (const rule of ALLERGY_RULES) {
      if (!rule.allergenKeys.some((k) => aLow.includes(k))) continue;
      for (const med of medList) {
        const mLow = med.toLowerCase();
        if (!rule.drugKeys.some((k) => mLow.includes(k))) continue;
        const key = `${aLow}::${mLow}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const isSameFamilyWeak =
          rule.classLabel === 'Penicillin / Beta-Lactam' &&
          (mLow.includes('meropenem') || mLow.includes('imipenem') || mLow.includes('ceftriaxone') || mLow.includes('cefepime'));
        conflicts.push({
          allergen,
          medication: med,
          severity: isSameFamilyWeak ? 'MODERATE' : rule.severity,
          match_type: 'CROSS_REACTIVITY',
          guidance: isSameFamilyWeak
            ? `${rule.classLabel} cross-reactivity check: ${med} may be considered only after physician confirms prior reaction phenotype.`
            : rule.guidance,
        });
      }
    }
  }

  return conflicts;
}

const ANTIMICROBIAL_KEYWORDS = [
  'meropenem',
  'imipenem',
  'ertapenem',
  'vancomycin',
  'colistin',
  'polymyxin',
  'piperacillin',
  'cefepime',
  'ceftriaxone',
  'ceftazidime',
  'amikacin',
  'gentamicin',
  'levofloxacin',
  'ciprofloxacin',
  'azithromycin',
  'metronidazole',
  'fluconazole',
  'linezolid',
  'cefazolin',
];

/**
 * Tracks 48h and 72h Antimicrobial Stewardship (AMS) review checkpoints.
 */
export function evaluateAmsCheckpoint(params: {
  admissionDays?: number | null;
  antimicrobialStartDay?: number | null;
  activeMedications?: string[];
  sepsisBundlePct?: number | null;
}): AmsCheckpoint {
  const meds = (params.activeMedications ?? []).filter((m) =>
    ANTIMICROBIAL_KEYWORDS.some((kw) => m.toLowerCase().includes(kw))
  );

  if (meds.length === 0) {
    return {
      status: 'NO_ANTIMICROBIAL',
      therapy_days: null,
      active_antimicrobials: [],
      next_action: 'No systemic antimicrobials listed on active profile.',
    };
  }

  const adm = isNum(params.admissionDays) ? params.admissionDays : null;
  const start = isNum(params.antimicrobialStartDay) ? params.antimicrobialStartDay : adm !== null ? 1 : null;
  const therapyDays = adm !== null && start !== null ? Math.max(1, adm - start + 1) : null;

  if (therapyDays === null) {
    return {
      status: 'BASELINE_48H',
      therapy_days: null,
      active_antimicrobials: meds,
      next_action: 'Record antimicrobial start day to track 48h/72h de-escalation window.',
    };
  }

  if (therapyDays >= 4) {
    return {
      status: 'OVERDUE_72H',
      therapy_days: therapyDays,
      active_antimicrobials: meds,
      next_action: `Day ${therapyDays}: 72h culture-guided de-escalation, duration stop-date, and ID/stewardship review overdue.`,
    };
  }
  if (therapyDays === 3) {
    return {
      status: 'DUE_72H',
      therapy_days: therapyDays,
      active_antimicrobials: meds,
      next_action: '72h checkpoint: finalize culture susceptibility narrowing or documented continuation rationale.',
    };
  }
  if (therapyDays === 2) {
    return {
      status: 'DUE_48H',
      therapy_days: therapyDays,
      active_antimicrobials: meds,
      next_action: '48h timeout: verify blood cultures, source control, and empiric spectrum appropriateness.',
    };
  }

  return {
    status: 'BASELINE_48H',
    therapy_days: therapyDays,
    active_antimicrobials: meds,
    next_action:
      params.sepsisBundlePct !== null && params.sepsisBundlePct !== undefined && params.sepsisBundlePct < 100
        ? `Day 1: close remaining sepsis bundle elements (${params.sepsisBundlePct}%) and schedule 48h review.`
        : 'Day 1 baseline: confirm paired cultures obtained; schedule 48h stewardship timeout.',
  };
}
