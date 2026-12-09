import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { config } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHED_MONGOD = path.resolve(__dirname, '../../.cache/mongodb/mongod.exe');

let memoryServer = null;

/**
 * Connect to MongoDB, optionally starting an in-memory MongoDB server when
 * USE_IN_MEMORY_DB=true or explicitly requested for tests/local evaluation.
 */
export async function connectDatabase({ useMemory = config.useInMemoryDb } = {}) {
  if (mongoose.connection.readyState === 1) {
    return { uri: mongoose.connection.client.s.url, inMemory: Boolean(memoryServer) };
  }

  let uri = config.mongoUri;
  if (useMemory) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const options = fs.existsSync(CACHED_MONGOD)
      ? { binary: { systemBinary: CACHED_MONGOD } }
      : {};
    memoryServer = await MongoMemoryServer.create(options);
    uri = memoryServer.getUri();
  }

  await mongoose.connect(uri, { maxPoolSize: 100, minPoolSize: 50 });
  return { uri, inMemory: Boolean(memoryServer) };
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
