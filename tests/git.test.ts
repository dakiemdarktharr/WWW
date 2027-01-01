import assert from 'node:assert/strict';
import { chmod, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import { Workspace } from '../server/service.ts';
import type { SharedDelivery, SharedFinish } from '../server/group-sade.ts';
import { reviewDigest } from '../server/sade.ts';
import { isPrivateCredentialPath } from '../server/checkpoint.ts';
import {
  readSharedVerificationFile,
  requestedSharedVerificationRevision,
} from '../server/shared-sade-git.ts';
import { canonicalSharedRepository } from '../server/shared-sade-worker.ts';
import { Store } from '../server/store.ts';
import type { Task, TaskDiff } from '../shared/types.ts';
import {
  createWorktree,
  git,
  integrate,
  prepareProjectRepo,
  taskDiff,
  validateRepo,
} from '../server/git.ts';

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'relay-git-test-'));
  const repo = path.join(root, 'repo with spaces');
  const storage = path.join(root, 'private runtime');
  await mkdir(repo);
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'RELAY test']);
  await git(repo, ['config', 'user.email', 'relay-test@example.test']);
  await git(repo, ['config', 'core.autocrlf', 'false']);
  await writeFile(path.join(repo, 'shared.txt'), 'original\n');
  await writeFile(path.join(repo, '.gitignore'), '.env\n');
  await git(repo, ['add', '--all']);
  await git(repo, ['commit', '-m', 'Initial fixture']);
  t.after(async () => {
    const actual = await realpath(root);
    const tempRoot = await realpath(os.tmpdir());
    assert.equal(path.dirname(actual), tempRoot);
    assert.ok(path.basename(actual).startsWith('relay-git-test-'));
    await rm(actual, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  return { root, repo, storage };
}

test('repository validation accepts a root with spaces and rejects a subdirectory', async (t) => {
  const f = await fixture(t);
  assert.equal(await validateRepo(f.repo), await realpath(f.repo));
  const subdirectory = path.join(f.repo, 'nested');
  await mkdir(subdirectory);
  await assert.rejects(validateRepo(subdirectory), /repository root/);
  await assert.rejects(validateRepo('relative/repo'), /absolute path/);
});

test('the named verification reads its exact tagged or cited blob despite a newer HEAD and Git replacements', async (t) => {
  const { repo } = await fixture(t);
  const original = await git(repo, ['rev-parse', 'HEAD']);
  await git(repo, ['tag', '-a', 'review/v1.4.0', '-m', 'Pinned release']);
  await writeFile(path.join(repo, 'shared.txt'), 'newer source\n');
  await git(repo, ['commit', '-am', 'Change current source']);
  const newer = await git(repo, ['rev-parse', 'HEAD']);
  await git(repo, ['replace', original, newer]);

  const tag = requestedSharedVerificationRevision(
    'Read shared.txt at tag `review/v1.4.0` before deciding.',
    'shared.txt',
  );
  assert.deepEqual(tag, { kind: 'tag', value: 'review/v1.4.0' });
  const found = {
    scope: 'shared.txt',
    revision: original,
    content: 'original\n',
    truncated: false,
  };
  assert.deepEqual(await readSharedVerificationFile(repo, 'shared.txt', tag!), found);
  const withPointer = requestedSharedVerificationRevision(
    'Kiểm tra shared.txt ở Git tag `review/v1.4.0`. Nếu chưa có thay đổi ở tag đó thì báo lại.',
    'shared.txt',
  );
  assert.deepEqual(withPointer, tag);
  assert.equal(
    requestedSharedVerificationRevision('Xem shared.txt ở tag đó.', 'shared.txt'),
    undefined,
  );
  assert.equal(
    requestedSharedVerificationRevision(
      `Xem shared.txt ở commit ${newer} rồi kiểm tra tag đó.`,
      'shared.txt',
    ),
    undefined,
  );
  assert.deepEqual(
    await readSharedVerificationFile(repo, 'shared.txt', {
      kind: 'commit',
      value: original.slice(0, 9),
    }),
    found,
  );
  assert.equal(
    (await readSharedVerificationFile(repo, 'shared.txt', { kind: 'head' })).content,
    'newer source\n',
  );
  assert.equal(
    requestedSharedVerificationRevision('Check tags v1.2.0 and v1.3.0.', 'shared.txt'),
    undefined,
  );
  assert.equal(
    requestedSharedVerificationRevision('Read at tag release^1.', 'shared.txt'),
    undefined,
  );
  assert.equal(
    requestedSharedVerificationRevision(
      `Read at tag review/v1.4.0 and commit ${newer}.`,
      'shared.txt',
    ),
    undefined,
  );
  assert.equal(
    requestedSharedVerificationRevision('Read at branch test-docs.', 'shared.txt'),
    undefined,
  );
});

test('conditional verification rejects links, nontext and unavailable revisions and marks oversized blobs incomplete', async (t) => {
  const { repo } = await fixture(t);
  await writeFile(path.join(repo, 'excerpt.txt'), 'a'.repeat(13_000));
  await writeFile(path.join(repo, 'oversize.txt'), 'b'.repeat(129 * 1024));
  await writeFile(path.join(repo, 'binary.txt'), Buffer.from([0, 33, 251, 255]));
  await git(repo, ['add', '--', 'excerpt.txt', 'oversize.txt', 'binary.txt']);
  const blob = await git(repo, ['rev-parse', 'HEAD:shared.txt']);
  await git(repo, ['update-index', '--add', '--cacheinfo', `120000,${blob},link.txt`]);
  await git(repo, ['commit', '-m', 'Test Git blob types and sizes']);
  const head = { kind: 'head' } as const;
  await assert.rejects(
    readSharedVerificationFile(repo, 'link.txt', head),
    /could not be read safely/,
  );
  await assert.rejects(
    readSharedVerificationFile(repo, 'binary.txt', head),
    /could not be read safely/,
  );
  await assert.rejects(readSharedVerificationFile(repo, '../shared.txt', head));
  await assert.rejects(
    readSharedVerificationFile(repo, '.env', head),
    /exact regular project file/,
  );
  await assert.rejects(
    readSharedVerificationFile(repo, 'shared.txt', { kind: 'tag', value: 'missing-local-tag' }),
    /could not be read safely/,
  );
  const excerpt = await readSharedVerificationFile(repo, 'excerpt.txt', head);
  assert.equal(excerpt.truncated, true);
  assert.equal(excerpt.content, 'a'.repeat(12_000));
  const oversized = await readSharedVerificationFile(repo, 'oversize.txt', head);
  assert.equal(oversized.truncated, true);
  assert.equal(oversized.content, '');
});

test('a preview with omitted untracked files is marked incomplete', async (t) => {
  const f = await fixture(t);
  await Promise.all(
    Array.from({ length: 101 }, (_, index) =>
      writeFile(path.join(f.repo, `file-${index}.txt`), ''),
    ),
  );
  const diff = await taskDiff(f.repo);
  assert.equal(diff.files.length, 101);
  assert.equal(diff.truncated, true);
});

test('a very large change can still be reviewed, marked as incomplete', async (t) => {
  const f = await fixture(t);
  await writeFile(path.join(f.repo, 'shared.txt'), 'generated line\n'.repeat(700_000));
  const diff = await taskDiff(f.repo);
  assert.equal(diff.truncated, true);
  assert.equal(diff.diff.length, 250000);
  assert.deepEqual(diff.files, ['shared.txt']);
  assert.match(diff.stat, /700000 insertions/);
});

test('source files named after credentials are not private, credential files are', () => {
  for (const file of ['src/credentialsForm.tsx', 'server/credentialsStore.ts'])
    assert.equal(isPrivateCredentialPath(file), false, file);
  for (const file of [
    'credentials',
    'credentials.json',
    '.credentials.json',
    'credentials-prod.json',
    'credentialsBackup.json',
    'credentials.ts',
    'credentials/a.ts',
    'credentialsOld/a.ts',
    'a\\credentials',
  ])
    assert.equal(isPrivateCredentialPath(file), true, file);
});

test('ordinary folders and unborn repositories can be prepared safely for project worktrees', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kivuno-project-folder-'));
  const plain = path.join(root, 'plain folder');
  const unborn = path.join(root, 'unborn repo');
  await mkdir(path.join(plain, 'src'), { recursive: true });
  await mkdir(path.join(plain, '.gemini'), { recursive: true });
  await mkdir(unborn);
  await git(unborn, ['init', '--initial-branch=main']);
  await writeFile(path.join(plain, 'src', 'main.ts'), 'export const ready = true;\n');
  await writeFile(path.join(plain, '.env'), 'TOKEN=not-for-git\n');
  await writeFile(path.join(plain, '.env.example'), 'TOKEN=\n');
  await writeFile(path.join(plain, 'auth.json'), '{"access_token":"private"}\n');
  await writeFile(path.join(plain, '.gemini', 'oauth_creds.json'), '{"refresh_token":"private"}\n');
  await writeFile(path.join(unborn, 'README.md'), 'An empty repository still has no HEAD.\n');
  t.after(async () => {
    const actual = await realpath(root);
    const tempRoot = await realpath(os.tmpdir());
    assert.equal(path.dirname(actual), tempRoot);
    assert.ok(path.basename(actual).startsWith('kivuno-project-folder-'));
    await rm(actual, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });

  const [existingOnly, initialize] = await Promise.allSettled([
    prepareProjectRepo(plain),
    prepareProjectRepo(plain, true),
  ]);
  assert.equal(existingOnly.status, 'rejected');
  assert.match(
    String(existingOnly.status === 'rejected' && existingOnly.reason),
    /not a Git repository.*Start from a folder|folder is being initialized/,
  );
  assert.equal(initialize.status, 'fulfilled');
  await assert.rejects(prepareProjectRepo(unborn), /no commits yet.*Start from a folder/);

  assert.equal(initialize.status === 'fulfilled' && initialize.value, await realpath(plain));
  assert.equal(await prepareProjectRepo(unborn, true), await realpath(unborn));
  assert.deepEqual(
    (await git(plain, ['ls-tree', '-r', '--name-only', 'HEAD'])).split('\n'),
    ['src/main.ts'],
    'credentials and env files are excluded from the initial snapshot',
  );
  assert.deepEqual((await git(unborn, ['ls-tree', '-r', '--name-only', 'HEAD'])).split('\n'), [
    'README.md',
  ]);
  assert.equal(await git(plain, ['status', '--porcelain']), '');
  assert.equal(await readFile(path.join(plain, '.env'), 'utf8'), 'TOKEN=not-for-git\n');
  assert.equal(
    await readFile(path.join(plain, '.gemini', 'oauth_creds.json'), 'utf8'),
    '{"refresh_token":"private"}\n',
  );
  assert.equal(await prepareProjectRepo(plain), await realpath(plain));
});

test('two real worktrees isolate edits to the same file and leave the project untouched', async (t) => {
  const f = await fixture(t);
  const origin = await createWorktree(f.repo, f.storage, 'linked-origin-0000');
  const [a, b] = await Promise.all([
    createWorktree(f.repo, f.storage, 'task-alpha-1111'),
    createWorktree(origin.worktree, f.storage, 'task-bravo-2222'),
  ]);
  await writeFile(path.join(a.worktree, 'shared.txt'), 'engineer A\n');
  await writeFile(path.join(b.worktree, 'shared.txt'), 'engineer B\n');
  assert.equal(await readFile(path.join(f.repo, 'shared.txt'), 'utf8'), 'original\n');
  assert.equal(await readFile(path.join(a.worktree, 'shared.txt'), 'utf8'), 'engineer A\n');
  assert.equal(await readFile(path.join(b.worktree, 'shared.txt'), 'utf8'), 'engineer B\n');
  assert.equal(await git(a.worktree, ['branch', '--show-current']), a.branch);
  assert.equal(await git(b.worktree, ['branch', '--show-current']), b.branch);
  assert.notEqual(a.branch, b.branch);
  assert.equal(await git(f.repo, ['status', '--porcelain']), '');
});

test('review diff shows modified and new files without including ignored secrets', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'diff-task-3333');
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'changed\n');
  await writeFile(path.join(worker.worktree, 'report.md'), 'A research result\n');
  await writeFile(path.join(worker.worktree, '.env'), 'SECRET=not-for-review\n');
  const result = await taskDiff(worker.worktree);
  assert.deepEqual([...result.files].sort(), ['report.md', 'shared.txt']);
  assert.match(result.diff, /\+changed/);
  assert.match(result.diff, /report\.md/);
  assert.doesNotMatch(result.diff, /SECRET|not-for-review/);
  assert.equal(result.truncated, false);
});

