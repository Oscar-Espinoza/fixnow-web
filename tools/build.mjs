import { writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzip as gzipCb, brotliCompress as brotliCb, constants } from 'node:zlib';
import { promisify } from 'node:util';
import { build, transform } from 'esbuild';
import { scan, references, textTypes } from './asset-graph.mjs';

const gzipAsync = promisify(gzipCb);
const brotliAsync = promisify(brotliCb);
const escapeRegExp = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parseCSS(src) {
  const nodes = []; let i = 0; const n = src.length;
  const skipWS = () => {
    while (i < n) {
      if (/\s/.test(src[i])) { i++; continue; }
      if (src[i] === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      break;
    }
  };
  const readUntil = stop => {
    let s = i, q = null;
    while (i < n) {
      const c = src[i];
      if (q) { if (c === '\\') { i += 2; continue; } if (c === q) q = null; i++; continue; }
      if (c === '"' || c === "'") { q = c; i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (stop.includes(c)) break;
      i++;
    }
    return src.slice(s, i);
  };
  const readBlock = () => {
    let d = 0, s = i, q = null;
    while (i < n) {
      const c = src[i];
      if (q) { if (c === '\\') { i += 2; continue; } if (c === q) q = null; i++; continue; }
      if (c === '"' || c === "'") { q = c; i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '{') d++;
      else if (c === '}') { d--; if (d === 0) { i++; return src.slice(s + 1, i - 1); } }
      i++;
    }
    return src.slice(s + 1);
  };
  while (i < n) {
    skipWS(); if (i >= n) break;
    const header = readUntil('{;').trim(); if (i >= n) break;
    if (src[i] === ';') { i++; nodes.push({ type: 'at', header }); continue; }
    const body = readBlock();
    if (/^@(media|supports|container)\b/i.test(header)) nodes.push({ type: 'group', header, children: parseCSS(body) });
    else if (/^@keyframes\b/i.test(header)) nodes.push({ type: 'keyframes', header, body });
    else if (header.startsWith('@')) nodes.push({ type: 'atblock', header, body });
    else nodes.push({ type: 'rule', selector: header, body });
  }
  return nodes;
}

function serializeCSS(list) {
  return list.map(n => {
    if (n.type === 'at') return n.header + ';';
    if (n.type === 'rule') return `${n.selector}{${n.body}}`;
    if (n.type === 'group') return `${n.header}{${serializeCSS(n.children)}}`;
    return `${n.header}{${n.body}}`;
  }).join('\n');
}

function splitCriticalCSS(cssSource, indexHtml) {
  const splitIdx = indexHtml.indexOf('<section class="diagnostic-section"');
  if (splitIdx < 0) return null;
  const foldHtml = indexHtml.slice(indexHtml.indexOf('<body'), splitIdx);
  const foldClasses = new Set(['desktop', 'mobile', 'is-scrolled']);
  for (const m of foldHtml.matchAll(/\bclass=["']([^"']+)["']/g)) {
    for (const c of m[1].trim().split(/\s+/)) foldClasses.add(c);
  }
  const foldIds = new Set(['main', 'top', 'hero-title']);
  const nonFoldGuard = /#(?:diagnostico|proceso|resenas|sucursales|accesorios|preguntas|contacto|branch-map|mobile-menu|specialist-title|faq-title|reviews-marquee)\b/;
  // Shared utility classes that may also be overridden below the fold: keep them in restCSS too if needed,
  // while fold-exclusive selectors move cleanly into critical <style>.
  const foldOnlyTokens = /\.(?:real-hero|hero-[a-z-]+|proof-[a-z-]+|site-header|navlink|navlinks|nav-tienda|tienda-pill|skip-link|s1|s2|s3|s4|s116|s117|s118|s119)\b|#top\b|#hero-title\b/;
  const isCriticalBranch = br => {
    if (nonFoldGuard.test(br)) return false;
    const cls = [...br.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)].map(x => x[1]);
    const ids = [...br.matchAll(/#([a-zA-Z_-][a-zA-Z0-9_-]*)/g)].map(x => x[1]);
    for (const c of cls) if (!foldClasses.has(c)) return false;
    for (const id of ids) if (!foldIds.has(id)) return false;
    return true;
  };
  const ast = parseCSS(cssSource);
  // First 30 top-level rules are base resets/utilities (lines 1-200) that always precede section rules.
  const splitNodes = (list, isLate = false) => {
    const crit = [], rest = [];
    for (let idx = 0; idx < list.length; idx++) {
      const node = list[idx];
      const late = isLate || idx > 35;
      if (node.type === 'atblock' || node.type === 'at') {
        crit.push(node);
      } else if (node.type === 'keyframes') {
        rest.push(node);
      } else if (node.type === 'group') {
        const sub = splitNodes(node.children, late);
        if (sub.crit.length) crit.push({ ...node, children: sub.crit });
        if (sub.rest.length) rest.push({ ...node, children: sub.rest });
      } else if (node.type === 'rule') {
        const branches = node.selector.split(',').map(s => s.trim()).filter(Boolean);
        const cBr = [], rBr = [];
        for (const b of branches) {
          if (isCriticalBranch(b)) {
            cBr.push(b);
            // If a late shared utility override could interact with below-the-fold cascade order, keep it in rest too.
            if (late && !foldOnlyTokens.test(b)) rBr.push(b);
          } else {
            rBr.push(b);
          }
        }
        if (cBr.length) crit.push({ ...node, selector: cBr.join(', ') });
        if (rBr.length) rest.push({ ...node, selector: rBr.join(', ') });
      }
    }
    return { crit, rest };
  };
  const { crit, rest } = splitNodes(ast);
  return { critical: serializeCSS(crit), rest: serializeCSS(rest) };
}

function minifyHtml(html) {
  // Preserve <script>, <style>, <pre>, <textarea> verbatim while trimming line indentation & comments.
  const preserved = [];
  const masked = html.replace(/<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi, m => {
    preserved.push(m);
    return `\0P${preserved.length - 1}\0`;
  });
  const compact = masked
    .replace(/<!--(?!\[if\b)[\s\S]*?-->/g, '')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .replace(/\n{2,}/g, '\n')
    .replace(/>\n+</g, '><');
  return compact.replace(/\0P(\d+)\0/g, (_, i) => preserved[Number(i)]);
}

const args = process.argv.slice(2), arg = k => args[args.indexOf(k) + 1];
if (!args.includes('--site')) throw new Error('Required: --site https://hostname');
const site = new URL(arg('--site'));
if (site.protocol !== 'https:' || site.pathname !== '/' || site.search || site.hash || site.username || site.password || site.hostname === 'example.invalid') {
  throw new Error('Site must be an HTTPS origin');
}
const SITE_URL = site.origin, staging = args.includes('--staging');
const out = arg('--out') === undefined || !args.includes('--out') ? (staging ? 'dist-staging' : 'dist') : arg('--out');
if (!['dist', 'dist-staging'].includes(out)) throw new Error('Output must be dist or dist-staging');
const entries = ['index.html', 'contacto.html', 'nosotros.html', 'privacidad.html', 'garantia.html', 'cambio-de-pantalla.html', 'cambio-de-bateria.html', 'vidrio-trasero.html', '404.html', 'robots.txt', 'sitemap.xml', '.htaccess', 'THREE-LICENSE.txt', 'FONT-LICENSE.txt'];
const entrySet = new Set(entries);

// Scan the asset graph and bundle 3D / MapLibre modules in parallel.
const [graph, bundle, mapBundle] = await Promise.all([
  scan('landing', entries),
  build({ entryPoints: ['landing/assets/phone3d.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false, legalComments: 'inline' }),
  // The interactive branch map (MapLibre) is bundled the same way and loaded only when its dialog opens.
  build({ entryPoints: ['landing/assets/branch-map.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false, legalComments: 'inline', loader: { '.css': 'text' }, alias: { 'maplibre-gl-css': 'maplibre-gl/dist/maplibre-gl.css' } }),
]);
graph.set('assets/phone3d.js', Buffer.from(bundle.outputFiles[0].text));
graph.set('assets/branch-map.js', Buffer.from(mapBundle.outputFiles[0].text));

// Extract critical above-the-fold CSS for index.html so <head> has zero render-blocking external stylesheets.
let criticalStylesCss = null;
if (graph.has('styles.css') && graph.has('index.html')) {
  const split = splitCriticalCSS(graph.get('styles.css').toString(), graph.get('index.html').toString());
  if (split) {
    const [critRes, restRes] = await Promise.all([
      transform(split.critical, { loader: 'css', minify: true, target: 'es2022', legalComments: 'inline' }),
      transform(split.rest, { loader: 'css', minify: true, target: 'es2022', legalComments: 'inline' }),
    ]);
    criticalStylesCss = critRes.code.trim();
    graph.set('styles.css', Buffer.from(restRes.code));
  }
}

// Minify first-party CSS and JS files in parallel.
const toMinify = [criticalStylesCss ? null : 'styles.css', 'pages.css', 'script.js', 'assets/medicion.js'].filter(f => f && graph.has(f));
await Promise.all(toMinify.map(async file => {
  const res = await transform(graph.get(file).toString(), {
    loader: file.endsWith('.css') ? 'css' : 'js',
    minify: true,
    target: 'es2022',
    legalComments: 'inline',
  });
  graph.set(file, Buffer.from(res.code));
}));

// Vendor is included by esbuild and is not a separate runtime request.
for (const file of [...graph.keys()]) if (file.startsWith('assets/vendor/')) graph.delete(file);

const outputs = new Map(), names = new Map(), active = new Set();
const substitute = s => s.replaceAll('{{SITE_URL}}', SITE_URL).replaceAll('{{SITE_HOST}}', site.host);

async function emit(file) {
  if (names.has(file)) return names.get(file);
  if (active.has(file)) throw new Error('Circular asset references: ' + file);
  if (!graph.has(file)) throw new Error('Missing graph file: ' + file);
  active.add(file);
  let bytes = graph.get(file);
  if (textTypes.test(file) || file === '.htaccess') {
    let content = bytes.toString();
    const refs = references(content, file);
    if (refs.size) {
      const replacements = new Map();
      for (const [original, target] of refs) {
        // HTML navigation remains stable; root discovery files are never fingerprinted.
        const mapped = entrySet.has(target) ? target : await emit(target);
        let replacement;
        if (original.startsWith('{{SITE_URL}}/')) replacement = '{{SITE_URL}}/' + mapped;
        else if (original.startsWith('/')) replacement = '/' + mapped;
        else {
          replacement = path.posix.relative(path.posix.dirname(file), mapped);
          if (original.startsWith('./') && !replacement.startsWith('.')) replacement = './' + replacement;
        }
        const fragment = original.includes('#') ? '#' + original.split('#')[1] : '';
        replacements.set(original, replacement + fragment);
      }
      // Single-pass O(N) replacement sorted longest-first to avoid partial overlaps.
      const keys = [...replacements.keys()].sort((a, b) => b.length - a.length);
      const re = new RegExp(keys.map(escapeRegExp).join('|'), 'g');
      content = content.replace(re, match => replacements.get(match));
    }
    content = substitute(content).replace(/\?v=\d+/g, '');
    if (staging && file.endsWith('.html')) {
      content = content.replace(/<meta\b[^>]*name=["']robots["'][^>]*>/gi, '').replace('</head>', '<meta name="robots" content="noindex,nofollow"></head>');
    }
    if (staging && file === 'robots.txt') content = 'User-agent: *\nDisallow: /\n';
    if (staging && file === '.htaccess') content += '\n<IfModule mod_headers.c>\n  Header always set X-Robots-Tag "noindex, nofollow"\n</IfModule>\n';
    if (file === 'index.html' && criticalStylesCss) {
      // Rewrite any asset URLs inside inlined critical CSS (e.g. font woff2) using the same graph emitter.
      let inlined = criticalStylesCss;
      const critRefs = references(inlined, 'styles.css');
      if (critRefs.size) {
        const critMap = new Map();
        for (const [orig, tgt] of critRefs) {
          const mapped = entrySet.has(tgt) ? tgt : await emit(tgt);
          critMap.set(orig, mapped);
        }
        const cKeys = [...critMap.keys()].sort((a, b) => b.length - a.length);
        inlined = inlined.replace(new RegExp(cKeys.map(escapeRegExp).join('|'), 'g'), m => critMap.get(m));
      }
      // Replace the render-blocking <link> in <head> with inline critical <style>, and place the
      // remaining stylesheet right after the hero section so above-the-fold paints on the first RTT.
      const linkRe = /<link\b[^>]*href=["']styles\.[0-9a-f]{12}\.css["'][^>]*>/i;
      const linkTag = content.match(linkRe)?.[0];
      if (linkTag) {
        content = content
          .replace(linkTag, `<style>${inlined}</style>`)
          .replace('<section class="diagnostic-section"', `${linkTag}<section class="diagnostic-section"`);
      }
    }
    if (content.includes('{{') || content.includes('example.invalid')) throw new Error('Unresolved template: ' + file);
    if (file.endsWith('.html')) content = minifyHtml(content);
    bytes = Buffer.from(content);
  }
  const fingerprint = !entrySet.has(file);
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  const ext = path.posix.extname(file), name = fingerprint ? file.slice(0, -ext.length) + '.' + hash + ext : file;
  names.set(file, name);
  outputs.set(name, bytes);
  active.delete(file);
  return name;
}

for (const file of entries) await emit(file);
const runtimeCount = outputs.size;
outputs.set('ASSET-MANIFEST.json', Buffer.from(JSON.stringify(Object.fromEntries([...names].sort()), null, 2) + '\n'));

// Only replace generated build directories after the complete graph has validated.
await rm(out, { recursive: true, force: true });
const dirs = new Set([out]);
for (const name of outputs.keys()) dirs.add(path.join(out, path.dirname(name)));
await Promise.all([...dirs].map(d => mkdir(d, { recursive: true })));
await Promise.all([...outputs].map(([name, bytes]) => writeFile(path.join(out, name), bytes)));

// Compute modeled transfer sizes in parallel; binary formats (webp/png/jpg/woff2) are already compressed
// and are served without content-encoding by .htaccess.
const sortedOutputs = [...outputs].sort(([a], [b]) => a.localeCompare(b));
const modeled = await Promise.all(sortedOutputs.map(async ([name, bytes]) => {
  const compressible = textTypes.test(name) || name === '.htaccess';
  if (!compressible) return { name, raw: bytes.length, gz: bytes.length, br: bytes.length };
  const [gzBuf, brBuf] = await Promise.all([
    gzipAsync(bytes, { level: 6 }),
    brotliAsync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
  ]);
  return { name, raw: bytes.length, gz: gzBuf.length, br: brBuf.length };
}));

let raw = 0, gzip = 0, br = 0;
const rows = [`Site: ${SITE_URL}`, `Staging: ${staging}`, `Node: ${process.version}; esbuild 0.28.2; Three 0.170.0`, 'File\tRaw bytes\tGzip bytes\tBrotli bytes'];
for (const row of modeled) {
  raw += row.raw; gzip += row.gz; br += row.br;
  rows.push(`${row.name}\t${row.raw}\t${row.gz}\t${row.br}`);
}
rows.push(`TOTAL (${outputs.size} listed files)\t${raw}\t${gzip}\t${br}`, 'BUILD-REPORT.txt itself is excluded from the table to avoid self-referential sizes.', 'Compression sizes are modeled (text assets only, matching .htaccess); server negotiation requires hosting verification.');
const report = Buffer.from(rows.join('\n') + '\n');
await writeFile(path.join(out, 'BUILD-REPORT.txt'), report);
console.log(`${out}: ${outputs.size + 1} package files, ${raw + report.length} actual bytes (${runtimeCount} content files); listed content ${gzip} modeled gzip / ${br} modeled Brotli`);
