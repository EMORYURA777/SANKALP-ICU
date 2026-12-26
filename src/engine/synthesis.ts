import { assessPatient, sortAssessments } from './scoring';
import type {
  BedLiveOverride,
  BlindSpotAlert,
  CommandSynthesisResult,
  EquityQualityKpis,
  FacilityRecord,
  FacilitySummary,
  InputFormat,
  PatientAssessment,
  PiiRedactionEntry,
  TransferRecommendation,
} from './types';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function round(val: number, decimals = 1): number {
  const f = Math.pow(10, decimals);
  return Math.round(val * f) / f;
}

const LAB_KEYS = new Set([
  'lactate_mmol_l',
  'pao2_fio2_ratio',
  'ph',
  'paco2',
  'creatinine_mg_dl',
  'platelets_10e9_l',
  'bilirubin_mg_dl',
  'wbc_10e9_l',
]);

export interface SynthesisInput {
  datasetLabel: string;
  facilities: FacilityRecord[];
  patients: Parameters<typeof assessPatient>[0][];
  piiRedactions: PiiRedactionEntry[];
  detectedFormats: InputFormat[];
  parseWarnings?: string[];
  generatedAtIso?: string;
  bedOverrides?: Record<string, BedLiveOverride>;
}

export function makeBedKey(facilityId: string, bedToken: string): string {
  return `${facilityId}::${bedToken}`;
}