test('review against the recorded base includes agent commits as well as subsequent edits', async (t) => {
  const f = await fixture(t);
  const baseCommit = await git(f.repo, ['rev-parse', 'HEAD']);
  const worker = await createWorktree(f.repo, f.storage, 'commit-diff-7777');
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'committed by agent\n');
  await git(worker.worktree, ['add', '--all']);
  await git(worker.worktree, ['commit', '-m', 'Agent checkpoint']);
  await writeFile(path.join(worker.worktree, 'second.txt'), 'not committed yet\n');
  const result = await taskDiff(worker.worktree, baseCommit);
  assert.deepEqual([...result.files].sort(), ['second.txt', 'shared.txt']);
  assert.match(result.diff, /\+committed by agent/);
});

test('review supports Unicode artifact names without treating Git-quoted paths as filenames', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'unicode-artifact-8888');
  await writeFile(path.join(worker.worktree, 'báo cáo.md'), 'Research findings in Vietnamese.\n');
  const result = await taskDiff(worker.worktree);
  assert.deepEqual(result.files, ['báo cáo.md']);
  assert.match(result.diff, /Research findings in Vietnamese/);
});

test('integration commits an approved worktree and merges it into a clean project branch', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'merge-task-4444');
  const before = await git(f.repo, ['rev-parse', 'HEAD']);
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'approved implementation\n');
  await writeFile(path.join(worker.worktree, 'new.txt'), 'new artifact\n');
  await integrate(f.repo, worker.worktree, worker.branch, 'Approved task');
  assert.equal(
    await readFile(path.join(f.repo, 'shared.txt'), 'utf8'),
    'approved implementation\n',
  );
  assert.equal(await readFile(path.join(f.repo, 'new.txt'), 'utf8'), 'new artifact\n');
  assert.notEqual(await git(f.repo, ['rev-parse', 'HEAD']), before);
  assert.equal(await git(f.repo, ['status', '--porcelain']), '');
  assert.equal(await git(worker.worktree, ['status', '--porcelain']), '');
  assert.equal(await git(f.repo, ['branch', '--show-current']), 'main');
  assert.equal(
    (await git(f.repo, ['rev-list', '--parents', '-n', '1', 'HEAD'])).split(' ').length,
    2,
  );
});

