import type { CommandSynthesisResult } from './types';

export function generateFacilityMarkdownTable(result: CommandSynthesisResult): string {
  const header =
    '| Facility ID | Tier | Occupancy % | Critical | High | Median Risk | Staffing Strain | Bundle Compliance | O2 / Vent Free | Report Age |';
  const sep = '| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :---: |';
  const rows = result.facility_summaries.map((f) => {
    const bundle = f.bundle_compliance_pct !== null ? `${f.bundle_compliance_pct}%` : 'Undocumented';
    const strain = f.staffing_strain_flag ? `YES (1:${f.nurse_to_patient_ratio})` : `No (1:${f.nurse_to_patient_ratio})`;
    const stale = f.stale_flag ? `${f.minutes_since_last_report}m (STALE)` : `${f.minutes_since_last_report}m`;
    return `| ${f.facility_id} | ${f.tier} | ${f.occupancy_pct}% (${f.active_icu_beds}/${f.total_icu_beds}) | ${f.critical_count} | ${f.high_count} | ${f.median_risk_score} | ${strain} | ${bundle} | ${f.oxygen_status} / ${f.ventilator_avail} | ${stale} |`;
  });
  return [header, sep, ...rows].join('\n');
}

export function generateMachineReadablePayload(result: CommandSynthesisResult) {
  return {
    schema_version: '1.0',
    system: 'SANKALP-ICU',
    dataset_label: result.dataset_label,
    generated_at_iso: result.generated_at_iso,
    decision_support_only: true,
    requires_physician_confirmation: true,
    facility_summaries: result.facility_summaries,
    patient_assessments: result.patient_assessments.map((p) => ({
      facility_id: p.facility_id,
      facility_tier: p.facility_tier,
      bed_token: p.bed_token,
      primary_syndrome: p.primary_syndrome,
      vent_mode: p.vent_mode,
      risk_tier: p.risk_tier,
      composite_risk_score: p.composite_risk_score,
      news2_score: p.news2_score,
      qsofa_score: p.qsofa_score,
      sofa_proxy_score: p.sofa_proxy_score,
      trajectory: p.trajectory,
      escalation_window: p.escalation_window,
      triggering_parameters: p.triggering_parameters,
      deltas: p.deltas,
      bundle_gaps: p.bundle_gaps,
      medication_safety_flags: p.medication_safety_flags,
      missing_fields: p.missing_fields,
      confidence_score: p.confidence_score,
      requires_physician_confirmation: true,
    })),
    transfer_recommendations: result.transfer_recommendations,
    blind_spots: result.blind_spots,
    equity_quality_kpis: result.equity_quality_kpis,
    governance_audit: {
      total_redactions: result.governance_audit.total_redactions,
      pii_redactions: result.governance_audit.pii_redactions,
      detected_formats: result.governance_audit.detected_formats,
    },
  };
}

export function generateFullMarkdownReport(result: CommandSynthesisResult): string {
  const briefBullets = result.executive_brief.map((b) => `- ${b}`).join('\n');
  const facTable = generateFacilityMarkdownTable(result);
  const queueLines = result.patient_assessments.map((p) => {
    const deltaStr = p.deltas
      .filter((d) => d.direction === 'WORSENING')
      .slice(0, 3)
      .map((d) => `${d.parameter} ${d.delta > 0 ? '+' : ''}${d.delta}${d.unit}`)
      .join(', ');
    const missingStr = p.missing_fields.length > 0 ? p.missing_fields.join(', ') : 'None';
    const gapStr = p.bundle_gaps.length > 0 ? p.bundle_gaps.join('; ') : 'None';
    return `- **[${p.risk_tier}] ${p.facility_id} · ${p.bed_token}** (${p.primary_syndrome}, ${p.vent_mode}) — Composite: ${p.composite_risk_score}/100 | NEWS2: ${p.news2_score} | qSOFA: ${p.qsofa_score} | SOFA-proxy: ${p.sofa_proxy_score} | Trajectory: ${p.trajectory} | Confidence: ${p.confidence_score.toFixed(2)}\n  - Window: ${p.escalation_window}\n  - Adverse deltas: ${deltaStr || 'No adverse delta recorded'}\n  - Bundle gaps: ${gapStr}\n  - Missing fields: ${missingStr}`;
  });

  const trfLines = result.transfer_recommendations.map(
    (t) =>
      `- **[${t.priority}] ${t.bed_token} (${t.source_facility_id} → ${t.target_hub_id ?? 'Regional Hub'})**: ${t.justification} *Trade-off:* ${t.clinical_tradeoff}`
  );

  const piiLines =
    result.governance_audit.pii_redactions.length > 0
      ? result.governance_audit.pii_redactions.map(
          (r) => `- ${r.category}: ${r.count} occurrence(s) masked in \`${r.location}\` → \`${r.replacement_token}\``
        )
      : ['- Zero prohibited PII identifiers detected during intake scan.'];

  const assumptions = result.governance_audit.unverified_assumptions.map((a) => `- ${a}`).join('\n');
  const notes = result.governance_audit.audit_notes.map((n) => `- ${n}`).join('\n');
  const jsonBlock = JSON.stringify(generateMachineReadablePayload(result), null, 2);

  return `# SANKALP-ICU Multi-Facility Command Report
*Dataset:* ${result.dataset_label} · *Generated:* ${result.generated_at_iso}
*Governance Notice:* ${result.governance_audit.disclaimer}

## 1. Executive Command Brief
${briefBullets}

## 2. Multi-Facility Summary Table
${facTable}

## 3. Prioritized Patient Escalation Queue
${queueLines.join('\n')}

### Hub-and-Spoke Transfer Recommendations
${trfLines.length > 0 ? trfLines.join('\n') : '- No immediate transfers triggered.'}

## 4. Governance & Data Quality Appendix
### PII Redactions
${piiLines.join('\n')}

### Unverified Assumptions & Missing Data Policy
${assumptions}

### Audit Notes
${notes}

## 5. Machine-Readable Payload
\`\`\`json
${jsonBlock}
\`\`\`
`;
}

export function generateQueueCsv(result: CommandSynthesisResult): string {
  const headers = [
    'facility_id',
    'facility_tier',
    'bed_token',
    'risk_tier',
    'composite_risk_score',
    'trajectory',
    'news2_score',
    'qsofa_score',
    'sofa_proxy_score',
    'primary_syndrome',
    'vent_mode',
    'vasopressor_mcg_kg_min',
    'confidence_score',
    'missing_fields_count',
    'bundle_gaps',
    'medication_safety_flags',
    'escalation_window',
  ];
  const escape = (val: string | number | null) => {
    const s = val === null || val === undefined ? '' : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const rows = result.patient_assessments.map((p) =>
    [
      p.facility_id,
      p.facility_tier,
      p.bed_token,
      p.risk_tier,
      p.composite_risk_score,
      p.trajectory,
      p.news2_score,
      p.qsofa_score,
      p.sofa_proxy_score,
      p.primary_syndrome,
      p.vent_mode,
      p.vasopressor_mcg_kg_min ?? '',
      p.confidence_score.toFixed(2),
      p.missing_fields.length,
      p.bundle_gaps.join('; '),
      p.medication_safety_flags.map((f) => f.category).join('; '),
      p.escalation_window,
    ]
      .map(escape)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}
