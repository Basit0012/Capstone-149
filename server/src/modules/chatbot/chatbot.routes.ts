import { Router } from 'express';
import { z } from 'zod';
import type { ChatbotFeedbackRepository } from '../../deps.js';
import { parse, viewerOf } from '../../lib/validate.js';
import { rateLimiters } from '../../middleware/rate-limit.js';
import { ChatbotService, startersFor } from './chatbot.service.js';
import { FAQ_BY_ID } from './knowledge.js';
import { MAX_MESSAGE_LENGTH } from './safety.js';

const messageSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1, 'Type a question')
      .max(MAX_MESSAGE_LENGTH, `Questions can be at most ${MAX_MESSAGE_LENGTH} characters`),
  })
  .strict();

const feedbackSchema = z
  .object({
    category: z.enum(['helpful', 'not_helpful', 'wrong', 'other']),
    comment: z.string().trim().max(1000).default(''),
    faqId: z
      .string()
      .refine((id) => FAQ_BY_ID.has(id), 'Unknown FAQ entry')
      .nullable()
      .default(null),
  })
  .strict();

/**
 * FAQ assistant. Open to everyone; when a valid bearer token is sent the
 * answers and suggestions are tailored to the caller's role. Nothing about
 * the caller's records is ever read or sent anywhere.
 */
export function chatbotRouter(service: ChatbotService, feedback: ChatbotFeedbackRepository): Router {
  const router = Router();

  router.get('/suggestions', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ data: { suggestions: startersFor(req.auth?.role ?? null), llm: service.llmEnabled } });
  });

  router.post('/message', rateLimiters.chatbot(), async (req, res) => {
    const { message } = parse(messageSchema, req.body ?? {});
    const reply = await service.answer(message, req.auth?.role ?? null);
    res.set('Cache-Control', 'no-store');
    res.json({ data: reply });
  });

  router.post('/feedback', rateLimiters.chatbotFeedback(), async (req, res) => {
    const input = parse(feedbackSchema, req.body ?? {});
    const id = await feedback.record(req.auth?.userId ?? null, {
      category: input.category,
      feedback: input.comment,
      faqId: input.faqId,
    });
    res.status(201).json({ data: { id } });
  });

  return router;
}

const adminQuery = z
  .object({
    days: z.coerce.number().int().min(1).max(365).default(30),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

/** Admin view of chatbot ratings, to find answers that need work. */
export function chatbotFeedbackAdminRouter(feedback: ChatbotFeedbackRepository): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    const q = parse(adminQuery, req.query);
    const viewer = viewerOf(req);
    const [summary, recent] = await Promise.all([
      feedback.summary(viewer.userId, q.days),
      feedback.recent(viewer.userId, q.limit),
    ]);
    const withTitles = summary.map((s) => ({ ...s, title: s.faqId ? (FAQ_BY_ID.get(s.faqId)?.title ?? null) : null }));
    res.json({ data: { days: q.days, summary: withTitles, recent } });
  });
  return router;
}
