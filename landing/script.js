/* Source artboard interactions, translated to native DOM controls. */
'use strict';
const diagnosticItems = [
  {num: '01', title: 'Pantalla', symptom: 'Vidrio roto, manchas o sin imagen.', time: 'Desde 30 min'},
  {num: '02', title: 'Batería', symptom: 'Se descarga rápido o no carga.', time: 'Desde 20 min'},
  {num: '03', title: 'Vidrio trasero', symptom: 'Roto o con fisuras.', time: 'Entre 1 y 4 h según el modelo'},
  {num: '04', title: 'Carga', symptom: 'No carga, carga lento o se corta.', time: 'Consultá por WhatsApp'},
  {num: '05', title: 'Cámara', symptom: 'Fotos borrosas o no funciona.', time: 'Consultá por WhatsApp'},
  {num: '06', title: 'Equipo mojado', symptom: 'No enciende o presenta fallas. Apagalo y traelo cuanto antes.', time: 'Consultá por WhatsApp', mobileTime: 'Lo antes posible'},
];
// Main WhatsApp (Belgrano). Repair buttons add the selected service to the message.
const whatsappLink = text => 'https://wa.me/5491156327284?text=' + encodeURIComponent(text);
const consultLinks = document.querySelectorAll('[data-consult]');
function syncConsultLinks(service) {
  const href = whatsappLink(`Hola! Quiero consultar por: ${service}.`);
  consultLinks.forEach(link => { link.href = href; });
}

const desktopMedia = window.matchMedia('(min-width: 900px)');
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const diagRoot = document.getElementById('diagnostico');
const cameraOptions = diagRoot.querySelector('.camera-options');
const serviceConditions = diagRoot.querySelectorAll('.service-conditions');
const cameraViewButtons = diagRoot.querySelectorAll('[data-camera-view]');
const issueButtons = diagRoot.querySelectorAll('[data-issue]');
const servicePanels = [...diagRoot.querySelectorAll('[data-service-panel]')];
const panelFields = servicePanels.map(p => [...p.querySelectorAll('[data-detail]')]);
const replayButton = diagRoot.querySelector('[data-repair-replay]');
const explodedVisual = diagRoot.querySelector('.phone-exploded');
const phoneCaption = explodedVisual.querySelector('.phone-caption');
const phonePoster = explodedVisual.querySelector('.phone-poster');
const posters = [
  'assets/phone-fallback-d0.webp',
  'assets/phone-fallback-d1.webp',
  'assets/phone-fallback-d2.webp',
  'assets/phone-fallback-d3.webp',
  'assets/phone-fallback-d4-rear.webp',
  'assets/phone-fallback-d5.webp',
];

let selectedIssue = 0;
let selectedCamera = 'rear';

