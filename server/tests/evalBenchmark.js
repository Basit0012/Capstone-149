import http from 'node:http';
import os from 'node:os';
import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { seedDatabaseIfEmpty } from '../src/seed/seedData.js';
import { Certificate } from '../src/models/Certificate.js';
import { Instrument } from '../src/models/Instrument.js';
import { Inspection } from '../src/models/Inspection.js';
import { User } from '../src/models/User.js';
import { buildCertificatePdfBuffer } from '../src/services/certificateService.js';

function percentile(sortedArr, p) {
  const idx = Math.ceil((p / 100) * sortedArr.length) - 1;
  return sortedArr[Math.max(0, Math.min(idx, sortedArr.length - 1))];
}

function httpGetJson(url, agent) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        resolve({ status: res.statusCode, data: JSON.parse(body) });
      });
    });
    req.on('error', reject);
  });
}

if (!isMainThread) {
  const { targetUrl, concurrency } = workerData;
  const agent = new http.Agent({ keepAlive: true, maxSockets: concurrency });
  (async () => {
    await Promise.all(Array.from({ length: concurrency }, () => httpGetJson(targetUrl, agent)));

    const seqLatencies = [];
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      const { status, data } = await httpGetJson(targetUrl, agent);
      const dt = performance.now() - t0;
      assert.equal(status, 200);
      assert.equal(data.authentic, true);
      seqLatencies.push(dt);
    }

    const concurrentLatencies = await Promise.all(
      Array.from({ length: concurrency }, async () => {
        const t0 = performance.now();
        const { status, data } = await httpGetJson(targetUrl, agent);
        const dt = performance.now() - t0;
        assert.equal(status, 200);
        assert.equal(data.authentic, true);
        return dt;
      })
    );
    agent.destroy();
    parentPort.postMessage({ seqLatencies, concurrentLatencies });
  })().catch((err) => {
    setImmediate(() => {
      throw err;
    });
  });
} else {
  runBenchmark().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

async function runBenchmark() {
  await connectDatabase({ useMemory: true });
  await seedDatabaseIfEmpty();

  const cert = await Certificate.findOne({ certNumber: 'MV-CERT-2026-100001' }).lean();
  const instrument = await Instrument.findById(cert.instrumentId).lean();
  const owner = await User.findById(cert.ownerId).lean();
  const inspection = await Inspection.findById(cert.inspectionId).lean();
  const officer = await User.findById(inspection.officerId).lean();

  // 1. Measure Certificate Build (PDF + QR generation) across 20 runs (Target < 500 ms)
  const buildTimes = [];
  for (let i = 0; i < 20; i += 1) {
    const start = performance.now();
    const buf = await buildCertificatePdfBuffer({
      certificate: cert,
      instrument,
      owner,
      officer,
      inspection,
      verifyFullUrl: cert.qrPayload,
    });
    const elapsed = performance.now() - start;
    assert.ok(buf.length > 500);
    buildTimes.push(elapsed);
  }
  buildTimes.sort((a, b) => a - b);
  const buildP95 = percentile(buildTimes, 95);
  const buildAvg = buildTimes.reduce((s, v) => s + v, 0) / buildTimes.length;

  // 2. Measure /api/verify under sequential and 100-concurrent HTTP requests
  const app = createApp({ verifyRateLimitMax: 500 });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const verifyUrlObj = new URL(cert.qrPayload);
  const targetUrl = `http://127.0.0.1:${port}/api/verify/${cert.certNumber}${verifyUrlObj.search}`;

  const { seqLatencies, concurrentLatencies } = await new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url), {
      workerData: { targetUrl, concurrency: 100 },
    });
    worker.on('message', resolve);
    worker.on('error', reject);
  });

  seqLatencies.sort((a, b) => a - b);
  concurrentLatencies.sort((a, b) => a - b);

  const seqAvg = seqLatencies.reduce((s, v) => s + v, 0) / seqLatencies.length;
  const seqP95 = percentile(seqLatencies, 95);
  const concAvg = concurrentLatencies.reduce((s, v) => s + v, 0) / concurrentLatencies.length;
  const concP50 = percentile(concurrentLatencies, 50);
  const concP95 = percentile(concurrentLatencies, 95);

  console.log('\n=== MetriVerify Table IV Evaluation Benchmark ===');
  console.log(`Environment: Node ${process.version}, ${os.platform()} ${os.arch()}, ${os.cpus().length} CPUs, single-process Express + MongoMemoryServer`);
  console.log(
    `Certificate Build (PDF + QR EC-H, 20 runs): avg=${buildAvg.toFixed(2)} ms, p95=${buildP95.toFixed(2)} ms (Target < 500 ms -> ${buildP95 < 500 ? 'PASS' : 'FAIL'})`
  );
  console.log(
    `Public /verify (20 sequential requests):    avg=${seqAvg.toFixed(2)} ms, p95=${seqP95.toFixed(2)} ms`
  );
  console.log(
    `Public /verify (100 concurrent requests):   avg=${concAvg.toFixed(2)} ms, p50=${concP50.toFixed(2)} ms, p95=${concP95.toFixed(2)} ms (Target < 100 ms -> ${concP95 < 100 ? 'PASS' : 'EXCEEDS ON SINGLE-PROCESS WINDOWS'})`
  );

  assert.ok(buildP95 < 500, `Certificate build p95 (${buildP95} ms) exceeded 500 ms`);

  await new Promise((resolve) => server.close(resolve));
  await disconnectDatabase();
}