test('squash integration never imports reverted private or out-of-scope worker commit history', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'history-test-9999');
  const startingHead = await git(f.repo, ['rev-parse', 'HEAD']);
  await writeFile(path.join(worker.worktree, 'auth.json'), '{"fixture":"not-a-real-secret"}\n');
  await writeFile(
    path.join(worker.worktree, 'outside-owned-scope.txt'),
    'Should not enter the accepted history.\n',
  );
  await git(worker.worktree, ['add', '--all']);
  await git(worker.worktree, ['commit', '-m', 'Unapproved intermediate checkpoint']);
  const unapprovedCommit = await git(worker.worktree, ['rev-parse', 'HEAD']);
  await rm(path.join(worker.worktree, 'auth.json'));
  await rm(path.join(worker.worktree, 'outside-owned-scope.txt'));
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'approved final result\n');
  await git(worker.worktree, ['add', '--all']);
  await git(worker.worktree, ['commit', '-m', 'Remove unapproved intermediate files']);
  assert.deepEqual((await taskDiff(worker.worktree, startingHead)).files, ['shared.txt']);
  await integrate(f.repo, worker.worktree, worker.branch, 'Accept only the final proposal');
  assert.equal(await readFile(path.join(f.repo, 'shared.txt'), 'utf8'), 'approved final result\n');
  assert.equal(
    await git(f.repo, ['log', '--format=%H', 'HEAD', '--', 'auth.json', 'outside-owned-scope.txt']),
    '',
  );
  await assert.rejects(git(f.repo, ['merge-base', '--is-ancestor', unapprovedCommit, 'HEAD']));
  assert.equal(await git(f.repo, ['rev-parse', 'HEAD^']), startingHead);
  assert.equal(await git(f.repo, ['status', '--porcelain']), '');
});

