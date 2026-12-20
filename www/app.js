import init, { App } from './pkg/censor_web.js';

// DawnBringer 32 (lospec.com/palette-list/dawnbringer-32): the palette the
// page opens with.
const START_PALETTE =
  '000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a fbf236 99e550 6abe30 37946e ' +
  '4b692f 524b24 323c39 3f3f74 306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87 ' +
  '696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30';

const CHART_LABELS = { lihue: 'LI-HUE: click a colour to edit', lichr: 'LI/CHR: click a colour to edit' };

const $ = (id) => document.getElementById(id);
const canvas = $('sheet');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const overlay = $('overlay');
const popup = $('popup');

let app;
let layout = null;
let regions = [];
let targets = [];
let hot = null;
let hover = null;
let edit = null; // { chart, index, newHex }

function say(text, isError = false) {
  const m = $('message');
  m.textContent = text;
  m.style.color = isError ? '#fff' : '';
  m.style.background = isError ? '#000' : '';
  m.style.padding = isError ? '4px 8px' : '';
}

function errorText(e) {
  return e && e.message ? e.message : String(e);
}

// ---------- rendering ----------

function render() {
  const rgba = app.render();
  layout = JSON.parse(app.layout());
  canvas.width = layout.width;
  canvas.height = layout.height;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), layout.width, layout.height), 0, 0);
  canvas.dataset.iss = app.iss().toFixed(2);
  canvas.dataset.ready = 'true';
  buildOverlay();
  updateChrome();
}

const pct = (v, of) => `${(v / of) * 100}%`;

function place(el, r) {
  el.style.left = pct(r.x, layout.width);
  el.style.top = pct(r.y, layout.height);
  el.style.width = pct(r.w, layout.width);
  el.style.height = pct(r.h, layout.height);
}

function buildOverlay() {
  const hexes = app.hexes();
  overlay.replaceChildren();
  regions = layout.regions.map((r) => {
    const el = document.createElement('div');
    el.className = 'region';
    el.dataset.chart = r.chart;
    el.dataset.label = CHART_LABELS[r.chart];
    place(el, r);
    overlay.append(el);
    return { ...r, el };
  });
  targets = layout.targets.map((t) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'target';
    el.dataset.chart = t.chart;
    el.dataset.index = t.index;
    el.dataset.hex = hexes[t.index];
    el.setAttribute('aria-label', `Edit colour ${t.index + 1}, #${hexes[t.index]} (${t.chart === 'lihue' ? 'LI-HUE' : 'LI/CHR'})`);
    place(el, t);
    // Keyboard activation only; mouse clicks are resolved geometrically on
    // the stage so overlapping discs pick the one drawn on top.
    el.addEventListener('click', (e) => { if (e.detail === 0) openPopup(t.chart, t.index, el); });
    overlay.append(el);
    return { ...t, el };
  });
  hot = hover = null;
}

function updateChrome() {
  $('undo').disabled = !app.can_undo();
  $('redo').disabled = !app.can_redo();
  const n = app.changes();
  $('changes').textContent = n === 0 ? 'No changes yet' : n === 1 ? '1 change' : `${n} changes`;
  const list = $('swatch-list');
  list.replaceChildren(...app.hexes().map((h, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.index = i;
    b.style.background = `#${h}`;
    b.title = `#${h}`;
    b.setAttribute('aria-label', `Edit RGB of colour ${i + 1}, #${h}`);
    li.append(b);
    return li;
  }));
  layoutStrip();
}

// The palette strip: one row while every swatch can stay at least
// MIN_SWATCH px wide, otherwise as few rows as that allows, evenly filled.
const MIN_SWATCH = 11.7; // the width of DawnBringer 32 on a 412px-wide phone
function layoutStrip() {
  const list = $('swatch-list');
  const n = list.children.length;
  if (!n) return;
  const maxCols = Math.max(1, Math.floor(list.clientWidth / MIN_SWATCH));
  const rows = Math.ceil(n / maxCols);
  list.style.setProperty('--cols', Math.ceil(n / rows));
}
const stripObserver = new ResizeObserver(layoutStrip);
stripObserver.observe($('swatch-list'));

