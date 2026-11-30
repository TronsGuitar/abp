// Minimal premium HUD for manual mode only. Pure DOM; hidden entirely in director mode and in the film.
import { formatClock, periodLabel, weatherAt } from './timeofday.js';

export function formatDistance(m) { return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(0, Math.round(m / 10) * 10)} m`; }
export const kmh = (ms) => Math.round(ms * 3.6);

export function createHud({ onSound, onPhoto, onDirector, onFullscreen }) {
  const el = document.getElementById('hud');
  el.innerHTML = `
    <div class="hud-tl"><div class="clock" id="h-clock">17:42</div><div class="sub"><span id="h-period">Golden hour</span><i></i><span id="h-weather">Clear</span></div></div>
    <div class="hud-tr"><button id="h-director" title="Director mode (C)" aria-label="Director mode"><svg viewBox="0 0 24 24"><rect x="4" y="7" width="16" height="12" rx="1"/><path d="M4 7l3-3h3L7 7M10 7l3-3h3l-3 3"/></svg></button><button id="h-full" title="Fullscreen (F)" aria-label="Fullscreen"><svg viewBox="0 0 24 24"><path d="M5 9V5h4M19 9V5h-4M5 15v4h4M19 15v4h-4"/></svg></button><button id="h-photo" title="Photo mode (P)" aria-label="Photo mode"><svg viewBox="0 0 24 24"><path d="M4 8h3l1.6-2h6.8L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg></button><button id="h-sound" title="Sound (M)" aria-label="Sound"><svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path id="h-wave" d="M15 9a4.2 4.2 0 0 1 0 6M17.5 6.5a8 8 0 0 1 0 11"/></svg></button></div>
    <div class="hud-bl"><div class="label">Next station</div><div class="station" id="h-station">—</div><div class="dist" id="h-dist"></div></div>
    <div class="hud-br"><div class="speed"><span id="h-speed">81</span><small>km/h</small></div></div>
    <div class="hud-hint" id="h-hint"><b>1–5</b> cameras <b>W S</b> speed <b>mouse</b> look <b>C</b> director <b>P</b> photo <b>M</b> sound</div>`;
  const $ = (id) => document.getElementById(id);
  const refs = { clock: $('h-clock'), period: $('h-period'), weather: $('h-weather'), station: $('h-station'), dist: $('h-dist'), speed: $('h-speed'), wave: $('h-wave'), sound: $('h-sound'), photo: $('h-photo'), director: $('h-director'), full: $('h-full') };
  refs.director.addEventListener('click', (e) => { e.stopPropagation(); onDirector(); });
  refs.full.addEventListener('click', (e) => { e.stopPropagation(); onFullscreen?.(); });
  if (!document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen) refs.full.hidden = true;
  refs.sound.addEventListener('click', (e) => { e.stopPropagation(); onSound(); });
  refs.photo.addEventListener('click', (e) => { e.stopPropagation(); onPhoto(); });
  let last = {};
  const set = (k, text) => { if (last[k] !== text) { last[k] = text; refs[k].textContent = text; } };
  return {
    update({ u, speed, station, dist }) {
      set('clock', formatClock(u)); set('period', periodLabel(u)); set('weather', weatherAt(u).label);
      set('station', station); set('dist', dist === null ? '' : formatDistance(dist)); set('speed', String(kmh(speed)));
    },
    setSound(on) { refs.wave.style.opacity = on ? 1 : 0.12; refs.sound.classList.toggle('off', !on); },
    show(v) { el.classList.toggle('hidden', !v); },
    photo(on) { el.classList.toggle('photo', on); },
    hint(v) { document.getElementById('h-hint').classList.toggle('gone', !v); },
  };
}