function selectIssue(index, options = {}) {
  selectedIssue = index;
  const base = diagnosticItems[index];
  const issue = {
    num: base.num,
    title: base.title,
    symptom: base.symptom,
    time: !desktopMedia.matches && base.mobileTime ? base.mobileTime : base.time,
  };
  if (index === 4) {
    issue.title = selectedCamera === 'front' ? 'Cámara frontal' : 'Cámara trasera';
    issue.symptom = selectedCamera === 'front' ? 'Selfies borrosas o cámara frontal sin imagen.' : 'Fotos borrosas o cámara trasera sin imagen.';
  }
  cameraOptions.hidden = index !== 4;
  // Back glass has no warranty: hide the warranty small print while it is selected.
  diagRoot.querySelectorAll('.service-conditions').forEach(note => { note.hidden = index === 2; });
  cameraViewButtons.forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.cameraView === selectedCamera));
  });
  issueButtons.forEach(button => {
    const selected = Number(button.dataset.issue) === index;
    button.classList.toggle('on', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  servicePanels.forEach((panel, i) => { panel.hidden = i !== index; });
  panelFields[index].forEach(field => { field.textContent = issue[field.dataset.detail]; });
  syncConsultLinks(issue.title);
  updateExplodedPhone(index, issue.title, options);
  syncRepairReplay();
  if (options.animate) loadPhoneScene(explodedVisual);
}

function syncRepairReplay() {
  const failed = explodedVisual.classList.contains('phone3d-failed');
  replayButton.hidden = ![0, 2].includes(selectedIssue) || failed;
  // While the 3D phone loads, keep the button's space so the card does not grow when it appears.
  replayButton.style.visibility = explodedVisual.classList.contains('phone3d-ready') ? '' : 'hidden';
}

syncConsultLinks(diagnosticItems[0].title);
issueButtons.forEach(button => {
  button.addEventListener('click', () => selectIssue(Number(button.dataset.issue), {animate: true}));
});
cameraViewButtons.forEach(button => {
  button.addEventListener('click', () => { selectedCamera = button.dataset.cameraView; selectIssue(4, {animate: true}); });
});
replayButton.addEventListener('click', () => selectIssue(selectedIssue, {animate: true}));

const menu = document.getElementById('mobile-menu');
const opener = document.querySelector('[data-menu-open]');
const closer = document.querySelector('[data-menu-close]');
let previousOverflow = '';
const menuOutsideState = new Map();
function makeMenuOutsideInert(active) {
  if (active) {
    for (const element of document.body.children) if (element !== menu) {
      menuOutsideState.set(element, element.inert); element.inert = true;
    }
  } else {
    for (const [element, previous] of menuOutsideState) element.inert = previous;
    menuOutsideState.clear();
  }
}
let menuAnimations = [];
let menuTransition = 0;
let menuClosing = false;
function cancelMenuAnimations() {
  menuAnimations.forEach(animation => animation.cancel());
  menuAnimations = [];
}
function closeMenu({immediate = false} = {}) {
  if (menu.hidden || (menuClosing && !immediate)) return;
  const transition = ++menuTransition;
  cancelMenuAnimations();
  menuClosing = true;
  const finish = () => {
    if (transition !== menuTransition) return;
    menu.hidden = true;
    menuClosing = false;
    cancelMenuAnimations();
    makeMenuOutsideInert(false);
    opener.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = previousOverflow;
    // Keep an anchor link's destination in view when the closing fade finishes.
    if (opener.getClientRects().length) opener.focus({preventScroll: true});
  };
  if (immediate || typeof menu.animate !== 'function') { finish(); return; }
  const reduced = reducedMotion();
  const animation = menu.animate([
    {clipPath: 'inset(0 0 0 0)', opacity: 1},
    {clipPath: reduced ? 'inset(0 0 0 0)' : 'inset(0 0 100% 0)', opacity: reduced ? 0 : 1}
  ], {duration: reduced ? 100 : 320, easing: 'cubic-bezier(.77,0,.175,1)', fill: 'both'});
  menuAnimations.push(animation);
  animation.finished.then(finish).catch(() => {});
  // Safety net: finish even if the browser throttles animations (e.g. a background tab).
  setTimeout(finish, (reduced ? 100 : 320) + 120);
}
opener.addEventListener('click', () => {
  if (!menu.hidden && !menuClosing) return;
  const wasHidden = menu.hidden;
  ++menuTransition;
  cancelMenuAnimations();
  menuClosing = false;
  if (wasHidden) {
    previousOverflow = document.body.style.overflow;
    menu.hidden = false;
    makeMenuOutsideInert(true);
  }
  opener.setAttribute('aria-expanded', 'true');
  document.body.style.overflow = 'hidden';
  closer.focus();
  if (typeof menu.animate !== 'function') return;
  const reduced = reducedMotion();
  menuAnimations.push(menu.animate([
    {clipPath: reduced ? 'inset(0 0 0 0)' : 'inset(0 0 100% 0)', opacity: reduced ? 0 : 1},
    {clipPath: 'inset(0 0 0 0)', opacity: 1}
  ], {duration: reduced ? 120 : 420, easing: 'cubic-bezier(.77,0,.175,1)', fill: 'both'}));
  if (!reduced) menu.querySelectorAll('.mlink, .s212').forEach((link, index) => {
    menuAnimations.push(link.animate([
      {opacity: 0, transform: 'translateY(18px)'},
      {opacity: 1, transform: 'translateY(0)'}
    ], {duration: 360, delay: 160 + index * 45, easing: 'ease-out', fill: 'both'}));
  });
});
closer.addEventListener('click', closeMenu);
menu.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
document.addEventListener('keydown', event => {
  if (menu.hidden) return;
  if (event.key === 'Escape') { event.preventDefault(); closeMenu(); }
  if (event.key === 'Tab') {
    const items = [...menu.querySelectorAll('button, a[href]')];
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
});
desktopMedia.addEventListener('change', event => { if (event.matches) closeMenu({immediate: true}); selectIssue(selectedIssue); });

// Original conceptual phone layers share the diagnostic buttons as their only controls.
function updateExplodedPhone(index, title, options = {}) {
  const opens = ![0, 2, 4].includes(index);
  explodedVisual.classList.toggle('is-revealed', opens);
  explodedVisual.classList.toggle('is-settled', opens);
  explodedVisual.dataset.fallbackIssue = String(index === 4 ? (selectedCamera === 'front' ? 0 : 2) : index);
  phoneCaption.textContent = title;
  const nextPoster = index === 4 && selectedCamera === 'front' ? 'assets/phone-fallback-d4-front.webp' : posters[index];
  if (!explodedVisual.classList.contains('phone3d-ready') && phonePoster.getAttribute('src') !== nextPoster) {
    // Decode before changing the visible still, so slow switches never show a blank box.
    const token = explodedVisual._posterToken = (explodedVisual._posterToken || 0) + 1;
    const image = new Image(); image.src = nextPoster;
    image.decode().then(() => { if (explodedVisual._posterToken === token) phonePoster.src = nextPoster; }).catch(() => {});
  }
  explodedVisual.dataset.selectedIssue = String(index);
  explodedVisual.dataset.cameraSide = selectedCamera;
  explodedVisual.dataset.playRequested = String(options.animate === true);
  explodedVisual.dispatchEvent(new CustomEvent('phone-selection', {detail: {index, cameraSide: selectedCamera, animate: options.animate === true}}));
}

if ('IntersectionObserver' in window) {
  const revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        if (![0, 2].includes(Number(entry.target.dataset.fallbackIssue ?? 0))) entry.target.classList.add('is-revealed');
        revealObserver.unobserve(entry.target);
      }
    });
  }, {threshold: 0.2});
  revealObserver.observe(explodedVisual);
} else if (![0, 2].includes(Number(explodedVisual.dataset.fallbackIssue ?? 0))) {
  explodedVisual.classList.add('is-revealed');
}

