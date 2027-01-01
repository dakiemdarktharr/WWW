// The identity coordinator goes away and comes back while a visitor uses the website.
// Real portal build, real sign-in, entitlement and desktop pairing code over a temporary
// store. No production service, wallet funding, payment or provider login.
import assert from 'node:assert/strict';
import { chromium, expect, type Page } from '@playwright/test';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { Store } from '../server/store.ts';
import { Workspace } from '../server/service.ts';
import { buildApp } from '../server/app.ts';
import { createCloudIdentity } from '../server/cloud-auth.ts';

const root = await mkdtemp(path.join(os.tmpdir(), 'relay-outage-browser-'));
const data = path.join(root, 'state');
await mkdir(data);
await mkdir('.local', { recursive: true });
const store = new Store(path.join(data, 'workspace.db'));
const workspace = new Workspace(store, data, root);
const origin = 'https://relay.example';
const gatewaySecret = randomBytes(32).toString('hex');
const auth = await createCloudIdentity({
  directory: data,
  origin,
  secret: randomBytes(32).toString('hex'),
  bootstrapPassword: randomBytes(24).toString('hex'),
});
const app = await buildApp(workspace, { cloud: { origin, gatewaySecret, auth } });
const internal = { 'x-relay-gateway': gatewaySecret, origin, 'content-type': 'application/json' };
const mime: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
// What the gateway answers when it cannot reach the coordinator, a page from the platform
// in front of it, and no answer at all.
const kinds = ['gateway', 'html', 'offline'] as const;
type Outage = (typeof kinds)[number];
const everything = /^\/api\/(?!desktop\/release$)/;

const verifier = randomBytes(32).toString('base64url');
async function pairing() {
  const started = await app.inject({
    method: 'POST',
    url: '/api/desktop/authorize',
    headers: internal,
    payload: {
      challenge: createHash('sha256').update(verifier).digest('base64url'),
      name: 'Outage test desktop',
    },
  });
  assert.equal(started.statusCode, 200, started.body);
  return started.json() as { userCode: string; deviceCode: string };
}
const exchange = (deviceCode: string) =>
  app.inject({
    method: 'POST',
    url: '/api/desktop/token',
    headers: internal,
    payload: { deviceCode, verifier },
  });

// The page has a fallback without WebGL. Software rendering would starve the parallel visitors.
const browser = await chromium.launch({ args: ['--disable-3d-apis'] });
const errors: string[] = [];
const checks: string[] = [];
let clients = 0;
let signUps = 0;
async function visitor() {
  let outage: { kind: Outage; paths: RegExp } | null = null;
  const context = await browser.newContext({
    viewport: { width: 1100, height: 900 },
    reducedMotion: 'reduce',
  });
  context.setDefaultTimeout(15000);
  const clientIp = `192.0.2.${++clients}`;
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (outage?.paths.test(url.pathname)) {
      if (outage.kind === 'offline') return route.abort('connectionfailed');
      if (outage.kind === 'html')
        return route.fulfill({
          status: 503,
          contentType: 'text/html',
          body: '<h1>Service Unavailable</h1>',
        });
      return route.fulfill({
        status: 503,
        json: { error: 'Cloud runner đang khởi động.', code: 'CLOUD_UNAVAILABLE' },
      });
    }
    if (url.pathname === '/api/desktop/release')
      return route.fulfill({
        json: { version: '0.9.21', available: false, platform: 'win32-x64', signed: false },
      });
    if (url.pathname === '/api/auth/sign-up/email') signUps++;
    if (url.pathname.startsWith('/api/')) {
      const answer = await app.inject({
        method: request.method() as 'GET' | 'POST',
        url: url.pathname + url.search,
        headers: {
          ...(await request.allHeaders()),
          'x-relay-gateway': gatewaySecret,
          'x-relay-client-ip': clientIp,
        },
        ...(request.postData() ? { payload: request.postData()! } : {}),
      });
      return route.fulfill({
        status: answer.statusCode,
        body: answer.body,
        headers: Object.fromEntries(
          Object.entries(answer.headers)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, Array.isArray(value) ? value.join('\n') : String(value)]),
        ),
      });
    }
    // The page has its own fallback for the 3D title, which this test does not need.
    if (url.pathname.endsWith('.glb')) return route.fulfill({ status: 404 });
    const asset = path.extname(url.pathname);
    return route.fulfill({
      body: await readFile(path.join('dist', asset ? url.pathname : 'index.html')),
      contentType: mime[asset] || 'text/html',
    });
  });
  return {
    context,
    page: await context.newPage(),
    fail(kind: Outage, paths = everything) {
      outage = { kind, paths };
    },
    recover() {
      outage = null;
    },
  };
}
const SIGN_IN_DOWN = 'Sign-in is unavailable. Please try again.';
const BILLING_DOWN = 'Sign-in is not available right now. Try again.';
const PLAN_DOWN = 'Your plan could not be loaded. It has not changed. Try again.';
const retry = (page: Page) => page.getByRole('button', { name: 'Try again', exact: true });
const plan = (page: Page) => page.locator('.billing-account-summary strong');

