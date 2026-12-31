// The built workspace against a real local server. Messages must end with
// their cause, stay readable, and links must lead somewhere. No provider is contacted.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
import { chromium, expect, type Page } from '@playwright/test';
import { buildApp } from '../server/app.ts';
import { Workspace } from '../server/service.ts';
import { Store } from '../server/store.ts';

const root = await mkdtemp(path.join(os.tmpdir(), 'kivuno-errors-'));
const store = new Store(path.join(root, 'workspace.db'));
const workspace = new Workspace(store, root, root);
workspace.client = async () => {
  throw new Error('No provider is available in this fixture.');
};
workspace.runtime.codexAvailable = true;
const now = new Date().toISOString();
const member = store.updateMember(store.addMember({ name: 'Atlas', role: 'engineer' }).id, {
  status: 'offline',
});
const [first, second] = ['First project', 'Second project'].map((name) =>
  store.put('project', {
    id: randomUUID(),
    name,
    path: root,
    goal: '',
    createdAt: now,
    memberIds: [member.id],
  }),
);
for (const project of [first, second]) workspace.mesh.ensureMember(project.id, member.id);
store.updateMember(member.id, {
  owner: { login: 'octocat', name: 'Octo Cat', email: 'octocat@example.test' },
});
store.put('quota', { id: member.id, memberId: member.id, status: 'unknown', windows: [] });
store.put('competitionResearch', {
  id: randomUUID(),
  projectId: first.id,
  url: 'https://contest.example.org/',
  status: 'ready',
  sourceCount: 1,
  notes: [],
  blocked: [],
  updatedAt: now,
});

const probe = createServer();
await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
const { port } = probe.address() as { port: number };
await new Promise((resolve) => probe.close(resolve));
const app = await buildApp(workspace, { distDir: path.resolve('dist'), port });
await app.listen({ host: '127.0.0.1', port });
const browser = await chromium.launch();
let page: Page;

async function open(view: string) {
  await page.goto(`http://127.0.0.1:${port}/#${view}`);
  const guide = page.getByRole('button', { name: 'Đóng hướng dẫn', exact: true });
  if (await guide.isVisible()) await guide.click();
}
beforeEach(async () => {
  const context = await browser.newContext();
  await context.addInitScript(`
    sessionStorage.setItem('kivuno-guide-v3', 'seen');
    window.site = { active: false, projectId: '', url: '', title: '', loading: false, canGoBack: false, canGoForward: false, error: '' };
    window.relayDesktop = {
      platform: 'win32', version: '0.8.1',
      getStatus: async () => ({ signedIn: true, runtime: 'ready', owner: { id: 'fixture', name: 'Fixture' }, cloudOrigin: location.origin }),
      onStatus: () => () => {}, getWindowState: async () => ({ maximized: false, fullscreen: false }),
      onWindowState: () => () => {}, onUpdateProgress: () => () => {},
      checkForUpdates: async () => ({ hasUpdate: false, downloadAvailable: false }),
      controlWindow: async () => ({}), openExternal: async () => {}, prepareProvider: async () => ({}),
      profiles: async () => ({}),
      groups: async ({ action }) => {
        if (window.groupsDown) throw new Error('The Kivuno website is not ready.');
        const group = { id: 'group', name: 'Studio', ownerId: 'fixture', seatLimit: 5, createdAt: new Date().toISOString(), people: [{ id: 'fixture', name: 'Fixture', state: 'active' }], teammates: [] };
        return action === 'list'
          ? { owner: { id: 'fixture', name: 'Fixture' }, groups: [group], invitations: [], lockedGroups: [] }
          : { group, messages: [], hasMore: false, sadeGrants: [], sadeRuns: [] };
      },
      browser: {
        opened: [],
        state: async () => window.site,
        open: async ({ url }) => {
          window.relayDesktop.browser.opened.push(url);
          return (window.site = { ...window.site, active: true, url });
        },
        onState: (callback) => {
          window.announce = callback;
          return () => {};
        },
        close: async () => window.site, bounds: async () => {}, review: async () => {}, navigate: async () => window.site,
      },
    };`);
  page = await context.newPage();
  page.setDefaultTimeout(8000);
});
afterEach(() => page.context().close());
after(async () => {
  await browser.close();
  await workspace.close();
  await app.close();
  store.close();
  await rm(root, { recursive: true, force: true });
});

