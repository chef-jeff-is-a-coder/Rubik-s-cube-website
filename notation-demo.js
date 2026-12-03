import { describeMove, solvedCube } from "./last-layer.js";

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

function makeCubies() {
  const positions = new Map();
  for (const { position, color } of solvedCube()) {
    const key = position.join(",");
    if (!positions.has(key)) positions.set(key, { position, colors: new Set() });
    positions.get(key).colors.add(color);
  }

  return [...positions.values()].map(({ position, colors }) => {
    const [x, y, z] = position;
    const element = document.createElement("div");
    element.className = "notation-cubie";
    element.style.transform = `translate3d(calc(${x} * var(--cubie-size)), calc(${-y} * var(--cubie-size)), calc(${z} * var(--cubie-size)))`;
    for (const [color, rotation] of Object.entries(faceRotations)) {
      const face = document.createElement("span");
      face.className = "notation-face";
      if (colors.has(color)) face.dataset.color = color;
      face.style.transform = `${rotation} translateZ(calc(var(--cubie-size) / 2))`;
      element.append(face);
    }
    return { position, element };
  });
}

export function createNotationDemo(demo) {
  const world = demo.querySelector("[data-cube]");
  const label = demo.querySelector("[data-move-label]");
  const description = demo.querySelector("[data-move-description]");
  const moveButtons = [...demo.querySelectorAll("[data-move]")];
  const directions = [...demo.querySelectorAll('input[name="turnDirection"]')];
  const cubies = makeCubies();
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
