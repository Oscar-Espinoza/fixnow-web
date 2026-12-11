// Repeatable performance benchmark for fixnow-web.
// Measures build time, dist asset sizes, Mobile Lighthouse (CWV + network breakdown),
// Playwright INP interaction latency, and optional before/after screenshots.
//
// Usage:
//   node tools/bench.mjs --local [--runs 3] [--screenshots /path/to/dir] [--json /path/to/out.json]
//   node tools/bench.mjs --url https://fixnow.com.ar [--runs 3] [--json /path/to/out.json]
//   node tools/bench.mjs --live-http https://fixnow.com.ar/ [--runs 3]
//   node tools/bench.mjs --psi https://fixnow.com.ar/ [--strategy mobile|desktop|both]
//     (reads PSI_API_KEY env var or ~/.config/fixnow-psi-key)
import { createServer } from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { readFile, readdir, stat, mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const hasFlag = k => args.includes(k);
const getArg = (k, def) => {
  const i = args.indexOf(k);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};

const runs = Number(getArg('--runs', '3'));
const targetUrl = getArg('--url', null);
const liveHttpUrl = getArg('--live-http', null);
const psiUrl = getArg('--psi', null);
const psiStrategy = getArg('--strategy', 'both');
const runLocal = hasFlag('--local') || (!targetUrl && !liveHttpUrl && !psiUrl);
const screenshotDir = getArg('--screenshots', null);
const jsonOut = getArg('--json', null);
const skipBuild = hasFlag('--skip-build');

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  if (existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome';
  const cache = path.join(os.homedir(), '.cache/ms-playwright');
  const dirs = existsSync(cache) ? readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) {
    const p = path.join(cache, d, 'chrome-linux64/chrome');
    if (existsSync(p)) return p;
  }
  throw new Error('Could not find Chrome/Chromium binary');
}

const CHROME = findChrome();

function timeCmd(cmd, cmdArgs) {
  const t0 = performance.now();
  execFileSync(cmd, cmdArgs, { stdio: 'pipe' });
  return Math.round(performance.now() - t0);
}

async function measureBuild() {
  const prodMs = timeCmd('node', ['tools/build.mjs', '--site', 'https://fixnow.com.ar']);
  const stagingMs = timeCmd('node', ['tools/build.mjs', '--site', 'https://mediumpurple-pig-827825.hostingersite.com', '--staging']);
  const checkMs = timeCmd('node', ['tools/check-build.mjs']);
  return { prodMs, stagingMs, checkMs, totalMs: prodMs + stagingMs + checkMs };
}

async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full, base));
    else out.push(path.relative(base, full).replaceAll('\\', '/'));
  }
  return out;
}

async function measureDistSizes(dir = 'dist') {
  const files = (await walk(dir)).filter(f => f !== 'BUILD-REPORT.txt' && f !== 'ASSET-MANIFEST.json');
  const buckets = {
    html: { raw: 0, br: 0, count: 0 },
    css: { raw: 0, br: 0, count: 0 },
    js: { raw: 0, br: 0, count: 0 },
    images: { raw: 0, br: 0, count: 0 },
    fonts: { raw: 0, br: 0, count: 0 },
    other: { raw: 0, br: 0, count: 0 },
  };
  const keyFiles = {};
  let totalRaw = 0, totalBr = 0;

  for (const rel of files) {
    const buf = await readFile(path.join(dir, rel));
    const ext = path.extname(rel).toLowerCase();
    const isCompressible = /\.(html|css|js|mjs|json|svg|xml|txt|webmanifest)$/.test(rel) || rel === '.htaccess';
    const br = isCompressible ? brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }).length : buf.length;
    totalRaw += buf.length;
    totalBr += br;

    let b = 'other';
    if (ext === '.html') b = 'html';
    else if (ext === '.css') b = 'css';
    else if (ext === '.js' || ext === '.mjs') b = 'js';
    else if (['.webp', '.png', '.jpg', '.jpeg', '.svg', '.ico'].includes(ext)) b = 'images';
    else if (ext === '.woff2') b = 'fonts';
    buckets[b].raw += buf.length;
    buckets[b].br += br;
    buckets[b].count++;

    const logical = rel.replace(/\.[0-9a-f]{12}(\.[^.]+)$/, '$1');
    if ([
      'index.html', 'styles.css', 'pages.css', 'script.js',
      'assets/phone3d.js', 'assets/branch-map.js', 'assets/medicion.js',
      'assets/meta-param-builder.js', 'assets/montserrat-latin.woff2',
      'assets/hero-technician-mobile.webp', 'assets/hero-technician-desktop.webp',
      'assets/map-overview-base.svg',
    ].includes(logical)) {
      keyFiles[logical] = { raw: buf.length, br };
    }
  }
  return { fileCount: files.length, totalRaw, totalBr, buckets, keyFiles };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.webmanifest', '.xml', '.txt']);

