import { createApp } from './app.js';
import { loadDotEnv, parseConfig } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { buildSupabaseDeps } from './services/supabase/build-deps.js';

function main(): void {
  loadDotEnv();
  let config;
  try {
    config = parseConfig(process.env);
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }

  const logger = createLogger(config.logLevel);
  const deps = buildSupabaseDeps(config, logger);

  const server = createApp(deps).listen(config.port, () => {
    logger.info({ port: config.port, env: config.nodeEnv }, 'MetriVerify API listening');
    if (config.jobsEnabled) deps.jobRunner.start();
    else logger.info('in-process jobs disabled (JOBS_ENABLED=false)');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    deps.jobRunner.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();
