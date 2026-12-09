import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { seedDatabaseIfEmpty } from './seedData.js';

async function run() {
  await connectDatabase();
  const res = await seedDatabaseIfEmpty();
  console.log('Seed result:', res);
  await disconnectDatabase();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
