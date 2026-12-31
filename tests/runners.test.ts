import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { Store } from '../server/store.ts';
import { Workspace } from '../server/service.ts';
import { MachineAgent } from '../server/runner-agent.ts';
import { MachineExecutor } from '../server/machine-execution.ts';
import { checkRecoveryProtocol } from '../server/machine-check-outbox.ts';
import {
  assertMachineChecks,
  beginMachineCheck,
  inspectMachineChecks,
} from '../server/machine-checks.ts';
import type { RunnerEvent } from '../server/runners.ts';
import { CodexClient } from '../server/codex.ts';
import { git } from '../server/git.ts';
import {
  exportRunnerFiles,
  applyRunnerFiles,
  validateRunnerFiles,
} from '../server/runner-files.ts';
import type { Project } from '../shared/types.ts';

const file = (name: string, value: string) => ({
  path: name,
  data: Buffer.from(value).toString('base64'),
  hash: createHash('sha256').update(value).digest('hex'),
});
async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'relay-machines-'));
  const store = new Store(path.join(root, 'state.db'));
  const host = new Workspace(store, root, root);
  t.after(async () => {
    await host.close();
    store.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  return { root, store, host };
}
test('machine tokens are scoped, hidden from the roster and cannot bypass the coordinator epoch', async (t) => {
  const { host } = await fixture(t);
  const first = host.runners.add('This computer', 'computer'),
    second = host.runners.add('lattice', 'ssh');
  assert.equal(host.runners.authenticate(`Bearer ${first.token}`).id, first.id);
  assert.throws(() => host.runners.authenticate('Bearer invalid'), /authentication/);
  assert.ok(!JSON.stringify(host.runners.list()).includes(first.token));
  assert.ok(!JSON.stringify(host.runners.list()).includes('tokenHash'));
  assert.throws(() => host.runners.assertReady(first.id), /offline/);
  const reset = await host.runners.exchange(second.id, {
    epoch: 'old',
    ready: true,
    busy: false,
    version: 'test',
    events: [],
  });
  assert.equal(reset.reset, true);
  assert.throws(() => host.runners.assertReady(second.id), /offline/);
  await host.runners.exchange(second.id, {
    epoch: host.runners.epoch,
    ready: true,
    busy: true,
    version: 'test',
    events: [],
  });
  const member = host.autonomy.addAccount();
  host.store.updateMember(member.id, { runnerId: second.id });
  assert.throws(() => host.autonomy.reserve('task', member.id), /busy/);
});
test('remote file transfer rejects traversal, out-of-scope edits, stale bases and private paths', async (t) => {
  const { root } = await fixture(t);
  const repo = path.join(root, 'repo');
  await mkdir(repo);
  await git(repo, ['init']);
  await writeFile(path.join(repo, 'safe.txt'), 'base');
  const before = await exportRunnerFiles(repo);
  assert.equal(before.length, 1);
  assert.throws(() => validateRunnerFiles([file('../escape', 'x')]), /path/);
  assert.throws(() => validateRunnerFiles([file('.env', 'x')]), /path/);
  await assert.rejects(
    applyRunnerFiles(repo, before, [file('safe.txt', 'change')], ['other.txt'], () => {}),
    /scope/,
  );
  await writeFile(path.join(repo, 'safe.txt'), 'local edit');
  await assert.rejects(
    applyRunnerFiles(repo, before, [file('safe.txt', 'change')], ['safe.txt'], () => {}),
    /changed/,
  );
  assert.equal(await readFile(path.join(repo, 'safe.txt'), 'utf8'), 'local edit');
});

test('a diagnostic cannot create or satisfy a verification requirement', async (t) => {
  const { root, store } = await fixture(t);
  const project = store.put('project', {
    id: randomUUID(),
    name: 'Local fixture',
    path: root,
    goal: '',
    createdAt: new Date().toISOString(),
  } satisfies Project);
  const task = store.addTask({
    projectId: project.id,
    title: 'Local diagnostic fixture',
    description: '',
    kind: 'code',
    priority: 'medium',
    dependsOn: [],
    scope: ['README.md'],
    acceptance: '',
    status: 'ready',
  });
  beginMachineCheck(
    store,
    task,
    { id: randomUUID(), name: 'Fixture runner' },
    { id: randomUUID(), platform: process.platform, arch: process.arch },
    { command: 'node', args: ['--version'], timeoutMs: 1000 },
    { purpose: 'diagnostic' },
  );
  const report = await inspectMachineChecks(store, task, false);
  assert.equal(report?.attempts[0].purpose, 'diagnostic');
  assert.equal(report?.passed, true);
  assert.equal(await assertMachineChecks(store, task, false), false);
  await assert.rejects(assertMachineChecks(store, task, true), /passing paired-machine check/);
});

for (const shared of ['active', 'ended', 'replaced'] as const) {
  test(`a delayed signed machine result checks its original Shared Groups job when ${shared}`, async (t) => {
    const { host, store, root } = await fixture(t);
    const worktree = path.join(root, 'change');
    await mkdir(worktree);
    await git(worktree, ['init']);
    await writeFile(path.join(worktree, 'check.txt'), 'test input');
    const project = store.put('project', {
      id: randomUUID(),
      name: 'Paired check',
      path: worktree,
      goal: '',
      createdAt: new Date().toISOString(),
    } satisfies Project);
    const task = store.addTask({
      projectId: project.id,
      title: 'Check the changed file',
      description: '',
      kind: 'code',
      priority: 'medium',
      dependsOn: [],
      scope: ['check.txt'],
      acceptance: 'Read the test fixture on the paired machine.',
      status: 'ready',
    });
    const localTask = store.updateTask(task.id, {
      worktree,
      status: 'review',
      sharedSadeJobId: randomUUID(),
    });
    const node = host.runners.add('Paired machine fixture', 'computer', project.id);
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const permission = { id: randomUUID(), projectId: project.id, expiresAt, fullAccess: true };
    const executor = new MachineExecutor(path.join(root, 'runner'), permission);
    try {
      const grant = executor.metadata()!;
      const operation = { grantId: permission.id, projectId: project.id, taskId: task.id };
      await executor.perform(randomUUID(), {
        ...operation,
        operation: 'sync',
        args: { files: await exportRunnerFiles(worktree), before: [] },
      });
      const clientId = randomUUID();
      const recipe = {
        command: 'node',
        args: ['-e', "console.log(require('node:fs').readFileSync('check.txt','utf8'))"],
        timeoutMs: 6000,
      };
      const check = beginMachineCheck(
        store,
        localTask,
        { id: node.id, name: 'Paired machine fixture' },
        grant,
        recipe,
        { delivery: { clientId, expiresAt } },
      );
      const result = await executor.perform(check.id, {
        ...operation,
        operation: 'run',
        checkId: check.id,
        baseCommit: localTask.baseCommit,
        args: recipe,
      });
      assert.ok('evidence' in result);
      assert.equal(result.evidence.code, 0);
      if (shared === 'replaced') store.updateTask(task.id, { sharedSadeJobId: randomUUID() });
      if (shared === 'active') {
        t.mock.method(
          host.sharedSade,
          'assertCheckMachine',
          (jobId: string, runnerId: string, grantId: string) => {
            assert.equal(jobId, localTask.sharedSadeJobId);
            assert.equal(runnerId, node.id);
            assert.equal(grantId, permission.id);
          },
        );
      }

      // The result is recovered from the stored check without the original in-memory RPC.
      const event: RunnerEvent = {
        id: check.id,
        commandId: check.id,
        clientId,
        type: 'result',
        method: checkRecoveryProtocol,
        params: { taskId: task.id },
        result,
      };
      const receipt = await host.runners.exchange(node.id, {
        epoch: host.runners.epoch,
        ready: true,
        busy: false,
        version: checkRecoveryProtocol,
        events: [event],
        execution: grant,
      });
      assert.deepEqual(receipt.ack, [check.id]);
      const checks = await inspectMachineChecks(store, localTask, true);
      if (shared === 'active') {
        assert.equal(checks?.passed, true);
        assert.deepEqual(host.machineCheckManifest(task.id, check.id).evidence, result.evidence);
        return;
      }
      assert.equal(checks?.passed, false);
      assert.equal(checks?.attempts[0].status, 'unconfirmed');
      assert.match(
        checks?.attempts[0].error || '',
        shared === 'replaced' ? /original Shared Groups job/ : /Shared Groups permission ended/,
      );
      assert.throws(() => host.machineCheckManifest(task.id, check.id), /no signed runner result/);
    } finally {
      await executor.stop();
    }
  });
}

class ProtocolPeer extends CodexClient {
  calls: { method: string; params: any }[] = [];
  override async start() {}
  override async stop() {}
  override async request<T = any>(method: string, params: any = {}): Promise<T> {
    this.calls.push({ method, params });
    return (
      method === 'thread/start'
        ? { thread: { id: 'real-thread-shape' }, model: params.model, reasoningEffort: 'high' }
        : { ok: true }
    ) as T;
  }
}
test('outbound RPC materializes an owned workspace, preserves model settings, syncs scoped output and never replays delivery', async (t) => {
  const { host, store, root } = await fixture(t);
  const repo = path.join(root, 'repo');
  await mkdir(repo);
  await git(repo, ['init']);
  await writeFile(path.join(repo, 'README.md'), 'base');
  const project = store.put('project', {
    id: randomUUID(),
    name: 'Test',
    goal: 'Test',
    path: repo,
    createdAt: new Date().toISOString(),
  } satisfies Project);
  const node = host.runners.add('lattice', 'ssh');
  await host.runners.exchange(node.id, {
    epoch: host.runners.epoch,
    ready: true,
    busy: false,
    version: 'test',
    events: [],
  });
  const member = host.autonomy.addAccount();
  store.updateMember(member.id, {
    runnerId: node.id,
    status: 'ready',
    account: { type: 'chatgpt' },
  });
  const task = store.addTask({
    projectId: project.id,
    title: 'Edit',
    kind: 'code',
    scope: ['README.md'],
    description: 'Edit README',
    priority: 'medium',
    dependsOn: [],
    acceptance: 'Verified',
    status: 'ready',
  });
  store.claim(task.id, member.id);
  const peers: ProtocolPeer[] = [];
  const agent = new MachineAgent(
    {
      origin: 'https://example.test',
      token: node.token,
      id: node.id,
      dataDir: path.join(root, 'machine'),
      slots: 1,
      maxLoad: 1000,
      minFreeMB: 0,
    },
    (home, cwd) => {
      const peer = new ProtocolPeer({ home, cwd });
      peers.push(peer);
      return peer;
    },
  );
  agent.epoch = host.runners.epoch;
  const remote = host.runners.create(member.id, task.id);
  async function pulse() {
    const result = await host.runners.exchange(node.id, {
      epoch: agent.epoch,
      ready: true,
      busy: false,
      version: 'test',
      events: agent.batch(),
    });
    await agent.acknowledge(result.ack, result.applied);
    for (const command of result.commands) await agent.execute(command);
    return result;
  }
  const starting = remote.start();
  await pulse();
  await pulse();
  await starting;
  const request = remote.request('thread/start', {
    cwd: repo,
    sandbox: 'workspace-write',
    model: 'catalog-model',
    config: { model_reasoning_effort: 'high' },
  });
  let delivered = await pulse();
  const deadline = Date.now() + 15000;
  while (!delivered.commands.length && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    delivered = await pulse();
  }
  assert.equal(delivered.commands.length, 1);
  assert.equal((await pulse()).commands.length, 0);
  await request;
  const params = peers[0].calls[0].params;
  assert.notEqual(params.cwd, repo);
  assert.equal(params.model, 'catalog-model');
  assert.equal(params.config.model_reasoning_effort, 'high');
  assert.equal(await readFile(path.join(params.cwd, 'README.md'), 'utf8'), 'base');
  await writeFile(path.join(params.cwd, 'README.md'), 'remote result');
  peers[0].emit('notification', 'turn/completed', {
    threadId: 'real-thread-shape',
    turn: { id: 'turn', status: 'completed' },
  });
  while (!agent.events.some((event) => event.method === 'turn/completed') && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 20));
  await pulse();
  assert.equal(await readFile(path.join(repo, 'README.md'), 'utf8'), 'remote result');
  const repeated = delivered.commands[0];
  await agent.execute(repeated);
  assert.equal(peers[0].calls.filter((call) => call.method === 'thread/start').length, 1);
  // A late machine result must not write after ownership is revoked.
  const reset = await host.runners.exchange(node.id, {
    epoch: '',
    ready: true,
    busy: false,
    version: 'test',
    events: [],
  });
  assert.equal(reset.reset, true);
  assert.equal(store.lease(task.id)!.orphaned, 1);
  assert.throws(() => host.runners.assertReady(node.id), /offline/);
  await agent.reset(reset.epoch);
  await host.runners.exchange(node.id, {
    epoch: agent.epoch,
    ready: true,
    busy: false,
    version: 'test',
    events: [],
  });
  assert.equal(
    store.lease(task.id)!.orphaned,
    1,
    'Handshake never releases an uncertain task lease.',
  );
  await assert.rejects(remote.request('turn/start', {}), /stopped/);
  store.release(task.id, store.lease(task.id)!.token);
  await writeFile(path.join(params.cwd, 'README.md'), 'late result');
  peers[0].emit('notification', 'turn/completed', {
    threadId: 'real-thread-shape',
    turn: { id: 'late', status: 'completed' },
  });
  while (!agent.events.some((event) => event.method === 'turn/completed') && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 20));
  await pulse();
  assert.equal(await readFile(path.join(repo, 'README.md'), 'utf8'), 'remote result');
  await agent.reset('');
});

