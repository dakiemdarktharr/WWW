// Production portal and CSP against real public/owner auth and desktop authorization.
// No Codex login, model usage, wallet funding or blockchain transaction.
import assert from 'node:assert/strict';
import { chromium, expect as strictExpect, type BrowserContext } from '@playwright/test';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { Store } from '../server/store.ts';
import { Workspace } from '../server/service.ts';
import { buildApp } from '../server/app.ts';
import { createCloudIdentity } from '../server/cloud-auth.ts';
import { gatewayTarget } from '../api/gateway.ts';

// CI renders the 3D pages in software, which can hold the page up for several seconds.
const expect = strictExpect.configure({ timeout: 20_000 });

const root = await mkdtemp(path.join(os.tmpdir(), 'relay-portal-browser-'));
const data = path.join(root, 'state');
await mkdir(data);
const store = new Store(path.join(data, 'workspace.db'));
const workspace = new Workspace(store, data, root);
const origin = 'https://relay.example';
const password = randomBytes(24).toString('hex');
const memberPassword = randomBytes(24).toString('hex');
const memberEmail = `ari-${randomBytes(5).toString('hex')}@example.com`;
const gatewaySecret = randomBytes(32).toString('hex');
const recoveryInbox: { to: string; html: string; text: string; subject: string }[] = [];
const auth = await createCloudIdentity({
  directory: data,
  origin,
  secret: randomBytes(32).toString('hex'),
  bootstrapPassword: password,
  sendMail: async (message) => {
    recoveryInbox.push(message);
  },
});
const app = await buildApp(workspace, { cloud: { origin, gatewaySecret, auth } });
const errors: string[] = [];
const workspaceCalls: string[] = [];
const apiCalls: string[] = [];
let signupRequests = 0;
let approvalRequests = 0;
const mime: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const config = JSON.parse(await readFile('vercel.json', 'utf8'));
const titleAsset = await readFile('dist/art/kivuno-puffy-title.glb');
assert.equal(titleAsset.toString('ascii', 0, 4), 'glTF');
const titleModel = JSON.parse(
  titleAsset.toString('utf8', 20, 20 + titleAsset.readUInt32LE(12)),
) as {
  asset: { generator: string };
  nodes: { name?: string; mesh?: number }[];
};
assert.match(titleModel.asset.generator, /Blender/);
for (let row = 1; row <= 4; row++) {
  const prefix = `SM_Row_${String(row).padStart(2, '0')}_Letter_`;
  const letters = titleModel.nodes.filter(
    (node) => node.name?.startsWith(prefix) && node.mesh !== undefined,
  );
  assert.equal(letters.length, 6, 'Each Blender row has six real letter meshes.');
  assert.equal(letters.map((node) => node.name!.slice(-1)).join(''), 'KIVUNO');
}
const browser = await chromium.launch({
  ...(process.platform === 'win32' ? { channel: 'chromium', args: ['--use-angle=d3d11'] } : {}),
});
const verifier = randomBytes(32).toString('base64url');
const start = await app.inject({
  method: 'POST',
  url: '/api/desktop/authorize',
  headers: { 'x-relay-gateway': gatewaySecret, origin, 'content-type': 'application/json' },
  payload: {
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    name: 'Browser test desktop',
  },
});
assert.equal(start.statusCode, 200, start.body);
const grant = start.json();
let portalClient = 0;
async function routePortal(context: BrowserContext, available = false, locale?: 'vi') {
  // Separate simulated devices must not share one fallback IP's auth rate budget.
  const clientIp = `192.0.2.${++portalClient}`;
  context.setDefaultTimeout(15000);
  if (locale)
    await context.addInitScript(() => {
      // Blank frames have no storage.
      if (location.origin === 'null') return;
      localStorage.getItem('kivuno-portal-locale') ??
        localStorage.setItem('kivuno-portal-locale', 'vi');
    });
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) apiCalls.push(url.pathname);
    if (url.pathname === '/api/state' || url.pathname === '/api/events')
      workspaceCalls.push(url.pathname);
    if (url.pathname === '/api/auth/sign-up/email') signupRequests++;
    if (url.pathname === '/api/desktop/approve') approvalRequests++;
    if (url.pathname === '/api/desktop/release') {
      // An unpublished release must render honestly, never as a working download.
      await route.fulfill({
        json: {
          version: '0.8.5',
          available,
          platform: 'win32-x64',
          signed: false,
          ...(available ? { url: '/downloads/Kivuno-Setup.exe' } : {}),
          platforms: {
            windows: {
              available,
              ...(available ? { url: '/downloads/Kivuno-Setup.exe', sha256: 'a'.repeat(64) } : {}),
            },
            linux: {
              available,
              ...(available ? { url: '/downloads/Kivuno.AppImage', sha256: 'b'.repeat(64) } : {}),
            },
            macos: {
              available,
              notarized: false,
              ...(available ? { url: '/downloads/Kivuno-macOS-arm64.dmg' } : {}),
            },
          },
        },
      });
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      const headers = await request.allHeaders();
      // Vercel's named catch-all adds path alongside the destination query.
      const rewritten = new URL('/api/gateway', origin);
      rewritten.search = url.search;
      rewritten.searchParams.set('relay_path', url.pathname.slice('/api/'.length));
      rewritten.searchParams.set('path', url.pathname.slice('/api/'.length));
      const target = gatewayTarget(rewritten.href);
      const response = await app.inject({
        method: request.method() as 'GET' | 'POST',
        url: target.pathname + target.search,
        headers: { ...headers, 'x-relay-gateway': gatewaySecret, 'x-relay-client-ip': clientIp },
        ...(request.postData() ? { payload: request.postData()! } : {}),
      });
      if (response.statusCode === 429) console.error('Portal fixture rate limit:', url.pathname);
      await route.fulfill({
        status: response.statusCode,
        body: response.body,
        headers: Object.fromEntries(
          Object.entries(response.headers)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, Array.isArray(value) ? value.join('\n') : String(value)]),
        ),
      });
      return;
    }
    await route.fulfill({
      body: await readFile(
        path.join(
          'dist',
          [
            '/',
            '/billing',
            '/updates',
            '/claude/guide',
            '/claude/privacy',
            '/forgot-password',
            '/reset-password',
          ].includes(url.pathname)
            ? 'index.html'
            : url.pathname,
        ),
      ),
      contentType: mime[path.extname(url.pathname)] || 'text/html',
      headers: Object.fromEntries(
        config.headers[0].headers.map((header: { key: string; value: string }) => [
          header.key,
          header.value,
        ]),
      ),
    });
  });
}
async function exchange(deviceCode: string, proof = verifier) {
  return app.inject({
    method: 'POST',
    url: '/api/desktop/token',
    headers: { 'x-relay-gateway': gatewaySecret, origin, 'content-type': 'application/json' },
    payload: { deviceCode, verifier: proof },
  });
}
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await routePortal(context);
  const page = await context.newPage();
  const cspViolations: string[] = [];
  await page.exposeFunction('recordPortalCspViolation', (directive: string) =>
    cspViolations.push(directive),
  );
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      (
        window as unknown as { recordPortalCspViolation: (value: string) => void }
      ).recordPortalCspViolation(event.violatedDirective);
    });
  });
  const scripts: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().endsWith('.js')) scripts.push(response.text().catch(() => ''));
  });
  // Default language, one headline, and the opening screen that lets go of the page.
  await page.goto(origin);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.kv-loader')).toBeVisible();
  await expect(page.locator('.kv-loader')).toHaveCount(0, { timeout: 20000 });
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveCount(1);
  await expect(heading).toHaveText('Your AI coding agents, working as one team.');
  const bar = page.locator('.kv-nav');
  const pages = page.getByRole('navigation', { name: 'Pages' });
  await expect(pages.getByRole('link')).toHaveText(['How it works', 'Chat', 'Plans', 'Updates']);
  await expect(page.locator('.kv-track')).toHaveAttribute('data-track', 'ready');
  await expect(page.locator('.kv-track canvas')).toBeVisible();
  const loaded = await Promise.all(scripts);
  assert.ok(loaded.length > 3 && loaded.some((source) => source.includes('WebGLRenderer')));
  assert.ok(
    !loaded.some((source) => source.includes('Ethereum Signed Message')),
    'Visitors do not download the wallet library.',
  );

  const title = page.locator('.kp-puffy-title');
  const titleStage = page.locator('.kp-puffy-stage');
  // Leave time for Chromium to paint the final frame on software WebGL runners.
  const expectTitleReturn = expect.configure({ timeout: 10000 });
  await expect(title).toHaveAttribute('data-title-state', 'ready', { timeout: 20000 });
  await expect(titleStage.locator('canvas')).toBeVisible();
  await expect(titleStage).toHaveAttribute('data-rotation', '0.0000,0.0000');
  const titleBox = await titleStage.boundingBox();
  assert.ok(titleBox);
  await page.mouse.move(titleBox.x + titleBox.width * 0.29, titleBox.y + titleBox.height * 0.22);
  await page.mouse.down();
  await expect
    .poll(async () => Number(await titleStage.getAttribute('data-dent')))
    .toBeGreaterThan(0.01);
  await expect(titleStage).toHaveAttribute('data-pressed-letter', /SM_Row_01_Letter_/);
  await expect(titleStage).toHaveAttribute('data-dent-meshes', '1');
  await page.screenshot({ path: '.local/kivuno-title-local-dent.png' });
  await page.mouse.up();
  await expect.poll(async () => Number(await titleStage.getAttribute('data-dent'))).toBe(0);
  await page.mouse.move(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    titleBox.x + titleBox.width / 2 + 110,
    titleBox.y + titleBox.height / 2 + 45,
    { steps: 10 },
  );
  await expect
    .poll(async () =>
      Math.abs(Number((await titleStage.getAttribute('data-rotation'))?.split(',')[1])),
    )
    .toBeGreaterThan(0.15);
  await page.screenshot({ path: '.local/kivuno-title-drag.png' });
  await page.mouse.up();
  await expectTitleReturn(titleStage).toHaveAttribute('data-rotation', '0.0000,0.0000');
  await titleStage.focus();
  await page.keyboard.down('ArrowRight');
  await expect
    .poll(async () => Number((await titleStage.getAttribute('data-rotation'))?.split(',')[1]))
    .toBeGreaterThan(0.05);
  await page.keyboard.up('ArrowRight');
  await expectTitleReturn(titleStage).toHaveAttribute('data-rotation', '0.0000,0.0000');
  await page.keyboard.down('ArrowLeft');
  await expect
    .poll(async () => Number((await titleStage.getAttribute('data-rotation'))?.split(',')[1]))
    .toBeLessThan(-0.05);
  await page.keyboard.press('Home');
  await page.keyboard.up('ArrowLeft');
  await expectTitleReturn(titleStage).toHaveAttribute('data-rotation', '0.0000,0.0000');

  // The big letters are Coiny, whose Vietnamese subset must cover every diacritic.
  await mkdir('.local', { recursive: true });
  await bar.getByRole('button', { name: 'Chuyển sang Tiếng Việt' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  await expect(heading).toHaveText('Các AI lập trình, cùng một đội.');
  await page.evaluate(() => document.fonts.ready);
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const dom = await cdp.send('DOM.getDocument');
  const vietnameseHeading = await cdp.send('DOM.querySelector', {
    nodeId: dom.root.nodeId,
    selector: '#handoff-title',
  });
  const renderedFonts = await cdp.send('CSS.getPlatformFontsForNode', {
    nodeId: vietnameseHeading.nodeId,
  });
  assert.ok(
    renderedFonts.fonts.some((font) => /Coiny/i.test(font.familyName) && font.glyphCount > 0),
    'Vietnamese headings use real Coiny glyphs.',
  );
  assert.ok(
    renderedFonts.fonts.every((font) => /Coiny/i.test(font.familyName) || font.glyphCount === 0),
    'Vietnamese diacritics do not fall back to a different font.',
  );
  await cdp.detach();
  await bar.getByRole('button', { name: 'Switch to English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.screenshot({ path: '.local/kivuno-hero-desktop.png' });

  // The relay: pick a goal, run Ari dry, approve. Everything that happened stays happened.
  const center = (selector: string) =>
    page
      .locator(selector)
      .evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const storyApiCalls = apiCalls.length;
  await pages.getByRole('link', { name: 'How it works' }).click();
  await expect(page.locator('.kv-plan')).toBeInViewport();
  await expect(pages.getByRole('link', { name: 'How it works' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  const goals = page.getByRole('group', { name: 'Pick a sample goal' });
  await goals.getByRole('button', { name: 'A shop checkout' }).click();
  await expect(goals.getByRole('button', { name: 'A shop checkout' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(goals.locator('[aria-pressed="true"]')).toHaveCount(1);
  await page.screenshot({ path: '.local/kivuno-story-plan.png' });
  await center('.kv-lanes');
  await expect(page.locator('.kv-lanes li')).toHaveCount(3);
  await center('.kv-handoff .kv-copy');
  const usage = page.getByRole('slider', { name: /Ari’s usage left/ });
  await usage.focus();
  await page.keyboard.press('End');
  await expect(page.locator('.kv-holder')).not.toContainText('Nova');
  await usage.fill('40');
  await expect(page.locator('.kv-usage b')).toHaveText('40%');
  await expect(page.locator('.kv-holder')).toContainText('Nova');
  await page.screenshot({ path: '.local/kivuno-story-handoff.png' });
  await center('.kv-gate .kv-copy');
  await page.getByRole('button', { name: 'Approve and merge' }).click();
  const merged = page.getByRole('button', { name: 'Approved and merged' });
  await expect(merged).toBeDisabled();
  await page.screenshot({ path: '.local/kivuno-story-gate.png' });
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await center('.kv-gate .kv-copy');
  await expect(merged).toBeDisabled();
  assert.equal(apiCalls.length, storyApiCalls, 'The story never calls real services.');

  // The sample chat.
  await pages.getByRole('link', { name: 'Chat' }).click();
  const chat = page.locator('#chat');
  await expect(chat).toBeInViewport();
  const demoMessages = chat.locator('[data-demo-message]');
  const demoSend = chat.getByRole('button', { name: 'Send demo message' });
  const demoInput = chat.getByRole('textbox', { name: 'Demo message' });
  await expect(demoSend).toBeDisabled();
  await expect(
    chat.locator('[data-demo-message="goal-1"], [data-demo-message="goal-0"]').first(),
    // One cycle takes 21 s, and over twice that where 3D is rendered in software.
  ).toBeVisible({ timeout: 90000 });
  await chat.getByRole('button', { name: 'Pause demo' }).click();
  // On a slow device a scroll event can arrive after a new message made the transcript
  // taller. That is not the visitor scrolling back, so the demo keeps following.
  const demoLog = chat.getByRole('log', { name: 'Demo conversation' });
  const latest = chat.getByRole('button', { name: 'Latest messages' });
  await demoLog.evaluate(async (log) => {
    const content = log.firstElementChild as HTMLElement;
    log.scrollTop -= 20;
    content.style.paddingBottom = '200px';
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    content.style.paddingBottom = '';
  });
  await expect(latest).toHaveCount(0);
  await demoLog.hover();
  await page.mouse.wheel(0, -200);
  await expect(latest).toBeVisible();
  await latest.click();
  await expect(latest).toHaveCount(0);
  const pausedCount = await demoMessages.count();
  await page.waitForTimeout(3300);
  await expect(demoMessages).toHaveCount(pausedCount);
  await demoInput.fill('   ');
  await expect(demoSend).toBeDisabled();
  await demoInput.fill('Check the keyboard states too.');
  await page.keyboard.press('Enter');
  await expect(chat.locator('[data-demo-message="local-1"]')).toContainText(
    'Check the keyboard states too.',
  );
  await expect(chat.locator('[data-demo-message="reply-1"]')).toBeVisible();
  await expect(demoInput).toHaveValue('');
  await expect(demoInput).toBeFocused();
  await expect(chat.getByRole('button', { name: 'Resume demo' })).toBeVisible();
  await bar.getByRole('button', { name: 'Chuyển sang Tiếng Việt' }).click();
  await expect(chat.locator('[data-demo-message="local-1"]')).toContainText(
    'Check the keyboard states too.',
  );
  await expect(chat.getByRole('log', { name: 'Cuộc trò chuyện mô phỏng' })).toBeVisible();
  await bar.getByRole('button', { name: 'Switch to English' }).click();
  await page.screenshot({ path: '.local/kivuno-group-chat-interaction.png' });
  await chat.getByRole('button', { name: 'Resume demo' }).click();
  await expect(chat.getByRole('button', { name: 'Pause demo' })).toBeVisible();
  assert.equal(apiCalls.length, storyApiCalls, 'The scripted chat never calls real services.');

  // Downloads: an unpublished release is never offered as a working link.
  await expect(page.locator('a[href^="/downloads/"]')).toHaveCount(0);
  const downloadOpener = bar.getByRole('button', { name: 'Download', exact: true });
  await downloadOpener.click();
  const downloads = page.getByRole('dialog', { name: 'Download Kivuno' });
  await expect(downloads.locator('.kv-installers button:disabled')).toHaveCount(3);
  await expect(downloads.locator('.kv-installers a')).toHaveCount(0);
  await downloads.locator('summary').click();
  await expect(downloads.getByText(/Windows x64/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(downloads).toHaveCount(0);
  await expect(downloadOpener).toBeFocused();

  // Sign-in keeps the keyboard inside and what was typed when the language changes.
  const loginOpener = bar.getByRole('button', { name: 'Sign in', exact: true });
  await loginOpener.click();
  const keyboardDialog = page.getByRole('dialog', { name: 'Log in', exact: true });
  await keyboardDialog.getByLabel('Email', { exact: true }).fill('language@example.com');
  await expect(page.locator('#root')).toHaveAttribute('inert', '');
  await page.locator('.ka-content').screenshot({ path: '.local/kivuno-auth-desktop.png' });
  await page.getByRole('dialog').getByRole('button', { name: 'Chuyển sang Tiếng Việt' }).click();
  const vietnameseDialog = page.getByRole('dialog', { name: 'Đăng nhập', exact: true });
  await expect(vietnameseDialog.getByLabel('Email', { exact: true })).toHaveValue(
    'language@example.com',
  );
  await vietnameseDialog.getByRole('button', { name: 'Switch to English' }).click();
  await keyboardDialog.getByRole('button', { name: 'Existing workspace owner' }).focus();
  await page.keyboard.press('Tab');
  assert.ok(
    await keyboardDialog.evaluate((dialog) => dialog.contains(document.activeElement)),
    'Tab stays inside the sign-in dialog.',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(loginOpener).toBeFocused();
  await expect(page.locator('#root')).not.toHaveAttribute('inert', '');

  // Dark appearance survives reloads and every page.
  const themeToggle = bar.locator('[data-theme-toggle]');
  await expect(themeToggle).toHaveAttribute('aria-pressed', 'false');
  await themeToggle.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'dark');
  await expect(title).toHaveAttribute('data-title-state', 'ready', { timeout: 20000 });
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: '.local/kivuno-hero-desktop-dark.png' });
  await page.goto(origin + '/art/photo-credits.html');
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'dark');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('A forest of real photographs.');
  await page.goto(origin);

  // Page changes: the balloon covers, swaps and leaves; Back works without it.
  await page.evaluate(() => {
    new MutationObserver((records) => {
      for (const node of records.flatMap((record) => [...record.addedNodes]))
        if (node instanceof Element && node.classList.contains('kv-balloon'))
          document.documentElement.dataset.testBalloon = 'seen';
    }).observe(document.body, { childList: true });
  });
  await pages.getByRole('link', { name: 'Updates' }).click();
  await expect(page).toHaveURL(origin + '/updates');
  await expect(page.locator('html')).toHaveAttribute('data-test-balloon', 'seen');
  await expect(page.locator('.kv-balloon')).toHaveCount(0);
  await expect(heading).toHaveText('Updates');
  await expect(heading).toBeFocused();
  await expect(page.getByText('0.9.21').first()).toBeVisible();
  await pages.getByRole('link', { name: 'Plans' }).click();
  await expect(page).toHaveURL(origin + '/billing');
  await expect(page.locator('.kv-balloon')).toHaveCount(0);
  await expect(page.locator('.plan-banner')).toHaveCount(3);
  await expect(page.locator('.billing-auth')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'dark');
  await page.goBack();
  await expect(page).toHaveURL(origin + '/updates');
  await page.goBack();
  await expect(page).toHaveURL(origin + '/');
  await expect(title).toHaveAttribute('data-title-state', 'ready', { timeout: 20000 });
  await bar.locator('[data-theme-toggle]').click();
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'light');

  // Every width fits, and the footer controls stay reachable and uncovered.
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    for (const selector of [
      '.kv-hero',
      '.kv-plan',
      '.kv-lanes',
      '.kv-handoff',
      '.kv-gate',
      '#chat',
      '#plans',
      '.kv-finale',
    ]) {
      await page.locator(selector).scrollIntoViewIfNeeded();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), {
          message: `${selector} fits ${width}px`,
        })
        .toBe(true);
    }
  }
  await expect
    .poll(() =>
      page
        .locator('img')
        .evaluateAll((images) =>
          images.every(
            (img) =>
              (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
          ),
        ),
    )
    .toBe(true);
  for (const viewport of [
    { width: 1366, height: 720 },
    { width: 768, height: 768 },
    { width: 390, height: 667 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() =>
      scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
    );
    for (const item of await page.locator('.kv-foot a, .kv-foot button').all())
      await expect
        .poll(
          () =>
            item.evaluate((element) => {
              const box = element.getBoundingClientRect();
              const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
              return !!hit && element.contains(hit) && box.x >= -1 && box.right <= innerWidth + 1;
            }),
          { message: `Footer link is uncovered at ${viewport.width}x${viewport.height}` },
        )
        .toBe(true);
    await page.screenshot({
      path: `.local/kivuno-footer-${viewport.width}x${viewport.height}.png`,
    });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() =>
    scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  await expect(page.locator('.kv-finale-art')).toHaveAttribute(
    'src',
    '/art/kivuno-flower-collage.webp',
  );
  const footerGlass = page.locator('.kp-footer-glass');
  await expect(footerGlass).toHaveAttribute('data-glass-state', 'ready', { timeout: 20000 });
  await expect(footerGlass.locator('[data-footer-glass-canvas]')).toBeVisible();
  await expect(footerGlass).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('.kv-foot')).toContainText('NoSleepClub');
  const footerDownload = page.locator('.kv-finale-copy .kv-button');
  await footerDownload.click();
  await expect(downloads).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(footerDownload).toBeFocused();
  await expect(page.locator('.kv-foot a[href="/art/photo-credits.html"]')).toBeVisible();
  const credits = await page.evaluate(async () => {
    const response = await fetch('/art/photo-credits.html');
    return { status: response.status, text: await response.text() };
  });
  assert.equal(credits.status, 200);
  for (const species of [
    'Fritillaria meleagris',
    'Tricyrtis hirta',
    'Passiflora incarnata',
    'Eryngium alpinum',
    'Helleborus foetidus',
  ])
    assert.ok(credits.text.includes(species), `Photo credits include ${species}.`);

  const reduced = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    colorScheme: 'dark',
    hasTouch: true,
  });
  await routePortal(reduced, true, 'vi');
  const accountPage = await reduced.newPage();
  await accountPage.goto(`${origin}/?activate=${grant.userCode}`);
  await expect(accountPage.locator('html')).toHaveAttribute('data-portal-theme', 'dark');
  await accountPage.emulateMedia({ colorScheme: 'light' });
  await expect(accountPage.locator('html')).toHaveAttribute('data-portal-theme', 'light');
  const dialog = accountPage.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await dialog.getByLabel('Tên của bạn').fill('Ari Test');
  await dialog.getByLabel('Email', { exact: true }).fill(memberEmail.toUpperCase());
  await dialog.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await expect(dialog.getByLabel('Mật khẩu', { exact: true })).toBeFocused();
  await dialog.getByLabel('Mật khẩu', { exact: true }).fill('short');
  await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  assert.equal(signupRequests, 0, 'Short passwords must not reach signup.');
  await accountPage.screenshot({ path: '.local/kivuno-auth-mobile-validation.png' });
  await dialog.getByLabel('Mật khẩu', { exact: true }).fill(memberPassword);
  await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await dialog.getByText('Browser test desktop', { exact: true }).waitFor();
  assert.equal(signupRequests, 1);
  assert.equal(approvalRequests, 0, 'Signup must not automatically approve the desktop.');
  assert.equal((await exchange(grant.deviceCode)).statusCode, 202);
  await dialog.getByRole('button', { name: 'Xác nhận kết nối', exact: true }).click();
  await expect(dialog).toHaveAccessibleName('Đã kết nối');
  const memberToken = await exchange(grant.deviceCode);
  assert.equal(memberToken.statusCode, 200, memberToken.body);
  assert.equal(memberToken.json().owner.name, 'Ari Test');
  assert.notEqual(memberToken.json().owner.id, 'workspace-owner');
  assert.match(
    store.get<{ address: string }>('billingWallet', memberToken.json().owner.id).address,
    /^0x[\da-f]{40}$/i,
    'Signup binds a wallet before any billing visit',
  );
  assert.equal(typeof memberToken.json().accessToken, 'string');
  assert.equal((await exchange(grant.deviceCode)).statusCode, 400);
  await dialog.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await dialog.getByLabel('Email', { exact: true }).fill(memberEmail);
  await dialog.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await dialog.getByLabel('Mật khẩu', { exact: true }).fill(memberPassword);
  await dialog.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await dialog.getByText('Ari Test', { exact: true }).waitFor();
  const current = await accountPage.evaluate(async () =>
    (await fetch('/api/auth/get-session')).json(),
  );
  assert.equal(current.user.email, memberEmail);
  assert.equal(current.user.emailVerified, false);
  const signedInHome = await reduced.newPage();
  await signedInHome.goto(origin);
  const accountMenu = signedInHome.locator('.kv-nav');
  await expect(accountMenu.getByRole('button', { name: 'Tài khoản Ari Test' })).toBeVisible();
  await expect(accountMenu.getByRole('button', { name: 'Đăng nhập', exact: true })).toHaveCount(0);
  await signedInHome.reload();
  await expect(signedInHome.getByRole('dialog')).toHaveCount(0);
  await accountMenu.getByRole('button', { name: 'Tài khoản Ari Test' }).click();
  await expect(signedInHome.getByRole('dialog')).toHaveAccessibleName('Tài khoản');
  await expect(signedInHome.getByLabel('Mã từ app desktop')).toHaveCount(0);
  await expect(signedInHome.getByRole('link', { name: 'Gói & thanh toán' })).toHaveAttribute(
    'href',
    '/billing',
  );
  await expect(
    signedInHome.getByRole('dialog').getByText('Ari Test', { exact: true }),
  ).toBeVisible();
  await signedInHome.getByRole('button', { name: 'Đóng tài khoản' }).click();
  await signedInHome.goto(`${origin}/?login`);
  await expect(signedInHome.getByRole('dialog')).toHaveCount(0);
  await expect(signedInHome).toHaveURL(origin + '/');
  await signedInHome.close();
  assert.equal(approvalRequests, 1);
  await dialog.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await dialog.getByRole('button', { name: 'Chủ workspace cũ', exact: true }).click();
  await dialog.getByLabel('Mật khẩu chủ workspace').fill(password);
  await dialog.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const ownerStart = await app.inject({
    method: 'POST',
    url: '/api/desktop/authorize',
    headers: { 'x-relay-gateway': gatewaySecret, origin, 'content-type': 'application/json' },
    payload: {
      challenge: createHash('sha256').update(verifier).digest('base64url'),
      name: 'Owner desktop',
    },
  });
  assert.equal(ownerStart.statusCode, 200, ownerStart.body);
  const ownerGrant = ownerStart.json();
  await dialog
    .getByLabel('Mã từ app desktop')
    .fill(ownerGrant.userCode)
    .catch(async (error) => {
      throw new Error(error.message + '\n' + (await dialog.innerText()));
    });
  await dialog.getByText('Owner desktop', { exact: true }).waitFor();
  assert.equal(approvalRequests, 1, 'Legacy login also requires explicit consent.');
  // Merely visiting the activation URL never authorizes the app.
  const waiting = await app.inject({
    method: 'POST',
    url: '/api/desktop/token',
    headers: { 'x-relay-gateway': gatewaySecret, origin, 'content-type': 'application/json' },
    payload: { deviceCode: ownerGrant.deviceCode, verifier },
  });
  assert.equal(waiting.statusCode, 202);
  await dialog.getByRole('button', { name: 'Xác nhận kết nối', exact: true }).click();
  await expect(dialog).toHaveAccessibleName('Đã kết nối');
  const token = await app.inject({
    method: 'POST',
    url: '/api/desktop/token',
    headers: { 'x-relay-gateway': gatewaySecret, origin, 'content-type': 'application/json' },
    payload: { deviceCode: ownerGrant.deviceCode, verifier },
  });
  assert.equal(token.statusCode, 200, token.body);
  assert.equal(typeof token.json().accessToken, 'string');
  assert.equal(token.json().owner.id, 'workspace-owner');
  const replay = await app.inject({
    method: 'POST',
    url: '/api/desktop/token',
    headers: { 'x-relay-gateway': gatewaySecret, origin, 'content-type': 'application/json' },
    payload: { deviceCode: ownerGrant.deviceCode, verifier },
  });
  assert.equal(replay.statusCode, 400);
  await dialog.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await dialog.getByLabel('Email', { exact: true }).waitFor();
  await accountPage.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // The visitor's own system also gets the main button, so its link appears twice.
  for (const [platform, href] of [
    ['Windows', '/downloads/Kivuno-Setup.exe'],
    ['Linux', '/downloads/Kivuno.AppImage'],
    ['macOS', '/downloads/Kivuno-macOS-arm64.dmg'],
  ]) {
    const links = accountPage.getByRole('link', { name: `Tải Kivuno cho ${platform}` });
    await expect(links.first()).toBeVisible();
    for (const link of await links.all()) await expect(link).toHaveAttribute('href', href);
  }
  await accountPage.locator('.kv-nav-download').click();
  const macDownloads = accountPage.getByRole('dialog', { name: 'Tải Kivuno' });
  await expect(macDownloads.getByRole('link', { name: 'Tải Kivuno cho macOS' })).toContainText(
    'macOS Apple Silicon',
  );
  await macDownloads.locator('summary').click();
  await expect(macDownloads.getByText(/Privacy & Security → Open Anyway/)).toBeVisible();
  await accountPage.keyboard.press('Escape');
  await accountPage.locator('#chat').scrollIntoViewIfNeeded();
  const reducedDemo = accountPage.locator('#chat');
  await expect(reducedDemo.locator('[data-demo-message]')).toHaveCount(8);
  await expect(reducedDemo.getByRole('button', { name: 'Tạm dừng mô phỏng' })).toHaveCount(0);
  const demoApprove = reducedDemo.getByRole('button', { name: 'Duyệt bản demo', exact: true });
  const beforeDemoApproval = apiCalls.length;
  await demoApprove.focus();
  await accountPage.keyboard.press('Enter');
  await expect(reducedDemo.locator('[data-demo-message="approved-0"]')).toContainText(
    'Mình đã duyệt bản thay đổi trong mô phỏng.',
  );
  await expect(reducedDemo.getByRole('button', { name: 'Đã duyệt bản demo' })).toBeDisabled();
  assert.equal(apiCalls.length, beforeDemoApproval, 'Demo approval never approves real work.');
  await accountPage.screenshot({ path: '.local/kivuno-group-chat-mobile-approved.png' });
  await expect(reducedDemo.getByRole('button', { name: 'Phát lại mô phỏng' })).toHaveCount(0);
  await expect(reducedDemo.locator('[data-demo-message]')).toHaveCount(9);
  for (const message of await reducedDemo.locator('[data-demo-message]').all())
    await expect(message).toHaveCSS('opacity', '1');
  await accountPage.locator('.kv-logo').click();
  await expect.poll(() => accountPage.evaluate(() => scrollY)).toBe(0);
  const reducedStage = accountPage.locator('.kp-puffy-stage');
  await expect(accountPage.locator('.kp-puffy-title')).toHaveAttribute(
    'data-title-state',
    'ready',
    { timeout: 20000 },
  );
  await reducedStage.focus();
  await accountPage.keyboard.down('ArrowRight');
  await expect(reducedStage).toHaveAttribute('data-rotation', '0.0000,0.1500');
  await accountPage.keyboard.up('ArrowRight');
  await expect(reducedStage).toHaveAttribute('data-rotation', '0.0000,0.0000');
  await expect(reducedStage).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  const touch = await reduced.newCDPSession(accountPage);
  const touchBox = await reducedStage.boundingBox();
  assert.ok(touchBox);
  const touchX = touchBox.x + touchBox.width / 2,
    touchY = touchBox.y + touchBox.height * 0.8;
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: touchX, y: touchY }],
  });
  for (let step = 1; step <= 5; step++)
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: touchX, y: touchY - step * 25 }],
    });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => accountPage.evaluate(() => scrollY)).toBeGreaterThan(20);
  await expect(reducedStage).not.toHaveClass(/is-dragging/);
  await touch.detach();
  await expect(accountPage.locator('.kv-track')).toHaveAttribute('data-track', 'ready');
  // Real recovery UI against the same identity service; mail stays in a local fixture inbox.
  await accountPage.goto(`${origin}/?login`);
  const recoveryDialog = accountPage.getByRole('dialog');
  await recoveryDialog.getByRole('button', { name: 'Quên mật khẩu?', exact: true }).click();
  await expect(recoveryDialog).toHaveAccessibleName('Quên mật khẩu?');
  await expect(recoveryDialog.getByLabel('Email', { exact: true })).toBeFocused();
  await recoveryDialog.getByRole('button', { name: 'Quay lại đăng nhập' }).click();
  await expect(
    recoveryDialog.getByRole('button', { name: 'Quên mật khẩu?', exact: true }),
  ).toBeFocused();
  await accountPage.goto(`${origin}/forgot-password`);
  await accountPage.getByLabel('Email', { exact: true }).fill(memberEmail);
  await accountPage.getByRole('button', { name: 'Gửi liên kết khôi phục' }).click();
  await expect(accountPage.getByRole('heading', { name: 'Đã nhận yêu cầu.' })).toBeVisible();
  await expect.poll(() => recoveryInbox.length).toBe(1);
  const resetUrl = recoveryInbox[0].text.match(
    /https:\/\/relay\.example\/reset-password#token=[A-Za-z0-9_-]+/,
  )?.[0];
  assert.ok(resetUrl, 'Recovery email contains the fixed-origin fragment URL.');
  await accountPage.goto(resetUrl);
  await expect(accountPage).toHaveURL(`${origin}/reset-password`);
  const newPassword = randomBytes(24).toString('hex');
  await accountPage.getByLabel('Mật khẩu mới', { exact: true }).fill(newPassword);
  await accountPage.getByLabel('Nhập lại mật khẩu', { exact: true }).fill(`${newPassword}wrong`);
  await accountPage.getByRole('button', { name: 'Lưu mật khẩu' }).click();
  await expect(accountPage.getByRole('alert')).toContainText('Hai mật khẩu chưa khớp.');
  await accountPage.getByLabel('Nhập lại mật khẩu', { exact: true }).fill(newPassword);
  await accountPage.getByRole('button', { name: 'Lưu mật khẩu' }).click();
  await expect(accountPage.getByRole('heading', { name: 'Đã đổi mật khẩu.' })).toBeVisible();
  await accountPage.screenshot({ path: '.local/kivuno-password-reset-mobile.png' });
  await accountPage.goto(resetUrl);
  await accountPage.getByLabel('Mật khẩu mới', { exact: true }).fill(newPassword);
  await accountPage.getByLabel('Nhập lại mật khẩu', { exact: true }).fill(newPassword);
  await accountPage.getByRole('button', { name: 'Lưu mật khẩu' }).click();
  await expect(accountPage.getByRole('alert')).toContainText('Liên kết không hợp lệ');
  await accountPage.goto(`${origin}/?login`);
  const recoveredLogin = accountPage.getByRole('dialog');
  await recoveredLogin.getByLabel('Email', { exact: true }).fill(memberEmail);
  await recoveredLogin.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await recoveredLogin.getByLabel('Mật khẩu', { exact: true }).fill(newPassword);
  await recoveredLogin.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(recoveredLogin).toHaveCount(0);
  await expect(accountPage).toHaveURL(origin + '/');
  await expect(accountPage.getByRole('button', { name: 'Tài khoản Ari Test' })).toBeVisible();
  await accountPage.reload();
  await expect(accountPage.getByRole('dialog')).toHaveCount(0);
  const normalApprovalCount = approvalRequests;
  await accountPage.getByRole('button', { name: 'Tài khoản Ari Test' }).click();
  await expect(accountPage.getByRole('dialog')).toHaveAccessibleName('Tài khoản');
  await accountPage.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(accountPage.getByRole('dialog')).toHaveCount(0);
  await accountPage.locator('.kv-nav-account').click();
  await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await dialog.getByLabel('Tên của bạn').fill('Web Only');
  await dialog
    .getByLabel('Email', { exact: true })
    .fill(`web-${randomBytes(5).toString('hex')}@example.com`);
  await dialog.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await dialog.getByLabel('Mật khẩu', { exact: true }).fill(randomBytes(24).toString('hex'));
  await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(accountPage.getByRole('button', { name: 'Tài khoản Web Only' })).toBeVisible();
  const webSession = await accountPage.evaluate(async () =>
    (await fetch('/api/auth/get-session')).json(),
  );
  assert.match(
    store.get<{ address: string }>('billingWallet', webSession.user.id).address,
    /^0x[\da-f]{40}$/i,
    'Normal web signup also provisions its wallet before closing',
  );
  assert.equal(approvalRequests, normalApprovalCount, 'Normal web auth never approves a desktop');
  // A device without WebGL retains real artwork and usable download/credits controls.
  await page.close();
  await accountPage.close();
  const fallbackPage = await context.newPage();
  const withoutWebGL = () => {
    const prototype = HTMLCanvasElement.prototype as unknown as {
      getContext: (type: string, ...args: unknown[]) => unknown;
    };
    const getContext = prototype.getContext;
    prototype.getContext = function (type, ...args) {
      return type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl'
        ? null
        : getContext.call(this, type, ...args);
    };
  };
  await fallbackPage.addInitScript(withoutWebGL);
  await fallbackPage.goto(origin);
  await expect(fallbackPage.locator('.kp-puffy-title')).toHaveAttribute(
    'data-title-state',
    'poster',
  );
  await expect(fallbackPage.locator('.kp-puffy-poster')).toBeVisible();
  await expect(fallbackPage.locator('.kp-puffy-stage')).toHaveAttribute('tabindex', '-1');
  await expect(fallbackPage.locator('.kv-track')).toHaveAttribute('data-track', 'still');
  await fallbackPage.locator('.kv-finale').scrollIntoViewIfNeeded();
  await expect(fallbackPage.locator('.kp-footer-glass')).toHaveAttribute(
    'data-glass-state',
    'fallback',
  );
  await expect(fallbackPage.locator('.kv-finale-art')).toBeVisible();
  await fallbackPage.locator('.kv-finale-copy .kv-button').click();
  await expect(fallbackPage.getByRole('dialog', { name: 'Download Kivuno' })).toBeVisible();
  await fallbackPage.keyboard.press('Escape');
  await expect(
    fallbackPage.getByRole('link', { name: 'Connect Claude', exact: true }),
  ).toHaveAttribute('href', '/claude/guide');
  await fallbackPage.close();
  const returning = await browser.newContext({ reducedMotion: 'reduce' });
  await routePortal(returning);
  // These steps are about navigation and sign-in. Software 3D would only slow them down in CI.
  await returning.addInitScript(withoutWebGL);
  // A browser that refuses to store anything, as some private modes do.
  await returning.addInitScript(() => {
    indexedDB.open = () => {
      const request = { error: new DOMException('Denied') } as unknown as IDBOpenDBRequest;
      setTimeout(() => request.onerror?.(new Event('error')));
      return request;
    };
  });
  const visitor = await returning.newPage();
  const connect = visitor.getByRole('dialog');
  // A pairing code opens the dialog once, not again on every return to the home page.
  await visitor.goto(`${origin}/?activate=ABCDE-12345`);
  await expect(connect).toBeVisible();
  await visitor.keyboard.press('Escape');
  await expect(connect).toHaveCount(0);
  const visit = (href: string) => visitor.locator(`.kv-nav a[href="${href}"]`).first().click();
  await visit('/updates');
  await expect(visitor).toHaveURL(`${origin}/updates`);
  await visit('/');
  await expect(visitor.locator('.kv-track')).toBeVisible();
  await expect(connect).toHaveCount(0);
  // Back while the next page still loads: the address and the page must agree.
  let deliver!: () => void;
  const held = new Promise<void>((resolve) => (deliver = resolve));
  await visitor.route('**/assets/Billing-*.js', async (route) => {
    await held;
    await route.fallback();
  });
  const requested = visitor.waitForRequest('**/assets/Billing-*.js');
  await visitor.locator('a[href^="/billing"]').first().click();
  await requested;
  await visitor.goBack();
  await expect(visitor).toHaveURL(`${origin}/updates`);
  deliver();
  await expect(visitor.locator('.kv-track')).toHaveCount(0);
  await visitor.waitForTimeout(1000);
  await expect(visitor).toHaveURL(`${origin}/updates`);
  await expect(visitor.locator('.billing-current')).toHaveCount(0);
  // Without wallet storage the account still exists, so signing out must stay possible.
  await visit('/');
  await visitor.locator('.kv-nav-account').click();
  await connect.getByRole('button', { name: 'Create account', exact: true }).click();
  await connect.getByLabel('Your name').fill('No Storage');
  await connect
    .getByLabel('Email', { exact: true })
    .fill(`storage-${randomBytes(5).toString('hex')}@example.com`);
  await connect.getByRole('button', { name: 'Continue', exact: true }).click();
  await connect.getByLabel('Password', { exact: true }).fill(randomBytes(24).toString('hex'));
  await connect.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(connect.getByRole('alert')).toBeVisible();
  await connect.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(connect.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
  await returning.close();
  const guideContext = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await routePortal(guideContext);
  const connectorPage = await guideContext.newPage();
  const connectorCalls: string[] = [];
  connectorPage.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.startsWith('/api/')) connectorCalls.push(pathname);
  });
  await connectorPage.goto(origin + '/claude/guide?lang=en');
  await expect(
    connectorPage.getByRole('heading', { name: 'Connect Kivuno to Claude' }),
  ).toBeVisible();
  await expect(connectorPage.getByRole('heading', { name: 'Share one project' })).toBeVisible();
  await expect(connectorPage.getByRole('link', { name: 'Open your connectors' })).toHaveAttribute(
    'href',
    'https://claude.ai/customize/connectors/yours',
  );
  await expect(connectorPage.locator('code')).toHaveText(
    'https://kivuno.vercel.app/api/claude/mcp',
  );
  assert(await connectorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await connectorPage.getByRole('link', { name: 'Connector privacy notice' }).click();
  await expect(
    connectorPage.getByRole('heading', { name: 'Kivuno Claude Connector Privacy Notice' }),
  ).toBeVisible();
  await expect(connectorPage.locator('time')).toHaveAttribute('datetime', '2026-11-22');
  await expect(connectorPage.getByRole('link', { name: 'Connector setup guide' })).toHaveAttribute(
    'href',
    '/claude/guide',
  );
  assert(await connectorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await connectorPage.goto(origin + '/claude/guide?lang=vi');
  await expect(
    connectorPage.getByRole('heading', { name: 'Kết nối Kivuno với Claude' }),
  ).toBeVisible();
  await connectorPage.getByRole('link', { name: 'Thông báo quyền riêng tư của connector' }).click();
  await expect(
    connectorPage.getByRole('heading', { name: 'Quyền riêng tư của Kivuno Claude connector' }),
  ).toBeVisible();
  assert.deepEqual(connectorCalls, [], 'The public connector pages do not require a session.');
  await guideContext.close();
  assert.deepEqual(workspaceCalls, []);
  assert.deepEqual(cspViolations, [], 'The production CSP permits all portal resources.');
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      portalOnly: true,
      responsive: true,
      honestReleaseState: true,
      platformDownloads: true,
      macOSUnavailableShown: true,
      interactiveDemos: true,
      relayStoryNeverRewinds: true,
      fourBlenderTitleRows: true,
      dragRotationSpringReturn: true,
      localLetterDentAndRecovery: true,
      keyboardRotationAndTouchScrolling: true,
      persistedLightDarkAcrossBilling: true,
      photoCollageWithCredits: true,
      opticalFooterAndWorkingDownload: true,
      usableWebGLFallbacks: true,
      shortViewportFooterReachable: true,
      timedGroupChatContinuousLoopAndPause: true,
      localDemoComposerAndApproval: true,
      loaderReleasesPage: true,
      balloonPageChanges: true,
      persistedVietnameseEnglish: true,
      localizedAuth: true,
      vietnameseRenderedFonts: renderedFonts.fonts.map((font) => ({
        family: font.familyName,
        glyphs: font.glyphCount,
      })),
      logoReturn: true,
      keyboardFocus: true,
      reducedMotion: true,
      realSignupAndLogin: true,
      realPasswordRecoveryAndOneUseLink: true,
      realOwnerLogin: true,
      separateDesktopOwners: true,
      explicitDesktopConsent: true,
      oneUseExchange: true,
      noModelUsage: true,
      pageErrors: 0,
      cspViolations: 0,
    }),
  );
} catch (error) {
  if (errors.length) console.error('Portal page errors:', errors);
  throw error;
} finally {
  await browser.close();
  await app.close();
  store.close();
  assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
  assert.ok(path.basename(root).startsWith('relay-portal-browser-'));
  await rm(root, { recursive: true, force: true });
}
