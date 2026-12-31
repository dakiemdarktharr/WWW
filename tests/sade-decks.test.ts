import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { generateSadeDeck } from '../cloud/sade-deck.ts';
import { isSadeDeckRequest } from '../shared/sade-deck.ts';
import { SadeDecks } from '../server/sade-decks.ts';
import { renderSadePowerPoint } from '../server/shared-sade-project-render.ts';
import { Store } from '../server/store.ts';

const request = 'Tạo giúp mình file PPT về số liệu tuyển sinh năm qua';

test('PowerPoint intent allows direct creation and leaves deferrals and papers to their workflows', () => {
  for (const message of [
    request,
    '@Sade soạn bộ slide cho buổi họp tuần tới',
    'Put together a pitch deck for our campus cafe',
    'Give me a PowerPoint on fieldwork safety',
    'Create slides on React component design',
    'Make a PowerPoint about the slide animation in src/Carousel.tsx',
    'Tạo file ppt giới thiệu bài nghiên cứu này',
    'tôi cần một ppt thuyết trình chi tiết về 3 lần chống quân mông nguyên',
  ])
    assert.equal(isSadeDeckRequest(message), true, message);
  for (const message of [
    'Khoan làm slide về đợt tuyển sinh nhé',
    'How can I create slides with speaker notes?',
    'Hãy viết paper về loài chim ở đảo rồi làm slides',
    'Please archive the current PowerPoint',
    'Mình chưa cần một PPT cho buổi báo cáo này',
    'Tôi cần xem PPT cũ trong nhóm ở đâu?',
    'Make the slide transition in src/Carousel.tsx faster',
    'Create a slide-over panel for the settings page',
    'I need to fix the slide animation on the home page',
    'Build the slides carousel component',
    'Tạo component slide cho trang chủ',
    'Viết test cho slide carousel',
  ])
    assert.equal(isSadeDeckRequest(message), false, message);
});

test('PowerPoint job leases deduplicate retries, isolate owners, and reject stale or corrupt output', async (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  let now = Date.parse('2026-11-21T08:00:00Z');
  const service = new SadeDecks(store, () => now);
  const id = randomUUID();
  const original = { action: 'start', id, prompt: request };
  const read = () => {
    const result = service.execute('owner', { action: 'read', id });
    assert('deck' in result);
    return result;
  };
  const start = service.execute('owner', original);
  assert('work' in start && start.work);
  const same = service.execute('owner', original);
  assert('deck' in same && !same.work);
  const duplicate = service.execute('owner', { ...original, id: randomUUID() });
  assert('deck' in duplicate && duplicate.deck.id === id);
  assert.deepEqual(service.execute('another-owner', { action: 'list' }), { decks: [] });
  // Hiding a secret must not push the request past the generator's limit.
  const long = service.execute('long-request', {
    action: 'start',
    id: randomUUID(),
    prompt: `${request} ${'x'.repeat(2930)} password=x`,
  });
  assert('work' in long && long.work);
  assert.ok(long.work.prompt.length <= 3000);
  assert.throws(() => service.execute('another-owner', { action: 'download', id }), {
    status: 404,
  });
  assert.equal(
    service.finish({ id, lease: start.work.lease, result: { status: 'authoring' } }).accepted,
    true,
  );
  assert.equal(read().deck.state, 'authoring');
  assert.equal(
    service.finish({ id, lease: start.work.lease, result: { status: 'retry' } }).accepted,
    true,
  );
  assert.equal(read().deck.state, 'retrying');
  now += 3000;
  const retry = read();
  assert(retry.work);
  assert.notEqual(retry.work.lease, start.work.lease);
  assert.equal(
    service.finish({ id, lease: start.work.lease, result: { status: 'retry' } }).accepted,
    false,
  );
  const presentation = {
    title: 'Tuyển sinh',
    slides: [{ title: 'Tóm tắt', bullets: ['Báo cáo tuyển sinh.'] }],
  };
  await assert.rejects(service.render({ id, lease: retry.work.lease, presentation }), {
    status: 409,
  });
  service.finish({ id, lease: retry.work.lease, result: { status: 'authoring' } });
  await assert.rejects(service.render({ id, lease: start.work.lease, presentation }), {
    status: 409,
  });
  const file = await service.render({ id, lease: retry.work.lease, presentation });
  assert.equal(Buffer.from(file.data, 'base64').readUInt32LE(0), 0x04034b50);
  const result = {
    status: 'ready',
    title: 'Tuyển sinh',
    ...file,
    sources: [
      { title: 'Source A', url: 'https://example.test/source-a' },
      { title: 'Source B', url: 'https://example.test/source-b' },
    ],
    worker: { provider: 'codex', sessionId: 'sess_deckfixture0001', report: 'Đã xuất PowerPoint.' },
  };
  assert.throws(
    () =>
      service.finish({
        id,
        lease: retry.work!.lease,
        result: { ...result, sha256: '0'.repeat(64) },
      }),
    { status: 400 },
  );
  assert.equal(service.finish({ id, lease: retry.work.lease, result }).accepted, true);
  assert.equal(read().deck.worker?.sessionId, result.worker.sessionId);
  const downloaded = service.execute('owner', { action: 'download', id });
  assert('data' in downloaded);
  assert.equal(downloaded.data, result.data);
});

