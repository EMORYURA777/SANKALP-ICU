export type FacilityTier = 'MC' | 'DH' | 'SDH' | 'CCB';

export type OxygenStatus = 'NORMAL' | 'PRESSURE_LOW' | 'CRITICAL' | 'RESERVE_ONLY';

export type VentMode = 'none' | 'NIV' | 'invasive';

export type Trajectory = 'IMPROVING' | 'STABLE' | 'DRIFTING' | 'RAPID_DETERIORATION';

export type RiskTier = 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';

export type UserRoleView = 'NODAL_OFFICER' | 'INTENSIVIST' | 'PHARMACIST';

export type InputFormat = 'JSON' | 'CSV' | 'HL7_V2' | 'FHIR' | 'SHIFT_LOG';

export interface FacilityRecord {
  facility_id: string;
  facility_name: string;
  district?: string;
  facility_tier: FacilityTier;
  active_icu_beds: number;
  total_icu_beds: number;
  ventilator_avail: number;
  ventilator_total?: number;
  nurse_to_patient_ratio: number; // patients per 1 nurse (e.g., 2 means 1:2, 3.5 means 1:3.5)
  oxygen_status: OxygenStatus;
  minutes_since_last_report: number;
  hub_facility_id?: string;
  distance_to_hub_km?: number;
  maintenance_alerts?: string[];
}

export interface VitalsSnapshot {
  hr?: number | null;
  rr?: number | null;
  sbp?: number | null;
  dbp?: number | null;
  map?: number | null;
  spo2?: number | null;
  supplemental_o2?: boolean | null;
  temp_c?: number | null;
  gcs?: number | null;
  urine_output_ml_kg_hr?: number | null;
}

export interface LabsSnapshot {
  lactate_mmol_l?: number | null;
  pao2_fio2_ratio?: number | null;
  ph?: number | null;
  paco2?: number | null;
  creatinine_mg_dl?: number | null;
  platelets_10e9_l?: number | null;
  bilirubin_mg_dl?: number | null;
  wbc_10e9_l?: number | null;
}

export interface BundleStatus {
  sepsis_bundle_completed?: boolean | number | null; // bool or 0-100 pct
  ventilator_bundle_completed?: boolean | number | null; // bool or 0-100 pct
  last_abg_mins_ago?: number | null;
}

export interface ObservationPoint {
  label: string;
  vitals?: VitalsSnapshot;
  labs?: LabsSnapshot;
  vasopressor_mcg_kg_min?: number | null;
}

export interface BedLiveOverride {
  spo2_scale_2?: boolean;
  vent_mode?: VentMode;
  vasopressor_mcg_kg_min?: number | null;
  vitals?: Partial<VitalsSnapshot>;
  labs?: Partial<LabsSnapshot>;
  active_medications?: string[];
  sex?: 'M' | 'F' | null;
  weight_kg?: number | null;
  allergies?: string[];
  antimicrobial_start_day?: number | null;
}

export interface PatientRecord {
  facility_id: string;
  bed_token: string;
  age_yrs?: number | null;
  sex?: 'M' | 'F' | null;
  weight_kg?: number | null;
  admission_days?: number | null;
  antimicrobial_start_day?: number | null;
  primary_syndrome: string;
  vent_mode: VentMode;
  spo2_scale_2?: boolean;
  vasopressor_mcg_kg_min?: number | null;
  vitals: VitalsSnapshot;
  prior_vitals?: VitalsSnapshot;
  labs: LabsSnapshot;
  prior_labs?: LabsSnapshot;
  prior_vasopressor_mcg_kg_min?: number | null;
  observation_history?: ObservationPoint[];
  active_medications?: string[];
  allergies?: string[];
  bundles: BundleStatus;
  pharmacist_note?: string;
  source_format?: InputFormat;
}

export interface PiiRedactionEntry {
  category: 'NAME' | 'AADHAAR' | 'PHONE' | 'MRN_UHID' | 'EMAIL';
  count: number;
  location: string;
  replacement_token: string;
}

export interface News2Component {
  parameter: string;
  value_display: string;
  score: number | null; // null if missing
  status: 'OK' | 'TRIGGER' | 'MISSING';
  note?: string;
}