// The hero has its own WhatsApp button; the floating one shows everywhere else.
const whatsappFloat = document.querySelector('.whatsapp-float');
const inlineWhatsApp = document.querySelectorAll('.real-hero .hero-cta-primary');
if (whatsappFloat && inlineWhatsApp.length && 'IntersectionObserver' in window) {
  const onScreen = new Set();
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => { if (entry.isIntersecting) onScreen.add(entry.target); else onScreen.delete(entry.target); });
    const hide = onScreen.size > 0;
    whatsappFloat.classList.toggle('is-hero', hide);
    whatsappFloat.tabIndex = hide ? -1 : 0;
  });
  inlineWhatsApp.forEach(cta => observer.observe(cta));
}

// The real-photo hero needs no WebGL. Only the service illustration loads a 3D scene,
// and only once it approaches the viewport or the visitor interacts with a repair option.
let phone3DModule;
const phone3DHosts = new WeakSet();
let nearObserver;
function webGL2Available() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    return {canvas, gl};
  } catch { return false; }
}
let firstWebGLProbe;
let canUseWebGL2;
function offer3D(visual) {
  if (visual._optInButton) return;
  const button = document.createElement('button');
  button.className = 'phone-opt-in'; button.type = 'button'; button.textContent = 'Ver en 3D';
  visual._optInButton = button;
  button.addEventListener('click', () => { button.remove(); loadPhoneScene(visual, true); });
  diagRoot.querySelector('.diagnostic-detail').append(button);
}
// Percentage readout shown while the 3D files download; sits in the same box the phone will fill.
function showPhoneLoading(visual) {
  const box = visual.querySelector('.phone-scene') || visual;
  let el = box.querySelector('.phone-loading');
  if (!el) {
    el = document.createElement('div');
    el.className = 'phone-loading';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span class="phone-loading-pct">0%</span><span class="phone-loading-bar"><i></i></span><span class="phone-loading-label">Cargando modelo 3D</span>';
    box.append(el);
  }
  const pct = el.querySelector('.phone-loading-pct');
  return p => { pct.textContent = Math.round(p * 100) + '%'; el.style.setProperty('--p', p); };
}
async function loadPhoneScene(visual, optedIn = false) {
  if (!visual || phone3DHosts.has(visual)) return;
  if (!visual.clientWidth || !visual.clientHeight) return;
  if (navigator.connection?.saveData && !optedIn) { offer3D(visual); return; }
  if (canUseWebGL2 === undefined) { firstWebGLProbe = webGL2Available(); canUseWebGL2 = Boolean(firstWebGLProbe); }
  if (!canUseWebGL2) { visual.classList.add('phone3d-failed'); syncRepairReplay(); return; }
  phone3DHosts.add(visual);
  nearObserver?.unobserve(visual);
  if (!visual.dataset.playRequested) visual.dataset.playRequested = 'true';
  try {
    phone3DModule ||= import('./assets/phone3d.js?v=20261015181305');
    const loader = showPhoneLoading(visual);
    const module = await phone3DModule;
    // mountPhone3D returns null when WebGL2 is unavailable.
    const probe = firstWebGLProbe; firstWebGLProbe = null;
    if (!await module.mountPhone3D(visual, {onProgress: loader, probe})) throw new Error('3D unavailable');
    visual.addEventListener('phone-selection-error', syncRepairReplay);
    syncRepairReplay();
  } catch {
    // Stop the loader and retain the selected phone poster.
    visual.classList.remove('phone3d-ready');
    visual.classList.add('phone3d-failed');
    visual.querySelector('.phone3d-stage')?.remove();
    syncRepairReplay();
  }
}

