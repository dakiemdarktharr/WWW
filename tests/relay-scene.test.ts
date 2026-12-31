import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const log = { created: 0, disposed: 0 };
Object.assign(globalThis, {
  rendererLog: log,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  cancelAnimationFrame() {},
  requestAnimationFrame: () => 1,
  addEventListener() {},
  removeEventListener() {},
  document: {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    createElement: () => ({ getContext: () => null, style: {} }),
    createElementNS: () => ({ style: {} }),
  },
});
// The scene runs with the real three.js, except for the part that needs a GPU.
const real = import.meta.resolve('three');
const stub = `data:text/javascript,${encodeURIComponent(`
  export * from ${JSON.stringify(real)};
  export class WebGLRenderer {
    constructor() {
      rendererLog.created++;
      this.domElement = { setAttribute() {}, removeEventListener() {}, remove() {} };
      this.shadowMap = {};
    }
    setClearColor() {}
    dispose() { rendererLog.disposed++; }
    getContext() { return { isContextLost: () => false }; }
    forceContextLoss() {}
  }`)}`;
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'three' && context.parentURL?.endsWith('/src/relay/scene.ts')
      ? { url: stub, shortCircuit: true }
      : next(specifier, context),
});

test('leaving the home page while the 3D track loads frees its renderer', async () => {
  const { createRelayScene } = await import('../src/relay/scene.ts');
  const start = (signal: AbortSignal) =>
    createRelayScene(
      {
        root: {},
        host: {},
        stage: () => null,
        labels: {},
        approved: false,
        onEvent() {},
        onLost() {},
      } as unknown as Parameters<typeof createRelayScene>[0],
      signal,
    );
  await assert.rejects(start(AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(log.created, 0);
  const leaving = new AbortController();
  setTimeout(() => leaving.abort(), 0);
  await assert.rejects(start(leaving.signal), { name: 'AbortError' });
  assert.deepEqual(log, { created: 1, disposed: 1 });
});
