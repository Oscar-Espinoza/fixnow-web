// Photo-textured, limited-angle 3D diagnostic repair assembly.
import {
  ACESFilmicToneMapping,
  CanvasTexture,
  DirectionalLight,
  DoubleSide,
  EquirectangularReflectionMapping,
  Euler,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PMREMGenerator,
  Path,
  SRGBColorSpace,
  Scene,
  Shape,
  ShapeGeometry,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';

const PARTS = ['display', 'battery', 'back', 'port', 'camera', 'board'];
// Cache both download and image decode by resolved URL across mounts.
const resourcePromises = new Map();
function resource(url, texture) {
  const key = String(url);
  if (!resourcePromises.has(key)) resourcePromises.set(key, (async () => {
    const response = await fetch(key); if (!response.ok) throw new Error('Asset unavailable: ' + key);
    const blob = await response.blob();
    if (!texture) return JSON.parse(await blob.text());
    const href = URL.createObjectURL(blob);
    try { return await new TextureLoader().loadAsync(href); } finally { URL.revokeObjectURL(href); }
  })().catch(error => { resourcePromises.delete(key); throw error; }));
  return resourcePromises.get(key);
}
// Completed-file progress is monotonic and independent of compressed Content-Length.
async function loadSet(urls, indices, onProgress = () => {}) {
  const assets = []; let complete = 0; onProgress(0);
  await Promise.all(indices.map(async i => {
    assets[i] = await resource(urls[i], /\.webp(?:\?|$)/.test(String(urls[i])));
    onProgress(++complete / indices.length * .99);
  }));
  return assets;
}
const diagnosticURLs = [
  new URL('./phone-photo-atlas.webp', import.meta.url),
  new URL('./phone-photo-shapes.json', import.meta.url),
  new URL('./phone-repair-atlas.webp', import.meta.url),
  new URL('./phone-repair-shapes.json', import.meta.url),
  new URL('./phone-opening-atlas-v3.webp', import.meta.url),
  new URL('./phone-opening-shapes-v3.json', import.meta.url),
  new URL('./phone-internals-atlas-v2.webp', import.meta.url),
  new URL('./phone-internals-shapes-v2.json', import.meta.url),
  new URL('./phone-diagnostic-front-v2.webp', import.meta.url),
  new URL('./phone-diagnostic-front-shapes-v2.json', import.meta.url),
  new URL('./phone-back-glass-removable-broken-v1.webp', import.meta.url),
  new URL('./phone-back-glass-removable-broken-v1.json', import.meta.url),
  new URL('./phone-back-frame-v1.webp', import.meta.url),
  new URL('./phone-back-frame-v1.json', import.meta.url),
  new URL('./phone-back-glass-removable-new-v1.webp', import.meta.url),
  new URL('./phone-back-glass-removable-new-v1.json', import.meta.url),
  new URL('./phone-diagnostic-front-norearcam-v1.webp', import.meta.url),
  new URL('./phone-diagnostic-front-norearcam-v1.json', import.meta.url),
  new URL('./phone-rear-camera-detached-v1.webp', import.meta.url),
  new URL('./phone-rear-camera-detached-v1.json', import.meta.url),
  new URL('./phone-rear-camera-bracket-v1.webp', import.meta.url),
  new URL('./phone-rear-camera-bracket-v1.json', import.meta.url),
  new URL('./phone-diagnostic-front-nofrontcam-v1.webp', import.meta.url),
  new URL('./phone-diagnostic-front-nofrontcam-v1.json', import.meta.url),
  new URL('./phone-front-camera-inside-v1.webp', import.meta.url),
  new URL('./phone-front-camera-inside-v1.json', import.meta.url),
  new URL('./phone-battery-unit-v2.webp', import.meta.url),
  new URL('./phone-battery-unit-v2.json', import.meta.url),
  new URL('./phone-back-camera-broken-v1.webp', import.meta.url),
  new URL('./phone-back-camera-broken-v1.json', import.meta.url),
  new URL('./phone-back-glass-new-v1.webp', import.meta.url),
  new URL('./phone-back-glass-new-v1.json', import.meta.url),
];
// Load only the 3 atlases shared across front repairs up front; issue-specific textures load on demand.
const commonIndices = [0, 1, 4, 5, 8, 9];
const issueIndices = {
  0: [],
  1: [2, 3, 26, 27],
  2: [10, 11, 12, 13, 14, 15],
  3: [2, 3],
  5: [6, 7],
};
function loadAssets(index = 0, side = 'rear', onProgress) {
  const specific = index === 4
    ? (side === 'front' ? [22, 23, 24, 25] : [16, 17, 18, 19, 20, 21, 28, 29, 30, 31])
    : (issueIndices[index] || []);
  return loadSet(diagnosticURLs, [...commonIndices, ...specific], onProgress);
}
function studioTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#59616d'); g.addColorStop(.5, '#c5bdc1'); g.addColorStop(1, '#24252d'); ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
  for (const x of [75, 305]) { const rg = ctx.createRadialGradient(x, 90, 10, x, 90, 100); rg.addColorStop(0, 'rgba(255,255,255,.8)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = rg; ctx.fillRect(0, 0, 512, 256); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.mapping = EquirectangularReflectionMapping; return t;
}

const REAR_LAYERS = new Set(['backBroken', 'backNew', 'backFrame', 'rearCamBefore', 'rearCamAfter']);

export async function mountPhone3D(visual, {onProgress, probe} = {}) {
  const canvas = probe?.canvas || document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true'); let gl = probe?.gl;
  try { gl ||= canvas.getContext('webgl2'); } catch { return null; } if (!gl) return null;
  let requestedIndex = Number(visual.dataset.selectedIssue ?? 0), requestedSide = visual.dataset.cameraSide ?? 'rear';
  let assets = await loadAssets(requestedIndex, requestedSide, onProgress);
  // Selection may change while the initial graph downloads; mount only its current set.
  while (requestedIndex !== Number(visual.dataset.selectedIssue ?? 0) || requestedSide !== (visual.dataset.cameraSide ?? 'rear')) {
    requestedIndex = Number(visual.dataset.selectedIssue ?? 0); requestedSide = visual.dataset.cameraSide ?? 'rear';
    assets = await loadAssets(requestedIndex, requestedSide, onProgress);
  }
  onProgress?.(1);
  const [atlas, atlasData] = assets;
  let [, , repairAtlas, repairData, openingAtlas, openingData, internalAtlas, internalData, bodyAtlas, bodyData, paneBrokenAtlas, paneBrokenData, backFrameAtlas, backFrameData, paneNewAtlas, paneNewData, noRearAtlas, noRearData, rearCamAtlas, rearCamData, bracketAtlas, bracketData, noFrontAtlas, noFrontData, frontCamAtlas, frontCamData, silverAtlas, silverData, camBrokenAtlas, camBrokenData, rearOuterAtlas, rearOuterData] = assets;
  for (let i = 0; i < assets.length; i += 2) if (assets[i]) { assets[i].colorSpace = SRGBColorSpace; assets[i].anisotropy = 4; }
  const renderer = new WebGLRenderer({canvas, context: gl, alpha: true, antialias: true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4 ? 1.5 : 2));
  renderer.outputColorSpace = SRGBColorSpace; renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = .85;
  const stage = document.createElement('div'); stage.className = 'phone3d-stage'; stage.dataset.scene = 'diagnostic'; stage.append(canvas); visual.prepend(stage);
  const scene = new Scene(), camera = new OrthographicCamera(-3.45, 3.45, 3.8, -3.8, .1, 80); camera.position.z = 18;
  const env = studioTexture(), pmrem = new PMREMGenerator(renderer), target = pmrem.fromEquirectangular(env); scene.environment = target.texture; env.dispose(); pmrem.dispose();
  const key = new DirectionalLight(0xffe7ee, 2); key.position.set(-5, 5, 8); scene.add(key);
  const rim = new DirectionalLight(0xd4dbff, 1.2); rim.position.set(5, 1, -4); scene.add(rim);
  const phone = new Group(); scene.add(phone);
  const layers = {};

  function cacheLayerMaterials(group) {
    const mats = [];
    group.traverse(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.userData.restOpacity === undefined) {
          m.userData.restOpacity = m.opacity;
          m.userData.restTransparent = m.transparent;
        }
        mats.push(m);
      }
    });
    group.userData.materials = mats;
  }

  // Actual silhouettes from atlas alpha, including apertures in the board/chassis.
  function photoPart(name, index, w, h, depth, y = 0, texture = atlas, data = atlasData) {
    if (layers[name]?.userData.shape) return layers[name];
    if (!texture || !data) {
      if (!layers[name]) { const empty = new Group(); empty.name = name; empty.userData.depth = depth; empty.userData.materials = []; phone.add(empty); layers[name] = empty; }
      return layers[name];
    }
    if (layers[name]) phone.remove(layers[name]);
    const source = data.parts[index], rect = source.rect;
    function position(p) { return new Vector2(((p[0] - rect[0]) / rect[2] - .5) * w, (.5 - (p[1] - rect[1]) / rect[3]) * h); }
    const shape = (source.components ?? [source]).map(component => {
      const outline = new Shape(component.outline.map(position));
      for (const points of component.holes) outline.holes.push(new Path(points.map(position)));
      return outline;
    });
    const group = new Group(); group.name = name; group.position.y = y; phone.add(group); layers[name] = group;
    const edgeColor = ({tray: 0x55565a, battery: 0x34373d, port: 0x323338, board: 0x63615d}[name] ?? 0x4d303d);
    const edgeMaterial = new MeshStandardMaterial({color: edgeColor, metalness: name === 'battery' ? .15 : .82, roughness: name === 'battery' ? .6 : .3, emissive: 0x000000});
    const capMaterial = edgeMaterial.clone(); if (name === 'tray') capMaterial.color.set(0x252529);
    const volume = new Mesh(new ExtrudeGeometry(shape, {depth, steps: 1, bevelEnabled: true, bevelSize: .012, bevelThickness: .008, bevelSegments: 2}), [capMaterial, edgeMaterial]); volume.position.z = -depth / 2; group.add(volume);
    const faceGeometry = new ShapeGeometry(shape);
    const p = faceGeometry.attributes.position, uv = faceGeometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (rect[0] + (p.getX(i) / w + .5) * rect[2]) / data.width, 1 - (rect[1] + (.5 - p.getY(i) / h) * rect[3]) / data.height);
    // Photographic lighting is baked into these textures; keep photo faces unlit.
    const material = new MeshBasicMaterial({map: texture, transparent: true, alphaTest: .12, side: DoubleSide, toneMapped: false});
    const front = new Mesh(faceGeometry, material); front.position.z = depth / 2 + .012; group.add(front);
    if (name === 'display') { front.rotation.y = Math.PI; front.position.z = -depth / 2 - .012; }
    group.userData.depth = depth; group.userData.faceLift = .012; group.userData.volume = volume; group.userData.photo = front; group.userData.shape = shape;
    cacheLayerMaterials(group);
    return group;
  }

  function reverseFace(name, texture, data, index, w, h, {ownShape = false, rect = data.parts[index].rect, mirror = false} = {}) {
    const group = layers[name], source = data.parts[index];
    const shape = ownShape ? (source.components ?? [source]).map(component => {
      const position = p => { const u = (p[0] - rect[0]) / rect[2]; return new Vector2((mirror ? .5 - u : u - .5) * w, (.5 - (p[1] - rect[1]) / rect[3]) * h); };
      const outline = new Shape(component.outline.map(position));
      for (const points of component.holes) outline.holes.push(new Path(points.map(position)));
      return outline;
    }) : group.userData.shape;
    const geometry = new ShapeGeometry(shape), p = geometry.attributes.position, uv = geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / w + .5;
      uv.setXY(i, (rect[0] + (mirror ? 1 - u : u) * rect[2]) / data.width, 1 - (rect[1] + (.5 - p.getY(i) / h) * rect[3]) / data.height);
    }
    const mesh = new Mesh(geometry, new MeshBasicMaterial({map: texture, transparent: true, alphaTest: .12, side: DoubleSide, toneMapped: false}));
    group.add(mesh); group.userData.reverse = mesh;
    cacheLayerMaterials(group);
    return mesh;
  }

  // Core front-repair layers built from the 3 common atlases.
  photoPart('display', 0, 3, 6.48, .085);
  photoPart('brokenScreen', 0, 3, 6.48, .085, 0, openingAtlas, openingData);
  const screenRect = openingData.parts[1].rect;
  reverseFace('brokenScreen', openingAtlas, openingData, 1, 3, 6.48, {ownShape: true, mirror: true, rect: [screenRect[0], screenRect[1], openingData.parts[0].rect[2], screenRect[3]]});
  reverseFace('display', openingAtlas, openingData, 1, 3, 6.48, {ownShape: true, mirror: true, rect: [screenRect[0], screenRect[1], openingData.parts[0].rect[2], screenRect[3]]});
  photoPart('innerFront', 0, 3, 6.48, .20, 0, bodyAtlas, bodyData);
  photoPart('tray', 2, 2.64, 5.96, .08, -.06, openingAtlas, openingData);

  function addRepairParts() {
    if (silverAtlas && silverData && !layers.tray.userData.reverse) {
      reverseFace('tray', silverAtlas, silverData, 0, 2.64, 5.96);
    }
    photoPart('board', 2, 2.65, 2.55, .09, 1.65, internalAtlas ?? null, internalData ?? null);
    photoPart('battery', 3, 2.3, 3.85, .16, -.85, repairAtlas ?? null, repairData ?? null);
    photoPart('backFrame', 0, 3, 6.48, .23, 0, backFrameAtlas ?? null, backFrameData ?? null);
    photoPart('backBroken', 0, 3, 6.48, .04, 0, paneBrokenAtlas ?? null, paneBrokenData ?? null);
    photoPart('backNew', 0, 3, 6.48, .04, 0, paneNewAtlas ?? null, paneNewData ?? null);
    photoPart('bodyNoRearCam', 0, 3, 6.48, .20, 0, noRearAtlas ?? null, noRearData ?? null);
    photoPart('bodyNoFrontCam', 0, 3, 6.48, .20, 0, noFrontAtlas ?? null, noFrontData ?? null);
    photoPart('rearCamModule', 0, 3, 6.48, .02, 0, rearCamAtlas ?? null, rearCamData ?? null);
    photoPart('rearCamBracket', 0, 3, 6.48, .02, 0, bracketAtlas ?? null, bracketData ?? null);
    photoPart('frontCamModule', 0, 3, 6.48, .02, 0, frontCamAtlas ?? null, frontCamData ?? null);
    photoPart('rearCamBefore', 0, 3, 6.48, .075, 0, camBrokenAtlas ?? null, camBrokenData ?? null);
    photoPart('rearCamAfter', 0, 3, 6.48, .075, 0, rearOuterAtlas ?? null, rearOuterData ?? null);
    photoPart('port', 2, 2.64, 5.76, .055, -.16, repairAtlas ?? null, repairData ?? null);
    for (const name of ['backBroken', 'backNew', 'rearCamModule', 'rearCamBracket', 'frontCamModule']) {
      if (layers[name].userData.volume) layers[name].userData.volume.visible = false;
    }
  }
  addRepairParts();

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Explicit service/replay clicks opt into one bounded playback, even with reduced motion.
  let replayMotion = visual.dataset.playRequested === 'true';
  const names = Object.keys(layers);
  let selected = Number(visual.dataset.selectedIssue ?? 0), cameraSide = visual.dataset.cameraSide ?? 'rear';
  let visible = false, frame = 0, last = 0, elapsed = 0, clipTime = 0, dragging = false, dragX = 0, dragY = 0, dragYaw = 0, dragPitch = 0;
  let viewYaw = selected === 2 ? .16 : Math.PI;
  let viewRoll = 0, viewScale = 1, viewField = 3.8;
  let stageWidth = 0;
  const clamp = MathUtils.clamp;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const ramp = (t, start, duration) => smooth((t - start) / duration);
  // Lower pane: side edge in model units and resting depth above the frame face.
  const PANE_SIDE = 1.337, PANE_Z = .106, CAM_Z = -.094;

  function emptyPose() {
    const out = {};
    for (const name of names) out[name] = {x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, alpha: 0, thickness: 1, scale: 1};
    out.display.z = -.22; out.brokenScreen.z = -.22; out.rearCamBefore.z = .24; out.rearCamAfter.z = .24;
    out.backBroken.z = PANE_Z; out.backNew.z = PANE_Z; out.backFrame.z = 0;
    Object.assign(out.tray, {y: -.06, z: -.16});
    Object.assign(out.battery, {x: -.08, y: -.9, z: -.05});
    Object.assign(out.board, {y: 1.65, z: -.18});
    Object.assign(out.port, {y: -.16, z: -.24});
    out.rearCamModule.z = CAM_Z; out.frontCamModule.z = CAM_Z; out.rearCamBracket.z = CAM_Z - .006;
    return out;
  }
  function closedPose(index) {
    const out = emptyPose();
    if (index === 2) { out.backFrame.alpha = 1; paneLift(out.backBroken, 0, 0); return out; }
    if (index === 4 && cameraSide === 'rear') { out.display.alpha = 1; out.display.thickness = 3; out.rearCamBefore.alpha = 1; return out; }
    const body = index === 0 ? 'brokenScreen' : 'display'; out[body].alpha = 1; out[body].thickness = 3; return out;
  }
  let currentPose = closedPose(selected), startPose = closedPose(selected);
  function blend(a, b, t) {
    const out = {};
    for (const name of names) {
      out[name] = {};
      for (const key of Object.keys(b[name])) out[name][key] = MathUtils.lerp(a[name][key], b[name][key], t);
    }
    return out;
  }
  function swingScreen(p, open, detach = 0) {
    const angle = -2.22 * open;
    Object.assign(p, {x: 1.5 - 1.5 * Math.cos(angle) + detach * .35, y: open * .025, z: -.22 + 1.5 * Math.sin(angle) - detach * .35, ry: angle, rz: -open * .02, alpha: 1 - detach, thickness: 3 - 2 * open});
  }
  // Scratch objects reused across frames in moveTray.
  const _trayTrans = new Vector3(), _trayRot = new Euler(), _trayAnchor = new Vector3(0, -.06, -.16), _trayVec = new Vector3();
  function moveTray(out, lift, turn = 0) {
    _trayTrans.set(-1.08 * lift, .04 * lift, -1.05 * lift);
    _trayRot.set(-.025 * lift, .12 * lift + turn * Math.PI * .86, -.025 * lift);
    for (const name of ['tray', 'battery']) {
      const p = out[name];
      _trayVec.set(p.x, p.y, p.z).sub(_trayAnchor).applyEuler(_trayRot).add(_trayAnchor).add(_trayTrans);
      Object.assign(p, {x: _trayVec.x, y: _trayVec.y, z: _trayVec.z, rx: _trayRot.x, ry: _trayRot.y, rz: _trayRot.z});
    }
  }
  function paneLift(p, lift, away) {
    const angle = 1.05 * lift;
    Object.assign(p, {x: PANE_SIDE * (1 - Math.cos(angle)) + away * 2.6, y: away * .35, z: PANE_Z + PANE_SIDE * Math.sin(angle) + away * .5, rx: 0, ry: angle, rz: 0, alpha: away < .98 ? 1 : 0, thickness: 1});
  }
  function backGlassReplacement(t) {
    const out = emptyPose();
    const pry = ramp(t, .6, .6), away = ramp(t, 1.2, .65), arrive = ramp(t, 2.3, .65), seat = ramp(t, 2.95, .5);
    out.backFrame.alpha = 1;
    paneLift(out.backBroken, pry, away);
    paneLift(out.backNew, 1 - seat, 1 - arrive); out.backNew.alpha = t >= 2.3 && arrive > .002 ? 1 : 0;
    return {pose: out};
  }
  function partCentre(name) {
    const data = layers[name].userData;
    if (!data.centre) {
      const g = data.photo.geometry; g.computeBoundingBox(); const b = g.boundingBox;
      data.centre = {x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2};
    }
    return data.centre;
  }
  function liftOut(p, lift, away, dir = 1, drift = 1, name) {
    const scale = 1 + .08 * lift * drift, c = name ? partCentre(name) : {x: 0, y: 0};
    Object.assign(p, {z: CAM_Z - .3 * lift, scale, x: c.x * (scale - 1) + dir * .6 * away * drift, y: p.y + c.y * (1 - scale) - .05 * lift * drift - .15 * away * drift, rz: dir * -.04 * away * drift, alpha: 1 - away});
  }
  function openFront(out, t) {
    const open = ramp(t, .3, .6);
    swingScreen(out.display, open, ramp(t, 1.0, .55));
    out.innerFront.alpha = 0;
    return open;
  }
  function rearCameraRepair(t) {
    const out = emptyPose(); openFront(out, t);
    out.bodyNoRearCam.alpha = 1; out.rearCamModule.alpha = 1; out.rearCamBracket.alpha = 1;
    out.tray.alpha = 1;
    const plate = ramp(t, 1.3, .6); moveTray(out, plate); out.tray.alpha = 1 - ramp(plate, .55, .45);
    const screw = ramp(t, 2.0, .4), bracketAway = ramp(t, 2.4, .45);
    liftOut(out.rearCamBracket, screw, bracketAway, 1, 0, 'rearCamBracket');
    const camUp = ramp(t, 2.9, .45), camAway = ramp(t, 3.35, .5), camIn = ramp(t, 3.95, .5), camSeat = ramp(t, 4.45, .45);
    if (t < 3.9) liftOut(out.rearCamModule, camUp, camAway, 1, 1, 'rearCamModule');
    else liftOut(out.rearCamModule, 1 - camSeat, 1 - camIn, -1, 1, 'rearCamModule');
    const bracketBack = ramp(t, 4.95, .4);
    if (t >= 4.9) liftOut(out.rearCamBracket, 1 - bracketBack, 1 - bracketBack, 1, 0, 'rearCamBracket');
    return {pose: out};
  }
  const YAW_FRONT = Math.PI + .12, YAW_REAR = .16, CAM_START = 1.7, CAM_REASSEMBLE = 7.05;
  function rearCameraStory(t) {
    const turnIn = ramp(t, .8, .75), turnOut = ramp(t, CAM_REASSEMBLE + 1.45, .8);
    const inner = rearCameraRepair(Math.max(0, t - CAM_START)); const out = inner.pose;
    if (t < CAM_START) { for (const name of names) out[name].alpha = 0; out.display.alpha = 1; out.display.thickness = 3; Object.assign(out.display, {x: 0, y: 0, z: -.22, ry: 0, rz: 0}); }
    const tt = t - CAM_REASSEMBLE, plateBack = ramp(tt, 0, .55), screenBack = ramp(tt, .5, .45), screenClose = ramp(tt, .9, .5);
    if (tt > 0) {
      out.tray.alpha = 1; Object.assign(out.tray, emptyPose().tray); moveTray(out, 1 - plateBack); out.tray.alpha = plateBack;
      swingScreen(out.display, 1 - screenClose, 1 - screenBack);
      if (screenClose > .98) out.display.thickness = 3;
    }
    const repaired = t > 4.5 + CAM_START;
    out.rearCamBefore.alpha = repaired ? 0 : 1; out.rearCamAfter.alpha = repaired ? 1 : 0;
    const yaw = t < CAM_START ? MathUtils.lerp(YAW_REAR, YAW_FRONT, turnIn) : MathUtils.lerp(YAW_FRONT, YAW_REAR, turnOut);
    return {pose: out, yaw};
  }
  function frontCameraRepair(t) {
    const out = emptyPose(); openFront(out, t);
    out.bodyNoFrontCam.alpha = 1; out.frontCamModule.alpha = 1; out.tray.alpha = 1;
    const up = ramp(t, 1.7, .45), away = ramp(t, 2.15, .5), come = ramp(t, 2.8, .5), seat = ramp(t, 3.3, .45);
    if (t < 2.75) liftOut(out.frontCamModule, up, away, 1, 1, 'frontCamModule');
    else liftOut(out.frontCamModule, 1 - seat, 1 - come, -1, 1, 'frontCamModule');
    return {pose: out};
  }
  function screenReplacement(t) {
    const out = emptyPose(), open = ramp(t, .8, .65), detach = ramp(t, 1.9, .5), fit = ramp(t, 3, .7);
    swingScreen(out.brokenScreen, open, detach);
    out.tray.alpha = 1; out.innerFront.alpha = 1; out.innerFront.z = 0;
    Object.assign(out.display, {x: -1.15 * (1 - fit), y: .08 * (1 - fit), z: -1.1 + fit * .88, ry: .18 * (1 - fit), alpha: ramp(t, 2.5, .3), thickness: 1 + 2 * fit});
    return {pose: out};
  }
  function repairPose(index, t) {
    if (index === 0) return screenReplacement(t);
    if (index === 2) return backGlassReplacement(t);
    if (index === 4) return cameraSide === 'front' ? frontCameraRepair(t) : rearCameraStory(t);
    const out = closedPose(index), open = ramp(t, .3, .65);
    const removesTray = [1, 3, 5].includes(index), trayLift = removesTray ? ramp(t, 1.35, .65) : 0;
    const part = index === 1 ? trayLift : ramp(t, removesTray ? 2.05 : 1.25, .7);
    swingScreen(out.display, open, ramp(t, 1.1, .65));
    out.tray.alpha = 1; out.innerFront.alpha = 1;
    if (removesTray) {
      moveTray(out, trayLift, index === 1 ? ramp(t, 2.05, .7) : 0);
      if (index !== 1) out.tray.alpha = 1 - ramp(trayLift, .55, .45);
    }
    if (index === 5) {
      out.board.alpha = part; out.board.z -= part * .75; out.board.scale = 1 + part * .08;
    } else if (index === 3) {
      out.port.alpha = trayLift; out.port.z -= part * .95; out.port.scale = 1 + part * .14;
    }
    return {pose: out};
  }
  function orientLayer(name, frontSide, thickness) {
    const group = layers[name], data = group.userData;
    if (!data.photo) return;
    group.scale.x = (frontSide ? -1 : 1) * group.scale.y; data.photo.rotation.y = 0; data.photo.position.z = (frontSide ? -1 : 1) * (data.depth / 2 + (data.faceLift ?? .012));
    data.volume.scale.z = thickness;
    data.volume.position.z = frontSide ? -data.depth / 2 + .008 * (thickness - 1) : data.depth / 2 + .008 - thickness * (data.depth + .008);
    if (data.reverse) data.reverse.position.z = (frontSide ? 1 : -1) * (data.depth / 2 + .012);
    if (data.reverse && (name === 'display' || name === 'brokenScreen')) data.reverse.visible = Math.abs(group.rotation.y) > .15;
    if (name === 'tray') { const turned = Math.abs(group.rotation.y) > Math.PI / 2; data.volume.visible = !turned; data.photo.visible = !turned; if (data.reverse) data.reverse.visible = turned; }
  }
  function applyPose(pose) {
    for (const name of names) {
      const g = layers[name], p = pose[name];
      const show = p.alpha > .002;
      g.visible = show;
      if (!show) continue;
      g.position.set(p.x, p.y, p.z); g.rotation.set(p.rx, p.ry, p.rz); g.scale.setScalar(p.scale);
      orientLayer(name, !REAR_LAYERS.has(name), p.thickness);
      for (const m of g.userData.materials) {
        const transparent = p.alpha < .999 || m.userData.restTransparent;
        if (m.transparent !== transparent) { m.transparent = transparent; m.needsUpdate = true; }
        m.opacity = m.userData.restOpacity * p.alpha; m.depthWrite = p.alpha > .98;
      }
    }
  }

  let selectionToken = 0;
  async function select(index, side = 'rear', animate = false) {
    if (visual.classList.contains('phone3d-failed')) return;
    const token = ++selectionToken;
    stage.dataset.loading = 'true'; visual.classList.add('phone3d-loading-next');
    try {
      const next = await loadAssets(index, side, p => { if (token === selectionToken) onProgress?.(p); });
      if (token !== selectionToken || visual.classList.contains('phone3d-failed')) return;
      for (let i = 0; i < next.length; i++) if (next[i]) assets[i] = next[i];
      [, , repairAtlas, repairData, openingAtlas, openingData, internalAtlas, internalData, bodyAtlas, bodyData, paneBrokenAtlas, paneBrokenData, backFrameAtlas, backFrameData, paneNewAtlas, paneNewData, noRearAtlas, noRearData, rearCamAtlas, rearCamData, bracketAtlas, bracketData, noFrontAtlas, noFrontData, frontCamAtlas, frontCamData, silverAtlas, silverData, camBrokenAtlas, camBrokenData, rearOuterAtlas, rearOuterData] = assets;
      for (let i = 0; i < assets.length; i += 2) if (assets[i]) { assets[i].colorSpace = SRGBColorSpace; assets[i].anisotropy = 4; }
      addRepairParts();
      selected = index; cameraSide = side; replayMotion = animate === true;
      startPose = [0, 2, 4].includes(index) ? closedPose(index) : currentPose; clipTime = 0; dragYaw = 0; dragPitch = 0;
      stage.dataset.selectedPart = index === 4 && cameraSide === 'front' ? 'cameraFront' : PARTS[index]; requestDraw();
      stage.dataset.loading = 'false'; visual.classList.remove('phone3d-loading-next'); onProgress?.(1);
    } catch {
      if (token !== selectionToken) return;
      stage.dataset.loading = 'false'; visual.classList.remove('phone3d-loading-next', 'phone3d-ready'); visual.classList.add('phone3d-failed'); stage.hidden = true;
      visual.dispatchEvent(new CustomEvent('phone-selection-error'));
    }
  }

  function setView(v) {
    if (!stageWidth) return;
    const aspect = 1 / 1.1;
    camera.top = v; camera.bottom = -v; camera.left = -v * aspect; camera.right = v * aspect; camera.updateProjectionMatrix();
  }
  function draw(now = 0) {
    frame = 0; if (!visible || document.hidden) return;
    const dt = last ? Math.min((now - last) / 1000, .05) : 0; last = now; elapsed += dt; clipTime += dt;
    const reduceMotion = reduced.matches && !replayMotion;
    const repair = repairPose(selected, reduceMotion ? 10 : clipTime);
    currentPose = reduceMotion ? repair.pose : blend(startPose, repair.pose, smooth(clipTime / .32));
    if (reduceMotion && selected === 0) {
      Object.assign(currentPose.brokenScreen, {x: 1.0, y: 0, z: -.22, ry: 0, rz: 0, alpha: 1, scale: .62, thickness: 3});
      Object.assign(currentPose.display, {x: -1.0, y: 0, z: -.22, ry: 0, rz: 0, alpha: 1, scale: .62, thickness: 3});
      for (const name of names) if (!['brokenScreen', 'display'].includes(name)) currentPose[name].alpha = 0;
    }
    if (reduceMotion && selected === 2) {
      for (const name of names) currentPose[name].alpha = 0;
      Object.assign(currentPose.backBroken, {x: -1.3, y: .5, z: PANE_Z, rx: 0, ry: 0, rz: 0, alpha: 1, scale: .8, thickness: 1});
      Object.assign(currentPose.backNew, {x: 1.3, y: .5, z: PANE_Z, rx: 0, ry: 0, rz: 0, alpha: 1, scale: .8, thickness: 1});
    }
    const rearView = selected === 2;
    const targetYaw = rearView ? .16 : Math.PI + ([1, 3, 4, 5].includes(selected) ? .12 : 0);
    const targetRoll = selected === 3 ? -Math.PI / 2 : rearView ? .012 : -.012;
    const targetScale = [0, 2].includes(selected) ? 1 : selected === 3 ? .82 : .9;
    const targetField = selected === 3 ? 3.45 : selected === 4 ? 3.4 : 3.8;
    if (!dragging) viewYaw = repair.yaw !== undefined ? repair.yaw : reduceMotion ? targetYaw : MathUtils.damp(viewYaw, targetYaw, 7, dt);
    viewRoll = reduceMotion ? targetRoll : MathUtils.damp(viewRoll, targetRoll, 6, dt);
    viewScale = reduceMotion ? targetScale : MathUtils.damp(viewScale, targetScale, 6, dt);
    viewField = reduceMotion ? targetField : MathUtils.damp(viewField, targetField, 6, dt);
    phone.scale.setScalar(viewScale); phone.position.y = 0;
    phone.rotation.set((selected === 3 ? -.16 : -.065) + dragPitch, viewYaw + dragYaw + (reduceMotion || dragging ? 0 : Math.sin(elapsed * .7) * .035), viewRoll);
    setView(viewField);
    applyPose(currentPose);
    renderer.render(scene, camera);
    if (reduced.matches && replayMotion && clipTime >= (selected === 4 && cameraSide === 'rear' ? 10.5 : 4.3)) replayMotion = false;
    if (!reduceMotion) frame = requestAnimationFrame(draw);
  }
  function requestDraw() { if (visible && !frame) frame = requestAnimationFrame(draw); }
  function resize() {
    const w = stage.clientWidth; if (!w) return;
    stageWidth = w;
    setView(viewField); renderer.setSize(w, w * 1.1); requestDraw();
  }
  new ResizeObserver(resize).observe(stage);
  new IntersectionObserver(entries => { visible = entries[0].isIntersecting; if (visible) { last = 0; requestDraw(); } else { cancelAnimationFrame(frame); frame = 0; } }, {threshold: .05}).observe(stage);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else { last = 0; requestDraw(); } });
  reduced.addEventListener('change', () => { replayMotion = false; requestDraw(); });
  visual.addEventListener('phone-selection', e => select(e.detail.index, e.detail.cameraSide, e.detail.animate));
  canvas.addEventListener('pointerdown', e => { dragging = true; dragX = e.clientX; dragY = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!dragging) return; dragYaw = clamp(dragYaw + (e.clientX - dragX) * .005, -.35, .35); dragPitch = clamp(dragPitch + (e.clientY - dragY) * .003, -.18, .18); dragX = e.clientX; dragY = e.clientY; requestDraw(); });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { dragging = false; requestDraw(); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); visible = false; cancelAnimationFrame(frame); visual.classList.remove('phone3d-ready', 'phone3d-loading-next'); visual.classList.add('phone3d-failed'); stage.hidden = true; visual.closest('#diagnostico')?.querySelector('[data-repair-replay]')?.setAttribute('hidden', ''); });
  resize(); applyPose(currentPose); phone.rotation.set(-.065, viewYaw, 0); renderer.render(scene, camera);
  stage.dataset.ready = 'true'; stage.dataset.selectedPart = selected === 4 && cameraSide === 'front' ? 'cameraFront' : PARTS[selected]; visual.classList.add('phone3d-ready');
  return {stage};
}
