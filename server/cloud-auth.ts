import { DatabaseSync } from 'node:sqlite';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders } from 'better-auth/node';
import type { IncomingHttpHeaders } from 'node:http';
import { z } from 'zod';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { MongoClient } from 'mongodb';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import type { BetterAuthOptions } from 'better-auth';
import type { AccountMailSender } from './account-mail.ts';
import { passwordChangedEmail, resetEmail } from './reset-email.ts';
import { clientNetwork } from './security.ts';

const ownerEmail = 'owner@relay.invalid';
const signup = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.email().trim().toLowerCase().max(254),
    password: z.string().min(12).max(128),
  })
  .strict();

export type CloudUser = { id: string; name: string; email: string };

// Per client, so one caller cannot use up the shared registration capacity.
const signupPerMinute = 3;
const signupPerDay = 10;

/** Fixed-window counter held in memory. Keys are stored only as keyed hashes. */
function windowLimiter(secret: string) {
  const entries = new Map<string, { count: number; until: number }>();
  return (key: string, max: number, duration: number) => {
    const now = Date.now();
    for (const [id, entry] of entries) if (entry.until <= now) entries.delete(id);
    const digest = createHmac('sha256', secret).update(key).digest('hex');
    const entry = entries.get(digest) || { count: 0, until: now + duration };
    if (entries.size >= 5000 && !entries.has(digest)) return false;
    entries.set(digest, entry);
    return ++entry.count <= max;
  };
}

/**
 * Accounts created per client in the last day. Saved beside the workspace state because
 * the hosted coordinator restarts often and would otherwise forget the count.
 */
function signupLedger(file: string, secret: string) {
  const day = 24 * 60 * 60_000;
  let entries: [string, number][] = [];
  try {
    const saved: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (Array.isArray(saved))
      entries = saved.filter(
        (entry): entry is [string, number] =>
          Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number',
      );
  } catch {
    // A missing or damaged ledger only resets the daily allowance.
  }
  const save = () => {
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify(entries), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    } catch {
      // The in-memory count still applies until the next restart.
    }
  };
  /** Holds a slot while the account is created; call the result to give it back. */
  return (client: string) => {
    const now = Date.now();
    entries = entries.filter(([, at]) => now - at < day);
    const key = createHmac('sha256', secret).update(`signup:${client}`).digest('hex');
    if (entries.filter(([owner]) => owner === key).length >= signupPerDay) return null;
    const entry: [string, number] = [key, now];
    entries.push(entry);
    save();
    return () => {
      entries = entries.filter((item) => item !== entry);
      save();
    };
  };
}

export interface CloudAccess {
  origin: string;
  gatewaySecret: string;
  auth: Awaited<ReturnType<typeof createCloudIdentity>>;
  expiresAt?: string;
}

