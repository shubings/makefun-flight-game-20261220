// The aeroplane and the sortie: state, physics, ring scoring, fuel, damage,
// landing and crash judgement. Rendering and input never touch this directly
// except through stepFlight(state, controls, dt) and the event list it returns.

import { MISSIONS, PLANE, RUNWAY } from './config.js';
import { buildCourse, clamp, onRunway, terrainHeight } from './world.js';

export function newSortie(missionIndex, airStart = false) {
  const mission = MISSIONS[missionIndex];
  const state = {
    missionIndex,
    mission,
    phase: 'flying',           // flying | landed | crashed
    time: 0,
    // Position in metres; heading 0 = north (-z), pitch + = nose up.
    x: RUNWAY.x, y: RUNWAY.elevation + 3, z: RUNWAY.length / 2 - 90,
    heading: 0, pitch: 0, roll: 0,
    speed: 0, throttle: 0, verticalSpeed: 0,
    gearDown: true, flaps: false, onGround: true,
    fuel: mission.fuel, hull: 100,
    rings: buildCourse(mission),
    nextRing: 0, score: 0, message: '', messageUntil: 0,
    stallWarning: false, lowFuelWarning: false,
    result: null,
  };
  if (airStart) {
    Object.assign(state, {
      x: 0, y: 165, z: 150, heading: 0, speed: 56, throttle: 0.72,
      gearDown: false, onGround: false,
    });
  }
  return state;
}

export function headingDegrees(state) {
  return ((state.heading * 180 / Math.PI) % 360 + 360) % 360;
}

export function altitudeAboveGround(state) {
  return state.y - terrainHeight(state.x, state.z);
}

// One physics step. controls: { pitch, roll, rudder, throttleDelta, boost,
// brake } with pitch/roll in -1..1 (pitch +1 = pull up). Returns event names
// ('ring', 'stall', 'landed', 'crashed', 'gear-scrape', ...) for sound/HUD.
export function stepFlight(state, controls, dt) {
  const events = [];
  if (state.phase !== 'flying' || dt <= 0) return events;
  state.time += dt;

  // --- throttle and engine -------------------------------------------------
  state.throttle = clamp(state.throttle + controls.throttleDelta * dt, 0, 1);
  if (state.fuel <= 0) state.throttle = 0;
  const boost = controls.boost && state.fuel > 0 ? 1.45 : 1;
  const thrust = state.throttle * 15.5 * boost;
  const dragK = state.gearDown ? 0.0026 : 0.0019;
  const flapDrag = state.flaps ? 1.0 : 0;
  const brakeDrag = controls.brake ? 7 : 0;
  const gravityAlongPath = -Math.sin(state.pitch) * 9.8;
  state.speed += (thrust - dragK * state.speed * state.speed - flapDrag - brakeDrag
    + gravityAlongPath) * dt;
  state.speed = clamp(state.speed, 0, PLANE.maxSpeed + 12);

  // Fuel burn follows throttle; boost drinks it.
  const burn = (0.25 + state.throttle * 1.15) * (controls.boost ? 2.1 : 1);
  state.fuel = Math.max(0, state.fuel - burn * dt * (100 / PLANE.tankSeconds) * 2.4);
  state.lowFuelWarning = state.fuel < 18 && state.fuel > 0;
  if (state.fuel === 0 && !state._fuelOutSaid) {
    state._fuelOutSaid = true;
    say(state, 'Engine starved — glide her home!', 4);
    events.push('fuel-out');
  }

  // --- attitude ------------------------------------------------------------
  const authority = clamp(state.speed / 42, 0.25, 1.15); // controls bite with speed
  const targetRoll = controls.roll * 1.05;
  state.roll += (targetRoll - state.roll) * Math.min(1, dt * 3.4);
  const targetPitch = controls.pitch * 0.52;
  state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 2.6);

  const stall = !state.onGround && state.speed < PLANE.stallSpeed - (state.flaps ? 5 : 0);
  if (stall && state.time - (state._stallSaidAt ?? -9) > 1.4) {
    state._stallSaidAt = state.time;
    events.push('stall');
  }
  state.stallWarning = stall;
  if (stall) state.pitch -= dt * 0.55;           // nose drops on its own

  if (!state.onGround) {
    // Banked lift turns the aeroplane; rudder skids it.
    state.heading += (Math.tan(clamp(state.roll, -1.2, 1.2)) * 9.8
      / Math.max(state.speed, 24)) * dt * 1.55;
    state.heading += controls.rudder * 0.22 * authority * dt;
  } else {
    state.heading += controls.rudder * clamp(state.speed / 30, 0, 1) * 0.35 * dt;
    state.roll *= Math.max(0, 1 - dt * 6);
  }

  // --- movement ------------------------------------------------------------
  const fx = Math.sin(state.heading), fz = -Math.cos(state.heading);
  state.x += fx * state.speed * Math.cos(state.pitch) * dt;
  state.z += fz * state.speed * Math.cos(state.pitch) * dt;
  const liftSink = stall ? -7.5 : 0;
  state.verticalSpeed = Math.sin(state.pitch) * state.speed + liftSink
    - (state.flaps ? 0 : 1.1);                    // gentle glide sink
  if (!state.onGround) state.y += state.verticalSpeed * dt;
  state.y = Math.min(state.y, 950);               // soft ceiling

  // Keep the sortie in the valley bowl with a polite push back.
  const distHome = Math.hypot(state.x, state.z);
  if (distHome > 3400) {
    say(state, 'Turn back — the valley ends here', 2.5);
    state.x *= 3400 / distHome; state.z *= 3400 / distHome;
  }

  // --- ground contact ------------------------------------------------------
  const ground = terrainHeight(state.x, state.z);
  if (state.onGround) {
    state.y = ground + 3;
    if (state.speed >= PLANE.rotateSpeed && state.pitch > 0.07) {
      state.onGround = false;
      say(state, 'Airborne — gear up with G', 3);
      events.push('takeoff');
    } else if (state.speed < 0.4 && state.throttle < 0.05 && state.time > 4
      && state.nextRing > 0) {
      finishLanding(state, events);               // rolled to a stop: sortie over
    }
  } else if (state.y <= ground + 3) {
    state.y = ground + 3;
    touchDown(state, events);
  }

  // --- rings ---------------------------------------------------------------
  const ring = state.rings[state.nextRing];
  if (ring && !state.onGround) {
    const d = Math.hypot(state.x - ring.x, state.y - ring.y, state.z - ring.z);
    if (d < PLANE.ringRadius) {
      ring.passed = true;
      state.nextRing++;
      const centred = d < PLANE.ringRadius * 0.45;
      const points = centred ? 150 : 100;
      state.score += points;
      events.push(centred ? 'ring-centre' : 'ring');
      if (state.nextRing >= state.rings.length) {
        say(state, 'All rings! Bring her home to the runway', 5);
      } else {
        say(state, `${centred ? 'Dead centre!' : 'Ring!'} +${points} — ${state.nextRing}/${state.rings.length}`, 2.6);
      }
    }
  }
  return events;
}

