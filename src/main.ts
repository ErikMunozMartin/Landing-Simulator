import { createInitialState, step } from "./sim/physics";
import { closeExpandedChart, draw, handlePaperClick } from "./render/paper";
import { activateAudio, updateAudio } from "./audio/sound";
import { DEFAULT_PROFILE, PLANET_PROFILES } from "./sim/constants";
import { computeAutopilotInput } from "./sim/autopilot";
import type { CapsuleState, Controls, PlanetProfile } from "./sim/types";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const controls: Controls = { chute: false, thrust: false, tilt: 0 };
let profile: PlanetProfile = DEFAULT_PROFILE;
let state: CapsuleState = createInitialState(profile);
let autopilotOn = false;

function resize(): void {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resize);
resize();

const keys = new Set<string>();

function refreshControls(): void {
  controls.chute = keys.has(" ");
  controls.thrust = keys.has("arrowup") || keys.has("w");
  const left = keys.has("arrowleft") || keys.has("a");
  const right = keys.has("arrowright") || keys.has("d");
  controls.tilt = left && !right ? -1 : right && !left ? 1 : 0;
}

window.addEventListener("keydown", (e) => {
  activateAudio();
  const k = e.key.toLowerCase();
  if (k === "p") {
    autopilotOn = !autopilotOn;
  } else if (
    ["w", "a", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)
  ) {
    autopilotOn = false;
  }
  if (k === "1" || k === "2" || k === "3") {

    profile = PLANET_PROFILES[Number(k) - 1];
    state = createInitialState(profile);
    keys.clear();
    closeExpandedChart();
  } else if (k === "r") {
    state = createInitialState(profile);
    keys.clear();
    closeExpandedChart();
  }
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
  keys.add(k);
  refreshControls();
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.key.toLowerCase());
  refreshControls();
});

canvas.addEventListener("click", (e) => {
  activateAudio();
  const rect = canvas.getBoundingClientRect();
  const action = handlePaperClick(e.clientX - rect.left, e.clientY - rect.top);
  if (action === "restart") {
    state = createInitialState(profile);
    keys.clear();
    refreshControls();
    closeExpandedChart();
  }
});

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.033);
  last = now;
  if (autopilotOn && state.status === "flying") {
    const input = computeAutopilotInput(state, profile);
    controls.chute = input.deployChute || state.chute;
    controls.thrust = input.throttle > 0;
    controls.tilt =
      state.angle < input.pitchRad - 0.04
        ? 1
        : state.angle > input.pitchRad + 0.04
          ? -1
          : 0;
  } else {
    refreshControls();
  }
  step(state, controls, dt);
  updateAudio(state);
  draw(ctx, state, canvas.width, canvas.height, autopilotOn);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