test('Sade uses an eligible author, avoids a busy desktop, and can reassign a failed attempt', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  let now = 1000;
  const decks = new SadeDecks(store, () => now);
  const start = (prompt: string, deviceId: string, local: boolean) => {
    const id = randomUUID();
    const result = decks.execute(
      'owner',
      { action: 'start', id, prompt, ...(local ? { localAuthor: 'claude-code' } : {}) },
      deviceId,
    );
    assert('work' in result && result.work);
    return result.work;
  };
  const task = ({ id, lease }: { id: string; lease: string }, taskId = randomUUID()) => ({
    action: 'assign',
    id,
    lease,
    taskId,
    input: { instructions: 'Author a deck', brief: '{}', schema: '{}' },
  });
  const first = start('Soạn file PPT về thư viện', 'desk', true);
  const firstTask = task(first);
  assert.deepEqual(decks.runWorker(firstTask), { provider: 'claude-code' });
  assert.deepEqual(decks.runWorker(firstTask), { provider: 'claude-code' });
  const poll = { action: 'worker-poll', runnerId: randomUUID() };
  assert.deepEqual(decks.execute('owner', poll, 'other-desk'), { active: false });
  const assignment = decks.execute('owner', poll, 'desk');
  assert('assignment' in assignment && assignment.assignment?.taskId === firstTask.taskId);
  assert.deepEqual(decks.execute('owner', { ...poll, runnerId: randomUUID() }, 'desk'), {
    active: true,
  });
  now++;
  const second = start('Tạo PPT về triển lãm tháng sau', 'desk', true);
  assert.deepEqual(decks.runWorker(task(second)), { provider: 'codex' });
  assert.throws(
    () =>
      decks.execute(
        'owner',
        {
          action: 'worker-result',
          id: first.id,
          taskId: firstTask.taskId,
          runnerId: poll.runnerId,
          result: { status: 'unavailable' },
        },
        'other-desk',
      ),
    { status: 404 },
  );
  const report = {
    action: 'worker-result',
    id: first.id,
    taskId: firstTask.taskId,
    runnerId: poll.runnerId,
    result: { status: 'unavailable' },
  };
  assert.deepEqual(decks.execute('owner', report, 'desk'), { accepted: true });
  assert.deepEqual(
    decks.runWorker({
      action: 'result',
      id: first.id,
      lease: first.lease,
      taskId: firstTask.taskId,
    }),
    { status: 'unavailable' },
  );
  assert.deepEqual(decks.runWorker(task(first)), { provider: 'codex' });
  assert.deepEqual(decks.execute('owner', report, 'desk'), { accepted: false });
  const read = decks.execute('owner', { action: 'read', id: first.id });
  assert('deck' in read);
  assert.deepEqual(
    read.deck.assignments?.map(({ provider }) => provider),
    ['claude-code', 'codex'],
  );
  assert.deepEqual(decks.runWorker(task(first)), { provider: null });
  const offline = start('Build a deck for the spring program', 'offline', false);
  assert.deepEqual(decks.runWorker(task(offline)), { provider: 'codex' });
});

