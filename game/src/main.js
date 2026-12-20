// Sky Courier: Ring Run — entry point. Owns the screen state (menu, flying,
// paused, help), the frame loop, and wiring between input, flight model,
// scene, HUD and sound. Also honours ?shot=cover|rings|landing|menu, which
// poses the aeroplane for screenshots, and ?mission=0|1|2.

import { PALETTES } from './config.js';
import { newSortie, stepFlight } from './flight-model.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createScene, project } from './render-scene.js';
import { createHud } from './render-hud.js';
import { clamp } from './world.js';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const scene = createScene(canvas);
const hud = createHud(canvas);
const audio = createAudio();

const params = new URLSearchParams(location.search);
const shot = params.get('shot');

const ui = {
  screen: 'menu',           // menu | flying | paused | help
  selectedMission: clamp(Number(params.get('mission') ?? 0) || 0, 0, 2),
  cameraMode: 0,            // 0 chase, 1 high chase, 2 cockpit
  time: 0,
  muted: false,
};
let state = demoState(ui.selectedMission);
let helpReturn = 'menu';

function aimAt(s, x, z) {
  s.heading = Math.atan2(x - s.x, -(z - s.z));
}

// A handsome airborne pose for the menu backdrop.
function demoState(missionIndex) {
  const s = newSortie(missionIndex, true);
  Object.assign(s, {
    x: -390, y: 228, z: -640, speed: 60, throttle: 0.74,
    roll: -0.32, pitch: 0.05, gearDown: false, onGround: false, time: 36,
  });
  const ring = s.rings[1] ?? s.rings[0];
  aimAt(s, ring.x, ring.z);
  return s;
}

// Deterministic poses for screenshots: each shows a different promise of the
// game — ring ahead over the valley, banking along the sunset ridge, and a
// dusk final approach with the runway lit.
function poseForShot(name) {
  if (name === 'rings') {
    ui.selectedMission = 1;
    const s = newSortie(1, true);
    s.rings.forEach((ring, i) => { ring.passed = i < 3; });
    Object.assign(s, {
      x: -1905, y: 362, z: -835, speed: 64, throttle: 0.8, roll: 0.46,
      pitch: 0.03, gearDown: false, onGround: false, nextRing: 3,
      score: 400, fuel: 63, time: 118,
    });
    aimAt(s, s.rings[3].x, s.rings[3].z);
    return s;
  }
  if (name === 'landing') {
    ui.selectedMission = 2;
    const s = newSortie(2, true);
    s.rings.forEach((ring) => { ring.passed = true; });
    Object.assign(s, {
      x: 14, y: 74, z: 800, heading: 0.02, speed: 43, throttle: 0.3,
      roll: -0.06, pitch: -0.055, gearDown: true, flaps: true,
      onGround: false, nextRing: s.rings.length, score: 1350, fuel: 24, time: 226,
      verticalSpeed: -2.4,
    });
    s.message = 'All rings! Bring her home to the runway';
    s.messageUntil = 9999;
    return s;
  }
  if (name === 'menu') {
    ui.screen = 'menu';
    return demoState(0);
  }
  // cover / play: morning valley, first gold ring ahead, river below.
  ui.selectedMission = 0;
  const s = newSortie(0, true);
  Object.assign(s, {
    x: -115, y: 172, z: -520, speed: 61, throttle: 0.76, roll: -0.2,
    pitch: 0.045, gearDown: false, onGround: false, score: 0, fuel: 88, time: 41,
  });
  aimAt(s, s.rings[0].x, s.rings[0].z);
  return s;
}

if (shot) {
  state = poseForShot(shot);
  if (shot !== 'menu') ui.screen = 'flying';
  ui.time = 12.34;
}

function startSortie(airStart) {
  state = newSortie(ui.selectedMission, airStart);
  ui.screen = 'flying';
  audio.ensure();
  status.textContent = airStart
    ? 'Airborne. Fly through the gold ring.'
    : 'On the runway. Throttle up with W, rotate at 130 kilometres per hour.';
}

function toMenu() {
  ui.screen = 'menu';
  state = demoState(ui.selectedMission);
}

