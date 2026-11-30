# Critic log

Five review rounds were run against screenshots of every camera (`scripts/critic-shots.mjs`), judged against the
rubric in `refs/README.md` because real reference photos could not be downloaded in the build environment.
Honest note: the reviewing was done by the same assistant that wrote the code (it looked at each screenshot and wrote
down what looked fake or ugly), not by a separate sub-agent.

| Round | What looked wrong | Fix |
|---|---|---|
| 1 | Whole ground cream-white; sky showing through terrain | Terrain triangles were wound clockwise (back-face culled). Also the image-based light contained the sun disc, double-lighting everything → removed the disc from the environment |
| 1 | Dark triangular "cones" everywhere; huge flat poplars in the foreground; muddy brown fields; wide grey road-like ballast; river like white paint; narrow vertical light-shaft column; heavy vignette | Grass cards removed; poplars moved out and rarer; golden crop palette; narrower, warmer ballast; deeper ripples and colour for water; wider shaft sampling; lighter vignette |
| 2 | Trackside camera inside the station platform; bridge shot washed out by haze; window camera inside a seat back; sunset shot had no train; black ground at dusk; stars were squares | Trackside never anchors on towns; fog density and valley boost cut; seat geometry respected; shot timing re-staged around the sun azimuth; warmer ground bounce + higher dusk exposure; stars drawn as points |
| 3 | Tunnel and viaduct deck missing/misplaced (swept geometry offset by thousands of metres); wheels = flat cream discs; tunnel walls blown out | `sweep()` origin bug fixed; wheels rebuilt with ring rims and spokes; tunnel walls re-baked dark with light only at the mouths; invisible hill hull so the train is really in shadow inside |
| 4 | Smoke plume smothered the lens in the tunnel shot; portal stone wall ran along the track like a fence; exit flash arrived 5 s into an 8 s shot (5 s of black) | Smoke fades near the camera and rises faster; portal rotated across the track; exit moved to ~3.6 s |
| 5 | Window seat static and unlit; track floated/sank in towns (found by unit tests); first director shot could be the tunnel | Slow pan + warm carriage lamps + curtains/trim; town ground follows the track grade; director always opens on the golden-hour drone |

## Known weaknesses after round 5

- In the opening drone shot two foreground poplars sit in front of the train for part of the shot (poplar placement is
  seeded, not camera-aware). Found after the film was rendered; fixing it means a re-render.
- Seats and trees are deliberately low-poly; close up they read as stylised, not photographic.
- Window-seat light is mostly lamp glow; individual sun patches on the seats are weak at this sun angle.
- The viaduct shot's train is small and mostly lost in haze (intended, but it could be a touch larger).
- 60 fps on an RTX 4060 could not be measured here (software GL only). Measured instead: 0.4–0.6 M triangles per
  frame in open country and ~2.3 M in dense forest (shadow pass included), 240–330 draw calls, plus an adaptive render
  scale (see `src/perf.js`) that steps resolution down if frames run long.
