/* Medición de anuncios de FixNow: píxel de Meta y etiqueta de Google Ads.
   Pedido de Jhon (25/11/2026). El contador del CRM (w.js) es aparte y sigue igual.
   - Cada página: PageView en Meta y page_view en Google.
   - Toque en un botón de WhatsApp: «Contact» en Meta y la conversión de Google Ads.
   Para cambiar los códigos, solo estas tres líneas. */
(function () {
  var META_PIXEL = '1643735456136228';     // FIXNOW BELGRANO
  var GOOGLE_ADS = 'AW-806822764';         // cuenta Fix Now Argentina (809-034-3576)
  var GOOGLE_WA_LABEL = 'SbGuCOzG2uUZEOzG3IAD'; // conversión «Click Boton Flotante WhatsApp» (principal, Contactos)
  var META_PARAM_BUILDER = '/assets/meta-param-builder.js';

  // Cookies (pedido de Jhon, 15/12/2026). Modo 'A': todo activo hasta que la persona lo apague
  // en el aviso. Para pedir permiso antes (modo B), cambiar a 'B': Meta y Google arrancan recién con «Aceptar».
  var COOKIES_MODO = 'A';
  var CK = 'fixnow-cookies';
  var choice = null;
  try { choice = JSON.parse(localStorage.getItem(CK) || 'null'); } catch (err) {}
  if (!choice || typeof choice.m !== 'boolean' || typeof choice.p !== 'boolean') choice = null;
  var okStats = choice ? choice.m : COOKIES_MODO !== 'B';
  var okAds = choice ? choice.p : COOKIES_MODO !== 'B';
  // window.fixnowCookies y el evento «fixnow:cookies» le dicen a otros scripts (por ejemplo el contador del CRM) qué eligió la persona.
  function publish() {
    window.fixnowCookies = { medicion: okStats, publicidad: okAds, elegido: !!choice };
    try { window.dispatchEvent(new CustomEvent('fixnow:cookies', { detail: window.fixnowCookies })); } catch (err) {}
  }
  publish();
  function consentState() {
    var a = okAds ? 'granted' : 'denied';
    return { ad_storage: a, ad_user_data: a, ad_personalization: a, analytics_storage: okStats ? 'granted' : 'denied' };
  }

  var WA = /^(https?:\/\/)?(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\b|^whatsapp:/i;

  // Colas livianas desde el inicio para no perder ningún evento ni clic temprano.
  if (META_PIXEL && !window.fbq) {
    var n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
    if (!window._fbq) window._fbq = n;
    n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
  }
  if (GOOGLE_ADS) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', consentState());
    window.gtag('js', new Date());
    window.gtag('config', GOOGLE_ADS);
  }

  var pixelStarted = false;
  function startPixel() {
    if (pixelStarted || !META_PIXEL || !window.fbq || !okAds) return;
    pixelStarted = true;
    window.fbq('init', META_PIXEL);
    window.fbq('track', 'PageView');
  }

  function runParamBuilder() {
    var pb = window.clientParamBuilder;
    if (pb && typeof pb.processAndCollectAllParams === 'function') {
      try { Promise.resolve(pb.processAndCollectAllParams(location.href)).then(startPixel, startPixel); } catch (err) { startPixel(); }
    } else {
      startPixel();
    }
  }

  var metaBooted = false;
  var adsBooted = false;
  function bootMeta() {
    if (metaBooted || !META_PIXEL || !okAds) return;
    metaBooted = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(s);
    // Herramienta de parámetros de Meta (assets/meta-param-builder.js): se carga de forma diferida
    // y guarda _fbc/_fbp antes de inicializar el píxel. Si tarda, el píxel arranca igual a los 1500ms.
    setTimeout(startPixel, 1500);
    if (window.clientParamBuilder) {
      runParamBuilder();
    } else {
      var pbs = document.createElement('script');
      pbs.async = true;
      pbs.src = META_PARAM_BUILDER;
      pbs.onload = runParamBuilder;
      pbs.onerror = startPixel;
      document.head.appendChild(pbs);
    }
  }
  function bootAds() {
    if (adsBooted || !GOOGLE_ADS || !(okAds || okStats)) return;
    adsBooted = true;
    var g = document.createElement('script');
    g.async = true;
    g.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GOOGLE_ADS);
    document.head.appendChild(g);
  }

  // Carga las etiquetas externas después de load en ratos libres (escalonadas para no apilar
  // tareas largas en el hilo principal ni competir con el LCP en móviles).
  var hasAdClick = /[?&](?:fbclid|gclid|gbraid|wbraid|gad_source)=/i.test(location.search);
  var idle = window.requestIdleCallback
    ? function (fn, ms) { window.requestIdleCallback(fn, { timeout: ms }); }
    : function (fn, ms) { setTimeout(fn, ms); };
  function scheduleBoot() {
    idle(function () {
      bootMeta();
      idle(bootAds, hasAdClick ? 300 : 1200);
    }, hasAdClick ? 500 : 1800);
  }
  if (document.readyState === 'complete') scheduleBoot();
  else window.addEventListener('load', scheduleBoot, { once: true });

  // Toque en WhatsApp = conversión (una vez por botón cada 2 segundos, para no contar dobles toques).
  var last = 0;
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a) return;
    if (!WA.test(a.getAttribute('href') || '')) return;
    var now = Date.now(); if (now - last < 2000) return; last = now;
    startPixel();
    if (okAds) try { if (window.fbq) window.fbq('track', 'Contact', { content_name: 'WhatsApp', content_category: location.pathname }); } catch (err) {}
    try {
      if (okAds && window.gtag && GOOGLE_ADS && GOOGLE_WA_LABEL) {
        window.gtag('event', 'conversion', { send_to: GOOGLE_ADS + '/' + GOOGLE_WA_LABEL, transport_type: 'beacon' });
      }
    } catch (err) {}
    setTimeout(function () { bootMeta(); bootAds(); }, 0);
  }, true);

  // Toque en «🛒 Tienda» / «Tienda online» = evento «clic_tienda» (no es conversión: no cambia lo que optimizan los anuncios).
  var lastShop = 0;
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[data-tienda]'); if (!a) return;
    var now = Date.now(); if (now - lastShop < 2000) return; lastShop = now;
    var where = a.getAttribute('data-tienda') || 'boton';
    if (okStats || okAds) try { if (window.gtag) window.gtag('event', 'clic_tienda', { ubicacion: where, pagina: location.pathname, transport_type: 'beacon' }); } catch (err) {}
    if (okAds) try { startPixel(); if (window.fbq) window.fbq('trackCustom', 'clic_tienda', { ubicacion: where, pagina: location.pathname }); } catch (err) {}
    setTimeout(function () { bootMeta(); bootAds(); }, 0);
  }, true);

  // ── Aviso de cookies ─────────────────────────────────────────────────────────
  function save(m, p) {
    var hadAds = okAds;
    choice = { m: !!m, p: !!p, t: Date.now() };
    try { localStorage.setItem(CK, JSON.stringify(choice)); } catch (err) {}
    okStats = choice.m; okAds = choice.p;
    publish();
    try { if (window.gtag) window.gtag('consent', 'update', consentState()); } catch (err) {}
    if (okAds) {
      try { if (window.fbq && pixelStarted) window.fbq('consent', 'grant'); } catch (err) {}
      bootMeta();
    } else if (hadAds) {
      try { if (window.fbq) window.fbq('consent', 'revoke'); } catch (err) {}
    }
    if (okAds || okStats) bootAds();
  }

  var CSS = '.fxck{position:fixed;left:16px;bottom:16px;z-index:80;max-width:400px;background:#1c1c1c;color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.45);font-family:inherit;font-size:14px;line-height:1.45;text-align:left}' +
    '.fxck-in{padding:16px 18px}.fxck-t{margin:0 0 12px;color:#fff;font-size:14px}.fxck a{color:#fff;text-decoration:underline;text-underline-offset:2px}' +
    '.fxck-opts{display:grid;gap:10px;margin:0 0 14px}.fxck-opts[hidden]{display:none}' +
    '.fxck-o{display:flex;gap:10px;align-items:flex-start;cursor:pointer;color:#ccc;font-size:13px}.fxck-o input{margin:2px 0 0;width:18px;height:18px;accent-color:#0066FF;flex:none}.fxck-o b{display:block;color:#fff;font-size:14px}' +
    '.fxck-b{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}.fxck-b button{font:inherit;font-weight:700;font-size:14px;min-height:44px;padding:0 18px;border-radius:6px;cursor:pointer}' +
    '.fxck-cfg{background:none;color:#fff;border:1px solid rgba(255,255,255,.35)}.fxck-ok{background:#0066FF;color:#fff;border:0}' +
    '@media (max-width:899px){.fxck{left:12px;right:12px;bottom:12px;max-width:none}.fxck-open .whatsapp-float,.fxck-open .wa-float{margin-bottom:var(--fxck-h,0px)}}';
  var PRIVACY = '/privacidad.html';
  var box = null;
  function closeBanner() {
    if (box) box.remove();
    box = null;
    document.documentElement.classList.remove('fxck-open');
  }
  function showBanner(withOptions) {
    closeBanner();
    if (!document.getElementById('fxck-css')) {
      var st = document.createElement('style'); st.id = 'fxck-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    box = document.createElement('div');
    box.className = 'fxck';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Aviso de cookies');
    box.innerHTML = '<div class="fxck-in">' +
      '<p class="fxck-t">Usamos cookies para medir las visitas y nuestros anuncios. <a href="' + PRIVACY + '#cookies">Más info</a></p>' +
      '<div class="fxck-opts" hidden>' +
        '<label class="fxck-o"><input type="checkbox" checked disabled><span><b>Necesarias</b>Guardan tu elección.</span></label>' +
        '<label class="fxck-o"><input type="checkbox" data-ck="m"><span><b>Medición</b>Cuántas visitas tiene la web.</span></label>' +
        '<label class="fxck-o"><input type="checkbox" data-ck="p"><span><b>Publicidad</b>Saber si llegaste por un anuncio de Meta o Google.</span></label>' +
      '</div>' +
      '<div class="fxck-b"><button type="button" class="fxck-cfg">Configurar</button><button type="button" class="fxck-ok">Aceptar</button></div>' +
    '</div>';
    document.body.appendChild(box);
    var opts = box.querySelector('.fxck-opts'), cfg = box.querySelector('.fxck-cfg'), ok = box.querySelector('.fxck-ok');
    var m = box.querySelector('[data-ck="m"]'), p = box.querySelector('[data-ck="p"]');
    m.checked = okStats; p.checked = okAds;
    function size() { document.documentElement.style.setProperty('--fxck-h', (box ? box.offsetHeight + 12 : 0) + 'px'); }
    function openOptions() { opts.hidden = false; cfg.textContent = 'Aceptar todo'; ok.textContent = 'Guardar'; size(); }
    if (withOptions) openOptions();
    cfg.addEventListener('click', function () {
      if (opts.hidden) openOptions(); else { save(true, true); closeBanner(); }
    });
    ok.addEventListener('click', function () {
      if (opts.hidden) save(true, true); else save(m.checked, p.checked);
      closeBanner();
    });
    document.documentElement.classList.add('fxck-open');
    size();
  }
  // «Cambiar mis cookies» (en la política de privacidad) vuelve a abrir el aviso con las opciones.
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('[data-cookies-config]'); if (!b) return;
    e.preventDefault(); showBanner(true);
  });
  if (!choice) {
    var showLater = function () { setTimeout(function () { if (!choice && !box) showBanner(false); }, 900); };
    if (document.readyState === 'complete') showLater();
    else window.addEventListener('load', showLater, { once: true });
  }
})();
