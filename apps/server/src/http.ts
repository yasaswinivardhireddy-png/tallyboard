import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { type Dirent, readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { Session, User } from '@tallyboard/core';
import { type Service, USERS } from '@tallyboard/core/service';

const brotli = promisify(brotliCompress);
const deflate = promisify(gzip);

export type HttpOptions = {
  service: Service;
  /** Folder with the built web app. Without it the server only answers /api. */
  webRoot?: string | undefined;
  /** Set when the site is served over HTTPS. */
  secure?: boolean;
  requestsPerMinute?: number;
  /** Per address. A language model may cost money for every question. */
  questionsPerMinute?: number;
  /** Per address, so that nobody gets around the other limits by starting over. */
  sessionsPerMinute?: number;
  /** Set when a proxy in front of the server puts the address of the visitor at the end of X-Forwarded-For. */
  isBehindProxy?: boolean;
};

/**
 * No inline scripts, nothing from other sites, and no script may write HTML from a string. A stored-XSS bug would
 * therefore have nothing to run. A style element needs the nonce of the page, which only our own code can read.
 */
export const contentSecurityPolicy = (nonce?: string): string =>
  [
    "default-src 'none'",
    "script-src 'self'",
    `style-src 'self'${nonce ? ` 'nonce-${nonce}'` : ''}`,
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "require-trusted-types-for 'script'",
  ].join('; ');

const MAX_BODY = 64 * 1024;
const SESSION_HOURS = 12;
const MAX_SESSIONS = 20_000;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

type Asset = { type: string; etag: string; immutable: boolean; plain: Buffer; br?: Buffer; gzip?: Buffer };

/** Reads and compresses the web app once at start, so that serving a file costs almost nothing. */
async function loadAssets(root: string): Promise<Map<string, Asset>> {
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry: Dirent) => entry.isFile());
  const assets = await Promise.all(
    files.map(async (entry): Promise<[string, Asset]> => {
      const file = join(entry.parentPath, entry.name);
      const plain = readFileSync(file);
      const type = TYPES[extname(entry.name)] ?? 'application/octet-stream';
      const url = `/${relative(root, file).split(sep).join('/')}`;
      const asset: Asset = {
        type,
        etag: `"${createHash('sha256').update(plain).digest('base64url').slice(0, 16)}"`,
        // Vite puts a hash of the content in these names, so a file never changes.
        immutable: url.startsWith('/assets/'),
        plain,
      };
      if (/text|json|javascript|svg/.test(type) && plain.length > 1024) {
        asset.br = await brotli(plain, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
        asset.gzip = await deflate(plain, { level: 9 });
      }
      return [url, asset];
    }),
  );
  return new Map(assets);
}

type StoredSession = { user: User; csrfToken: string; expires: number };

/** Counts requests in one-minute windows. */
function createLimiter(max: number) {
  const windows = new Map<string, { until: number; count: number }>();
  return (key: string): boolean => {
    const now = Date.now();
    if (windows.size > 10_000) for (const [k, w] of windows) if (w.until < now) windows.delete(k);
    const current = windows.get(key);
    if (!current || current.until < now) {
      windows.set(key, { until: now + 60_000, count: 1 });
      return true;
    }
    current.count++;
    return current.count <= max;
  };
}

const token = () => randomBytes(32).toString('base64url');

function isSame(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function tooMany(response: ServerResponse, message: string): HttpError {
  response.setHeader('retry-after', '60');
  return new HttpError(429, 'too_many_requests', message);
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'too_large', 'The request is too large.');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return undefined;
  // A form on another site can't send this content type without asking first, so this also blocks a class of CSRF.
  if (!request.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'not_json', 'Send the request as JSON.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json', 'The request is not valid JSON.');
  }
}