function say(state, text, seconds) {
  state.message = text;
  state.messageUntil = state.time + seconds;
}

// The moment of truth: runway + gentle + gear = landing; anything else is
// judged by how hard, how steep and how sideways it was.
function touchDown(state, events) {
  const aligned = Math.abs(Math.sin(state.heading)) < 0.34; // roughly north/south
  const gentle = state.verticalSpeed > -5.5;
  const slow = state.speed < 52;
  const wingsLevel = Math.abs(state.roll) < 0.38;
  if (onRunway(state.x, state.z, 6) && aligned && gentle && slow && wingsLevel) {
    if (!state.gearDown) {
      state.hull -= 34;
      state.onGround = true;
      say(state, 'Belly landing! The prop is bent but you walk away', 5);
      events.push('gear-scrape');
      finishLanding(state, events, true);
      return;
    }
    state.onGround = true;
    state.pitch = Math.min(state.pitch, 0.04);
    events.push('touchdown');
    say(state, state.nextRing >= state.rings.length
      ? 'Touchdown — roll her to a stop' : 'Down safe. Stop to end, or throttle up and go again', 4);
    return;
  }
  const survivable = gentle && state.speed < 40 && wingsLevel && state.pitch > -0.2;
  if (survivable && !onRunway(state.x, state.z, 6)) {
    state.hull -= 26;
    state.onGround = true;
    state.speed *= 0.55;
    say(state, 'Rough field landing — she will need repairs', 5);
    events.push('rough-landing');
    finishLanding(state, events, true);
    return;
  }
  state.phase = 'crashed';
  state.hull = 0;
  state.result = {
    title: 'Crashed',
    lines: [
      crashReason(state, aligned, gentle, slow, wingsLevel),
      `Rings flown: ${state.nextRing} of ${state.rings.length}`,
      `Score: ${state.score}`,
    ],
  };
  events.push('crashed');
}

function crashReason(state, aligned, gentle, slow, wingsLevel) {
  if (!gentle) return 'You arrived pointing at the ground.';
  if (!wingsLevel) return 'A wingtip dug in and cartwheeled her.';
  if (onRunway(state.x, state.z, 6) && !aligned) return 'Across the strip is not a landing.';
  if (!slow) return 'Too fast — the far hedge won.';
  return 'The valley floor is unforgiving.';
}

function finishLanding(state, events, forced = false) {
  if (state.phase !== 'flying') return;
  state.phase = 'landed';
  const allRings = state.nextRing >= state.rings.length;
  const fuelBonus = Math.round(state.fuel * 2);
  const hullBonus = Math.round(state.hull * 1.5);
  const timeBonus = allRings
    ? Math.max(0, Math.round((state.mission.parSeconds - state.time) * 1.2)) : 0;
  state.score += fuelBonus + hullBonus + timeBonus;
  state.result = {
    title: allRings ? 'Delivery complete!' : 'Home safe',
    lines: [
      `Rings: ${state.nextRing} of ${state.rings.length}`,
      `Time: ${formatTime(state.time)} (par ${formatTime(state.mission.parSeconds)})`,
      `Fuel left ${Math.round(state.fuel)}% · hull ${Math.round(state.hull)}%`,
      `Bonuses: fuel +${fuelBonus} · hull +${hullBonus} · time +${timeBonus}`,
      `Final score: ${state.score}${grade(state, allRings)}`,
    ],
  };
  events.push('landed');
}

function grade(state, allRings) {
  if (!allRings) return '';
  if (state.score >= 1900) return ' — Courier Ace ★★★';
  if (state.score >= 1500) return ' — Trusty Postie ★★';
  return ' — Parcel Delivered ★';
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
