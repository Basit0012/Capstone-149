import { config } from './config/env.js';
import { connectDatabase } from './config/db.js';
import { createApp } from './app.js';
import { startExpiryCron } from './services/expiryService.js';
import { seedDatabaseIfEmpty } from './seed/seedData.js';

async function start() {
  const { inMemory } = await connectDatabase();
  if (inMemory) {
    console.log('[DB] Connected to in-memory MongoDB instance');
    await seedDatabaseIfEmpty();
    console.log('[Seed] Populated demo MetriVerify records for evaluation');
  } else {
    console.log('[DB] Connected to MongoDB:', config.mongoUri);
  }

  startExpiryCron();
  console.log('[Cron] Daily expiry sweep scheduled (0 0 * * *)');

  const app = createApp();
  app.listen(config.port, () => {
    console.log(`[Server] MetriVerify API listening on http://localhost:${config.port}`);
  });
}

start().catch((err) => {
  console.error('[Startup] Fatal error:', err);
  process.exit(1);
});
