// Standard OLL numbering and PLL names, with one solving algorithm per case.
const caseGroups = {
  oll: [
    ["Cross solved", [
      ["21", "R U2 R' U' R U R' U' R U' R'"],
      ["22", "R U2 R2 U' R2 U' R2 U2 R"],
      ["23", "R2 D R' U2 R D' R' U2 R'"],
      ["24", "r U R' U' r' F R F'"],
      ["25", "F' r U R' U' r' F R"],
      ["26", "R U2 R' U' R U' R'"],
      ["27", "R U R' U R U2 R'"],
    ]],
    ["T shapes", [
      ["33", "R U R' U' R' F R F'"],
      ["45", "F R U R' U' F'"],
    ]],
    ["Squares", [
      ["5", "r' U2 R U R' U r"],
      ["6", "r U2 R' U' R U' r'"],
    ]],
    ["Edges only", [
      ["28", "r U R' U' M U R U' R'"],
      ["57", "R U R' U' M' U R U' r'"],
    ]],
    ["Lightning shapes", [
      ["7", "r U R' U R U2 r'"],
      ["8", "r' U' R U' R' U2 r"],
      ["11", "r' R2 U R' U R U2 R' U M'"],
      ["12", "M' R' U' R U' R' U2 R U' M"],
      ["39", "L F' L' U' L U F U' L'"],
      ["40", "R' F R U R' U' F' U R"],
    ]],
    ["P shapes", [
      ["31", "R' U' F U R U' R' F' R"],
      ["32", "S R U R' U' R' F R f'"],
      ["43", "F' U' L' U L F"],
      ["44", "F U R U' R' F'"],
    ]],
    ["C shapes", [
      ["34", "R U R2 U' R' F R U R U' F'"],
      ["46", "R' U' R' F R F' U R"],
    ]],
    ["Fish shapes", [
      ["9", "R U R' U' R' F R2 U R' U' F'"],
      ["10", "R U R' U R' F R F' R U2 R'"],
      ["35", "R U2 R2 F R F' R U2 R'"],
      ["37", "F R U' R' U' R U R' F'"],
    ]],
    ["W shapes", [
      ["36", "L' U' L U' L' U L U L F' L' F"],
      ["38", "R U R' U R U' R' U' R' F R F'"],
    ]],
    ["Knight moves", [
      ["13", "F U R U' R2 F' R U R U' R'"],
      ["14", "R' F R U R' F' R F U' F'"],
      ["15", "r' U' r R' U' R U r' U r"],
      ["16", "r U r' R U R' U' r U' r'"],
    ]],
    ["Line shapes", [
      ["51", "f R U R' U' R U R' U' f'"],
      ["52", "R U R' U R U' B U' B' R'"],
      ["55", "F U' R2 D R' U2 R D' R2 U F'"],
      ["56", "r' U' r U' R' U R U' R' U R r' U r"],
    ]],
    ["L shapes", [
      ["47", "F' L' U' L U L' U' L U F"],
      ["48", "F R U R' U' R U R' U' F'"],
      ["49", "r U' r2 U r2 U r2 U' r"],
      ["50", "r' U r2 U' r2 U' r2 U r'"],
      ["53", "r' U' R U' R' U R U' R' U2 r"],
      ["54", "r U R' U R U' R' U R U2 r'"],
    ]],
    ["Awkward shapes", [
      ["29", "R U2 R2 F R F' R U' R' U R U2 R'"],
      ["30", "F U R U2 R' U' R U2 R' U' F'"],
      ["41", "R U R' U R U2 R' F R U R' U' F'"],
      ["42", "R' U' R U' R' U2 R F R U R' U' F'"],
    ]],
    ["Dot cases", [
      ["1", "R U2 R2 F R F' U2 R' F R F'"],
      ["2", "F R U R' U' F' f R U R' U' f'"],
      ["3", "f R U R' U' f' U' F R U R' U' F'"],
      ["4", "f R U R' U' f' U F R U R' U' F'"],
      ["17", "R U R' U R' F R F' U2 R' F R F'"],
      ["18", "R U2 R2 F R F' U2 M' U R U' r'"],
      ["19", "M U R U R' U' M' R' F R F'"],
      ["20", "M U R U R' U' M2 U R U' r'"],
    ]],
  ],
  pll: [
    ["Edges only", [
      ["Ua", "R U' R U R U R U' R' U' R2"],
      ["Ub", "R2 U R U R' U' R' U' R' U R'"],
      ["H", "M2 U' M2 U2 M2 U' M2"],
      ["Z", "M2 U' M2 U' M' U2 M2 U2 M'"],
    ]],
    ["Corners only", [
      ["Aa", "R' F R' B2 R F' R' B2 R2"],
      ["Ab", "R B' R F2 R' B R F2 R2"],
      ["E", "R B' R' F R B R' F' R B R' F R B' R' F'"],
    ]],
    ["Adjacent swaps", [
      ["F", "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R"],
      ["Ja", "L' U' L F L' U' L U L F' L2 U L"],
      ["Jb", "R U R' F' R U R' U' R' F R2 U' R'"],
      ["Ra", "R U' R' U' R U R D R' U' R D' R' U2 R'"],
      ["Rb", "R' U2 R' D' R U' R' D R U R U' R' U' R"],
      ["T", "R U R' U' R' F R2 U' R' U' R U R' F'"],
    ]],
    ["Diagonal swaps", [
      ["Na", "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'"],
      ["Nb", "R' U R U' R' F' U' F R U R' F R' F' R U' R"],
      ["V", "R U2 R' D R U' R U' R U R2 D R' U' R D2"],
      ["Y", "F R U' R' U' R U R' F' R U R' U' R' F R F'"],
    ]],
    ["G perms", [
      ["Ga", "R2 U R' U R' U' R U' R2 D U' R' U R D'"],
      ["Gb", "R' U' R U D' R2 U R' U R U' R U' R2 D"],
      ["Gc", "R2 U' R U' R U R' U R2 D' U R U' R' D"],
      ["Gd", "R U R' U' D R2 U' R U' R' U R' U R2 D'"],
    ]],
  ],
};
// Facelets carry a cubie position, a sticker normal and a solved face color.
const faceTurns = {
  R: [0, 1, -1], L: [0, -1, 1],
  U: [1, 1, -1], D: [1, -1, 1],
  F: [2, 1, -1], B: [2, -1, 1]
};
const sliceTurns = { M: [0, 0, 1], E: [1, 0, 1], S: [2, 0, -1] };
const rotationTurns = { x: [0, -1], y: [1, -1], z: [2, -1] };
const topTurns = ["", "U", "U2", "U'"];