$('swatch-list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-index]');
  if (b) openPopup('rgb', Number(b.dataset.index), b);
});

// ---------- hover and click on the sheet ----------

function sheetPoint(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * layout.width, y: ((e.clientY - r.top) / r.height) * layout.height };
}

const inside = (p, r) => p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;

function targetAt(p) {
  for (let i = targets.length - 1; i >= 0; i--) if (inside(p, targets[i])) return targets[i];
  return null;
}

function setHot(region, target) {
  if (hot !== region) {
    hot?.el.classList.remove('is-hot');
    region?.el.classList.add('is-hot');
    hot = region;
  }
  if (hover !== target) {
    hover?.el.classList.remove('is-hover');
    target?.el.classList.add('is-hover');
    hover = target;
  }
  stage.classList.toggle('is-pointing', !!target);
}

stage.addEventListener('pointermove', (e) => {
  if (!layout || e.target.closest('#popup')) return setHot(null, null);
  const p = sheetPoint(e);
  setHot(regions.find((r) => inside(p, r)) || null, targetAt(p));
});
stage.addEventListener('pointerleave', () => setHot(null, null));
stage.addEventListener('click', (e) => {
  if (!layout || e.target.closest('#popup')) return;
  const t = targetAt(sheetPoint(e));
  if (t) openPopup(t.chart, t.index, t.el);
});

// ---------- popup ----------

const fields = ['lightness', 'hue', 'chroma'];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round1 = (v) => Math.round(v * 10) / 10;

function setField(name, value) {
  $(`pop-${name}`).value = round1(value);
  $(`pop-${name}-range`).value = value;
}

function readField(name) {
  const el = $(`pop-${name}`);
  return clamp(parseFloat(el.value) || 0, parseFloat(el.min), parseFloat(el.max));
}

function setRgb(hex) {
  const v = parseInt(hex, 16);
  $('pop-r').value = (v >> 16) & 255;
  $('pop-g').value = (v >> 8) & 255;
  $('pop-b').value = v & 255;
  $('pop-hex').value = `#${hex}`;
}

function showNew(hex, note = '') {
  edit.newHex = hex;
  $('pop-new').style.background = `#${hex}`;
  $('pop-new').title = `New colour #${hex}`;
  $('pop-note').textContent = note;
}

function openPopup(chart, index, anchor) {
  const info = JSON.parse(app.info(index));
  edit = { chart, index, newHex: info.hex };
  popup.dataset.chart = chart;
  $('pop-title').textContent = `Edit colour ${index + 1}, #${info.hex}`;
  popup.querySelector('[data-for=lightness]').hidden = chart === 'rgb';
  popup.querySelector('[data-for=hue]').hidden = chart !== 'lihue';
  popup.querySelector('[data-for=chroma]').hidden = chart !== 'lichr';
  popup.querySelector('[data-for=rgb]').hidden = chart !== 'rgb';
  markEditing(chart, index);
  $('pop-old').style.background = `#${info.hex}`;
  setField('lightness', info.lightness);
  setField('hue', info.hue);
  setField('chroma', info.chroma);
  setRgb(info.hex);
  showNew(info.hex);
  popup.hidden = false;
  positionPopup(anchor);
  setHot(null, null);
  const first = $(chart === 'rgb' ? 'pop-hex' : 'pop-lightness');
  first.focus();
  first.select();
}

const isPhone = () => matchMedia('(max-width: 760px)').matches;