async function startStaticServer(rootDir) {
  const root = path.resolve(rootDir);
  const brCache = new Map();
  const gzCache = new Map();

  const server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    let pathname = decodeURIComponent(u.pathname);
    if (pathname === '/') pathname = '/index.html';
    let full = path.join(root, pathname);
    if (!full.startsWith(root)) { res.writeHead(403).end(); return; }
    if (!existsSync(full) && existsSync(full + '.html')) full += '.html';
    try {
      const st = await stat(full);
      if (!st.isFile()) { res.writeHead(404).end(); return; }
      const ext = path.extname(full).toLowerCase();
      const raw = await readFile(full);
      const headers = { 'content-type': MIME[ext] || 'application/octet-stream' };
      if (/\.[0-9a-f]{12}\./.test(full)) {
        headers['cache-control'] = 'public, max-age=31536000, immutable';
      } else if (ext === '.html') {
        headers['cache-control'] = 'no-cache';
      }
      const ae = req.headers['accept-encoding'] || '';
      if (COMPRESSIBLE.has(ext) && ae.includes('br')) {
        let compressed = brCache.get(full);
        if (!compressed) {
          compressed = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
          brCache.set(full, compressed);
        }
        headers['content-encoding'] = 'br';
        headers['vary'] = 'Accept-Encoding';
        res.writeHead(200, headers).end(compressed);
      } else if (COMPRESSIBLE.has(ext) && ae.includes('gzip')) {
        let compressed = gzCache.get(full);
        if (!compressed) {
          compressed = gzipSync(raw, { level: 6 });
          gzCache.set(full, compressed);
        }
        headers['content-encoding'] = 'gzip';
        headers['vary'] = 'Accept-Encoding';
        res.writeHead(200, headers).end(compressed);
      } else {
        res.writeHead(200, headers).end(raw);
      }
    } catch {
      res.writeHead(404).end();
    }
  }).listen(0, '127.0.0.1');

  await new Promise(r => server.once('listening', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

function spawnAsync(cmd, cmdArgs, opts) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    child.stdout.on('data', c => out.push(c));
    child.stderr.on('data', c => err.push(c));
    child.on('error', reject);
    child.on('close', code => resolve({ status: code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
  });
}

async function runLighthouseOnce(url) {
  const lhArgs = [
    '--yes', 'lighthouse', url,
    '--output=json', '--output-path=stdout',
    '--quiet',
    '--only-categories=performance',
    '--form-factor=mobile',
    '--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage',
  ];
  const res = await spawnAsync('npx', lhArgs, { env: { ...process.env, CHROME_PATH: CHROME } });
  if (res.status !== 0 || !res.stdout?.trim().startsWith('{')) {
    throw new Error(`Lighthouse failed (exit ${res.status}): ${res.stderr}`);
  }
  const lhr = JSON.parse(res.stdout);
  const a = lhr.audits;
  const origin = new URL(url).origin;
  const reqs = a['network-requests']?.details?.items || [];
  let totalTransfer = 0, totalResource = 0, firstPartyTransfer = 0, firstPartyResource = 0, thirdPartyTransfer = 0;
  const byType = {};
  const firstPartyByType = {};
  const firstPartyFiles = [];

  for (const r of reqs) {
    if (r.statusCode === -1) continue;
    const t = r.transferSize || 0;
    const s = r.resourceSize || 0;
    const type = r.resourceType || 'Other';
    totalTransfer += t;
    totalResource += s;
    byType[type] = byType[type] || { transfer: 0, resource: 0, count: 0 };
    byType[type].transfer += t;
    byType[type].resource += s;
    byType[type].count++;
    const is1p = r.url?.startsWith(origin);
    if (is1p) {
      firstPartyTransfer += t;
      firstPartyResource += s;
      firstPartyByType[type] = firstPartyByType[type] || { transfer: 0, resource: 0, count: 0 };
      firstPartyByType[type].transfer += t;
      firstPartyByType[type].resource += s;
      firstPartyByType[type].count++;
      firstPartyFiles.push({
        path: new URL(r.url).pathname,
        type,
        transfer: t,
        resource: s,
      });
    } else {
      thirdPartyTransfer += t;
    }
  }

  return {
    score: Math.round((lhr.categories.performance.score || 0) * 100),
    fcpMs: Math.round(a['first-contentful-paint']?.numericValue || 0),
    lcpMs: Math.round(a['largest-contentful-paint']?.numericValue || 0),
    tbtMs: Math.round(a['total-blocking-time']?.numericValue || 0),
    cls: Number((a['cumulative-layout-shift']?.numericValue || 0).toFixed(4)),
    siMs: Math.round(a['speed-index']?.numericValue || 0),
    ttiMs: Math.round(a['interactive']?.numericValue || 0),
    lcpElement: a['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node?.snippet || a['largest-contentful-paint-element']?.displayValue || null,
    unusedCssBytes: a['unused-css-rules']?.details?.overallSavingsBytes || 0,
    unusedJsBytes: a['unused-javascript']?.details?.overallSavingsBytes || 0,
    renderBlockingMs: a['render-blocking-insight']?.metricSavings?.FCP || a['render-blocking-resources']?.numericValue || 0,
    totalTransfer,
    totalResource,
    firstPartyTransfer,
    firstPartyResource,
    thirdPartyTransfer,
    requestCount: reqs.length,
    firstPartyRequestCount: firstPartyFiles.length,
    byType,
    firstPartyByType,
    firstPartyFiles: firstPartyFiles.sort((x, y) => y.transfer - x.transfer),
  };
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function summarizeLighthouse(runsArr) {
  const midIdx = runsArr
    .map((r, i) => ({ i, v: r.lcpMs }))
    .sort((a, b) => a.v - b.v)[Math.floor(runsArr.length / 2)].i;
  const rep = runsArr[midIdx];
  return {
    runs: runsArr.length,
    score: Math.round(median(runsArr.map(r => r.score))),
    fcpMs: Math.round(median(runsArr.map(r => r.fcpMs))),
    lcpMs: Math.round(median(runsArr.map(r => r.lcpMs))),
    tbtMs: Math.round(median(runsArr.map(r => r.tbtMs))),
    cls: Number(median(runsArr.map(r => r.cls)).toFixed(4)),
    siMs: Math.round(median(runsArr.map(r => r.siMs))),
    totalTransfer: Math.round(median(runsArr.map(r => r.totalTransfer))),
    totalResource: Math.round(median(runsArr.map(r => r.totalResource))),
    firstPartyTransfer: Math.round(median(runsArr.map(r => r.firstPartyTransfer))),
    firstPartyResource: Math.round(median(runsArr.map(r => r.firstPartyResource))),
    thirdPartyTransfer: Math.round(median(runsArr.map(r => r.thirdPartyTransfer))),
    requestCount: Math.round(median(runsArr.map(r => r.requestCount))),
    firstPartyRequestCount: Math.round(median(runsArr.map(r => r.firstPartyRequestCount))),
    unusedCssBytes: rep.unusedCssBytes,
    unusedJsBytes: rep.unusedJsBytes,
    lcpElement: rep.lcpElement,
    byType: rep.byType,
    firstPartyByType: rep.firstPartyByType,
    firstPartyFiles: rep.firstPartyFiles,
  };
}

async function measureInpAndScreenshots(url, shotsDir) {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    // 1. Mobile INP measurement with 4x CPU throttle via CDP
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.addInitScript(() => {
      window.__inpEvents = [];
      try {
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) {
            if (e.interactionId) window.__inpEvents.push({ name: e.name, duration: e.duration });
          }
        }).observe({ type: 'event', buffered: true, durationThreshold: 0 });
      } catch {}
    });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);

    // Trigger real interactions: diagnostic tabs, FAQ toggle, mobile menu open/close
    await page.click('[data-issue="1"]');
    await page.waitForTimeout(150);
    await page.click('[data-issue="4"]');
    await page.waitForTimeout(150);
    await page.click('[data-issue="0"]');
    await page.waitForTimeout(150);
    await page.click('.faq-list details summary');
    await page.waitForTimeout(200);
    await page.click('[data-menu-open]');
    await page.waitForTimeout(200);
    await page.click('[data-menu-close]');
    await page.waitForTimeout(200);

    const events = await page.evaluate(() => window.__inpEvents);
    const durations = events.map(e => e.duration).sort((a, b) => b - a);
    const inpMs = durations.length ? Math.round(durations[0]) : 0;
    await ctx.close();

    // 2. Optional clean screenshots (desktop 1440x900 & mobile 390x844, above-the-fold + full-page)
    if (shotsDir) {
      await mkdir(shotsDir, { recursive: true });
      for (const [label, vp] of [
        ['desktop-1440', { width: 1440, height: 900, isMobile: false }],
        ['mobile-390', { width: 390, height: 844, isMobile: true }],
      ]) {
        const sc = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile });
        const sp = await sc.newPage();
        // Block third-party ad/analytics networks so screenshots are deterministic
        await sp.route('**/*', route => {
          const u = route.request().url();
          if (u.startsWith(url) || u.startsWith('data:') || u.startsWith('blob:')) route.continue();
          else route.abort();
        });
        await sp.goto(url, { waitUntil: 'networkidle' });
        await sp.evaluate(() => document.fonts.ready);
        await sp.waitForTimeout(400);
        await sp.screenshot({ path: path.join(shotsDir, `${label}-fold.png`), fullPage: false });
        // Reveal all scroll-reveal elements so fullPage screenshot shows every section consistently
        await sp.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
        // Pause reviews marquee for deterministic full-page comparison
        await sp.evaluate(() => {
          const t = document.querySelector('.review-track');
          if (t) { t.style.animation = 'none'; t.style.transform = 'none'; }
        });
        await sp.waitForTimeout(300);
        await sp.screenshot({ path: path.join(shotsDir, `${label}-full.png`), fullPage: true });
        await sc.close();
      }
    }

    return { inpMs, interactionCount: events.length, topInteractions: events.sort((a, b) => b.duration - a.duration).slice(0, 5) };
  } finally {
    await browser.close();
  }
}

