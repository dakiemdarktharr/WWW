import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PortalLocaleProvider } from '../src/PortalLocale.tsx';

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

test('Plans translates English server errors in Vietnamese and preserves the originals in English', async () => {
  const setLocale = (initialLocale: 'vi' | 'en') =>
    renderToStaticMarkup(createElement(PortalLocaleProvider, { initialLocale, children: null }));
  const source = (
    await Promise.all(
      ['billing', 'bank-proof', 'bank-checkout', 'sponsored-billing'].map((file) =>
        readFile(new URL('../server/' + file + '.ts', import.meta.url), 'utf8'),
      ),
    )
  ).join('\n');
  const messages = [...source.matchAll(/(?:new DomainError\(\s*|error: )'([^']+)'/g)]
    .map(([, text]) => text)
    .filter((text) => /^[ -~]+$/.test(text));
  messages.push(
    'This plan supports up to 3 active profiles.',
    'Use a name, valid email and a password with 12–128 characters.',
  );
  messages.push(
    'Request failed (403)',
    // Responses from the request guards, session refresh, registration and bank form.
    'Missing or invalid local request token.',
    'Your local session expired. Reload the workspace.',
    'Use the authenticated workspace gateway.',
    'Use the canonical RELAY website for sign-in and machine connections.',
    'Cross-origin requests are not allowed.',
    'A verified workspace origin is required.',
    'Cross-site requests are not allowed.',
    'RELAY only accepts requests to its local address.',
    'Use application/json for workspace changes.',
    'Open this workspace in RELAY Desktop.',
    'A verified application origin is required.',
    'Failed to create user',
    'Failed to create session',
    'Invalid origin',
    'Missing or null Origin',
    'Account operation unavailable.',
    'accountNumber: Too big: expected string to have <=40 characters; reference: Too big: expected string to have <=80 characters',
    'id: Invalid UUID',
    'accountNumber: Too big: expected string to have <=40 characters',
    'reference: Too big: expected string to have <=80 characters',
    'amountVnd: Too big: expected int to be <=9007199254740991; amountVnd: Too big: expected int to be <=9007199254740991',
    'This email domain is reserved.',
    'User already exists. Use another email.',
  );
  assert.ok(messages.length > 50);
  setLocale('vi');
  try {
    assert.deepEqual(
      messages.filter((text) => !/[ăâđêôơưà-ỹ]/i.test(tr(text))),
      [],
    );
    assert.equal(
      tr('This plan supports up to 3 active profiles.'),
      'Gói này hỗ trợ tối đa 3 hồ sơ đang hoạt động.',
    );
    assert.equal(
      tr('Too many billing requests. Try again later.'),
      'Có quá nhiều yêu cầu thanh toán. Hãy thử lại sau.',
    );
    assert.equal(
      tr('Missing or invalid local request token.'),
      'Phiên làm việc đã thay đổi. Tải lại trang rồi thử lại.',
    );
    assert.equal(
      tr(
        'accountNumber: Too big: expected string to have <=40 characters; reference: Too big: expected string to have <=80 characters',
      ),
      'Số tài khoản nhận không được dài quá 40 ký tự. Nội dung chuyển khoản không được dài quá 80 ký tự.',
    );
    assert.equal(tr('Unrecognized message'), 'Unrecognized message');
  } finally {
    setLocale('en');
  }
  for (const text of messages) assert.equal(tr(text), text);
});
