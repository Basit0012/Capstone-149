/**
 * Keyword retrieval over the curated FAQ. Deterministic and dependency-free:
 * the same question always gives the same answer, which keeps the chatbot
 * testable and lets it work with no LLM configured.
 */
import type { UserRole } from '../../types/domain.js';
import { FAQ, isVisibleTo, type FaqEntry } from './knowledge.js';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'am', 'do', 'does', 'did', 'i', 'me', 'my', 'we', 'our', 'you', 'your', 'it',
  'to', 'of', 'in', 'on', 'for', 'and', 'or', 'can', 'could', 'should', 'would', 'will', 'be', 'this', 'that',
  'what', 'how', 'why', 'when', 'where', 'which', 'who', 'please', 'with', 'about', 'get', 'have', 'has',
]);

/** Very small English stemmer: enough to match "expires"/"expiry"/"expired". */
export function stem(word: string): string {
  let w = word;
  for (const suffix of ['ations', 'ation', 'ings', 'ing', 'ies', 'ied', 'ed', 'es', 'ly', 's', 'y']) {
    if (w.length - suffix.length >= 4 && w.endsWith(suffix)) {
      w = w.slice(0, -suffix.length);
      break;
    }
  }
  return w;
}

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t))
    .map(stem);
}

type Indexed = { entry: FaqEntry; phrases: string[][]; titleTokens: Set<string> };

const INDEX: Indexed[] = FAQ.map((entry) => ({
  entry,
  phrases: entry.keywords.map((k) => tokens(k)).filter((p) => p.length > 0),
  titleTokens: new Set(tokens(entry.title)),
}));

export type Match = { entry: FaqEntry; score: number };

/** Minimum score for an answer; below it the chatbot says it does not know. */
export const MIN_SCORE = 2;

/**
 * Scores every FAQ entry visible to the role. A keyword phrase scores
 * 2 points per word when all its words appear; title words score 1 each.
 * Entries aimed at the caller's own role get a small boost.
 */
export function search(question: string, role: UserRole | null, limit = 3): Match[] {
  const q = new Set(tokens(question));
  if (q.size === 0) return [];
  const results: Match[] = [];
  for (const { entry, phrases, titleTokens } of INDEX) {
    if (!isVisibleTo(entry, role)) continue;
    let score = 0;
    for (const phrase of phrases) {
      if (phrase.every((t) => q.has(t))) score += 2 * phrase.length;
    }
    for (const t of titleTokens) if (q.has(t)) score += 1;
    if (score > 0 && role !== null && entry.audience.includes(role)) score += 1;
    if (score > 0) results.push({ entry, score });
  }
  return results.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id)).slice(0, limit);
}