async function measureLiveHttp(baseUrl, nRuns) {
  const origin = new URL(baseUrl).origin;
  const curlFetch = url => new Promise((resolve, reject) => {
    const child = spawn('curl', [
      '-sS', '--http2', '-H', 'Accept-Encoding: br, gzip',
      '-D', '-', '-o', '/dev/null',
      '-w', '\n__METRICS__ %{http_code} %{time_starttransfer} %{time_total} %{size_download}\n',
      url,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    child.stdout.on('data', c => out.push(c));
    child.stderr.on('data', c => err.push(c));
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0) return reject(new Error(Buffer.concat(err).toString()));
      const text = Buffer.concat(out).toString('utf8');
      const m = text.match(/__METRICS__ (\d+) ([\d.]+) ([\d.]+) (\d+)/);
      const enc = text.match(/^content-encoding:\s*(.+)$/im)?.[1]?.trim() || 'identity';
      const cc = text.match(/^cache-control:\s*(.+)$/im)?.[1]?.trim() || '';
      resolve({
        status: Number(m[1]),
        ttfbMs: Math.round(Number(m[2]) * 1000),
        totalMs: Math.round(Number(m[3]) * 1000),
        wireBytes: Number(m[4]),
        encoding: enc,
        cacheControl: cc,
      });
    });
  });

  // Fetch HTML body once to discover critical linked assets
  const htmlRes = await spawnAsync('curl', ['-sS', '--compressed', baseUrl], {});
  const html = htmlRes.stdout;
  const assetSet = new Set();
  for (const m of html.matchAll(/(?:href|src|srcset)=["']([^"']+\.(?:css|js|woff2|webp|svg))["']/gi)) {
    const ref = m[1].split(/\s+/)[0];
    if (/^(?:https?:|\/\/)/i.test(ref)) continue;
    assetSet.add(new URL(ref, baseUrl).href);
  }
  // Keep critical initial-load assets (styles, script, font, hero images, logo, medicion, meta-param-builder)
  const critical = [baseUrl, ...[...assetSet].filter(u =>
    /\/(styles|script)\.|montserrat|hero-technician|logo-horizontal-white|medicion|meta-param-builder/.test(u)
  )];

  const perUrl = {};
  for (const u of critical) {
    const samples = [];
    for (let i = 0; i < nRuns; i++) samples.push(await curlFetch(u));
    const p = new URL(u).pathname;
    perUrl[p] = {
      status: samples[0].status,
      encoding: samples[0].encoding,
      cacheControl: samples[0].cacheControl,
      wireBytes: samples[0].wireBytes,
      ttfbMs: Math.round(median(samples.map(s => s.ttfbMs))),
      totalMs: Math.round(median(samples.map(s => s.totalMs))),
    };
  }
  const htmlRawBytes = Buffer.byteLength(html, 'utf8');
  const mobileCriticalBytes = Object.entries(perUrl)
    .filter(([p]) => !p.includes('hero-technician-desktop'))
    .reduce((s, [, v]) => s + v.wireBytes, 0);
  return { origin, htmlRawBytes, mobileCriticalWireBytes: mobileCriticalBytes, assets: perUrl };
}

