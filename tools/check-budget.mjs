// Bundle budget: what each page loads up front (HTML + the scripts/styles it references) must stay small, and the
// heavy chunks (Three.js phone, MapLibre map) must only be reached by dynamic import, never from HTML.
//   node tools/check-budget.mjs   (after `node tools/build.mjs --site https://fixnow.com.ar`)
import {readFile, readdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import path from 'node:path';

const dir = 'dist';
const KB = 1024;
// Eager gzip budget per page (HTML + sync JS/CSS). Measured 2026-12-11: index 35.4 KB; limits leave ~25% headroom.
const eagerLimit = {'index.html': 48 * KB};
const defaultEagerLimit = 32 * KB;
// Lazy chunks: a regression here (e.g. a second copy of Three.js) shows up as a size jump. Measured 295 / 138 KB.
const lazyLimit = {'branch-map': 360 * KB, 'phone3d': 175 * KB};

const gz = b => gzipSync(b, {level: 6}).length;
const fail = [];
const files = await readdir(dir + '/assets');
const heavy = files.filter(f => /^(branch-map|phone3d)\.[0-9a-f]+\.js$/.test(f));
for (const f of heavy) {
  const key = f.split('.')[0], size = gz(await readFile(`${dir}/assets/${f}`));
  if (size > lazyLimit[key]) fail.push(`${f}: ${(size / KB).toFixed(0)} KB gzip > ${lazyLimit[key] / KB} KB`);
}
if (heavy.length !== 2) fail.push(`expected branch-map and phone3d chunks, found ${heavy.join(', ') || 'none'}`);

const pages = (await readdir(dir)).filter(f => f.endsWith('.html'));
const report = [];
for (const page of pages) {
  const html = await readFile(`${dir}/${page}`);
  const text = html.toString();
  let eager = gz(html);
  for (const m of text.matchAll(/<(?:script[^>]+src|link[^>]+href)="([^"#?]+\.(?:js|css))"/g)) {
    if (/^(https?:)?\/\//.test(m[1])) continue; // third-party CRM snippet, not ours to budget
    if (heavy.some(h => m[1].endsWith(h))) fail.push(`${page}: loads heavy chunk ${m[1]} up front`);
    try { eager += gz(await readFile(path.join(dir, m[1].replace(/^\//, '')))); } catch { /* missing refs are check-build's job */ }
  }
  const limit = eagerLimit[page] ?? defaultEagerLimit;
  report.push(`${page} ${(eager / KB).toFixed(1)}/${limit / KB} KB`);
  if (eager > limit) fail.push(`${page}: ${(eager / KB).toFixed(1)} KB eager gzip > ${limit / KB} KB`);
}
if (fail.length) { console.error('FAIL bundle budget:\n  ' + fail.join('\n  ')); process.exit(1); }
console.log('PASS bundle budget (eager gzip): ' + report.join(', '));