export async function createHttpServer(options: HttpOptions): Promise<Server> {
  const { service, secure = false } = options;
  const assets = options.webRoot ? await loadAssets(options.webRoot) : new Map<string, Asset>();
  const sessions = new Map<string, StoredSession>();
  const cookieName = secure ? '__Host-tallyboard' : 'tallyboard';
  const allowRequest = createLimiter(options.requestsPerMinute ?? 1200);
  const allowQuestion = createLimiter(options.questionsPerMinute ?? 30);
  const allowSession = createLimiter(options.sessionsPerMinute ?? 60);

  function addressOf(request: IncomingMessage): string {
    // Only the last entry was written by our own proxy. A visitor can send any others.
    const forwarded = options.isBehindProxy
      ? String(request.headers['x-forwarded-for'] ?? '')
          .split(',')
          .at(-1)
          ?.trim()
      : '';
    return forwarded || request.socket.remoteAddress || '';
  }

  function sessionOf(request: IncomingMessage): [id: string, session: StoredSession] | undefined {
    const cookie = request.headers.cookie?.split('; ').find((part) => part.startsWith(`${cookieName}=`));
    const id = cookie?.slice(cookieName.length + 1);
    const session = id ? sessions.get(id) : undefined;
    if (!id || !session) return undefined;
    if (session.expires < Date.now()) {
      sessions.delete(id);
      return undefined;
    }
    return [id, session];
  }

  function startSession(request: IncomingMessage, response: ServerResponse, user: User): StoredSession {
    if (!allowSession(addressOf(request))) throw tooMany(response, 'Too many new visits from this address. Wait a minute and try again.');
    // A map keeps its order, so this drops the oldest session when a crawler has opened too many.
    if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value as string);
    const id = token();
    const session = { user, csrfToken: token(), expires: Date.now() + SESSION_HOURS * 3_600_000 };
    sessions.set(id, session);
    // Scripts can't read the cookie. Other sites can only make the browser send it by linking here, and links only read.
    response.setHeader(
      'set-cookie',
      `${cookieName}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}${secure ? '; Secure' : ''}`,
    );
    return session;
  }

  const describe = ({ user, csrfToken }: StoredSession): Session => ({
    user,
    users: USERS.map(({ id, name, role }) => ({ id, name, role })),
    csrfToken,
  });

  async function sendJson(request: IncomingMessage, response: ServerResponse, status: number, body: unknown, etag?: string): Promise<void> {
    response.statusCode = status;
    // Always ask again, but answer "not modified" when nothing changed. The ETag contains the user, so a shared
    // computer never shows one person the data of another.
    response.setHeader('cache-control', etag ? 'private, no-cache' : 'no-store');
    if (etag) response.setHeader('etag', etag);
    if (status === 204 || status === 304) {
      response.end();
      return;
    }
    response.setHeader('content-type', 'application/json; charset=utf-8');
    let bytes: Buffer = Buffer.from(JSON.stringify(body));
    if (bytes.length > 1024) {
      const accepted = String(request.headers['accept-encoding'] ?? '');
      response.setHeader('vary', 'accept-encoding');
      if (/\bbr\b/.test(accepted)) {
        bytes = await brotli(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
        response.setHeader('content-encoding', 'br');
      } else if (/\bgzip\b/.test(accepted)) {
        bytes = await deflate(bytes);
        response.setHeader('content-encoding', 'gzip');
      }
    }
    response.setHeader('content-length', bytes.length);
    response.end(bytes);
  }

  async function handleApi(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const method = request.method ?? 'GET';
    const known = sessionOf(request);
    if (!allowRequest(known?.[0] ?? addressOf(request))) throw tooMany(response, 'Too many requests. Wait a minute and try again.');
    if (method === 'GET' && url.pathname === '/api/session') {
      // Demo accounts have no password. A real deployment would send people to single sign-on here.
      return sendJson(request, response, 200, describe(known?.[1] ?? startSession(request, response, USERS[0] as User)));
    }
    if (!known) throw new HttpError(401, 'signed_out', 'Your session has ended. Reload the page.');
    const [id, session] = known;

    if (method !== 'GET') {
      const origin = request.headers.origin;
      // A sandboxed page sends the word "null".
      if (origin && URL.parse(origin)?.host !== request.headers.host)
        throw new HttpError(403, 'wrong_origin', 'This request came from another site.');
    }
    // Reads are checked too. After the account was changed in one tab, the others must not go on under the old name.
    if (!isSame(String(request.headers['x-csrf-token'] ?? ''), session.csrfToken)) {
      throw new HttpError(403, 'csrf', 'Your session has changed. Reload the page and try again.');
    }
    const body = method === 'GET' || method === 'DELETE' ? undefined : await readBody(request);

    if (method === 'POST' && url.pathname === '/api/session') {
      const user = USERS.find((u) => u.id === (body as { userId?: string } | undefined)?.userId);
      if (!user) throw new HttpError(400, 'unknown_user', 'There is no such account.');
      // A new identity gets a new session id, so an id that leaked earlier is worth nothing.
      sessions.delete(id);
      return sendJson(request, response, 200, describe(startSession(request, response, user)));
    }
    if (url.pathname === '/api/ask' && !allowQuestion(addressOf(request))) {
      throw tooMany(response, 'That is a lot of questions. Wait a minute and try again.');
    }
    const result = await service(session.user, {
      method,
      path: url.pathname,
      search: url.search,
      body,
      ifMatch: request.headers['if-match'],
      ifNoneMatch: request.headers['if-none-match'],
    });
    return sendJson(request, response, result.status, result.body, result.etag);
  }

  /**
   * Writes the session into the page, so the first data request can leave as soon as the script runs. JSON in a
   * script element is never executed, and `<` is escaped so that no text in it can close the element.
   */
  async function sendPage(request: IncomingMessage, response: ServerResponse, page: Asset): Promise<void> {
    const session = sessionOf(request)?.[1] ?? startSession(request, response, USERS[0] as User);
    const nonce = token();
    const json = JSON.stringify(describe(session)).replaceAll('<', '\\u003c');
    const head = `<meta name="csp-nonce" nonce="${nonce}"><script type="application/json" id="session">${json}</script>`;
    const html = Buffer.from(page.plain.toString('utf8').replace('<!--session-->', () => head));
    response.setHeader('content-security-policy', contentSecurityPolicy(nonce));
    response.setHeader('content-type', page.type);
    response.setHeader('cache-control', 'private, no-cache');
    response.setHeader('vary', 'accept-encoding');
    const isGzip = /\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''));
    if (isGzip) response.setHeader('content-encoding', 'gzip');
    const bytes = isGzip ? await deflate(html) : html;
    response.setHeader('content-length', bytes.length);
    response.end(request.method === 'HEAD' ? undefined : bytes);
  }

  async function sendAsset(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const page = assets.get('/index.html');
    if (page && (url.pathname === '/index.html' || extname(url.pathname) === '')) return sendPage(request, response, page);
    const asset = assets.get(url.pathname);
    if (!asset) throw new HttpError(404, 'not_found', 'There is nothing at this address.');
    response.setHeader('content-type', asset.type);
    response.setHeader('cache-control', asset.immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
    response.setHeader('etag', asset.etag);
    response.setHeader('vary', 'accept-encoding');
    if (request.headers['if-none-match'] === asset.etag) {
      response.statusCode = 304;
      response.end();
      return;
    }
    const accepted = String(request.headers['accept-encoding'] ?? '');
    const encoding = asset.br && /\bbr\b/.test(accepted) ? 'br' : asset.gzip && /\bgzip\b/.test(accepted) ? 'gzip' : undefined;
    const bytes = (encoding && asset[encoding]) || asset.plain;
    if (encoding) response.setHeader('content-encoding', encoding);
    response.setHeader('content-length', bytes.length);
    response.end(request.method === 'HEAD' ? undefined : bytes);
  }

  return createServer(async (request, response) => {
    response.setHeader('content-security-policy', contentSecurityPolicy());
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('referrer-policy', 'same-origin');
    response.setHeader('cross-origin-opener-policy', 'same-origin');
    response.setHeader('cross-origin-resource-policy', 'same-origin');
    response.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    if (secure) response.setHeader('strict-transport-security', 'max-age=31536000');
    try {
      const url = URL.parse(request.url ?? '/', 'http://localhost');
      if (!url) throw new HttpError(400, 'bad_address', 'This is not a valid address.');
      if (url.pathname === '/healthz') {
        response.end('ok');
      } else if (url.pathname.startsWith('/api/')) {
        await handleApi(request, response, url);
      } else if (request.method === 'GET' || request.method === 'HEAD') {
        await sendAsset(request, response, url);
      } else {
        throw new HttpError(405, 'method_not_allowed', 'This address can only be read.');
      }
    } catch (error) {
      const known = error instanceof HttpError ? error : new HttpError(500, 'internal', 'Something went wrong. Please try again.');
      if (known !== error) console.error(error);
      if (response.headersSent) {
        response.destroy();
        return;
      }
      await sendJson(request, response, known.status, { error: { code: known.code, message: known.message } });
    }
  });
}