test('a conflicting integration aborts the merge and preserves both histories and original files', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'conflict-5555');
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'worker proposal\n');
  await writeFile(path.join(f.repo, 'shared.txt'), 'human accepted change\n');
  await git(f.repo, ['add', '--all']);
  await git(f.repo, ['commit', '-m', 'Human change while agent worked']);
  const before = await git(f.repo, ['rev-parse', 'HEAD']);
  await assert.rejects(integrate(f.repo, worker.worktree, worker.branch, 'Conflicting proposal'));
  assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), before);
  assert.equal(await git(f.repo, ['status', '--porcelain']), '');
  assert.equal(await readFile(path.join(f.repo, 'shared.txt'), 'utf8'), 'human accepted change\n');
  assert.equal(
    await readFile(path.join(worker.worktree, 'shared.txt'), 'utf8'),
    'worker proposal\n',
  );
  assert.equal(await git(worker.worktree, ['status', '--porcelain']), '');
  await assert.rejects(git(f.repo, ['rev-parse', '--verify', 'MERGE_HEAD']));
});

test('accepting a reviewed change already present on the project creates no duplicate commit', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'duplicate-integration');
  const update = 'accepted in another commit\n';
  await writeFile(path.join(worker.worktree, 'shared.txt'), update);
  await writeFile(path.join(f.repo, 'shared.txt'), update);
  await writeFile(path.join(f.repo, 'unrelated.txt'), 'new work from another contributor\n');
  await git(f.repo, ['add', '--all']);
  await git(f.repo, ['commit', '-m', 'Independent equivalent change']);
  const existing = await git(f.repo, ['rev-parse', 'HEAD']);
  const originalWorker = await git(worker.worktree, ['rev-parse', 'HEAD']);
  const review = await taskDiff(worker.worktree, worker.baseCommit);
  const result = await integrate(f.repo, worker.worktree, worker.branch, 'Previously completed', {
    baseCommit: worker.baseCommit,
    skipAlreadyPresent: true,
    verifyReview: async (current) => assert.deepEqual(current, review),
  });
  assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), existing);
  assert.equal(await git(worker.worktree, ['rev-parse', 'HEAD']), originalWorker);
  assert.deepEqual(result, { revision: existing, alreadyPresent: true });
  assert.equal(await git(f.repo, ['status', '--porcelain']), '');
});

for (const remoteChange of [
  'unrelated file',
  'reviewed file',
  'rewritten history',
  'the same change under another commit',
  'only the final reviewed file',
] as const) {
  test(`Shared Sade checks a published revision after a teammate pushes ${remoteChange}`, async (t) => {
    const f = await fixture(t);
    const remote = path.join(f.root, 'bare remote');
    const teammate = path.join(f.root, 'teammate clone');
    const origin = 'https://example.test/shared/published-review.git';
    const base = await git(f.repo, ['rev-parse', 'HEAD']);
    const copiesReviewed =
      remoteChange === 'the same change under another commit' ||
      remoteChange === 'only the final reviewed file';
    const rewrites = remoteChange === 'rewritten history';
    await writeFile(path.join(f.repo, 'shared.txt'), 'reviewed change\n');
    const diff = await taskDiff(f.repo, base);
    if (remoteChange === 'only the final reviewed file')
      await writeFile(path.join(f.repo, 'required.txt'), 'Earlier reviewed prerequisite\n');
    await git(f.repo, ['add', '--all']);
    await git(f.repo, ['commit', '-m', 'Integrate the reviewed change']);
    const revision = await git(f.repo, ['rev-parse', 'HEAD']);
    await git(f.root, ['init', '--bare', '-b', 'main', remote]);
    await git(f.repo, ['remote', 'add', 'origin', origin]);
    await git(f.repo, ['config', `url.${remote}.insteadOf`, origin]);
    await git(f.repo, ['push', 'origin', `${copiesReviewed ? base : revision}:refs/heads/main`]);
    await git(f.repo, ['fetch', '--no-tags', 'origin', 'main']);
    await git(f.root, ['clone', '--', remote, teammate]);
    if (rewrites) await git(teammate, ['switch', '-c', 'replacement', base]);
    const file = remoteChange === 'reviewed file' || copiesReviewed ? 'shared.txt' : 'team.txt';
    await writeFile(
      path.join(teammate, file),
      copiesReviewed ? 'reviewed change\n' : 'unrelated teammate update\n',
    );
    await git(teammate, ['add', file]);
    if (copiesReviewed) {
      await writeFile(path.join(teammate, 'team.txt'), 'Separate teammate change\n');
      await git(teammate, ['add', 'team.txt']);
    }
    await git(teammate, [
      '-c',
      'user.name=Team fixture',
      '-c',
      'user.email=team@example.test',
      'commit',
      '-m',
      'Teammate update',
    ]);
    const tip = await git(teammate, ['rev-parse', 'HEAD']);
    assert.notEqual(tip, revision);
    if (rewrites || copiesReviewed)
      await assert.rejects(git(teammate, ['merge-base', '--is-ancestor', revision, tip]));
    await git(teammate, [
      'push',
      ...(rewrites ? [`--force-with-lease=refs/heads/main:${revision}`] : []),
      'origin',
      'HEAD:refs/heads/main',
    ]);
    await assert.rejects(git(f.repo, ['cat-file', '-e', `${tip}^{commit}`]));
    const refs = await git(f.repo, ['show-ref']);
    const fetchHead = await git(f.repo, ['rev-parse', 'FETCH_HEAD']);

    const store = new Store(':memory:');
    const workspace = new Workspace(store, f.root, f.repo);
    t.after(async () => {
      await workspace.close();
      store.close();
    });
    const projectId = randomUUID();
    const grantId = randomUUID();
    const jobId = randomUUID();
    store.put('project', { id: projectId, path: f.repo, name: 'Publication fixture' });
    const task = store.put('task', {
      id: randomUUID(),
      projectId,
      status: 'done',
      sharedSadeJobId: jobId,
      sharedSadeNeedsPublication: true,
    });
    store.put('sharedSadeLocalGrant', {
      id: grantId,
      projectId,
      projectKey: canonicalSharedRepository(origin, 'main'),
      expiresAt: Date.now() + 60_000,
    });
    const receipt = store.put('sharedSadeLocalReceipt', {
      id: jobId,
      grantId,
      phase: 'task',
      reviewedDigest: reviewDigest(diff),
      revision,
      result: { kind: 'change', diff, summary: 'Reviewed draft.' },
    });
    t.mock.method(workspace.sharedSade, 'assertCurrent', (id: string) => assert.equal(id, jobId));
    if (
      remoteChange === 'unrelated file' ||
      remoteChange === 'the same change under another commit'
    ) {
      assert.deepEqual(await workspace.sharedSade.shareRevision(task.id), { shared: true });
      assert.deepEqual(store.get<typeof receipt>('sharedSadeLocalReceipt', jobId).result, {
        kind: 'done',
        revision: copiesReviewed ? tip : revision,
        published: true,
        summary: copiesReviewed
          ? 'The reviewed changes are already on the linked branch.'
          : 'Integrated reviewed changes.',
      });
    } else {
      const reason =
        remoteChange === 'reviewed file' ? /reviewed files/ : /Publish the integrated revision/;
      await assert.rejects(workspace.sharedSade.shareRevision(task.id), reason);
      assert.deepEqual(store.get('sharedSadeLocalReceipt', jobId), receipt);
    }
    assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), revision);
    assert.equal(await git(f.repo, ['rev-parse', 'FETCH_HEAD']), fetchHead);
    assert.equal(await git(f.repo, ['show-ref']), refs);
    assert.equal(await git(f.repo, ['status', '--porcelain']), '');
    assert.equal(await git(f.root, ['--git-dir', remote, 'rev-parse', 'refs/heads/main']), tip);
  });
}

