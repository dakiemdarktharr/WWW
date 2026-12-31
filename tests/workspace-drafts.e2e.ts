// The built workspace against a real local server. Text and scroll position
// must survive refreshes, shortcuts and navigation. No provider is contacted.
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

const root = await mkdtemp(path.join(os.tmpdir(), 'kivuno-drafts-'));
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
const base = {
  projectId: first.id,
  description: '',
  kind: 'code' as const,
  priority: 'medium' as const,
  scope: ['value.txt'],
  acceptance: '',
};
const earlier = store.addTask({ ...base, title: 'Earlier task', dependsOn: [] });
const later = store.addTask({ ...base, title: 'Later task', dependsOn: [earlier.id] });
const talking = store.addTask({ ...base, title: 'Conversation', dependsOn: [] });
for (const task of [earlier, later])
  store.updateTask(task.id, { worktree: root, status: 'review' });
const session = store.put('session', {
  id: randomUUID(),
  projectId: first.id,
  taskId: talking.id,
  memberId: member.id,
  provider: 'codex',
  title: 'Long session',
  readOnly: true,
  status: 'running',
  threadId: 'fixture',
  turnId: 'fixture',
  pid: null,
  error: null,
  modelPolicy: 'auto',
  createdAt: now,
  updatedAt: now,
} as const);
const say = (text: string) =>
  store.put('sessionEvent', {
    id: randomUUID(),
    sessionId: session.id,
    kind: 'agent',
    text,
    createdAt: new Date().toISOString(),
  });
for (let i = 0; i < 40; i++) say(`Line ${i}\n`.repeat(3));

const probe = createServer();
await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
const { port } = probe.address() as { port: number };
await new Promise((resolve) => probe.close(resolve));
const app = await buildApp(workspace, { distDir: path.resolve('dist'), port });
await app.listen({ host: '127.0.0.1', port });
const browser = await chromium.launch();
let page: Page;

// The page also reads new output when it becomes visible again.
const reveal = () => page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
async function open(view: string) {
  await page.goto(`http://127.0.0.1:${port}/#${view}`);
  const guide = page.getByRole('button', { name: 'Đóng hướng dẫn', exact: true });
  if (await guide.isVisible()) await guide.click();
}
beforeEach(async () => {
  const context = await browser.newContext();
  await context.addInitScript(`
    sessionStorage.setItem('kivuno-guide-v3', 'seen');
    window.reserved = 0;
    window.relayDesktop = {
      platform: 'win32', version: '0.8.1',
      getStatus: async () => ({ signedIn: true, runtime: 'ready', owner: { id: 'fixture', name: 'Fixture' }, cloudOrigin: location.origin }),
      onStatus: () => () => {}, getWindowState: async () => ({ maximized: false, fullscreen: false }),
      onWindowState: () => () => {}, onUpdateProgress: () => () => {},
      checkForUpdates: async () => ({ hasUpdate: false, downloadAvailable: false }),
      controlWindow: async () => ({}), openExternal: async () => {}, prepareProvider: async () => ({}),
      profiles: async ({ action }) => {
        if (action === 'reserve') window.reserved++;
        await new Promise((resolve) => setTimeout(resolve, 300));
        return {};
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

test('an unsent chat message is still there after visiting another project and page', async () => {
  await open('mesh');
  const message = page.getByLabel('Message the project team', { exact: true });
  const visit = (name: string) =>
    page.getByRole('button', { name: `Open project ${name}`, exact: true }).click();
  await visit('First project');
  await message.fill('Half a thought');
  await visit('Second project');
  await expect(message).toHaveValue('');
  await visit('First project');
  await expect(message).toHaveValue('Half a thought');
  await page.getByRole('button', { name: 'Team', exact: true }).click();
  await open('mesh');
  await message.press('Enter');
  await expect(page.getByRole('log', { name: 'Project messages' })).toContainText('Half a thought');
  await expect(message).toHaveValue('');
  await visit('Second project');
  await visit('First project');
  await expect(message).toHaveValue('');
});

test('Escape in a list and the search shortcut keep an open form', async () => {
  await open('mesh');
  await page.getByRole('button', { name: 'New or join chat' }).click();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Connect project' });
  await dialog.getByLabel('Project type').selectOption('hackathon');
  const title = dialog.locator('[name="name"]');
  await title.fill('Unsaved title');
  const deadline = dialog.getByRole('combobox', { name: 'Deadline' });
  await deadline.click();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('listbox')).toHaveCount(0);
  await expect(title).toHaveValue('Unsaved title');
  await page.keyboard.press('Control+k');
  await expect(title).toHaveValue('Unsaved title');
  // The arrow keys start from the current choice.
  await deadline.click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(deadline).toContainText('Set deadline');
  await page.keyboard.press('ArrowDown');
  await expect(dialog.locator('.glass-options .highlighted')).toHaveText('Set deadline');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('review feedback stays with the task it was written for', async () => {
  await page.route('**/api/tasks/*/diff', (route) =>
    route.fulfill({ json: { stat: '1 file', files: ['value.txt'], diff: '', truncated: false } }),
  );
  await open('reviews');
  await page
    .locator('.review-card')
    .filter({ hasText: 'Later task' })
    .getByRole('button')
    .first()
    .click();
  const feedback = page.locator('.detail-feedback textarea');
  await feedback.fill('Only for the later task');
  await page.locator('.dependency-link').click();
  await expect(page.getByRole('dialog', { name: 'Earlier task' })).toBeVisible();
  await expect(feedback).toHaveValue('');
});

test('the sign-in dialog closes when cancelling fails', async () => {
  await page.route('**/api/members/*/login', (route) =>
    route.fulfill({
      json: {
        type: 'chatgptDeviceCode',
        loginId: 'fixture',
        userCode: 'ABCD-1234',
        verificationUrl: 'https://auth.openai.com/codex/device',
      },
    }),
  );
  await page.route('**/api/members/*/login/status', (route) => route.fulfill({ json: member }));
  await page.route('**/api/members/*/login/cancel', (route) =>
    route.fulfill({ status: 500, json: { error: 'Could not cancel.' } }),
  );
  await open('team');
  await page.getByRole('button', { name: 'Sign in with OpenAI' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'OpenAI sign-in' });
  await dialog.getByRole('button', { name: 'Cancel sign-in' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Could not cancel.')).toBeVisible();
});

test('pressing Add twice reserves one profile', async () => {
  await page.route('**/api/members', (route) =>
    route.fulfill({ status: 409, json: { error: 'Fixture stopped before creating a profile.' } }),
  );
  await open('team');
  await page.getByRole('button', { name: 'Add account', exact: true }).first().click();
  await page.getByRole('button', { name: 'Create a profile first' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add account' });
  await dialog.getByLabel('Agent name').fill('Vega');
  await dialog.locator('form').evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(page.getByText('Fixture stopped before creating a profile.')).toBeVisible();
  assert.equal(await page.evaluate('window.reserved'), 1);
});

test('new session output does not pull the reader away from earlier output', async () => {
  await open('sessions');
  const output = page.getByRole('log', { name: 'Long session output' });
  await expect(output).toContainText('Line 39');
  const top = () => output.evaluate((element) => element.scrollTop);
  await expect.poll(top).toBeGreaterThan(100);
  await output.evaluate((element) => element.scrollTo({ top: 0 }));
  say('Fresh output');
  await reveal();
  await expect(output).toContainText('Fresh output');
  assert.equal(await top(), 0);
  await output.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  say('Newest output');
  await reveal();
  await expect(output.getByText('Newest output')).toBeInViewport();
});