async function measurePsi(url, strategyOpt) {
  let key = process.env.PSI_API_KEY || '';
  if (!key) {
    const keyFile = path.join(os.homedir(), '.config/fixnow-psi-key');
    if (existsSync(keyFile)) key = (await readFile(keyFile, 'utf8')).trim();
  }
  const strategies = strategyOpt === 'both' ? ['mobile', 'desktop'] : [strategyOpt];
  const origin = new URL(url).origin;
  const results = {};
  for (const strat of strategies) {
    const endpoint = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    endpoint.searchParams.set('url', url);
    endpoint.searchParams.set('strategy', strat);
    for (const cat of ['performance', 'accessibility', 'best-practices', 'seo']) {
      endpoint.searchParams.append('category', cat);
    }
    if (key) endpoint.searchParams.set('key', key);
    const resp = await fetch(endpoint);
    const data = await resp.json();
    if (data.error) throw new Error(`PSI API (${strat}): ${data.error.message}`);
    const lhr = data.lighthouseResult, a = lhr.audits, c = lhr.categories;
    const reqs = a['network-requests']?.details?.items || [];
    let firstPartyTransfer = 0, thirdPartyTransfer = 0;
    for (const r of reqs) {
      if (r.url?.startsWith(origin)) firstPartyTransfer += r.transferSize || 0;
      else thirdPartyTransfer += r.transferSize || 0;
    }
    results[strat] = {
      scores: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round((v.score || 0) * 100)])),
      fcpMs: Math.round(a['first-contentful-paint']?.numericValue || 0),
      lcpMs: Math.round(a['largest-contentful-paint']?.numericValue || 0),
      tbtMs: Math.round(a['total-blocking-time']?.numericValue || 0),
      cls: Number((a['cumulative-layout-shift']?.numericValue || 0).toFixed(4)),
      siMs: Math.round(a['speed-index']?.numericValue || 0),
      totalTransfer: Math.round(a['total-byte-weight']?.numericValue || 0),
      firstPartyTransfer,
      thirdPartyTransfer,
      requestCount: reqs.length,
      longTasks: (a['long-tasks']?.details?.items || []).slice(0, 6).map(t => ({
        durationMs: Math.round(t.duration),
        url: t.url,
      })),
    };
  }
  return results;
}