for (const [handoff, reverted] of [
  ['portable patch', false],
  ['portable patch', true],
  ['published revision', false],
  ['published revision', true],
  ['patch followed by a published revision', false],
  ['patch followed by a published revision', true],
  ['unchanged directory', false],
  ['unchanged directory', true],
  ['unchanged directory followed by a published revision', false],
  ['unchanged checkout after an imported patch', false],
] as const) {
  test(`Shared Sade ${reverted ? 'blocks a reverted prerequisite' : 'uses the verified prerequisite'} from ${handoff}`, async (t) => {
    const f = await fixture(t);
    const origin = 'https://example.test/shared/prerequisite.git';
    await git(f.repo, ['remote', 'add', 'origin', origin]);
    const directoryScope = handoff.startsWith('unchanged directory');
    if (directoryScope) await mkdir(path.join(f.repo, 'contracts'));
    const relativeFile = directoryScope ? 'contracts/shared.txt' : 'shared.txt';
    const file = path.join(f.repo, relativeFile);
    const prerequisites: SharedDelivery['prerequisites'] = [];
    const imported = handoff === 'unchanged checkout after an imported patch';
    if (imported) {
      const source = await createWorktree(f.repo, f.storage, 'scope-proof-source');
      const content = 'Second approved contract\n';
      await writeFile(path.join(source.worktree, relativeFile), content);
      const change = await taskDiff(source.worktree, source.baseCommit);
      await git(source.worktree, ['add', relativeFile]);
      await git(source.worktree, ['commit', '-m', 'Author approved the contract']);
      const revision = await git(source.worktree, ['rev-parse', 'HEAD']);
      const digest = reviewDigest(change);
      prerequisites.push(
        { title: 'Reviewed portable contract', revision, patch: { change, digest } },
        {
          title: 'Confirmed existing contract after import',
          revision: source.baseCommit,
          unchangedCheckout: { scopes: [relativeFile], importedPatchDigests: [digest] },
        },
      );
      await writeFile(file, content);
      await git(f.repo, ['add', relativeFile]);
      await git(f.repo, ['commit', '-m', 'Independently bring in the approved contract']);
      await assert.rejects(git(f.repo, ['merge-base', '--is-ancestor', revision, 'HEAD']));
    }
    const contents = imported ? [] : ['First approved contract\n', 'Second approved contract\n'];
    for (const [index, content] of contents.entries()) {
      await writeFile(file, content);
      const change = await taskDiff(f.repo);
      const title = content.trim();
      await git(f.repo, ['add', relativeFile]);
      await git(f.repo, ['commit', '-m', title]);
      const portable =
        handoff === 'portable patch' ||
        (handoff === 'patch followed by a published revision' && !prerequisites.length);
      if (handoff === 'unchanged directory' && index === 0) continue;
      const unchanged = directoryScope && (handoff === 'unchanged directory' || index === 0);
      prerequisites.push({
        title,
        revision: await git(f.repo, ['rev-parse', 'HEAD']),
        ...(unchanged
          ? { unchangedCheckout: { scopes: ['contracts'], importedPatchDigests: [] } }
          : portable
            ? { patch: { change, digest: reviewDigest(change) } }
            : { publishedFiles: change.files }),
      });
    }
    const lastReviewed = prerequisites.at(-1)!.revision!;
    if (reverted) await git(f.repo, ['revert', '--no-edit', lastReviewed]);
    await writeFile(path.join(f.repo, 'team.txt'), 'Unrelated team change\n');
    await git(f.repo, ['add', 'team.txt']);
    await git(f.repo, ['commit', '-m', 'Team change']);
    const checkout = await git(f.repo, ['rev-parse', 'HEAD']);
    await git(f.repo, ['merge-base', '--is-ancestor', lastReviewed, checkout]);

    const store = new Store(':memory:');
    const workspace = new Workspace(store, f.storage, f.repo);
    t.after(async () => {
      await workspace.close();
      store.close();
    });
    const projectId = randomUUID();
    const groupId = randomUUID();
    const member = store.addMember({ name: 'Recipient', role: 'reviewer', provider: 'codex' });
    store.updateMember(member.id, { status: 'ready', account: { type: 'chatgpt' } });
    store.put('project', {
      id: projectId,
      path: f.repo,
      name: 'Fixture',
      memberIds: [member.id],
    });
    const grant = (await workspace.sharedSade.execute({
      action: 'grant',
      id: randomUUID(),
      groupId,
      projectId,
      teammateId: member.id,
      turns: 2,
      allowWrites: false,
    })) as { id: string; projectKey: string };
    const jobId = randomUUID();
    const sent = t.mock.method(
      workspace.sessions,
      'send',
      async (_sessionId: string, prompt: string) => {
        assert.doesNotMatch(prompt, /publishedFiles|unchangedCheckout/);
      },
    );
    await workspace.sharedSade.execute({
      action: 'exchange',
      active: [],
      acknowledged: [],
      delivery: {
        id: jobId,
        groupId,
        grantId: grant.id,
        projectKey: grant.projectKey,
        phase: 'task',
        request: 'Check the accepted contract.',
        team: [],
        prerequisites,
      } satisfies SharedDelivery,
    });
    const receipt = () => store.get<{ result?: SharedFinish }>('sharedSadeLocalReceipt', jobId);
    const deadline = Date.now() + 12_000;
    while (!sent.mock.callCount() && !receipt().result && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20));
    const task = store.tasks().find((entry) => entry.sharedSadeJobId === jobId);
    assert.ok(task?.worktree);
    if (reverted) {
      assert.deepEqual(sent.mock.callCount(), 0);
      const result = receipt().result;
      assert.equal(result?.kind, 'blocked');
      assert.match(
        result.summary,
        handoff === 'unchanged directory'
          ? /differs from the checkout/
          : /changed after it was reviewed/,
      );
      assert.equal(
        await readFile(path.join(task.worktree, relativeFile), 'utf8'),
        'First approved contract\n',
      );
    } else {
      assert.equal(sent.mock.callCount(), 1, JSON.stringify(receipt().result));
      assert.equal(
        await readFile(path.join(task.worktree, relativeFile), 'utf8'),
        'Second approved contract\n',
      );
    }
    assert.equal(await git(task.worktree, ['rev-parse', 'HEAD']), checkout);
    assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), checkout);
    assert.equal(await git(f.repo, ['status', '--porcelain']), '');
  });
}