export interface SofaComponent {
  system: string;
  parameter: string;
  value_display: string;
  score: number | null;
  status: 'OK' | 'ELEVATED' | 'SEVERE' | 'MISSING';
}

export interface DeltaFinding {
  parameter: string;
  unit: string;
  prior: number;
  current: number;
  delta: number;
  direction: 'WORSENING' | 'IMPROVING' | 'UNCHANGED';
  clinical_significance: 'HIGH' | 'MODERATE' | 'LOW';
}

export interface MedicationSafetyFlag {
  category: 'RENAL_DOSE' | 'HIGH_ALERT_VASOPRESSOR' | 'ANTICOAGULATION_RISK' | 'HEPATIC_CLEARANCE' | 'ANTIMICROBIAL_TIMING' | 'ACID_BASE_REVIEW';
  severity: 'HIGH' | 'MODERATE';
  summary: string;
  trigger: string;
}

export type DrugAuditCategory =
  | 'DRUG_RENAL'
  | 'NEPHROTOXIC_PAIR'
  | 'BLEEDING_INTERACTION'
  | 'HEPATIC_CLEARANCE'
  | 'CARBAPENEM_VALPROATE'
  | 'QTC_RISK'
  | 'HIGH_ALERT_INFUSION'
  | 'ANTIMICROBIAL_STEWARDSHIP';

export interface DrugAuditEntry {
  id: string;
  category: DrugAuditCategory;
  severity: 'HIGH' | 'MODERATE' | 'LOW';
  drugs: string[];
  trigger: string;
  finding: string;
  pharmacist_action: string;
}

export interface CareBundleAction {
  id: string;
  category: 'RESPIRATORY' | 'HEMODYNAMIC' | 'SEPSIS' | 'LABS_ABG' | 'MEDICATION_SAFETY' | 'DOCUMENTATION';
  priority: 'IMMEDIATE' | 'URGENT' | 'ROUTINE';
  action: string;
  rationale: string;
  completed?: boolean;
}

export interface CrClResult {
  crcl_ml_min: number | null;
  status: 'NORMAL' | 'MILD' | 'MODERATE' | 'SEVERE' | 'CRITICAL' | 'MISSING_INPUTS';
  missing_inputs: string[];
  formula_note: string;
}

export interface AllergyConflict {
  allergen: string;
  medication: string;
  severity: 'HIGH' | 'MODERATE';
  match_type: 'DIRECT' | 'CROSS_REACTIVITY';
  guidance: string;
}

export interface AmsCheckpoint {
  status: 'NO_ANTIMICROBIAL' | 'BASELINE_48H' | 'DUE_48H' | 'DUE_72H' | 'OVERDUE_72H';
  therapy_days: number | null;
  active_antimicrobials: string[];
  next_action: string;
}

export type TransferStatus = 'PROPOSED' | 'ACCEPTED' | 'IN_TRANSIT' | 'COMPLETED' | 'DEFERRED';

export interface ScopeWarning {
  scope: 'PEDIATRIC' | 'MATERNAL';
  title: string;
  detail: string;
}

export interface AbgInterpretation {
  status: 'NORMAL' | 'ABNORMAL' | 'CRITICAL' | 'INCOMPLETE' | 'MISSING_DATA';
  acid_base_pattern:
    | 'INCOMPLETE'
    | 'NORMAL_PH_PACO2'
    | 'RESPIRATORY_ACIDOSIS'
    | 'MIXED_ACIDOSIS'
    | 'METABOLIC_ACIDOSIS_COMPENSATING'
    | 'METABOLIC_OR_MIXED_ACIDOSIS'
    | 'RESPIRATORY_ALKALOSIS'
    | 'METABOLIC_ALKALOSIS_COMPENSATING'
    | 'METABOLIC_OR_MIXED_ALKALOSIS'
    | 'COMPENSATED_HYPERCAPNIA'
    | 'COMPENSATED_HYPOCAPNIA';
  acid_base_label: string;
  hypoxemia_band: 'MISSING' | 'ADEQUATE' | 'MILD' | 'MODERATE' | 'SEVERE';
  lactate_status: 'MISSING' | 'NORMAL' | 'ELEVATED' | 'SEVERE';
  missing_fields: string[];
  summary: string;
  note: string;
}

