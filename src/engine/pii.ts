import type { PiiRedactionEntry } from './types';

const AADHAAR_REGEX = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const INDIAN_PHONE_REGEX = /(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}\b/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const MRN_REGEX = /\b(?:MRN|UHID|IPD|ABHA|OPD)[\s:#=-]*([A-Z0-9-]{4,20})\b/gi;
const NAMED_FIELD_REGEX = /\b(patient[_\s]?name|full[_\s]?name|pt[_\s]?name|name)\s*[:=]\s*["']?([A-Za-z][A-Za-z.\s]{1,40})["']?(?=[,;\n|}\]]|$)/gi;
const HONORIFIC_NAME_REGEX = /\b(?:Mr\.|Mrs\.|Ms\.|Smt\.|Shri|Pt\.|Patient)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}(?:\s+(?:S\/O|D\/O|W\/O)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})?\b/g;

export interface ScrubResult {
  sanitizedText: string;
  redactions: PiiRedactionEntry[];
}

function recordRedaction(
  map: Map<string, PiiRedactionEntry>,
  category: PiiRedactionEntry['category'],
  location: string,
  replacement: string,
  count = 1
) {
  if (count <= 0) return;
  const key = `${category}::${location}`;
  const existing = map.get(key);
  if (existing) {
    existing.count += count;
  } else {
    map.set(key, {
      category,
      count,
      location,
      replacement_token: replacement,
    });
  }
}

/**
 * Deterministically scrubs prohibited PII (raw names, Aadhaar/ABHA/MRN identifiers,
 * phone numbers, and emails) before downstream parsing or reporting.
 * Never returns or stores the raw matched PII strings in redaction entries.
 */
export function scrubPiiText(raw: string, location = 'intake_payload'): ScrubResult {
  const redactionMap = new Map<string, PiiRedactionEntry>();
  let text = raw;

  // 1. Named key-value pairs in text/logs/HL7-like notes
  text = text.replace(NAMED_FIELD_REGEX, (_match, keyName: string) => {
    recordRedaction(redactionMap, 'NAME', location, '[REDACTED_NAME]');
    return `${keyName}: [REDACTED_NAME]`;
  });

  // 2. Emails
  text = text.replace(EMAIL_REGEX, () => {
    recordRedaction(redactionMap, 'EMAIL', location, '[REDACTED_EMAIL]');
    return '[REDACTED_EMAIL]';
  });

  // 3. MRN / UHID / IPD / ABHA IDs
  text = text.replace(MRN_REGEX, (match) => {
    const prefix = match.split(/[\s:#=-]/)[0];
    recordRedaction(redactionMap, 'MRN_UHID', location, '[REDACTED_ID]');
    return `${prefix}:[REDACTED_ID]`;
  });

  // 4. Aadhaar-style 12-digit identifiers (checked before phone regex)
  text = text.replace(AADHAAR_REGEX, (match) => {
    // Avoid masking 12-digit timestamps starting with 202
    const digits = match.replace(/[\s-]/g, '');
    if (digits.startsWith('202') && Number(digits.slice(4, 6)) <= 12 && Number(digits.slice(6, 8)) <= 31) {
      return match;
    }
    recordRedaction(redactionMap, 'AADHAAR', location, '[REDACTED_AADHAAR]');
    return '[REDACTED_AADHAAR]';
  });

  // 5. Indian phone numbers
  text = text.replace(INDIAN_PHONE_REGEX, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length < 10) return match;
    recordRedaction(redactionMap, 'PHONE', location, '[REDACTED_PHONE]');
    return '[REDACTED_PHONE]';
  });

  // 6. Honorific-prefixed names (e.g., "Mr. Rajesh Kumar", "Pt. Ananya Das")
  text = text.replace(HONORIFIC_NAME_REGEX, () => {
    recordRedaction(redactionMap, 'NAME', location, '[REDACTED_NAME]');
    return '[REDACTED_NAME]';
  });

  return {
    sanitizedText: text,
    redactions: Array.from(redactionMap.values()),
  };
}

/**
 * Scrubs prohibited PII keys inside parsed JSON objects while preserving pseudonymized bed_token.
 */
export function scrubJsonObject(
  input: unknown,
  redactions: PiiRedactionEntry[] = [],
  path = 'json'
): unknown {
  const prohibitedKeys = new Set([
    'name',
    'patient_name',
    'patientname',
    'full_name',
    'fullname',
    'first_name',
    'last_name',
    'aadhaar',
    'aadhar',
    'aadhaar_no',
    'abha',
    'abha_id',
    'mrn',
    'uhid',
    'ipd_no',
    'ipd',
    'phone',
    'mobile',
    'contact',
    'email',
    'address',
    'relative_name',
    'attendant_phone',
  ]);

  if (Array.isArray(input)) {
    return input.map((item, idx) => scrubJsonObject(item, redactions, `${path}[${idx}]`));
  }

  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (prohibitedKeys.has(lower)) {
        let category: PiiRedactionEntry['category'] = 'MRN_UHID';
        let token = '[REDACTED_ID]';
        if (lower.includes('name') || lower === 'address') {
          category = 'NAME';
          token = '[REDACTED_NAME]';
        } else if (lower.includes('aadha')) {
          category = 'AADHAAR';
          token = '[REDACTED_AADHAAR]';
        } else if (lower.includes('phone') || lower.includes('mobile') || lower.includes('contact')) {
          category = 'PHONE';
          token = '[REDACTED_PHONE]';
        } else if (lower.includes('email')) {
          category = 'EMAIL';
          token = '[REDACTED_EMAIL]';
        }
        if (v !== null && v !== undefined && String(v).trim() !== '') {
          redactions.push({
            category,
            count: 1,
            location: `${path}.${k}`,
            replacement_token: token,
          });
          out[k] = token;
        }
        continue;
      }

      if (typeof v === 'string') {
        const res = scrubPiiText(v, `${path}.${k}`);
        if (res.redactions.length > 0) {
          redactions.push(...res.redactions);
        }
        out[k] = res.sanitizedText;
      } else {
        out[k] = scrubJsonObject(v, redactions, `${path}.${k}`);
      }
    }
    return out;
  }

  return input;
}

export function mergeRedactions(entries: PiiRedactionEntry[]): PiiRedactionEntry[] {
  const merged = new Map<string, PiiRedactionEntry>();
  for (const entry of entries) {
    const key = `${entry.category}::${entry.location}`;
    const existing = merged.get(key);
    if (existing) {
      existing.count += entry.count;
    } else {
      merged.set(key, { ...entry });
    }
  }
  return Array.from(merged.values());
}

/**
 * Ensures bed tokens are strictly pseudonymized uppercase codes without raw PII spaces.
 */
export function sanitizeBedToken(rawToken: string | undefined, fallbackIndex: number): string {
  const fallback = `ICU-B${String(fallbackIndex + 1).padStart(2, '0')}`;
  if (!rawToken) return fallback;
  const cleaned = rawToken.trim().toUpperCase();
  if (
    !cleaned ||
    cleaned.includes('[REDACTED') ||
    /^[A-Z]+\s+[A-Z]+$/.test(cleaned) // looks like a human full name rather than a token
  ) {
    return fallback;
  }
  return cleaned.replace(/[^A-Z0-9_-]/g, '-').slice(0, 24) || fallback;
}