async function signedOut(kind: Outage) {
  const { context, page, fail, recover } = await visitor();
  // The website itself does not depend on the coordinator; signing in does.
  fail(kind);
  await page.goto(`${origin}/?login`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toHaveText(SIGN_IN_DOWN);
  await expect(dialog.locator('input')).toHaveCount(0);
  await expect(page.locator('.kv-hero')).toBeAttached();
  recover();
  await retry(page).click();
  await expect(dialog.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  // An unknown account is neither signed out nor on the free plan.
  fail(kind);
  await page.goto(`${origin}/billing?plan=plus`);
  await expect(page.locator('.billing-outage').getByRole('alert')).toHaveText(BILLING_DOWN);
  await expect(page.locator('.billing-auth')).toHaveCount(0);
  await expect(plan(page)).toHaveCount(0);
  recover();
  await retry(page).click();
  await expect(page.locator('.billing-auth')).toBeVisible();
  await expect(page.locator('.billing-outage')).toHaveCount(0);
  await context.close();
  checks.push(`signed out, ${kind}: named, never shown as signed out, recovers with Retry`);
}

async function member() {
  const { context, page, fail, recover } = await visitor();

  // Creating an account during an outage keeps the form, creates nothing and then works.
  const email = `outage-${randomBytes(5).toString('hex')}@example.com`;
  const password = randomBytes(18).toString('hex');
  await page.goto(`${origin}/?login`);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create account', exact: true }).click();
  await dialog.locator('input[name="name"]').fill('Outage Test');
  await dialog.locator('input[name="email"]').fill(email);
  await dialog.locator('.ka-primary').click();
  await dialog.locator('input[name="password"]').fill(password);
  for (const kind of kinds) {
    fail(kind);
    await dialog.locator('.ka-primary').click();
    await expect(dialog.getByRole('alert')).toHaveText(SIGN_IN_DOWN);
    await expect(dialog.locator('.ka-primary')).toBeEnabled();
    await expect(dialog.locator('input[name="password"]')).toHaveValue(password);
  }
  assert.equal(signUps, 0, 'No sign-up reached the service.');
  // The account is created, then the service goes away before its wallet is prepared.
  fail('gateway', /^\/api\/(session|billing\/)/);
  await dialog.locator('.ka-primary').click();
  await expect(dialog.getByRole('alert')).toHaveText(SIGN_IN_DOWN);
  await expect(dialog.locator('input')).toHaveCount(0);
  recover();
  await retry(page).click();
  await expect(dialog).toHaveCount(0);
  // A second account for this address would have been refused.
  assert.equal(signUps, 1);
  const created = (await page.evaluate(async () => (await fetch('/api/auth/get-session')).json()))
    .user as { id: string; email: string };
  assert.equal(created.email, email);
  checks.push(
    'sign-up: refused in words, the form stays; then one account, also when its wallet step fails',
  );

  // Another tab can renew the session while this one still has the old request token.
  const profiles = Array.from({ length: 4 }, (_, i) => ({
    reservationId: 'reservation-' + i,
    profileId: 'profile-' + i,
    deviceId: 'test-device',
    provider: 'codex',
    name: 'Fixture ' + i,
    selected: i < 3,
  }));
  await page.route('**/api/billing/profiles', (route) =>
    route.fulfill({
      json: { tier: 'free', limit: 3, profiles },
    }),
  );
  let attempts = 0;
  const invalidToken = 'Missing or invalid local request token.';
  await page.route('**/api/billing/profiles/select', (route) => {
    attempts++;
    return route.fulfill({ status: 403, json: { error: invalidToken } });
  });
  await page.goto(origin + '/billing');
  await page.getByRole('button', { name: 'Chuyển sang Tiếng Việt' }).click();
  const profile = page.getByRole('checkbox', { name: /Fixture 0/ });
  await expect(profile).toBeChecked();
  await profile.click();
  const profileError = page.locator('.billing-plan-actions').getByRole('alert');
  await expect(profileError).toHaveText('Phiên làm việc đã thay đổi. Tải lại trang rồi thử lại.');
  await expect(profile).toBeChecked();
  await page.getByRole('button', { name: 'Switch to English' }).click();
  await expect(profileError).toHaveText(invalidToken);
  assert.equal(attempts, 1);
  await page.unroute('**/api/billing/profiles');
  await page.unroute('**/api/billing/profiles/select');
  checks.push('Plans: a rejected profile change stays unapplied, localized and never replayed');

  // A trial can be interrupted by a safe update after Plans has loaded.
  await page.goto(origin + '/billing?plan=plus');
  await page.getByRole('button', { name: 'Chuyển sang Tiếng Việt' }).click();
  await page.route(
    '**/api/billing/trial',
    (route) =>
      route.fulfill({
        status: 503,
        json: { error: 'RELAY is finishing a safe update. Retry after it restarts.' },
      }),
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Dùng thử 30 ngày · Plus' }).click();
  await expect(page.locator('.billing-panel').getByRole('alert')).toHaveText(
    'RELAY đang hoàn tất bản cập nhật an toàn. Hãy thử lại sau khi RELAY khởi động lại.',
  );
  await page.getByRole('button', { name: 'Switch to English' }).click();

  // A paid plan (the built-in trial, no payment) stays paid through an outage.
  const trial = await page.evaluate(async () => {
    const { token } = await (await fetch('/api/session')).json();
    const response = await fetch('/api/billing/trial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Relay-Token': token },
      body: JSON.stringify({ plan: 'plus' }),
    });
    return response.status;
  });
  assert.equal(trial, 201);
  await page.goto(`${origin}/billing`);
  await expect(plan(page)).toHaveText(/^Plus/);
  const entitlement = JSON.stringify(store.all('billingTrial'));
  const local = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
  const kept = await local();
  const session = (await context.cookies(origin)).map((cookie) => cookie.value).join();
  for (const kind of kinds) {
    // Sign-in answers, the entitlement does not.
    fail(kind, /^\/api\/billing\//);
    await page.goto(`${origin}/billing?plan=plus`);
    await expect(page.locator('.billing-outage').getByRole('alert')).toHaveText(PLAN_DOWN);
    await expect(plan(page)).toHaveText('Waiting for plan details');
    await expect(page.locator('.billing-panel')).toHaveCount(0);
    if (kind === 'gateway') await page.screenshot({ path: '.local/outage-billing.png' });
    recover();
    await retry(page).click();
    await expect(plan(page)).toHaveText(/^Plus/);
  }
  fail('html', /^\/api\/session$/);
  await page.goto(`${origin}/billing`);
  await expect(page.locator('.billing-outage').getByRole('alert')).toHaveText(PLAN_DOWN);
  recover();
  await retry(page).click();
  await expect(plan(page)).toHaveText(/^Plus/);
  assert.equal(JSON.stringify(store.all('billingTrial')), entitlement);
  assert.equal(await local(), kept, 'The browser keeps its wallet and settings.');
  assert.equal(
    (await context.cookies(origin)).map((cookie) => cookie.value).join(),
    session,
    'The visitor stays signed in.',
  );
  checks.push('entitlement: never shown as Free, never lost; session and local state unchanged');

  // Pairing a desktop: nothing is approved while the service is away.
  const grant = await pairing();
  fail('gateway', /^\/api\/desktop\/request$/);
  await page.goto(`${origin}/?activate=${grant.userCode}`);
  await expect(dialog.getByRole('alert')).toHaveText(SIGN_IN_DOWN);
  await expect(dialog.locator('.ka-primary')).toBeDisabled();
  recover();
  await retry(page).click();
  await expect(dialog.getByText('Outage test desktop', { exact: true })).toBeVisible();
  for (const kind of kinds) {
    fail(kind, /^\/api\/desktop\/approve$/);
    await dialog.locator('.ka-primary').click();
    await expect(dialog.getByRole('alert')).toHaveText(SIGN_IN_DOWN);
  }
  // One question: the desktop may not ask more often than every few seconds.
  assert.equal((await exchange(grant.deviceCode)).statusCode, 202, 'Still waiting for approval.');
  recover();
  await dialog.locator('.ka-primary').click();
  await expect(dialog).toHaveAccessibleName('Connected');
  const token = await exchange(grant.deviceCode);
  assert.equal(token.statusCode, 200, token.body);
  assert.equal(token.json().owner.id, created.id);
  assert.equal((await exchange(grant.deviceCode)).statusCode, 400, 'The grant works once.');
  checks.push('pairing: not approved during the outage, approved once after it');
}

async function noAccount() {
  // A visitor without an account still gets nothing once the service is back.
  const stranger = await visitor();
  const other = await pairing();
  stranger.fail('gateway');
  await stranger.page.goto(`${origin}/?activate=${other.userCode}`);
  await expect(stranger.page.getByRole('dialog').getByRole('alert')).toHaveText(SIGN_IN_DOWN);
  stranger.recover();
  await retry(stranger.page).click();
  await expect(stranger.page.getByRole('dialog').locator('input[name="email"]')).toBeVisible();
  assert.equal((await exchange(other.deviceCode)).statusCode, 202);
  assert.equal(
    await stranger.page.evaluate(async () => (await fetch('/api/billing/summary')).status),
    401,
  );
  checks.push('no account: no plan and no pairing, during or after the outage');
}

try {
  // The visitors are independent, each with its own outage.
  await Promise.all([...kinds.map(signedOut), member(), noAccount()]);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, pageErrors: 0 }, null, 2));
} catch (error) {
  if (errors.length) console.error('Page errors:', errors);
  throw error;
} finally {
  await browser.close();
  await app.close();
  store.close();
  assert.ok(path.basename(root).startsWith('relay-outage-browser-'));
  await rm(root, { recursive: true, force: true });
}
