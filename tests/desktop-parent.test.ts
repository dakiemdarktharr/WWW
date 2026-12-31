import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { acquireCoordinatorLock } from '../server/coordinator-lock.ts';

// The desktop app starts both processes with an IPC channel. A force quit closes the channel
// without a goodbye, and on macOS and Linux it leaves the children alive.
async function orphan(
  script: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  ready: () => Promise<boolean> | boolean,
) {
  const child = spawn(process.execPath, ['--import', 'tsx', script, ...args], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    env: { ...process.env, ...env },
  });
  let stderr = '';
  child.stderr!.on('data', (chunk) => (stderr += chunk));
  const exited = once(child, 'exit');
  try {
    const deadline = Date.now() + 60_000;
    while (!(await ready())) {
      assert.equal(child.exitCode, null, stderr);
      assert.ok(Date.now() < deadline, `${script} did not start. ${stderr}`);
      await wait(100);
    }
    child.disconnect();
    const result = await Promise.race([exited, wait(20_000, null)]);
    assert.ok(result, `${script} kept running without its desktop app.`);
  } finally {
    // Stop it before the test removes the folder that it still has open.
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
  }
}
async function temporary(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kivuno-parent-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return directory;
}

test('the workspace server stops and frees its lock when the desktop app dies', async (t) => {
  const directory = await temporary(t);
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await orphan(
    'server/index.ts',
    [],
    { RELAY_DATA_DIR: directory, RELAY_PORT: String(port), RELAY_DEPLOYMENT: '' },
    () =>
      fetch(`http://127.0.0.1:${port}/api/session`).then(
        (response) => response.ok,
        () => false,
      ),
  );
  const lock = await acquireCoordinatorLock(directory);
  await lock.release();
});

test('a paired machine stops taking work when the desktop app dies', async (t) => {
  const directory = await temporary(t);
  const config = path.join(directory, 'config.json');
  await writeFile(
    config,
    JSON.stringify({
      origin: 'https://127.0.0.1:9',
      token: randomBytes(32).toString('hex'),
      id: randomUUID(),
      dataDir: path.join(directory, 'data'),
      slots: 1,
      maxLoad: 1,
      minFreeMB: 1,
      executionGrant: {
        id: randomUUID(),
        projectId: randomUUID(),
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        fullAccess: false,
      },
    }),
  );
  const marker = path.join(directory, 'data', 'runner-active.json');
  await orphan('server/runner-agent.ts', [config], {}, async () => {
    if (!existsSync(marker)) return false;
    // The marker is written just before the machine starts listening to its parent.
    await wait(1_500);
    return true;
  });
  assert.equal(existsSync(marker), false, 'The next start needs no manual recovery.');
});