test('a prior merge does not prove the current branch already has the full reviewed change', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'stale-duplicate');
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'first worker change\n');
  await git(worker.worktree, ['add', 'shared.txt']);
  await git(worker.worktree, ['commit', '-m', 'First worker change']);
  await git(f.repo, ['merge', '--ff-only', worker.branch]);
  await writeFile(path.join(f.repo, 'shared.txt'), 'replacement from another contributor\n');
  await writeFile(path.join(f.repo, 'followup.txt'), 'same followup content\n');
  await git(f.repo, ['add', '--all']);
  await git(f.repo, ['commit', '-m', 'Replace first change and add followup']);
  const projectHead = await git(f.repo, ['rev-parse', 'HEAD']);
  await writeFile(path.join(worker.worktree, 'followup.txt'), 'same followup content\n');
  const review = await taskDiff(worker.worktree, worker.baseCommit);
  await assert.rejects(
    integrate(f.repo, worker.worktree, worker.branch, 'Full reviewed change', {
      baseCommit: worker.baseCommit,
      skipAlreadyPresent: true,
      verifyReview: async (current) => assert.deepEqual(current, review),
    }),
    /project branch differs from the reviewed result/,
  );
  assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), projectHead);
  assert.equal(await git(f.repo, ['status', '--porcelain']), '');
  assert.equal(
    await readFile(path.join(f.repo, 'shared.txt'), 'utf8'),
    'replacement from another contributor\n',
  );
});

for (const sameFile of [true, false]) {
  test(`Shared Sade ${sameFile ? 'stops an unreviewed clean merge within a file' : 'preserves unrelated commits during reviewed integration'}`, async (t) => {
    const f = await fixture(t);
    const base = ['header', 'one', 'two', 'three', 'four', 'five', 'six', 'footer', ''].join('\n');
    await writeFile(path.join(f.repo, 'shared.txt'), base);
    await git(f.repo, ['add', 'shared.txt']);
    await git(f.repo, ['commit', '-m', 'Add the common starting document']);
    const worker = await createWorktree(f.repo, f.storage, 'reviewed-integration');
    const reviewed = base.replace('footer', 'reviewed footer');
    await writeFile(path.join(worker.worktree, 'shared.txt'), reviewed);
    const teammate = base.replace('header', 'teammate header');
    const teammateFile = sameFile ? 'shared.txt' : 'team.txt';
    await writeFile(path.join(f.repo, teammateFile), teammate);
    await git(f.repo, ['add', teammateFile]);
    await git(f.repo, ['commit', '-m', 'Independent teammate change']);
    const projectHead = await git(f.repo, ['rev-parse', 'HEAD']);
    const preview = await taskDiff(worker.worktree, worker.baseCommit);
    const store = new Store(':memory:');
    const workspace = new Workspace(store, f.root, f.repo);
    t.after(async () => {
      await workspace.close();
      store.close();
    });
    const project = store.put('project', {
      id: randomUUID(),
      name: 'Shared project',
      path: f.repo,
      goal: '',
      createdAt: new Date().toISOString(),
    });
    const task = store.addTask({
      projectId: project.id,
      title: 'Reviewed update',
      kind: 'code',
      scope: ['shared.txt'],
      description: 'Update the footer.',
      priority: 'medium',
      dependsOn: [],
      acceptance: 'Change just the footer.',
    });
    const jobId = randomUUID();
    store.put('sharedSadeLocalReceipt', { id: jobId });
    store.updateTask(task.id, { ...worker, status: 'review', sharedSadeJobId: jobId });
    t.mock.method(workspace.sharedSade, 'assertCurrent', (id: string) => assert.equal(id, jobId));
    t.mock.method(workspace.sharedSade, 'assertReviewed', async (id: string, diff: TaskDiff) => {
      assert.equal(id, jobId);
      assert.deepEqual(diff, preview);
    });
    const accept = () => workspace.accept(task.id);
    if (sameFile) {
      await assert.rejects(accept, /merged files differ from the independent review/i);
      assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), projectHead);
      assert.equal(await readFile(path.join(f.repo, 'shared.txt'), 'utf8'), teammate);
      assert.equal(await readFile(path.join(worker.worktree, 'shared.txt'), 'utf8'), reviewed);
      assert.equal(store.get<Task>('task', task.id).status, 'review');
      assert.equal(
        store.get<{ revision?: string }>('sharedSadeLocalReceipt', jobId).revision,
        undefined,
      );
    } else {
      assert.equal((await accept()).status, 'done');
      assert.equal(await git(f.repo, ['rev-parse', 'HEAD^']), projectHead);
      assert.equal(await readFile(path.join(f.repo, 'shared.txt'), 'utf8'), reviewed);
      assert.equal(await readFile(path.join(f.repo, teammateFile), 'utf8'), teammate);
    }
    assert.equal(await git(f.repo, ['status', '--porcelain']), '');
  });
}