function machineAgent(root: string, factory: (home: string, cwd: string) => CodexClient) {
  const agent = new MachineAgent(
    {
      origin: 'https://example.test',
      token: 'unused',
      id: randomUUID(),
      dataDir: path.join(root, 'machine'),
      slots: 1,
      maxLoad: 1000,
      minFreeMB: 0,
    },
    factory,
  );
  const memberId = randomUUID();
  return {
    agent,
    async run(clientId: string, command: object) {
      const id = randomUUID();
      await agent.execute({ id, clientId, memberId, ...command } as never);
      const event = agent.events.find((event) => event.commandId === id);
      assert.ok(event);
      return event;
    },
  };
}

test('a remote session stops even when its output is too large to send', async (t) => {
  const { root } = await fixture(t);
  const { agent, run } = machineAgent(root, (home, cwd) => new ProtocolPeer({ home, cwd }));
  const clientId = randomUUID(),
    workspace = randomUUID();
  await run(clientId, { action: 'start' });
  const started = await run(clientId, {
    action: 'request',
    method: 'thread/start',
    params: {},
    files: [],
    workspace,
  });
  assert.equal(started.error, undefined);
  const output = path.join(root, 'machine', 'workspaces', workspace, 'large.txt');
  await writeFile(output, 'x'.repeat(600 * 1024));
  const stopped = await run(clientId, { action: 'stop' });
  assert.equal(stopped.error, undefined);
  assert.equal(stopped.files, undefined);
  assert.ok(agent.events.some(({ type, error }) => type === 'error' && /retained/.test(error!)));
  assert.equal((await readFile(output)).length, 600 * 1024);
  // The slot is free again.
  assert.equal((await run(clientId, { action: 'start' })).error, undefined);
  await agent.reset('');
});

