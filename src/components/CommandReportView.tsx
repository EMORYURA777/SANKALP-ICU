import { useMemo, useState } from 'react';
import { Copy, Check, Download, Printer } from 'lucide-react';
import {
  generateFacilityMarkdownTable,
  generateFullMarkdownReport,
  generateMachineReadablePayload,
  generateQueueCsv,
} from '../engine/report';
import type { CommandSynthesisResult } from '../engine/types';

interface CommandReportViewProps {
  synthesis: CommandSynthesisResult;
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function CommandReportView({ synthesis }: CommandReportViewProps) {
  const [copiedKey, setCopiedKey] = useState<'md' | 'json' | null>(null);
  const [activeTab, setActiveTab] = useState<'formatted' | 'markdown' | 'json'>('formatted');

  const markdownFull = useMemo(() => generateFullMarkdownReport(synthesis), [synthesis]);
  const markdownTable = useMemo(() => generateFacilityMarkdownTable(synthesis), [synthesis]);
  const jsonPayload = useMemo(
    () => JSON.stringify(generateMachineReadablePayload(synthesis), null, 2),
    [synthesis]
  );

  const handleCopy = async (kind: 'md' | 'json') => {
    try {
      await navigator.clipboard.writeText(kind === 'md' ? markdownFull : jsonPayload);
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard API may be blocked in restricted iframes
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="no-print bg-white border border-[#DDE3EA] rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div role="tablist" aria-label="Command report view mode" className="inline-flex items-center gap-1 p-1 bg-[#F0F3F6] rounded-md">
          {[
            { id: 'formatted' as const, label: 'Structured Brief' },
            { id: 'markdown' as const, label: 'Markdown Export' },
            { id: 'json' as const, label: 'JSON Payload' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#5B6B7F] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#0F3D5E]/40 rounded-md hover:bg-[#EAF1F6] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print Briefing</span>
          </button>
          <button
            type="button"
            onClick={() => handleCopy('json')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedKey === 'json' ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedKey === 'json' ? 'Copied JSON' : 'Copy JSON'}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadText('sankalp-icu-queue.csv', generateQueueCsv(synthesis), 'text/csv')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => downloadText('sankalp-icu-report.md', markdownFull, 'text/markdown')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Markdown</span>
          </button>
          <button
            type="button"
            onClick={() => downloadText('sankalp-icu-payload.json', jsonPayload, 'application/json')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F3D5E] rounded-md hover:bg-[#0B2E47] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {activeTab === 'formatted' && (
        <div className="print-full-width bg-white border border-[#DDE3EA] rounded-lg p-6 lg:p-8 space-y-8">
          <div className="border-b border-[#E8EDF2] pb-4 print-break-avoid">
            <p className="hidden print-only-header text-[10px] font-mono uppercase tracking-wider text-[#0F3D5E] mb-1">
              OFFICIAL DECISION-SUPPORT BRIEFING · NO RAW PII RETAINED · PHYSICIAN VERIFICATION REQUIRED
            </p>
            <h2 className="text-xl font-semibold text-[#0F172A]">SANKALP-ICU Multi-Facility Command Output</h2>
            <p className="text-xs text-[#5B6B7F] mt-1">
              {synthesis.dataset_label} · Generated {new Date(synthesis.generated_at_iso).toLocaleString()} · {synthesis.governance_audit.detected_formats.join(', ')}
            </p>
          </div>

          {/* Section 1 */}
          <section className="print-break-avoid">
            <h3 className="text-sm font-semibold text-[#0F172A] mb-2">1. Executive Command Brief</h3>
            <ul className="space-y-2 text-sm text-[#1E293B] list-disc list-inside leading-relaxed">
              {synthesis.executive_brief.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </section>

          {/* Section 2 */}
          <section>
            <h3 className="text-sm font-semibold text-[#0F172A] mb-2">2. Multi-Facility Summary Table (Markdown)</h3>
            <pre className="p-4 bg-[#F8FAFC] border border-[#E8EDF2] rounded-md font-mono text-[11px] overflow-x-auto leading-relaxed text-[#0F172A]">
              {markdownTable}
            </pre>
          </section>

          {/* Section 3 */}
          <section>
            <h3 className="text-sm font-semibold text-[#0F172A] mb-2">3. Prioritized Patient Escalation Queue</h3>
            <div className="divide-y divide-[#EEF2F6] border border-[#E8EDF2] rounded-md">
              {synthesis.patient_assessments.map((p) => (
                <div key={`${p.facility_id}-${p.bed_token}`} className="px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0F172A]">
                      [{p.risk_tier}] {p.facility_id} · {p.bed_token}
                    </span>
                    <span className="font-mono text-[#475569] tabular-nums">
                      Risk {p.composite_risk_score}/100 · NEWS2 {p.news2_score} · qSOFA {p.qsofa_score} · SOFA-p {p.sofa_proxy_score} · Conf {p.confidence_score.toFixed(2)}
                    </span>
                  </div>
                  <p className="text-[#334155] mt-1">{p.primary_syndrome} ({p.vent_mode}) · Trajectory: {p.trajectory}</p>
                  {p.triggering_parameters.length > 0 && (
                    <p className="text-[#5B6B7F] mt-0.5">Triggers: {p.triggering_parameters.slice(0, 4).join('; ')}</p>
                  )}
                  {p.missing_fields.length > 0 && (
                    <p className="font-mono text-[11px] text-[#B45309] mt-0.5">
                      Missing (not imputed): {p.missing_fields.join(', ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Section 4 */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">4. Governance & Data Quality Appendix</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="border border-[#E8EDF2] rounded-md p-4">
                <h4 className="font-semibold text-[#0F172A] mb-2">
                  PII Redactions ({synthesis.governance_audit.total_redactions})
                </h4>
                {synthesis.governance_audit.pii_redactions.length === 0 ? (
                  <p className="text-[#5B6B7F]">Zero prohibited PII identifiers detected in payload.</p>
                ) : (
                  <ul className="space-y-1 font-mono text-[11px] text-[#334155]">
                    {synthesis.governance_audit.pii_redactions.map((r, i) => (
                      <li key={i}>
                        {r.category} ({r.count}) · {r.location} → {r.replacement_token}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="border border-[#E8EDF2] rounded-md p-4">
                <h4 className="font-semibold text-[#0F172A] mb-2">Audit Notes & Unverified Assumptions</h4>
                <ul className="space-y-1 text-[#334155] list-disc list-inside leading-relaxed">
                  {synthesis.governance_audit.unverified_assumptions.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Section 5 */}
          <section>
            <h3 className="text-sm font-semibold text-[#0F172A] mb-2">5. Machine-Readable Payload (JSON)</h3>
            <pre className="p-4 bg-[#0F172A] text-[#E2E8F0] rounded-md font-mono text-[11px] max-h-[360px] overflow-auto leading-relaxed">
              {jsonPayload}
            </pre>
          </section>
        </div>
      )}

      {activeTab === 'markdown' && (
        <div className="bg-white border border-[#DDE3EA] rounded-lg p-4">
          <div className="flex justify-end mb-2">
            <button
              type="button"
              onClick={() => handleCopy('md')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer"
            >
              {copiedKey === 'md' ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'md' ? 'Copied Markdown' : 'Copy Full Markdown'}</span>
            </button>
          </div>
          <pre className="p-4 bg-[#F8FAFC] border border-[#E8EDF2] rounded-md font-mono text-[11px] max-h-[680px] overflow-auto leading-relaxed text-[#0F172A]">
            {markdownFull}
          </pre>
        </div>
      )}

      {activeTab === 'json' && (
        <div className="bg-white border border-[#DDE3EA] rounded-lg p-4">
          <pre className="p-4 bg-[#0F172A] text-[#E2E8F0] rounded-md font-mono text-[11px] max-h-[700px] overflow-auto leading-relaxed">
            {jsonPayload}
          </pre>
        </div>
      )}
    </div>
  );
}