for (const during of ['staged', 'committed', 'already present'] as const) {
  test(`Shared Sade stops integration when the author revokes permission at ${during}`, async (t) => {
    const f = await fixture(t);
    await git(f.repo, ['remote', 'add', 'origin', 'https://example.test/shared/revocation.git']);
    const worker = await createWorktree(f.repo, f.storage, 'revoke-integration');
    const file = 'shared.txt';
    const reviewed = 'Reviewed change\n';
    await writeFile(path.join(worker.worktree, file), reviewed);
    if (during === 'already present') {
      await writeFile(path.join(f.repo, file), reviewed);
      await git(f.repo, ['add', file]);
      await git(f.repo, ['commit', '-m', 'Independent equivalent change']);
    }
    const head = await git(f.repo, ['rev-parse', 'HEAD']);
    const store = new Store(':memory:');
    const workspace = new Workspace(store, f.storage, f.repo);
    t.after(async () => {
      await workspace.close();
      store.close();
    });
    const member = store.addMember({ name: 'Author', role: 'engineer', provider: 'codex' });
    store.updateMember(member.id, { status: 'ready', account: { type: 'chatgpt' } });
    const project = store.put('project', {
      id: randomUUID(),
      path: f.repo,
      name: 'Fixture',
      memberIds: [member.id],
    });
    const groupId = randomUUID();
    const grantId = randomUUID();
    const jobId = randomUUID();
    const grant = (await workspace.sharedSade.execute({
      action: 'grant',
      id: grantId,
      groupId,
      projectId: project.id,
      teammateId: member.id,
      turns: 1,
      allowWrites: true,
    })) as { projectKey: string };
    const sent = t.mock.method(workspace.sessions, 'send', async () => undefined);
    await workspace.sharedSade.execute({
      action: 'exchange',
      active: [],
      acknowledged: [],
      delivery: {
        id: jobId,
        groupId,
        grantId,
        projectKey: grant.projectKey,
        phase: 'task',
        request: 'Update the project contract.',
        team: [],
        prerequisites: [],
        task: {
          key: 'update-contract',
          title: 'Update the contract',
          kind: 'code',
          scope: [file],
          description: 'Update the project contract.',
          acceptance: 'Keep the change within the contract file.',
          stage: 'Implement',
          effort: 1,
          dependsOn: [],
        },
      } satisfies SharedDelivery,
    });
    const deadline = Date.now() + 10_000;
    while (!sent.mock.callCount() && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(sent.mock.callCount(), 1);
    const task = store.tasks().find((entry) => entry.sharedSadeJobId === jobId)!;
    store.updateTask(task.id, { ...worker, status: 'review' });
    store.put('sharedSadeLocalReceipt', {
      ...store.get<{ id: string }>('sharedSadeLocalReceipt', jobId),
      reviewedDigest: reviewDigest(await taskDiff(worker.worktree, worker.baseCommit)),
    });
    let revoked = false;
    t.mock.method(workspace.aegis, 'consumeMerge', async () => {
      return async (_diff: TaskDiff, context?: { phase: string }) => {
        if (context?.phase !== (during === 'already present' ? 'worker' : during)) return;
        assert.equal((await git(f.repo, ['rev-parse', 'HEAD'])) === head, during !== 'committed');
        if (during === 'staged')
          assert.equal(await git(f.repo, ['diff', '--cached', '--name-only']), file);
        await workspace.sharedSade.execute({ action: 'revoke', groupId, grantId });
        revoked = true;
      };
    });
    await assert.rejects(workspace.accept(task.id), /Shared Groups permission ended/);
    assert.equal(revoked, true);
    assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), head);
    assert.equal(await git(f.repo, ['status', '--porcelain']), '');
    assert.equal(await readFile(path.join(worker.worktree, file), 'utf8'), reviewed);
    assert.notEqual(store.get<Task>('task', task.id).status, 'done');
    assert.equal(
      store.get<{ revision?: string }>('sharedSadeLocalReceipt', jobId).revision,
      undefined,
    );
  });
}

