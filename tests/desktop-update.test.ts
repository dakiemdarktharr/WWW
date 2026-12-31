import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';

const require = createRequire(import.meta.url);
const { previousUpdateFailed } = require('../desktop/windows-update.cjs');
const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );
async function folder(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kivuno-update-test-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  return root;
}

test('a failed update is no longer reported once the newest version runs', async (t) => {
  const file = path.join(await folder(t), 'failed');
  assert.equal(await previousUpdateFailed(file, true), false);
  await writeFile(file, 'failed');
  assert.equal(await previousUpdateFailed(file, true), true);
  assert.equal(await previousUpdateFailed(file, false), false);
  assert.equal(await exists(file), false);
});

test(
  'closing the app before it approves a Windows update cancels it without a failure or a restart',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const root = await folder(t);
    const script = await readFile(
      new URL('../desktop/windows-update-helper.ps1', import.meta.url),
      'utf8',
    );
    const closed = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
    await once(closed, 'exit');
    const run = async (name: string, approved: boolean) => {
      const install = path.join(root, name),
        staging = path.join(root, `${name}-staging`),
        failure = path.join(root, `${name}-failed`),
        restarted = path.join(root, `${name}-restarted`);
      await mkdir(install);
      await mkdir(staging);
      const app = path.join(install, 'Kivuno.cmd');
      await writeFile(app, `@echo restarted> "${restarted}"\r\n`);
      await writeFile(path.join(staging, 'Kivuno-Setup.exe'), 'not an installer');
      if (approved) await writeFile(path.join(staging, 'commit'), 'go');
      await promisify(execFile)(
        path.join(process.env.SystemRoot!, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
        [
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          Buffer.from(script, 'utf16le').toString('base64'),
        ],
        {
          windowsHide: true,
          env: {
            ...process.env,
            KIVUNO_UPDATE_FILE: path.join(staging, 'Kivuno-Setup.exe'),
            KIVUNO_UPDATE_APP: app,
            KIVUNO_UPDATE_FAILURE: failure,
            KIVUNO_UPDATE_PROFILE: '',
            KIVUNO_UPDATE_READY: path.join(staging, 'ready'),
            KIVUNO_UPDATE_VERSION: '9.9.9',
            KIVUNO_UPDATE_SHA: 'wrong',
            KIVUNO_UPDATE_LIVE: '1',
            KIVUNO_UPDATE_PID: String(closed.pid),
          },
        },
      );
      const deadline = Date.now() + (approved ? 15_000 : 1_500);
      while (Date.now() < deadline && !(await exists(restarted)))
        await new Promise((resolve) => setTimeout(resolve, 100));
      return { failed: await exists(failure), restarted: await exists(restarted) };
    };
    assert.deepEqual(await run('cancelled', false), { failed: false, restarted: false });
    assert.deepEqual(await run('approved', true), { failed: true, restarted: true });
  },
);
