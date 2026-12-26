import { mergeRedactions, sanitizeBedToken, scrubJsonObject, scrubPiiText } from './pii';
import type {
  FacilityRecord,
  FacilityTier,
  InputFormat,
  ObservationPoint,
  OxygenStatus,
  ParseResult,
  PatientRecord,
  PiiRedactionEntry,
  VentMode,
} from './types';

function parseMedicationList(v: unknown): string[] | undefined {
  if (!v) return undefined;
  if (Array.isArray(v)) {
    const cleaned = v.map((x) => String(x).trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  const s = String(v).trim();
  if (!s) return undefined;
  const cleaned = s.split(/[;|,]/).map((x) => x.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : undefined;
}

function parseBoolFlag(v: unknown): boolean | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['true', '1', 'yes', 'y', 'scale2', 'scale_2'].includes(s)) return true;
  if (['false', '0', 'no', 'n', 'scale1', 'scale_1'].includes(s)) return false;
  return undefined;
}

function parseSex(v: unknown): 'M' | 'F' | null {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim().toUpperCase();
  if (s === 'M' || s === 'MALE') return 'M';
  if (s === 'F' || s === 'FEMALE') return 'F';
  return null;
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || String(v).trim().toLowerCase() === 'null' || String(v).trim().toLowerCase() === 'na' || String(v).trim() === '-') {
    return null;
  }
  const n = Number(String(v).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function toBoolOrPct(v: unknown): boolean | number | null {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (s === 'true' || s === 'yes' || s === 'y' || s === 'done' || s === 'complete' || s === 'completed') return 100;
  if (s === 'false' || s === 'no' || s === 'n' || s === 'pending' || s === 'incomplete') return 0;
  const n = toNum(s);
  if (n !== null) return n;
  return null;
}

function parseTier(v: unknown): FacilityTier {
  const s = String(v ?? '').trim().toUpperCase();
  if (s === 'MC' || s.includes('MEDICAL')) return 'MC';
  if (s === 'SDH' || s.includes('SUB')) return 'SDH';
  if (s === 'CCB' || s.includes('CRITICAL')) return 'CCB';
  return 'DH';
}

function parseOxygenStatus(v: unknown): OxygenStatus {
  const s = String(v ?? '').trim().toUpperCase();
  if (s.includes('CRIT')) return 'CRITICAL';
  if (s.includes('RESERVE')) return 'RESERVE_ONLY';
  if (s.includes('LOW') || s.includes('PRESSURE') || s.includes('WARN')) return 'PRESSURE_LOW';
  return 'NORMAL';
}

function parseVentMode(v: unknown): VentMode {
  const s = String(v ?? '').trim().toLowerCase();
  if (s.includes('inv') || s === 'mv' || s.includes('ett') || s.includes('mech')) return 'invasive';
  if (s.includes('niv') || s.includes('bipap') || s.includes('cpap') || s.includes('hfnc')) return 'NIV';
  return 'none';
}

function defaultFacility(facilityId: string): FacilityRecord {
  const tier = facilityId.includes('MC')
    ? 'MC'
    : facilityId.includes('SDH')
      ? 'SDH'
      : facilityId.includes('CCB')
        ? 'CCB'
        : 'DH';
  return {
    facility_id: facilityId,
    facility_name: `${facilityId} (${tier === 'MC' ? 'Medical College' : tier === 'DH' ? 'District Hospital' : tier === 'SDH' ? 'Sub-Divisional Hospital' : 'Critical Care Block'})`,
    district: 'Unassigned',
    facility_tier: tier,
    active_icu_beds: 0,
    total_icu_beds: tier === 'MC' ? 30 : tier === 'DH' ? 16 : 10,
    ventilator_avail: tier === 'MC' ? 6 : 2,
    ventilator_total: tier === 'MC' ? 20 : 8,
    nurse_to_patient_ratio: tier === 'MC' ? 2 : 3,
    oxygen_status: 'NORMAL',
    minutes_since_last_report: 30,
  };
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function normalizePatientFromRecord(
  obj: Record<string, unknown>,
  idx: number,
  sourceFormat: InputFormat
): PatientRecord {
  const get = (...keys: string[]): unknown => {
    for (const k of keys) {
      if (k in obj && obj[k] !== undefined && obj[k] !== '') return obj[k];
      const lowerKey = Object.keys(obj).find((ok) => ok.toLowerCase() === k.toLowerCase());
      if (lowerKey && obj[lowerKey] !== undefined && obj[lowerKey] !== '') return obj[lowerKey];
    }
    return undefined;
  };

  const facilityId = String(get('facility_id', 'facility', 'hospital_id', 'site') ?? 'FAC-01').trim().toUpperCase();
  const bedToken = sanitizeBedToken(String(get('bed_token', 'bed', 'bed_id', 'token') ?? ''), idx);
  const vitalsObj = (obj.vitals && typeof obj.vitals === 'object' ? obj.vitals : obj) as Record<string, unknown>;
  const priorVitalsObj = (obj.prior_vitals && typeof obj.prior_vitals === 'object' ? obj.prior_vitals : obj) as Record<string, unknown>;
  const labsObj = (obj.labs && typeof obj.labs === 'object' ? obj.labs : obj) as Record<string, unknown>;
  const priorLabsObj = (obj.prior_labs && typeof obj.prior_labs === 'object' ? obj.prior_labs : obj) as Record<string, unknown>;
  const bundlesObj = (obj.bundles && typeof obj.bundles === 'object' ? obj.bundles : obj) as Record<string, unknown>;

  const ventMode = parseVentMode(get('vent_mode', 'ventilator', 'respiratory_support'));
  const rawSuppO2 = vitalsObj.supplemental_o2 ?? get('supplemental_o2', 'o2_support');
  const suppO2 =
    rawSuppO2 === undefined || rawSuppO2 === null || rawSuppO2 === ''
      ? ventMode !== 'none'
      : String(rawSuppO2).toLowerCase() === 'true' || String(rawSuppO2).toLowerCase() === 'yes' || String(rawSuppO2) === '1';

  const pickNested = (target: Record<string, unknown>, ...keys: string[]) => {
    for (const k of keys) {
      if (k in target) return toNum(target[k]);
      const lk = Object.keys(target).find((x) => x.toLowerCase() === k.toLowerCase());
      if (lk) return toNum(target[lk]);
    }
    return null;
  };

  const hasPriorVitals =
    (obj.prior_vitals && typeof obj.prior_vitals === 'object') ||
    ['prior_hr', 'prev_hr', 'prior_rr', 'prev_rr', 'prior_sbp', 'prev_sbp', 'prior_spo2', 'prev_spo2'].some(
      (k) => get(k) !== undefined
    );

  const hasPriorLabs =
    (obj.prior_labs && typeof obj.prior_labs === 'object') ||
    ['prior_lactate', 'prev_lactate', 'prior_creatinine', 'prev_creatinine', 'prior_pao2_fio2_ratio'].some(
      (k) => get(k) !== undefined
    );

  const obsHistoryRaw = Array.isArray(obj.observation_history)
    ? (obj.observation_history as ObservationPoint[])
    : undefined;

  return {
    facility_id: facilityId,
    bed_token: bedToken,
    age_yrs: toNum(get('age_yrs', 'age')),
    sex: parseSex(get('sex', 'gender')),
    weight_kg: toNum(get('weight_kg', 'weight', 'wt_kg', 'wt')),
    admission_days: toNum(get('admission_days', 'icu_day', 'los_days')),
    antimicrobial_start_day: toNum(get('antimicrobial_start_day', 'abx_start_day', 'ams_start_day')),
    primary_syndrome: String(get('primary_syndrome', 'syndrome', 'diagnosis', 'dx') ?? 'Unspecified critical illness').trim(),
    vent_mode: ventMode,
    spo2_scale_2: parseBoolFlag(get('spo2_scale_2', 'news2_scale_2', 'hypercapnic_target')),
    vasopressor_mcg_kg_min: toNum(get('vasopressor_mcg_kg_min', 'vasopressor', 'norepi', 'noradrenaline')),
    prior_vasopressor_mcg_kg_min: toNum(get('prior_vasopressor_mcg_kg_min', 'prev_vasopressor', 'prior_vasopressor')),
    active_medications: parseMedicationList(get('active_medications', 'medications', 'meds')),
    allergies: parseMedicationList(get('allergies', 'drug_allergies', 'allergy')),
    observation_history: obsHistoryRaw,
    vitals: {
      hr: pickNested(vitalsObj, 'hr', 'heart_rate'),
      rr: pickNested(vitalsObj, 'rr', 'resp_rate', 'respiratory_rate'),
      sbp: pickNested(vitalsObj, 'sbp', 'systolic_bp'),
      dbp: pickNested(vitalsObj, 'dbp', 'diastolic_bp'),
      map: pickNested(vitalsObj, 'map', 'mean_arterial_pressure'),
      spo2: pickNested(vitalsObj, 'spo2', 'o2_sat'),
      supplemental_o2: suppO2,
      temp_c: pickNested(vitalsObj, 'temp_c', 'temp', 'temperature'),
      gcs: pickNested(vitalsObj, 'gcs'),
      urine_output_ml_kg_hr: pickNested(vitalsObj, 'urine_output_ml_kg_hr', 'urine_output', 'uop'),
    },
    prior_vitals: hasPriorVitals
      ? {
          hr: pickNested(priorVitalsObj, 'hr', 'prior_hr', 'prev_hr'),
          rr: pickNested(priorVitalsObj, 'rr', 'prior_rr', 'prev_rr'),
          sbp: pickNested(priorVitalsObj, 'sbp', 'prior_sbp', 'prev_sbp'),
          dbp: pickNested(priorVitalsObj, 'dbp', 'prior_dbp', 'prev_dbp'),
          map: pickNested(priorVitalsObj, 'map', 'prior_map', 'prev_map'),
          spo2: pickNested(priorVitalsObj, 'spo2', 'prior_spo2', 'prev_spo2'),
          temp_c: pickNested(priorVitalsObj, 'temp_c', 'prior_temp_c', 'prev_temp_c', 'prev_temp'),
          gcs: pickNested(priorVitalsObj, 'gcs', 'prior_gcs', 'prev_gcs'),
          urine_output_ml_kg_hr: pickNested(priorVitalsObj, 'urine_output_ml_kg_hr', 'prior_uop', 'prev_uop'),
        }
      : undefined,
    labs: {
      lactate_mmol_l: pickNested(labsObj, 'lactate_mmol_l', 'lactate'),
      pao2_fio2_ratio: pickNested(labsObj, 'pao2_fio2_ratio', 'pf_ratio', 'pao2_fio2'),
      ph: pickNested(labsObj, 'ph'),
      paco2: pickNested(labsObj, 'paco2'),
      creatinine_mg_dl: pickNested(labsObj, 'creatinine_mg_dl', 'creatinine', 'cr'),
      platelets_10e9_l: pickNested(labsObj, 'platelets_10e9_l', 'platelets', 'plt'),
      bilirubin_mg_dl: pickNested(labsObj, 'bilirubin_mg_dl', 'bilirubin', 'bili'),
      wbc_10e9_l: pickNested(labsObj, 'wbc_10e9_l', 'wbc'),
    },
    prior_labs: hasPriorLabs
      ? {
          lactate_mmol_l: pickNested(priorLabsObj, 'lactate_mmol_l', 'prior_lactate', 'prev_lactate'),
          pao2_fio2_ratio: pickNested(priorLabsObj, 'pao2_fio2_ratio', 'prior_pao2_fio2_ratio', 'prev_pf_ratio'),
          creatinine_mg_dl: pickNested(priorLabsObj, 'creatinine_mg_dl', 'prior_creatinine', 'prev_creatinine'),
          platelets_10e9_l: pickNested(priorLabsObj, 'platelets_10e9_l', 'prior_platelets', 'prev_platelets'),
        }
      : undefined,
    bundles: {
      sepsis_bundle_completed: toBoolOrPct(bundlesObj.sepsis_bundle_completed ?? get('sepsis_bundle_completed', 'sepsis_bundle')),
      ventilator_bundle_completed: toBoolOrPct(bundlesObj.ventilator_bundle_completed ?? get('ventilator_bundle_completed', 'vent_bundle', 'vap_bundle')),
      last_abg_mins_ago: toNum(bundlesObj.last_abg_mins_ago ?? get('last_abg_mins_ago', 'last_abg_min')),
    },
    source_format: sourceFormat,
  };
}

function normalizeFacilityFromRecord(obj: Record<string, unknown>, idx: number): FacilityRecord {
  const facilityId = String(obj.facility_id ?? `FAC-${String(idx + 1).padStart(2, '0')}`).trim().toUpperCase();
  const tier = parseTier(obj.facility_tier ?? obj.tier);
  const totalBeds = toNum(obj.total_icu_beds) ?? (tier === 'MC' ? 32 : tier === 'DH' ? 16 : 10);
  const activeBeds = toNum(obj.active_icu_beds) ?? 0;
  return {
    facility_id: facilityId,
    facility_name: String(obj.facility_name ?? `${facilityId} ${tier}`).trim(),
    district: String(obj.district ?? 'State Grid').trim(),
    facility_tier: tier,
    active_icu_beds: activeBeds,
    total_icu_beds: totalBeds,
    ventilator_avail: toNum(obj.ventilator_avail) ?? 0,
    ventilator_total: toNum(obj.ventilator_total) ?? Math.max(activeBeds, toNum(obj.ventilator_avail) ?? 4),
    nurse_to_patient_ratio: toNum(obj.nurse_to_patient_ratio) ?? 2,
    oxygen_status: parseOxygenStatus(obj.oxygen_status),
    minutes_since_last_report: toNum(obj.minutes_since_last_report) ?? 25,
    hub_facility_id: obj.hub_facility_id ? String(obj.hub_facility_id).trim().toUpperCase() : undefined,
    distance_to_hub_km: toNum(obj.distance_to_hub_km) ?? undefined,
    maintenance_alerts: Array.isArray(obj.maintenance_alerts)
      ? obj.maintenance_alerts.map(String)
      : obj.maintenance_alerts
        ? [String(obj.maintenance_alerts)]
        : [],
  };
}

function parseFhirBundle(
  bundle: Record<string, unknown>,
  redactions: PiiRedactionEntry[],
  warnings: string[]
): { facilities: FacilityRecord[]; patients: PatientRecord[] } {
  const entries = Array.isArray(bundle.entry) ? bundle.entry : [];
  const patientMap = new Map<string, PatientRecord>();
  const facilityMap = new Map<string, FacilityRecord>();

  entries.forEach((rawEntry, idx) => {
    const entry = rawEntry as Record<string, unknown>;
    const resource = (entry.resource ?? entry) as Record<string, unknown>;
    const rType = String(resource.resourceType ?? '');

    if (rType === 'Organization' || rType === 'Location') {
      const fid = String(resource.id ?? `FHIR-FAC-${idx + 1}`).toUpperCase();
      facilityMap.set(fid, {
        ...defaultFacility(fid),
        facility_name: String(resource.name ?? fid),
      });
    } else if (rType === 'Patient') {
      const id = sanitizeBedToken(String(resource.id ?? `ICU-F${idx + 1}`), idx);
      const fid = String(
        (resource.managingOrganization as Record<string, unknown> | undefined)?.reference ?? 'FHIR-FAC-01'
      )
        .replace(/^Organization\//i, '')
        .toUpperCase();
      if (!facilityMap.has(fid)) facilityMap.set(fid, defaultFacility(fid));
      patientMap.set(id, {
        facility_id: fid,
        bed_token: id,
        primary_syndrome: 'FHIR surveillance admission',
        vent_mode: 'none',
        vitals: {},
        labs: {},
        bundles: {},
        source_format: 'FHIR',
      });
    } else if (rType === 'Observation') {
      const subjRef = String(
        (resource.subject as Record<string, unknown> | undefined)?.reference ?? 'Patient/ICU-F01'
      ).replace(/^Patient\//i, '');
      const token = sanitizeBedToken(subjRef, 0);
      if (!patientMap.has(token)) {
        const fid = 'FHIR-FAC-01';
        if (!facilityMap.has(fid)) facilityMap.set(fid, defaultFacility(fid));
        patientMap.set(token, {
          facility_id: fid,
          bed_token: token,
          primary_syndrome: 'FHIR observation feed',
          vent_mode: 'none',
          vitals: {},
          labs: {},
          bundles: {},
          source_format: 'FHIR',
        });
      }
      const pt = patientMap.get(token)!;
      const codeObj = resource.code as Record<string, unknown> | undefined;
      const codeText = String(
        codeObj?.text ??
          ((Array.isArray(codeObj?.coding) ? codeObj.coding[0] : undefined) as Record<string, unknown> | undefined)?.display ??
          ''
      ).toLowerCase();
      const val = toNum((resource.valueQuantity as Record<string, unknown> | undefined)?.value);
      if (val !== null) {
        if (codeText.includes('heart') || codeText === 'hr') pt.vitals.hr = val;
        else if (codeText.includes('resp') || codeText === 'rr') pt.vitals.rr = val;
        else if (codeText.includes('systolic') || codeText === 'sbp') pt.vitals.sbp = val;
        else if (codeText.includes('map') || codeText.includes('mean arterial')) pt.vitals.map = val;
        else if (codeText.includes('spo2') || codeText.includes('oxygen sat')) pt.vitals.spo2 = val;
        else if (codeText.includes('temp')) pt.vitals.temp_c = val;
        else if (codeText.includes('gcs')) pt.vitals.gcs = val;
        else if (codeText.includes('lactate')) pt.labs.lactate_mmol_l = val;
        else if (codeText.includes('creatinine')) pt.labs.creatinine_mg_dl = val;
        else if (codeText.includes('platelet')) pt.labs.platelets_10e9_l = val;
        else if (codeText.includes('bilirubin')) pt.labs.bilirubin_mg_dl = val;
        else if (codeText.includes('pao2') || codeText.includes('p/f')) pt.labs.pao2_fio2_ratio = val;
        else if (codeText.includes('ph')) pt.labs.ph = val;
      }
    }
  });

  if (redactions.length > 0) {
    warnings.push(`FHIR payload scrubbed for prohibited identifiers (${redactions.reduce((a, b) => a + b.count, 0)} redactions).`);
  }
  return {
    facilities: Array.from(facilityMap.values()),
    patients: Array.from(patientMap.values()),
  };
}

function parseHl7V2(sanitizedText: string): { facilities: FacilityRecord[]; patients: PatientRecord[] } {
  const lines = sanitizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const facilities = new Map<string, FacilityRecord>();
  const patients: PatientRecord[] = [];
  let current: PatientRecord | null = null;
  let currentFacilityId = 'HL7-FAC-01';

  for (const line of lines) {
    const seg = line.split('|');
    const segType = seg[0]?.toUpperCase();
    if (segType === 'MSH') {
      currentFacilityId = (seg[3] || 'HL7-FAC-01').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
      if (!facilities.has(currentFacilityId)) {
        facilities.set(currentFacilityId, defaultFacility(currentFacilityId));
      }
    } else if (segType === 'PID' || segType === 'PV1') {
      if (segType === 'PID') {
        const rawBed = seg[3]?.split('^')[0];
        current = {
          facility_id: currentFacilityId,
          bed_token: sanitizeBedToken(rawBed, patients.length),
          primary_syndrome: 'HL7 telemetry admission',
          vent_mode: 'none',
          vitals: {},
          labs: {},
          bundles: {},
          source_format: 'HL7_V2',
        };
        patients.push(current);
      } else if (segType === 'PV1' && current) {
        const bedLoc = seg[3]?.split('^')[2] || seg[3]?.split('^')[0];
        if (bedLoc) current.bed_token = sanitizeBedToken(bedLoc, patients.length - 1);
      }
    } else if (segType === 'OBX' && current) {
      const idField = (seg[3] || '').toLowerCase();
      const valStr = (seg[5] || '').trim();
      const valNum = toNum(valStr);
      if (idField.includes('syndrome') || idField.includes('dx')) {
        current.primary_syndrome = valStr || current.primary_syndrome;
      } else if (idField.includes('vent')) {
        current.vent_mode = parseVentMode(valStr);
      } else if (valNum !== null) {
        if (idField.includes('hr') || idField.includes('8867-4')) current.vitals.hr = valNum;
        else if (idField.includes('rr') || idField.includes('9279-1')) current.vitals.rr = valNum;
        else if (idField.includes('sbp') || idField.includes('8480-6')) current.vitals.sbp = valNum;
        else if (idField.includes('map') || idField.includes('8478-0')) current.vitals.map = valNum;
        else if (idField.includes('spo2') || idField.includes('59408-5')) current.vitals.spo2 = valNum;
        else if (idField.includes('temp') || idField.includes('8310-5')) current.vitals.temp_c = valNum;
        else if (idField.includes('gcs')) current.vitals.gcs = valNum;
        else if (idField.includes('uop') || idField.includes('urine')) current.vitals.urine_output_ml_kg_hr = valNum;
        else if (idField.includes('lactate') || idField.includes('2524-7')) current.labs.lactate_mmol_l = valNum;
        else if (idField.includes('pf') || idField.includes('pao2')) current.labs.pao2_fio2_ratio = valNum;
        else if (idField.includes('ph')) current.labs.ph = valNum;
        else if (idField.includes('paco2')) current.labs.paco2 = valNum;
        else if (idField.includes('creat')) current.labs.creatinine_mg_dl = valNum;
        else if (idField.includes('plt') || idField.includes('platelet')) current.labs.platelets_10e9_l = valNum;
        else if (idField.includes('bili')) current.labs.bilirubin_mg_dl = valNum;
        else if (idField.includes('vaso')) current.vasopressor_mcg_kg_min = valNum;
      }
    }
  }

  return {
    facilities: Array.from(facilities.values()),
    patients,
  };
}

function parseShiftLog(sanitizedText: string): { facilities: FacilityRecord[]; patients: PatientRecord[] } {
  const blocks = sanitizedText
    .split(/\n\s*\n|(?=^(?:FACILITY|HOSPITAL|SITE)\s*[:=])/im)
    .map((b) => b.trim())
    .filter((b) => b.length > 8);

  const facilities = new Map<string, FacilityRecord>();
  const patients: PatientRecord[] = [];

  for (const block of blocks) {
    const extract = (pattern: RegExp): string | null => {
      const m = block.match(pattern);
      return m ? m[1].trim() : null;
    };
    const extractCurPrev = (label: string): { cur: number | null; prev: number | null } => {
      const rx = new RegExp(
        `\\b${label}\\s*[:=]?\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(?:[a-zA-Z%/°]+)?(?:\\s*\\((?:prev|prior|was)\\s*([0-9]+(?:\\.[0-9]+)?)\\))?`,
        'i'
      );
      const m = block.match(rx);
      if (!m) return { cur: null, prev: null };
      return { cur: toNum(m[1]), prev: m[2] ? toNum(m[2]) : null };
    };

    const facilityId = (extract(/\b(?:FACILITY|HOSPITAL|SITE)\s*[:=]\s*([A-Za-z0-9_-]+)/i) ?? 'LOG-FAC-01').toUpperCase();
    if (!facilities.has(facilityId)) {
      const tierStr = extract(/\bTIER\s*[:=]\s*(MC|DH|SDH|CCB)/i);
      const occMatch = block.match(/\bBEDS\s*[:=]\s*(\d+)\s*\/\s*(\d+)/i);
      const ventAvail = toNum(extract(/\bVENT[_\s]?AVAIL\s*[:=]\s*(\d+)/i));
      const oxyStr = extract(/\bO(?:2|XYGEN)\s*[:=]\s*([A-Z_]+)/i);
      const nprMatch = block.match(/\bNURSE[_\s]?RATIO\s*[:=]\s*1\s*:\s*([0-9.]+)/i);
      const base = defaultFacility(facilityId);
      if (tierStr) base.facility_tier = parseTier(tierStr);
      if (occMatch) {
        base.active_icu_beds = Number(occMatch[1]);
        base.total_icu_beds = Number(occMatch[2]);
      }
      if (ventAvail !== null) base.ventilator_avail = ventAvail;
      if (oxyStr) base.oxygen_status = parseOxygenStatus(oxyStr);
      if (nprMatch) base.nurse_to_patient_ratio = Number(nprMatch[1]);
      facilities.set(facilityId, base);
    }

    const bedRaw = extract(/\b(?:BED|TOKEN|BED_TOKEN)\s*[:=]\s*([A-Za-z0-9_-]+)/i);
    const hasClinicalSignal = /\b(?:HR|RR|SBP|SPO2|MAP|LACTATE|GCS|TEMP)\b/i.test(block);
    if (!bedRaw && !hasClinicalSignal) continue;

    const hr = extractCurPrev('HR');
    const rr = extractCurPrev('RR');
    const sbp = extractCurPrev('SBP');
    const map = extractCurPrev('MAP');
    const spo2 = extractCurPrev('SpO2');
    const temp = extractCurPrev('Temp');
    const gcs = extractCurPrev('GCS');
    const uop = extractCurPrev('UOP');
    const lac = extractCurPrev('Lactate');
    const pf = extractCurPrev('P\\/?F|PaO2\\/FiO2');
    const ph = extractCurPrev('pH');
    const cr = extractCurPrev('(?:Cr|Creatinine)');
    const plt = extractCurPrev('(?:Plt|Platelets)');
    const bili = extractCurPrev('(?:Bili|Bilirubin)');
    const vaso = extractCurPrev('(?:Vaso|Vasopressor)');

    const ventStr = extract(/\bVENT(?:_MODE)?\s*[:=]\s*(none|niv|invasive|mv|bipap)/i);
    const synStr = extract(/\b(?:SYNDROME|DX|PRIMARY_SYNDROME)\s*[:=]\s*([^|\n;]+)/i);
    const sepsisStr = extract(/\bSEPSIS[_\s]?BUNDLE\s*[:=]\s*([0-9]+|true|false|yes|no|incomplete|complete)/i);
    const vapStr = extract(/\b(?:VAP|VENT)[_\s]?BUNDLE\s*[:=]\s*([0-9]+|true|false|yes|no|incomplete|complete)/i);
    const abgMins = toNum(extract(/\bLAST[_\s]?ABG\s*[:=]\s*(\d+)/i));
    const age = toNum(extract(/\bAGE\s*[:=]\s*(\d+)/i));
    const sexStr = extract(/\bSEX\s*[:=]\s*(M|F|MALE|FEMALE)/i);
    const weight = toNum(extract(/\b(?:WEIGHT|WT)(?:_KG)?\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/i));
    const abxStart = toNum(extract(/\b(?:ABX_START|ABX_START_DAY|AMS_START)\s*[:=]\s*(\d+)/i));
    const allergiesStr = extract(/\b(?:ALLERGIES|ALLERGY)\s*[:=]\s*([^|\n]+)/i);
    const medsStr = extract(/\b(?:MEDS|MEDICATIONS)\s*[:=]\s*([^\n]+)/i);
    const scale2Str = extract(/\bSPO2[_\s]?SCALE\s*[:=]\s*([12])/i);

    const hasPrior = [hr.prev, rr.prev, sbp.prev, map.prev, spo2.prev, temp.prev, gcs.prev, uop.prev].some((x) => x !== null);
    const hasPriorLabs = [lac.prev, pf.prev, cr.prev, plt.prev].some((x) => x !== null);

    patients.push({
      facility_id: facilityId,
      bed_token: sanitizeBedToken(bedRaw ?? undefined, patients.length),
      age_yrs: age,
      sex: parseSex(sexStr),
      weight_kg: weight,
      antimicrobial_start_day: abxStart,
      primary_syndrome: synStr ? synStr.trim() : 'Shift-log critical care admission',
      vent_mode: parseVentMode(ventStr),
      spo2_scale_2: scale2Str === '2' ? true : undefined,
      active_medications: parseMedicationList(medsStr),
      allergies: parseMedicationList(allergiesStr),
      vasopressor_mcg_kg_min: vaso.cur,
      prior_vasopressor_mcg_kg_min: vaso.prev,
      vitals: {
        hr: hr.cur,
        rr: rr.cur,
        sbp: sbp.cur,
        map: map.cur,
        spo2: spo2.cur,
        supplemental_o2: parseVentMode(ventStr) !== 'none' ? true : undefined,
        temp_c: temp.cur,
        gcs: gcs.cur,
        urine_output_ml_kg_hr: uop.cur,
      },
      prior_vitals: hasPrior
        ? {
            hr: hr.prev,
            rr: rr.prev,
            sbp: sbp.prev,
            map: map.prev,
            spo2: spo2.prev,
            temp_c: temp.prev,
            gcs: gcs.prev,
            urine_output_ml_kg_hr: uop.prev,
          }
        : undefined,
      labs: {
        lactate_mmol_l: lac.cur,
        pao2_fio2_ratio: pf.cur,
        ph: ph.cur,
        creatinine_mg_dl: cr.cur,
        platelets_10e9_l: plt.cur,
        bilirubin_mg_dl: bili.cur,
      },
      prior_labs: hasPriorLabs
        ? {
            lactate_mmol_l: lac.prev,
            pao2_fio2_ratio: pf.prev,
            creatinine_mg_dl: cr.prev,
            platelets_10e9_l: plt.prev,
          }
        : undefined,
      bundles: {
        sepsis_bundle_completed: toBoolOrPct(sepsisStr),
        ventilator_bundle_completed: toBoolOrPct(vapStr),
        last_abg_mins_ago: abgMins,
      },
      source_format: 'SHIFT_LOG',
    });
  }

  return {
    facilities: Array.from(facilities.values()),
    patients,
  };
}

/**
 * Multi-format deterministic telemetry parser (JSON, FHIR, CSV, HL7 v2, Shift Logs)
 * with mandatory PII scrubbing before record normalization.
 */
export function parseTelemetryInput(rawInput: string): ParseResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const detectedFormats = new Set<InputFormat>();
  const trimmed = rawInput.trim();

  if (!trimmed) {
    return {
      facilities: [],
      patients: [],
      pii_redactions: [],
      detected_formats: [],
      warnings: [],
      errors: ['Input payload is empty. Paste CSV, JSON, HL7/FHIR snippets, or a structured shift log to run triage.'],
    };
  }

  // 1. JSON / FHIR detection
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const redactions: PiiRedactionEntry[] = [];
      const scrubbed = scrubJsonObject(parsed, redactions, 'payload');

      if (scrubbed && typeof scrubbed === 'object' && !Array.isArray(scrubbed)) {
        const obj = scrubbed as Record<string, unknown>;
        if (obj.resourceType === 'Bundle') {
          detectedFormats.add('FHIR');
          const res = parseFhirBundle(obj, redactions, warnings);
          if (res.patients.length === 0) {
            errors.push('FHIR Bundle contained no Patient or Observation records.');
          }
          return {
            facilities: res.facilities,
            patients: res.patients,
            pii_redactions: mergeRedactions(redactions),
            detected_formats: Array.from(detectedFormats),
            warnings,
            errors,
          };
        }

        detectedFormats.add('JSON');
        const facilities = Array.isArray(obj.facilities)
          ? obj.facilities.map((f, i) => normalizeFacilityFromRecord(f as Record<string, unknown>, i))
          : [];
        const rawPatients = Array.isArray(obj.patients)
          ? obj.patients
          : Array.isArray(obj.records)
            ? obj.records
            : [obj];
        const patients = rawPatients.map((p, i) => normalizePatientFromRecord(p as Record<string, unknown>, i, 'JSON'));
        const facilityMap = new Map(facilities.map((f) => [f.facility_id, f]));
        for (const p of patients) {
          if (!facilityMap.has(p.facility_id)) {
            facilityMap.set(p.facility_id, defaultFacility(p.facility_id));
            warnings.push(`Facility metadata missing for ${p.facility_id}; default capacity placeholder used and flagged.`);
          }
        }
        return {
          facilities: Array.from(facilityMap.values()),
          patients,
          pii_redactions: mergeRedactions(redactions),
          detected_formats: Array.from(detectedFormats),
          warnings,
          errors,
        };
      }

      if (Array.isArray(scrubbed)) {
        detectedFormats.add('JSON');
        const patients = scrubbed.map((p, i) => normalizePatientFromRecord(p as Record<string, unknown>, i, 'JSON'));
        const facilityMap = new Map<string, FacilityRecord>();
        for (const p of patients) {
          if (!facilityMap.has(p.facility_id)) {
            facilityMap.set(p.facility_id, defaultFacility(p.facility_id));
          }
        }
        return {
          facilities: Array.from(facilityMap.values()),
          patients,
          pii_redactions: mergeRedactions(redactions),
          detected_formats: Array.from(detectedFormats),
          warnings: ['JSON array ingested without facility metadata block; facility capacity defaults flagged as unverified.'],
          errors,
        };
      }
    } catch {
      errors.push('Invalid JSON syntax. Verify brackets, commas, and quotes, or switch to CSV/Shift Log format.');
      return {
        facilities: [],
        patients: [],
        pii_redactions: [],
        detected_formats: ['JSON'],
        warnings,
        errors,
      };
    }
  }

  // Scrub text formats before structural parsing
  const scrubbedText = scrubPiiText(trimmed, 'intake_stream');
  const redactions = scrubbedText.redactions;

  // 2. HL7 v2 detection
  if (/^(?:MSH|PID|OBX)\|/m.test(scrubbedText.sanitizedText)) {
    detectedFormats.add('HL7_V2');
    const res = parseHl7V2(scrubbedText.sanitizedText);
    if (res.patients.length === 0) {
      errors.push('HL7 snippet detected but no PID/OBX patient segments could be parsed.');
    }
    return {
      facilities: res.facilities,
      patients: res.patients,
      pii_redactions: mergeRedactions(redactions),
      detected_formats: Array.from(detectedFormats),
      warnings,
      errors,
    };
  }

  // 3. CSV detection
  const lines = scrubbedText.sanitizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length >= 2 && lines[0].includes(',') && /facility|bed|hr|rr|spo2|sbp/i.test(lines[0])) {
    detectedFormats.add('CSV');
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
    const patients: PatientRecord[] = [];
    const facilityMap = new Map<string, FacilityRecord>();

    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      if (cols.length < 2) continue;
      const rowObj: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        rowObj[h] = cols[idx] ?? '';
      });
      // Strip any prohibited PII column values even if present
      for (const key of Object.keys(rowObj)) {
        if (/name|aadha|phone|mobile|mrn|uhid|email|abha/i.test(key)) {
          if (String(rowObj[key]).trim() !== '' && !String(rowObj[key]).includes('REDACTED')) {
            redactions.push({
              category: key.includes('aadha')
                ? 'AADHAAR'
                : key.includes('phone') || key.includes('mobile')
                  ? 'PHONE'
                  : key.includes('email')
                    ? 'EMAIL'
                    : key.includes('mrn') || key.includes('uhid') || key.includes('abha')
                      ? 'MRN_UHID'
                      : 'NAME',
              count: 1,
              location: `csv.row[${i}].${key}`,
              replacement_token: '[REDACTED]',
            });
          }
          delete rowObj[key];
        }
      }
      const pt = normalizePatientFromRecord(rowObj, i - 1, 'CSV');
      patients.push(pt);

      if (!facilityMap.has(pt.facility_id)) {
        const hasFacCols = rowObj.total_icu_beds !== undefined || rowObj.facility_tier !== undefined;
        facilityMap.set(
          pt.facility_id,
          hasFacCols ? normalizeFacilityFromRecord(rowObj, facilityMap.size) : defaultFacility(pt.facility_id)
        );
      }
    }

    if (patients.length === 0) {
      errors.push('CSV header recognized, but no valid patient rows were parsed.');
    }

    return {
      facilities: Array.from(facilityMap.values()),
      patients,
      pii_redactions: mergeRedactions(redactions),
      detected_formats: Array.from(detectedFormats),
      warnings,
      errors,
    };
  }

  // 4. Structured Shift Log fallback
  detectedFormats.add('SHIFT_LOG');
  const shiftRes = parseShiftLog(scrubbedText.sanitizedText);
  if (shiftRes.patients.length === 0) {
    errors.push('No structured patient telemetry found. Include facility/bed identifiers and vitals (e.g., HR, RR, SBP, SpO2).');
  }

  return {
    facilities: shiftRes.facilities,
    patients: shiftRes.patients,
    pii_redactions: mergeRedactions(redactions),
    detected_formats: Array.from(detectedFormats),
    warnings: shiftRes.patients.length > 0 ? ['Parsed from unstructured/semi-structured shift log; verify extracted numbers against bedside chart.'] : warnings,
    errors,
  };
}