const report = {
  timestamp: new Date().toISOString(),
  target: psiUrl || liveHttpUrl || (runLocal ? 'local' : targetUrl),
};

if (psiUrl) {
  report.psi = await measurePsi(psiUrl, psiStrategy);
} else if (liveHttpUrl) {
  report.liveHttp = await measureLiveHttp(liveHttpUrl, runs);
} else if (runLocal) {
  if (!skipBuild) {
    report.build = await measureBuild();
  }
  report.dist = await measureDistSizes('dist');
  const { server, url } = await startStaticServer('dist');
  try {
    const lhRuns = [];
    for (let i = 0; i < runs; i++) lhRuns.push(await runLighthouseOnce(url));
    report.lighthouse = summarizeLighthouse(lhRuns);
    report.playwright = await measureInpAndScreenshots(url, screenshotDir);
  } finally {
    server.close();
  }
} else {
  const lhRuns = [];
  for (let i = 0; i < runs; i++) lhRuns.push(await runLighthouseOnce(targetUrl));
  report.lighthouse = summarizeLighthouse(lhRuns);
  report.playwright = await measureInpAndScreenshots(targetUrl, screenshotDir);
}

if (jsonOut) {
  await mkdir(path.dirname(path.resolve(jsonOut)), { recursive: true });
  await writeFile(jsonOut, JSON.stringify(report, null, 2) + '\n');
}

