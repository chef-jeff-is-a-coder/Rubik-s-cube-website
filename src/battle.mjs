// src/battle.mjs: live average-of-5 battles between two signed-in players, over a WebSocket at /battle-live.
//
// Matchmaking is random: whoever is waiting is paired with the next player who asks. Both players get the
// same five scrambles (the first player's browser makes them). Each round's times are shown to both once both
// have finished it. The lower WCA average of 5 (best and worst dropped, two DNFs make a DNF) wins.
//
// Client -> server: {type:'queue', scrambles:[5]} | {type:'solving'} | {type:'time', round, ms|null} | {type:'forfeit'}
// Server -> client: hello, queued, battle (full state), opponent (their status), round (both times), result, error
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { tokenHash, tokenOf } from './session.mjs';

export const ROUNDS = 5;
const ROUND_LIMIT_MS = 10 * 60_000;
const RECONNECT_GRACE_MS = 30_000;
const SCRAMBLE = /^[RLUDFBrludfbMESxyzw2' ]{1,300}$/;

// WCA average of 5: drop the best and worst, mean of the middle three; two or more DNFs (null) make a DNF.
export function averageOf5(times) {
  if (times.length !== ROUNDS) return null;
  const sorted = times.map((t) => (t == null ? Infinity : t)).sort((a, b) => a - b);
  const middle = sorted.slice(1, 4);
  if (middle.includes(Infinity)) return null;
  return Math.round((middle[0] + middle[1] + middle[2]) / 3);
}

export function attachBattles(server, db) {
  const sockets = new WebSocketServer({ server, path: '/battle-live', maxPayload: 8 * 1024 });
  const online = new Map(); // account id -> { socket, username }
  const battleOf = new Map(); // account id -> battle
  let waiting = null; // { id, username, scrambles }

  const send = (id, message) => {
    const socket = online.get(id)?.socket;
    if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  };
  const other = (battle, id) => battle.players.find((p) => p.id !== id);
  const self = (battle, id) => battle.players.find((p) => p.id === id);

  function stateFor(battle, id) {
    const me = self(battle, id);
    const them = other(battle, id);
    return {
      type: 'battle',
      opponent: them.username,
      scrambles: battle.scrambles,
      round: battle.round,
      mine: me.times,
      theirs: them.times.slice(0, battle.round),
      submitted: me.times.length > battle.round,
      opponentState: them.status,
    };
  }

  function startBattle(first, second) {
    const battle = {
      id: randomUUID(),
      scrambles: first.scrambles,
      round: 0,
      createdAt: new Date(),
      players: [first, second].map(({ id, username }) => ({ id, username, times: [], status: 'scrambling' })),
      grace: new Map(),
      roundTimer: null,
    };
    for (const p of battle.players) battleOf.set(p.id, battle);
    startRound(battle);
    for (const p of battle.players) send(p.id, stateFor(battle, p.id));
  }

  function startRound(battle) {
    clearTimeout(battle.roundTimer);
    battle.roundTimer = setTimeout(() => {
      // Anyone who has not finished this round in time gets a DNF for it.
      for (const p of battle.players) if (p.times.length <= battle.round) p.times.push(null);
      finishRound(battle);
    }, ROUND_LIMIT_MS);
  }

  function finishRound(battle) {
    const round = battle.round;
    battle.round += 1;
    for (const p of battle.players) {
      p.status = 'scrambling';
      send(p.id, { type: 'round', round, you: p.times[round], them: other(battle, p.id).times[round], next: battle.round });
    }
    if (battle.round >= ROUNDS) endBattle(battle, null);
    else startRound(battle);
  }

  function endBattle(battle, forfeitBy) {
    clearTimeout(battle.roundTimer);
    for (const timer of battle.grace.values()) clearTimeout(timer);
    const [a, b] = battle.players;
    const averages = battle.players.map((p) => averageOf5(p.times));
    let winner = null;
    if (forfeitBy) winner = other(battle, forfeitBy).id;
    else if (averages[0] !== averages[1]) {
      if (averages[0] == null) winner = b.id;
      else if (averages[1] == null) winner = a.id;
      else winner = averages[0] < averages[1] ? a.id : b.id;
    }
    for (const [i, p] of battle.players.entries()) {
      battleOf.delete(p.id);
      send(p.id, {
        type: 'result',
        outcome: winner === null ? 'tie' : winner === p.id ? 'win' : 'loss',
        reason: forfeitBy ? (forfeitBy === p.id ? 'you_forfeited' : 'opponent_forfeited') : 'average',
        opponent: other(battle, p.id).username,
        yourTimes: p.times,
        theirTimes: other(battle, p.id).times,
        yourAverage: averages[i],
        theirAverage: averages[1 - i],
      });
    }
    db.saveBattle({
      id: battle.id,
      playerA: a.id,
      playerB: b.id,
      scrambles: battle.scrambles,
      aTimes: a.times,
      bTimes: b.times,
      aAverage: averages[0],
      bAverage: averages[1],
      winner,
      forfeitBy,
      createdAt: battle.createdAt,
    }).catch((error) => console.error('could not save battle', battle.id, error));
  }

  function handle(me, raw) {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return send(me.id, { type: 'error', message: 'Bad message.' });
    }
    const battle = battleOf.get(me.id);

    if (message?.type === 'queue') {
      if (battle) return send(me.id, stateFor(battle, me.id));
      const scrambles = message.scrambles;
      if (!Array.isArray(scrambles) || scrambles.length !== ROUNDS || !scrambles.every((s) => typeof s === 'string' && SCRAMBLE.test(s.trim()))) {
        return send(me.id, { type: 'error', message: 'Could not read the scrambles. Reload and try again.' });
      }
      if (waiting && waiting.id !== me.id && online.has(waiting.id)) {
        const first = waiting;
        waiting = null;
        return startBattle(first, { id: me.id, username: me.username });
      }
      waiting = { id: me.id, username: me.username, scrambles: scrambles.map((s) => s.trim()) };
      return send(me.id, { type: 'queued' });
    }
    if (!battle) return send(me.id, { type: 'error', message: 'You are not in a battle.' });
    const player = self(battle, me.id);
    const opponent = other(battle, me.id);

    if (message?.type === 'solving') {
      if (player.times.length > battle.round) return;
      player.status = 'solving';
      return send(opponent.id, { type: 'opponent', state: 'solving' });
    }
    if (message?.type === 'time') {
      if (message.round !== battle.round || player.times.length > battle.round) return send(me.id, stateFor(battle, me.id));
      const ms = message.ms === null ? null : Math.round(Number(message.ms));
      if (ms !== null && !(ms >= 1 && ms <= 3_600_000)) return send(me.id, { type: 'error', message: 'That time could not be saved.' });
      player.times.push(ms);
      player.status = 'done';
      send(opponent.id, { type: 'opponent', state: 'done' });
      if (opponent.times.length > battle.round) finishRound(battle);
      return;
    }
    if (message?.type === 'forfeit') return endBattle(battle, me.id);
    send(me.id, { type: 'error', message: 'Unknown message.' });
  }

  sockets.on('connection', async (socket, request) => {
    const early = [];
    const hold = (data) => early.push(data);
    socket.on('message', hold);
    const token = tokenOf(request);
    const account = token ? await db.sessionAccount(tokenHash(token)).catch(() => null) : null;
    if (!account) return socket.close(4401, 'sign in required');
    const me = { id: account.id, username: account.username };

    online.get(me.id)?.socket.close(4000, 'opened elsewhere');
    online.set(me.id, { socket, username: me.username });
    socket.off('message', hold);
    socket.on('message', (data) => handle(me, data));

    const battle = battleOf.get(me.id);
    send(me.id, { type: 'hello', username: me.username, inBattle: Boolean(battle) });
    if (battle) {
      clearTimeout(battle.grace.get(me.id));
      battle.grace.delete(me.id);
      const player = self(battle, me.id);
      player.status = player.times.length > battle.round ? 'done' : 'scrambling';
      send(me.id, stateFor(battle, me.id));
      send(other(battle, me.id).id, { type: 'opponent', state: player.status });
    }
    for (const data of early) handle(me, data);

    socket.on('close', () => {
      if (online.get(me.id)?.socket !== socket) return;
      online.delete(me.id);
      if (waiting?.id === me.id) waiting = null;
      const current = battleOf.get(me.id);
      if (!current) return;
      self(current, me.id).status = 'away';
      send(other(current, me.id).id, { type: 'opponent', state: 'away' });
      current.grace.set(me.id, setTimeout(() => {
        if (battleOf.get(me.id) === current && !online.has(me.id)) endBattle(current, me.id);
      }, RECONNECT_GRACE_MS));
    });
  });

  // A ping every 30 seconds keeps quiet connections inside the router's 120-second idle limit.
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) socket.ping();
  }, 30_000);
  server.on('close', () => clearInterval(heartbeat));
}
