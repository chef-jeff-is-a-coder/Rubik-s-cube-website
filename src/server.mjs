// src/server.mjs: the health check, the page's files, and the signed-in person's username and solves.
//
//   GET    /api/me                      { username }            (null until one is chosen)
//   PUT    /api/me                      { username }            400 invalid_username, 409 username_taken
//   GET    /api/solves?mode=solves      [solve, ...] oldest first
//   POST   /api/solves                  { mode, solves: [...] } adds up to 1000, skipping ids already saved
//   DELETE /api/solves/<id>             one solve
//   DELETE /api/solves?mode=oll         every solve of that mode ("Reset session")
//
// Every /api route needs a signed-in session; a username is needed for everything but /api/me.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const CLIENT_FILES = Object.freeze({
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/last-layer.js': ['last-layer.js', 'text/javascript; charset=utf-8'],
  '/notation-demo.js': ['notation-demo.js', 'text/javascript; charset=utf-8'],
  '/training.css': ['training.css', 'text/css; charset=utf-8'],
  '/logo.png': ['logo.png', 'image/png'],
});

const BODY_LIMIT = 600_000;
const BATCH_LIMIT = 1000;
const MODES = new Set(['solves', 'oll', 'pll']);
const USERNAME = /^[A-Za-z0-9_-]{3,20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROW_ROUTE = /^\/api\/solves\/([0-9a-fA-F-]{36})$/;
const EARLIEST = Date.UTC(2000, 0, 1);

const readBody = async (request) => {
  request.setEncoding('utf8');
  let text = '';
  let bytes = 0;
  for await (const chunk of request) {
    bytes += Buffer.byteLength(chunk);
    if (bytes <= BODY_LIMIT) text += chunk;
  }
  if (bytes > BODY_LIMIT) throw Object.assign(new Error('body_too_large'), { status: 413 });
  return text;
};

function abortSignalOf(request, response) {
  const own = Object.hasOwn(request, 'signal') ? request.signal : undefined;
  if (own) return own;
  const controller = new AbortController();
  response.once('close', () => {
    if (!response.writableFinished) controller.abort();
  });
  return controller.signal;
}

// One posted solve as the page keeps it: { id, time (seconds), scramble, caseId, date }.
function solveFrom(posted) {
  if (!posted || typeof posted !== 'object' || !UUID.test(String(posted.id))) return null;
  const timeMs = Math.round(Number(posted.time) * 1000);
  if (!Number.isFinite(timeMs) || timeMs < 1 || timeMs > 3_600_000) return null;
  const scramble = posted.scramble ? String(posted.scramble).slice(0, 300) : null;
  const caseId = posted.caseId ? String(posted.caseId).slice(0, 40) : null;
  const when = Date.parse(posted.date);
  const date = Number.isFinite(when) && when >= EARLIEST && when <= Date.now() + 86_400_000
    ? new Date(when).toISOString()
    : new Date().toISOString();
  return { id: String(posted.id).toLowerCase(), timeMs, scramble, caseId, date };
}

export function createAppServer({ db, userIdOf }) {
  return createServer(async (request, response) => {
    const signal = abortSignalOf(request, response);
    signal.addEventListener('abort', () => response.destroy(), { once: true });
    const send = (status, body) => {
      if (response.destroyed) return;
      response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    const noContent = () => {
      if (!response.destroyed) response.writeHead(204, { 'cache-control': 'no-store' }).end();
    };
    const readJson = async () => {
      if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
        throw Object.assign(new Error('json_required'), { status: 415 });
      }
      return JSON.parse(await readBody(request));
    };
    try {
      let url = null;
      try {
        url = new URL(request.url, 'http://localhost');
      } catch {}
      const pathname = url?.pathname ?? null;

      if (request.method === 'GET' && pathname === '/health') {
        return (await db.reachable()) ? send(200, { ok: true }) : send(503, { ok: false });
      }
      if (request.method === 'GET' && Object.hasOwn(CLIENT_FILES, pathname)) {
        const [file, type] = CLIENT_FILES[pathname];
        try {
          const body = await readFile(new URL(`../client/${file}`, import.meta.url));
          if (!response.destroyed) response.writeHead(200, { 'content-type': type }).end(body);
          return;
        } catch (error) {
          if (error?.code === 'ENOENT') return send(404, { error: 'not_found' });
          throw error;
        }
      }
      if (!pathname?.startsWith('/api/')) return send(404, { error: 'not_found' });

      const user = await userIdOf(request);
      if (user === null) return send(401, { error: 'sign_in_required' });
      const host = process.env.APP_PUBLIC_HOST;
      if (request.method !== 'GET' && request.headers.origin && host && request.headers.origin !== `https://${host}`) {
        return send(403, { error: 'origin_refused' });
      }

      if (pathname === '/api/me') {
        if (request.method === 'GET') return send(200, { username: await db.username(user) });
        if (request.method === 'PUT') {
          const username = String((await readJson())?.username ?? '').trim();
          if (!USERNAME.test(username)) return send(400, { error: 'invalid_username' });
          const outcome = await db.setUsername(user, username);
          return outcome === 'taken' ? send(409, { error: 'username_taken' }) : send(200, { username });
        }
        return send(405, { error: 'method_not_allowed' });
      }

      if (!(await db.username(user))) return send(403, { error: 'username_required' });

      const row = ROW_ROUTE.exec(pathname);
      if (row && request.method === 'DELETE') {
        return (await db.deleteSolve(user, row[1].toLowerCase())) ? noContent() : send(404, { error: 'not_found' });
      }
      if (pathname === '/api/solves') {
        if (request.method === 'GET' || request.method === 'DELETE') {
          const mode = url.searchParams.get('mode');
          if (!MODES.has(mode)) return send(400, { error: 'invalid_mode' });
          if (request.method === 'GET') return send(200, await db.listSolves(user, mode));
          await db.clearMode(user, mode);
          return noContent();
        }
        if (request.method === 'POST') {
          const posted = await readJson();
          if (!MODES.has(posted?.mode)) return send(400, { error: 'invalid_mode' });
          if (!Array.isArray(posted.solves) || posted.solves.length > BATCH_LIMIT) return send(400, { error: 'invalid_solves' });
          const solves = posted.solves.map(solveFrom);
          if (solves.some((solve) => solve === null)) return send(400, { error: 'invalid_solve' });
          return send(200, { added: await db.addSolves(user, posted.mode, solves) });
        }
      }
      send(404, { error: 'not_found' });
    } catch (error) {
      if (error?.status === 413) return send(413, { error: 'body_too_large' });
      if (error?.status === 415) return send(415, { error: 'json_required' });
      const refused = error instanceof SyntaxError ? 'invalid_json' : error?.code === '23514' ? 'invalid_solve' : null;
      if (refused === null) console.error(error);
      send(refused === null ? 500 : 400, { error: refused ?? 'internal' });
    }
  });
}
