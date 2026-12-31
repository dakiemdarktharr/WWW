export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** The service did not answer, or a proxy answered for it. This says nothing about the account. */
export const isUnavailable = (cause: unknown) =>
  cause instanceof TypeError ||
  (cause instanceof ApiError && ['CLOUD_UNAVAILABLE', 'NETWORK'].includes(cause.code || ''));
async function request(path: string, init: RequestInit) {
  try {
    return await fetch(path, init);
  } catch {
    // The browser's own words ("Failed to fetch") are not an explanation.
    throw new ApiError('Kivuno cannot be reached. Check your connection and try again.', 'NETWORK');
  }
}

let sessionToken = '';
let sessionPromise: Promise<void> | null = null;
let generation = 0;
export function resetApiSession() {
  generation++;
  sessionToken = '';
  sessionPromise = null;
}
function expired(data: { code?: string }) {
  if (data.code === 'CLOUD_SIGN_IN_REQUIRED') window.dispatchEvent(new Event('relay-auth-expired'));
}

async function session() {
  if (sessionToken) return;
  if (!sessionPromise) {
    const started = generation;
    sessionPromise = request('/api/session', { credentials: 'same-origin' })
      .then(async (response) => {
        // A proxy can answer an outage with an HTML page.
        const data = await response.json().catch(() => ({}));
        if (!response.ok || typeof data.token !== 'string') {
          expired(data);
          throw new ApiError(
            data.error || 'Workspace unavailable. Try again.',
            data.code || (response.ok || response.status >= 500 ? 'CLOUD_UNAVAILABLE' : undefined),
          );
        }
        if (started !== generation)
          throw new Error('Account changed. Open your current workspace.');
        sessionToken = data.token;
      })
      .finally(() => {
        if (started === generation) sessionPromise = null;
      });
  }
  await sessionPromise;
}

export async function api<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
  await session();
  const tokenUsed = sessionToken;
  const send = () =>
    request(`/api${path}`, {
      method: body === undefined ? 'GET' : method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Relay-Token': sessionToken },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  let response = await send();
  // A coordinator restart expires browser cookies and in-memory CSRF tokens.
  // The rejected request has not executed; renew once instead of leaving every
  // session window stuck until the operator reloads it manually.
  if (response.status === 401) {
    if (sessionToken === tokenUsed) sessionToken = '';
    await session();
    response = await send();
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) expired(data);
  if (!response.ok)
    throw new ApiError(
      data.error || `Request failed (${response.status})`,
      data.code || ([502, 503, 504].includes(response.status) ? 'CLOUD_UNAVAILABLE' : undefined),
    );
  return data as T;
}
