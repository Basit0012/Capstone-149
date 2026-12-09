import type { AppConfig } from '../../config/env.js';
import type { AppDeps } from '../../deps.js';
import { JobRunner } from '../../jobs/runner.js';
import type { Logger } from '../../lib/logger.js';
import { AnthropicAnswerWriter } from '../../modules/chatbot/llm.js';
import { SupabaseChatbotFeedbackRepository } from './chatbot-repository.js';
import { createServiceClient, createUserClientFactory } from './client.js';
import { SupabaseCertificateRepository } from './certificate-repository.js';
import { SupabaseCertificateStorage } from './certificate-storage.js';
import { SupabaseAuditRepository } from './audit-repository.js';
import { SupabaseEvidenceStorage } from './evidence-storage.js';
import { SupabaseAssignmentRepository, SupabaseInspectionRepository, SupabaseLabRepository } from './inspection-repositories.js';
import { SupabaseJobRepository, SupabaseReminderRepository } from './job-repositories.js';
import {
  SupabaseHealthProbe,
  SupabaseJurisdictionRepository,
  SupabaseProfileRepository,
  SupabaseTokenVerifier,
  SupabaseUserAdminService,
} from './repositories.js';
import { SupabaseApplicationRepository, SupabaseInstrumentRepository } from './workflow-repositories.js';

/** Composition root for the Supabase-backed implementation (API server and CLI jobs). */
export function buildSupabaseDeps(config: AppConfig, logger: Logger): AppDeps & { jobRunner: JobRunner } {
  const db = createServiceClient(config);
  const asUser = createUserClientFactory(config);
  const profiles = new SupabaseProfileRepository(db);
  const evidence = new SupabaseEvidenceStorage(db, logger);
  const jobs = new SupabaseJobRepository(db);

  return {
    config,
    logger,
    tokens: new SupabaseTokenVerifier(db),
    profiles,
    users: new SupabaseUserAdminService(db, profiles, logger),
    jurisdictions: new SupabaseJurisdictionRepository(db),
    health: new SupabaseHealthProbe(db),
    instruments: new SupabaseInstrumentRepository(db, asUser),
    applications: new SupabaseApplicationRepository(db, asUser),
    assignments: new SupabaseAssignmentRepository(db),
    inspections: new SupabaseInspectionRepository(db, asUser),
    labs: new SupabaseLabRepository(db, asUser),
    evidence,
    audit: new SupabaseAuditRepository(db, asUser),
    certificates: new SupabaseCertificateRepository(db, asUser),
    certificateFiles: new SupabaseCertificateStorage(db, logger),
    reminders: new SupabaseReminderRepository(db, asUser),
    jobs,
    chatbotFeedback: new SupabaseChatbotFeedbackRepository(db),
    answerWriter: config.chatbotLlm
      ? new AnthropicAnswerWriter({ apiKey: config.chatbotLlm.apiKey, model: config.chatbotLlm.model }, logger)
      : null,
    jobRunner: new JobRunner(jobs, evidence, logger, config.jobDailyTimeIst),
  };
}
