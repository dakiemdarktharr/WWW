import { sampleWallet } from './wallet';

/** Answers the site's requests from memory. Reloading the file starts over. */
const release = (file: string) => ({ available: true, url: file });
const windows = '/downloads/Kivuno-0.9.21-Setup.exe';
const token = '0x5425890298aed601595a70AB815c96711a31Bc65';
const treasury = '0x2222222222222222222222222222222222222222';
const contract = '0x3333333333333333333333333333333333333333';
const days30 = 30 * 86_400_000;

let user: { id: string; name: string; email: string } | null = null;
let tier: 'free' | 'plus' | 'max' = 'free';
let paidUntil: string | null = null;
let trial = false;
let tried = false;
let order: Record<string, unknown> | null = null;

const summary = () => ({
  account: user,
  wallet: sampleWallet,
  tier,
  paidUntil,
  trial: { active: trial, eligible: !tried && tier === 'free' },
  available: true,
  paymentAvailable: true,
  config: {
    mode: 'sponsored-demo',
    available: true,
    chainId: 43113,
    tokenAddress: token,
    treasury,
    treasuryAddress: treasury,
    contractAddress: contract,
    sponsoredContractAddress: contract,
  },
});

function answer(path: string, body: Record<string, string>): unknown {
  switch (path) {
    case '/api/auth/get-session':
      return { user };
    case '/api/session':
      return { token: 'sample' };
    case '/api/auth/sign-in/email':
    case '/api/auth/sign-up/email':
      // Whatever was typed is dropped here: the sample account is always the same one.
      user = { id: 'sample', name: 'Sample', email: 'sample@kivuno.demo' };
      return { user };
    case '/api/auth/sign-out':
      user = null;
      return { success: true };
    case '/api/auth/request-password-reset':
      return { status: true };
    case '/api/desktop/release':
      return {
        version: '0.9.21',
        ...release(windows),
        platforms: {
          windows: release(windows),
          linux: release('/downloads/Kivuno-0.9.21-linux-x64.tar.gz'),
          macos: release(
            'https://github.com/dakiemdarktharr/WWW/releases/download/v0.9.21/Kivuno-0.9.21-macOS-arm64.dmg',
          ),
        },
      };
    case '/api/billing/summary':
      return summary();
    case '/api/billing/profiles':
      return { limit: tier === 'max' ? null : tier === 'plus' ? 10 : 3, tier, profiles: [] };
    case '/api/billing/trial':
      tier = body.plan as 'plus' | 'max';
      trial = tried = true;
      paidUntil = new Date(Date.now() + days30).toISOString();
      return summary();
    case '/api/billing/demo/order':
      order = {
        id: 'sample-' + Date.now(),
        plan: body.plan,
        status: 'quoted',
        actualUsdc: 0,
        simulatedUsdc: body.plan === 'plus' ? 2 : 6,
        txHash: null,
        paidUntil: null,
        protocol: 'kivuno-plans-sponsored-v3',
        wallet: sampleWallet,
        token,
        treasury,
        contract,
        previousPlan: 0,
        previousPaidUntil: 0,
        createdAt: Date.now(),
      };
      return order;
    case '/api/billing/demo/confirm':
      tier = order!.plan as 'plus' | 'max';
      trial = false;
      paidUntil = new Date(Date.now() + days30).toISOString();
      return (order = { ...order, status: 'confirmed', paidUntil });
    case '/api/billing/demo/status':
      return order;
  }
}

const network = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!path.startsWith('/api/')) return network(input, init);
  const waits = init?.method === 'POST' ? 500 : 60;
  await new Promise((done) => setTimeout(done, waits));
  init?.signal?.throwIfAborted();
  const value = answer(path.split('?')[0], JSON.parse(String(init?.body ?? '{}')));
  return value
    ? Response.json(value)
    : Response.json({ error: 'This step needs the live site.' }, { status: 404 });
};
