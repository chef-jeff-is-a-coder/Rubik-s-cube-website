// client/stats.js: the Stats page. Win streaks, global battle rankings and a wins-over-time graph.
const SVG = "http://www.w3.org/2000/svg";
const $ = id => document.getElementById(id);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const dayKey = date => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const shortDate = date => date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
const longDate = date => date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });

export function createStats({ getUsername, openSignIn }) {
  let visible = false;
  let data = null;
  let loading = null;
  let points = [];

  $("statsSignInBtn").addEventListener("click", openSignIn);
  $("statsTableBtn").addEventListener("click", () => {
    const table = $("statsGraphTable");
    table.hidden = !table.hidden;
    $("statsTableBtn").textContent = table.hidden ? "Show as table" : "Hide table";
  });
  $("statsGraph").addEventListener("toggle", () => { if ($("statsGraph").open) drawGraph(); });
  new ResizeObserver(() => { if (visible && $("statsGraph").open) drawGraph(); }).observe($("statsChart"));

  async function load() {
    if (loading) return loading;
    $("statsStatus").textContent = data ? "" : "Loading stats…";
    loading = (async () => {
      try {
        const response = await fetch("/api/stats", { cache: "no-store" });
        if (!response.ok) throw new Error(`stats failed: ${response.status}`);
        data = await response.json();
        $("statsStatus").textContent = "";
      } catch (error) {
        console.warn(error);
        $("statsStatus").textContent = "Could not load stats. Check your connection and reopen this page.";
      } finally {
        loading = null;
      }
      if (visible) render();
    })();
    return loading;
  }

  // Cumulative wins at the end of each day that had a win, in the viewer's own time zone.
  function winPoints(winDates) {
    const byDay = new Map();
    for (const iso of winDates) {
      const day = startOfDay(new Date(iso));
      const key = dayKey(day);
      const entry = byDay.get(key) ?? { day, count: 0 };
      entry.count += 1;
      byDay.set(key, entry);
    }
    let total = 0;
    return [...byDay.values()].sort((a, b) => a.day - b.day).map(({ day, count }) => {
      total += count;
      return { day, count, total };
    });
  }

  function leaderRows(list, bodyId, emptyId, format) {
    const me = data.me?.username;
    $(bodyId).replaceChildren(...list.map(row => {
      const tr = document.createElement("tr");
      if (row.username === me) tr.className = "stats-me";
      for (const text of [`#${row.rank}`, `@${row.username}`, format(row)]) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.append(td);
      }
      return tr;
    }));
    $(emptyId).hidden = list.length > 0;
  }

  function render() {
    const username = getUsername();
    $("statsSignedOut").hidden = Boolean(username);
    $("statsMine").hidden = !username || !data?.me;
    $("statsGraph").hidden = !username || !data?.me;
    $("statsLeaders").hidden = !data;
    if (!data) return;

    const me = data.me;
    if (username && me) {
      $("statsCurrent").textContent = me.currentStreak;
      $("statsCurrentNote").textContent = me.currentStreak ? plural(me.currentStreak, "win") + " in a row" : me.played ? "Win your next battle to start one" : "No battles yet";
      $("statsBest").textContent = me.bestStreak;
      $("statsBestNote").textContent = me.bestStreakRank && me.bestStreak ? `#${me.bestStreakRank} of ${data.players} players` : "Your longest run of wins";
      $("statsWins").textContent = me.wins;
      $("statsWinsNote").textContent = me.winsRank && me.wins ? `#${me.winsRank} of ${data.players} players` : "Win a battle to get ranked";
      $("statsRecord").textContent = `${me.wins}–${me.losses}–${me.ties}`;
      $("statsRecordNote").textContent = me.played ? `${Math.round((me.wins / me.played) * 100)}% of ${plural(me.played, "battle")} won` : "Won–lost–tied";
      points = winPoints(me.winDates);
      $("statsGraphTotal").textContent = plural(me.wins, "win");
      if ($("statsGraph").open) drawGraph();
      renderTable();
    }
    leaderRows(data.mostWins, "statsWinsBody", "statsWinsEmpty", row => `${row.value} (${plural(row.played, "battle")})`);
    leaderRows(data.bestStreaks, "statsStreaksBody", "statsStreaksEmpty", row => plural(row.value, "win"));
  }

  function renderTable() {
    $("statsGraphTableBody").replaceChildren(...points.slice().reverse().map(p => {
      const tr = document.createElement("tr");
      for (const text of [longDate(p.day), String(p.count), String(p.total)]) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.append(td);
      }
      return tr;
    }));
  }

  function el(name, attrs, parent) {
    const node = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent?.append(node);
    return node;
  }

  // A line of total wins over time: one point per day with a win, held flat until today.
  function drawGraph() {
    const box = $("statsChart");
    const tip = $("statsTip");
    tip.hidden = true;
    box.querySelector("svg")?.remove();
    $("statsGraphEmpty").hidden = points.length > 0;
    if (!points.length) return;

    const width = Math.max(box.clientWidth, 260);
    const height = 220;
    const pad = { top: 14, right: 16, bottom: 28, left: 36 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const today = startOfDay(new Date());
    const first = points[0].day.getTime();
    const last = Math.max(today.getTime(), points.at(-1).day.getTime());
    const span = Math.max(last - first, 86_400_000);
    const maxY = points.at(-1).total;
    const step = Math.max(1, Math.ceil(maxY / 4));
    const top = Math.ceil(maxY / step) * step;
    const x = t => pad.left + ((t - first) / span) * plotW;
    const y = v => pad.top + plotH - (v / top) * plotH;

    const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, width, height, role: "img",
      "aria-label": `Total wins over time: ${plural(maxY, "win")} since ${longDate(points[0].day)}.` });
    for (let v = 0; v <= top; v += step) {
      el("line", { x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v), class: "stats-grid" }, svg);
      el("text", { x: pad.left - 8, y: y(v) + 4, "text-anchor": "end", class: "stats-axis" }, svg).textContent = v;
    }
    const ends = [first, last];
    if (span > 4 * 86_400_000) ends.splice(1, 0, first + span / 2);
    ends.forEach((t, i) => {
      const anchor = i === 0 ? "start" : i === ends.length - 1 ? "end" : "middle";
      el("text", { x: x(t), y: height - 8, "text-anchor": anchor, class: "stats-axis" }, svg).textContent = shortDate(new Date(t));
    });

    // Steps: the total stays flat between win days, then rises.
    let d = `M ${x(first)} ${y(0)}`;
    let prev = 0;
    for (const p of points) {
      d += ` L ${x(p.day.getTime())} ${y(prev)} L ${x(p.day.getTime())} ${y(p.total)}`;
      prev = p.total;
    }
    d += ` L ${x(last)} ${y(prev)}`;
    el("path", { d, class: "stats-line" }, svg);
    for (const p of points) el("circle", { cx: x(p.day.getTime()), cy: y(p.total), r: 4, class: "stats-dot" }, svg);

    const cross = el("line", { y1: pad.top, y2: pad.top + plotH, class: "stats-cross", visibility: "hidden" }, svg);
    const focus = el("circle", { r: 6, class: "stats-dot focus", visibility: "hidden" }, svg);
    const hit = el("rect", { x: pad.left, y: 0, width: plotW, height, fill: "transparent" }, svg);
    const hide = () => {
      tip.hidden = true;
      cross.setAttribute("visibility", "hidden");
      focus.setAttribute("visibility", "hidden");
    };
    hit.addEventListener("pointermove", event => {
      const rect = svg.getBoundingClientRect();
      const px = ((event.clientX - rect.left) / rect.width) * width;
      let near = points[0];
      for (const p of points) if (Math.abs(x(p.day.getTime()) - px) < Math.abs(x(near.day.getTime()) - px)) near = p;
      const cx = x(near.day.getTime());
      const cy = y(near.total);
      cross.setAttribute("x1", cx);
      cross.setAttribute("x2", cx);
      cross.setAttribute("visibility", "visible");
      focus.setAttribute("cx", cx);
      focus.setAttribute("cy", cy);
      focus.setAttribute("visibility", "visible");
      tip.replaceChildren();
      const head = document.createElement("strong");
      head.textContent = longDate(near.day);
      tip.append(head, document.createElement("br"), `${plural(near.count, "win")} that day · ${near.total} total`);
      tip.hidden = false;
      const left = (cx / width) * rect.width;
      tip.style.left = `${Math.min(Math.max(left, 90), rect.width - 90)}px`;
      tip.style.top = `${(cy / height) * rect.height}px`;
    });
    hit.addEventListener("pointerleave", hide);
    box.prepend(svg);
  }

  return {
    show() {
      visible = true;
      render();
      load();
    },
    hide() {
      visible = false;
      $("statsTip").hidden = true;
    },
    accountChanged() {
      data = null;
      if (visible) {
        render();
        load();
      }
    }
  };
}
