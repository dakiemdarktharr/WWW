import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { privateDirectory } from '../server/security.ts';

test(
  'private directories use Windows permissions even with Git Bash first on PATH',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'kivuno-permissions-'));
    const gitExec = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
    const previous = process.env.PATH!;
    t.after(async () => {
      process.env.PATH = previous;
      await rm(directory, { recursive: true, force: true });
    });
    process.env.PATH = path.resolve(gitExec, '../../../usr/bin');
    await privateDirectory(directory);
  },
);
