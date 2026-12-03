import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDeployService } = require('../deploy');
const { createServer } = require('../server');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'flex-pdf-deploy-test-'));
}

async function waitFor(fn, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Timed out waiting for condition');
}

async function withServer(deployService, fn) {
  const server = createServer({ deployService });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('deploy endpoints return 404 when secret is not configured', async () => {
  const tmp = makeTempDir();
  const service = createDeployService({ env: { FLEX_DEPLOY_STATE_DIR: tmp } });
  await withServer(service, async (baseUrl) => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });

    const res = await fetch(`${baseUrl}/api/deploy`);
    assert.equal(res.status, 404);

    const page = await fetch(`${baseUrl}/deploy`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Deploy the app/);
  });
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('deploy endpoints enforce secret, strip ANSI logs, and prevent concurrent runs', async () => {
  const tmp = makeTempDir();
  const scriptPath = path.join(tmp, 'mock-deploy.sh');
  const stateDir = path.join(tmp, 'state');
  fs.writeFileSync(
    scriptPath,
    '#!/usr/bin/env bash\nprintf "\\033[1;32m✓ mock deploy start\\033[0m\\n"\nsleep 0.35\necho "done"\n',
    { mode: 0o755 }
  );

  const service = createDeployService({
    env: {
      PATH: process.env.PATH,
      FLEX_DEPLOY_SECRET: 'super-secret-token',
      FLEX_DEPLOY_SCRIPT: scriptPath,
      FLEX_DEPLOY_STATE_DIR: stateDir,
    },
  });

  await withServer(service, async (baseUrl) => {
    // Missing or wrong secret -> 401
    const unauth = await fetch(`${baseUrl}/api/deploy`);
    assert.equal(unauth.status, 401);
    const wrong = await fetch(`${baseUrl}/api/deploy`, {
      headers: { Authorization: 'Bearer wrong' },
    });
    assert.equal(wrong.status, 401);

    // Valid secret -> idle status
    const headers = { Authorization: 'Bearer super-secret-token' };
    const idleRes = await fetch(`${baseUrl}/api/deploy`, { headers });
    assert.equal(idleRes.status, 200);
    const idle = await idleRes.json();
    assert.equal(idle.enabled, true);
    assert.equal(idle.status, 'idle');

    // Start deploy -> 202
    const startRes = await fetch(`${baseUrl}/api/deploy`, { method: 'POST', headers });
    assert.equal(startRes.status, 202);
    const started = await startRes.json();
    assert.equal(started.status, 'running');

    // Concurrent deploy while running -> 409
    const conflict = await fetch(`${baseUrl}/api/deploy`, { method: 'POST', headers });
    assert.equal(conflict.status, 409);

    // Wait for completion -> success with ANSI stripped
    const done = await waitFor(() => {
      const s = service.getStatus();
      return s.status === 'success' ? s : null;
    });
    assert.equal(done.exit_code, 0);
    assert.ok(done.started_at);
    assert.ok(done.finished_at);
    assert.match(done.log, /✓ mock deploy start/);
    assert.doesNotMatch(done.log, /\x1b\[/);
  });

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('deploy reports failed status on non-zero exit code', async () => {
  const tmp = makeTempDir();
  const scriptPath = path.join(tmp, 'fail-deploy.sh');
  const stateDir = path.join(tmp, 'state');
  fs.writeFileSync(
    scriptPath,
    '#!/usr/bin/env bash\necho "boom" >&2\nexit 2\n',
    { mode: 0o755 }
  );

  const service = createDeployService({
    env: {
      PATH: process.env.PATH,
      FLEX_DEPLOY_SECRET: 'secret-123',
      FLEX_DEPLOY_SCRIPT: scriptPath,
      FLEX_DEPLOY_STATE_DIR: stateDir,
    },
  });

  const started = service.start();
  assert.equal(started.ok, true);
  assert.equal(started.statusCode, 202);

  const failed = await waitFor(() => {
    const s = service.getStatus();
    return s.status === 'failed' ? s : null;
  });
  assert.equal(failed.exit_code, 2);
  assert.match(failed.log, /boom/);

  fs.rmSync(tmp, { recursive: true, force: true });
});
