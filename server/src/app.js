import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config/env.js';
import { apiRateLimiter, createVerifyRateLimiter } from './middleware/rateLimiters.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import instrumentRoutes from './routes/instrumentRoutes.js';
import applicationRoutes from './routes/applicationRoutes.js';
import inspectionRoutes from './routes/inspectionRoutes.js';
import certificateRoutes from './routes/certificateRoutes.js';
import verifyRoutes from './routes/verifyRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import chatbotRoutes from './routes/chatbotRoutes.js';

export function createApp({ verifyRateLimitMax = 100 } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  app.use(helmet());
  app.use(
    cors({
      origin: config.clientOrigin,
      exposedHeaders: ['X-Build-Time-Ms'],
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'MetriVerify API' });
  });

  // Public verification endpoint with 100 req / 15 min IP rate limit (Table II)
  app.use('/api/verify', createVerifyRateLimiter({ max: verifyRateLimitMax }), verifyRoutes);

  app.use(express.json({ limit: '10mb' }));
  app.use('/api', apiRateLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/instruments', instrumentRoutes);
  app.use('/api/applications', applicationRoutes);
  app.use('/api/inspections', inspectionRoutes);
  app.use('/api/certificates', certificateRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/chatbot', chatbotRoutes);

  app.use(errorHandler);
  return app;
}