export function solvedCube() {
  return Object.entries(faceTurns).flatMap(([color, [axis, side]]) => {
    const normal = [0, 0, 0];
    normal[axis] = side;
    return [-1, 0, 1].flatMap(first => [-1, 0, 1].map(second => {
      const position = [first, second];
      position.splice(axis, 0, side);
      return { position, normal, color };
    }));
  });
}

function rotateQuarter(vector, axis, direction) {
  const result = [...vector];
  const first = (axis + 1) % 3;
  const second = (axis + 2) % 3;
  result[first] = -direction * vector[second];
  result[second] = direction * vector[first];
  return result;
}

export function describeMove(move) {
  const [face, suffix] = move;
  const rotation = rotationTurns[face];
  const slice = sliceTurns[face];
  const [axis, side, direction] = rotation
    ? [rotation[0], null, rotation[1]]
    : slice || faceTurns[face.toUpperCase()];
  const wide = !rotation && !slice && face !== face.toUpperCase();
  return {
    axis,
    layers: rotation ? [-1, 0, 1] : wide ? [side, 0] : [side],
    quarter: suffix === "'" ? -direction : direction,
    turns: suffix === "2" ? 2 : 1
  };
}

export function applyMoves(cube, algorithm) {
  for (const move of algorithm.split(/\s+/).filter(Boolean)) {
    const { axis, layers, quarter, turns } = describeMove(move);
    cube = cube.map(sticker => {
      if (!layers.includes(sticker.position[axis])) return sticker;

      let position = rotateQuarter(sticker.position, axis, quarter);
      let normal = rotateQuarter(sticker.normal, axis, quarter);
      if (turns === 2) {
        position = rotateQuarter(position, axis, quarter);
        normal = rotateQuarter(normal, axis, quarter);
      }
      return { ...sticker, position, normal };
    });
  }
  return cube;
}

function inverseMoves(algorithm) {
  return algorithm.split(" ").reverse().map(move => {
    if (move.endsWith("2")) return move;
    return move.endsWith("'") ? move.slice(0, -1) : move + "'";
  }).join(" ");
}

// Top view, with the front row at the bottom and side stickers folded out.
function lastLayerStickers(cube) {
  return cube.filter(({ position }) => position[1] === 1).map(sticker => {
    const { position: [x, , z], normal: [nx, , nz], color } = sticker;
    return { row: z + nz + 2, column: x + nx + 2, color };
  }).sort((a, b) => a.row - b.row || a.column - b.column);
}