export async function createCloudIdentity(options: {
  directory: string;
  origin: string;
  secret: string;
  bootstrapPassword: string;
  mongodbUri?: string;
  mongodbDatabase?: string;
  sendMail?: AccountMailSender;
}) {
  if (options.secret.length < 32 || options.bootstrapPassword.length < 20)
    throw new Error('Cloud authentication requires persistent strong secrets.');
  let sqlite: DatabaseSync | undefined;
  let mongo: MongoClient | undefined;
  let database: BetterAuthOptions['database'];
  if (options.mongodbUri) {
    const databaseName = options.mongodbDatabase || 'kivuno_identity';
    if (!/^[a-zA-Z0-9_-]{1,63}$/.test(databaseName))
      throw new Error('Invalid identity database name.');
    // Atlas production connections require TLS and certificate verification. A replica set
    // is mandatory because password/token/session writes share one transaction.
    if (
      !options.mongodbUri.startsWith('mongodb+srv://') ||
      /(?:[?&])(?:tls|ssl)=false|(?:[?&])tls(?:Insecure|AllowInvalidCertificates|AllowInvalidHostnames)=true/i.test(
        options.mongodbUri,
      )
    )
      throw new Error('Identity storage requires a verified TLS MongoDB Atlas connection.');
    try {
      mongo = new MongoClient(options.mongodbUri, {
        tls: true,
        tlsAllowInvalidCertificates: false,
        tlsAllowInvalidHostnames: false,
        maxPoolSize: 8,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 10_000,
        connectTimeoutMS: 10_000,
        // The patched driver ignores timeoutMS, so bound each wait on the pool and socket.
        socketTimeoutMS: 15_000,
        waitQueueTimeoutMS: 15_000,
      });
      await mongo.connect();
      await mongo.db(databaseName).command({ ping: 1 });
      database = mongodbAdapter(mongo.db(databaseName), { client: mongo, transaction: true });
    } catch {
      await mongo?.close().catch(() => {});
      throw new Error('Secure identity database is unavailable. No local fallback was opened.');
    }
  } else {
    sqlite = new DatabaseSync(path.join(options.directory, 'identity.db'));
    sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=10000;');
    database = sqlite;
  }
  const pendingMail = new Set<Promise<unknown>>();
  let deliveryFailures = 0;
  const background = (promise: Promise<unknown>) => {
    const handled = promise
      .catch(() => {
        deliveryFailures++;
      })
      .finally(() => pendingMail.delete(handled));
    pendingMail.add(handled);
  };
  let revokeDesktop: (id: string) => void = () => {};
  const common = {
    database,
    secret: options.secret,
    baseURL: options.origin,
    basePath: '/api/auth',
    trustedOrigins: [options.origin],
    advanced: {
      useSecureCookies: options.origin.startsWith('https:'),
      ipAddress: { ipAddressHeaders: ['x-relay-client-ip'] },
      backgroundTasks: { handler: background },
    },
    verification: { storeIdentifier: 'hashed' as const },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 12 },
    rateLimit: { enabled: true, window: 60, max: 20, storage: 'database' as const },
    logger: { disabled: true },
  };
  // Bootstrap is private. Its immutable database ID alone retains access to the
  // legacy hosted workspace; public users only get their own desktop identities.
  const bootstrap = betterAuth({ ...common, emailAndPassword: { enabled: true } });
  if (sqlite) {
    const { runMigrations } = await getMigrations(bootstrap.options);
    await runMigrations();
  }
  const context = await bootstrap.$context;
  if (!(await context.internalAdapter.findUserByEmail(ownerEmail)))
    await bootstrap.api.signUpEmail({
      body: {
        email: ownerEmail,
        password: options.bootstrapPassword,
        name: 'Workspace owner',
      },
    });
  const owner = (await context.internalAdapter.findUserByEmail(ownerEmail))!.user;
  const auth = betterAuth({
    ...common,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 15 * 60,
      revokeSessionsOnPasswordReset: true,
      ...(options.sendMail
        ? {
            sendResetPassword: async ({
              user,
              token,
            }: {
              user: { email: string };
              token: string;
            }) => {
              if (user.email.endsWith('.invalid')) return;
              const url = `${options.origin}/reset-password#token=${encodeURIComponent(token)}`;
              try {
                await options.sendMail!({ to: user.email, ...resetEmail(url, options.origin) });
              } catch {
                deliveryFailures++;
                throw new Error('Account email delivery failed.');
              }
            },
          }
        : {}),
      onPasswordReset: async ({ user }: { user: { id: string; email: string } }) => {
        revokeDesktop(user.id === owner.id ? 'workspace-owner' : user.id);
        // Reset links only travel by email, so finishing one proves control of the address.
        // The new password and revoked sessions also shut out whoever registered it first.
        try {
          await context.internalAdapter.updateUser(user.id, { emailVerified: true });
        } catch {
          // The password already changed; another reset can record the verification.
        }
        if (options.sendMail)
          background(options.sendMail({ to: user.email, ...passwordChangedEmail(options.origin) }));
      },
    },
  });
  let pendingRegistrations = 0;
  let registrationWindow = { at: Date.now(), attempts: 0 };
  const limit = windowLimiter(options.secret);
  const signupAttempt = windowLimiter(options.secret);
  const reserveSignup = signupLedger(
    path.join(options.directory, 'signup-limits.json'),
    options.secret,
  );
  const currentUser = async (headers: IncomingHttpHeaders): Promise<CloudUser | null> => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(headers) });
    if (!session?.user) return null;
    return {
      id: session.user.id === owner.id ? 'workspace-owner' : session.user.id,
      name: session.user.name,
      email: session.user.email,
    };
  };
  return {
    async handler(request: Request) {
      const route = new URL(request.url).pathname;
      const methods: Record<string, string> = {
        '/api/auth/get-session': 'GET',
        '/api/auth/sign-in/email': 'POST',
        '/api/auth/sign-up/email': 'POST',
        '/api/auth/sign-out': 'POST',
        '/api/auth/request-password-reset': 'POST',
        '/api/auth/reset-password': 'POST',
      };
      if (methods[route] !== request.method)
        return Response.json({ message: 'Account operation unavailable.' }, { status: 404 });
      if (request.method === 'POST' && request.headers.get('origin') !== options.origin)
        return Response.json(
          { message: 'A verified application origin is required.' },
          { status: 403 },
        );
      if (route === '/api/auth/request-password-reset' || route === '/api/auth/reset-password') {
        const payload = await request
          .clone()
          .json()
          .catch(() => null);
        const requesting = route === '/api/auth/request-password-reset';
        const input = (
          requesting
            ? z.object({ email: z.email().trim().toLowerCase().max(254) }).strict()
            : z
                .object({
                  token: z
                    .string()
                    .min(20)
                    .max(128)
                    .regex(/^[a-zA-Z0-9_-]+$/),
                  newPassword: z.string().min(12).max(128),
                })
                .strict()
        ).safeParse(payload);
        if (!input.success || new URL(request.url).search)
          return Response.json(
            { code: 'INVALID_RECOVERY_INPUT', message: 'Check the recovery details.' },
            { status: 400 },
          );
        const suppliedIp = request.headers.get('x-relay-client-ip') || '';
        const ip = isIP(suppliedIp) ? suppliedIp : 'unknown';
        if (
          !limit(`ip:${ip}`, 20, 15 * 60_000) ||
          (requesting && !limit(`email:${(input.data as { email: string }).email}`, 5, 60 * 60_000))
        )
          return Response.json(
            { code: 'RECOVERY_RATE_LIMIT', message: 'Wait before trying again.' },
            { status: 429, headers: { 'Retry-After': '900' } },
          );
        if (requesting && (!options.sendMail || !options.origin.startsWith('https:')))
          return Response.json(
            {
              code: 'RECOVERY_UNAVAILABLE',
              message: 'Password recovery email is not configured yet.',
            },
            { status: 503 },
          );
        if (requesting && pendingMail.size >= 100)
          return Response.json(
            { code: 'RECOVERY_BUSY', message: 'Try again later.' },
            { status: 503 },
          );
        const response = await auth.handler(
          new Request(request.url, {
            method: 'POST',
            headers: request.headers,
            body: JSON.stringify(input.data),
          }),
        );
        if (requesting && response.ok)
          return Response.json(
            {
              status: true,
              message:
                'Request received. If the account exists, check its inbox for a recovery link.',
            },
            { status: 202 },
          );
        return response;
      }
      if (route !== '/api/auth/sign-up/email') return auth.handler(request);
      const input = signup.safeParse(
        await request
          .clone()
          .json()
          .catch(() => null),
      );
      if (!input.success)
        return Response.json(
          { message: 'Use a name, valid email and a password with 12–128 characters.' },
          { status: 400 },
        );
      if (
        input.data.email.endsWith('@relay.invalid') ||
        input.data.email.endsWith('@kivuno.invalid')
      )
        return Response.json({ message: 'This email domain is reserved.' }, { status: 400 });
      // Set by the authenticated gateway from the platform's own client address.
      const client = clientNetwork(request.headers.get('x-relay-client-ip'));
      if (client && !signupAttempt(client, signupPerMinute, 60_000))
        return Response.json(
          { code: 'SIGNUP_RATE_LIMIT', message: 'Wait a minute before trying again.' },
          { status: 429, headers: { 'Retry-After': '60' } },
        );
      if (Date.now() - registrationWindow.at >= 60_000)
        registrationWindow = { at: Date.now(), attempts: 0 };
      const count = await context.adapter.count({ model: 'user' });
      if (registrationWindow.attempts >= 5 || count + pendingRegistrations >= 200)
        return Response.json(
          { message: 'Free registration capacity reached. Try again later.' },
          { status: 429, headers: { 'Retry-After': '60' } },
        );
      const release = client ? reserveSignup(client) : undefined;
      if (release === null)
        return Response.json(
          {
            code: 'SIGNUP_DAILY_LIMIT',
            message: 'This network created too many accounts today. Try again tomorrow.',
          },
          { status: 429, headers: { 'Retry-After': '86400' } },
        );
      registrationWindow.attempts++;
      pendingRegistrations++;
      let created = false;
      try {
        const response = await auth.handler(
          new Request(request.url, {
            method: request.method,
            headers: request.headers,
            body: JSON.stringify(input.data),
          }),
        );
        created = response.ok;
        return response;
      } finally {
        pendingRegistrations--;
        if (!created) release?.();
      }
    },
    currentUser,
    // Present only when a mail sender lets address owners verify themselves.
    ...(options.sendMail ? { emailVerification: true } : {}),
    /**
     * Resolves an account ID, or an email address whose owner proved control of it.
     * Anyone can register someone else's address, so an unverified one names nobody.
     * The bootstrap owner's reserved address cannot be registered by anyone else.
     */
    async findUser(account: string): Promise<CloudUser | null> {
      let row;
      if (account.includes('@')) {
        row = (await context.internalAdapter.findUserByEmail(account.toLowerCase()))?.user;
        if (row && row.id !== owner.id && row.emailVerified !== true) return null;
      } else
        row = await context.internalAdapter.findUserById(
          account === 'workspace-owner' ? owner.id : account,
        );
      return row
        ? {
            id: row.id === owner.id ? 'workspace-owner' : String(row.id),
            name: String(row.name),
            email: String(row.email),
          }
        : null;
    },
    async authorized(headers: IncomingHttpHeaders) {
      return (await currentUser(headers))?.id === 'workspace-owner';
    },
    onPasswordReset(listener: (id: string) => void) {
      revokeDesktop = listener;
    },
    async flushMail() {
      await Promise.allSettled([...pendingMail]);
      return { failures: deliveryFailures };
    },
    async close() {
      await Promise.allSettled([...pendingMail]);
      sqlite?.close();
      await mongo?.close();
    },
  };
}
