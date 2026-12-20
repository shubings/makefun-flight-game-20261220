// Keyboard and mouse: turns held keys, mouse position and wheel turns into
// the control axes the flight model reads, and reports one-shot key presses
// (gear, flaps, pause...) to main.js through a callback.

import { clamp } from './world.js';

export function createInput(canvas, onAction) {
  const keys = new Set();
  const mouse = { x: 0, y: 0, active: false, lastMove: -1e9 };
  let wheelThrottle = 0;

  const held = (...codes) => codes.some((c) => keys.has(c));

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    keys.add(e.code);
    const actions = {
      KeyG: 'gear', KeyF: 'flaps', KeyC: 'camera', KeyP: 'pause',
      KeyH: 'help', KeyM: 'mute', KeyR: 'restart', Enter: 'confirm',
      Digit1: 'mission-0', Digit2: 'mission-1', Digit3: 'mission-2',
      KeyT: 'air-start', Escape: 'back',
    };
    if (actions[e.code]) onAction(actions[e.code]);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    mouse.y = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    mouse.active = true;
    mouse.lastMove = performance.now();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheelThrottle += e.deltaY < 0 ? 0.09 : -0.09;
  }, { passive: false });
  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    onAction('click', {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    });
  });

  // Sampled once per frame. Mouse steering only counts while the mouse has
  // moved recently, so keyboard pilots are never fought by a parked cursor.
  function readControls(now) {
    let pitch = 0, roll = 0;
    if (held('ArrowDown')) pitch += 1;        // stick back = nose up
    if (held('ArrowUp')) pitch -= 1;
    if (held('ArrowLeft', 'KeyA')) roll -= 1;
    if (held('ArrowRight', 'KeyD')) roll += 1;
    if (mouse.active && now - mouse.lastMove < 2600 && pitch === 0 && roll === 0) {
      const dead = 0.07;
      roll = Math.abs(mouse.x) > dead ? clamp(mouse.x * 1.25, -1, 1) : 0;
      pitch = Math.abs(mouse.y) > dead ? clamp(-mouse.y * 1.15, -1, 1) : 0;
    }
    let throttleDelta = 0;
    if (held('KeyW')) throttleDelta += 0.55;
    if (held('KeyS')) throttleDelta -= 0.55;
    const wheel = wheelThrottle;
    wheelThrottle = 0;
    return {
      pitch, roll,
      rudder: (held('KeyE') ? 1 : 0) - (held('KeyQ') ? 1 : 0),
      throttleDelta,
      throttleStep: wheel,
      boost: held('ShiftLeft', 'ShiftRight'),
      brake: held('Space'),
    };
  }

  return { readControls, mouse };
}
