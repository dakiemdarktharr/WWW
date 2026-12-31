import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { createCloudIdentity } from '../server/cloud-auth.ts';
import type { Project } from '../shared/types.ts';

// The gateway, the runner and the coordinator are real. Only the Vercel Sandbox is a stub.
type Command = { env: Record<string, string> };
const sandbox = {
  status: 'running',
  origin: '',
  domain: () => sandbox.origin,
  writeFiles: async () => {},
  runCommand: async (_command: Command): Promise<unknown> => assert.fail('No upgrade expected'),
};
Object.assign(globalThis, { testSandbox: sandbox });
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === '@vercel/sandbox'
      ? {
          url: 'data:text/javascript,export const Sandbox={get:async()=>globalThis.testSandbox}',
          shortCircuit: true,
          format: 'module',
        }
      : next(specifier, context),
});
const origin = 'https://relay.example';
for (const name of ['RELAY_GATEWAY_SECRET', 'RELAY_AUTH_SECRET', 'RELAY_OWNER_PASSWORD'])
  process.env[name] = randomBytes(32).toString('hex');
process.env.RELAY_PUBLIC_ORIGIN = origin;
const gatewaySecret = process.env.RELAY_GATEWAY_SECRET!;

const { Store } = await import('../server/store.ts');
const { Workspace } = await import('../server/service.ts');
const { buildApp } = await import('../server/app.ts');
const { cloudRuntimeRevision, forgetCloudRunner, prepareCloudUpgrade } =
  await import('../cloud/runner.ts');
const { default: gateway } = await import('../api/gateway.ts');

const directory = await mkdtemp(path.join(os.tmpdir(), 'kivuno-deploy-'));
const start = process.cwd();
test.after(async () => {
  process.chdir(start);
  await rm(directory, { recursive: true, force: true, maxRetries: 5 });
});
const payload = Buffer.from('test build');
const build = createHash('sha256').update(payload).digest('hex');
await mkdir(path.join(directory, '.cloud'));
await writeFile(path.join(directory, '.cloud', 'revision'), build);
await writeFile(path.join(directory, '.cloud', 'runner.tar.gz'), payload);
process.chdir(directory);

const call = (url: string, method = 'GET', body?: object, extra: Record<string, string> = {}) =>
  new Promise<{ status: number; body: string }>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const response = {
      statusCode: 200,
      headersSent: false,
      destroyed: false,
      setHeader() {},
      flushHeaders() {},
      on() {},
      once() {},
      write: (chunk: Uint8Array) => !!chunks.push(Buffer.from(chunk)),
      writeHead(status: number) {
        response.statusCode = status;
        return response;
      },
      end(chunk?: string) {
        if (chunk) chunks.push(Buffer.from(chunk));
        resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString() });
      },
    };
    const request = {
      url,
      method,
      headers: { host: 'relay.example', origin, 'content-type': 'application/json', ...extra },
      socket: { remoteAddress: '127.0.0.1' },
      body,
    };
    gateway(request as never, response as never).catch(reject);
  });

test('a deploy during hosted work keeps the running coordinator reachable', async (t) => {
  process.env.RELAY_REVISION = 'previous-build';
  const state = path.join(directory, 'state');
  await mkdir(state);
  const store = new Store(path.join(state, 'workspace.db'));
  const owner = { id: 'workspace-owner', name: 'Owner', email: 'owner@example.test' };
  const auth = {
    handler: async () => new Response(),
    currentUser: async () => owner,
    close() {},
  } as unknown as Awaited<ReturnType<typeof createCloudIdentity>>;
  const app = await buildApp(new Workspace(store, state, state), {
    cloud: { origin, gatewaySecret, auth },
  });
  t.after(async () => {
    delete process.env.RELAY_REVISION;
    await app.close();
    store.close();
  });
  sandbox.origin = await app.listen({ host: '127.0.0.1', port: 0 });
  const member = store.addMember({ name: 'Atlas', role: 'engineer' });
  const project = store.put('project', {
    id: randomUUID(),
    name: 'Deploy test',
    path: state,
    goal: '',
    memberIds: [member.id],
    createdAt: new Date().toISOString(),
  } satisfies Project);
  const task = store.addTask({
    projectId: project.id,
    title: 'Running work',
    description: '',
    kind: 'code',
    priority: 'medium',
    scope: ['.'],
    dependsOn: [],
    acceptance: '',
  });
  store.updateTask(task.id, { status: 'running' });

  const internal = {
    'x-relay-gateway': gatewaySecret,
    origin,
    'content-type': 'application/json',
  };
  let upgrades = 0;
  let stopped = 0;
  sandbox.runCommand = async ({ env }) => {
    upgrades++;
    const exitCode = await prepareCloudUpgrade(env.RELAY_REVISION, {
      health: async () =>
        (await fetch(`${sandbox.origin}/api/cloud/health`, { headers: internal })).json(),
      coordinator: () => 4242,
      legacyBusy: () => false,
      drain: async () =>
        (
          await fetch(`${sandbox.origin}/api/cloud/prepare-upgrade`, {
            method: 'POST',
            headers: internal,
            body: '{}',
          })
        ).ok,
      stop: async () => {
        stopped++;
      },
    }).then(
      () => 0,
      () => 1,
    );
    return { wait: async () => ({ exitCode }) };
  };
  const session = await app.inject({ url: '/api/session', headers: internal });
  const browser = {
    cookie: String(session.headers['set-cookie']).split(';')[0],
    'x-relay-token': session.json().token,
  };
  forgetCloudRunner();
  const first = await call('/api/state', 'GET', undefined, browser);
  assert.equal(first.status, 200, first.body);
  assert.equal(JSON.parse(first.body).tasks[0].status, 'running');
  forgetCloudRunner();
  const stop = await call(`/api/tasks/${task.id}/stop`, 'POST', {}, browser);
  assert.notEqual(stop.status, 503, stop.body);
  assert.equal(upgrades, 1, 'A refused upgrade is not offered again on every request.');
  assert.equal(stopped, 0, 'Running work is never killed.');
});

test('paired machines are told the workspace sleeps only when it does', async (t) => {
  const revision = cloudRuntimeRevision(build);
  let health: 'current' | 'previous' | 'failing' = 'current';
  const coordinator = createServer((request, response) => {
    if (request.url !== '/api/cloud/health') response.end('{"commands":[]}');
    else if (health === 'failing') response.writeHead(500).end();
    else response.end(JSON.stringify({ revision: health === 'current' ? revision : 'previous' }));
  });
  coordinator.listen(0, '127.0.0.1');
  await once(coordinator, 'listening');
  t.after(() => {
    coordinator.closeAllConnections();
    coordinator.close();
  });
  sandbox.origin = `http://127.0.0.1:${(coordinator.address() as AddressInfo).port}`;
  const exchange = async () => {
    forgetCloudRunner();
    const machine = { authorization: 'Bearer machine' };
    return (await call('/api/runner/exchange', 'POST', {}, machine)).status;
  };
  assert.equal(await exchange(), 200);
  health = 'previous';
  assert.equal(await exchange(), 200, 'The previous build still serves its machines.');
  health = 'failing';
  assert.equal(await exchange(), 503, 'A failed health check is an outage, not sleep.');
  sandbox.status = 'stopped';
  assert.equal(await exchange(), 204);
});
