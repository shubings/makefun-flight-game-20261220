# Sky Courier: Ring Run

![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)
![rank](https://make.fun/badge/best-flight-game-20261219-1200/shubings/makefun-flight-game-20261220/rank.svg)
![reward](https://make.fun/badge/best-flight-game-20261219-1200/shubings/makefun-flight-game-20261220/reward.svg)

Competition: [the bounty page](https://make.fun/bounty/best-flight-game-20261219-1200)

A complete, original flight game in the browser: you fly the valley mail
plane — cream and coral, high wing, parcel door — through glowing course
rings over a river valley of patchwork fields, pine forest, a lake and a
western ridge, then land her back on the home strip. Three sorties change
the course, the light and the fuel you are trusted with: **Morning Mail**
(eight wide rings, full tank), **Sunset Ridge** (tighter, higher rings along
the ridge at golden hour) and **Dusk Delivery** (low rings, a short tank,
runway lights on). Throttle and turn discipline matter: stall too slow,
scrape the ridge, run the tank dry or arrive sideways and the valley keeps
the parcel. Score rewards centred rings, fuel and hull brought home, and
beating par time.

The view is a chase camera over a perspective-projected heightfield valley
(plain canvas 2D, no library, no network), with the aircraft in frame,
compass / speed / altitude tapes, a lit instrument panel — artificial
horizon, airspeed, altimeter, vertical speed, throttle, fuel, hull, gear
and flap lamps — a valley minimap with the course line, and a target marker
with distance to the next ring or the runway. Engine putter, wind, ring
chimes and arrival thuds are synthesised with WebAudio; nothing is loaded.

## How to play

- **Enter** — take off from the runway (throttle up with **W**, rotate at
  130 km/h) · **T** — air start · **1/2/3** or click — choose sortie
- **Mouse** steers (move to bank, climb and dive); **wheel** or **W/S** is
  the throttle; arrow keys / **A·D** also fly her, **Q/E** is rudder
- **Shift** boost (thirsty), **Space** air brake, **F** flaps for a slow
  steady approach, **G** landing gear, **C** camera (chase / high chase /
  cockpit), **P** pause, **H** help, **M** mute, **R** restart
- Thread every gold ring, watch the fuel gauge, then land gently on the
  strip, aligned, wings level, gear down — or take the rough field and the
  repair bill

## How to run

Open `game/index.html` in a desktop browser, or serve the folder with any
static server (for example `npx serve game`). It plays fully offline.
Screenshot poses: `game/index.html?shot=cover|rings|landing|menu`.

Hand-in: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts` copies
`game/` and `screenshots/` to the output directory and writes `dossier.json`.

Source layout: `game/src/config.js` (missions, palettes), `world.js`
(terrain, course, trees, airfield), `flight-model.js` (physics, fuel,
damage, landing judgement), `input.js` (keyboard and mouse),
`render-scene.js` (the 3D valley and aircraft), `render-hud.js`
(instruments and overlays), `audio.js` (synthesised sound), `main.js`
(screens and frame loop).

MIT licensed; see `LICENSE`.