test('error text is readable in the light theme', async () => {
  await open('mesh');
  const luminance = (color: string) => {
    const [r, g, b] = color
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map((part) => Number(part) / 255)
      .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const colors = (await page.evaluate(`
    document.documentElement.dataset.workspaceTheme = 'light';
    ['', 'team-model-panel'].map((parent) => {
      const box = document.createElement('div');
      box.className = parent;
      box.style.background = 'var(--bg)';
      box.innerHTML = '<p class="error-text">Error</p>';
      document.body.append(box);
      return [getComputedStyle(box).backgroundColor, getComputedStyle(box.firstElementChild).color];
    })`)) as [string, string][];
  const contrast = colors.map(
    ([back, text]) => (luminance(back) + 0.05) / (luminance(text) + 0.05),
  );
  for (const ratio of contrast) assert.ok(ratio >= 4.5, contrast.join(', '));
});

test('group members can be opened again after a failed refresh', async () => {
  await open('mesh');
  await page.getByRole('button', { name: /Studio/ }).click();
  const members = page.getByRole('button', { name: 'Members', exact: true });
  const close = page.getByRole('button', { name: 'Close group members' });
  await members.click();
  await expect(close).toBeVisible();
  const refresh = () => page.evaluate("window.dispatchEvent(new Event('focus'))");
  await page.evaluate('window.groupsDown = true');
  await expect(members).toHaveCount(0, { timeout: 8000 });
  await page.evaluate('window.groupsDown = false');
  await refresh();
  await expect(members).toBeVisible({ timeout: 15_000 });
  await members.click();
  await expect(close).toBeVisible();
});

test('a machine list error disappears once the list loads again', async () => {
  let down = true;
  await page.clock.install();
  await page.route('**/api/runners', (route) =>
    down
      ? route.fulfill({ status: 503, json: { error: 'Machines are not ready.' } })
      : route.fulfill({ json: [] }),
  );
  await open('team');
  const alert = page.getByText('Machines are not ready.');
  await expect(alert).toBeVisible();
  down = false;
  await page.clock.runFor(12_500);
  await expect(alert).toHaveCount(0);
});

test('account settings can clear the GitHub owner and show no stray zero', async () => {
  await open('team');
  await page.locator('.member-settings summary').click();
  await page.getByRole('button', { name: 'Allow reserve usage' }).click();
  const reserve = page.locator('.quota-grant-form');
  await expect(reserve).toContainText('Allow until');
  await expect(reserve).not.toContainText('0');
  await page.getByRole('button', { name: 'Owner & session limits' }).click();
  for (const name of ['GitHub owner', 'Commit author name', 'Author email / GitHub noreply'])
    await page.getByLabel(name).fill('');
  await page.getByRole('button', { name: 'Save account settings' }).click();
  await expect.poll(() => store.members()[0].owner).toBeUndefined();
});

test('competition links open in the project browser and typing there is not overwritten', async () => {
  await open('mesh');
  await page.getByRole('button', { name: 'Open project First project', exact: true }).click();
  await page.getByRole('button', { name: 'Competition research', exact: true }).click();
  await page.getByRole('link', { name: 'contest.example.org' }).click();
  await expect
    .poll(() => page.evaluate('window.relayDesktop.browser.opened'))
    .toEqual(['https://contest.example.org/']);
  const address = page.getByLabel('Địa chỉ website');
  await expect(address).toHaveValue('https://contest.example.org/');
  await address.fill('https://other.example');
  await page.evaluate("window.announce({ ...window.site, title: 'Loaded' })");
  await expect(address).toHaveValue('https://other.example');
  await address.blur();
  await page.evaluate(
    "window.announce((window.site = { ...window.site, url: 'https://contest.example.org/rules' }))",
  );
  await expect(address).toHaveValue('https://contest.example.org/rules');
  // Coming back later keeps the page the person was on.
  await page.getByRole('button', { name: 'Competition research', exact: true }).click();
  await expect(address).toHaveCount(0);
  await page.getByRole('button', { name: 'Browser', exact: true }).click();
  await expect(address).toHaveValue('https://contest.example.org/rules');
  await page.waitForTimeout(500);
  assert.deepEqual(await page.evaluate('window.relayDesktop.browser.opened'), [
    'https://contest.example.org/',
  ]);
});
