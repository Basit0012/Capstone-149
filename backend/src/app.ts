import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { AppDeps } from './deps.js';
import { authenticate, optionalAuthenticate, requireRole } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { rateLimiters } from './middleware/rate-limit.js';
import { requestId, requestLogger } from './middleware/request-context.js';
import { applicationsRouter } from './modules/applications/applications.routes.js';
import { assignmentsRouter } from './modules/assignments/assignments.routes.js';
import { InspectionService } from './modules/inspections/inspection.service.js';
import { inspectionReferenceRouter, inspectionsRouter } from './modules/inspections/inspections.routes.js';
import { labsRouter } from './modules/labs/labs.routes.js';
import { DecisionService } from './modules/decisions/decision.service.js';
import { decisionsRouter } from './modules/decisions/decisions.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { CertificateService } from './modules/certificates/certificate.service.js';
import { certificatesRouter, issueCertificateRouter } from './modules/certificates/certificates.routes.js';
import { publicVerifyRouter } from './modules/public/verify.routes.js';
import { remindersRouter } from './modules/reminders/reminders.routes.js';
import { jobsRouter } from './modules/jobs/jobs.routes.js';
import { JobRunner } from './jobs/runner.js';
import { ChatbotService } from './modules/chatbot/chatbot.service.js';
import { chatbotFeedbackAdminRouter, chatbotRouter } from './modules/chatbot/chatbot.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { instrumentsRouter } from './modules/instruments/instruments.routes.js';
import { jurisdictionsRouter } from './modules/jurisdictions/jurisdictions.routes.js';
import { meRouter } from './modules/me/me.routes.js';
import { usersRouter } from './modules/users/users.routes.js';

export function createApp(deps: AppDeps): Express {
  const { config, logger } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(requestId);
  app.use(requestLogger(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: config.clientOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy'],
      maxAge: 600,
    })
  );
  app.use(express.json({ limit: '100kb' }));

  const v1 = express.Router();
  v1.use(rateLimiters.api());

  // Public
  v1.use('/health', healthRouter(deps.health));
  const certificateService = new CertificateService(deps.certificates, deps.certificateFiles, deps.applications, config, logger);
  v1.use('/public', publicVerifyRouter(certificateService));

  // Public, tailored to the caller's role when signed in
  const chatbotService = new ChatbotService(logger, deps.answerWriter ?? null);
  v1.use('/chatbot', optionalAuthenticate(deps.tokens, deps.profiles), chatbotRouter(chatbotService, deps.chatbotFeedback));

  // Authenticated
  const requireAuth = authenticate(deps.tokens, deps.profiles);
  v1.use('/me', requireAuth, meRouter(deps.profiles));
  v1.use('/jurisdictions', requireAuth, jurisdictionsRouter(deps.jurisdictions));
  v1.use('/instruments', requireAuth, instrumentsRouter(deps.instruments));
  const inspectionService = new InspectionService(deps.inspections, deps.evidence);
  const decisionService = new DecisionService(deps.applications, deps.labs, inspectionService);
  v1.use(
    '/applications',
    requireAuth,
    applicationsRouter(deps.applications),
    assignmentsRouter(deps.assignments, deps.applications),
    inspectionsRouter(inspectionService),
    decisionsRouter(decisionService, deps.audit, deps.applications),
    issueCertificateRouter(certificateService)
  );
  v1.use('/certificates', requireAuth, certificatesRouter(certificateService));
  v1.use('/lab-assignments', requireAuth, labsRouter(deps.labs));
  v1.use('/reference', requireAuth, inspectionReferenceRouter());
  v1.use('/reminders', requireAuth, remindersRouter(deps.reminders));
  v1.use('/admin/chatbot-feedback', requireAuth, requireRole('admin'), chatbotFeedbackAdminRouter(deps.chatbotFeedback));
  v1.use('/admin/audit-logs', requireAuth, requireRole('admin'), auditRouter(deps.audit));
  const jobRunner = deps.jobRunner ?? new JobRunner(deps.jobs, deps.evidence, logger, config.jobDailyTimeIst);
  v1.use('/admin/jobs', requireAuth, requireRole('admin'), rateLimiters.userAdmin(), jobsRouter(jobRunner));
  v1.use(
    '/admin/users',
    requireAuth,
    requireRole('admin'),
    rateLimiters.userAdmin(),
    usersRouter({
      profiles: deps.profiles,
      users: deps.users,
      jurisdictions: deps.jurisdictions,
      setPasswordUrl: `${config.clientOrigins[0]}/auth/set-password`,
    })
  );

  v1.use(notFoundHandler);
  app.use('/api/v1', v1);
  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}
