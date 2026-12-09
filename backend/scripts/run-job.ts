/**
 * Runs scheduled jobs once, for deployments that schedule them externally
 * (system cron, a platform scheduler) with JOBS_ENABLED=false on the API.
 *
 *   npm run job -- expiry-sweep
 *   npm run job -- upload-cleanup
 *   npm run job -- all
 *
 * Exits non-zero if any job failed.
 */
import { loadDotEnv, parseConfig } from '../src/config/env.js';
import { JOB_NAMES } from '../src/jobs/runner.js';
import { createLogger } from '../src/lib/logger.js';
import { buildSupabaseDeps } from '../src/services/supabase/build-deps.js';
import type { JobName } from '../src/types/domain.js';

async function main(): Promise<number> {
  loadDotEnv();
  const config = parseConfig(process.env);
  const { jobRunner } = buildSupabaseDeps(config, createLogger(config.logLevel));
  const arg = process.argv[2] ?? 'all';

  if (arg === 'all') {
    const results = await jobRunner.runAll('cli');
    console.log(JSON.stringify(results, null, 2));
    return Object.values(results).some((r) => r && 'error' in r) ? 1 : 0;
  }
  if (!(JOB_NAMES as string[]).includes(arg)) {
    console.error(`Unknown job "${arg}". Use one of: ${JOB_NAMES.join(', ')}, all`);
    return 2;
  }
  console.log(JSON.stringify(await jobRunner.run(arg as JobName, 'cli'), null, 2));
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error((err as Error).message);
    process.exit(1);
  });
