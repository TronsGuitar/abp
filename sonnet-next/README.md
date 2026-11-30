# The Golden Line

An endless, fully procedural cinematic train ride that runs in a browser tab. A green steam locomotive and six
crimson-and-cream coaches cross wheat country, stone viaducts, pine forest, tunnels, a small station town and a lake,
from golden hour through sunset to blue-hour dusk. **Everything is generated in code: terrain, trees, water, sky, train,
interiors, and all sound. No image files, no 3D model files** (the only canvas-drawn bitmaps are the station name boards
and the tender lettering, drawn at runtime).

Open `index.html` — it is a single self-contained file (≈870 KB), no server and no network needed.

## Controls

**Touchscreens (phones and tablets)** get on-screen buttons for everything: a camera row along the bottom (Drone · Track · Viaduct · Seat · Tunnel · Sunset), ▲ / ▼ buttons you hold to speed up or slow down, and top-right buttons for director mode, fullscreen, photo mode and sound. Drag anywhere to look around (the view eases back when you let go). In director mode every control hides; tap the screen once to reveal *Exit director mode*. In photo mode, tap anywhere to bring the controls back. Phones automatically render with a lighter shadow map, fewer pixels and 2× instead of 4× anti-aliasing, and the portrait view widens the field of view; force touch mode on a desktop with `?touch`. Sound starts on your first tap.

**Keyboard and mouse:**

| Key / input | Action |
|---|---|
| `1` drone chase · `2` trackside · `3` viaduct wide · `4` window seat · `5` tunnel exit · `6` sunset fields | pick a camera (3 and 5 jump the train to the next viaduct / tunnel) |
| `W` / `S` (or ↑ / ↓) | speed up / slow down (0–162 km/h) |
| mouse | look around (orbits the train on external cameras, turns your head inside) |
| `C` | **director mode**: hard cuts every 6–10 s between all five shots, no UI at all, cursor hidden — made for screen recording |
| `P` or the camera button | photo mode (hides the HUD; `Esc` or `P` brings it back) |
| `M` or the speaker button | sound on/off (audio starts on your first key press or click, as browsers require) |
| `F` | fullscreen |

Manual mode shows a small HUD: time of day and weather (top left), next station and distance (bottom left), speed in
km/h (bottom right). It is hidden in director mode and in the film.

URL options: `?director` start in director mode · `?u=0.6` freeze time of day (0 golden hour … 1 dusk) · `?seed=7`
director seed · `?lowshadow` 2048 shadow map for weak GPUs.

## What you are looking at

- **World** (`src/track.js`, `src/land.js`): the world is a pure function of position along the line, so it is endless,
  repeatable and testable. Segments run wheat+river → viaduct valley → forest → tunnel hill → town+station → lake, then
  continue pseudo-randomly without ever repeating a type back to back. Terrain is chunked, streamed and time-sliced
  (`src/terrain.js`, `src/world.js`); the origin is rebased every 2 km so float precision never wobbles the track.
- **Light** (`src/timeofday.js`, `src/globals.js`, `src/post.js`): analytic sky with clouds and stars, fog that glows
  toward the sun and pools in valleys, shadow-mapped long shadows (texel-snapped, no shimmer), sun shafts through gaps
  in trees, bloom, ACES, split-toned grade, grain. A real eye-adaptation model blows the tunnel exit out and settles.
- **Train** (`src/trainmesh.js`): steam loco with animated driving wheels and rods, tender, six coaches with window
  openings and furnished interiors; lamps, cab glow and headlamp come on as the light drops. Smoke is analytic.
- **Cameras** (`src/shots.js`): drone chase, low trackside, viaduct wide, window seat, tunnel exit (+ sunset fields).
  Each shot stages the train so the interesting thing happens during it, so cuts always land somewhere beautiful.
- **Sound** (`src/audio.js`, `src/audiomix.js`): rail-joint clicks scheduled per axle, steam chuffs locked to wheel
  speed, wind, rumble, a distant steam whistle with echo, tunnel reverb, birds by day, crickets at dusk. The mix changes
  with the camera (muffled inside the coach, reverberant in the tunnel, doppler-ish pan at trackside).

### Art direction (the dials, chosen without the unavailable `world-taste` skill)

Warm low sun with long shadows · deep colour contrast (amber light, teal-violet shade) · restrained saturation in
shadows · haze that tells distance · slow, drifting, motivated camera moves · nothing cartoon-bright: greens are olive,
whites are cream, blacks are never pure.

## Develop

```sh
npm install
npm run build      # bundle src/ -> index.html (esbuild, three.js inlined)
npm test           # 18 unit tests for the pure core (world, shots, time of day, audio mix, HUD helpers)
npm run critic     # render one still per camera to .cache/critic (needs Chromium via Playwright)
node scripts/live-check.mjs   # drive the live page: keys, HUD, photo mode, director
npm run refs       # download real reference photos (see refs/README.md)
```

## The film

`sonnet-next-train.mp4` — 1920×1080, 60 fps, H.264 + AAC, 60 s, **rendered frame by frame** (no screen recording) with
`npm run render`: headless Chromium draws each frame as a pure function of film time, ffmpeg encodes, and the soundtrack is
rendered offline from the same synth and mix model. Eight hard-cut segments (cut list in
`sonnet-next-train.segments.json`) so any segment can be trimmed: drone chase over the wheat at golden hour · window seat
· wide on the viaduct · trackside through the forest · out of the tunnel into the sun · sunset in the fields · dusk
trackside with lights on · dusk viaduct, lights on. `stills/` has a full-resolution frame from each.

Software rendering was used (no GPU in the build container), so the film took about 45 minutes to render with three
workers; on a GPU the same script is much faster. The committed file is a 57 MB re-encode (crf 20, capped at 10 Mbps)
of a much larger crf-14 master, because the film grain is expensive to encode.

## Limits worth knowing

- 60 fps on an RTX 4060 is the design target but could not be measured here; see `CRITIC_LOG.md` for what was measured.
- The real reference photos in `refs/` are not included (see `refs/README.md`).
- Audio could not be listened to in the build environment; it was checked by measurement (level, peaks, spectrum), not by ear.
