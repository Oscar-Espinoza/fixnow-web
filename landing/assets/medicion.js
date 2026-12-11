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
    window.gtag('js', new Date());
    window.gtag('config', GOOGLE_ADS);
  }

  var pixelStarted = false;
  function startPixel() {
    if (pixelStarted || !META_PIXEL || !window.fbq) return;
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
    if (metaBooted || !META_PIXEL) return;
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
    if (adsBooted || !GOOGLE_ADS) return;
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
    try { if (window.fbq) window.fbq('track', 'Contact', { content_name: 'WhatsApp', content_category: location.pathname }); } catch (err) {}
    try {
      if (window.gtag && GOOGLE_ADS && GOOGLE_WA_LABEL) {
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
    try { if (window.gtag) window.gtag('event', 'clic_tienda', { ubicacion: where, pagina: location.pathname, transport_type: 'beacon' }); } catch (err) {}
    try { startPixel(); if (window.fbq) window.fbq('trackCustom', 'clic_tienda', { ubicacion: where, pagina: location.pathname }); } catch (err) {}
    setTimeout(function () { bootMeta(); bootAds(); }, 0);
  }, true);
})();
