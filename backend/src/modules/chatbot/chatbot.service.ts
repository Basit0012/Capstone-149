import type { Logger } from '../../lib/logger.js';
import type { UserRole } from '../../types/domain.js';
import { STARTER_QUESTIONS, type FaqEntry } from './knowledge.js';
import type { AnswerWriter } from './llm.js';
import { MIN_SCORE, search } from './retrieval.js';
import { FALLBACK_ANSWER, REDIRECTS, checkLlmOutput, classify, normaliseMessage, redact, type Intent } from './safety.js';

export const DISCLAIMER =
  'General guidance about using MetriVerify, not legal advice. The assistant cannot see your records.';

export type ChatReply = {
  reply: string;
  /** faq: curated text; llm: curated text reworded by the LLM; guardrail: refused/redirected; fallback: no match. */
  source: 'faq' | 'llm' | 'guardrail' | 'fallback';
  intent: Intent;
  /** The FAQ entry the reply is based on (rate it via /chatbot/feedback). */
  faqId: string | null;
  related: { id: string; title: string }[];
  links: { label: string; href: string }[];
  suggestions: string[];
  disclaimer: string;
};

export function startersFor(role: UserRole | null): string[] {
  return [...STARTER_QUESTIONS[role ?? 'public']];
}

export class ChatbotService {
  constructor(
    private readonly logger: Logger,
    private readonly writer: AnswerWriter | null = null
  ) {}

  get llmEnabled(): boolean {
    return this.writer !== null;
  }

  async answer(rawMessage: string, role: UserRole | null): Promise<ChatReply> {
    const message = normaliseMessage(rawMessage);
    const intent = classify(message);
    const base = { intent, related: [], links: [], disclaimer: DISCLAIMER };

    if (intent !== 'faq') {
      this.log(intent, null, 'guardrail', message);
      return { ...base, reply: REDIRECTS[intent], source: 'guardrail', faqId: null, suggestions: startersFor(role) };
    }

    const matches = search(message, role).filter((m) => m.score >= MIN_SCORE);
    const top = matches[0];
    if (!top) {
      this.log(intent, null, 'fallback', message);
      return { ...base, reply: FALLBACK_ANSWER, source: 'fallback', faqId: null, suggestions: startersFor(role) };
    }

    const entries: FaqEntry[] = matches.map((m) => m.entry);
    let reply = top.entry.answer;
    let source: ChatReply['source'] = 'faq';
    if (this.writer) {
      // Only the redacted question and FAQ text leave the server.
      const written = await this.writer.write(redact(message), entries);
      if (written && checkLlmOutput(written)) {
        reply = written;
        source = 'llm';
      } else if (written) {
        this.logger.warn({ faqId: top.entry.id }, 'chatbot LLM output failed the safety check; using FAQ text');
      }
    }

    const related = entries.slice(1).map((e) => ({ id: e.id, title: e.title }));
    const suggestions = related.length
      ? related.map((r) => r.title)
      : startersFor(role).filter((q) => q !== top.entry.title);
    this.log(intent, top.entry.id, source, message);
    return {
      ...base,
      reply,
      source,
      faqId: top.entry.id,
      related,
      links: [...(top.entry.links ?? [])],
      suggestions,
    };
  }

  /** Logs the outcome only: the question itself is never logged. */
  private log(intent: Intent, faqId: string | null, source: string, message: string): void {
    this.logger.info({ intent, faqId, source, length: message.length }, 'chatbot answer');
  }
}
