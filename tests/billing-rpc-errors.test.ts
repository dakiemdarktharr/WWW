import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Wallet } from 'ethers';
import { buildApp } from '../server/app.ts';
import { createCloudIdentity } from '../server/cloud-auth.ts';
import { Workspace } from '../server/service.ts';
import { Store } from '../server/store.ts';

test('a failing RPC never sends its address or key to a signed-in user', async (t) => {
  const rpc = http.createServer((request, response) => {
    request.resume();
    response.writeHead(503).end('down');
  });
  rpc.listen(0, '127.0.0.1');
  await once(rpc, 'listening');
  const settings = {
    KIVUNO_BILLING_MODE: 'sponsored-demo',
    KIVUNO_FUJI_RECEIPT_KEY: Wallet.createRandom().privateKey,
    KIVUNO_FUJI_RPC_URL: `http://127.0.0.1:${(rpc.address() as AddressInfo).port}/v2/test-rpc-key`,
    KIVUNO_FUJI_USDC_ADDRESS: `0x${'1'.repeat(40)}`,
    KIVUNO_FUJI_TREASURY_ADDRESS: `0x${'2'.repeat(40)}`,
    KIVUNO_FUJI_SPONSORED_CONTRACT: `0x${'3'.repeat(40)}`,
  };
  const before = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
  Object.assign(process.env, settings);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kivuno-rpc-errors-'));
  const store = new Store(path.join(directory, 'workspace.db'));
  const origin = 'https://relay.example';
  const gatewaySecret = randomBytes(32).toString('hex');
  const auth = await createCloudIdentity({
    directory,
    origin,
    secret: randomBytes(32).toString('hex'),
    bootstrapPassword: randomBytes(24).toString('hex'),
  });
  const app = await buildApp(new Workspace(store, directory, directory), {
    cloud: { origin, gatewaySecret, auth },
  });
  t.after(async () => {
    await app.close();
    store.close();
    rpc.closeAllConnections();
    rpc.close();
    for (const [name, value] of Object.entries(before))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  const cookies = (value: string | string[] | undefined) =>
    [value || []]
      .flat()
      .map((cookie) => cookie.split(';')[0])
      .join('; ');
  const headers = {
    origin,
    'x-relay-gateway': gatewaySecret,
    'content-type': 'application/json',
  };
  const signup = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers,
    payload: {
      name: 'Member',
      email: 'member@example.test',
      password: randomBytes(24).toString('hex'),
    },
  });
  assert.equal(signup.statusCode, 200, signup.body);
  const cookie = cookies(signup.headers['set-cookie']);
  const session = await app.inject({ url: '/api/session', headers: { ...headers, cookie } });
  const id = signup.json().user.id;
  store.put('billingWallet', { id, ownerId: id, address: Wallet.createRandom().address });
  const order = await app.inject({
    method: 'POST',
    url: '/api/billing/demo/order',
    headers: {
      ...headers,
      cookie: `${cookie}; ${cookies(session.headers['set-cookie'])}`,
      'x-relay-token': session.json().token,
    },
    payload: { plan: 'plus' },
  });
  assert.equal(order.statusCode, 503, order.body);
  assert.doesNotMatch(order.body, /test-rpc-key|127\.0\.0\.1/);
});
