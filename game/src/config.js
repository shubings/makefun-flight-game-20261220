// Sky Courier: Ring Run — mission definitions, palettes and tuning constants.
// One clear job: the data the rest of the game reads. No logic lives here.

export const PLANE = {
  maxSpeed: 88,          // m/s, about 317 km/h flat out
  stallSpeed: 27,        // below this the wing stops holding you up
  rotateSpeed: 36,       // speed at which the nose can lift off the runway
  cruiseSpeed: 58,
  tankSeconds: 420,      // fuel at full throttle, scaled by throttle use
  ringRadius: 36,
};

export const RUNWAY = {
  x: 0, z: 0,            // centre of the strip, heading north (towards -z)
  length: 980,
  width: 62,
  elevation: 6,
};

// Three sorties over the same valley. Each changes the ring course, the light,
// the fuel you are trusted with and how forgiving the clock is.
export const MISSIONS = [
  {
    id: 'morning-mail',
    name: '1 · Morning Mail',
    brief: 'Eight wide rings over the river valley, then bring her home.',
    detail: 'Gentle turns · full tank · learn the valley',
    fuel: 100,
    parSeconds: 300,
    palette: 'morning',
    rings: [
      [0, 150, -900], [420, 185, -1500], [980, 230, -1750], [1450, 200, -1150],
      [1380, 165, -350], [820, 210, 250], [150, 240, 700], [-520, 190, 150],
    ],
  },
  {
    id: 'sunset-ridge',
    name: '2 · Sunset Ridge',
    brief: 'Thread the ridge line at golden hour. Mind the high ground.',
    detail: 'Tighter, higher rings · 80% fuel · low sun',
    fuel: 80,
    parSeconds: 270,
    palette: 'sunset',
    rings: [
      [-350, 210, -950], [-1050, 300, -1500], [-1750, 380, -1250], [-2050, 330, -450],
      [-1600, 260, 350], [-850, 320, 850], [-100, 260, 1150], [650, 210, 700],
      [520, 180, -150],
    ],
  },
  {
    id: 'dusk-delivery',
    name: '3 · Dusk Delivery',
    brief: 'One urgent parcel, a darkening valley and a short tank.',
    detail: 'Low rings · 62% fuel · runway lights on',
    fuel: 62,
    parSeconds: 240,
    palette: 'dusk',
    rings: [
      [250, 120, -800], [850, 105, -1250], [1400, 140, -800], [1250, 115, 0],
      [650, 150, 550], [-150, 130, 900], [-800, 160, 450], [-750, 140, -350],
      [-250, 170, -900],
    ],
  },
];

// Sky, fog and terrain colours per time of day. Terrain shades are picked by
// height in render-scene.js; these are the anchors it blends between.
export const PALETTES = {
  morning: {
    skyTop: '#2e6fd8', skyMid: '#7db8ee', skyLow: '#dcefff', fog: '#cfe6f7',
    sun: '#fff3c4', sunX: 0.78, sunY: 0.16,
    water: '#2f7fc4', sand: '#d9c48f', grassLow: '#69a854', grassHigh: '#4c8a4a',
    fieldA: '#8fbc5e', fieldB: '#d8b45e', rock: '#8a8378', snow: '#f4f8fb',
    tree: '#2e6b3e', treeDark: '#1f4d2c', cloud: 'rgba(255,255,255,0.92)',
    ambient: 1,
  },
  sunset: {
    skyTop: '#3a4a9e', skyMid: '#c65f7d', skyLow: '#ffb36b', fog: '#f2b183',
    sun: '#ffd9a0', sunX: 0.16, sunY: 0.34,
    water: '#4a6fae', sand: '#d9a877', grassLow: '#7d9a4e', grassHigh: '#5d7d42',
    fieldA: '#a8a852', fieldB: '#e0a24e', rock: '#96786a', snow: '#ffe9dd',
    tree: '#3d6038', treeDark: '#2a452c', cloud: 'rgba(255,214,190,0.9)',
    ambient: 0.92,
  },
  dusk: {
    skyTop: '#16264f', skyMid: '#3d4a7d', skyLow: '#8a6a8e', fog: '#5d6488',
    sun: '#f7c8a0', sunX: 0.85, sunY: 0.42,
    water: '#274a78', sand: '#9a8a72', grassLow: '#44684a', grassHigh: '#35543e',
    fieldA: '#5d7d4e', fieldB: '#9a8a4e', rock: '#5f5a66', snow: '#cfd8ea',
    tree: '#23402e', treeDark: '#16291e', cloud: 'rgba(190,190,220,0.75)',
    ambient: 0.78,
  },
};

export const HELP_LINES = [
  ['Mouse', 'steer — move to bank and climb/dive'],
  ['Wheel / W · S', 'throttle up / down'],
  ['← → or A · D', 'bank left / right'],
  ['↑ ↓', 'nose down / up (stick style)'],
  ['Q · E', 'rudder — skid the nose'],
  ['Shift', 'boost (burns fuel fast)'],
  ['Space', 'air brake'],
  ['F', 'flaps — slower, steadier approach'],
  ['G', 'landing gear up / down'],
  ['C', 'camera: chase / high chase / cockpit'],
  ['P · H · M', 'pause · help · mute'],
  ['R', 'restart the sortie'],
];