export interface TdmTrackerResult {
  status: 'NOT_APPLICABLE' | 'BASELINE_CHECK' | 'DUE_TROUGH' | 'URGENT_AKI_TDM';
  tracked_agents: string[];
  therapy_days: number | null;
  rationale: string;
  next_action: string;
}

export type FacilityStockStatus = 'ADEQUATE' | 'LOW' | 'CRITICAL_OUT';

export interface FacilityStockItem {
  id: string;
  label: string;
  category: 'VASOPRESSOR' | 'ANTIMICROBIAL' | 'ANTICOAGULANT' | 'SEDATION' | 'DIAGNOSTICS' | 'OXYGEN';
  status: FacilityStockStatus;
}

export interface FacilityStockState {
  items: Record<string, FacilityStockStatus>;
  o2_reserve_hours: string;
}

export interface PatientAssessment {
  facility_id: string;
  facility_name: string;
  facility_tier: FacilityTier;
  bed_token: string;
  age_yrs: number | null;
  sex: 'M' | 'F' | null;
  weight_kg: number | null;
  admission_days: number | null;
  antimicrobial_start_day: number | null;
  primary_syndrome: string;
  vent_mode: VentMode;
  spo2_scale_2: boolean;
  vasopressor_mcg_kg_min: number | null;

  news2_score: number;
  news2_max_available: number;
  news2_components: News2Component[];
  news2_single_param_3: boolean;

  qsofa_score: number;
  qsofa_available: number;

  sofa_proxy_score: number;
  sofa_proxy_max_available: number;
  sofa_components: SofaComponent[];

  composite_risk_score: number; // 0-100
  risk_tier: RiskTier;
  escalation_window: string;
  trajectory: Trajectory;
  trajectory_rationale: string;

  deltas: DeltaFinding[];
  triggering_parameters: string[];
  missing_fields: string[];
  data_completeness_pct: number;
  confidence_score: number; // 0.00 - 1.00

  sepsis_bundle_pct: number | null;
  ventilator_bundle_pct: number | null;
  last_abg_mins_ago: number | null;
  bundle_gaps: string[];

  active_medications: string[];
  allergies: string[];
  crcl: CrClResult;
  allergy_conflicts: AllergyConflict[];
  ams_checkpoint: AmsCheckpoint;
  scope_warnings: ScopeWarning[];
  abg_interpretation: AbgInterpretation;
  tdm_tracker: TdmTrackerResult;
  medication_safety_flags: MedicationSafetyFlag[];
  drug_audits: DrugAuditEntry[];
  care_bundle_checklist: CareBundleAction[];
  vitals_snapshot: VitalsSnapshot;
  labs_snapshot: LabsSnapshot;
  prior_vitals?: VitalsSnapshot;
  prior_labs?: LabsSnapshot;
  observation_history: ObservationPoint[];
  has_live_override?: boolean;
  requires_physician_confirmation: true;
  mortality_risk_flag: boolean;
}

export interface FacilitySummary {
  facility_id: string;
  facility_name: string;
  district: string;
  tier: FacilityTier;
  active_icu_beds: number;
  total_icu_beds: number;
  available_icu_beds: number;
  occupancy_pct: number;
  ventilator_avail: number;
  ventilator_total: number;
  nurse_to_patient_ratio: number;
  oxygen_status: OxygenStatus;
  minutes_since_last_report: number;
  stale_flag: boolean;
  patient_count: number;
  critical_count: number;
  high_count: number;
  moderate_count: number;
  low_count: number;
  median_risk_score: number;
  staffing_strain_flag: boolean;
  bundle_compliance_pct: number | null;
  missing_lab_rate_pct: number;
  medication_safety_alerts: number;
  hub_facility_id: string | null;
  distance_to_hub_km: number | null;
  maintenance_alerts: string[];
  status_summary: 'STABLE' | 'WATCH' | 'STRAINED' | 'CRITICAL_CAPACITY';
}

export interface BlindSpotAlert {
  id: string;
  facility_id: string;
  facility_name: string;
  category: 'STALE_REPORTING' | 'MISSING_LABS' | 'OXYGEN_VENT_BOTTLENECK' | 'STAFFING_STRAIN' | 'EQUIPMENT_ALERT';
  severity: 'HIGH' | 'MODERATE';
  metric: string;
  detail: string;
  recommended_action: string;
}

