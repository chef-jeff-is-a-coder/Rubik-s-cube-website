import { applyMoves, describeMove, solvedCube } from "./last-layer.js";

const views = {
  U: [-34, -27],
  D: [31, -30],
  L: [-24, 37],
  R: [-24, -37],
  F: [-24, -27],
  B: [-24, 148]
};

const moveNames = {
  U: "Top face", D: "Bottom face", L: "Left face",
  R: "Right face", F: "Front face", B: "Back face",
  r: "Right two layers", l: "Left two layers",
  f: "Front two layers", u: "Top two layers",
  M: "Middle slice like L", S: "Middle slice like F"
};

const directionNames = { "": "clockwise", "'": "counterclockwise", "2": "half turn" };

const faceRotations = {
  F: "rotateY(0deg)", B: "rotateY(180deg)",
  R: "rotateY(90deg)", L: "rotateY(-90deg)",
  U: "rotateX(90deg)", D: "rotateX(-90deg)"
};

const faceNormals = {
  "0,0,1": "F", "0,0,-1": "B",
  "1,0,0": "R", "-1,0,0": "L",
  "0,1,0": "U", "0,-1,0": "D"
};

function makeCubies(stickers) {
  const positions = new Map();
  for (const { position, normal, color } of stickers) {
    const key = position.join(",");
    if (!positions.has(key)) positions.set(key, { position, colors: {} });
    positions.get(key).colors[faceNormals[normal.join(",")]] = color;
  }

  return [...positions.values()].map(({ position, colors }) => {
    const [x, y, z] = position;
    const element = document.createElement("div");
    element.className = "notation-cubie";
    element.style.transform = `translate3d(calc(${x} * var(--cubie-size)), calc(${-y} * var(--cubie-size)), calc(${z} * var(--cubie-size)))`;
    for (const [side, rotation] of Object.entries(faceRotations)) {
      const face = document.createElement("span");
      face.className = "notation-face";
      if (colors[side]) face.dataset.color = colors[side];
      face.style.transform = `${rotation} translateZ(calc(var(--cubie-size) / 2))`;
      element.append(face);
    }
    return { position, element };
  });
}

export function createScramblePreview(stage) {
  const world = stage.querySelector("[data-cube]");
  const solved = solvedCube();
  let [pitch, yaw] = views.F;
  let pointer;

  function rotate(vertical, horizontal) {
    pitch = Math.max(-90, Math.min(90, pitch + vertical));
    yaw = (yaw + horizontal) % 360;
    world.style.transform = `rotateX(${pitch}deg) rotateY(${yaw}deg)`;
  }

  stage.addEventListener("pointerdown", event => {
    if (pointer || event.button !== 0) return;
    stage.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  stage.addEventListener("pointermove", event => {
    if (pointer?.id !== event.pointerId) return;
    rotate((pointer.y - event.clientY) * 0.5, (event.clientX - pointer.x) * 0.5);
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  });
  stage.addEventListener("lostpointercapture", event => {
    if (pointer?.id === event.pointerId) pointer = undefined;
  });

  const arrowTurns = {
    ArrowUp: [-15, 0], ArrowDown: [15, 0],
    ArrowLeft: [0, -15], ArrowRight: [0, 15]
  };
  stage.addEventListener("keydown", event => {
    const turn = arrowTurns[event.key];
    if (!turn) return;
    event.preventDefault();
    rotate(...turn);
  });

  rotate(0, 0);
  return algorithm => {
    stage.hidden = !algorithm;
    if (algorithm) {
      world.replaceChildren(...makeCubies(applyMoves(solved, algorithm)).map(({ element }) => element));
    }
  };
}

export function createNotationDemo(demo) {
  const world = demo.querySelector("[data-cube]");
  const label = demo.querySelector("[data-move-label]");
  const description = demo.querySelector("[data-move-description]");
  const moveButtons = [...demo.querySelectorAll("[data-move]")];
  const directions = [...demo.querySelectorAll('input[name="turnDirection"]')];
  const cubies = makeCubies(solvedCube());
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let selected = "R";
  let animation;

  function draw(play) {
    animation?.cancel();
    const suffix = directions.find(input => input.checked).value;
    const move = selected + suffix;
    const { axis, layers, quarter, turns } = describeMove(move);
    const [pitch, yaw] = views[selected === "M" ? "L" : selected === "S" ? "F" : selected.toUpperCase()];
    world.style.transform = `rotateX(${pitch}deg) rotateY(${yaw}deg)`;

    // CSS uses screen coordinates with Y pointing down.
    const degrees = quarter * turns * (axis === 1 ? 90 : -90);
    const rotation = angle => `rotate${"XYZ"[axis]}(${angle}deg)`;
    const moving = document.createElement("div");
    moving.className = "notation-layer";
    const stationary = document.createDocumentFragment();
    for (const { position, element } of cubies) {
      const group = layers.includes(position[axis]) ? moving : stationary;
      group.append(element);
    }

    world.replaceChildren(stationary, moving);
    moving.style.transform = rotation(play ? degrees : 0);
    if (play && !reducedMotion.matches) {
      animation = moving.animate(
        [{ transform: rotation(0) }, { transform: rotation(degrees) }],
        { duration: turns === 2 ? 900 : 650, easing: "cubic-bezier(.4, 0, .2, 1)" }
      );
    }

    label.textContent = move;
    description.textContent = `${moveNames[selected]}, ${directionNames[suffix]}.`;
  }

  for (const button of moveButtons) {
    button.addEventListener("click", () => {
      selected = button.dataset.move;
      for (const choice of moveButtons) {
        choice.setAttribute("aria-pressed", String(choice === button));
      }
      draw(true);
    });
  }
  for (const input of directions) {
    input.addEventListener("change", () => draw(true));
  }
  demo.querySelector("[data-play]").addEventListener("click", () => draw(true));
  draw(false);
}
