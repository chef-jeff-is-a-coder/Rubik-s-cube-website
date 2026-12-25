// battle.js: the Battle page. Random matchmaking and live average-of-5 races over a WebSocket.
// The page connects only while searching or racing, so an idle visitor holds no connection open.
import { createScramblePreview } from "./notation-demo.js";

const ROUNDS = 5;
const RESUME_KEY = "cubeBattleActive";
const show = ms => (ms == null ? "DNF" : (ms / 1000).toFixed(3));
const OPPONENT_STATE = {
  scrambling: "Scrambling",
  solving: "Solving…",
  done: "Finished this round",
  away: "Disconnected (30 s to come back)"
};

export function createBattle({ getUsername, openSignIn, onFinished }) {
  const $ = id => document.getElementById(id);
  const renderCube = createScramblePreview($("battleCube"));
  let visible = false;
  let socket = null;
  let retry = 1000;
  let phase = "lobby"; // lobby | finding | resuming | battle | result
  let game = null;
  let result = null;
  let cubeShownFor = null;
  const solve = { state: "idle", start: 0, frame: 0 };

  const status = text => { $("battleStatus").textContent = text || ""; };
  // Returns whether the message went out.
  const send = message => {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  };

  function connect() {
    if (socket) return;
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const mine = new WebSocket(`${protocol}//${location.host}/battle-live`);
    socket = mine;
    mine.onopen = () => { retry = 1000; };
    mine.onmessage = event => {
      if (socket !== mine) return;
      try { receive(JSON.parse(event.data)); } catch (error) { console.warn(error); }
    };
    mine.onclose = event => {
      if (socket !== mine) return;
      socket = null;
      if (event.code === 4401) {
        phase = "lobby";
        sessionStorage.removeItem(RESUME_KEY);
        status("Sign in to battle.");
      } else if (event.code === 4000) {
        // Another tab or device took over this account's battle connection. Forget the battle here too,
        // or this tab would take it back the next time it shows the Battle page, and the two would keep
        // kicking each other out.
        phase = "lobby";
        game = null;
        resetTimer();
        sessionStorage.removeItem(RESUME_KEY);
        status("This account opened the Battle page in another tab or device, so it carries on there.");
      } else if (["finding", "resuming", "battle"].includes(phase)) {
        status("Connection lost. Reconnecting…");
        const delay = retry + Math.random() * 1000;
        retry = Math.min(retry * 2, 30000);
        setTimeout(() => { if (["finding", "resuming", "battle"].includes(phase)) connect(); }, delay);
      }
      render();
    };
  }

  function disconnect() {
    const old = socket;
    socket = null;
    old?.close(1000);
  }

  function receive(message) {
    switch (message.type) {
      case "hello":
        if (!message.inBattle && (phase === "battle" || phase === "resuming")) {
          phase = "lobby";
          game = null;
          sessionStorage.removeItem(RESUME_KEY);
          status("That battle has ended. If you were away for more than 30 seconds, it counted as a forfeit.");
          disconnect();
        } else if (phase === "finding") {
          send({ type: "queue" });
        } else if (solve.state === "running") {
          // Back after a dropped connection mid-solve: the server needs to know this solve is still going.
          send({ type: "solving" });
        }
        break;
      case "queued":
        status("Looking for an opponent… Leave this page open. You'll be matched with the next person who searches.");
        break;
      case "battle":
        if (phase !== "battle" || !game) resetTimer();
        game = {
          opponent: message.opponent,
          scrambles: message.scrambles,
          round: message.round,
          mine: message.mine,
          theirs: message.theirs,
          submitted: message.submitted,
          opponentState: message.opponentState
        };
        phase = "battle";
        sessionStorage.setItem(RESUME_KEY, "1");
        status("");
        break;
      case "opponent":
        if (game) game.opponentState = message.state;
        break;
      case "round":
        if (!game) break;
        game.mine[message.round] = message.you;
        game.theirs[message.round] = message.them;
        game.round = message.next;
        game.submitted = false;
        game.opponentState = "scrambling";
        resetTimer();
        break;
      case "result":
        result = message;
        phase = "result";
        game = null;
        sessionStorage.removeItem(RESUME_KEY);
        status("");
        resetTimer();
        disconnect();
        loadHistory();
        onFinished?.();
        break;
      case "error":
        status(message.message);
        break;
    }
    render();
  }

  // The timer: hold Space and let go to start, press Space to stop; or the button on touch screens.
  function resetTimer() {
    cancelAnimationFrame(solve.frame);
    solve.state = "idle";
    $("battleTimer").textContent = "0.000";
    document.body.classList.remove("ready");
  }

  function canSolve() {
    return visible && phase === "battle" && game && !game.submitted && game.round < ROUNDS;
  }

  function tick() {
    $("battleTimer").textContent = ((performance.now() - solve.start) / 1000).toFixed(3);
    solve.frame = requestAnimationFrame(tick);
  }

  function startSolve() {
    if (!canSolve()) return;
    solve.state = "running";
    solve.start = performance.now();
    document.body.classList.remove("ready");
    send({ type: "solving" });
    solve.frame = requestAnimationFrame(tick);
    render();
  }

  function stopSolve(dnf = false) {
    if (solve.state !== "running") return;
    cancelAnimationFrame(solve.frame);
    const ms = Math.max(1, Math.round(performance.now() - solve.start));
    solve.state = "idle";
    $("battleTimer").textContent = dnf ? "DNF" : show(ms);
    game.mine[game.round] = dnf ? null : ms;
    game.submitted = true;
    send({ type: "time", round: game.round, ms: dnf ? null : ms });
    render();
  }

  const typing = target => target.closest("input, textarea, select, [contenteditable='true']");
  document.addEventListener("keydown", event => {
    if (event.code !== "Space" || !canSolve() && solve.state !== "running" || typing(event.target)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (solve.state === "running") stopSolve();
    else if (solve.state === "idle") {
      solve.state = "ready";
      document.body.classList.add("ready");
    }
  });
  document.addEventListener("keyup", event => {
    if (event.code !== "Space" || solve.state !== "ready") return;
    event.preventDefault();
    startSolve();
  });
  window.addEventListener("blur", () => {
    if (solve.state !== "ready") return;
    solve.state = "idle";
    document.body.classList.remove("ready");
  });
  document.addEventListener("click", event => {
    // Page links stay put mid-solve.
    if (solve.state === "running" && event.target.closest(".app-nav a")) event.preventDefault();
  });

  $("battleTimerBtn").addEventListener("click", () => {
    if (solve.state === "running") stopSolve();
    else startSolve();
  });
  $("battleDnfBtn").addEventListener("click", () => stopSolve(true));
  $("battleSignInBtn").addEventListener("click", () => openSignIn("battle"));
  $("battleFindBtn").addEventListener("click", find);
  $("battleAgainBtn").addEventListener("click", find);
  $("battleCancelBtn").addEventListener("click", () => {
    phase = "lobby";
    disconnect();
    status("");
    render();
  });
  $("battleForfeitBtn").addEventListener("click", () => {
    if (confirm(`Forfeit this battle? @${game?.opponent ?? "your opponent"} wins.`)) send({ type: "forfeit" });
  });

  // The server makes the scrambles, so finding a match is one step with nothing to wait for here:
  // a quick Cancel and Find can't leave an earlier search running.
  function find() {
    if (!getUsername()) return openSignIn("battle");
    if (phase === "finding") return;
    phase = "finding";
    result = null;
    status("Connecting…");
    render();
    // An open socket gets the request now; a new one sends it once the server says hello.
    if (!send({ type: "queue" })) connect();
  }

  async function loadHistory() {
    if (!getUsername()) return;
    try {
      const response = await fetch("/api/battles");
      if (!response.ok) return;
      const { record, battles } = await response.json();
      $("battleRecord").textContent = `${record.wins} won · ${record.losses} lost · ${record.ties} tied`;
      const list = $("battleHistoryList");
      list.replaceChildren(...battles.map(b => {
        const item = document.createElement("li");
        item.className = `battle-history-item ${b.outcome}`;
        const label = { win: "Won", loss: "Lost", tie: "Tied" }[b.outcome];
        const score = b.forfeit ? "by forfeit" : `${show(b.yourAverage)} vs ${show(b.theirAverage)}`;
        item.textContent = `${label} vs @${b.opponent} · ${score} · ${new Date(b.date).toLocaleDateString()}`;
        return item;
      }));
      $("battleHistoryEmpty").hidden = battles.length > 0;
    } catch (error) {
      console.warn(error);
    }
  }

  function timesRows(mine, theirs, revealed) {
    return Array.from({ length: ROUNDS }, (_, i) => {
      const row = document.createElement("tr");
      const you = i < mine.length ? show(mine[i]) : "—";
      const them = i < revealed ? show(theirs[i]) : "—";
      for (const text of [String(i + 1), you, them]) {
        const cell = document.createElement("td");
        cell.textContent = text;
        row.append(cell);
      }
      return row;
    });
  }

  function render() {
    const username = getUsername();
    const inBattle = phase === "battle" && game;
    $("battleSignedOut").hidden = Boolean(username) || inBattle;
    $("battleLobby").hidden = !username || !["lobby", "finding", "resuming"].includes(phase);
    $("battleFindBtn").hidden = phase !== "lobby";
    $("battleCancelBtn").hidden = phase !== "finding";
    $("battleArena").hidden = !inBattle;
    $("battleResult").hidden = phase !== "result" || !result;
    $("battleHistory").hidden = !username;
    if (phase === "resuming") status("Reconnecting to your battle…");

    if (inBattle) {
      const round = Math.min(game.round, ROUNDS - 1);
      $("battleYou").textContent = `@${username}`;
      $("battleOpponent").textContent = `@${game.opponent}`;
      $("battleOppHead").textContent = `@${game.opponent}`;
      $("battleRound").textContent = `Round ${round + 1} of ${ROUNDS}`;
      $("battleOpponentState").textContent = OPPONENT_STATE[game.opponentState] ?? "";
      $("battleOpponentState").dataset.state = game.opponentState;
      $("battleScramble").textContent = game.scrambles[round];
      if (cubeShownFor !== game.scrambles[round]) {
        cubeShownFor = game.scrambles[round];
        renderCube(cubeShownFor);
      }
      const running = solve.state === "running";
      $("battleTimerBtn").textContent = running ? "Stop timer" : "Start timer";
      $("battleTimerBtn").disabled = game.submitted;
      $("battleDnfBtn").hidden = !running;
      $("battleHint").textContent = game.submitted
        ? `Waiting for @${game.opponent} to finish round ${round + 1}…`
        : "Hold Space, then let go to start. Press Space to stop. On a phone, use the button.";
      $("battleTimes").replaceChildren(...timesRows(game.mine, game.theirs, game.round));
    }

    if (phase === "result" && result) {
      const title = { win: "You win! 🏆", loss: "You lost", tie: "It's a tie" }[result.outcome];
      $("battleResultTitle").textContent = title;
      const why = result.reason === "opponent_forfeited" ? `@${result.opponent} left the battle, so you win by forfeit.`
        : result.reason === "you_forfeited" ? `You left the battle, so @${result.opponent} wins by forfeit.`
        : `Your average: ${show(result.yourAverage)} · @${result.opponent}'s average: ${show(result.theirAverage)}`;
      $("battleResultText").textContent = why;
      $("battleResultOppHead").textContent = `@${result.opponent}`;
      $("battleResultTimes").replaceChildren(...timesRows(result.yourTimes, result.theirTimes, result.theirTimes.length));
    }
  }

  return {
    // True while a battle is running, when leaving the page would forfeit it.
    busy: () => phase === "battle",
    show() {
      visible = true;
      if (getUsername() && phase === "lobby" && sessionStorage.getItem(RESUME_KEY)) {
        phase = "resuming";
        connect();
      }
      render();
      loadHistory();
    },
    hide() {
      visible = false;
      resetTimer();
      // showPage has already asked "Leave the battle? You will forfeit it." before this runs.
      if (phase === "battle" && send({ type: "forfeit" })) {
        // Drop the finished battle now, so the arena never shows it again while the result is on its way.
        phase = "lobby";
        game = null;
        sessionStorage.removeItem(RESUME_KEY);
      }
      if (phase === "finding" || phase === "resuming") {
        phase = "lobby";
        disconnect();
      }
      if (phase === "result") phase = "lobby";
      status("");
    },
    accountChanged() {
      if (!getUsername()) {
        disconnect();
        phase = "lobby";
        game = null;
        $("battleHistoryList").replaceChildren();
        $("battleRecord").textContent = "";
      } else if (visible) {
        // The account loads after the page opens, so a battle left by a reload resumes here.
        if (phase === "lobby" && sessionStorage.getItem(RESUME_KEY)) {
          phase = "resuming";
          connect();
        }
        loadHistory();
      }
      if (visible) render();
    }
  };
}
