# refs/

The brief asks for 6–10 real golden-hour train photographs here. **They are not included**: the cloud container this
project was built in could not reach any photo host (the network policy allowed package registries only), and I did not
want to fake them.

Fetch them on any machine with normal internet access:

```sh
npm run refs        # = node scripts/fetch-refs.mjs 8
```

This searches Wikimedia Commons, keeps only openly licensed landscape JPEGs, saves them as `ref-01.jpg …` and writes
`CREDITS.md` with author, licence and source page for each.

## What the critic compared against instead

With no photos available, each camera was judged against a written rubric of what real golden-hour railway
photography shows (see `../CRITIC_LOG.md` for the findings per round):

1. **Light is low, warm and directional** — rim light on the boiler and smoke, long soft-edged shadows, shadow sides
   that stay cool and readable, never flat.
2. **Haze has depth** — distance steps from warm gold to dusty violet; valleys hold thicker haze; the sun's side of the
   sky glows.
3. **The train is a believable object** — correct scale against trees and poles, weight, wheels that actually turn,
   steam that rises, drifts and thins instead of a white streak.
4. **Scale cues** — telegraph poles and wires, hedgerows, fields with visible row structure, a few big landmark trees.
5. **Water reflects the sky** — a river or lake takes the colour and brightness of the sky, with glints toward the sun.
6. **Dusk reads as dusk** — lit windows and lamps, cooler sky, ground falling into blue, no flat black voids.
7. **Cameras behave like real lenses** — low trackside views have close foreground, drones drift slowly, interiors have
   window light spilling onto seats, the tunnel exit blows out and then adapts.