test('after a desktop author becomes unavailable, Codex must export and report a valid deck', async () => {
  const sources = ['https://example.test/annual', 'https://example.test/quarter'];
  const brief = {
    scope: 'Campus cafe in 2026',
    findings: [
      { fact: 'The cafe opened in March.', references: [1] },
      { fact: 'It served 350 students in Q3.', references: [2] },
      { fact: 'Orders were collected at two counters.', references: [1, 2] },
    ],
    sources: sources.map((url, index) => ({ url, title: 'Campus report ' + index })),
  };
  const title = 'Campus cafe in 2026';
  const args = {
    title,
    slides: ['Scope', 'Throughput', 'Operations'].map((label) => ({
      title: label,
      bullets: [
        { text: 'The cafe opened in March.', evidence: ['E1'] },
        { text: 'It served 350 students in Q3.', evidence: ['E2'] },
      ],
    })),
  };
  const sessionId = 'sess_deckfixture0001';
  const turn = 'turn_deckfixture0001';
  const firstTurn = 'turn_deckfixture0000';
  const badCall = 'exec_deckfixture0000';
  const call = 'exec_deckfixture0001';
  const calls: string[] = [];
  const duplicateCall = 'exec_deckfixture0002';
  let exported = 0;
  let audits = 0;
  let rejected = false;
  let revised = false;
  let assignments = 0;
  let desktopAttempts = 0;
  const transport: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    calls.push((init?.method || 'GET') + ' ' + path);
    const body = init?.body && JSON.parse(String(init.body));
    if (path === '/v1/responses') {
      const searching = Boolean(body.tools);
      if (!searching) audits++;
      return Response.json({
        model: 'gpt-6-luna',
        status: 'completed',
        error: null,
        incomplete_details: null,
        usage: null,
        output: [
          ...(searching
            ? [{ type: 'web_search_call', action: { sources: sources.map((url) => ({ url })) } }]
            : []),
          {
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify(searching ? brief : { accepted: true, feedback: '' }),
              },
            ],
          },
        ],
      });
    }
    if (path.endsWith('/events')) {
      if (body.events[0].type === 'agent.session.input.message') {
        assert(rejected && !revised);
        revised = true;
        return new Response(null, { status: 204 });
      }
      assert.equal(body.events[0].type, 'agent.session.input.tool_result');
      if (!revised) {
        assert.equal(body.events[0].call_id, badCall);
        assert.equal(body.events[0].success, false);
        rejected = true;
        return new Response(null, { status: 204 });
      }
      assert.equal(body.events[0].turn_id, turn);
      assert.equal(body.events[0].call_id, exported === 0 ? call : duplicateCall);
      assert.equal(body.events[0].success, true);
      exported++;
      return new Response(null, { status: 204 });
    }
    if (path.endsWith('/turns/' + turn)) return Response.json({ id: turn, status: 'completed' });
    if (path.endsWith('/items'))
      return Response.json({
        data: [
          {
            type: 'message',
            role: 'assistant',
            phase: 'final_answer',
            turn_id: turn,
            content: [{ type: 'output_text', text: 'I exported the campus cafe slides.' }],
          },
        ],
      });
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    const created = path === '/v1/agents/sessions';
    if (created) {
      assert.equal(body.environment.type, 'none');
      assert.equal(body.agent.model, 'gpt-6-luna');
      assert.equal(body.agent.tools[1].name, 'render_powerpoint');
    }
    return Response.json({
      id: sessionId,
      agent: { model: 'gpt-6-luna' },
      status: created
        ? 'in_progress'
        : (rejected && !revised) || exported === 2
          ? 'idle'
          : 'requires_action',
      required_actions:
        created || (rejected && !revised) || exported === 2
          ? []
          : [
              {
                type: 'function_call',
                call_id: !revised ? badCall : exported === 0 ? call : duplicateCall,
                turn_id: revised ? turn : firstTurn,
                name: 'render_powerpoint',
                arguments: revised ? args : { ...args, title: '' },
              },
            ],
    });
  };
  const result = await generateSadeDeck(
    {
      id: randomUUID(),
      lease: randomUUID(),
      date: '2026-11-21T08:00:00.000Z',
      prompt: 'Make a PowerPoint for the campus cafe year-in-review',
    },
    {
      apiKey: 'fixture',
      fetch: transport,
      pollMs: 1,
      async assign() {
        return ++assignments === 1 ? 'claude-code' : 'codex';
      },
      async localResult() {
        desktopAttempts++;
        return { status: 'unavailable' };
      },
      async render(presentation) {
        const bytes = await renderSadePowerPoint(presentation);
        return {
          data: bytes.toString('base64'),
          sha256: createHash('sha256').update(bytes).digest('hex'),
        };
      },
    },
  );
  assert.equal(result.worker.report, 'I exported the campus cafe slides.');
  assert.equal(result.worker.sessionId, sessionId);
  assert.equal(result.title, title);
  assert.equal(assignments, 2);
  assert.equal(desktopAttempts, 1);
  assert(rejected && revised);
  assert.equal(exported, 2);
  assert.equal(audits, 1);
  assert.equal(Buffer.from(result.data, 'base64').readUInt32LE(0), 0x04034b50);
  assert.equal(calls.at(-1), 'DELETE /v1/agents/sessions/' + sessionId);
});
