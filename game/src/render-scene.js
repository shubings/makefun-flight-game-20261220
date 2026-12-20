// The 3D view, drawn with plain canvas 2D: a perspective projection of a
// heightfield valley (fields, river, lake, ridge), the runway and airfield,
// pine trees, clouds, glowing course rings and the courier plane itself in
// chase view. Painter's algorithm throughout — far things first.

import { PLANE, RUNWAY } from './config.js';
import { BUILDINGS, WATER_LEVEL, clamp, cloudsNear, hash2, onRunway, terrainHeight, treesNear } from './world.js';

const SUN_AZIMUTH = { morning: 1.85, sunset: 4.62, dusk: 4.95 }; // radians, compass-style

function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function css(rgb, shade = 1, alpha = 1) {
  return `rgba(${Math.round(clamp(rgb[0] * shade, 0, 255))},${Math.round(clamp(rgb[1] * shade, 0, 255))},${Math.round(clamp(rgb[2] * shade, 0, 255))},${alpha})`;
}

// Camera sits behind and above the plane, looking along its heading with a
// softened copy of its pitch, so the horizon stays readable in a climb.
export function makeCamera(state, mode, width, height) {
  const dist = mode === 2 ? 2 : mode === 1 ? 78 : 46;
  const lift = mode === 2 ? 3.2 : mode === 1 ? 34 : 15;
  const fx = Math.sin(state.heading), fz = -Math.cos(state.heading);
  // Aim slightly down at the aeroplane so she sits mid-frame with the
  // horizon and the next ring above her, not hidden behind the panel.
  const pitch = mode === 2 ? state.pitch
    : state.pitch * 0.55 - (mode === 1 ? 0.33 : 0.225);
  return {
    x: state.x - fx * dist, y: state.y + lift, z: state.z - fz * dist,
    fx, fz, pitch,
    rx: Math.cos(state.heading), rz: Math.sin(state.heading),
    focal: height * 1.02, cx: width / 2, cy: height * (mode === 2 ? 0.5 : 0.46),
    width, height,
  };
}

export function project(cam, x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const cosP = Math.cos(cam.pitch), sinP = Math.sin(cam.pitch);
  const depth = (dx * cam.fx + dz * cam.fz) * cosP + dy * sinP;
  if (depth < 3) return null;
  const side = dx * cam.rx + dz * cam.rz;
  const up = dy * cosP - (dx * cam.fx + dz * cam.fz) * sinP;
  return {
    x: cam.cx + cam.focal * side / depth,
    y: cam.cy - cam.focal * up / depth,
    depth, scale: cam.focal / depth,
  };
}

