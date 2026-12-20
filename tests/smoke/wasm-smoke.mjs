// Loads the built wasm in Node and renders DawnBringer 32 once.
// Run after scripts/build-web.sh:  node tests/smoke/wasm-smoke.mjs
import { readFile } from 'node:fs/promises';
import init, { App } from '../../www/pkg/censor_web.js';

await init({ module_or_path: await readFile(new URL('../../www/pkg/censor_web_bg.wasm', import.meta.url)) });
const db32 = '000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a fbf236 99e550 6abe30 37946e 4b692f 524b24 323c39 3f3f74 306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87 696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30';
const app = new App(db32, 5500);
let t = performance.now();
const rgba = app.render();
const first = performance.now() - t;
const layout = JSON.parse(app.layout());
if (rgba.length !== layout.width * layout.height * 4) throw new Error(`bad buffer ${rgba.length}`);
if (layout.targets.length !== 64) throw new Error(`expected 64 targets, got ${layout.targets.length}`);
app.set_colour(3, '#6a3d33');
t = performance.now();
app.render();
const second = performance.now() - t;
console.log(`ok: ${layout.width}x${layout.height}, ISS ${app.iss().toFixed(2)}, first render ${first.toFixed(0)} ms, after edit ${second.toFixed(0)} ms`);