function positionPopup(anchor) {
  // Phones: dock under the sheet and the palette strip so nothing is hidden.
  if (isPhone()) {
    popup.classList.add('docked');
    popup.style.left = popup.style.top = '';
    popup.scrollIntoView({ block: 'nearest' });
    return;
  }
  popup.classList.remove('docked');
  const w0 = popup.offsetWidth;
  if (anchor.closest('#swatch-list')) {
    // Under the palette strip, lined up with the swatch.
    const col = popup.offsetParent.getBoundingClientRect();
    const strip = $('swatch-list').getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    popup.style.left = `${clamp(a.left + a.width / 2 - col.left - w0 / 2, strip.left - col.left, Math.max(strip.left - col.left, strip.right - col.left - w0))}px`;
    popup.style.top = `${strip.bottom - col.top + 10}px`;
    popup.scrollIntoView({ block: 'nearest' });
    return;
  }
  // Elsewhere: beside the colour, preferring its right (past the sheet's
  // edge if need be) so the chart stays visible, within the window.
  const col = popup.offsetParent.getBoundingClientRect();
  const s = stage.getBoundingClientRect();
  const a = anchor.getBoundingClientRect();
  const w = popup.offsetWidth;
  const h = popup.offsetHeight;
  const minLeft = 8 - col.left;
  const maxLeft = Math.max(minLeft, document.documentElement.clientWidth - col.left - w - 8);
  let left = a.right - col.left + 16;
  if (left > maxLeft) left = a.left - col.left - w - 16;
  const top = clamp(a.top - col.top - h / 2, s.top - col.top, Math.max(s.top - col.top, s.bottom - col.top - h));
  popup.style.left = `${clamp(left, minLeft, maxLeft)}px`;
  popup.style.top = `${top}px`;
}

// Outline the colour being edited: in the chart it was picked from, and in
// the palette strip.
function markEditing(chart, index) {
  clearEditing();
  document.querySelector(`#swatch-list button[data-index="${index}"]`)?.classList.add('is-editing');
  if (chart !== 'rgb') targets.find((t) => t.chart === chart && t.index === index)?.el.classList.add('is-editing');
}
function clearEditing() {
  document.querySelectorAll('.is-editing').forEach((el) => el.classList.remove('is-editing'));
}

function closePopup() {
  popup.hidden = true;
  clearEditing();
  const back = !edit ? null : edit.chart === 'rgb'
    ? document.querySelector(`#swatch-list button[data-index="${edit.index}"]`)
    : targets.find((t) => t.chart === edit.chart && t.index === edit.index)?.el;
  edit = null;
  back?.focus({ preventScroll: true });
}

function previewFromFields() {
  const L = readField('lightness');
  const res = JSON.parse(edit.chart === 'lihue'
    ? app.preview_li_hue(edit.index, L, readField('hue'))
    : app.preview_li_chr(edit.index, L, readField('chroma')));
  showNew(res.hex, res.chromaReduced ? 'Chroma lowered so the colour fits in sRGB.' : '');
}

function previewFromRgb(source) {
  let hex;
  if (source === 'hex') {
    const m = $('pop-hex').value.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(m)) { $('pop-note').textContent = 'Enter a 6-digit hex colour, such as #4b692f.'; return; }
    hex = m.toLowerCase();
    setRgb(hex);
  } else {
    const c = ['r', 'g', 'b'].map((k) => clamp(Math.round(parseFloat($(`pop-${k}`).value) || 0), 0, 255));
    hex = c.map((v) => v.toString(16).padStart(2, '0')).join('');
    $('pop-hex').value = `#${hex}`;
  }
  const d = JSON.parse(app.describe(hex));
  setField('lightness', d.lightness);
  setField('chroma', d.chroma);
  showNew(hex);
}

for (const f of fields) {
  $(`pop-${f}`).addEventListener('input', () => { $(`pop-${f}-range`).value = $(`pop-${f}`).value; previewFromFields(); });
  $(`pop-${f}-range`).addEventListener('input', () => { $(`pop-${f}`).value = $(`pop-${f}-range`).value; previewFromFields(); });
}
for (const k of ['r', 'g', 'b']) $(`pop-${k}`).addEventListener('input', () => previewFromRgb('rgb'));
$('pop-hex').addEventListener('input', () => previewFromRgb('hex'));

