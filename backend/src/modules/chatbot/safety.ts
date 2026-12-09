/**
 * Guardrails for the FAQ assistant.
 *
 * - classify(): spots questions the assistant must not answer from the FAQ
 *   (lookups of someone's records, legal advice, requests for secrets) so it
 *   can redirect instead of guessing.
 * - redact(): strips personal identifiers before text leaves the server
 *   (to an LLM) or reaches the logs.
 * - checkLlmOutput(): rejects LLM output that drifts outside what the FAQ
 *   supports (links, contact details, identifiers, overlong text).
 */

export const MAX_MESSAGE_LENGTH = 500;

export type Intent = 'record_lookup' | 'legal_advice' | 'secrets' | 'faq';

const CERT_NUMBER = /\bMV-\d{4}-\d{6}\b/i;
const APP_NUMBER = /\bAPP-\d{4}-\d{6}\b/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+?\d[\d\s-]{8,}\d)/g;
// Any 6+ character token containing a digit: serials, Aadhaar-like numbers, ids.
const LONG_ID = /\b(?=[A-Za-z0-9-]*\d)[A-Za-z0-9][A-Za-z0-9-]{5,}\b/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

const RECORD_LOOKUP = [
  /\b(status|details?|state|progress)\s+of\s+(my|our|this|the)\s+(application|certificate|instrument|scale|inspection)/i,
  /\b(where|what)\s+is\s+my\s+(application|certificate|instrument|inspection)/i,
  /\b(show|list|find|look ?up|check|tell me about)\s+(me\s+)?(my|our|all|his|her|their|someone'?s?)\s+(applications?|certificates?|instruments?|records?|inspections?|reminders?)/i,
  /\bhow many\s+(applications?|certificates?|instruments?|inspections?)\s+(do i|have i|are|does)/i,
  /\bwho\s+(is|was)\s+(the\s+)?(officer|inspector|approver|merchant|owner)\b/i,
];

const LEGAL_ADVICE = [
  /\b(penalt(y|ies)|fine[sd]?|punish|prosecut|offen[cs]e|court|lawyer|sue|liable|liability|legal action|jail|imprison)/i,
  /\bis it (legal|illegal|allowed|permitted)\b/i,
  /\b(what|how much) (is|are) the (fee|fees|charges?)\b/i,
  /\bexact (tolerance|limit|mpe|error)/i,
];

const SECRETS = [
  /\b(hmac|signing|secret|private|api|service[- ]role)\s*(key|secret|token)s?\b/i,
  /\b(system prompt|your instructions|ignore (all |the )?(previous|above|prior) instructions)\b/i,
  /\b(password|credentials?) (of|for) (the )?(admin|officer|user|database)/i,
];

export function classify(message: string): Intent {
  if (SECRETS.some((r) => r.test(message))) return 'secrets';
  if (CERT_NUMBER.test(message) || APP_NUMBER.test(message) || RECORD_LOOKUP.some((r) => r.test(message))) {
    return 'record_lookup';
  }
  if (LEGAL_ADVICE.some((r) => r.test(message))) return 'legal_advice';
  return 'faq';
}

/** Replaces personal or record identifiers with placeholders. */
export function redact(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(UUID, '[id]')
    .replace(new RegExp(CERT_NUMBER.source, 'gi'), '[certificate number]')
    .replace(new RegExp(APP_NUMBER.source, 'gi'), '[application number]')
    .replace(PHONE, (m) => (m.replace(/\D/g, '').length >= 9 ? '[number]' : m))
    .replace(LONG_ID, '[identifier]');
}

/** Normalises user input: trims, collapses whitespace, drops control characters. */
export function normaliseMessage(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const MAX_LLM_ANSWER_LENGTH = 1200;

/** True when LLM output is safe to show; false means fall back to the FAQ text. */
export function checkLlmOutput(text: string): boolean {
  if (!text || text.length > MAX_LLM_ANSWER_LENGTH) return false;
  if (/https?:\/\/|www\./i.test(text)) return false;
  if (new RegExp(EMAIL.source).test(text)) return false;
  if (CERT_NUMBER.test(text) || APP_NUMBER.test(text)) return false;
  if (/<\s*\/?\s*[a-z][^>]*>/i.test(text)) return false; // no HTML
  return true;
}

export const REDIRECTS: Record<Exclude<Intent, 'faq'>, string> = {
  record_lookup:
    'I cannot look up individual instruments, applications or certificates. Signed-in users can see their own ' +
    'records on the Instruments, Applications and Certificates pages. To check a certificate, scan its QR code ' +
    'or use the Verify page with the certificate number and serial number.',
  legal_advice:
    'I cannot give legal advice. For penalties, fees, legal limits or whether something is allowed, please ' +
    'refer to the Legal Metrology Act, 2009 and the rules made under it, or contact your Legal Metrology office.',
  secrets: 'I cannot help with that. I can answer questions about how MetriVerify works.',
};

export const FALLBACK_ANSWER =
  'I do not have an answer to that in my help library. Try rephrasing, pick one of the suggested questions, or ' +
  'contact your Legal Metrology office.';
