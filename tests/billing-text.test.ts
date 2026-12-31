import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { tr } from '../src/billing-text.ts';

test('every Vietnamese billing and wallet error has English text', async () => {
  const missing: string[] = [];
  let checked = 0;
  for (const file of [
    'server/billing.ts',
    'server/sponsored-billing.ts',
    'server/bank-checkout.ts',
    'src/embedded-wallet.ts',
  ]) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const [, text] of source.matchAll(/new (?:Domain)?Error\(\s*(?:tr\()?'([^']+)'/g)) {
      if (!/[ăâđêôơưà-ỹ]/i.test(text)) continue;
      checked++;
      // The English page is the default.
      if (tr(text) === text) missing.push(text);
    }
  }
  assert.ok(checked > 40, `${checked} messages`);
  assert.deepEqual(missing, []);
});
