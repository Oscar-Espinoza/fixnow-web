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

// Minify first-party CSS and JS files in parallel.
const toMinify = ['styles.css', 'pages.css', 'script.js', 'assets/medicion.js'].filter(f => graph.has(f));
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