export function runCommandSynthesis(input: SynthesisInput): CommandSynthesisResult {
  const generatedAtIso = input.generatedAtIso ?? new Date().toISOString();
  const facilityMap = new Map<string, FacilityRecord>(
    input.facilities.map((f) => [f.facility_id, f])
  );

  // Ensure every patient has a facility entry
  for (const p of input.patients) {
    if (!facilityMap.has(p.facility_id)) {
      facilityMap.set(p.facility_id, {
        facility_id: p.facility_id,
        facility_name: p.facility_id,
        district: 'Unassigned',
        facility_tier: 'DH',
        active_icu_beds: 0,
        total_icu_beds: 12,
        ventilator_avail: 1,
        ventilator_total: 6,
        nurse_to_patient_ratio: 3,
        oxygen_status: 'NORMAL',
        minutes_since_last_report: 30,
      });
    }
  }

  const assessmentsRaw: PatientAssessment[] = input.patients.map((p) => {
    const fac = facilityMap.get(p.facility_id)!;
    const ov = input.bedOverrides?.[makeBedKey(p.facility_id, p.bed_token)];
    if (!ov) {
      return assessPatient(p, fac);
    }
    const mergedPatient = {
      ...p,
      spo2_scale_2: ov.spo2_scale_2 !== undefined ? ov.spo2_scale_2 : p.spo2_scale_2,
      vent_mode: ov.vent_mode !== undefined ? ov.vent_mode : p.vent_mode,
      vasopressor_mcg_kg_min:
        ov.vasopressor_mcg_kg_min !== undefined ? ov.vasopressor_mcg_kg_min : p.vasopressor_mcg_kg_min,
      vitals: ov.vitals ? { ...p.vitals, ...ov.vitals } : p.vitals,
      labs: ov.labs ? { ...p.labs, ...ov.labs } : p.labs,
      active_medications:
        ov.active_medications !== undefined ? ov.active_medications : p.active_medications,
      sex: ov.sex !== undefined ? ov.sex : p.sex,
      weight_kg: ov.weight_kg !== undefined ? ov.weight_kg : p.weight_kg,
      allergies: ov.allergies !== undefined ? ov.allergies : p.allergies,
      antimicrobial_start_day:
        ov.antimicrobial_start_day !== undefined
          ? ov.antimicrobial_start_day
          : p.antimicrobial_start_day,
    };
    const assessment = assessPatient(mergedPatient, fac);
    return {
      ...assessment,
      has_live_override:
        Boolean(ov.vitals && Object.keys(ov.vitals).length > 0) ||
        Boolean(ov.labs && Object.keys(ov.labs).length > 0) ||
        ov.vent_mode !== undefined ||
        ov.vasopressor_mcg_kg_min !== undefined ||
        ov.active_medications !== undefined ||
        ov.sex !== undefined ||
        ov.weight_kg !== undefined ||
        ov.allergies !== undefined ||
        ov.antimicrobial_start_day !== undefined,
    };
  });

  const patientAssessments = sortAssessments(assessmentsRaw);

  // --- Facility Summaries (Risk Heatmap) ---
  const facilitySummaries: FacilitySummary[] = Array.from(facilityMap.values()).map((fac) => {
    const pts = patientAssessments.filter((a) => a.facility_id === fac.facility_id);
    const activeBeds = fac.active_icu_beds > 0 ? fac.active_icu_beds : pts.length;
    const totalBeds = Math.max(activeBeds, fac.total_icu_beds, 1);
    const occupancyPct = Math.round((activeBeds / totalBeds) * 100);
    const criticalCount = pts.filter((a) => a.risk_tier === 'CRITICAL').length;
    const highCount = pts.filter((a) => a.risk_tier === 'HIGH').length;
    const moderateCount = pts.filter((a) => a.risk_tier === 'MODERATE').length;
    const lowCount = pts.filter((a) => a.risk_tier === 'LOW').length;
    const medianRisk = median(pts.map((a) => a.composite_risk_score));
    const staffingStrain = fac.nurse_to_patient_ratio > 2.2;
    const staleFlag = fac.minutes_since_last_report > 120;

    // Bundle compliance average over documented sepsis & ventilator bundles
    const bundleScores: number[] = [];
    for (const a of pts) {
      if (a.sepsis_bundle_pct !== null) bundleScores.push(a.sepsis_bundle_pct);
      if (a.ventilator_bundle_pct !== null) bundleScores.push(a.ventilator_bundle_pct);
    }
    const bundleCompliancePct =
      bundleScores.length > 0
        ? Math.round(bundleScores.reduce((acc, s) => acc + s, 0) / bundleScores.length)
        : null;

    // Missing lab rate across 8 tracked lab fields per patient
    const totalLabSlots = pts.length * LAB_KEYS.size;
    const missingLabSlots = pts.reduce(
      (acc, a) => acc + a.missing_fields.filter((f) => LAB_KEYS.has(f)).length,
      0
    );
    const missingLabRatePct =
      totalLabSlots > 0 ? Math.round((missingLabSlots / totalLabSlots) * 100) : 0;

    const medAlerts = pts.reduce((acc, a) => acc + a.medication_safety_flags.length, 0);

    let statusSummary: FacilitySummary['status_summary'] = 'STABLE';
    if (
      fac.oxygen_status === 'CRITICAL' ||
      fac.oxygen_status === 'RESERVE_ONLY' ||
      (occupancyPct >= 90 && fac.ventilator_avail <= 1) ||
      criticalCount >= 2
    ) {
      statusSummary = 'CRITICAL_CAPACITY';
    } else if (
      occupancyPct >= 80 ||
      staffingStrain ||
      fac.oxygen_status === 'PRESSURE_LOW' ||
      criticalCount >= 1
    ) {
      statusSummary = 'STRAINED';
    } else if (staleFlag || missingLabRatePct >= 35 || highCount >= 2) {
      statusSummary = 'WATCH';
    }

    return {
      facility_id: fac.facility_id,
      facility_name: fac.facility_name,
      district: fac.district ?? 'State Grid',
      tier: fac.facility_tier,
      active_icu_beds: activeBeds,
      total_icu_beds: totalBeds,
      available_icu_beds: Math.max(0, totalBeds - activeBeds),
      occupancy_pct: occupancyPct,
      ventilator_avail: fac.ventilator_avail,
      ventilator_total: fac.ventilator_total ?? Math.max(fac.ventilator_avail, Math.ceil(totalBeds * 0.6)),
      nurse_to_patient_ratio: fac.nurse_to_patient_ratio,
      oxygen_status: fac.oxygen_status,
      minutes_since_last_report: fac.minutes_since_last_report,
      stale_flag: staleFlag,
      patient_count: pts.length,
      critical_count: criticalCount,
      high_count: highCount,
      moderate_count: moderateCount,
      low_count: lowCount,
      median_risk_score: medianRisk,
      staffing_strain_flag: staffingStrain,
      bundle_compliance_pct: bundleCompliancePct,
      missing_lab_rate_pct: missingLabRatePct,
      medication_safety_alerts: medAlerts,
      hub_facility_id: fac.hub_facility_id ?? null,
      distance_to_hub_km: fac.distance_to_hub_km ?? null,
      maintenance_alerts: fac.maintenance_alerts ?? [],
      status_summary: statusSummary,
    };
  });

  // Sort heatmap by severity (critical count -> median risk -> occupancy)
  facilitySummaries.sort((a, b) => {
    if (b.critical_count !== a.critical_count) return b.critical_count - a.critical_count;
    if (b.median_risk_score !== a.median_risk_score) return b.median_risk_score - a.median_risk_score;
    return b.occupancy_pct - a.occupancy_pct;
  });

  // --- Cross-Facility Blind Spots ---
  const blindSpots: BlindSpotAlert[] = [];
  for (const fs of facilitySummaries) {
    if (fs.stale_flag) {
      blindSpots.push({
        id: `${fs.facility_id}-stale`,
        facility_id: fs.facility_id,
        facility_name: fs.facility_name,
        category: 'STALE_REPORTING',
        severity: fs.minutes_since_last_report > 240 ? 'HIGH' : 'MODERATE',
        metric: `${fs.minutes_since_last_report} min stale`,
        detail: `Telemetry feed exceeds the 120-minute surveillance threshold; bedside status may have deteriorated unseen.`,
        recommended_action: 'Initiate direct duty-officer phone check and manual shift snapshot upload.',
      });
    }
    if (fs.missing_lab_rate_pct >= 35) {
      blindSpots.push({
        id: `${fs.facility_id}-labs`,
        facility_id: fs.facility_id,
        facility_name: fs.facility_name,
        category: 'MISSING_LABS',
        severity: fs.missing_lab_rate_pct >= 55 ? 'HIGH' : 'MODERATE',
        metric: `${fs.missing_lab_rate_pct}% labs missing`,
        detail: `High rate of unrecorded ABG/lactate/organ-panel fields suppresses confidence in deterioration scoring.`,
        recommended_action: 'Audit point-of-care ABG cartridge supply and enforce mandatory lab entry for HIGH/CRITICAL beds.',
      });
    }
    if (fs.oxygen_status !== 'NORMAL' || fs.ventilator_avail <= 1) {
      blindSpots.push({
        id: `${fs.facility_id}-bottleneck`,
        facility_id: fs.facility_id,
        facility_name: fs.facility_name,
        category: 'OXYGEN_VENT_BOTTLENECK',
        severity: fs.oxygen_status === 'CRITICAL' || fs.oxygen_status === 'RESERVE_ONLY' || (fs.ventilator_avail === 0 && fs.critical_count > 0) ? 'HIGH' : 'MODERATE',
        metric: `O2 ${fs.oxygen_status.replace(/_/g, ' ').toLowerCase()} · ${fs.ventilator_avail} vent free`,
        detail: `Simultaneous respiratory infrastructure constraint increases vulnerability to acute ARDS/sepsis surges.`,
        recommended_action: 'Stage mobile ventilator/O2 manifold replenishment and pre-alert regional hub for overflow diversion.',
      });
    }
    if (fs.staffing_strain_flag) {
      blindSpots.push({
        id: `${fs.facility_id}-staff`,
        facility_id: fs.facility_id,
        facility_name: fs.facility_name,
        category: 'STAFFING_STRAIN',
        severity: fs.nurse_to_patient_ratio >= 3.5 ? 'HIGH' : 'MODERATE',
        metric: `1:${fs.nurse_to_patient_ratio.toFixed(1)} nurse ratio`,
        detail: `ICU nurse-to-patient ratio exceeds recommended 1:2 critical-care benchmark, risking delayed recognition and bundle drift.`,
        recommended_action: 'Deploy float critical-care nursing pool or prioritize tele-ICU surveillance rounds.',
      });
    }
    for (const alert of fs.maintenance_alerts) {
      blindSpots.push({
        id: `${fs.facility_id}-eq-${blindSpots.length}`,
        facility_id: fs.facility_id,
        facility_name: fs.facility_name,
        category: 'EQUIPMENT_ALERT',
        severity: 'MODERATE',
        metric: 'Maintenance',
        detail: alert,
        recommended_action: 'Dispatch biomedical engineering clearance and confirm backup redundancy.',
      });
    }
  }

  // --- Hub-and-Spoke Transfer & Resource Recommendations ---
  const hubCandidates = facilitySummaries
    .filter((f) => f.tier === 'MC' && f.available_icu_beds > 0 && f.oxygen_status === 'NORMAL')
    .sort((a, b) => b.ventilator_avail - a.ventilator_avail);

  const fallbackHub =
    hubCandidates[0] ??
    facilitySummaries
      .filter((f) => f.tier === 'MC' || f.available_icu_beds >= 2)
      .sort((a, b) => b.available_icu_beds - a.available_icu_beds)[0] ??
    null;

  const transferRecommendations: TransferRecommendation[] = [];

  for (const pt of patientAssessments) {
    if (pt.risk_tier !== 'CRITICAL' && pt.risk_tier !== 'HIGH') continue;
    if (pt.facility_tier === 'MC') continue; // Already at tertiary hub

    const src = facilitySummaries.find((f) => f.facility_id === pt.facility_id)!;
    const isConstrained =
      src.ventilator_avail <= 1 ||
      src.oxygen_status !== 'NORMAL' ||
      src.staffing_strain_flag ||
      src.occupancy_pct >= 85;

    const needsTertiaryCare =
      pt.risk_tier === 'CRITICAL' ||
      (pt.vasopressor_mcg_kg_min !== null && pt.vasopressor_mcg_kg_min >= 0.08) ||
      (pt.labs_snapshot.pao2_fio2_ratio !== null &&
        pt.labs_snapshot.pao2_fio2_ratio !== undefined &&
        pt.labs_snapshot.pao2_fio2_ratio < 150) ||
      pt.trajectory === 'RAPID_DETERIORATION';

    if (!isConstrained && !needsTertiaryCare) continue;

    const designatedHub =
      (src.hub_facility_id ? facilitySummaries.find((f) => f.facility_id === src.hub_facility_id) : undefined) ??
      fallbackHub;

    const priority: TransferRecommendation['priority'] =
      pt.risk_tier === 'CRITICAL' && (src.oxygen_status !== 'NORMAL' || src.ventilator_avail === 0)
        ? 'IMMEDIATE'
        : pt.risk_tier === 'CRITICAL' || pt.trajectory === 'RAPID_DETERIORATION'
          ? 'URGENT'
          : 'CONTINGENCY';

    const reasons: string[] = [];
    if (pt.risk_tier === 'CRITICAL') reasons.push(`CRITICAL tier (score ${pt.composite_risk_score})`);
    if (pt.trajectory === 'RAPID_DETERIORATION') reasons.push('rapid adverse delta trend');
    if (src.oxygen_status !== 'NORMAL') reasons.push(`source O2 ${src.oxygen_status.replace(/_/g, ' ').toLowerCase()}`);
    if (src.ventilator_avail <= 1) reasons.push(`only ${src.ventilator_avail} ventilator(s) free`);
    if (src.staffing_strain_flag) reasons.push(`staffing strain 1:${src.nurse_to_patient_ratio}`);

    const hubAvailableText = designatedHub
      ? `${designatedHub.available_icu_beds} bed(s), ${designatedHub.ventilator_avail} vent(s) free`
      : 'no open hub capacity confirmed';

    transferRecommendations.push({
      id: `TRF-${pt.facility_id}-${pt.bed_token}`,
      priority,
      bed_token: pt.bed_token,
      source_facility_id: pt.facility_id,
      source_facility_name: pt.facility_name,
      source_tier: pt.facility_tier,
      target_hub_id: designatedHub?.facility_id ?? null,
      target_hub_name: designatedHub?.facility_name ?? 'Confirm Regional Hub Availability',
      distance_km: src.distance_to_hub_km,
      primary_syndrome: pt.primary_syndrome,
      risk_tier: pt.risk_tier,
      composite_risk_score: pt.composite_risk_score,
      justification: `Hub-and-spoke escalation warranted: ${reasons.join('; ')}. Target hub reports ${hubAvailableText}.`,
      clinical_tradeoff:
        pt.vasopressor_mcg_kg_min && pt.vasopressor_mcg_kg_min >= 0.1
          ? 'High intra-transport hemodynamic instability risk vs ceiling of organ-support/monitoring at spoke facility; physician-escorted ACLS transport mandatory.'
          : 'Transport desaturation/line-displacement risk balanced against improved intensivist staffing and backup ventilator/ABG redundancy at hub.',
      stabilization_prerequisites: [
        'Licensed intensivist acceptance & bed lock at receiving hub',
        'Pre-transfer ABG, secured airway/vascular access, and battery-checked transport monitor',
        'Confirm oxygen cylinder reserve >= 2x estimated transit time',
      ],
    });
  }

  // Sort transfers by priority then score
  const prOrder: Record<TransferRecommendation['priority'], number> = {
    IMMEDIATE: 0,
    URGENT: 1,
    CONTINGENCY: 2,
  };
  transferRecommendations.sort((a, b) => {
    const pd = prOrder[a.priority] - prOrder[b.priority];
    if (pd !== 0) return pd;
    return b.composite_risk_score - a.composite_risk_score;
  });

  // --- Equity & Quality KPIs ---
  const sepsisScores = patientAssessments
    .map((a) => a.sepsis_bundle_pct)
    .filter((n): n is number => n !== null);
  const ventScores = patientAssessments
    .map((a) => a.ventilator_bundle_pct)
    .filter((n): n is number => n !== null);
  const totalLabSlots = patientAssessments.length * LAB_KEYS.size;
  const missingLabSlots = patientAssessments.reduce(
    (acc, a) => acc + a.missing_fields.filter((f) => LAB_KEYS.has(f)).length,
    0
  );

  const equityQualityKpis: EquityQualityKpis = {
    total_patients: patientAssessments.length,
    total_facilities: facilitySummaries.length,
    critical_patients: patientAssessments.filter((a) => a.risk_tier === 'CRITICAL').length,
    high_patients: patientAssessments.filter((a) => a.risk_tier === 'HIGH').length,
    standardized_mortality_flags: patientAssessments.filter((a) => a.mortality_risk_flag).length,
    avg_sepsis_bundle_pct:
      sepsisScores.length > 0
        ? Math.round(sepsisScores.reduce((a, b) => a + b, 0) / sepsisScores.length)
        : null,
    avg_vent_bundle_pct:
      ventScores.length > 0
        ? Math.round(ventScores.reduce((a, b) => a + b, 0) / ventScores.length)
        : null,
    overall_missing_lab_rate_pct:
      totalLabSlots > 0 ? Math.round((missingLabSlots / totalLabSlots) * 100) : 0,
    stale_facilities_count: facilitySummaries.filter((f) => f.stale_flag).length,
    strained_facilities_count: facilitySummaries.filter((f) => f.staffing_strain_flag).length,
    total_medication_safety_flags: patientAssessments.reduce(
      (acc, a) => acc + a.medication_safety_flags.length,
      0
    ),
    total_drug_audits: patientAssessments.reduce((acc, a) => acc + a.drug_audits.length, 0),
    high_severity_drug_audits: patientAssessments.reduce(
      (acc, a) => acc + a.drug_audits.filter((d) => d.severity === 'HIGH').length,
      0
    ),
    equipment_alerts_count: facilitySummaries.reduce(
      (acc, f) => acc + f.maintenance_alerts.length,
      0
    ),
    avg_confidence_score:
      patientAssessments.length > 0
        ? round(
            patientAssessments.reduce((acc, a) => acc + a.confidence_score, 0) /
              patientAssessments.length,
            2
          )
        : 0,
    sepsis_bundle_gap_count: patientAssessments.filter(
      (a) =>
        a.primary_syndrome.toLowerCase().includes('sepsis') &&
        (a.sepsis_bundle_pct === null || a.sepsis_bundle_pct < 100)
    ).length,
    vap_bundle_gap_count: patientAssessments.filter(
      (a) =>
        a.vent_mode === 'invasive' &&
        (a.ventilator_bundle_pct === null || a.ventilator_bundle_pct < 100)
    ).length,
  };

  // --- Executive Command Brief (3-5 concise bullets) ---
  const executiveBrief: string[] = [];
  const rapidCount = patientAssessments.filter((a) => a.trajectory === 'RAPID_DETERIORATION').length;
  executiveBrief.push(
    `Active deterioration load: ${equityQualityKpis.critical_patients} CRITICAL and ${equityQualityKpis.high_patients} HIGH-risk patients across ${equityQualityKpis.total_facilities} reporting facilities (${rapidCount} showing rapid adverse trend; ${equityQualityKpis.standardized_mortality_flags} flagged for elevated mortality risk).`
  );

  const constrainedFacs = facilitySummaries.filter(
    (f) => f.status_summary === 'CRITICAL_CAPACITY' || f.oxygen_status !== 'NORMAL' || f.ventilator_avail <= 1
  );
  if (constrainedFacs.length > 0) {
    executiveBrief.push(
      `Infrastructure bottlenecks: ${constrainedFacs.map((f) => `${f.facility_id} (${f.occupancy_pct}% occ, ${f.ventilator_avail} vent free, O2 ${f.oxygen_status.replace(/_/g, ' ').toLowerCase()})`).join('; ')}. Prioritize respiratory supply staging and overflow protocols.`
    );
  } else {
    executiveBrief.push(
      `Infrastructure capacity remains within operational buffer across all ${equityQualityKpis.total_facilities} facilities with normal manifold oxygen pressure.`
    );
  }

  if (transferRecommendations.length > 0) {
    const immCount = transferRecommendations.filter((t) => t.priority === 'IMMEDIATE').length;
    executiveBrief.push(
      `Hub-and-spoke escalation: ${transferRecommendations.length} referral candidate${transferRecommendations.length === 1 ? '' : 's'} identified (${immCount} immediate priority) from strained spoke sites to tertiary Medical College hub capacity; physician-escorted stabilization required prior to transit.`
    );
  } else {
    executiveBrief.push(
      `Hub-and-spoke referrals: No immediate cross-facility transfers triggered under current load and staffing ratios.`
    );
  }

  if (equityQualityKpis.stale_facilities_count > 0 || equityQualityKpis.overall_missing_lab_rate_pct >= 25) {
    const staleCount = equityQualityKpis.stale_facilities_count;
    executiveBrief.push(
      `Surveillance blind spots: ${staleCount} facility feed${staleCount === 1 ? ' exceeds' : 's exceed'} 120-min reporting SLA and overall missing-lab rate is ${equityQualityKpis.overall_missing_lab_rate_pct}% (mean confidence ${equityQualityKpis.avg_confidence_score.toFixed(2)}). Direct nodal follow-up advised.`
    );
  }

  executiveBrief.push(
    `Quality & medication safety: ${equityQualityKpis.sepsis_bundle_gap_count} sepsis bundle gap${equityQualityKpis.sepsis_bundle_gap_count === 1 ? '' : 's'}, ${equityQualityKpis.vap_bundle_gap_count} VAP bundle gap${equityQualityKpis.vap_bundle_gap_count === 1 ? '' : 's'}, and ${equityQualityKpis.total_drug_audits} pharmacist drug-audit flag${equityQualityKpis.total_drug_audits === 1 ? '' : 's'} (${equityQualityKpis.high_severity_drug_audits} high severity) open across the grid.`
  );

  // --- Governance & Data Quality Appendix ---
  const totalRedactions = input.piiRedactions.reduce((acc, r) => acc + r.count, 0);
  const scale2Count = patientAssessments.filter((a) => a.spo2_scale_2).length;
  const unverifiedAssumptions: string[] = [
    'All deterioration scores (NEWS2-style, qSOFA, SOFA-proxy) operate strictly as clinical decision support proxies pending licensed intensivist verification.',
    scale2Count > 0
      ? `NEWS2 SpO2 Scale 2 (target 88–92%) is enabled for ${scale2Count} hypercapnic bed${scale2Count === 1 ? '' : 's'}; Scale 1 applies to all remaining beds.`
      : 'NEWS2 SpO2 Scale 1 is applied uniformly because no hypercapnic target flags (Scale 2 / target 88–92%) are active.',
    'No missing vitals, ABG values, or urine output measurements were imputed; incomplete fields explicitly reduce confidence scores.',
    'Clinical pharmacist medication-safety audits flag renal, hepatic, bleeding, and interaction risks only — zero automated drug doses are generated.',
  ];
  if (input.parseWarnings && input.parseWarnings.length > 0) {
    unverifiedAssumptions.push(...input.parseWarnings);
  }

  const auditNotes: string[] = [
    `Ingested ${patientAssessments.length} pseudonymized patient bed tokens across ${facilitySummaries.length} facilities (${input.detectedFormats.join(', ') || 'JSON'}).`,
    `Deterministic scoring pipeline executed locally prior to summary generation; narrative prose mirrors calculated indices.`,
    totalRedactions > 0
      ? `Privacy filter redacted ${totalRedactions} prohibited PII occurrence(s) before indexing; zero raw PII retained in reports or JSON payload.`
      : `Privacy filter scanned intake payload; zero prohibited PII identifiers detected.`,
  ];

  return {
    dataset_label: input.datasetLabel,
    generated_at_iso: generatedAtIso,
    executive_brief: executiveBrief.slice(0, 5),
    facility_summaries: facilitySummaries,
    patient_assessments: patientAssessments,
    blind_spots: blindSpots,
    transfer_recommendations: transferRecommendations,
    equity_quality_kpis: equityQualityKpis,
    governance_audit: {
      pii_redactions: input.piiRedactions,
      total_redactions: totalRedactions,
      unverified_assumptions: unverifiedAssumptions,
      audit_notes: auditNotes,
      disclaimer:
        'Decision support only — never an autonomous diagnosis or final medical order. All escalation, medication-safety, and transfer decisions require licensed intensivist/physician confirmation at bedside.',
      generated_at_iso: generatedAtIso,
      dataset_label: input.datasetLabel,
      detected_formats: input.detectedFormats,
    },
    parse_warnings: input.parseWarnings ?? [],
  };
}