const allCases = Object.fromEntries(Object.entries(caseGroups).map(([mode, groups]) => [
  mode, groups.flatMap(([, cases]) => cases.map(([id]) => id))
]));
const solved = solvedCube();
const colors = { U: "yellow", D: "white", F: "green", B: "blue", R: "orange", L: "red" };
const selectionStorageKey = "cubeTimerTrainingSelection";

function readSelections() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(selectionStorageKey));
  } catch {
    // A fresh selection is safe if local preferences are unavailable.
  }
  return Object.fromEntries(Object.entries(allCases).map(([mode, cases]) => [
    mode, new Set(Array.isArray(saved?.[mode]) ? cases.filter(id => saved[mode].includes(id)) : cases)
  ]));
}

export function caseName(mode, id) {
  return mode === "oll" ? `OLL ${id}` : `${id} perm`;
}

export function cubeDiagram(algorithm, mode) {
  const diagram = document.createElement("span");
  diagram.className = "cube-diagram";
  diagram.setAttribute("aria-hidden", "true");
  for (const { row, column, color } of lastLayerStickers(applyMoves(solved, algorithm))) {
    const sticker = document.createElement("span");
    sticker.className = `sticker ${mode === "oll" && color !== "U" ? "neutral" : colors[color]}`;
    sticker.style.gridArea = `${row + 1} / ${column + 1}`;
    diagram.append(sticker);
  }
  return diagram;
}

function randomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}

// Merge adjacent U turns when adding the leading and trailing adjustments.
function adjustTopTurns(algorithm, before, after) {
  const moves = [];
  for (const move of [topTurns[before], ...algorithm.split(" "), topTurns[after]]) {
    if (!move) continue;
    if (move[0] === "U" && moves.at(-1)?.[0] === "U") {
      const combined = (topTurns.indexOf(moves.pop()) + topTurns.indexOf(move)) % 4;
      if (combined) moves.push(topTurns[combined]);
    } else {
      moves.push(move);
    }
  }
  return moves.join(" ");
}

export function createCasePicker({ deck, count, selectAll, clear, onChange }) {
  const selected = readSelections();
  const cases = Object.fromEntries(Object.entries(caseGroups).map(([mode, groups]) => [
    mode, new Map(groups.flatMap(([, entries]) => entries))
  ]));
  let activeMode;
  let checkboxes = [];

  function updateCount() {
    const total = allCases[activeMode].length;
    const size = selected[activeMode].size;
    count.textContent = `${size} of ${total} selected`;
    selectAll.disabled = size === total;
    clear.disabled = size === 0;
  }

  function saveSelection() {
    try {
      localStorage.setItem(selectionStorageKey, JSON.stringify({
        oll: [...selected.oll],
        pll: [...selected.pll]
      }));
    } catch {
      // Practice remains available with the current selection.
    }
    updateCount();
    onChange();
  }

  function selectAllCases(value) {
    selected[activeMode] = new Set(value ? allCases[activeMode] : []);
    for (const checkbox of checkboxes) checkbox.checked = value;
    saveSelection();
  }

  selectAll.addEventListener("click", () => selectAllCases(true));
  clear.addEventListener("click", () => selectAllCases(false));

  return {
    render(mode) {
      if (mode === activeMode) return;
      activeMode = mode;
      deck.replaceChildren();
      checkboxes = [];
      for (const [group, entries] of caseGroups[mode]) {
        const section = document.createElement("section");
        const heading = document.createElement("h3");
        heading.textContent = group;
        const cards = document.createElement("div");
        cards.className = "case-grid";
        section.append(heading, cards);
        deck.append(section);
        for (const [id, algorithm] of entries) {
          const label = document.createElement("label");
          label.className = "case-card";
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.checked = selected[mode].has(id);
          checkbox.addEventListener("change", () => {
            if (checkbox.checked) selected[mode].add(id);
            else selected[mode].delete(id);
            saveSelection();
          });
          checkboxes.push(checkbox);
          const name = document.createElement("span");
          name.textContent = caseName(mode, id);
          label.append(checkbox, cubeDiagram(inverseMoves(algorithm), mode), name);
          cards.append(label);
        }
      }
      updateCount();
    },
    scramble(mode) {
      const pool = [...selected[mode]];
      if (!pool.length) return null;
      const id = randomItem(pool);
      const solution = cases[mode].get(id);
      const before = Math.floor(Math.random() * topTurns.length);
      const after = Math.floor(Math.random() * topTurns.length);
      const align = (4 - after) % 4;
      // OLL ends once the top is oriented. PLL also needs its final alignment.
      const finish = mode === "pll" ? (4 - before) % 4 : 0;
      return {
        id,
        algorithm: adjustTopTurns(inverseMoves(solution), before, after),
        solution: adjustTopTurns(solution, align, finish)
      };
    }
  };
}