test('dirty project preflight does not stage or commit the agent worktree', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'dirty-task-6666');
  await writeFile(path.join(f.repo, 'shared.txt'), 'unsaved user work\n');
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'agent proposal\n');
  const head = await git(worker.worktree, ['rev-parse', 'HEAD']);
  await assert.rejects(
    integrate(f.repo, worker.worktree, worker.branch, 'Do not overwrite user work'),
    /uncommitted changes/,
  );
  assert.equal(await git(worker.worktree, ['rev-parse', 'HEAD']), head);
  assert.equal(await git(worker.worktree, ['diff', '--cached', '--name-only']), '');
  assert.equal(await readFile(path.join(f.repo, 'shared.txt'), 'utf8'), 'unsaved user work\n');
});

test('worker commit hooks are honored and their out-of-scope additions are rejected before integration', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'worker-hook-1010');
  const startingHead = await git(f.repo, ['rev-parse', 'HEAD']);
  const hook = path.join(f.repo, '.git', 'hooks', 'pre-commit');
  await writeFile(
    hook,
    '#!/bin/sh\ncase "$(git branch --show-current)" in\nrelay/*)\n  printf "hook-created file\\n" > outside.txt\n  git add -- outside.txt\n  ;;\nesac\n',
  );
  await chmod(hook, 0o755);
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'approved scoped change\n');
  await assert.rejects(
    integrate(f.repo, worker.worktree, worker.branch, 'Scoped task', {
      baseCommit: startingHead,
      validateDiff(diff) {
        if (diff.files.some((file) => file !== 'shared.txt'))
          throw new Error('Outside the approved scope');
      },
    }),
    /Outside the approved scope/,
  );
  assert.equal(
    await readFile(path.join(worker.worktree, 'outside.txt'), 'utf8'),
    'hook-created file\n',
  );
  assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), startingHead);
  assert.equal(await git(f.repo, ['status', '--porcelain']), '');
  assert.equal(await readFile(path.join(f.repo, 'shared.txt'), 'utf8'), 'original\n');
});

test('project commit hooks are honored and a scope violation rolls back only the integration', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'project-hook-2020');
  const startingHead = await git(f.repo, ['rev-parse', 'HEAD']);
  const hook = path.join(f.repo, '.git', 'hooks', 'pre-commit');
  await writeFile(
    hook,
    '#!/bin/sh\nif [ "$(git branch --show-current)" = "main" ]; then\n  printf "main-hook addition\\n" > outside.txt\n  git add -- outside.txt\nfi\n',
  );
  await chmod(hook, 0o755);
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'approved scoped change\n');
  await assert.rejects(
    integrate(f.repo, worker.worktree, worker.branch, 'Scoped task', {
      baseCommit: startingHead,
      validateDiff(diff) {
        if (diff.files.some((file) => file !== 'shared.txt'))
          throw new Error('Outside the approved scope');
      },
    }),
    /Outside the approved scope/,
  );
  assert.equal(await git(f.repo, ['rev-parse', 'HEAD']), startingHead);
  assert.equal(await git(f.repo, ['status', '--porcelain']), '');
  assert.equal(await readFile(path.join(f.repo, 'shared.txt'), 'utf8'), 'original\n');
  assert.equal(
    await readFile(path.join(worker.worktree, 'shared.txt'), 'utf8'),
    'approved scoped change\n',
  );
  await assert.rejects(readFile(path.join(f.repo, 'outside.txt'), 'utf8'), /ENOENT/);
});

test('integration waits for a pre-commit hook longer than a Git query', async (t) => {
  const f = await fixture(t);
  const worker = await createWorktree(f.repo, f.storage, 'slow-hook-1234');
  await writeFile(path.join(worker.worktree, 'shared.txt'), 'checked\n');
  const hook = path.join(f.repo, '.git', 'hooks', 'pre-commit');
  await writeFile(
    hook,
    '#!/bin/sh\nif [ "$(git branch --show-current)" != main ]; then sleep 31 && echo done > "$(git rev-parse --git-path hook-done)"; fi\n',
  );
  await chmod(hook, 0o755);
  await integrate(f.repo, worker.worktree, worker.branch, 'Wait for checks');
  const marker = await git(worker.worktree, ['rev-parse', '--git-path', 'hook-done']);
  assert.equal((await readFile(path.resolve(worker.worktree, marker), 'utf8')).trim(), 'done');
  assert.equal(await git(f.repo, ['show', 'HEAD:shared.txt']), 'checked');
});

test('localized Git diagnostics still offer to initialize folders and empty repositories', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kivuno-git-locale-'));
  const folder = path.join(root, 'project');
  const original = process.env;
  t.after(async () => {
    process.env = original;
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  await mkdir(folder);
  process.env = { ...original, LC_ALL: 'fr_FR.UTF-8', LANGUAGE: 'fr' };
  // Some CI images have no translated catalogs. Simulate French diagnostics on those hosts too.
  if (process.platform !== 'win32') {
    const wrapper = path.join(root, 'git');
    await writeFile(
      wrapper,
      `#!/bin/sh
if [ "$LC_ALL" != C ] && [ "$1" = rev-parse ]; then
  if [ "$2" = --show-toplevel ] && [ ! -d .git ]; then
    echo "fatal: pas un dépôt git" >&2
    exit 128
  elif [ "$2" = --verify ]; then
    echo "fatal: une seule révision est nécessaire" >&2
    exit 128
  fi
fi
PATH="$REAL_GIT_PATH" exec git "$@"
`,
      { mode: 0o755 },
    );
    process.env.REAL_GIT_PATH = original.PATH;
    process.env.PATH = root + path.delimiter + original.PATH;
  }
  await assert.rejects(prepareProjectRepo(folder), /Start from a folder/);
  await git(folder, ['init', '-b', 'main']);
  await assert.rejects(prepareProjectRepo(folder), /no commits yet/);
});
