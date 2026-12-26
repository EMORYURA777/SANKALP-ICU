import type {
  AbgInterpretation,
  FacilityStockItem,
  ScopeWarning,
  TdmTrackerResult,
} from './types';

function isNum(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

const MATERNAL_PATTERN =
  /\b(obstetric|maternal|pregnan\w*|postpartum|pre-?eclampsia|eclampsia|pph|hellp|antenatal|peripartum|cesarean|caesarean|abruption)\b/i;

/**
 * Flags populations where adult NEWS2/qSOFA/SOFA-proxy thresholds require
 * specialized scoring tools (PEWS for <16y, MEOWS/obstetric criteria for maternal).
 */
export function evaluateScopeWarnings(params: {
  ageYrs: number | null | undefined;
  primarySyndrome: string;
}): ScopeWarning[] {
  const warnings: ScopeWarning[] = [];

  if (isNum(params.ageYrs) && params.ageYrs < 16) {
    warnings.push({
      scope: 'PEDIATRIC',
      title: 'Pediatric Scoring Scope Warning',
      detail: `Patient age ${params.ageYrs}y is outside the adult NEWS2/qSOFA/SOFA-proxy validation range (≥16y). Re-evaluate immediately using PEWS and age-adjusted pediatric vitals/sepsis criteria.`,
    });
  }

  if (MATERNAL_PATTERN.test(params.primarySyndrome)) {
    warnings.push({
      scope: 'MATERNAL',
      title: 'Maternal / Obstetric Scope Warning',
      detail:
        'Obstetric and postpartum physiology shifts baseline HR, BP, RR, and labs. Cross-check bedside findings against MEOWS / obstetric early warning triggers and obstetric critical-care review.',
    });
  }

  return warnings;
}

/**
 * Deterministic ABG, acid-base, lactate, and oxygenation interpretation helper.
 * Never imputes missing values and never emits drug dosing instructions.
 */
export function interpretAbg(params: {
  ph?: number | null;
  paco2?: number | null;
  lactate_mmol_l?: number | null;
  pao2_fio2_ratio?: number | null;
}): AbgInterpretation {
  const ph = isNum(params.ph) ? params.ph : null;
  const paco2 = isNum(params.paco2) ? params.paco2 : null;
  const lactate = isNum(params.lactate_mmol_l) ? params.lactate_mmol_l : null;
  const pf = isNum(params.pao2_fio2_ratio) ? params.pao2_fio2_ratio : null;

  const missing: string[] = [];
  if (ph === null) missing.push('ph');
  if (paco2 === null) missing.push('paco2');
  if (lactate === null) missing.push('lactate_mmol_l');
  if (pf === null) missing.push('pao2_fio2_ratio');

  let acidBasePattern: AbgInterpretation['acid_base_pattern'] = 'INCOMPLETE';
  let acidBaseLabel = 'Incomplete (pH or PaCO2 missing)';

  if (ph !== null && paco2 !== null) {
    const mixedLactate = lactate !== null && lactate >= 2.0;
    if (ph < 7.35) {
      if (paco2 > 45) {
        acidBasePattern = mixedLactate ? 'MIXED_ACIDOSIS' : 'RESPIRATORY_ACIDOSIS';
        acidBaseLabel = mixedLactate
          ? 'Mixed respiratory & lactic acidosis'
          : 'Primary respiratory acidosis';
      } else if (paco2 < 35) {
        acidBasePattern = 'METABOLIC_ACIDOSIS_COMPENSATING';
        acidBaseLabel = 'Metabolic acidosis with respiratory compensation';
      } else {
        acidBasePattern = 'METABOLIC_OR_MIXED_ACIDOSIS';
        acidBaseLabel = 'Metabolic or mixed acidosis (check HCO3/BE)';
      }
    } else if (ph > 7.45) {
      if (paco2 < 35) {
        acidBasePattern = 'RESPIRATORY_ALKALOSIS';
        acidBaseLabel = 'Primary respiratory alkalosis';
      } else if (paco2 > 45) {
        acidBasePattern = 'METABOLIC_ALKALOSIS_COMPENSATING';
        acidBaseLabel = 'Metabolic alkalosis with hypoventilatory compensation';
      } else {
        acidBasePattern = 'METABOLIC_OR_MIXED_ALKALOSIS';
        acidBaseLabel = 'Metabolic or mixed alkalosis (check HCO3/electrolytes)';
      }
    } else {
      if (paco2 > 45) {
        acidBasePattern = 'COMPENSATED_HYPERCAPNIA';
        acidBaseLabel = 'Normal pH with hypercapnia (chronic/compensated or mixed)';
      } else if (paco2 < 35) {
        acidBasePattern = 'COMPENSATED_HYPOCAPNIA';
        acidBaseLabel = 'Normal pH with hypocapnia (compensated or mixed)';
      } else {
        acidBasePattern = 'NORMAL_PH_PACO2';
        acidBaseLabel = 'Normal pH and PaCO2';
      }
    }
  }

  const hypoxemiaBand: AbgInterpretation['hypoxemia_band'] =
    pf === null
      ? 'MISSING'
      : pf < 100
        ? 'SEVERE'
        : pf < 200
          ? 'MODERATE'
          : pf < 300
            ? 'MILD'
            : 'ADEQUATE';

  const lactateStatus: AbgInterpretation['lactate_status'] =
    lactate === null
      ? 'MISSING'
      : lactate >= 4.0
        ? 'SEVERE'
        : lactate >= 2.0
          ? 'ELEVATED'
          : 'NORMAL';

  let status: AbgInterpretation['status'] = 'NORMAL';
  if (missing.length === 4) {
    status = 'MISSING_DATA';
  } else if (
    (ph !== null && ph < 7.25) ||
    (ph !== null && ph > 7.55) ||
    (lactate !== null && lactate >= 4.0) ||
    (pf !== null && pf < 100)
  ) {
    status = 'CRITICAL';
  } else if (
    (ph !== null && (ph < 7.35 || ph > 7.45)) ||
    (paco2 !== null && (paco2 > 45 || paco2 < 35)) ||
    (lactate !== null && lactate >= 2.0) ||
    (pf !== null && pf < 300)
  ) {
    status = 'ABNORMAL';
  } else if (missing.length > 0) {
    status = 'INCOMPLETE';
  }

  const parts: string[] = [];
  if (ph !== null && paco2 !== null) parts.push(`${acidBaseLabel} (pH ${ph.toFixed(2)}, PaCO2 ${Math.round(paco2)})`);
  else if (ph !== null) parts.push(`pH ${ph.toFixed(2)} (PaCO2 missing)`);
  else if (paco2 !== null) parts.push(`PaCO2 ${Math.round(paco2)} mmHg (pH missing)`);
  else parts.push('pH & PaCO2 missing');

  if (pf !== null) {
    parts.push(`P/F ${Math.round(pf)} (${hypoxemiaBand.toLowerCase()})`);
  }
  if (lactate !== null) {
    parts.push(`Lactate ${lactate.toFixed(1)} (${lactateStatus.toLowerCase()})`);
  }

  const note =
    missing.length > 0
      ? `Not imputed: ${missing.join(', ')}. Verify HCO3/base excess & clinical context at bedside.`
      : 'Confirm HCO3/base excess and anion gap directly on the printed ABG strip.';

  return {
    status,
    acid_base_pattern: acidBasePattern,
    acid_base_label: acidBaseLabel,
    hypoxemia_band: hypoxemiaBand,
    lactate_status: lactateStatus,
    missing_fields: missing,
    summary: parts.join(' · '),
    note,
  };
}

const TDM_AGENTS = ['vancomycin', 'amikacin', 'gentamicin', 'tobramycin'];

/**
 * Tracks therapeutic drug monitoring (TDM) review reminders for vancomycin
 * and aminoglycosides. Never generates numeric drug doses.
 */
export function evaluateTdmTracker(params: {
  activeMedications?: string[];
  admissionDays?: number | null;
  antimicrobialStartDay?: number | null;
  creatinineMgDl?: number | null;
  urineOutputMlKgHr?: number | null;
}): TdmTrackerResult {
  const meds = params.activeMedications ?? [];
  const tracked = meds.filter((m) => {
    const low = m.toLowerCase();
    return TDM_AGENTS.some((a) => low.includes(a));
  });

  if (tracked.length === 0) {
    return {
      status: 'NOT_APPLICABLE',
      tracked_agents: [],
      therapy_days: null,
      rationale: 'No vancomycin or aminoglycoside therapy documented.',
      next_action: 'No TDM sampling reminder active.',
    };
  }

  const adm = isNum(params.admissionDays) ? params.admissionDays : null;
  const start = isNum(params.antimicrobialStartDay) ? params.antimicrobialStartDay : null;
  const therapyDays =
    adm !== null && start !== null ? Math.max(1, Math.round(adm - start + 1)) : null;

  const hasAkiSignal =
    (isNum(params.creatinineMgDl) && params.creatinineMgDl >= 2.0) ||
    (isNum(params.urineOutputMlKgHr) && params.urineOutputMlKgHr < 0.5);

  if (hasAkiSignal) {
    const renalDrivers: string[] = [];
    if (isNum(params.creatinineMgDl) && params.creatinineMgDl >= 2.0) {
      renalDrivers.push(`Cr ${params.creatinineMgDl.toFixed(2)}`);
    }
    if (isNum(params.urineOutputMlKgHr) && params.urineOutputMlKgHr < 0.5) {
      renalDrivers.push(`oliguria (${params.urineOutputMlKgHr.toFixed(2)})`);
    }
    return {
      status: 'URGENT_AKI_TDM',
      tracked_agents: tracked,
      therapy_days: therapyDays,
      rationale: `Impaired renal clearance signal (${renalDrivers.join(', ')}) during ${tracked.join(' + ')} exposure.`,
      next_action:
        'Urgent clinical pharmacist & intensivist review for serum level sampling timing, interval reassessment, and nephrotoxin alternatives.',
    };
  }

  const dueByDay =
    (therapyDays !== null && therapyDays >= 2) || (therapyDays === null && adm !== null && adm >= 2);

  if (dueByDay) {
    return {
      status: 'DUE_TROUGH',
      tracked_agents: tracked,
      therapy_days: therapyDays,
      rationale: `${tracked.join(' + ')} exposure ${therapyDays !== null ? `at therapy day ${therapyDays}` : `on ICU day ${adm}`} warrants scheduled level check.`,
      next_action:
        'Verify scheduled trough/AUC serum concentration draw and latest renal panel with clinical pharmacist.',
    };
  }

  return {
    status: 'BASELINE_CHECK',
    tracked_agents: tracked,
    therapy_days: therapyDays,
    rationale: `${tracked.join(' + ')} initiated; confirm baseline renal clearance and sampling plan.`,
    next_action:
      'Log therapy start day and plan initial serum concentration monitoring window per institutional protocol.',
  };
}

export const DEFAULT_FACILITY_STOCK_ITEMS: Omit<FacilityStockItem, 'status'>[] = [
  { id: 'norepinephrine', label: 'Norepinephrine infusion', category: 'VASOPRESSOR' },
  { id: 'vasopressin', label: 'Vasopressin infusion', category: 'VASOPRESSOR' },
  { id: 'meropenem', label: 'Meropenem', category: 'ANTIMICROBIAL' },
  { id: 'pip_tazo', label: 'Piperacillin-Tazobactam', category: 'ANTIMICROBIAL' },
  { id: 'vancomycin', label: 'Vancomycin', category: 'ANTIMICROBIAL' },
  { id: 'enoxaparin', label: 'Enoxaparin / LMWH', category: 'ANTICOAGULANT' },
  { id: 'sedation', label: 'Propofol / Sedation', category: 'SEDATION' },
  { id: 'abg_cartridge', label: 'ABG analyzer cartridges', category: 'DIAGNOSTICS' },
  { id: 'o2_manifold', label: 'Liquid / Manifold O2 reserve', category: 'OXYGEN' },
];

export function buildDefaultFacilityStock(oxygenStatus?: string): FacilityStockItem[] {
  return DEFAULT_FACILITY_STOCK_ITEMS.map((item) => {
    let status: FacilityStockItem['status'] = 'ADEQUATE';
    if (item.id === 'o2_manifold') {
      if (oxygenStatus === 'CRITICAL' || oxygenStatus === 'RESERVE_ONLY') {
        status = 'CRITICAL_OUT';
      } else if (oxygenStatus === 'PRESSURE_LOW') {
        status = 'LOW';
      }
    }
    return { ...item, status };
  });
}
