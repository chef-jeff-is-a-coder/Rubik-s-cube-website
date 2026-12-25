// src/server.mjs: the health check, the page's files, username + PIN accounts, and saved solves.
//
//   POST   /api/signup                  { username, pin }       201, 400 invalid_username / invalid_pin, 409 username_taken
//   POST   /api/signin                  { username, pin }       200, 401 wrong_username_or_pin, 429 locked
//   POST   /api/signout                                         204
//   GET    /api/me                      { username }            401 when signed out
//   GET    /api/battles                 your record and 20 most recent battles
//   GET    /api/stats                   top 10 by battle wins (public); `me` holds your streaks, wins and ranks when signed in
//   GET    /api/solves?mode=solves      [solve, ...] oldest first
//   POST   /api/solves                  { mode, solves: [...] } adds up to 1000, skipping ids already saved
//   DELETE /api/solves/<id>             one solve
//   DELETE /api/solves?mode=oll         every solve of that mode ("Reset session")
//
// Sign-up and sign-in set a session cookie; every other /api route needs it.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { LOCK_MINUTES } from './db.mjs';
import { SESSION_DAYS, clearedCookie, hashPin, newToken, pinMatches, sessionCookie, tokenHash, tokenOf } from './session.mjs';

const CLIENT_FILES = Object.freeze({
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/last-layer.js': ['last-layer.js', 'text/javascript; charset=utf-8'],
  '/notation-demo.js': ['notation-demo.js', 'text/javascript; charset=utf-8'],
  '/training.css': ['training.css', 'text/css; charset=utf-8'],
  '/battle.js': ['battle.js', 'text/javascript; charset=utf-8'],
  '/stats.js': ['stats.js', 'text/javascript; charset=utf-8'],
  '/logo.png': ['logo.png', 'image/png'],
});

const BODY_LIMIT = 600_000;
const BATCH_LIMIT = 1000;
const MODES = new Set(['solves', 'oll', 'pll']);
const USERNAME = /^[A-Za-z0-9_-]{3,20}$/;
const PIN = /^[0-9]{4,6}$/;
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

export function createAppServer({ db }) {
  return createServer(async (request, response) => {
    const signal = abortSignalOf(request, response);
    signal.addEventListener('abort', () => response.destroy(), { once: true });
    const send = (status, body, cookie) => {
      if (response.destroyed) return;
      const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
      if (cookie) headers['set-cookie'] = cookie;
      response.writeHead(status, headers);
      response.end(JSON.stringify(body));
    };
    const noContent = (cookie) => {
      if (response.destroyed) return;
      response.writeHead(204, cookie ? { 'cache-control': 'no-store', 'set-cookie': cookie } : { 'cache-control': 'no-store' }).end();
    };
    const startSession = async (account, status) => {
      const token = newToken();
      await db.createSession(tokenHash(token), account.id, SESSION_DAYS);
      send(status, { username: account.username }, sessionCookie(token));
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

      const host = process.env.APP_PUBLIC_HOST;
      if (request.method !== 'GET' && request.headers.origin && host && request.headers.origin !== `https://${host}`) {
        return send(403, { error: 'origin_refused' });
      }

      if (request.method === 'POST' && (pathname === '/api/signup' || pathname === '/api/signin')) {
        const posted = await readJson();
        const username = String(posted?.username ?? '').trim();
        const pin = String(posted?.pin ?? '');
        if (pathname === '/api/signup') {
          if (!USERNAME.test(username)) return send(400, { error: 'invalid_username' });
          if (!PIN.test(pin)) return send(400, { error: 'invalid_pin' });
          const { hash, salt } = await hashPin(pin);
          const account = { id: randomUUID(), username };
          if ((await db.createAccount(account.id, username, hash, salt)) === 'taken') return send(409, { error: 'username_taken' });
          return startSession(account, 201);
        }
        const account = USERNAME.test(username) && PIN.test(pin) ? await db.accountByUsername(username) : null;
        if (account?.locked) return send(429, { error: 'locked', minutes: LOCK_MINUTES });
        if (!account || !(await pinMatches(pin, account.pin_hash, account.pin_salt))) {
          if (account) await db.recordWrongPin(account.id);
          return send(401, { error: 'wrong_username_or_pin' });
        }
        await db.clearWrongPins(account.id);
        return startSession(account, 200);
      }

      const token = tokenOf(request);
      if (request.method === 'POST' && pathname === '/api/signout') {
        if (token) await db.deleteSession(tokenHash(token));
        return noContent(clearedCookie());
      }

      const account = token ? await db.sessionAccount(tokenHash(token)) : null;
      // Rankings are public; the signed-in player's own numbers come with them.
      if (pathname === '/api/stats') {
        return request.method === 'GET' ? send(200, await db.battleStats(account)) : send(405, { error: 'method_not_allowed' });
      }
      if (account === null) return send(401, { error: 'sign_in_required' });
      const user = account.id;

      if (pathname === '/api/me') {
        return request.method === 'GET' ? send(200, { username: account.username }) : send(405, { error: 'method_not_allowed' });
      }
      if (pathname === '/api/battles') {
        return request.method === 'GET' ? send(200, await db.battleHistory(user)) : send(405, { error: 'method_not_allowed' });
      }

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
