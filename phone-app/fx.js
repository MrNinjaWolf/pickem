// Small motion helpers for the app (app.js): confetti, numbers that count up, rows that slide to their new
// places, and restarting a CSS animation. No libraries. Anything that moves checks reduced() first: with the
// phone's Reduce Motion setting on, numbers and rows just change, and there's no confetti.

export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plays a CSS animation again on an element (removing and re-adding its class). The class comes off when the
 *  element's own animation ends; on a container whose children animate (staggered), it stays until next time. */
export function replay(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;                                   // forget the last run
  el.classList.add(cls);
  const done = e => { if (e.target !== el) return; el.classList.remove(cls); el.removeEventListener('animationend', done); };
  el.addEventListener('animationend', done);
}

/**
 * Confetti across the screen for about two seconds, in the given colors (hex strings), on a canvas that
 * ignores taps. Nothing happens with Reduce Motion on or while the page is hidden.
 */
export function confetti(colors, {count = 140, from = 'top'} = {}) {
  if (reduced() || document.hidden) return;
  const cs = (colors || []).filter(c => /^#[0-9a-f]{6}$/i.test(c));
  const pal = cs.length ? cs.concat(['#ffd76a', '#ffffff']) : ['#ef4444', '#ffd76a', '#34d399', '#60a5fa', '#ffffff'];
  const cv = document.createElement('canvas'), dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = innerWidth, H = innerHeight;
  cv.className = 'confetti'; cv.width = W * dpr; cv.height = H * dpr;
  cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const bits = Array.from({length: count}, (_, i) => {
    const burst = from === 'center';
    return {x: burst ? W / 2 : Math.random() * W, y: burst ? H * .45 : -20 - Math.random() * H * .3,
      vx: burst ? (Math.random() - .5) * 14 : (Math.random() - .5) * 3, vy: burst ? -Math.random() * 13 - 4 : Math.random() * 3 + 2,
      r: Math.random() * Math.PI, vr: (Math.random() - .5) * .3, w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
      c: pal[i % pal.length], wob: Math.random() * 10};
  });
  const t0 = performance.now(), life = 2200;
  const step = t => {
    const k = (t - t0) / life;
    ctx.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.vy += .22; b.vx *= .99; b.x += b.vx + Math.sin((t / 180) + b.wob) * .6; b.y += b.vy; b.r += b.vr;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - Math.max(0, k - .7) / .3);
      ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.fillStyle = b.c;
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(t / 220 + b.wob)));
      ctx.restore();
    }
    if (k < 1) requestAnimationFrame(step); else cv.remove();
  };
  requestAnimationFrame(step);
}

/**
 * Counts the numbers in some elements up from zero (or from what they showed before) to what they show now.
 * Each element's text is read as a number with its format kept: "31", ".660", "+123", "1,204".
 */
export function countUp(els, {dur = 700, from = null} = {}) {
  if (reduced()) return;
  for (const el of els) {
    const txt = el.textContent.trim(), m = /^([+−-]?)(\d*)(\.?)(\d*)$/.exec(txt.replace(/,/g, ''));
    if (!m || (!m[2] && !m[4])) continue;
    const dec = m[4].length, end = parseFloat((m[2] || '0') + '.' + (m[4] || '0')), lead = !m[2] && dec;   // ".660" style
    const start = from === null ? 0 : from;
    if (end === start) continue;
    const show = v => { let s = v.toFixed(dec); if (lead) s = s.replace(/^0/, ''); el.textContent = m[1] + s; };
    const t0 = performance.now();
    const step = t => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      show(start + (end - start) * e);
      if (k < 1) requestAnimationFrame(step); else el.textContent = txt;
    };
    show(start); requestAnimationFrame(step);
  }
}

/**
 * Slides rows to their new places after the list is rebuilt: remembers where each keyed row was
 * (data-key, or the key function), runs update(), then animates each row from its old place to its new one.
 */
export function flip(container, selector, update, keyOf = el => el.dataset.key) {
  if (!container || reduced()) { update(); return; }
  const before = new Map();
  container.querySelectorAll(selector).forEach(el => { const k = keyOf(el); if (k) before.set(k, el.getBoundingClientRect().top); });
  update();
  if (!before.size) return;
  container.querySelectorAll(selector).forEach(el => {
    const k = keyOf(el), was = before.get(k);
    if (was === undefined) return;
    const dy = was - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 2) return;
    el.animate([{transform: `translateY(${dy}px)`}, {transform: 'none'}], {duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)'});
  });
}