export function createScene(canvas) {
  const ctx = canvas.getContext('2d');

  function drawSky(cam, palette, paletteName, state) {
    const { width: W, height: H } = cam;
    const grad = ctx.createLinearGradient(0, 0, 0, H * 0.72);
    grad.addColorStop(0, palette.skyTop);
    grad.addColorStop(0.55, palette.skyMid);
    grad.addColorStop(1, palette.skyLow);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // Sun disc with glow, placed by its real azimuth against the heading.
    let rel = SUN_AZIMUTH[paletteName] - state.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    if (Math.abs(rel) < 1.25) {
      const sx = cam.cx + Math.tan(rel) * cam.focal;
      const sy = H * palette.sunY - state.pitch * H * 0.35;
      const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, H * 0.34);
      glow.addColorStop(0, palette.sun);
      glow.addColorStop(0.18, 'rgba(255,240,200,0.55)');
      glow.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sx - H * 0.34, sy - H * 0.34, H * 0.68, H * 0.68);
      ctx.fillStyle = palette.sun;
      ctx.beginPath(); ctx.arc(sx, sy, H * 0.032, 0, Math.PI * 2); ctx.fill();
    }
    if (paletteName === 'dusk') { // early stars overhead
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 90; i++) {
        const x = hash2(i, 7) * W, y = hash2(i, 13) * H * 0.34;
        ctx.globalAlpha = 0.25 + hash2(i, 21) * 0.6;
        ctx.fillRect(x, y, 1.8, 1.8);
      }
      ctx.globalAlpha = 1;
    }
  }

  function terrainColour(palette, x, z, h, slope) {
    if (h < WATER_LEVEL + 0.6) return hexRgb(palette.water);
    if (h < 4.6) return hexRgb(palette.sand);
    if (h > 300) return hexRgb(palette.snow);
    if (h > 205 || slope > 0.55) return mix(hexRgb(palette.rock), hexRgb(palette.snow), clamp((h - 205) / 130, 0, 1));
    if (h < 78 && slope < 0.22) {
      // Patchwork farmland: big hashed fields in the flat valley floor.
      const cell = hash2(Math.floor(x / 155), Math.floor(z / 155));
      if (cell < 0.34) return hexRgb(palette.fieldA);
      if (cell < 0.52) return hexRgb(palette.fieldB);
      return hexRgb(palette.grassLow);
    }
    return mix(hexRgb(palette.grassLow), hexRgb(palette.grassHigh), clamp((h - 60) / 150, 0, 1));
  }

  function drawTerrain(cam, palette) {
    const fog = hexRgb(palette.fog);
    const rows = 36, cols = 52;
    const depths = [];
    for (let i = 0; i < rows; i++) depths.push(26 * Math.pow(3200 / 26, i / (rows - 1)));
    // Vertex grid in camera space: rows march away, columns fan out.
    const grid = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      const depth = depths[r];
      for (let c = 0; c <= cols; c++) {
        const lateral = (c / cols * 2 - 1) * depth * 1.18;
        const x = cam.x + cam.fx * depth + cam.rx * lateral;
        const z = cam.z + cam.fz * depth + cam.rz * lateral;
        let h = terrainHeight(x, z);
        if (h < WATER_LEVEL) h = WATER_LEVEL;      // flat water surface
        row.push({ x, z, h, p: project(cam, x, h, z) });
      }
      grid.push(row);
    }
    for (let r = rows - 2; r >= 0; r--) {
      for (let c = 0; c < cols; c++) {
        const a = grid[r][c], b = grid[r][c + 1], d = grid[r + 1][c + 1], e = grid[r + 1][c];
        if (!a.p || !b.p || !d.p || !e.p) continue;
        const hAvg = (a.h + b.h + d.h + e.h) / 4;
        const slope = Math.abs(b.h - a.h) / Math.max(20, depths[r] * 0.06)
          + Math.abs(e.h - a.h) / Math.max(20, depths[r + 1] - depths[r]);
        let colour = terrainColour(palette, (a.x + d.x) / 2, (a.z + d.z) / 2, hAvg, slope);
        const shade = clamp(0.86 + (a.h - d.h) * 0.006 + (b.h - e.h) * 0.003, 0.62, 1.12);
        const fogT = clamp((depths[r] - 700) / 2400, 0, 0.92);
        colour = mix(colour, fog, fogT);
        ctx.fillStyle = css(colour, shade * palette.ambient + (1 - palette.ambient) * 0.35);
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y);
        ctx.lineTo(d.p.x, d.p.y); ctx.lineTo(e.p.x, e.p.y);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
  }

  function quad(points, fill) {
    if (points.some((p) => !p)) return;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath(); ctx.fill();
  }

  function drawRunway(cam, palette, paletteName, time) {
    const hw = RUNWAY.width / 2, hl = RUNWAY.length / 2, y = RUNWAY.elevation + 0.4;
    const corner = (x, z) => project(cam, x, y, z);
    // Apron and strip.
    quad([corner(-hw - 26, -hl - 30), corner(hw + 26, -hl - 30),
      corner(hw + 26, hl + 30), corner(-hw - 26, hl + 30)], 'rgba(90,96,90,0.85)');
    quad([corner(-hw, -hl), corner(hw, -hl), corner(hw, hl), corner(-hw, hl)], '#3b4048');
    // Edge lines and centreline dashes.
    ctx.strokeStyle = 'rgba(245,245,240,0.9)';
    for (const sideX of [-hw + 2.5, hw - 2.5]) {
      const a = corner(sideX, -hl), b = corner(sideX, hl);
      if (a && b) {
        ctx.lineWidth = clamp(a.scale * 1.1, 1, 5);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(250,250,245,0.95)';
    for (let z = -hl + 55; z < hl - 40; z += 64) {
      quad([corner(-1.6, z), corner(1.6, z), corner(1.6, z + 34), corner(-1.6, z + 34)],
        'rgba(250,250,245,0.95)');
    }
    // Threshold piano keys at both ends.
    for (const endZ of [-hl, hl]) {
      const dir = endZ < 0 ? 1 : -1;
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const x = i * 8;
        quad([corner(x - 2.2, endZ + dir * 8), corner(x + 2.2, endZ + dir * 8),
          corner(x + 2.2, endZ + dir * 52), corner(x - 2.2, endZ + dir * 52)],
          'rgba(250,250,245,0.95)');
      }
    }
    // Edge lights — always on, glorious at dusk.
    const glow = paletteName === 'dusk' ? 1 : 0.55;
    for (let z = -hl; z <= hl; z += 82) {
      for (const sideX of [-hw - 4, hw + 4]) {
        const p = project(cam, sideX, y + 1.6, z);
        if (!p) continue;
        const r = clamp(p.scale * 1.5, 1.2, 6);
        ctx.fillStyle = `rgba(255,214,120,${glow})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255,190,80,${glow * 0.3})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Windsock by the tower, swinging in the valley breeze.
    const base = project(cam, 96, RUNWAY.elevation, -140);
    const top = project(cam, 96, RUNWAY.elevation + 17, -140);
    if (base && top) {
      ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = clamp(base.scale, 1, 3);
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      const sway = Math.sin(time * 1.7) * 0.35;
      const tip = project(cam, 96 + Math.cos(sway) * 13, RUNWAY.elevation + 15.4,
        -140 + Math.sin(sway) * 13);
      if (tip) {
        ctx.strokeStyle = '#e8641e'; ctx.lineWidth = clamp(base.scale * 2.4, 2, 7);
        ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
      }
    }
  }

  function drawBuildings(cam, palette) {
    const sorted = [...BUILDINGS].sort((a, b) =>
      Math.hypot(b.x - cam.x, b.z - cam.z) - Math.hypot(a.x - cam.x, a.z - cam.z));
    for (const b of sorted) {
      const y0 = terrainHeight(b.x, b.z);
      const hw = b.w / 2, hd = b.d / 2;
      const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
      const bottom = corners.map(([dx, dz]) => project(cam, b.x + dx, y0, b.z + dz));
      const top = corners.map(([dx, dz]) => project(cam, b.x + dx, y0 + b.h, b.z + dz));
      if (bottom.some((p) => !p) || top.some((p) => !p)) continue;
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        // Only faces turned towards the camera.
        const midX = b.x + (corners[i][0] + corners[j][0]) / 2;
        const midZ = b.z + (corners[i][1] + corners[j][1]) / 2;
        const outward = [midX - b.x, midZ - b.z];
        const toCam = [cam.x - midX, cam.z - midZ];
        if (outward[0] * toCam[0] + outward[1] * toCam[1] <= 0) continue;
        quad([bottom[i], bottom[j], top[j], top[i]],
          css(mix(hexRgb(b.wall), hexRgb(palette.fog), 0.12), 0.82 + i * 0.06));
        if (b.name === 'tower' && i % 2 === 0) { // glass cab band
          const cabB = corners.map(([dx, dz]) => project(cam, b.x + dx * 1.04, y0 + b.h * 0.78, b.z + dz * 1.04));
          if (cabB.every(Boolean)) quad([cabB[i], cabB[j], top[j], top[i]], '#2c4a63');
        }
      }
      quad(top, css(mix(hexRgb(b.roof), hexRgb(palette.fog), 0.1), 1));
    }
  }

  function drawTrees(cam, palette, state) {
    const trees = treesNear(state.x, state.z, 1500)
      .map((t) => ({ ...t, p: project(cam, t.x, t.y, t.z) }))
      .filter((t) => t.p && t.p.depth > 24)
      .sort((a, b) => b.p.depth - a.p.depth);
    for (const t of trees) {
      const hPx = t.size * t.p.scale;
      if (hPx < 4 || hPx > 340) continue;
      const wPx = hPx * 0.42;
      const fogT = clamp((t.p.depth - 700) / 1800, 0, 0.85);
      const colour = css(mix(hexRgb(t.tone > 0.5 ? palette.tree : palette.treeDark),
        hexRgb(palette.fog), fogT));
      ctx.fillStyle = colour;
      for (let layer = 0; layer < 3; layer++) {
        const ly = t.p.y - hPx * (0.18 + layer * 0.27);
        const lw = wPx * (1 - layer * 0.26);
        ctx.beginPath();
        ctx.moveTo(t.p.x - lw / 2, ly);
        ctx.lineTo(t.p.x + lw / 2, ly);
        ctx.lineTo(t.p.x, ly - hPx * 0.42);
        ctx.closePath(); ctx.fill();
      }
    }
  }

  function drawClouds(cam, palette, state, time) {
    const clouds = cloudsNear(state.x, state.z, time)
      .map((c) => ({ ...c, p: project(cam, c.x, c.y, c.z) }))
      .filter((c) => c.p && c.p.depth > 420)
      .sort((a, b) => b.p.depth - a.p.depth);
    for (const c of clouds) {
      const wPx = Math.min(c.size * c.p.scale, cam.width * 0.34);
      if (wPx < 16) continue;
      ctx.fillStyle = palette.cloud;
      // Overlapping round puffs with a flatter base: a cloud, not a disc.
      for (let i = 0; i < c.puffs; i++) {
        const ox = (hash2(c.seed, i) - 0.5) * wPx * 1.15;
        const oy = (hash2(c.seed + 4, i) - 0.5) * wPx * 0.16 - wPx * 0.05;
        const r = wPx * (0.17 + hash2(c.seed + 8, i) * 0.15);
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.arc(c.p.x + ox, c.p.y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.ellipse(c.p.x, c.p.y + wPx * 0.07, wPx * 0.62, wPx * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  function drawRings(cam, state, time) {
    // Far rings first so the next one paints over them.
    const order = state.rings.map((ring, i) => ({ ring, i }))
      .sort((a, b) => Math.hypot(b.ring.x - cam.x, b.ring.z - cam.z)
        - Math.hypot(a.ring.x - cam.x, a.ring.z - cam.z));
    for (const { ring, i } of order) {
      const isNext = i === state.nextRing;
      if (ring.passed && !isNext) continue;
      const centre = project(cam, ring.x, ring.y, ring.z);
      if (!centre) continue;
      const rx = -ring.nz, rz = ring.nx;
      const points = [];
      for (let s = 0; s <= 44; s++) {
        const a = s / 44 * Math.PI * 2;
        points.push(project(cam,
          ring.x + rx * Math.cos(a) * PLANE.ringRadius,
          ring.y + Math.sin(a) * PLANE.ringRadius,
          ring.z + rz * Math.cos(a) * PLANE.ringRadius));
      }
      const pulse = isNext ? 1 + Math.sin(time * 4) * 0.16 : 1;
      ctx.lineJoin = 'round';
      for (const [widthMul, style] of [
        [3.1, isNext ? 'rgba(255,176,32,0.30)' : 'rgba(64,200,235,0.20)'],
        [1.5, isNext ? '#ffb020' : 'rgba(110,220,245,0.75)'],
        [0.62, isNext ? '#fff3d0' : 'rgba(230,250,255,0.9)'],
      ]) {
        ctx.strokeStyle = style;
        ctx.lineWidth = clamp(centre.scale * 2.0 * widthMul * pulse, 1.4, 26);
        ctx.beginPath();
        let pen = false;
        for (const p of points) {
          if (!p) { pen = false; continue; }
          if (!pen) { ctx.moveTo(p.x, p.y); pen = true; } else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      // Beacon column under the next ring so it reads across the valley.
      if (isNext) {
        const groundY = terrainHeight(ring.x, ring.z);
        const foot = project(cam, ring.x, groundY, ring.z);
        if (foot) {
          const grad = ctx.createLinearGradient(0, centre.y, 0, foot.y);
          grad.addColorStop(0, 'rgba(255,176,32,0.4)');
          grad.addColorStop(1, 'rgba(255,176,32,0)');
          ctx.fillStyle = grad;
          const w = clamp(centre.scale * 5, 2, 30);
          ctx.fillRect(centre.x - w / 2, centre.y, w, foot.y - centre.y);
        }
      }
    }
  }

  // The courier plane from behind-above: cream and coral, high wing, tail
  // feathers, spinning prop, gear and nav lights. Banked by her roll.
  function drawPlane(cam, state, mode, time) {
    const { width: W, height: H } = cam;
    if (mode === 2) { // cockpit: just the cowl and prop arc over the nose
      ctx.fillStyle = '#274b5c';
      ctx.beginPath();
      ctx.ellipse(W / 2, H * 1.02, W * 0.21, H * 0.24, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,240,235,0.35)';
      ctx.lineWidth = H * 0.012;
      ctx.beginPath();
      ctx.ellipse(W / 2, H * 0.86, W * 0.085, H * 0.05, 0, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }
    const p = project(cam, state.x, state.y, state.z);
    if (!p) return;
    const span = W * (mode === 1 ? 0.30 : 0.40);
    const u = span / 360;                       // local unit: wingspan = 360u
    ctx.save();
    ctx.translate(p.x, p.y + H * 0.055);
    ctx.rotate(state.roll * 0.82);
    ctx.scale(u, u);
    const cream = '#f4ecd9', coral = '#e0513a', teal = '#1f6f7a', shade = '#d8cbb2';

    // Exhaust puffs trailing from the cowl.
    if (state.throttle > 0.08 && state.phase === 'flying') {
      for (let i = 0; i < 5; i++) {
        const t = (time * 2.2 + i / 5) % 1;
        ctx.fillStyle = `rgba(235,238,240,${0.20 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(16 + t * 26, -34 + t * 120, 5 + t * 15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Tailplane and fin.
    ctx.fillStyle = coral;
    ctx.beginPath();
    ctx.moveTo(-72, 66); ctx.lineTo(-16, 50); ctx.lineTo(16, 50); ctx.lineTo(72, 66);
    ctx.lineTo(66, 80); ctx.lineTo(-66, 80); ctx.closePath(); ctx.fill();
    ctx.fillStyle = teal;
    ctx.beginPath();
    ctx.moveTo(-7, 72); ctx.lineTo(-5, 2); ctx.quadraticCurveTo(0, -12, 7, 0);
    ctx.lineTo(8, 72); ctx.closePath(); ctx.fill();
    ctx.fillStyle = cream;
    ctx.fillRect(-6.5, 26, 14, 9);
    // Wing, with coral tips and aileron lines.
    const wingGrad = ctx.createLinearGradient(0, -16, 0, 42);
    wingGrad.addColorStop(0, cream); wingGrad.addColorStop(1, shade);
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(-182, 16); ctx.lineTo(-40, -10); ctx.lineTo(40, -10); ctx.lineTo(182, 16);
    ctx.lineTo(172, 38); ctx.lineTo(42, 18); ctx.lineTo(-42, 18); ctx.lineTo(-172, 38);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = coral;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 182, 16); ctx.lineTo(s * 138, 8); ctx.lineTo(s * 132, 30);
      ctx.lineTo(s * 172, 38); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,70,50,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(s * 62, 0); ctx.lineTo(s * 128, 12); ctx.stroke();
      // Wing struts down to the fuselage.
      ctx.strokeStyle = teal; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(s * 96, 22); ctx.lineTo(s * 17, 52); ctx.stroke();
    }
    // Flaps droop when selected.
    if (state.flaps) {
      ctx.fillStyle = shade;
      for (const s of [-1, 1]) ctx.fillRect(s > 0 ? 44 : -104, 18, 60, 12);
    }
    // Fuselage: fat at the tail (near us), tapering to the cowl.
    const bodyGrad = ctx.createLinearGradient(-30, 0, 30, 0);
    bodyGrad.addColorStop(0, shade); bodyGrad.addColorStop(0.5, cream);
    bodyGrad.addColorStop(1, shade);
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-19, -58);
    ctx.quadraticCurveTo(-27, -6, -21, 44);
    ctx.quadraticCurveTo(-16, 76, 0, 80);
    ctx.quadraticCurveTo(16, 76, 21, 44);
    ctx.quadraticCurveTo(27, -6, 19, -58);
    ctx.quadraticCurveTo(0, -70, -19, -58);
    ctx.closePath(); ctx.fill();
    // Coral cheatline and parcel-door marking.
    ctx.fillStyle = coral;
    ctx.fillRect(-22, 30, 44, 8);
    ctx.strokeStyle = 'rgba(90,70,50,0.5)'; ctx.lineWidth = 2;
    ctx.strokeRect(-13, 42, 26, 24);
    // Canopy glass with a sky highlight.
    const glass = ctx.createLinearGradient(0, -52, 0, -8);
    glass.addColorStop(0, '#bfe3f5'); glass.addColorStop(0.5, '#3d6e8f');
    glass.addColorStop(1, '#24465e');
    ctx.fillStyle = glass;
    ctx.beginPath(); ctx.ellipse(0, -30, 15, 27, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.ellipse(-5, -42, 5, 11, -0.3, 0, Math.PI * 2); ctx.fill();
    // Cowl and spinning prop disc.
    ctx.fillStyle = teal;
    ctx.beginPath(); ctx.ellipse(0, -60, 19, 12, 0, 0, Math.PI * 2); ctx.fill();
    if (state.speed > 2 || state.throttle > 0.05) {
      ctx.fillStyle = 'rgba(230,235,238,0.20)';
      ctx.beginPath(); ctx.ellipse(0, -66, 62, 13, 0, 0, Math.PI * 2); ctx.fill();
      const a = time * 42;
      ctx.strokeStyle = 'rgba(60,50,40,0.55)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * -58, -66 + Math.sin(a) * 11);
      ctx.lineTo(Math.cos(a) * 58, -66 - Math.sin(a) * 11);
      ctx.stroke();
    }
    ctx.fillStyle = coral;
    ctx.beginPath(); ctx.arc(0, -66, 6, 0, Math.PI * 2); ctx.fill();
    // Landing gear: legs, spats and wheels.
    if (state.gearDown) {
      for (const s of [-1, 1]) {
        ctx.strokeStyle = '#4a4a4a'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(s * 26, 26); ctx.lineTo(s * 44, 58); ctx.stroke();
        ctx.fillStyle = '#2b2b2e';
        ctx.beginPath(); ctx.ellipse(s * 46, 64, 10, 15, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = cream;
        ctx.beginPath(); ctx.arc(s * 46, 64, 4.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#2b2b2e';
      ctx.beginPath(); ctx.ellipse(0, 84, 6, 9, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Nav lights: red left, green right, white strobe blinking on the tail.
    const blink = (time % 1.1) < 0.09;
    for (const [x, colour] of [[-180, '#ff3b30'], [180, '#30d158']]) {
      ctx.fillStyle = colour;
      ctx.beginPath(); ctx.arc(x, 24, 5, 0, Math.PI * 2); ctx.fill();
    }
    if (blink) {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.arc(0, 78, 7, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Soft shadow on the ground below, shrinking with height.
    const groundY = terrainHeight(state.x, state.z);
    const shadow = project(cam, state.x + 14, Math.max(groundY, WATER_LEVEL) + 0.5, state.z + 8);
    const agl = state.y - groundY;
    if (shadow && agl < 320 && mode !== 2) {
      ctx.fillStyle = `rgba(20,35,25,${clamp(0.34 - agl * 0.0009, 0.05, 0.34)})`;
      ctx.beginPath();
      ctx.ellipse(shadow.x, shadow.y, clamp(shadow.scale * 26, 4, 130),
        clamp(shadow.scale * 7, 2, 34), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function draw(state, palette, paletteName, mode, time, cxOffset = 0) {
    const cam = makeCamera(state, mode, canvas.width, canvas.height);
    cam.cx += cxOffset * canvas.width;   // menu pans the plane right of the cards
    drawSky(cam, palette, paletteName, state);
    drawTerrain(cam, palette);
    drawRunway(cam, palette, paletteName, time);
    drawBuildings(cam, palette);
    drawTrees(cam, palette, state);
    drawRings(cam, state, time);
    drawClouds(cam, palette, state, time);
    drawPlane(cam, state, mode, time);
    return cam;
  }

  return { draw };
}
