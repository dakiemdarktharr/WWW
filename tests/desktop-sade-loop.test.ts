import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

type Poll = { active: string[]; grants: unknown[]; projectOrchestration?: true };
const source = await readFile(new URL('../desktop/main.cjs', import.meta.url), 'utf8');
const start = source.indexOf('async function sharedSadeLoop');
const loop = source.slice(start, source.indexOf('\nfunction trusted(', start));
assert.ok(start > 0 && loop.length > 1000);

/** Runs the real desktop loop until every answer is used, and returns what it sent. */
async function polls(statuses: number[], startsJob = true) {
  const sent: Poll[] = [];
  let active: string[] = [];
  const owner = { accessToken: 'test' };
  const context = vm.createContext({
    Date,
    quitting: false,
    identityTransition: false,
    identity: owner,
    bridgeGeneration: 1,
    pendingSharedSadeRevocations: 0,
    sharedSadeConsentVersion: 0,
    backendOrigin: 'http://127.0.0.1:4317',
    desktopSecret: 'test',
    sadeProjectFileRoute: '/files',
    syncSharedSadeRevocations: async () => {},
    pause: async () => {},
    localSharedSade: async ({ action }: { action: string }) =>
      action === 'snapshot'
        ? {
            grants: [{ id: 'grant' }],
            active,
            results: [],
            readUpdates: [],
            waitingForRevisions: [],
            waitingForCapacity: [],
            waitingForMachineChecks: [],
            projectReports: [],
          }
        : {},
    cloudRequest: async (_route: string, body: Poll) => {
      const status = statuses[sent.length];
      sent.push(body);
      if (sent.length === statuses.length) context.quitting = true;
      if (sent.length === 2 && startsJob) active = ['running-project-job'];
      return status === 200
        ? {
            response: { ok: true, status },
            body: { supportsProjectOrchestration: true, active, grants: [] },
          }
        : { response: { ok: false, status }, body: { error: 'Try again later.' } };
    },
  });
  vm.runInContext(`${loop}\nglobalThis.run = sharedSadeLoop;`, context);
  await context.run(1, owner);
  return sent;
}

test('one failed poll keeps running project work connected', async () => {
  for (const status of [503, 429, 408]) {
    // Discovery, a poll that starts the job, the failure, and the poll after it.
    const sent = await polls([200, 200, status, 200]);
    assert.deepEqual([...sent[3].active], ['running-project-job']);
    assert.equal(sent[3].projectOrchestration, true, `after ${status}`);
  }
});

test('a coordinator that rejects a poll is asked for its features again', async () => {
  const sent = await polls([200, 200, 400, 200]);
  assert.equal(sent[3].projectOrchestration, undefined);
});

test('an idle desktop asks for the features again after an outage, before it offers work', async () => {
  const sent = await polls([200, 200, 503, 200, 200], false);
  assert.equal(sent[2].grants.length, 1);
  assert.equal(sent[3].grants.length, 0);
  assert.equal(sent[4].projectOrchestration, true);
});
