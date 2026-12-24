import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createCloudIdentity } from '../server/cloud-auth.ts';
import { Store } from '../server/store.ts';
import { Workspace } from '../server/service.ts';
import { buildApp } from '../server/app.ts';
import { clientNetwork } from '../server/security.ts';
import type { AccountMail, AccountMailSender } from '../server/account-mail.ts';

const origin = 'https://kivuno.example';
const password = 'Original-password-29!';
const cookie = (response: { headers: Record<string, unknown> }) => {
  const value = response.headers['set-cookie'];
  return (Array.isArray(value) ? value : [value])
    .filter(Boolean)
    .map((item) => String(item).split(';')[0])
    .join('; ');
};

async function fixture(sendMail?: AccountMailSender) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kivuno-trust-'));
  const gatewaySecret = randomBytes(32).toString('hex');
  const secrets = {
    secret: randomBytes(32).toString('hex'),
    bootstrapPassword: randomBytes(24).toString('hex'),
  };
  const store = new Store(path.join(directory, 'workspace.db'));
  const open = async () => {
    const identity = await createCloudIdentity({ directory, origin, ...secrets, sendMail });
    const app = await buildApp(new Workspace(store, directory, directory), {
      cloud: { origin, gatewaySecret, auth: identity },
    });
    return { identity, app };
  };
  let current = await open();
  const request = (
    url: string,
    body: unknown = {},
    headers: Record<string, string> = {},
    method: 'GET' | 'POST' = 'POST',
  ) =>
    current.app.inject({
      method,
      url,
      headers: {
        origin,
        'x-relay-gateway': gatewaySecret,
        'content-type': 'application/json',
        ...headers,
      },
      ...(method === 'POST' ? { payload: JSON.stringify(body) } : {}),
    });
  const signup = (email: string, ip?: string, secretWord = password) =>
    request(
      '/api/auth/sign-up/email',
      { name: email.split('@')[0].padEnd(2, '_'), email, password: secretWord },
      ip ? { 'x-relay-client-ip': ip } : {},
    );
  /** A registered account with a browser session and a paired desktop. */
  const pair = async (browserCookie: string) => {
    const session = await request('/api/session', {}, { cookie: browserCookie }, 'GET');
    const browser = {
      cookie: `${browserCookie}; ${cookie(session)}`,
      'x-relay-token': session.json().token,
    };
    const verifier = randomBytes(32).toString('base64url');
    const grant = await request('/api/desktop/authorize', {
      name: 'Computer',
      challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    assert.equal(grant.statusCode, 200, grant.body);
    const approval = await request(
      '/api/desktop/approve',
      { userCode: grant.json().userCode },
      browser,
    );
    assert.equal(approval.statusCode, 200, approval.body);
    const token = await request('/api/desktop/token', {
      verifier,
      deviceCode: grant.json().deviceCode,
    });
    assert.equal(token.statusCode, 200, token.body);
    const bearer = { authorization: `Bearer ${token.json().accessToken}` };
    return {
      id: token.json().owner.id as string,
      browser,
      bearer,
      group: (input: unknown) => request('/api/desktop/groups', input, bearer),
    };
  };
  const account = async (email: string) => {
    const response = await signup(email);
    assert.equal(response.statusCode, 200, response.body);
    return pair(cookie(response));
  };
  return {
    store,
    request,
    signup,
    pair,
    account,
    identity: () => current.identity,
    async restart() {
      await current.app.close();
      current = await open();
    },
    async close() {
      await current.app.close();
      store.close();
      assert.equal(path.dirname(directory), os.tmpdir());
      assert.match(path.basename(directory), /^kivuno-trust-/);
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test('an account registered with someone else’s address cannot receive their invitation', async () => {
  const f = await fixture();
  try {
    const owner = await f.account('owner@team.test');
    // Registered before the real teammate, with a password only the attacker knows.
    const squatter = await f.account('teammate@team.test');
    const groupId = randomUUID();
    assert.equal(
      (await owner.group({ action: 'create', id: groupId, name: 'Private plans' })).statusCode,
      200,
    );
    const squatted = await owner.group({
      action: 'invite',
      groupId,
      account: 'Teammate@team.test',
    });
    const unknown = await owner.group({ action: 'invite', groupId, account: 'nobody@team.test' });
    assert.equal(squatted.statusCode, 404, squatted.body);
    assert.equal(unknown.statusCode, 404);
    assert.deepEqual(squatted.json(), unknown.json(), 'must not reveal which addresses exist');
    assert.match(squatted.json().error, /room ID/);
    assert.doesNotMatch(squatted.json().error, /Forgot password/, 'no mail sender configured');
    assert.deepEqual((await squatter.group({ action: 'list' })).json().invitations, []);
    assert.equal((await squatter.group({ action: 'accept', groupId })).statusCode, 403);
    assert.equal((await squatter.group({ action: 'read', groupId })).statusCode, 403);

    // The account ID still names exactly the account its holder handed over.
    const friend = await f.account('friend@team.test');
    assert.equal(
      (await owner.group({ action: 'invite', groupId, account: friend.id })).statusCode,
      200,
    );
    assert.equal((await friend.group({ action: 'accept', groupId })).statusCode, 200);
    assert.equal((await friend.group({ action: 'read', groupId })).statusCode, 200);
    // The legacy owner's reserved address cannot be registered, so it still resolves.
    assert.equal((await f.identity().findUser('owner@relay.invalid'))?.id, 'workspace-owner');
  } finally {
    await f.close();
  }
});

test('invitations left pending from before verification need reconfirmation; members keep access', async () => {
  const f = await fixture();
  try {
    const owner = await f.account('owner@team.test');
    const pending = await f.account('pending@team.test');
    const member = await f.account('member@team.test');
    const groupId = randomUUID();
    await owner.group({ action: 'create', id: groupId, name: 'Existing group' });
    // The stored shape written by earlier releases.
    const group = f.store.get<any>('sharedGroup', groupId);
    f.store.put('sharedGroup', {
      ...group,
      people: [
        ...group.people,
        { id: pending.id, name: 'pending', state: 'invited' },
        { id: member.id, name: 'member', state: 'active' },
      ],
    });
    assert.equal((await member.group({ action: 'read', groupId })).statusCode, 200);
    assert.equal((await pending.group({ action: 'list' })).json().invitations.length, 1);
    const refused = await pending.group({ action: 'accept', groupId });
    assert.equal(refused.statusCode, 409, refused.body);
    assert.match(refused.json().error, /room ID/);
    assert.equal((await pending.group({ action: 'read', groupId })).statusCode, 403);

    // The owner naming the account ID again confirms it.
    assert.equal(
      (await owner.group({ action: 'invite', groupId, account: pending.id })).statusCode,
      200,
    );
    assert.equal((await pending.group({ action: 'accept', groupId })).statusCode, 200);
    assert.equal((await pending.group({ action: 'read', groupId })).statusCode, 200);
    assert.equal((await member.group({ action: 'read', groupId })).statusCode, 200);
  } finally {
    await f.close();
  }
});

test('completing a mailed reset verifies the address and locks out whoever registered it first', async () => {
  const mails: AccountMail[] = [];
  const f = await fixture(async (mail) => {
    mails.push(mail);
  });
  try {
    const owner = await f.account('owner@team.test');
    const squatter = await f.account('teammate@team.test');
    const groupId = randomUUID();
    await owner.group({ action: 'create', id: groupId, name: 'Private plans' });
    const invite = { action: 'invite', groupId, account: 'teammate@team.test' };
    const refused = await owner.group(invite);
    assert.equal(refused.statusCode, 404);
    assert.match(refused.json().error, /Forgot password/);
    assert.equal(await f.identity().findUser('teammate@team.test'), null);

    // The real owner of the inbox takes the account back.
    assert.equal(
      (await f.request('/api/auth/request-password-reset', { email: 'teammate@team.test' }))
        .statusCode,
      202,
    );
    await f.identity().flushMail();
    const token = mails[0].text.match(/#token=(\S+)/)![1];
    const newPassword = 'Replacement-password-79!';
    assert.equal(
      (await f.request('/api/auth/reset-password', { token, newPassword })).statusCode,
      200,
    );
    assert.equal((await squatter.group({ action: 'list' })).statusCode, 401);
    assert.equal(
      (await f.request('/api/session', {}, squatter.browser, 'GET')).statusCode,
      401,
      'earlier browser session is revoked',
    );
    assert.equal((await owner.group(invite)).statusCode, 200);
    const signIn = await f.request('/api/auth/sign-in/email', {
      email: 'teammate@team.test',
      password: newPassword,
    });
    assert.equal(signIn.statusCode, 200);
    const real = await f.pair(cookie(signIn));
    assert.equal((await real.group({ action: 'accept', groupId })).statusCode, 200);
  } finally {
    await f.close();
  }
});

test('one client cannot use up registration, including across a coordinator restart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = await fixture();
  try {
    const attacker = '203.0.113.7';
    for (let i = 0; i < 3; i++)
      assert.equal((await f.signup(`flood${i}@spam.test`, attacker)).statusCode, 200);
    const fourth = await f.signup('flood3@spam.test', attacker);
    assert.equal(fourth.statusCode, 429);
    assert.equal(fourth.json().code, 'SIGNUP_RATE_LIMIT');
    // The shared minute window (5) still has room for somebody else.
    assert.equal((await f.signup('person@team.test', '198.51.100.20')).statusCode, 200);

    let created = 3;
    while (created < 10) {
      t.mock.timers.tick(61_000);
      // A refused attempt creates nothing and must not use up the daily allowance.
      assert.equal((await f.signup('flood0@spam.test', attacker)).statusCode, 422);
      assert.equal((await f.signup(`flood${++created + 10}@spam.test`, attacker)).statusCode, 200);
    }
    t.mock.timers.tick(61_000);
    const capped = await f.signup('one-more@spam.test', attacker);
    assert.equal(capped.statusCode, 429);
    assert.equal(capped.json().code, 'SIGNUP_DAILY_LIMIT');
    await f.restart();
    assert.equal(
      (await f.signup('after-restart@spam.test', attacker)).json().code,
      'SIGNUP_DAILY_LIMIT',
    );
    assert.equal((await f.signup('other@team.test', '198.51.100.21')).statusCode, 200);
    t.mock.timers.tick(24 * 60 * 60_000);
    assert.equal((await f.signup('next-day@team.test', attacker)).statusCode, 200);
  } finally {
    await f.close();
  }
});

test('desktop sign-in limits follow the client address from the authenticated gateway', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = await fixture();
  try {
    const authorize = (ip: string, headers: Record<string, string> = {}) =>
      f.request(
        '/api/desktop/authorize',
        { name: 'Computer', challenge: randomBytes(32).toString('base64url') },
        { 'x-relay-client-ip': ip, ...headers },
      );
    for (let i = 0; i < 6; i++) assert.equal((await authorize('203.0.113.7')).statusCode, 200);
    assert.equal((await authorize('203.0.113.7')).statusCode, 429);
    assert.equal((await authorize('198.51.100.20')).statusCode, 200, 'others are unaffected');
    // A caller without the gateway secret cannot choose its own address.
    assert.equal((await authorize('192.0.2.200', { 'x-relay-gateway': 'guess' })).statusCode, 403);
    // Unfinished requests are also capped per client, well below the shared capacity.
    let accepted = 6;
    for (let round = 0; round < 4; round++) {
      t.mock.timers.tick(61_000);
      for (let i = 0; i < 6; i++)
        if ((await authorize('203.0.113.7')).statusCode === 200) accepted++;
    }
    assert.equal(accepted, 20);
    assert.equal((await authorize('198.51.100.20')).statusCode, 200);
    t.mock.timers.tick(11 * 60_000);
    assert.equal((await authorize('203.0.113.7')).statusCode, 200, 'expired requests are freed');
  } finally {
    await f.close();
  }
});

test('rate limits treat one IPv6 /64 as one client', () => {
  assert.equal(clientNetwork('203.0.113.7'), '203.0.113.7');
  assert.equal(clientNetwork('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(clientNetwork('2001:db8:0:1::5'), '2001:db8:0:1::/64');
  assert.equal(clientNetwork('2001:0DB8:0000:0001:ffff:ffff:ffff:ffff'), '2001:db8:0:1::/64');
  assert.equal(clientNetwork('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(clientNetwork('::1'), '0:0:0:0::/64');
  assert.notEqual(clientNetwork('2001:db8:0:2::5'), clientNetwork('2001:db8:0:1::5'));
  for (const value of ['', 'unknown', '203.0.113.7, 10.0.0.1', undefined, ['203.0.113.7']])
    assert.equal(clientNetwork(value), undefined);
});
