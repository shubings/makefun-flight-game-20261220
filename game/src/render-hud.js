// Instruments and overlays: compass tape, speed and altitude tapes, the lit
// instrument panel (artificial horizon, dials, fuel, throttle, gear lamps),
// a valley minimap, target marker, warnings, and the menu / help / result
// cards. Everything is drawn on the same canvas as the scene.

import { HELP_LINES, MISSIONS, PLANE } from './config.js';
import { formatTime, headingDegrees } from './flight-model.js';
import { clamp } from './world.js';

const INK = '#eef6ff';
const DIM = 'rgba(210,228,245,0.78)';
const PANEL = 'rgba(10,20,34,0.72)';
const EDGE = 'rgba(140,200,240,0.45)';
const GOLD = '#ffb020';
const CYAN = '#5fd8f5';
const RED = '#ff5545';
const GREEN = '#4ade80';

export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let buttons = [];   // clickable mission cards, refreshed each menu draw

  function panel(x, y, w, h, r = 12) {
    ctx.fillStyle = PANEL;
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill(); ctx.stroke();
  }

  function text(str, x, y, size, colour = INK, align = 'left', weight = 700) {
    ctx.fillStyle = colour;
    ctx.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  // --- tapes ---------------------------------------------------------------
  function drawCompass(state, W, s) {
    const w = 430 * s, h = 40 * s, x = W / 2 - w / 2, y = 14 * s;
    panel(x, y, w, h, 10 * s);
    const heading = headingDegrees(state);
    const pxPerDeg = w / 110;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x + 4, y + 3, w - 8, h - 6, 8 * s); ctx.clip();
    for (let d = Math.floor((heading - 60) / 5) * 5; d < heading + 60; d += 5) {
      const deg = ((d % 360) + 360) % 360;
      const tx = W / 2 + (d - heading) * pxPerDeg;
      const major = deg % 30 === 0;
      ctx.strokeStyle = major ? INK : DIM;
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(tx, y + h - 6 * s);
      ctx.lineTo(tx, y + h - (major ? 17 : 12) * s);
      ctx.stroke();
      if (major) {
        const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[deg] ?? String(deg / 10).padStart(2, '0');
        text(label, tx, y + 13 * s, 15 * s, deg % 90 === 0 ? GOLD : INK, 'center');
      }
    }
    ctx.restore();
    // Heading readout box and lubber line.
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 7 * s, y + h - 2); ctx.lineTo(W / 2 + 7 * s, y + h - 2);
    ctx.lineTo(W / 2, y + h - 11 * s); ctx.closePath(); ctx.fill();
    panel(W / 2 - 34 * s, y + h + 4 * s, 68 * s, 26 * s, 7 * s);
    text(`${String(Math.round(heading)).padStart(3, '0')}°`, W / 2, y + h + 17 * s, 17 * s, GOLD, 'center');
  }

  function drawTape(x, y, w, h, value, step, label, unit, s, dangerBelow = null) {
    panel(x, y, w, h, 10 * s);
    const pxPerUnit = h / (step * 7);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 8 * s); ctx.clip();
    const first = Math.floor((value - step * 4) / step) * step;
    for (let v = first; v < value + step * 4.5; v += step) {
      if (v < 0) continue;
      const ty = y + h / 2 - (v - value) * pxPerUnit;
      ctx.strokeStyle = DIM; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x + w - 16 * s, ty); ctx.lineTo(x + w - 6 * s, ty); ctx.stroke();
      text(String(Math.round(v)), x + w - 20 * s, ty, 14 * s, DIM, 'right', 600);
    }
    if (dangerBelow !== null) { // red band under the stall / ground zone
      const ty = y + h / 2 - (dangerBelow - value) * pxPerUnit;
      ctx.fillStyle = 'rgba(255,70,50,0.35)';
      ctx.fillRect(x + 4, Math.max(y + 4, ty), 9 * s, y + h - Math.max(y + 4, ty) - 4);
    }
    ctx.restore();
    // Current value box with pointer.
    ctx.fillStyle = '#0d2c44';
    ctx.strokeStyle = CYAN; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(x + 5 * s, y + h / 2 - 17 * s, w - 10 * s, 34 * s, 7 * s);
    ctx.fill(); ctx.stroke();
    text(String(Math.round(value)), x + w / 2, y + h / 2 - 3 * s, 21 * s, INK, 'center', 800);
    text(unit, x + w / 2, y + h / 2 + 11 * s, 10.5 * s, DIM, 'center', 600);
    text(label, x + w / 2, y - 13 * s, 13 * s, DIM, 'center', 700);
  }

  // --- instrument panel ------------------------------------------------------
  function dial(cx, cy, r, label, value, min, max, digital, colour, s) {
    ctx.fillStyle = '#0a1826';
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
      ctx.strokeStyle = i % 5 === 0 ? INK : DIM;
      ctx.lineWidth = i % 5 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8);
      ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
      ctx.stroke();
    }
    const t = clamp((value - min) / (max - min), 0, 1);
    const a = Math.PI * 0.75 + t * Math.PI * 1.5;
    ctx.strokeStyle = colour; ctx.lineWidth = 3 * s; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * r * 0.16, cy - Math.sin(a) * r * 0.16);
    ctx.lineTo(cx + Math.cos(a) * r * 0.76, cy + Math.sin(a) * r * 0.76);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.arc(cx, cy, 3.4 * s, 0, Math.PI * 2); ctx.fill();
    text(digital, cx, cy + r * 0.48, 14.5 * s, INK, 'center', 800);
    text(label, cx, cy + r + 12 * s, 11.5 * s, DIM, 'center', 700);
  }

  function artificialHorizon(cx, cy, r, state, s) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-state.roll * 0.9);
    const pitchPx = clamp(state.pitch, -0.6, 0.6) * r * 1.15;
    ctx.fillStyle = '#3d84c6';
    ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
    ctx.fillStyle = '#7a5c38';
    ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.4;
    for (const off of [-0.45, 0.45]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.34, pitchPx + off * r);
      ctx.lineTo(r * 0.34, pitchPx + off * r);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    // Fixed aeroplane symbol.
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3.4 * s; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy);
    ctx.lineTo(cx - r * 0.2, cy + r * 0.14);
    ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy);
    ctx.lineTo(cx + r * 0.2, cy + r * 0.14);
    ctx.stroke();
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(cx, cy, 3.2 * s, 0, Math.PI * 2); ctx.fill();
    text('ATTITUDE', cx, cy + r + 12 * s, 11.5 * s, DIM, 'center', 700);
  }

  function bar(x, y, w, h, t, colour, label, valueText, s) {
    text(label, x, y - 10 * s, 11.5 * s, DIM, 'left', 700);
    text(valueText, x + w, y - 10 * s, 12.5 * s, INK, 'right', 800);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
    ctx.fillStyle = colour;
    if (t > 0.01) {
      ctx.beginPath(); ctx.roundRect(x, y, Math.max(h, w * clamp(t, 0, 1)), h, h / 2); ctx.fill();
    }
  }

  function lamp(x, y, w, h, label, on, colour, s) {
    ctx.fillStyle = on ? colour : 'rgba(255,255,255,0.10)';
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6 * s); ctx.fill(); ctx.stroke();
    text(label, x + w / 2, y + h / 2 + 0.5, 12.5 * s, on ? '#10202f' : DIM, 'center', 800);
  }

  function drawPanel(state, W, H, s) {
    const w = 660 * s, h = 124 * s, x = W / 2 - w / 2, y = H - h - 12 * s;
    panel(x, y, w, h, 16 * s);
    const cy = y + 52 * s, r = 40 * s;
    artificialHorizon(x + 62 * s, cy, r, state, s);
    dial(x + 162 * s, cy, r, 'AIRSPEED', state.speed * 3.6, 0, 340,
      `${Math.round(state.speed * 3.6)}`, CYAN, s);
    dial(x + 262 * s, cy, r, 'ALTITUDE m', state.y, 0, 800,
      `${Math.round(state.y)}`, GOLD, s);
    dial(x + 362 * s, cy, r, 'VERT m/s', state.verticalSpeed, -20, 20,
      `${state.verticalSpeed >= 0 ? '+' : ''}${state.verticalSpeed.toFixed(0)}`,
      state.verticalSpeed < -6 ? RED : GREEN, s);
    const bx = x + 428 * s, bw = 140 * s;
    bar(bx, y + 34 * s, bw, 11 * s, state.throttle, CYAN, 'THROTTLE',
      `${Math.round(state.throttle * 100)}%`, s);
    bar(bx, y + 68 * s, bw, 11 * s, state.fuel / 100,
      state.fuel < 18 ? RED : GOLD, 'FUEL', `${Math.round(state.fuel)}%`, s);
    bar(bx, y + 102 * s, bw, 11 * s, state.hull / 100,
      state.hull < 45 ? RED : GREEN, 'HULL', `${Math.round(state.hull)}%`, s);
    const lx = x + 584 * s;
    lamp(lx, y + 16 * s, 62 * s, 26 * s, 'GEAR', state.gearDown, GREEN, s);
    lamp(lx, y + 50 * s, 62 * s, 26 * s, 'FLAP', state.flaps, GOLD, s);
    lamp(lx, y + 84 * s, 62 * s, 26 * s,
      state.onGround ? 'PARK' : 'FLY', true, state.onGround ? GOLD : CYAN, s);
  }

  // --- mission card, minimap, target ---------------------------------------
  function drawMissionCard(state, s) {
    const x = 16 * s, y = 16 * s, w = 272 * s, h = 96 * s;
    panel(x, y, w, h, 12 * s);
    text(state.mission.name.toUpperCase(), x + 14 * s, y + 20 * s, 15 * s, GOLD);
    // Ring pips.
    for (let i = 0; i < state.rings.length; i++) {
      const px = x + 20 * s + i * 24 * s, py = y + 48 * s;
      ctx.strokeStyle = i < state.nextRing ? GREEN : i === state.nextRing ? GOLD : DIM;
      ctx.lineWidth = i === state.nextRing ? 3.4 : 2.2;
      ctx.beginPath(); ctx.arc(px, py, 8 * s, 0, Math.PI * 2); ctx.stroke();
      if (i < state.nextRing) {
        ctx.fillStyle = GREEN;
        ctx.beginPath(); ctx.arc(px, py, 3.4 * s, 0, Math.PI * 2); ctx.fill();
      }
    }
    const goal = state.nextRing >= state.rings.length
      ? 'Land on the runway' : `Ring ${state.nextRing + 1} of ${state.rings.length}`;
    text(goal, x + 14 * s, y + 74 * s, 15 * s, INK);
    text(`SCORE ${state.score}`, x + w - 14 * s, y + 20 * s, 15 * s, INK, 'right', 800);
    text(formatTime(state.time), x + w - 14 * s, y + 74 * s, 15 * s, DIM, 'right', 700);
  }

  function drawMinimap(state, W, s) {
    const size = 158 * s, x = W - size - 16 * s, y = 16 * s;
    panel(x, y, size, size, 12 * s);
    const scale = size / 4600;                       // valley is ~4.6 km across
    const mx = (wx) => x + size / 2 + wx * scale;
    const mz = (wz) => y + size / 2 + wz * scale;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x + 3, y + 3, size - 6, size - 6, 10 * s); ctx.clip();
    ctx.fillStyle = 'rgba(46,92,58,0.55)';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = 'rgba(90,170,230,0.8)';       // the river
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    for (let z = -2300; z <= 2300; z += 160) {
      const rx = 520 + 260 * Math.sin(z * 0.00085 + 0.8);
      if (z === -2300) ctx.moveTo(mx(rx), mz(z)); else ctx.lineTo(mx(rx), mz(z));
    }
    ctx.stroke();
    ctx.fillStyle = '#dfe6ec';                        // runway strip
    ctx.fillRect(mx(-31), mz(-490), 62 * scale + 2, 980 * scale);
    state.rings.forEach((ring, i) => {
      ctx.strokeStyle = i < state.nextRing ? GREEN : i === state.nextRing ? GOLD : CYAN;
      ctx.lineWidth = i === state.nextRing ? 2.6 : 1.6;
      ctx.beginPath(); ctx.arc(mx(ring.x), mz(ring.z), 6 * s, 0, Math.PI * 2); ctx.stroke();
    });
    // Course line through remaining rings.
    ctx.strokeStyle = 'rgba(255,210,110,0.55)';
    ctx.lineWidth = 1.6; ctx.setLineDash([5 * s, 5 * s]);
    ctx.beginPath();
    ctx.moveTo(mx(state.x), mz(state.z));
    for (let i = state.nextRing; i < state.rings.length; i++) {
      ctx.lineTo(mx(state.rings[i].x), mz(state.rings[i].z));
    }
    if (state.nextRing >= state.rings.length) ctx.lineTo(mx(0), mz(0));
    ctx.stroke(); ctx.setLineDash([]);
    // The plane as a little arrow.
    ctx.save();
    ctx.translate(mx(state.x), mz(state.z));
    ctx.rotate(state.heading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -8 * s); ctx.lineTo(5 * s, 6.5 * s); ctx.lineTo(0, 3 * s);
    ctx.lineTo(-5 * s, 6.5 * s); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.restore();
    text('N', x + size / 2, y + 12 * s, 13 * s, GOLD, 'center', 800);
  }

  function drawTargetMarker(state, cam, project, W, H, s, time) {
    const ring = state.rings[state.nextRing];
    const target = ring ?? { x: 0, y: 26, z: state.z > 0 ? 430 : -430 };
    const dist = Math.round(Math.hypot(state.x - target.x, state.y - target.y, state.z - target.z));
    const p = project(cam, target.x, target.y, target.z);
    const label = ring ? `${dist} m` : `RUNWAY ${dist} m`;
    if (p && p.x > 30 && p.x < W - 30 && p.y > 30 && p.y < H - 30) {
      const r = (13 + Math.sin(time * 4) * 2.5) * s;
      ctx.strokeStyle = GOLD; ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x + r, p.y);
      ctx.lineTo(p.x, p.y + r); ctx.lineTo(p.x - r, p.y);
      ctx.closePath(); ctx.stroke();
      text(label, p.x, p.y + r + 13 * s, 15 * s, GOLD, 'center', 800);
    } else {
      // Off-screen: an arrow at the screen edge pointing the way.
      const bearing = Math.atan2(target.x - state.x, -(target.z - state.z));
      let rel = bearing - state.heading;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const ax = W / 2 + Math.sin(rel) * W * 0.40;
      const ay = H * 0.42 - Math.cos(rel) * H * 0.30 + H * 0.12;
      ctx.save();
      ctx.translate(clamp(ax, 46 * s, W - 46 * s), clamp(ay, 120 * s, H - 190 * s));
      ctx.rotate(rel);
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.moveTo(0, -17 * s); ctx.lineTo(11 * s, 10 * s); ctx.lineTo(-11 * s, 10 * s);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      text(label, clamp(ax, 46 * s, W - 46 * s),
        clamp(ay, 120 * s, H - 190 * s) + 28 * s, 14.5 * s, GOLD, 'center', 800);
    }
  }

  function drawWarnings(state, W, s, time) {
    const warnings = [];
    if (state.stallWarning) warnings.push(['⚠ STALL — nose down, add power', RED]);
    if (state.fuel <= 0 && !state.onGround) warnings.push(['ENGINE OUT — glide to the strip', RED]);
    else if (state.lowFuelWarning) warnings.push(['LOW FUEL', GOLD]);
    if (!state.gearDown && !state.onGround && state.y < 130 && state.verticalSpeed < -1) {
      warnings.push(['GEAR UP — press G before landing', GOLD]);
    }
    if (state.onGround && state.speed < 2 && state.time < 3) {
      warnings.push(['Throttle up with W — rotate at 130 km/h', CYAN]);
    }
    warnings.forEach(([msg, colour], i) => {
      const flash = colour === RED && Math.floor(time * 2.4) % 2 === 0;
      const w = ctx.measureText(msg).width;
      const y = 108 * s + i * 36 * s;
      panel(W / 2 - 235 * s, y - 16 * s, 470 * s, 32 * s, 9 * s);
      text(msg, W / 2, y + 1, 17 * s, flash ? '#ffffff' : colour, 'center', 800);
      void w;
    });
    if (state.message && state.time < state.messageUntil) {
      const y = 108 * s + warnings.length * 36 * s;
      panel(W / 2 - 260 * s, y - 17 * s, 520 * s, 34 * s, 9 * s);
      text(state.message, W / 2, y + 1, 18 * s, INK, 'center', 750);
    }
  }

  function drawCrosshair(W, H, s) {
    const cx = W / 2, cy = H * 0.46;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(cx, cy, 13 * s, 0, Math.PI * 2); ctx.stroke();
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1]]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * 17 * s, cy + dy * 17 * s);
      ctx.lineTo(cx + dx * 27 * s, cy + dy * 27 * s);
      ctx.stroke();
    }
  }

  // --- overlays --------------------------------------------------------------
  function drawMenu(selected, W, H, s, time) {
    const shade = ctx.createLinearGradient(0, 0, W * 0.72, 0);
    shade.addColorStop(0, 'rgba(6,16,30,0.88)');
    shade.addColorStop(1, 'rgba(6,16,30,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
    const x = 54 * s;
    text('SKY COURIER', x, 84 * s, 58 * s, '#ffffff', 'left', 900);
    text('R I N G   R U N', x + 3 * s, 128 * s, 25 * s, GOLD, 'left', 800);
    text('Fly the mail through every glowing ring,', x, 168 * s, 19 * s, INK, 'left', 600);
    text('then land her back on the valley strip.', x, 194 * s, 19 * s, INK, 'left', 600);
    buttons = [];
    MISSIONS.forEach((mission, i) => {
      const by = 232 * s + i * 104 * s, bw = 470 * s, bh = 90 * s;
      const active = i === selected;
      ctx.fillStyle = active ? 'rgba(255,176,32,0.20)' : 'rgba(12,26,44,0.78)';
      ctx.strokeStyle = active ? GOLD : EDGE;
      ctx.lineWidth = active ? 2.6 : 1.4;
      ctx.beginPath(); ctx.roundRect(x, by, bw, bh, 14 * s); ctx.fill(); ctx.stroke();
      text(mission.name, x + 20 * s, by + 26 * s, 22 * s, active ? GOLD : INK, 'left', 850);
      text(mission.brief, x + 20 * s, by + 52 * s, 15.5 * s, INK, 'left', 550);
      text(mission.detail, x + 20 * s, by + 74 * s, 14 * s, DIM, 'left', 600);
      buttons.push({ x, y: by, w: bw, h: bh, mission: i });
    });
    const pulse = 0.72 + Math.sin(time * 3) * 0.28;
    ctx.globalAlpha = pulse;
    text('ENTER — take off from the runway', x, 578 * s, 21 * s, '#ffffff', 'left', 850);
    ctx.globalAlpha = 1;
    text('T — air start · 1/2/3 or click — choose sortie · H — help', x, 610 * s, 16 * s, DIM, 'left', 600);
    text('Mouse steers · wheel or W/S throttle · G gear · F flaps', x, 638 * s, 16 * s, DIM, 'left', 600);
  }

  function drawHelp(W, H, s) {
    ctx.fillStyle = 'rgba(5,12,22,0.72)';
    ctx.fillRect(0, 0, W, H);
    const w = 560 * s, h = 560 * s, x = W / 2 - w / 2, y = H / 2 - h / 2;
    panel(x, y, w, h, 18 * s);
    text('HOW TO FLY', W / 2, y + 42 * s, 30 * s, GOLD, 'center', 900);
    HELP_LINES.forEach(([key, what], i) => {
      const ly = y + 92 * s + i * 34 * s;
      text(key, x + 196 * s, ly, 17 * s, CYAN, 'right', 800);
      text(what, x + 216 * s, ly, 17 * s, INK, 'left', 550);
    });
    text('Thread every gold ring, watch the fuel, and land', W / 2, y + h - 62 * s, 16.5 * s, DIM, 'center', 600);
    text('gently on the strip with the gear down.  H — close', W / 2, y + h - 36 * s, 16.5 * s, DIM, 'center', 600);
  }

  function drawResult(state, W, H, s) {
    ctx.fillStyle = state.phase === 'crashed' ? 'rgba(40,8,6,0.55)' : 'rgba(6,20,14,0.45)';
    ctx.fillRect(0, 0, W, H);
    const w = 560 * s, h = 340 * s, x = W / 2 - w / 2, y = H / 2 - h / 2 - 30 * s;
    panel(x, y, w, h, 18 * s);
    text(state.result.title.toUpperCase(), W / 2, y + 52 * s, 36 * s,
      state.phase === 'crashed' ? RED : GREEN, 'center', 900);
    state.result.lines.forEach((line, i) => {
      const last = i === state.result.lines.length - 1;
      text(line, W / 2, y + 112 * s + i * 38 * s, last ? 23 * s : 19 * s,
        last ? GOLD : INK, 'center', last ? 850 : 600);
    });
    text('ENTER — fly again · ESC — choose sortie', W / 2, y + h - 34 * s, 17 * s, DIM, 'center', 700);
  }

  function draw(state, ui, cam, project) {
    const W = canvas.width, H = canvas.height, s = H / 720;
    if (ui.screen === 'menu') {
      drawMenu(ui.selectedMission, W, H, s, ui.time);
      return;
    }
    buttons = [];
    drawCrosshair(W, H, s);
    drawCompass(state, W, s);
    drawTape(16 * s, 210 * s, 92 * s, 300 * s, state.speed * 3.6, 40,
      'SPEED', 'km/h', s, (PLANE.stallSpeed - (state.flaps ? 5 : 0)) * 3.6);
    drawTape(W - 108 * s, 210 * s, 92 * s, 300 * s, state.y, 100,
      'ALTITUDE', 'metres', s, null);
    drawMissionCard(state, s);
    drawMinimap(state, W, s);
    if (state.phase === 'flying') drawTargetMarker(state, cam, project, W, H, s, ui.time);
    drawWarnings(state, W, s, ui.time);
    drawPanel(state, W, H, s);
    text('Mouse steer · W/S throttle · G gear · F flaps · H help',
      18 * s, H - 20 * s, 13.5 * s, 'rgba(220,238,255,0.72)', 'left', 600);
    if (ui.muted) text('MUTED (M)', W - 18 * s, H - 20 * s, 13.5 * s, GOLD, 'right', 700);
    if (ui.screen === 'paused') {
      ctx.fillStyle = 'rgba(5,12,22,0.55)';
      ctx.fillRect(0, 0, W, H);
      text('PAUSED', W / 2, H * 0.42, 46 * s, '#ffffff', 'center', 900);
      text('P — resume · R — restart · ESC — menu', W / 2, H * 0.42 + 46 * s, 18 * s, DIM, 'center', 650);
    } else if (ui.screen === 'help') {
      drawHelp(W, H, s);
    } else if (state.phase !== 'flying') {
      drawResult(state, W, H, s);
    }
  }

  return {
    draw,
    hitTest(px, py) {
      const hit = buttons.find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
      return hit ? hit.mission : null;
    },
  };
}