if ('IntersectionObserver' in window) {
  nearObserver = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) loadPhoneScene(explodedVisual);
  }, {rootMargin: '80px 0px', threshold: 0.01});
  nearObserver.observe(explodedVisual);
} else {
  window.addEventListener('load', () => loadPhoneScene(explodedVisual), {once: true});
}

// Reserve the replay button space from the first paint.
syncRepairReplay();

// Desktop header is transparent over the hero photo and gets its background once the page scrolls.
const siteHeader = document.querySelector('.site-header');
function syncHeaderBackground() { siteHeader?.classList.toggle('is-scrolled', window.scrollY > 8); }
window.addEventListener('scroll', syncHeaderBackground, {passive: true});
syncHeaderBackground();

// Keep anchor jumps landing exactly below the sticky header, without forcing layout at startup.
if (siteHeader) {
  const applyHeaderHeight = h => document.documentElement.style.setProperty('--header-h', Math.round(h) + 'px');
  if ('ResizeObserver' in window) {
    new ResizeObserver(entries => {
      const h = entries[0]?.borderBoxSize?.[0]?.blockSize ?? entries[0]?.contentRect?.height;
      if (h) applyHeaderHeight(h);
    }).observe(siteHeader);
  } else {
    const syncHeaderHeight = () => requestAnimationFrame(() => applyHeaderHeight(siteHeader.getBoundingClientRect().height));
    syncHeaderHeight();
    window.addEventListener('resize', syncHeaderHeight, {passive: true});
  }
}

