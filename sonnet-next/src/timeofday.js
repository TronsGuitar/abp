// Time of day as a pure function of progress u in [0,1]:
//   u = 0   golden hour (sun ~9 deg)      u ~ 0.6  sun touches the horizon
//   u = 1   blue-hour dusk (sun ~ -5.5 deg), train lights fully on
import { clamp, lerp, smoothstep } from './rng.js';

export const SUN_AZIMUTH = Math.atan2(-0.9, -0.44); // sun sits well ahead of the train and a little to its left (world -z, -x)

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const ramp = (stops, u) => { // stops: [[u, [r,g,b]], ...] sorted by u
  if (u <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (u <= stops[i][0]) {
    const t = (u - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
    return mix3(stops[i - 1][1], stops[i][1], t * t * (3 - 2 * t));
  }
  return stops[stops.length - 1][1];
};

export function sunElevationDeg(u) {
  const x = clamp(u, 0, 1);
  return lerp(9.5, -5.5, x * (0.9 + 0.1 * x)); // gently accelerating descent
}

export function skyState(u) {
  const x = clamp(u, 0, 1);
  const el = sunElevationDeg(x);
  const e = (el * Math.PI) / 180;
  const ch = Math.cos(e);
  const sunDir = [Math.cos(SUN_AZIMUTH) * ch, Math.sin(e), Math.sin(SUN_AZIMUTH) * ch]; // direction TOWARDS the sun
  // linear-ish RGB. Horizon glow, zenith, direct light, haze
  const horizon = ramp([[0, [1.0, 0.70, 0.42]], [0.35, [1.0, 0.55, 0.28]], [0.62, [0.98, 0.36, 0.2]], [0.8, [0.55, 0.26, 0.34]], [1, [0.22, 0.2, 0.36]]], x);
  const zenith = ramp([[0, [0.20, 0.38, 0.70]], [0.4, [0.17, 0.30, 0.58]], [0.65, [0.10, 0.15, 0.36]], [0.85, [0.04, 0.07, 0.2]], [1, [0.02, 0.035, 0.12]]], x);
  const sunColor = ramp([[0, [1.0, 0.66, 0.34]], [0.4, [1.0, 0.5, 0.22]], [0.62, [1.0, 0.34, 0.14]], [0.78, [0.8, 0.22, 0.14]], [1, [0.4, 0.15, 0.2]]], x);
  const sunVisible = smoothstep(-2.2, 1.2, el);               // direct light fades out around sunset
  const intensity = 3.4 * sunVisible * (0.55 + 0.45 * smoothstep(-1, 9, el));
  const fog = mix3(horizon, [0.85, 0.62, 0.5], 0.25).map((c) => c * (0.75 + 0.25 * smoothstep(-6, 8, el)));
  const ambient = lerp(0.62, 0.3, smoothstep(0.1, 1, x));     // hemisphere intensity
  return {
    u: x, elevationDeg: el, sunDir, sunColor, sunIntensity: intensity, horizon, zenith, fog,
    ambient, lightsOn: smoothstep(1.4, -3.2, el),
    stars: smoothstep(-3.5, -5.5, el),
    exposure: lerp(0.95, 1.7, smoothstep(0.5, 1, x)),
  };
}

/** Clock time shown in the HUD: golden hour starts ~17:42, dusk ends ~20:26. */
export function clockMinutes(u) { return lerp(17 * 60 + 42, 20 * 60 + 26, clamp(u, 0, 1)); }
export function formatClock(u) {
  const m = Math.round(clockMinutes(u));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function periodLabel(u) { return u < 0.42 ? 'Golden hour' : u < 0.74 ? 'Sunset' : 'Dusk'; }
/** Weather is a slow drift of cloud cover + haze, purely cosmetic (HUD + sky). */
export function weatherAt(u, seed = 0) {
  const cloud = clamp(0.38 + 0.22 * Math.sin(u * 5.3 + seed) + 0.1 * Math.sin(u * 13 + 1), 0.08, 0.85);
  const label = cloud < 0.25 ? 'Clear' : cloud < 0.5 ? 'Scattered clouds' : cloud < 0.7 ? 'Broken cloud' : 'Overcast';
  return { cloud, label, haze: 0.5 + 0.2 * (1 - cloud) };
}