const fmtKB = b => `${(b / 1024).toFixed(1)} KB`;
console.log(`\n=== Benchmark (${report.target}) ===`);
if (report.psi) {
  for (const [strat, r] of Object.entries(report.psi)) {
    const s = r.scores;
    console.log(`Live PageSpeed Insights (${strat}):`);
    console.log(`  Scores: Perf ${s.performance} | A11y ${s.accessibility} | Best ${s['best-practices']} | SEO ${s.seo}`);
    console.log(`  FCP: ${r.fcpMs}ms | LCP: ${r.lcpMs}ms | TBT: ${r.tbtMs}ms | CLS: ${r.cls} | SI: ${r.siMs}ms`);
    console.log(`  Transfer: ${fmtKB(r.totalTransfer)} total (1st-party ${fmtKB(r.firstPartyTransfer)}, 3rd-party ${fmtKB(r.thirdPartyTransfer)}, ${r.requestCount} reqs)`);
    if (r.longTasks.length) {
      console.log(`  Long tasks: ${r.longTasks.map(t => `${t.durationMs}ms ${t.url.split('?')[0]}`).join(' | ')}`);
    }
  }
}
if (report.liveHttp) {
  const lh = report.liveHttp;
  console.log(`Live HTTP/2 (${lh.origin}) — HTML raw ${fmtKB(lh.htmlRawBytes)}, mobile critical wire ${fmtKB(lh.mobileCriticalWireBytes)}`);
  for (const [p, v] of Object.entries(lh.assets)) {
    console.log(`  [${v.status}] ${fmtKB(v.wireBytes).padStart(8)} (${v.encoding.padEnd(2)}) TTFB ${String(v.ttfbMs).padStart(4)}ms  ${p}`);
  }
}
if (report.build) {
  console.log(`Build: total ${report.build.totalMs}ms (prod ${report.build.prodMs}ms, staging ${report.build.stagingMs}ms, check ${report.build.checkMs}ms)`);
}
if (report.dist) {
  const d = report.dist;
  console.log(`Dist: ${d.fileCount} files, ${fmtKB(d.totalRaw)} raw / ${fmtKB(d.totalBr)} br`);
  console.log(`  HTML: ${fmtKB(d.buckets.html.raw)} raw (${fmtKB(d.buckets.html.br)} br) | index.html: ${fmtKB(d.keyFiles['index.html']?.raw || 0)}`);
  console.log(`  CSS:  ${fmtKB(d.buckets.css.raw)} raw (${fmtKB(d.buckets.css.br)} br) | styles.css: ${fmtKB(d.keyFiles['styles.css']?.raw || 0)} (${fmtKB(d.keyFiles['styles.css']?.br || 0)} br)`);
  console.log(`  JS:   ${fmtKB(d.buckets.js.raw)} raw (${fmtKB(d.buckets.js.br)} br)`);
  console.log(`  Img:  ${fmtKB(d.buckets.images.raw)} raw | Font: ${fmtKB(d.buckets.fonts.raw)}`);
}
if (report.lighthouse) {
  const lh = report.lighthouse;
  console.log(`Mobile Lighthouse (median of ${lh.runs}):`);
  console.log(`  Score: ${lh.score} | FCP: ${lh.fcpMs}ms | LCP: ${lh.lcpMs}ms | TBT: ${lh.tbtMs}ms | CLS: ${lh.cls} | SI: ${lh.siMs}ms`);
  console.log(`  INP (Playwright 4x CPU): ${report.playwright.inpMs}ms (${report.playwright.interactionCount} interactions)`);
  console.log(`  Network Total: ${fmtKB(lh.totalTransfer)} transfer (${fmtKB(lh.totalResource)} decoded), ${lh.requestCount} reqs`);
  console.log(`  Network 1st-party: ${fmtKB(lh.firstPartyTransfer)} transfer (${fmtKB(lh.firstPartyResource)} decoded), ${lh.firstPartyRequestCount} reqs`);
  console.log(`  Network 3rd-party: ${fmtKB(lh.thirdPartyTransfer)} transfer`);
  console.log(`  Unused CSS: ${fmtKB(lh.unusedCssBytes)} | Unused JS: ${fmtKB(lh.unusedJsBytes)}`);
  console.log(`  1st-party top files:`);
  for (const f of lh.firstPartyFiles.slice(0, 12)) {
    console.log(`    ${fmtKB(f.transfer).padStart(9)} xfer (${fmtKB(f.resource).padStart(9)} raw) [${f.type.padEnd(10)}] ${f.path}`);
  }
}
