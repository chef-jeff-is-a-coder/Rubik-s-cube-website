// src/session.mjs: the signed-in user who sent a request (from Turn Zero's server-sign-in example).
import { makeVerifyClient } from '@turnzero/account';

const SESSION_COOKIE = '__Host-turnzero_cloud_realm';

export function openLiveAccounts() {
  const keys = process.env.TURNZERO_CLOUD_REALM_KEYS;
  if (!process.env.TURNZERO_CLOUD_APP_TOKEN) throw new Error('TURNZERO_CLOUD_APP_TOKEN is not set, so no session can be verified.');
  return makeVerifyClient({
    baseUrl: process.env.TURNZERO_CLOUD_API,
    credential: process.env.TURNZERO_CLOUD_APP_TOKEN,
    ...(keys ? { realmKeys: keys } : {}),
  });
}

// The session token: the cookie's value from a browser, or a bearer token.
export function sessionOf(request) {
  const auth = request.headers.authorization ?? '';
  const bearer = /^\s*Bearer\s+(\S+)\s*$/i.exec(auth)?.[1];
  if (bearer?.startsWith('turnzero_cloud_usr_1.')) return bearer;
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const pair = part.replace(/^[ \t]+|[ \t]+$/g, '');
    const at = pair.indexOf('=');
    if (at > 0 && pair.slice(0, at) === SESSION_COOKIE) return pair.slice(at + 1);
  }
  return null;
}

// The signed-in user's id, or null with no live session.
export function createUserReader(accounts) {
  return async (request) => {
    const verdict = await accounts.verifySession(sessionOf(request), {
      sessionHeader: request.headers['x-turnzero-cloud-session'] ?? null,
    });
    return 'user' in verdict ? verdict.user.id : null;
  };
}
