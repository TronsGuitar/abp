// Adaptive render scale to hold 60 fps on modest GPUs without the user touching anything.
export function nextScale(scale, avgMs, { min = 0.62, max = 1.0, hi = 18.2, lo = 12.8 } = {}) {
  if (avgMs > hi) return Math.max(min, +(scale - 0.08).toFixed(3));
  if (avgMs < lo) return Math.min(max, +(scale + 0.04).toFixed(3));
  return scale;
}
export class FrameTimer {
  constructor(n = 45) { this.n = n; this.buf = []; }
  push(ms) { this.buf.push(ms); if (this.buf.length > this.n) this.buf.shift(); }
  get avg() { return this.buf.length ? this.buf.reduce((a, b) => a + b, 0) / this.buf.length : 0; }
  get full() { return this.buf.length >= this.n; }
  reset() { this.buf.length = 0; }
}
