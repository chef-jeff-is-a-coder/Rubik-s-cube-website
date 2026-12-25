// client/stats.js: battle stats at the top of the Battle page, shown once a player is signed in.
// A bar chart of the top players' total wins, then the player's own win streaks and wins.
const SVG = "http://www.w3.org/2000/svg";
const $ = id => document.getElementById(id);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function createStats({ getUsername }) {
  let visible = false;
  let data = null;
  let loading = null;

  new ResizeObserver(() => { if (visible && data) drawChart(); }).observe($("statsChart"));

  async function load() {
    if (!getUsername() || loading) return loading;
    loading = (async () => {
      try {
        const response = await fetch("/api/stats", { cache: "no-store" });
        if (!response.ok) throw new Error(`stats failed: ${response.status}`);
        data = await response.json();
      } catch (error) {
        console.warn(error);
      } finally {
        loading = null;
      }
      if (visible) render();
    })();
    return loading;
  }

  function render() {
    const show = Boolean(getUsername() && data?.me);
    $("statsGlobal").hidden = !show;
    $("statsMine").hidden = !show;
    if (!show) return;

    const me = data.me;
    const players = data.players;
    $("statsCurrent").textContent = me.currentStreak;
    $("statsCurrentNote").textContent = me.currentStreak
      ? `${plural(me.currentStreak, "win")} in a row`
      : me.played ? "Win your next battle to start one" : "No battles yet";
    $("statsBest").textContent = me.bestStreak;
    $("statsBestNote").textContent = me.bestStreak ? `#${me.bestStreakRank} of ${plural(players, "player")}` : "Your longest run of wins";
    $("statsWins").textContent = me.wins;
    $("statsWinsNote").textContent = me.wins ? `#${me.winsRank} of ${plural(players, "player")}` : "Win a battle to get ranked";

    $("statsGlobalEmpty").hidden = data.mostWins.length > 0;
    $("statsChartBody").replaceChildren(...data.mostWins.map(row => {
      const tr = document.createElement("tr");
      for (const text of [`#${row.rank}`, `@${row.username}`, String(row.value)]) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.append(td);
      }
      return tr;
    }));
    drawChart();
  }

  function el(name, attrs, parent) {
    const node = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent?.append(node);
    return node;
  }

  // A bar's outline: square at the baseline, 4px rounded corners at the top.
  function barPath(x, y, w, h) {
    const r = Math.min(4, w / 2, h);
    return `M ${x} ${y + h} V ${y + r} Q ${x} ${y} ${x + r} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h} Z`;
  }

  // Top players (x) by total battle wins (y).
  function drawChart() {
    const box = $("statsChart");
    const tip = $("statsTip");
    tip.hidden = true;
    box.querySelector("svg")?.remove();
    const all = data?.mostWins ?? [];
    $("statsGlobalNote").textContent = "";
    if (!all.length) return;

    const me = data.me?.username;
    const width = Math.max(box.clientWidth, 260);
    // About one bar per 64px of width, so a phone shows the top 4 or 5 and a wide screen all 10.
    const fits = Math.min(10, Math.max(3, Math.floor((width - 44) / 64)));
    const leaders = all.slice(0, fits);
    if (leaders.length < all.length) $("statsGlobalNote").textContent = `Top ${leaders.length}`;
    const slot = (width - 44) / leaders.length;
    // Names turn sideways when the bars get narrow, so long usernames still fit.
    const tilt = slot < 84;
    // A sideways name runs down and to the left of its bar, so the first one needs room on the left.
    const longest = Math.max(...leaders.map(row => row.username.length + 1 + (row.username === me ? 6 : 0)));
    const textW = longest * 8;
    const left = tilt ? Math.max(36, Math.ceil(textW * Math.cos(40 * Math.PI / 180) - slot / 2 + 8)) : 36;
    const pad = { top: 12, right: 8, bottom: tilt ? Math.ceil(textW * Math.sin(40 * Math.PI / 180)) + 24 : 30, left };
    const height = 200 + pad.bottom;
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const maxY = Math.max(...leaders.map(row => row.value));
    // Gridlines at round counts (1, 2, 5, 10, 20, 50…), about four of them.
    const rough = Math.max(1, maxY / 4);
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map(m => m * power).find(s => s >= rough);
    const top = Math.ceil(maxY / step) * step;
    const y = v => pad.top + plotH - (v / top) * plotH;
    const band = plotW / leaders.length;
    const barW = Math.min(56, band * 0.62);

    const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, width, height, role: "img",
      "aria-labelledby": "statsGlobalTitle", "aria-describedby": "statsChartTable" });
    for (let v = 0; v <= top; v += step) {
      el("line", { x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v), class: "stats-grid" }, svg);
      el("text", { x: pad.left - 8, y: y(v) + 4, "text-anchor": "end", class: "stats-axis" }, svg).textContent = v;
    }

    leaders.forEach((row, i) => {
      const cx = pad.left + band * (i + 0.5);
      const barTop = y(row.value);
      const group = el("g", {}, svg);
      el("path", { d: barPath(cx - barW / 2, barTop, barW, y(0) - barTop), class: "stats-bar" }, group);
      // A name too long for its column is shortened, but "(you)" always stays; hovering shows it in full.
      const suffix = row.username === me ? " (you)" : "";
      const room = Math.floor(band / 7.2) - suffix.length;
      const handle = `@${row.username}`;
      const label = (tilt || handle.length <= room ? handle : `${handle.slice(0, Math.max(4, room - 1))}…`) + suffix;
      const name = el("text", tilt
        ? { x: cx, y: y(0) + 14, "text-anchor": "end", transform: `rotate(-40 ${cx} ${y(0) + 14})` }
        : { x: cx, y: y(0) + 18, "text-anchor": "middle" }, group);
      name.setAttribute("class", `stats-name${row.username === me ? " me" : ""}`);
      name.textContent = label;
      // The hover target covers the whole column, wider and taller than the bar itself.
      const hit = el("rect", { x: cx - band / 2, y: pad.top, width: band, height: plotH, fill: "transparent" }, group);
      const showTip = () => {
        tip.replaceChildren();
        const head = document.createElement("strong");
        head.textContent = `#${row.rank} @${row.username}`;
        tip.append(head, document.createElement("br"), `${plural(row.value, "win")} · ${plural(row.played, "battle")}`);
        tip.hidden = false;
        const rect = svg.getBoundingClientRect();
        tip.style.left = `${Math.min(Math.max((cx / width) * rect.width, 80), rect.width - 80)}px`;
        tip.style.top = `${(barTop / height) * rect.height}px`;
      };
      hit.addEventListener("pointerenter", showTip);
      hit.addEventListener("pointerleave", () => { tip.hidden = true; });
    });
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
    // After a battle ends, so the new win or loss shows at once.
    refresh() {
      if (visible) load();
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