export interface TransferRecommendation {
  id: string;
  priority: 'IMMEDIATE' | 'URGENT' | 'CONTINGENCY';
  bed_token: string;
  source_facility_id: string;
  source_facility_name: string;
  source_tier: FacilityTier;
  target_hub_id: string | null;
  target_hub_name: string;
  distance_km: number | null;
  primary_syndrome: string;
  risk_tier: RiskTier;
  composite_risk_score: number;
  justification: string;
  clinical_tradeoff: string;
  stabilization_prerequisites: string[];
}

export interface EquityQualityKpis {
  total_patients: number;
  total_facilities: number;
  critical_patients: number;
  high_patients: number;
  standardized_mortality_flags: number;
  avg_sepsis_bundle_pct: number | null;
  avg_vent_bundle_pct: number | null;
  overall_missing_lab_rate_pct: number;
  stale_facilities_count: number;
  strained_facilities_count: number;
  total_medication_safety_flags: number;
  total_drug_audits: number;
  high_severity_drug_audits: number;
  equipment_alerts_count: number;
  avg_confidence_score: number;
  sepsis_bundle_gap_count: number;
  vap_bundle_gap_count: number;
}

export interface GovernanceAudit {
  pii_redactions: PiiRedactionEntry[];
  total_redactions: number;
  unverified_assumptions: string[];
  audit_notes: string[];
  disclaimer: string;
  generated_at_iso: string;
  dataset_label: string;
  detected_formats: InputFormat[];
}

export interface CommandSynthesisResult {
  dataset_label: string;
  generated_at_iso: string;
  executive_brief: string[];
  facility_summaries: FacilitySummary[];
  patient_assessments: PatientAssessment[];
  blind_spots: BlindSpotAlert[];
  transfer_recommendations: TransferRecommendation[];
  equity_quality_kpis: EquityQualityKpis;
  governance_audit: GovernanceAudit;
  parse_warnings: string[];
}

export interface ParseResult {
  facilities: FacilityRecord[];
  patients: PatientRecord[];
  pii_redactions: PiiRedactionEntry[];
  detected_formats: InputFormat[];
  warnings: string[];
  errors: string[];
}

export interface FacilityShiftDelta {
  facility_id: string;
  facility_name: string;
  tier: FacilityTier;
  occupancy_prev: number | null;
  occupancy_curr: number | null;
  occupancy_delta: number | null;
  vents_free_prev: number | null;
  vents_free_curr: number | null;
  vents_free_delta: number | null;
  median_risk_prev: number | null;
  median_risk_curr: number | null;
  median_risk_delta: number | null;
  oxygen_prev: OxygenStatus | null;
  oxygen_curr: OxygenStatus | null;
  nurse_ratio_prev: number | null;
  nurse_ratio_curr: number | null;
}

export interface PatientShiftDelta {
  bed_key: string;
  facility_id: string;
  bed_token: string;
  primary_syndrome: string;
  change_type: 'ESCALATED' | 'IMPROVED' | 'NEW_ADMISSION' | 'DISCHARGED' | 'UNCHANGED';
  tier_prev: RiskTier | null;
  tier_curr: RiskTier | null;
  risk_prev: number | null;
  risk_curr: number | null;
  risk_delta: number | null;
  news2_delta: number | null;
  sofa_delta: number | null;
  lactate_delta: number | null;
  creatinine_delta: number | null;
}

export interface ShiftDeltaSummary {
  baseline_label: string;
  current_label: string;
  baseline_at_iso: string;
  current_at_iso: string;
  kpi_deltas: {
    critical: number;
    high: number;
    total_patients: number;
    referrals: number;
    drug_audits: number;
    missing_lab_pct: number;
    avg_confidence: number;
    stale_facilities: number;
  };
  baseline_tiers: Record<RiskTier, number>;
  current_tiers: Record<RiskTier, number>;
  facility_deltas: FacilityShiftDelta[];
  patient_deltas: PatientShiftDelta[];
  escalated_count: number;
  improved_count: number;
  new_count: number;
  discharged_count: number;
}
