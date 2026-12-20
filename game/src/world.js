// The valley: deterministic terrain height, the runway, ring courses,
// trees, hangars and clouds. Everything is a pure function of position, so
// the world is the same every visit and needs no stored map.

import { RUNWAY } from './config.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, t) => { const u = clamp((t - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

// Small deterministic hash for scattering trees and fields.
export function hash2(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

// Layered sine hills: a river valley running north-south near x = 500,
// rising to a ridge in the west and rolling farmland in the east.
export function terrainHeight(x, z) {
  let h = 26
    + 34 * Math.sin(x * 0.0011 + 1.7) * Math.cos(z * 0.0009 - 0.6)
    + 20 * Math.sin(x * 0.0027 - z * 0.0019)
    + 9 * Math.sin(x * 0.008 + z * 0.006)
    + 4 * Math.sin(x * 0.021 - z * 0.017);
  // Western ridge, high enough to demand respect on mission 2.
  h += 300 * smooth(-900, -2400, x) * (0.75 + 0.25 * Math.sin(z * 0.0012));
  // Eastern hills.
  h += 130 * smooth(1500, 2800, x);
  // Northern and southern rims close the bowl.
  h += 150 * smooth(1900, 3200, Math.abs(z));
  // The river: carve a winding channel that dips below water level.
  const riverX = 520 + 260 * Math.sin(z * 0.00085 + 0.8);
  const riverDist = Math.abs(x - riverX);
  h = h * (0.35 + 0.65 * smooth(45, 320, riverDist)) - 13 * (1 - smooth(0, 105, riverDist));
  // A lake basin in the south-east.
  const lakeDist = Math.hypot(x - 1250, z - 1350);
  h -= 46 * (1 - smooth(180, 620, lakeDist));
  // Flatten the airfield plateau around the runway.
  const fieldDist = Math.max(Math.abs(x - RUNWAY.x) - 260, Math.abs(z - RUNWAY.z) - 720);
  h = RUNWAY.elevation + (h - RUNWAY.elevation) * smooth(-40, 420, fieldDist);
  return h;
}

export const WATER_LEVEL = 2;

export function onRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin
    && Math.abs(z - RUNWAY.z) <= RUNWAY.length / 2 + margin;
}

// Build the ring course for a mission: each ring faces the direction of
// travel from the previous point, starting from the runway threshold.
export function buildCourse(mission) {
  const rings = [];
  let prev = { x: RUNWAY.x, y: 90, z: -RUNWAY.length / 2 };
  for (const [x, y, z] of mission.rings) {
    const dx = x - prev.x, dz = z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    rings.push({
      x, y, z,
      nx: dx / len, nz: dz / len,   // course normal (direction of travel)
      passed: false,
    });
    prev = { x, y, z };
  }
  return rings;
}

// Trees live on a jittered grid; ask for the ones near a point. Cells are
// hashed, so the forest is stable and endless without storing it.
export function treesNear(cx, cz, radius) {
  const cell = 95;
  const out = [];
  const x0 = Math.floor((cx - radius) / cell), x1 = Math.floor((cx + radius) / cell);
  const z0 = Math.floor((cz - radius) / cell), z1 = Math.floor((cz + radius) / cell);
  for (let gx = x0; gx <= x1; gx++) {
    for (let gz = z0; gz <= z1; gz++) {
      const r = hash2(gx, gz);
      if (r > 0.42) continue;                       // about 42% of cells wooded
      const x = (gx + 0.15 + 0.7 * hash2(gx + 40, gz)) * cell;
      const z = (gz + 0.15 + 0.7 * hash2(gx, gz + 40)) * cell;
      if (Math.hypot(x - cx, z - cz) > radius) continue;
      if (onRunway(x, z, 90)) continue;
      const y = terrainHeight(x, z);
      if (y < WATER_LEVEL + 3 || y > 240) continue; // no pines in the lake or on snow
      out.push({ x, y, z, size: 13 + 12 * hash2(gx + 9, gz + 9), tone: hash2(gx + 3, gz + 7) });
    }
  }
  return out;
}

// Airfield buildings beside the strip: two hangars, a tower, fuel drums and
// a windsock. Boxes described as footprints the renderer extrudes.
export const BUILDINGS = [
  { x: -150, z: -260, w: 74, d: 52, h: 22, roof: '#b5543c', wall: '#e8ddc8', name: 'hangar' },
  { x: -150, z: -120, w: 74, d: 52, h: 22, roof: '#3c6e8a', wall: '#e8ddc8', name: 'hangar' },
  { x: -150, z: 60, w: 44, d: 40, h: 16, roof: '#6a7d4a', wall: '#efe6d2', name: 'office' },
  { x: 140, z: -60, w: 22, d: 22, h: 46, roof: '#33414f', wall: '#d8dde2', name: 'tower' },
  { x: 130, z: 150, w: 56, d: 40, h: 18, roof: '#b5543c', wall: '#e8ddc8', name: 'hangar' },
  { x: 150, z: 320, w: 36, d: 30, h: 12, roof: '#8a6a3c', wall: '#efe6d2', name: 'barn' },
];

// Clouds drift slowly east on a hashed lattice high above the valley.
export function cloudsNear(cx, cz, time) {
  const cell = 620;
  const drift = time * 6;
  const out = [];
  const x0 = Math.floor((cx - 2600) / cell), x1 = Math.floor((cx + 2600) / cell);
  const z0 = Math.floor((cz - 2600) / cell), z1 = Math.floor((cz + 2600) / cell);
  for (let gx = x0; gx <= x1; gx++) {
    for (let gz = z0; gz <= z1; gz++) {
      if (hash2(gx * 3 + 11, gz * 3) > 0.55) continue;
      out.push({
        x: (gx + hash2(gx, gz + 5)) * cell + (drift % cell),
        y: 360 + 190 * hash2(gx + 5, gz),
        z: (gz + hash2(gx + 2, gz)) * cell,
        size: 130 + 170 * hash2(gx + 8, gz + 8),
        puffs: 4 + Math.floor(hash2(gx + 1, gz + 1) * 4),
        seed: gx * 31 + gz * 17,
      });
    }
  }
  return out;
}

export { clamp, smooth };