const input = createInput(canvas, (action, data) => {
  audio.ensure();
  if (action === 'mute') { ui.muted = audio.toggleMute(); return; }
  if (action === 'help') {
    if (ui.screen === 'help') ui.screen = helpReturn;
    else { helpReturn = ui.screen; ui.screen = 'help'; }
    return;
  }
  if (ui.screen === 'menu') {
    if (action.startsWith('mission-')) {
      ui.selectedMission = Number(action.slice(-1));
      state = demoState(ui.selectedMission);
    } else if (action === 'confirm') startSortie(false);
    else if (action === 'air-start') startSortie(true);
    else if (action === 'click') {
      const mission = hud.hitTest(data.x * canvas.width, data.y * canvas.height);
      if (mission !== null) {
        if (mission === ui.selectedMission) startSortie(false);
        else { ui.selectedMission = mission; state = demoState(mission); }
      }
    }
    return;
  }
  if (ui.screen === 'paused') {
    if (action === 'pause' || action === 'confirm') ui.screen = 'flying';
    else if (action === 'restart') startSortie(false);
    else if (action === 'back') toMenu();
    return;
  }
  if (ui.screen !== 'flying') return;
  if (action === 'pause') ui.screen = 'paused';
  else if (action === 'restart') startSortie(false);
  else if (action === 'air-start') startSortie(true);
  else if (action === 'back') toMenu();
  else if (action === 'camera') ui.cameraMode = (ui.cameraMode + 1) % 3;
  else if (action === 'confirm' && state.phase !== 'flying') startSortie(false);
  else if (action === 'gear' && state.phase === 'flying' && !state.onGround) {
    state.gearDown = !state.gearDown;
    state.message = state.gearDown ? 'Gear down — three greens' : 'Gear up — she feels sleeker';
    state.messageUntil = state.time + 2.2;
  } else if (action === 'flaps' && state.phase === 'flying') {
    state.flaps = !state.flaps;
    state.message = state.flaps ? 'Flaps down — slower, steadier' : 'Flaps up';
    state.messageUntil = state.time + 2.2;
  }
});

function resize() {
  const scale = Math.min(1, 1920 / window.innerWidth, 1200 / window.innerHeight);
  canvas.width = Math.round(window.innerWidth * scale);
  canvas.height = Math.round(window.innerHeight * scale);
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
let statusTimer = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!shot) ui.time += dt;

  if (ui.screen === 'flying' && !shot) {
    const controls = input.readControls(now);
    state.throttle = clamp(state.throttle + controls.throttleStep, 0, 1);
    const events = stepFlight(state, controls, dt);
    for (const event of events) {
      audio.playEvent(event);
      if (event === 'ring' || event === 'ring-centre') {
        status.textContent = `Ring ${state.nextRing} of ${state.rings.length}. Score ${state.score}.`;
      } else if (event === 'landed' || event === 'crashed') {
        status.textContent = `${state.result.title}. Score ${state.score}. Press Enter to fly again.`;
      }
    }
  } else if (ui.screen === 'menu' && !shot) {
    // The backdrop aeroplane cruises gently towards its ring, then resets.
    state.roll = Math.sin(ui.time * 0.35) * 0.3;
    state.x += Math.sin(state.heading) * state.speed * dt;
    state.z += -Math.cos(state.heading) * state.speed * dt;
    state.y = 228 + Math.sin(ui.time * 0.5) * 9;
    if (Math.hypot(state.x, state.z) > 2100) state = demoState(ui.selectedMission);
  }

  const paletteName = state.mission.palette;
  const cam = scene.draw(state, PALETTES[paletteName], paletteName,
    ui.screen === 'menu' ? 1 : ui.cameraMode, ui.time,
    ui.screen === 'menu' ? 0.17 : 0);
  hud.draw(state, ui, cam, project);
  audio.update(state, ui.screen === 'flying' && state.phase === 'flying');

  statusTimer += dt;
  if (statusTimer > 4 && ui.screen === 'flying' && state.phase === 'flying') {
    statusTimer = 0;
    status.textContent = `Altitude ${Math.round(state.y)} metres, speed `
      + `${Math.round(state.speed * 3.6)} kilometres per hour, ring `
      + `${Math.min(state.nextRing + 1, state.rings.length)} of ${state.rings.length}.`;
  }
}
requestAnimationFrame(frame);
