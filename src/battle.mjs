// src/battle.mjs: live average-of-5 battles between two signed-in players, over a WebSocket at /battle-live.
//
// Matchmaking is random: whoever is waiting is paired with the next player who asks. Both players get the
// same five scrambles, made here on the server so no player's browser chooses them. Each round's times are
// shown to both once both have finished it. The lower WCA average of 5 (best and worst dropped, two DNFs make
// a DNF) wins.
//
// Times are checked against the server's own clock: it notes when each player's 'solving' message arrives,
// and a reported time far shorter than that elapsed time is replaced by the elapsed time.
//
// Client -> server: {type:'queue'} | {type:'solving'} | {type:'time', round, ms|null} | {type:'forfeit'}
// Server -> client: hello, queued, battle (full state), opponent (their status), round (both times), result, error
import { randomInt, randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { tokenHash, tokenOf } from './session.mjs';

export const ROUNDS = 5;
const ROUND_LIMIT_MS = 10 * 60_000;
const RECONNECT_GRACE_MS = 30_000;
// No 3x3 solve under 1.5 s has ever been recorded; anything faster is a misclick or a doctored page.
export const MIN_SOLVE_MS = 1_500;
// Allowance for network delay between the 'solving' and 'time' messages.
export const CLOCK_SLACK_MS = 2_500;
const SCRAMBLE_MOVES = 20;

const FACES = ['U', 'D', 'L', 'R', 'F', 'B'];
const AXIS = { U: 0, D: 0, L: 1, R: 1, F: 2, B: 2 };
const TURNS = ['', "'", '2'];

// A random-move 3x3 scramble: no face turned twice in a row, and no three turns in a row on one axis
// (U D U), which would only cancel down to fewer moves.
export function makeScramble(moves = SCRAMBLE_MOVES) {
  const out = [];
  while (out.length < moves) {
    const face = FACES[randomInt(FACES.length)];
    const last = out.at(-1)?.[0];
    const before = out.at(-2)?.[0];
    if (face === last) continue;
    if (last && before && AXIS[face] === AXIS[last] && AXIS[last] === AXIS[before]) continue;
    out.push(face + TURNS[randomInt(TURNS.length)]);
  }
  return out.join(' ');
}

// The time to record for a finished solve, given what the page reported and how long the server saw it run.
// Returns null (a DNF) for an impossible time or a solve whose start the server never saw.
export function checkedTime(reportedMs, startedAt, now = Date.now()) {
  if (reportedMs === null) return null;
  if (startedAt == null) return null;
  const elapsed = now - startedAt;
  const ms = reportedMs < elapsed - CLOCK_SLACK_MS ? elapsed : reportedMs;
  return ms < MIN_SOLVE_MS ? null : ms;
}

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
  let waiting = null; // { id, username }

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
      scrambles: Array.from({ length: ROUNDS }, () => makeScramble()),
      round: 0,
      createdAt: new Date(),
      players: [first, second].map(({ id, username }) => ({ id, username, times: [], status: 'scrambling', solvingAt: null })),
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
      p.solvingAt = null;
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
      if (waiting && waiting.id !== me.id && online.has(waiting.id)) {
        const first = waiting;
        waiting = null;
        return startBattle(first, { id: me.id, username: me.username });
      }
      // Asking twice keeps one place in the queue.
      waiting = { id: me.id, username: me.username };
      return send(me.id, { type: 'queued' });
    }
    if (!battle) return send(me.id, { type: 'error', message: 'You are not in a battle.' });
    const player = self(battle, me.id);
    const opponent = other(battle, me.id);

    if (message?.type === 'solving') {
      if (player.times.length > battle.round) return;
      // The first start counts, so a page can't shorten a solve by sending this again later.
      player.solvingAt ??= Date.now();
      player.status = 'solving';
      return send(opponent.id, { type: 'opponent', state: 'solving' });
    }
    if (message?.type === 'time') {
      if (message.round !== battle.round || player.times.length > battle.round) return send(me.id, stateFor(battle, me.id));
      const reported = message.ms === null ? null : Math.round(Number(message.ms));
      if (reported !== null && !(reported >= 1 && reported <= 3_600_000)) return send(me.id, { type: 'error', message: 'That time could not be saved.' });
      const ms = checkedTime(reported, player.solvingAt);
      player.times.push(ms);
      player.status = 'done';
      if (ms !== reported) {
        // Tell the page what was actually recorded, so its table matches the server's.
        send(me.id, stateFor(battle, me.id));
        send(me.id, {
          type: 'error',
          message: ms === null
            ? 'That solve was too fast to be real or its start never reached the server, so it counts as a DNF.'
            : `Your time was corrected to ${(ms / 1000).toFixed(3)} s, how long the server saw the solve take.`,
        });
      }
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
