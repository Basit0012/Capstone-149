import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ChatbotFeedbackCategory,
  ChatbotFeedbackComment,
  ChatbotFeedbackRepository,
  ChatbotFeedbackSummaryRow,
} from '../../deps.js';
import { fromDatabaseError } from '../../lib/errors.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Chatbot feedback goes through mv_* functions; the table has no browser policies. */
export class SupabaseChatbotFeedbackRepository implements ChatbotFeedbackRepository {
  constructor(private readonly service: SupabaseClient) {}

  async record(
    actorId: string | null,
    input: { category: ChatbotFeedbackCategory; feedback: string; faqId: string | null }
  ): Promise<string> {
    const { data, error } = await this.service.rpc('mv_record_chatbot_feedback', {
      p_actor_id: actorId,
      p_category: input.category,
      p_feedback: input.feedback,
      p_faq_id: input.faqId,
    });
    if (error) throw fromDatabaseError(error);
    return data as string;
  }

  async summary(actorId: string, days: number): Promise<ChatbotFeedbackSummaryRow[]> {
    const { data, error } = await this.service.rpc('mv_chatbot_feedback_summary', { p_actor_id: actorId, p_days: days });
    if (error) throw fromDatabaseError(error);
    return ((data as Row[]) ?? []).map((r) => ({
      faqId: r.faq_id,
      helpful: r.helpful,
      notHelpful: r.not_helpful,
      wrong: r.wrong,
      other: r.other,
      total: r.total,
    }));
  }

  async recent(actorId: string, limit: number): Promise<ChatbotFeedbackComment[]> {
    const { data, error } = await this.service.rpc('mv_chatbot_feedback_recent', { p_actor_id: actorId, p_limit: limit });
    if (error) throw fromDatabaseError(error);
    return ((data as Row[]) ?? []).map((r) => ({
      id: r.id,
      faqId: r.faq_id,
      category: r.category,
      feedback: r.feedback,
      createdAt: r.created_at,
    }));
  }
}
