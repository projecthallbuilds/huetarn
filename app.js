// Huetarn – a color palette generator that runs entirely in the browser.
(() => {
  'use strict';

  const COUNT = 5;
  const INK_DARK = '#16161A';
  const INK_LIGHT = '#FFFFFF';

  const paletteEl = document.getElementById('palette');
  const toastEl = document.getElementById('toast');
  const generateBtn = document.getElementById('generate');
  const modesEl = document.getElementById('modes');
  const tunerEl = document.getElementById('tuner');
  const saveBtn = document.getElementById('save');
  const openSavedBtn = document.getElementById('open-saved');
  const savedCountEl = document.getElementById('saved-count');
  const exportBtn = document.getElementById('export');
  const savedEl = document.getElementById('saved');
  const savedListEl = document.getElementById('saved-list');
  const savedEmptyEl = document.getElementById('saved-empty');

  /** @type {{hex: string, locked: boolean}[]} */
  let colors = Array.from({ length: COUNT }, () => ({ hex: '#000000', locked: false }));
  let mode = 'random';

  /* ---------------- color math ---------------- */

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const wrapHue = h => ((h % 360) + 360) % 360;

  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return '#' + [f(0), f(8), f(4)]
      .map(x => Math.round(x * 255).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s * 100, l * 100];
  }

  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  // Pick whichever text color reads better on the background. On a few mid-tones neither
  // reaches 4.5:1, so fall back to pure black, which always does when white does not.
  function inkFor(hex) {
    const light = contrast(hex, INK_LIGHT);
    const dark = contrast(hex, INK_DARK);
    if (Math.max(light, dark) >= 4.5) return light >= dark ? INK_LIGHT : INK_DARK;
    return contrast(hex, '#000000') >= light ? '#000000' : INK_LIGHT;
  }

  /* ---------------- friendly names ---------------- */

  const HUES = [
    [0, 'Red'], [12, 'Vermilion'], [24, 'Orange'], [36, 'Amber'], [48, 'Gold'], [58, 'Yellow'],
    [75, 'Lime'], [100, 'Green'], [135, 'Emerald'], [158, 'Mint'], [174, 'Teal'], [188, 'Cyan'],
    [200, 'Sky'], [214, 'Azure'], [228, 'Blue'], [244, 'Indigo'], [262, 'Violet'], [280, 'Purple'],
    [298, 'Orchid'], [316, 'Magenta'], [332, 'Pink'], [346, 'Rose'], [360, 'Red'],
  ];

  function colorName(hex) {
    const [h, s, l] = rgbToHsl(...hexToRgb(hex));
    if (s < 10 || (l > 96) || (l < 6)) {
      if (l > 92) return 'Snow White';
      if (l > 72) return 'Mist Gray';
      if (l > 45) return 'Stone Gray';
      if (l > 18) return 'Slate';
      return 'Ink Black';
    }
    let base = HUES.reduce((best, e) => (Math.abs(e[0] - h) < Math.abs(best[0] - h) ? e : best))[1];
    if (h >= 15 && h <= 45 && l < 40) base = 'Brown';
    else if (h >= 28 && h <= 52 && l > 74 && s < 50) base = 'Sand';
    else if (h >= 18 && h <= 34 && l > 70) base = 'Peach';
    else if (h >= 4 && h <= 18 && l >= 55 && l <= 75 && s > 55) base = 'Coral';
    else if (h >= 50 && h <= 80 && l < 40 && s < 65) base = 'Olive';
    else if (h >= 215 && h <= 245 && l < 28) base = 'Navy';
    else if (h >= 250 && h <= 290 && l > 72) base = 'Lavender';
    else if ((h >= 335 || h <= 5) && l < 30) base = 'Burgundy';

    let tone = '';
    if (l >= 85) tone = 'Pale';
    else if (l >= 70) tone = s >= 55 ? 'Light' : 'Soft';
    else if (l >= 45) tone = s >= 75 ? 'Vivid' : s >= 40 ? '' : 'Muted';
    else if (l >= 28) tone = s >= 50 ? 'Deep' : 'Dusty';
    else tone = 'Dark';
    if (['Navy', 'Burgundy', 'Brown', 'Olive'].includes(base) && (tone === 'Dark' || tone === 'Deep')) tone = '';
    return tone ? `${tone} ${base}` : base;
  }

  /* ---------------- palette generation ---------------- */

  const SCHEMES = ['analogous', 'complementary', 'triadic', 'split', 'monochrome'];

  function harmonyHues(scheme, base) {
    switch (scheme) {
      case 'analogous': {
        const step = rand(16, 30);
        return [-2, -1, 0, 1, 2].map(i => base + i * step);
      }
      case 'complementary': {
        const c = base + 180;
        return [base - 12, base, base + 10, c, c + 14];
      }
      case 'triadic':
        return [base, base + 14, base + 120, base + 240, base + 254];
      case 'split':
        return [base, base + 10, base + 150, base + 210, base + 196];
      default: // monochrome
        return Array.from({ length: COUNT }, () => base + rand(-5, 5));
    }
  }

  function makePalette(scheme) {
    const base = rand(0, 360);
    const sat = rand(40, 74);
    const hues = harmonyHues(scheme, base);
    // A light-to-dark spread so every palette has contrast, lightly shuffled so it is not always a ramp.
    const lights = [rand(18, 30), rand(34, 46), rand(50, 62), rand(66, 78), rand(82, 93)];
    if (Math.random() < 0.5) lights.reverse();
    if (scheme !== 'monochrome') {
      for (let n = 0; n < 2; n++) {
        const i = Math.floor(rand(0, COUNT - 1));
        [lights[i], lights[i + 1]] = [lights[i + 1], lights[i]];
      }
    }
    return hues.map((h, i) => {
      const l = lights[i];
      const s = clamp(sat * (1 - Math.abs(l - 55) / 140) + rand(-8, 8), 12, 92);
      return hslToHex(wrapHue(h), s, l);
    });
  }

  function generate() {
    closeTuner();
    const scheme = mode === 'random' ? SCHEMES[Math.floor(Math.random() * SCHEMES.length)] : mode;
    const fresh = makePalette(scheme);
    colors = colors.map((c, i) => (c.locked ? c : { hex: fresh[i], locked: false }));
    render();
  }

  function setMode(next) {
    mode = next;
    for (const b of modesEl.querySelectorAll('[data-mode]')) {
      b.setAttribute('aria-checked', String(b.dataset.mode === mode));
    }
    generate();
  }

  /* ---------------- rendering ---------------- */

  const ICON_LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const ICON_UNLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-1.9"/></svg>';
  const ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
  const ICON_TUNE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h3M13 17h7"/><circle cx="16" cy="7" r="2.5"/><circle cx="10" cy="17" r="2.5"/></svg>';

  function build() {
    paletteEl.innerHTML = '';
    for (let i = 0; i < COUNT; i++) {
      const el = document.createElement('section');
      el.className = 'swatch';
      el.dataset.index = String(i);
      el.innerHTML = `
        <div class="tools">
          <button class="icon-btn tune" type="button" aria-expanded="false" aria-label="Adjust color">${ICON_TUNE}</button>
          <button class="icon-btn lock" type="button" aria-pressed="false" aria-label="Lock color"></button>
        </div>
        <div class="label">
          <button class="hex" type="button" title="Copy hex code"></button>
          <div class="name"></div>
        </div>`;
      paletteEl.append(el);
    }
  }

  function render() {
    [...paletteEl.children].forEach((el, i) => {
      const c = colors[i];
      el.style.backgroundColor = c.hex;
      el.style.color = inkFor(c.hex);
      el.querySelector('.hex').textContent = c.hex;
      el.querySelector('.name').textContent = colorName(c.hex);
      const lock = el.querySelector('.lock');
      lock.setAttribute('aria-pressed', String(c.locked));
      lock.setAttribute('aria-label', c.locked ? 'Unlock color' : 'Lock color');
      lock.innerHTML = c.locked ? ICON_LOCK : ICON_UNLOCK;
      el.classList.toggle('is-locked', c.locked);
    });
    updateHeart();
  }

  /* ---------------- saved palettes ---------------- */

  const STORE_KEY = 'swatchly.saved.v1';

  function loadSaved() {
    try {
      const list = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      return Array.isArray(list) ? list.filter(p => p && Array.isArray(p.colors) && p.id) : [];
    } catch {
      return [];
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(saved));
      return true;
    } catch {
      return false; // private mode or blocked storage: keep them for this visit only
    }
  }

  let saved = loadSaved();

  const currentKey = () => colors.map(c => c.hex).join(',');
  const isSaved = () => saved.some(p => p.colors.join(',') === currentKey());

  function updateHeart() {
    const on = isSaved();
    saveBtn.setAttribute('aria-pressed', String(on));
    saveBtn.setAttribute('aria-label', on ? 'Palette saved' : 'Save palette');
  }

  function savePalette() {
    if (isSaved()) { toast('Already in your saved palettes'); return; }
    saved.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      colors: colors.map(c => c.hex),
      savedAt: Date.now(),
    });
    const ok = persist();
    renderSaved();
    updateHeart();
    saveBtn.classList.remove('bump');
    void saveBtn.offsetWidth; // restart the little heart animation
    saveBtn.classList.add('bump');
    toast(ok ? 'Palette saved' : 'Saved for this visit only – storage is blocked');
  }

  function loadPalette(id) {
    const p = saved.find(x => x.id === id);
    if (!p) return;
    closeTuner();
    colors = p.colors.map(hex => ({ hex, locked: false }));
    render();
    toast('Palette loaded');
  }

  function deletePalette(id) {
    saved = saved.filter(p => p.id !== id);
    persist();
    renderSaved();
    updateHeart();
    toast('Palette deleted');
  }

  function renderSaved() {
    savedListEl.innerHTML = '';
    for (const p of saved) {
      const li = document.createElement('li');
      li.className = 'saved-item';
      li.dataset.id = p.id;
      const strip = document.createElement('button');
      strip.type = 'button';
      strip.className = 'strip';
      strip.setAttribute('aria-label', `Load palette ${p.colors.join(' ')}`);
      for (const hex of p.colors) {
        const s = document.createElement('span');
        s.style.background = hex;
        strip.append(s);
      }
      const meta = document.createElement('div');
      meta.className = 'saved-meta';
      const info = document.createElement('span');
      const date = new Date(p.savedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      info.textContent = `${p.colors.length} colors · ${date}`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'delete';
      del.setAttribute('aria-label', 'Delete palette');
      del.innerHTML = ICON_TRASH;
      meta.append(info, del);
      li.append(strip, meta);
      savedListEl.append(li);
    }
    savedEmptyEl.hidden = saved.length > 0;
    savedCountEl.hidden = saved.length === 0;
    savedCountEl.textContent = String(saved.length);
  }

  function toggleSaved(open = savedEl.hidden) {
    savedEl.hidden = !open;
    openSavedBtn.setAttribute('aria-expanded', String(open));
  }

  async function exportCss() {
    const lines = colors.map((c, i) => `  --swatch-${i + 1}: ${c.hex}; /* ${colorName(c.hex)} */`);
    const ok = await copyText(`:root {\n${lines.join('\n')}\n}\n`);
    toast(ok ? 'CSS variables copied' : 'Copy failed – please try again');
  }

  /* ---------------- tune popover ---------------- */

  const sliders = {
    h: tunerEl.querySelector('input[name="h"]'),
    s: tunerEl.querySelector('input[name="s"]'),
    l: tunerEl.querySelector('input[name="l"]'),
  };
  const outputs = {
    h: tunerEl.querySelector('output[data-for="h"]'),
    s: tunerEl.querySelector('output[data-for="s"]'),
    l: tunerEl.querySelector('output[data-for="l"]'),
  };
  let tuning = -1;     // index of the color being tuned, -1 when closed
  let hsl = [0, 0, 0]; // kept separately so the hue doesn't drift from hex rounding while dragging

  function openTuner(i) {
    if (tuning === i) { closeTuner(); return; }
    closeTuner();
    tuning = i;
    hsl = rgbToHsl(...hexToRgb(colors[i].hex)).map(Math.round);
    hsl[0] %= 360;
    sliders.h.value = hsl[0];
    sliders.s.value = hsl[1];
    sliders.l.value = hsl[2];
    const swatch = paletteEl.children[i];
    swatch.classList.add('is-tuning');
    swatch.querySelector('.tune').setAttribute('aria-expanded', 'true');
    tunerEl.hidden = false;
    updateTuner(colors[i].hex); // show the exact hex until a slider moves
    positionTuner();
  }

  function closeTuner() {
    if (tuning < 0) return;
    const swatch = paletteEl.children[tuning];
    swatch.classList.remove('is-tuning');
    swatch.querySelector('.tune').setAttribute('aria-expanded', 'false');
    tunerEl.hidden = true;
    tuning = -1;
  }

  function positionTuner() {
    if (tuning < 0) return;
    const r = paletteEl.children[tuning].querySelector('.tune').getBoundingClientRect();
    const w = tunerEl.offsetWidth;
    const h = tunerEl.offsetHeight;
    const left = clamp(r.left + r.width / 2 - w / 2, 12, window.innerWidth - w - 12);
    let top = r.top - h - 12;
    if (top < 12) top = Math.min(r.bottom + 12, window.innerHeight - h - 12);
    tunerEl.style.left = `${left}px`;
    tunerEl.style.top = `${top}px`;
  }

  function updateTuner(exactHex) {
    const [h, s, l] = hsl;
    const hex = exactHex || hslToHex(h, s, l);
    outputs.h.textContent = `${h}°`;
    outputs.s.textContent = `${s}%`;
    outputs.l.textContent = `${l}%`;
    tunerEl.querySelector('.tuner-chip').style.background = hex;
    tunerEl.querySelector('.tuner-hex').textContent = hex;
    const hs = Math.max(s, 35);
    const hl = clamp(l, 30, 70);
    sliders.h.style.setProperty('--track',
      `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 360].map(x => `hsl(${x} ${hs}% ${hl}%)`).join(', ')})`);
    sliders.s.style.setProperty('--track', `linear-gradient(to right, hsl(${h} 0% ${l}%), hsl(${h} 100% ${l}%))`);
    sliders.l.style.setProperty('--track', `linear-gradient(to right, #000, hsl(${h} ${s}% 50%), #fff)`);
    for (const input of Object.values(sliders)) input.style.setProperty('--thumb', hex);
  }

  tunerEl.addEventListener('input', e => {
    const key = e.target.name;
    if (!(key in sliders) || tuning < 0) return;
    hsl[{ h: 0, s: 1, l: 2 }[key]] = Number(e.target.value);
    // A color you fine-tuned is locked, so the next shuffle can't throw it away.
    colors[tuning] = { hex: hslToHex(...hsl), locked: true };
    render();
    updateTuner();
  });

  tunerEl.querySelector('.tuner-close').addEventListener('click', closeTuner);

  document.addEventListener('pointerdown', e => {
    if (tuning >= 0 && !tunerEl.contains(e.target) && !e.target.closest('.tune')) closeTuner();
  });

  window.addEventListener('resize', positionTuner);

  /* ---------------- copy + toast ---------------- */

  let toastTimer = 0;
  function toast(text, swatch) {
    toastEl.innerHTML = '';
    if (swatch) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = swatch;
      toastEl.append(dot);
    }
    toastEl.append(document.createTextNode(text));
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      return ok;
    }
  }

  /* ---------------- events ---------------- */

  paletteEl.addEventListener('click', async e => {
    const swatch = e.target.closest('.swatch');
    if (!swatch) return;
    const i = Number(swatch.dataset.index);
    if (e.target.closest('.tune')) {
      openTuner(i);
    } else if (e.target.closest('.lock')) {
      colors[i] = { ...colors[i], locked: !colors[i].locked };
      render();
    } else if (e.target.closest('.hex')) {
      const hex = colors[i].hex;
      const ok = await copyText(hex);
      toast(ok ? `Copied ${hex}` : `Copy failed – ${hex}`, hex);
    }
  });

  generateBtn.addEventListener('click', () => {
    generate();
    generateBtn.blur();
  });

  modesEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    setMode(btn.dataset.mode);
    btn.blur();
  });

  saveBtn.addEventListener('click', () => { savePalette(); saveBtn.blur(); });
  openSavedBtn.addEventListener('click', () => { toggleSaved(); openSavedBtn.blur(); });
  exportBtn.addEventListener('click', () => { exportCss(); exportBtn.blur(); });
  savedEl.querySelector('.saved-close').addEventListener('click', () => toggleSaved(false));

  savedListEl.addEventListener('click', e => {
    const item = e.target.closest('.saved-item');
    if (!item) return;
    if (e.target.closest('.delete')) deletePalette(item.dataset.id);
    else if (e.target.closest('.strip')) loadPalette(item.dataset.id);
  });

  // Keep several open tabs in sync.
  window.addEventListener('storage', e => {
    if (e.key !== STORE_KEY) return;
    saved = loadSaved();
    renderSaved();
    updateHeart();
  });

  const isTyping = el => el && el.closest && el.closest('input, textarea, select, [contenteditable="true"]');

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeTuner(); toggleSaved(false); return; }
    if (e.code !== 'Space' && e.key !== ' ') return;
    if (isTyping(e.target) || e.repeat) return;
    e.preventDefault(); // also stops a focused button from being "clicked" by Space
    generate();
  });

  build();
  renderSaved();
  generate();
})();