// FAQ: animate the answer open and closed instead of the native instant jump.
document.querySelectorAll('.faq-list details').forEach(item => {
  const summary = item.querySelector('summary');
  const answer = item.querySelector('summary + p');
  if (item.open) item.classList.add('is-open');
  let animation;
  summary.addEventListener('click', event => {
    if (reducedMotion() || !answer.animate) {
      requestAnimationFrame(() => item.classList.toggle('is-open', item.open));
      return;
    }
    event.preventDefault();
    animation?.cancel();
    const opening = !item.classList.contains('is-open');
    item.classList.toggle('is-open', opening);
    if (opening) item.open = true;
    const height = answer.scrollHeight;
    const pad = getComputedStyle(answer).paddingBottom;
    const shut = {height: '0px', paddingBottom: '0px', opacity: 0}, full = {height: height + 'px', paddingBottom: pad, opacity: 1};
    animation = answer.animate(opening ? [shut, full] : [full, shut],
      {duration: opening ? 260 : 200, easing: 'cubic-bezier(.2,.7,.2,1)'}
    );
    const current = animation;
    const done = () => { if (animation !== current) return; if (!opening) item.open = false; current.cancel(); animation = null; };
    animation.onfinish = done;
    // Safety net: finish even if the browser throttles animations (e.g. a background tab).
    setTimeout(done, 400);
  });
});

// Links to a FAQ question (e.g. "Ver condiciones" → #garantia) open that answer as they scroll to it.
const openFaq = id => {
  const item = id && document.getElementById(id);
  if (item && item.matches('.faq-list details') && !item.open) { item.open = true; item.classList.add('is-open'); }
};
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (link) {
    const id = decodeURIComponent(link.getAttribute('href').slice(1));
    openFaq(id);
    if (id === 'diagnostico') loadPhoneScene(explodedVisual);
  }
});
window.addEventListener('hashchange', () => openFaq(decodeURIComponent(location.hash.slice(1))));
if (location.hash) openFaq(decodeURIComponent(location.hash.slice(1)));