test('failed starts do not use up the process slots of a machine', async (t) => {
  const { root } = await fixture(t);
  let healthy = false;
  const { agent, run } = machineAgent(root, (home, cwd) => {
    const peer = new ProtocolPeer({ home, cwd });
    const start = peer.start.bind(peer);
    peer.start = async () => {
      if (!healthy) throw new Error('Codex is not installed.');
      await start();
    };
    return peer;
  });
  const clientId = randomUUID();
  assert.match((await run(clientId, { action: 'start' })).error!, /not installed/);
  healthy = true;
  assert.equal((await run(clientId, { action: 'start' })).error, undefined);
  await agent.reset('');
});

test('a file write keeps its workspace busy until it finishes', async (t) => {
  const { root } = await fixture(t);
  const grant = {
    id: randomUUID(),
    projectId: randomUUID(),
    fullAccess: true,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const executor = new MachineExecutor(path.join(root, 'executor'), grant);
  const taskId = randomUUID();
  const perform = (operation: string, args: object) =>
    executor.perform(randomUUID(), {
      grantId: grant.id,
      projectId: grant.projectId,
      taskId,
      operation,
      args,
    });
  await perform('sync', { files: [] });
  const busy = (executor as unknown as { busy: Map<string, unknown> }).busy;
  let entered = false,
    settled = false;
  const write = perform('write', { path: 'a.txt', content: 'x'.repeat(90_000) }).finally(() => {
    settled = true;
  });
  while (!settled) {
    if (busy.has(taskId)) entered = true;
    else assert.ok(!entered || settled, 'The workspace was free before the write finished.');
    await new Promise((resolve) => setImmediate(resolve));
  }
  await write;
  assert.ok(entered);
  await executor.stop();
});

test('a machine configuration that was never used gives its place to a new one', async (t) => {
  const { host } = await fixture(t);
  const pulse = (id: string) =>
    host.runners.exchange(id, {
      epoch: host.runners.epoch,
      ready: true,
      busy: false,
      version: 'test',
      events: [],
    });
  const ids: string[] = [];
  for (let i = 0; i < 8; i++) ids.push(host.runners.add(`machine-${i}`, 'computer').id);
  for (const id of ids.slice(0, 7)) await pulse(id);
  const added = host.runners.add('new', 'computer');
  assert.deepEqual(
    host.runners
      .list()
      .map((node) => node.id)
      .sort(),
    [...ids.slice(0, 7), added.id].sort(),
  );
  await pulse(added.id);
  assert.throws(() => host.runners.add('one more', 'computer'), /At most eight/);
});
