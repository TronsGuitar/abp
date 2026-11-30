// Eye adaptation as a pure function of position, so it is identical live and in the offline render:
// deep inside a tunnel the "eye" opens up (scene brightens), then the exit is blinding and recovers over ~2.5 s.
import { smoothstep, clamp } from './rng.js';
import { segmentIndex, segmentType, tunnelInfo } from './track.js';

export function eyeExposure(camS) {
  const k = segmentIndex(camS);
  for (const kk of [k - 1, k, k + 1]) {
    if (segmentType(kk) !== 'tunnel') continue;
    const ti = tunnelInfo(kk);
    if (camS > ti.s0 - 30 && camS <= ti.s1) {
      const depth = Math.min(camS - ti.s0, ti.s1 - camS);
      return 1 + 1.5 * smoothstep(-10, 70, depth);                 // dark-adapted inside
    }
    if (camS > ti.s1 && camS < ti.s1 + 260) {
      const d = camS - ti.s1;
      return 1 + 1.5 * Math.exp(-d / 48) * (1 - smoothstep(0, 4, -d));  // flash at the portal, decaying
    }
  }
  return 1;
}
/** Extra bloom/shaft strength when over-exposed. */
export const glare = (e) => clamp((e - 1) / 1.5, 0, 1);