// Mobile branches: one full-width card at a time. The title and the name buttons follow the card in view,
// and tapping a name scrolls to that branch.
const branchSnap = document.getElementById('branch-snap');
if (branchSnap) {
  const cards = [...branchSnap.querySelectorAll('.bcard')];
  const tabs = [...document.querySelectorAll('[data-branch-dot]')];
  const title = document.querySelector('.branch-title');
  let shown = 0;
  tabs.forEach((tab, n) => tab.setAttribute('aria-pressed', String(n === 0)));
  const current = () => Math.round(branchSnap.scrollLeft / Math.max(1, cards[1] ? cards[1].offsetLeft - cards[0].offsetLeft : branchSnap.clientWidth));
  // While a tapped name scrolls to its card, keep showing that name (not the cards slid past on the way).
  let lockTo = null, lockTimer = 0;
  const show = i => {
    if (i === shown) return;
    shown = i;
    tabs.forEach((tab, n) => tab.setAttribute('aria-pressed', String(n === i)));
    if (title) {
      title.textContent = tabs[i].textContent + '.';
      title.classList.remove('is-swapping'); void title.offsetWidth; title.classList.add('is-swapping');
    }
  };
  const sync = () => {
    const i = Math.max(0, Math.min(cards.length - 1, current()));
    if (lockTo !== null) { if (i === lockTo) lockTo = null; return; }
    show(i);
  };
  // Page position after a tap: the full title stays visible and "Cómo llegar" is on screen. It is measured
  // against the tallest card so every branch lands in exactly the same place.
  const settleY = () => {
    const section = branchSnap.closest('.mobile');
    const headerHeight = siteHeader?.getBoundingClientRect().height || 0;
    const labelY = scrollY + section.querySelector('.mono').getBoundingClientRect().top - headerHeight - 18;
    const titleLimit = scrollY + section.querySelector('h2').getBoundingClientRect().top - headerHeight - 6;
    const lowest = Math.max(...cards.map(card => (card.querySelector('.branch-directions') || card).getBoundingClientRect().bottom));
    const directionsY = scrollY + lowest - innerHeight + 12;
    // When the whole section fits one screen, line it up under the header so nothing of the next section shows.
    const box = section.getBoundingClientRect();
    if (box.height <= innerHeight - headerHeight + 1) return Math.max(0, scrollY + box.top - headerHeight);
    // Otherwise never scroll past the end of the section.
    const sectionEndY = scrollY + box.bottom - innerHeight;
    return Math.max(0, Math.min(sectionEndY, titleLimit, Math.max(labelY, directionsY)));
  };
  // One eased animation moves the page and the card together (two native smooth scrolls cannot run at once).
  let tween = 0;
  tabs.forEach((tab, n) => tab.addEventListener('click', () => {
    lockTo = n;
    clearTimeout(lockTimer);
    lockTimer = setTimeout(() => { lockTo = null; sync(); }, 1500);
    show(n);
    const fromX = branchSnap.scrollLeft, toX = cards[n].offsetLeft - cards[0].offsetLeft;
    const targetY = settleY();
    const fromY = scrollY, toY = Math.abs(targetY - scrollY) < 4 ? scrollY : targetY;
    cancelAnimationFrame(tween);
    if (reducedMotion()) { branchSnap.scrollLeft = toX; window.scrollTo(0, toY); lockTo = null; return; }
    const root = document.documentElement;
    root.style.scrollSnapType = 'none'; root.style.scrollBehavior = 'auto';
    branchSnap.style.scrollSnapType = 'none'; branchSnap.style.scrollBehavior = 'auto';
    const duration = 520, start = performance.now();
    const ease = t => 1 - Math.pow(1 - t, 3);
    const step = now => {
      const t = Math.min(1, (now - start) / duration), e = ease(t);
      branchSnap.scrollLeft = fromX + (toX - fromX) * e;
      window.scrollTo(0, fromY + (toY - fromY) * e);
      if (t < 1) { tween = requestAnimationFrame(step); return; }
      branchSnap.style.scrollSnapType = ''; branchSnap.style.scrollBehavior = '';
      root.style.scrollSnapType = ''; root.style.scrollBehavior = '';
      lockTo = null; sync();
    };
    tween = requestAnimationFrame(step);
  }));
  branchSnap.addEventListener('scroll', sync, {passive: true});
}

// Desktop Sucursales: hovering a branch card shows its name in the title; clicking one (buttons included) keeps it.
(() => {
  const title = document.querySelector('.branch-title-desk');
  const cards = [...document.querySelectorAll('#sucursales .desktop .bcard')];
  if (!title || !cards.length) return;
  const fallback = title.textContent;
  let pinned = null;
  const nameOf = card => card.querySelector('h3').textContent.trim();
  const show = text => {
    if (title.textContent === text) return;
    title.textContent = text;
    title.classList.remove('is-swapping'); void title.offsetWidth; title.classList.add('is-swapping');
  };
  const rest = () => show(pinned ? nameOf(pinned) + '.' : fallback);
  cards.forEach(card => {
    card.addEventListener('mouseenter', () => show(nameOf(card) + '.'));
    card.addEventListener('mouseleave', rest);
    card.addEventListener('click', e => {
      if (e.target.closest('.bcard-mapchip, .branch-photo')) return;
      pinned = pinned === card && !e.target.closest('a') ? null : card;
      cards.forEach(c => c.classList.toggle('is-pinned', c === pinned));
      rest();
    });
  });
})();

