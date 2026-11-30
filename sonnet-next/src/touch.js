// On-screen controls for touchscreens: every keyboard shortcut has a button. Pure DOM, no dependencies.
export const CAMERAS = [['drone', 'Drone', '1'], ['trackside', 'Track', '2'], ['bridge', 'Viaduct', '3'], ['window', 'Seat', '4'], ['tunnel', 'Tunnel', '5'], ['fields', 'Sunset', '6']];

export const isTouchDevice = () => (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) || new URLSearchParams(location.search).has('touch');

/**
 * @param {{ onCamera(type: string): void, onHold(key: 'w'|'s', down: boolean): void, onExit(): void }} cb
 */
export function createTouch(cb) {
  const el = document.getElementById('touch');
  el.innerHTML = `
    <div class="t-speed" role="group" aria-label="Speed">
      <button type="button" data-hold="w" aria-label="Faster"><svg viewBox="0 0 24 24"><path d="M6 14l6-6 6 6"/></svg></button>
      <button type="button" data-hold="s" aria-label="Slower"><svg viewBox="0 0 24 24"><path d="M6 10l6 6 6-6"/></svg></button>
    </div>
    <div class="t-cams" role="group" aria-label="Cameras">${CAMERAS.map(([t, label, n]) => `<button type="button" data-cam="${t}"><b>${n}</b>${label}</button>`).join('')}</div>
    <button type="button" class="t-exit">Exit director mode</button>`;
  const cams = [...el.querySelectorAll('[data-cam]')];
  for (const b of cams) b.addEventListener('click', (e) => { e.stopPropagation(); cb.onCamera(b.dataset.cam); });
  for (const b of el.querySelectorAll('[data-hold]')) {
    const k = b.dataset.hold, up = () => { b.classList.remove('down'); cb.onHold(k, false); };
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); b.setPointerCapture?.(e.pointerId); b.classList.add('down'); cb.onHold(k, true); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, up);
  }
  el.querySelector('.t-exit').addEventListener('click', (e) => { e.stopPropagation(); cb.onExit(); });
  let peekTimer = 0;
  return {
    setActive(type) { for (const b of cams) b.classList.toggle('on', b.dataset.cam === type); },
    /** Briefly show the way out of director mode after a tap. */
    peek() { document.body.classList.add('peek'); clearTimeout(peekTimer); peekTimer = setTimeout(() => document.body.classList.remove('peek'), 3500); },
    hidePeek() { clearTimeout(peekTimer); document.body.classList.remove('peek'); },
  };
}