function applyEdit() {
  if (!edit) return;
  try {
    const { index, newHex } = edit;
    const changed = app.set_colour(index, newHex);
    closePopup();
    if (changed) {
      render();
      say(`Colour ${index + 1} is now #${newHex}.`);
    }
  } catch (e) {
    $('pop-note').textContent = errorText(e);
  }
}

$('pop-apply').addEventListener('click', applyEdit);
$('pop-cancel').addEventListener('click', closePopup);
popup.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); applyEdit(); }
  if (e.key === 'Escape') { e.preventDefault(); closePopup(); }
});

// ---------- history ----------

function undo() { if (app.undo()) { closePopupQuiet(); render(); say('Undone.'); } }
function redo() { if (app.redo()) { closePopupQuiet(); render(); say('Redone.'); } }
function closePopupQuiet() { popup.hidden = true; edit = null; clearEditing(); }

$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
document.addEventListener('keydown', (e) => {
  if (!app || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
});

// ---------- loading palettes ----------

function loadPalette(hexList, name, source) {
  try {
    app.replace_palette(hexList);
    if (name) $('palette-name').value = name;
    closePopupQuiet();
    render();
    say(`Loaded ${app.hexes().length} colours from ${source}.`);
  } catch (e) {
    say(errorText(e), true);
  }
}

$('load-hex').addEventListener('click', () => loadPalette($('hex-input').value, null, 'the hex list'));

$('load-lospec').addEventListener('click', async () => {
  const raw = $('lospec-slug').value.trim();
  const slug = raw.replace(/^https?:\/\/lospec\.com\/palette-list\//, '').replace(/\.(json|hex|png)$/, '').replace(/\/$/, '');
  if (!/^[a-z0-9-]+$/i.test(slug)) { say('Enter a Lospec palette name like dawnbringer-32, or its URL.', true); return; }
  say(`Fetching ${slug} from Lospec…`);
  try {
    const res = await fetch(`https://lospec.com/palette-list/${slug}.json`);
    if (!res.ok) throw new Error(`Lospec has no palette called "${slug}".`);
    const data = await res.json();
    loadPalette(data.colors.join(' '), data.name, `Lospec (${slug})`);
  } catch (e) {
    say(errorText(e), true);
  }
});

$('image-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const bmp = await createImageBitmap(file);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
    const seen = new Set();
    const order = [];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] !== 255) continue;
      const h = ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]).toString(16).padStart(6, '0');
      if (!seen.has(h)) {
        seen.add(h);
        order.push(h);
        if (order.length > 256) throw new Error('That image has more than 256 colours; censor analyses up to 256.');
      }
    }
    loadPalette(order.join(' '), file.name.replace(/\.[^.]+$/, ''), file.name);
  } catch (err) {
    say(errorText(err), true);
  } finally {
    e.target.value = '';
  }
});

$('white-point').addEventListener('change', (e) => {
  app.set_temperature(parseFloat(e.target.value));
  closePopupQuiet();
  render();
  say(`White point set to ${e.target.selectedOptions[0].textContent}.`);
});

// ---------- export ----------

function fileBase() {
  const s = $('palette-name').value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return s || 'palette';
}

function download(bytes, type, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('export-png').addEventListener('click', () => download(app.export_png(), 'image/png', `${fileBase()}.png`));
$('export-json').addEventListener('click', () =>
  download(app.export_json($('palette-name').value.trim()), 'application/json', `${fileBase()}.json`));

// ---------- start ----------

try {
  await init();
  app = new App(START_PALETTE, parseFloat($('white-point').value));
  window.censorApp = app;
  render();
  say('');
} catch (e) {
  say(`The analyser could not start: ${errorText(e)}`, true);
}
