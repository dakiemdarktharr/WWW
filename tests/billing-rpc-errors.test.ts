import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { JsonRpcProvider, Wallet } from 'ethers';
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
  const createOrder = () =>
    app.inject({
      method: 'POST',
      url: '/api/billing/demo/order',
      headers: {
        ...headers,
        cookie: `${cookie}; ${cookies(session.headers['set-cookie'])}`,
        'x-relay-token': session.json().token,
      },
      payload: { plan: 'plus' },
    });
  const order = await createOrder();
  assert.equal(order.statusCode, 503, order.body);
  assert.doesNotMatch(order.body, /test-rpc-key|127\.0\.0\.1/);
  for (const method of ['eth_blockNumber', 'eth_call']) {
    for (const [code, message] of [
      ['TIMEOUT', 'request timeout'],
      ['NETWORK_ERROR', 'network changed'],
      ['SERVER_ERROR', 'server response 503'],
      ['ECONNRESET', 'socket hang up'],
      ['ECONNREFUSED', 'connect ECONNREFUSED'],
      ['ETIMEDOUT', 'connect ETIMEDOUT'],
      ['EHOSTUNREACH', 'connect EHOSTUNREACH'],
      ['ENETUNREACH', 'connect ENETUNREACH'],
      ['ENOTFOUND', 'getaddrinfo ENOTFOUND'],
      ['EAI_AGAIN', 'getaddrinfo EAI_AGAIN'],
      ['EPIPE', 'write EPIPE'],
      ['ECONNABORTED', 'connect ECONNABORTED'],
      ['UNKNOWN_ERROR', 'request timeout'],
    ]) {
      await t.test(method + ' ' + code, async (t) => {
        const transport = code.startsWith('E');
        const calls: string[] = [];
        t.mock.method(JsonRpcProvider.prototype, 'send', async (name: string) => {
          calls.push(name);
          if (name === method) {
            if (transport) throw Object.assign(new Error(message), { code });
            throw Object.assign(new Error('RPC failed at http://127.0.0.1/test-rpc-key'), {
              code,
              shortMessage: message,
            });
          }
          return '0x1';
        });
        const result = await createOrder();
        assert.deepEqual(calls, method === 'eth_call' ? ['eth_blockNumber', method] : [method]);
        assert.equal(store.all('sponsoredOrder').length, 0);
        assert.doesNotMatch(result.body, /test-rpc-key|127\.0\.0\.1/);
        const known = code !== 'UNKNOWN_ERROR';
        assert.equal(result.statusCode, known && !transport ? 503 : 500);
        assert.equal(
          result.json().error,
          known ? 'Fuji chưa phản hồi. Hãy thử tạo lại đơn sau ít phút.' : message,
        );
      });
    }
  }
});
