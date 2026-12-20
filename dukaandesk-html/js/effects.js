/* Interactive effects (original implementations): gradient ASCII, fuse button, rubber segment, flip cards, circular carousel */
const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

function gradientAscii(cv, { cell = 12, interactive = true } = {}) {
  const ctx = cv.getContext('2d'); if (!ctx) return; const RAMP = ' .:-=+*#%@'; let w = 0, h = 0, t = 0, raf = 0, vis = true; const p = { x: -9, y: -9 };
  const draw = () => {
    ctx.clearRect(0, 0, w, h); const cw = cell * .62, ch = cell * 1.05, cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
    const g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#2563EB'); g.addColorStop(.55, '#F5F5F2'); g.addColorStop(1, '#F59E0B'); ctx.fillStyle = g; ctx.font = cell + 'px ui-monospace,Menlo,Consolas,monospace'; ctx.textBaseline = 'top';
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      let v = (Math.sin(x * .09 + t) + Math.sin(y * .22 - t * .8) + Math.sin((x * .5 + y) * .08 + t * .5) + 3) / 6;
      v += Math.max(0, .35 - Math.hypot(x / cols - p.x, (y / rows - p.y) * .55)) * 1.6; v = Math.min(1, v * v * 1.25); const i = Math.floor(v * 9.99); if (!i) continue;
      ctx.globalAlpha = .18 + v * .82; ctx.fillText(RAMP[i], x * cw, y * ch);
    } ctx.globalAlpha = 1;
  };
  const size = () => { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); w = r.width; h = r.height; cv.width = w * d; cv.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0); draw(); };
  size(); new ResizeObserver(size).observe(cv); new IntersectionObserver(([e]) => vis = e.isIntersecting).observe(cv);
  if (interactive) addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); p.x = (e.clientX - r.left) / r.width; p.y = (e.clientY - r.top) / r.height; });
  if (!reduceMotion()) { const loop = () => { if (vis) { t += .03; draw(); } raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); }
}

// Fuse button: press to light the fuse; when it burns out onDone fires. Press again to cancel.
function fuseButton(btn, onDone, ms = 1600) {
  const label = btn.dataset.label || btn.textContent; btn.dataset.label = label; btn.classList.add('fuse'); btn.style.setProperty('--fuse-ms', ms + 'ms');
  btn.innerHTML = `<span class="fuse-label">${label}</span><span class="fuse-line" aria-hidden="true"><i></i><b></i></span>`;
  const live = document.createElement('span'); live.className = 'sr-only'; live.setAttribute('role', 'status'); btn.after(live); let timer = 0;
  btn.addEventListener('click', () => {
    if (reduceMotion()) return onDone();
    if (btn.classList.contains('lit')) { clearTimeout(timer); btn.classList.remove('lit'); $('.fuse-label', btn).textContent = label; live.textContent = ''; return; }
    btn.classList.add('lit'); $('.fuse-label', btn).textContent = 'Cancel'; live.textContent = 'Fuse lit. Press again to cancel.'; timer = setTimeout(onDone, ms);
  });
}

// Rubber segment: the highlight stretches (leading edge races ahead, then the tail snaps up).
function rubber(el, options, value, onChange, tone = 'dark') {
  el.className = 'rubber rubber--' + tone; el.setAttribute('role', 'group'); let cur = value;
  el.innerHTML = '<span class="rubber-pill" aria-hidden="true"></span>' + options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<button type="button" data-v="${esc(v)}">${esc(l)}</button>`; }).join('');
  const place = () => { const b = $$('button', el).find(x => x.dataset.v === String(cur)); const pill = $('.rubber-pill', el); if (!b) { pill.style.opacity = 0; return; } pill.style.opacity = 1; pill.style.width = b.offsetWidth + 'px'; pill.style.transform = `translateX(${b.offsetLeft}px)`; $$('button', el).forEach(x => { x.setAttribute('aria-pressed', x === b); x.tabIndex = x === b ? 0 : -1; }); };
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; cur = b.dataset.v; place(); onChange(cur); };
  el.onkeydown = e => { const bs = $$('button', el), i = bs.findIndex(x => x.dataset.v === String(cur)), n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null; if (n === null) return; e.preventDefault(); const b = bs[(n + bs.length) % bs.length]; b.click(); b.focus(); };
  new ResizeObserver(place).observe(el); requestAnimationFrame(place); return { set(v) { cur = v; place(); } };
}

// Flip cards: front invites, back explains; only the visible face is reachable by keyboard / screen readers.
function initFlips(root = document) {
  $$('.flip', root).forEach(card => { const set = on => { card.classList.toggle('on', on); $('.flip-front', card).toggleAttribute('inert', on); $('.flip-back', card).toggleAttribute('inert', !on); $('.flip-front', card).setAttribute('aria-hidden', on); $('.flip-back', card).setAttribute('aria-hidden', !on); }; set(false); $$('.flip-btn', card).forEach(b => b.onclick = () => set(b.dataset.to === 'back')); });
}

// Circular 3D carousel: arrows, keyboard, click-a-side-card and drag/swipe.
function carousel(el, items) {
  const n = items.length, step = 360 / n; let i = 0, x0 = null;
  el.innerHTML = `<div class="ring-stage" style="--n:${n}"><div class="ring-spin">${items.map((it, k) => `<figure class="ring-card" data-k="${k}" style="transform:rotateY(${k * step}deg) translateZ(var(--ring-r))"><div class="ring-art" style="background:${it.tone}">${it.art}</div><figcaption><strong>${esc(it.title)}</strong><span>${esc(it.sub)}</span><a class="ring-link" href="${it.href}">Browse ${esc(it.title)}</a></figcaption></figure>`).join('')}</div></div><div class="ring-ctl"><button type="button" aria-label="Previous category">←</button><span aria-live="polite"></span><button type="button" aria-label="Next category">→</button></div>`;
  el.tabIndex = 0; el.setAttribute('role', 'region'); el.setAttribute('aria-roledescription', 'carousel'); el.setAttribute('aria-label', 'Store categories');
  const spin = $('.ring-spin', el), cards = $$('.ring-card', el), lab = $('.ring-ctl span', el);
  const upd = () => { spin.style.transform = `translateZ(calc(var(--ring-r) * -1)) rotateY(${-i * step}deg)`; const cur = ((i % n) + n) % n; cards.forEach((c, k) => { c.classList.toggle('front', k === cur); c.setAttribute('aria-hidden', k !== cur); $('a', c).tabIndex = k === cur ? 0 : -1; }); lab.textContent = `${items[cur].title} · ${cur + 1}/${n}`; };
  const go = d => { i += d; upd(); };
  $$('.ring-ctl button', el).forEach((b, k) => b.onclick = () => go(k ? 1 : -1));
  el.onkeydown = e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
  el.onpointerdown = e => x0 = e.clientX; el.onpointerup = e => { if (x0 != null && Math.abs(e.clientX - x0) > 40) go(e.clientX < x0 ? 1 : -1); x0 = null; };
  cards.forEach((c, k) => c.onclick = () => { const cur = ((i % n) + n) % n; if (k !== cur) go(((k - cur + n + n / 2) % n) - n / 2); });
  upd();
}
