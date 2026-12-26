import { useRef, useState } from 'react';
import { Upload, ShieldCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { parseTelemetryInput } from '../engine/parser';
import { SCENARIO_PRESETS } from '../engine/scenarios';
import type { ParseResult } from '../engine/types';

interface TelemetryIntakeViewProps {
  onIngestSuccess: (datasetLabel: string, parsed: ParseResult) => void;
}

export function TelemetryIntakeView({ onIngestSuccess }: TelemetryIntakeViewProps) {
  const [rawInput, setRawInput] = useState(SCENARIO_PRESETS[0].payload);
  const [datasetLabel, setDatasetLabel] = useState(SCENARIO_PRESETS[0].title);
  const [lastPreview, setLastPreview] = useState<ParseResult | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleLoadPreset = (presetId: string) => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setRawInput(preset.payload);
    setDatasetLabel(preset.title);
    setFeedbackError(null);
    setLastPreview(null);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      setRawInput(content);
      setDatasetLabel(file.name);
      setFeedbackError(null);
      setLastPreview(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleProcess = () => {
    const parsed = parseTelemetryInput(rawInput);
    setLastPreview(parsed);
    if (parsed.errors.length > 0) {
      setFeedbackError(parsed.errors[0]);
      return;
    }
    setFeedbackError(null);
    onIngestSuccess(datasetLabel.trim() || 'Uploaded Telemetry Batch', parsed);
  };

  return (
    <div className="space-y-6">
      {/* Quick-Load Multi-Format Presets */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Load Sample Multi-Facility Telemetry</h2>
            <p className="text-xs text-[#5B6B7F] mt-0.5">
              Deterministic parser supports JSON, FHIR Bundles, CSV, HL7 v2 pipe-delimited feeds, and structured shift logs
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload File (.csv / .json / .hl7 / .txt)</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.csv,.txt,.hl7,.log"
            onChange={handleFileUpload}
            className="hidden"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SCENARIO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleLoadPreset(preset.id)}
              className="text-left border border-[#DDE3EA] rounded-md p-3.5 hover:border-[#0F3D5E] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
            >
              <div className="font-mono text-[10px] font-semibold text-[#0F3D5E]">
                {preset.formatLabel}
              </div>
              <div className="text-xs font-semibold text-[#0F172A] mt-1">{preset.title}</div>
              <p className="text-[11px] text-[#5B6B7F] mt-1 leading-relaxed">{preset.summary}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Intake Editor */}
      <section className="bg-white border border-[#DDE3EA] rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex-1 max-w-md">
            <label htmlFor="dataset-label" className="block text-xs font-medium text-[#334155] mb-1">
              Batch Label
            </label>
            <input
              id="dataset-label"
              type="text"
              value={datasetLabel}
              onChange={(e) => setDatasetLabel(e.target.value)}
              placeholder="e.g., Night Shift Multi-District Handover"
              className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-md text-[#0F172A] focus:outline-2 focus:outline-[#0F3D5E]"
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setRawInput('');
                setFeedbackError(null);
                setLastPreview(null);
              }}
              className="px-4 py-2 text-xs font-medium text-[#475569] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleProcess}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#0F3D5E] rounded-md hover:bg-[#0B2E47] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Process Telemetry
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="telemetry-input" className="block text-xs font-medium text-[#334155] mb-1">
            Telemetry Payload (CSV, JSON, HL7 v2, FHIR Bundle, or Shift Log)
          </label>
          <textarea
            id="telemetry-input"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            rows={14}
            spellCheck={false}
            placeholder="Paste multi-facility CSV, JSON, HL7/FHIR snippet, or structured nursing shift log..."
            className="w-full font-mono text-xs leading-relaxed p-4 border border-[#CBD5E1] rounded-md bg-[#FAFBFD] text-[#0F172A] focus:outline-2 focus:outline-[#0F3D5E]"
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-[#475569]">
          <ShieldCheck className="w-4 h-4 text-[#0F3D5E] shrink-0" aria-hidden="true" />
          <span>
            Privacy-first ingestion: Raw names, Aadhaar/ABHA/MRN/UHID IDs, emails, and phone numbers are masked automatically before scoring. No raw PII is stored.
          </span>
        </div>

        {feedbackError && (
          <div role="alert" className="flex items-start gap-2.5 border border-[#FECACA] bg-[#FEF2F2] rounded-md px-4 py-3 text-xs text-[#991B1B]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{feedbackError}</span>
          </div>
        )}

        {lastPreview && lastPreview.errors.length === 0 && (
          <div className="border border-[#BBF7D0] bg-[#F0FDF4] rounded-md px-4 py-3 space-y-1.5 text-xs text-[#166534]">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Ingested {lastPreview.patients.length} pseudonymized bed token(s) across {lastPreview.facilities.length} facility(ies) · Format: {lastPreview.detected_formats.join(', ')}
              </span>
            </div>
            <p className="text-[#15803D]">
              PII scrubber masked {lastPreview.pii_redactions.reduce((a, r) => a + r.count, 0)} identifier(s)
              {lastPreview.pii_redactions.length > 0
                ? ` (${Array.from(new Set(lastPreview.pii_redactions.map((r) => r.category))).join(', ')})`
                : ''}
              . Command Overview, Escalation Queue, Hub-and-Spoke, and Report updated.
            </p>
            {lastPreview.warnings.length > 0 && (
              <ul className="list-disc list-inside text-[#92400E] pt-1">
                {lastPreview.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