// Branch photos open full size in a lightbox (✕, a click outside or Escape closes it).
(() => {
  const photos = document.querySelectorAll('#sucursales .branch-photo');
  if (!photos.length || !window.HTMLDialogElement) return;
  let box, img, caption;
  const close = () => {
    if (!box?.open || box.classList.contains('is-closing')) return;
    if (reducedMotion()) { box.close(); return; }
    box.classList.add('is-closing');
    setTimeout(() => { box.classList.remove('is-closing'); box.close(); }, 180);
  };
  const ensureBox = () => {
    if (box) return;
    box = document.createElement('dialog');
    box.className = 'photo-lightbox';
    box.setAttribute('aria-label', 'Foto de la sucursal');
    box.innerHTML = '<button class="photo-lightbox-close" type="button" aria-label="Cerrar foto"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button><img alt=""><p class="photo-lightbox-caption"></p>';
    document.body.append(box);
    img = box.querySelector('img');
    caption = box.querySelector('.photo-lightbox-caption');
    box.querySelector('.photo-lightbox-close').addEventListener('click', close);
    box.addEventListener('click', e => { if (e.target === box) close(); });
    box.addEventListener('cancel', e => { e.preventDefault(); close(); });
  };
  photos.forEach(photo => {
    photo.setAttribute('role', 'button');
    photo.setAttribute('tabindex', '0');
    const open = () => {
      ensureBox();
      img.src = photo.currentSrc || photo.src;
      img.alt = photo.alt;
      caption.textContent = photo.closest('.bcard')?.querySelector('h3')?.textContent.trim() || '';
      box.showModal();
    };
    photo.addEventListener('click', open);
    photo.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
})();

// "Ver todas en el mapa": overview of the four branches in a modal dialog.
const branchMap = document.getElementById('branch-map');
if (branchMap && branchMap.showModal) {
  const mapWrap = branchMap.querySelector('.bm-mapwrap');
  const mapStage = branchMap.querySelector('.bm-stage');
  let liveMap = null, liveLoading = null;
  const pick = (index, {center = true, smooth = true} = {}) => {
    branchMap.querySelectorAll('.bm-pin, .bm-item').forEach(el => el.setAttribute('aria-pressed', String(Number(el.dataset.branch) === index)));
    branchMap.querySelectorAll('.bm-detail').forEach(el => { el.hidden = Number(el.dataset.branch) !== index; });
    if (liveMap) { if (center) liveMap.focus(index, {animate: smooth && !reducedMotion()}); return; }
    // Static fallback: on phones the picture is wider than the screen, so slide the chosen pin to the middle.
    const pin = mapStage.querySelector(`.bm-pin[data-branch="${index}"]`);
    if (center && pin && !liveLoading && mapWrap.scrollWidth > mapWrap.clientWidth) {
      const left = mapStage.offsetWidth * parseFloat(pin.style.left) / 100 - mapWrap.clientWidth / 2;
      mapWrap.scrollTo({left: Math.max(0, left), behavior: smooth && !reducedMotion() ? 'smooth' : 'auto'});
    }
  };
  // Branch coordinates come from the JSON-LD business info, so they live in one place.
  const branchPoints = () => {
    const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
    return [...branchMap.querySelectorAll('.bm-item')].map(item => {
      const name = item.querySelector('b').textContent.trim();
      const node = graph.find(n => n.name === 'FixNow ' + name);
      return {name, lngLat: [node.geo.longitude, node.geo.latitude]};
    });
  };
  // Load MapLibre (~240KB br) only on button intent (hover/focus/touch) or click, never on passive scroll.
  let mapModule = null;
  const loadMapModule = () => (mapModule ||= import('./assets/branch-map.js?v=20261015181305').catch(err => { mapModule = null; throw err; }));
  const warmMapModule = () => { if (!navigator.connection?.saveData) loadMapModule().catch(() => {}); };
  const startLiveMap = index => {
    if (liveLoading) return liveLoading;
    const host = document.createElement('div');
    host.className = 'bm-live';
    mapWrap.append(host);
    // Loading state over the map area until the live map has drawn.
    const loading = document.createElement('div');
    loading.className = 'bm-loading';
    loading.setAttribute('aria-hidden', 'true');
    loading.innerHTML = '<span class="bm-loading-pin"></span><span class="bm-loading-text">Cargando mapa…</span>';
    mapWrap.append(loading);
    // The static map scrolls sideways on phones; the live map and loader need it back at the start.
    mapWrap.scrollLeft = 0;
    branchMap.classList.add('is-map-loading');
    const phone = !desktopMedia.matches;
    liveLoading = loadMapModule().then(({mountBranchMap}) => {
      const map = mountBranchMap(host, branchPoints(), {initial: index, bottomPadding: phone ? 30 : 0, onPick: i => pick(i)});
      return map.ready.then(() => {
        liveMap = map;
        branchMap.classList.add('has-live-map');
        branchMap.classList.remove('is-map-loading');
        setTimeout(() => loading.remove(), 500);
        const current = Number(branchMap.querySelector('.bm-item[aria-pressed="true"]')?.dataset.branch || index);
        map.resize();
        // First view: all four branches; picking one then slides to it.
        pick(current, {center: false});
        map.overview();
      });
    }).catch(() => { host.remove(); loading.remove(); branchMap.classList.remove('is-map-loading'); liveLoading = null; });
    return liveLoading;
  };
  branchMap.querySelectorAll('.bm-pin, .bm-item').forEach(el => el.addEventListener('click', () => pick(Number(el.dataset.branch))));
  document.querySelectorAll('[data-open-map]').forEach(button => {
    button.addEventListener('pointerenter', warmMapModule, {once: true, passive: true});
    button.addEventListener('focus', warmMapModule, {once: true});
    button.addEventListener('touchstart', warmMapModule, {once: true, passive: true});
    button.addEventListener('click', event => {
      const overview = branchMap.querySelector('img[data-src]');
      if (overview && !overview.hasAttribute('src')) overview.src = overview.dataset.src;
      branchMap.showModal();
      // Focus the dialog itself (not the close button), so no focus ring shows on open.
      branchMap.focus({preventScroll: true});
      // Start on the branch the visitor was looking at in Sucursales (phones), otherwise the first one.
      const chosen = event.currentTarget.dataset.branch;
      const current = chosen !== undefined ? Number(chosen) : Number(document.querySelector('[data-branch-dot][aria-pressed="true"]')?.dataset.branchDot || 0);
      if (!liveMap) { pick(current, {smooth: false}); startLiveMap(current); }
      else requestAnimationFrame(() => { pick(current, {center: false}); liveMap.resize(); liveMap.overview(); });
    });
  });
  // Fade and lift the dialog out before it actually closes.
  const closeMap = () => {
    if (!branchMap.open || branchMap.classList.contains('is-closing')) return;
    if (reducedMotion()) { branchMap.close(); return; }
    branchMap.classList.add('is-closing');
    setTimeout(() => { branchMap.classList.remove('is-closing'); branchMap.close(); }, 200);
  };
  branchMap.addEventListener('cancel', event => { event.preventDefault(); closeMap(); });
  branchMap.querySelector('[data-close-map]').addEventListener('click', closeMap);
  // Clicking the dimmed backdrop closes it too.
  branchMap.addEventListener('click', event => { if (event.target === branchMap) closeMap(); });
} else {
  document.querySelectorAll('[data-open-map]').forEach(button => { button.hidden = true; });
}

const reviewsPause = document.querySelector('[data-reviews-pause]');
const reviewTrack = document.querySelector('.review-track');
reviewsPause.addEventListener('click', () => {
  const paused = reviewsPause.getAttribute('aria-pressed') !== 'true';
  reviewsPause.setAttribute('aria-pressed', String(paused));
  reviewsPause.textContent = paused ? 'Reanudar reseñas' : 'Pausar reseñas';
  reviewTrack.classList.toggle('is-paused', paused);
});
