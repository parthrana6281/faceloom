/* app.js: the matcher. Photos are read, measured and compared in this tab only. */
{
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/* ---------- scores ---------- */
// distance between two faceprints -> score. 50 sits at 0.5, stricter than the library's usual 0.6 cut-off.
const CURVE = [[0, 100], [.3, 90], [.4, 75], [.5, 50], [.6, 25], [.8, 0]];
const toScore = d => { for (let i = 1; i < CURVE.length; i++) { const [a, s] = CURVE[i - 1], [b, t] = CURVE[i]; if (d <= b) return Math.round(s + (t - s) * (d - a) / (b - a)); } return 0; };
const BANDS = [
  { from: 80, name: 'Strong', to: 100, tip: 'The two faces are very similar. Check the photo yourself before you rely on it.' },
  { from: 65, name: 'Likely', to: 79, tip: 'A good match with some differences. Compare the eyes, nose and jaw yourself.' },
  { from: 50, name: 'Possible', to: 64, tip: 'Some likeness. This is often a relative or a lookalike.' },
  { from: 0, name: 'Different person', to: 49, tip: 'Too little in common to call this a match.' }];
const bandOf = s => BANDS.find(b => s >= b.from);
const dist = (a, b) => { let t = 0; for (let i = 0; i < a.length; i++) t += (a[i] - b[i]) ** 2; return Math.sqrt(t); };

// distance from the face to find: the average over every photo of them, so one odd photo can't decide
const refs = () => [query.faces[query.pick], ...query.more];
const gap = face => { const r = refs(); return r.reduce((t, q) => t + dist(q.print, face.print), 0) / r.length; };
const SAME = .5, MAX_MORE = 9;

/* ---------- state ---------- */
let query = null;          // { faces, pick, name, canvas, more } more = extra photos of the same person
let library = [];          // { name, time, src, key, faces|null, error }
let view = 'matches', shown = [], at = 0, busy = false, halt = false, showPts = true, searched = false;

const say = (t, bad) => { $('say').textContent = t; $('say').classList.toggle('bad', !!bad); };
const progress = f => { $('prog').hidden = f == null; $('prog').firstChild.style.width = (f || 0) * 100 + '%'; };
const setBusy = b => { busy = b; for (const i of ['run', 'demo', 'pickQ', 'moreQ', 'pickL', 'pickF', 'clearL']) if ($(i)) $(i).disabled = b; };

/* ---------- matching engine, loaded on first use ---------- */
const NETS = [['ssdMobilenetv1', 'ssd_mobilenetv1_model', 7489293], ['faceLandmark68Net', 'face_landmark_68_model', 475805], ['faceRecognitionNet', 'face_recognition_model', 8592061]];
let ready; const watching = new Set();
// ui is whichever tool is waiting: it shows the download as it happens
const engine = async (ui = { say, progress }) => { watching.add(ui); try { return await (ready ||= load()); } finally { watching.delete(ui); } };
const load = () => (async () => {
  // works whether the engine files sit in vendor/ and models/ or loose beside index.html
  const script = src => new Promise((ok, no) => { const s = el('script'); s.src = src; s.onload = ok; s.onerror = () => no(Error('engine')); document.head.append(s); });
  if (!window.faceapi) await script('vendor/face-api.js').catch(() => script('face-api.js'));
  // use the graphics chip when there is one, otherwise the ordinary processor: slower, same results
  const { tf } = faceapi, fast = document.createElement('canvas').getContext('webgl');
  if (!fast || !await tf.setBackend('webgl').catch(() => false)) await tf.setBackend('cpu');
  await tf.ready();
  const total = NETS.reduce((a, n) => a + n[2], 0); let got = 0;
  // each network's weights are stored as base64 text in a .json file, so any host will serve them
  const lost = () => { throw Error('engine'); }, grab = async name => { for (const dir of ['models/', '']) { const r = await fetch(dir + name).catch(lost); if (r.ok) return r; } return lost(); };
  for (const [net, file] of NETS) {
    const manifest = await (await grab(`${file}-weights_manifest.json`)).json().catch(lost), rd = (await grab(`${file}.json`)).body.getReader(), parts = [];
    for (;;) { const { done, value } = await rd.read().catch(lost); if (done) break; parts.push(value); got += value.length; for (const ui of watching) { ui.progress(got / total); ui.say(`Getting the matching engine ready, ${(got / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(1)} MB. This happens once.`); } }
    const raw = atob(JSON.parse(await new Blob(parts).text())[0].weights), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    faceapi.nets[net].loadFromWeightMap(faceapi.tf.io.decodeWeights(bytes.buffer, manifest.flatMap(m => m.weights)));
  }
})().catch(e => { ready = null; throw e; });

/* ---------- reading photos ---------- */
async function open(src, max = 2200) {
  if (src instanceof HTMLCanvasElement) return src;
  let bmp;
  try { bmp = await createImageBitmap(src); }
  catch { const u = URL.createObjectURL(src); try { bmp = new Image(); bmp.src = u; await bmp.decode(); } finally { setTimeout(() => URL.revokeObjectURL(u), 4000); } }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight, k = Math.min(1, max / Math.max(w, h));
  const c = el('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.(); return c;
}
function crop(c, box, pts, size = 320) {
  const s = Math.max(box.width, box.height) * 1.65, x = box.x + box.width / 2 - s / 2, y = box.y + box.height / 2 - s * .53, k = size / s;
  const o = el('canvas'); o.width = o.height = size; const g = o.getContext('2d'); g.fillStyle = '#06363b'; g.fillRect(0, 0, size, size);
  g.drawImage(c, -x * k, -y * k, c.width * k, c.height * k);
  return { canvas: o, pts: pts.map(p => [(p.x - x) / s, (p.y - y) / s]) };
}
const seek = v => faceapi.detectAllFaces(v, new faceapi.SsdMobilenetv1Options({ minConfidence: .5, maxResults: 60 })).withFaceLandmarks().withFaceDescriptors();
// copy part of a picture (or a picture with a border) to a new canvas
const cut = (c, x, y, w, h) => { const o = el('canvas'); o.width = Math.round(w); o.height = Math.round(h); const g = o.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, -x, -y); return o; };
// thorough: also search the picture piece by piece, for small faces in tall screenshots
async function readFaces(src, thorough) {
  const c = await open(src), W = c.width, H = c.height, hits = [];
  const keep = (found, dx, dy) => { for (const f of found) {
    const d = f.detection.box, b = { x: d.x + dx, y: d.y + dy, width: d.width, height: d.height }, mx = b.x + b.width / 2, my = b.y + b.height / 2;
    if (b.width <= 22 || hits.some(h => mx > h.b.x && mx < h.b.x + h.b.width && my > h.b.y && my < h.b.y + h.b.height)) continue;
    hits.push({ b, print: f.descriptor, pts: f.landmarks.positions.map(q => ({ x: q.x + dx, y: q.y + dy })) });
  } };
  keep(await seek(c), 0, 0);
  // a face that fills the frame is easy to miss, so look again with a border around the picture
  if (!hits.length) keep(await seek(cut(c, -W / 2, -H / 2, W * 2, H * 2)), -W / 2, -H / 2);
  const slow = faceapi.tf.getBackend() === 'cpu', most = Math.min(W, H, Math.max(W, H) * .6);
  for (const side of thorough ? slow ? [most] : [most, most * .6] : []) {
    if (hits.length) break;
    const spots = n => { const out = []; for (let v = 0; v < n - side - 1; v += side * .6) out.push(v); out.push(n - side); return out; };
    for (const y of spots(H)) for (const x of spots(W)) keep(await seek(cut(c, x, y, side, side)), x, y);
  }
  return hits.sort((p, q) => q.b.width * q.b.height - p.b.width * p.b.height).map(({ b, print, pts }) => ({ print, box: { x: b.x / W, y: b.y / H, w: b.width / W, h: b.height / H }, ...crop(c, b, pts) }));
}

/* ---------- drawing ---------- */
const PATHS = [[0, 16], [17, 21], [22, 26], [27, 30], [31, 35], [36, 41, 1], [42, 47, 1], [48, 59, 1], [60, 67, 1]];
function points(g, pts, x, y, s, upTo = 68, dot = 2.6) {
  g.strokeStyle = '#ffe6d3'; g.lineWidth = dot * .55; g.lineJoin = 'round';
  for (const [a, b, shut] of PATHS) { if (a >= upTo) break; g.beginPath(); for (let i = a; i <= Math.min(b, upTo - 1); i++) g[i === a ? 'moveTo' : 'lineTo'](x + pts[i][0] * s, y + pts[i][1] * s); if (shut && upTo > b) g.closePath(); g.stroke(); }
  g.fillStyle = '#ff5a3a'; for (let i = 0; i < Math.min(upTo, pts.length); i++) { g.beginPath(); g.arc(x + pts[i][0] * s, y + pts[i][1] * s, dot, 0, 7); g.fill(); }
}
const stage = $('stage'); let light = -.8, grow = calm ? 1 : 0, raf = 0;
function drawStage(upTo = 68) {
  if (!query) return Sculpt.threads(stage, { light, grow, n: stage.clientWidth < 460 ? 72 : 96 });
  const dpr = Math.min(2, devicePixelRatio || 1), W = stage.clientWidth, H = stage.clientHeight, g = stage.getContext('2d'), f = query.faces[query.pick];
  stage.width = W * dpr; stage.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const c = query.canvas, fw = f.box.w * c.width, fh = f.box.h * c.height, k = Math.max(Math.min(W / (fw * 1.9), H / (fh * 1.9)), Math.max(W / c.width, H / c.height));
  let x = W / 2 - (f.box.x * c.width + fw / 2) * k, y = H * .48 - (f.box.y * c.height + fh / 2) * k;
  x = Math.min(0, Math.max(W - c.width * k, x)); y = Math.min(0, Math.max(H - c.height * k, y));
  g.drawImage(c, x, y, c.width * k, c.height * k); g.fillStyle = '#06363b55'; g.fillRect(0, 0, W, H);
  // the crop's points are relative to a square around the face; map that square onto the stage
  const s = Math.max(fw, fh) * 1.65, sx = f.box.x * c.width + fw / 2 - s / 2, sy = f.box.y * c.height + fh / 2 - s * .53;
  points(g, f.pts, x + sx * k, y + sy * k, s * k, upTo, Math.max(2.4, Math.min(W, H) / 170));
}
function animate(ms, step) {
  cancelAnimationFrame(raf); if (calm) return step(1); const t0 = performance.now();
  const tick = t => { const f = Math.min(1, Math.max(0, (t - t0) / ms)); step(f); if (f < 1) raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick);
}
const weave = () => animate(1300, f => { grow = 1 - (1 - f) ** 3; drawStage(); });

/* ---------- the face to find ---------- */
function showQuery() {
  const acts = $('qActs'), f = query?.faces[query.pick]; acts.replaceChildren();
  if (query && query.faces.length > 1) query.faces.slice(0, 12).forEach((q, i) => { const b = el('button', 'face'); b.type = 'button'; b.setAttribute('aria-label', `Use face ${i + 1}`); b.setAttribute('aria-pressed', i === query.pick); b.append(copyOf(q.canvas)); b.onclick = () => { query.pick = i; query.more = []; showQuery(); if (searched) results(); }; acts.append(b); });
  const p = el('button', '', query ? 'Change photo' : 'Choose photo'); p.type = 'button'; p.id = 'pickQ'; p.disabled = busy; p.onclick = () => $('fQ').click(); acts.append(p);
  if (!query) return;
  query.more.forEach((m, i) => { const b = el('button', 'face extra'); b.type = 'button'; b.title = `Remove ${m.name}`; b.setAttribute('aria-label', `Remove ${m.name}`); b.append(copyOf(m.canvas)); b.onclick = () => { if (busy) return; query.more.splice(i, 1); showQuery(); if (searched) results(); }; acts.insertBefore(b, p); });
  if (query.more.length < MAX_MORE) { const a = el('button', '', 'Add more of them'); a.type = 'button'; a.id = 'moreQ'; a.disabled = busy; a.onclick = () => $('fM').click(); acts.append(a); }
  $('qSlot').replaceChildren(copyOf(f.canvas));
  $('qNote').textContent = query.faces.length > 1 ? `${query.faces.length} faces in this photo. Pick the one to find.` : `Face found in ${query.name}`;
  if (query.more.length) $('qNote').textContent = `Using ${query.more.length + 1} photos of this person. Click an added one to remove it.`;
  else if (query.faces.length === 1) $('qNote').textContent += '. Two or three more photos of them make scores steadier.';
  stage.setAttribute('aria-label', 'Your photo with 68 points traced on the face'); $('tag').hidden = false; $('tag').textContent = '68 points mapped';
  animate(900, t => drawStage(Math.max(1, Math.round(68 * t))));
}
const copyOf = c => { const o = el('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0); return o; };
const fail = e => { console.warn(e); say(location.protocol === 'file:' ? 'The matching engine can’t load from a double-clicked file. Put the site online or start a local server. The README shows how.' : e.message === 'engine' ? 'The matching engine didn’t download. Check your connection and try again.' : 'That didn’t work in this browser. Try again, or use a recent Chrome, Edge, Safari or Firefox.', true); };

async function setQuery(src, name) {
  setBusy(true); say('Reading the face.');
  try {
    await engine(); progress(null); let canvas, faces;
    try { canvas = await open(src); } catch { say(`${name} couldn’t be opened. Save it as a JPEG or PNG and choose it again.`, true); return false; }
    faces = await readFaces(canvas, true);
    if (!faces.length) { say(`No face found in ${name}. Choose a photo where the face is larger, sharper and turned to the camera.`, true); return false; }
    query = { faces, pick: 0, name, canvas, more: [] }; showQuery(); say(library.length ? '' : 'Now add the photos to look through.');
    if (searched) results(); return true;
  } catch (e) { fail(e); return false; } finally { progress(null); setBusy(false); }
}

// extra photos of the same person; a face that doesn't look like them is refused, not averaged in
async function addMore(files) {
  if (!query || busy) return; setBusy(true); let added = 0; const no = [];
  try {
    await engine(); progress(null);
    for (const f of [...files].slice(0, MAX_MORE - query.more.length)) {
      say(`Reading ${f.name}`); let faces = []; try { faces = await readFaces(f, true); } catch { }
      const best = faces.map(face => ({ face, d: gap(face) })).sort((a, b) => a.d - b.d)[0];
      if (!best || best.d > SAME) { no.push(f.name); continue; }
      if (refs().some(q => dist(q.print, best.face.print) < .02)) continue;
      query.more.push({ ...best.face, name: f.name }); added++;
    }
    showQuery(); if (searched) results();
    say(no.length ? `Left out ${no.join(', ')}. No face there looks enough like the first photo.` : added ? `Added ${plural(added, 'photo')} of this person.` : 'That photo is already in use.', !!no.length);
  } catch (e) { fail(e); } finally { progress(null); setBusy(false); }
}

/* ---------- the photos to look through ---------- */
const isPic = f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name);
function addFiles(files) {
  const pics = [...files].filter(isPic), have = new Set(library.map(i => i.key)); let n = 0;
  if (library.some(i => i.example)) { library = []; have.clear(); }
  for (const f of pics) { const key = (f.webkitRelativePath || f.name) + f.size + f.lastModified; if (have.has(key)) continue; have.add(key); library.push({ name: f.name, time: f.lastModified, src: f, key, faces: null }); n++; }
  libNote(); if (!pics.length && files.length) say('None of those files are pictures.', true); else if (files.length && !n) say('Those photos are already added.'); else if (n) say(query ? `Added ${plural(n, 'photo')}.` : `Added ${plural(n, 'photo')}. Now choose the face to find.`);
}
function libNote() {
  $('lNote').textContent = library.length ? `${plural(library.length, 'photo')} added` : 'Add as many as you like. Group photos are fine.';
  $('clearL').hidden = !library.length; const s = $('lSlot'); s.querySelector('.num')?.remove(); s.querySelector('svg').style.display = library.length ? 'none' : '';
  if (library.length) { const n = el('span', 'num', library.length > 999 ? '999+' : library.length); n.style.cssText = 'font-size:24px;color:var(--apricot)'; s.append(n); }
}
async function scan() {
  const todo = library.filter(i => !i.faces && !i.error); let n = 0; halt = false; $('stop').hidden = false;
  for (const it of todo) {
    if (halt) break;
    say(`Reading photo ${n + 1} of ${todo.length}`); progress(n / todo.length); await new Promise(r => setTimeout(r));
    try { it.faces = await readFaces(it.src); } catch (e) { console.warn(it.name, e); it.error = true; }
    n++;
  }
  $('stop').hidden = true; progress(null); return n < todo.length;
}
async function run() {
  if (busy) return;
  if (!query) return say('Choose a photo of the face to find first.', true);
  if (!library.length) return say('Add the photos to look through first.', true);
  if (!$('ok').checked) { say('Tick the box to confirm these photos are yours to use.', true); return $('ok').focus(); }
  setBusy(true);
  try { await engine(); const cut = await scan(); searched = true; view = 'matches'; results(); say(cut ? 'Stopped early. Results cover the photos read so far.' : ''); $('results').scrollIntoView(); $('rTitle').focus({ preventScroll: true }); }
  catch (e) { fail(e); } finally { progress(null); setBusy(false); }
}

/* ---------- results ---------- */
const allFaces = () => library.flatMap(it => (it.faces || []).map(face => ({ it, face })));
function card(m, i, top) {
  const b = el('button', 'card' + (top ? ' top1' : '')); b.type = 'button'; b.append(copyOf(m.face.canvas));
  if (m.score != null) { b.append(el('div', 'num', m.score)); const t = el('div', 'm'), f = el('i'); f.style.width = m.score + '%'; t.append(f); b.append(t); b.setAttribute('aria-label', `Score ${m.score}, ${m.it.name}. Compare`); b.onclick = () => compare(i); }
  b.append(el('em', '', m.it.name)); return b;
}
function results() {
  $('results').hidden = false; $('vM').setAttribute('aria-pressed', view === 'matches'); $('vP').setAttribute('aria-pressed', view === 'people'); $('bar').hidden = view !== 'matches';
  const read = library.filter(i => i.faces), out = $('list'); out.replaceChildren();
  if (view === 'people') people(out, read); else {
    const min = +$('min').value, by = $('sort').value; $('minO').textContent = min;
    const all = allFaces().map(m => { const d = gap(m.face); return { ...m, d, score: toScore(d) }; });
    const order = { score: (a, b) => a.d - b.d, name: (a, b) => a.it.name.localeCompare(b.it.name, undefined, { numeric: true }), time: (a, b) => b.it.time - a.it.time }[by];
    const kept = all.filter(m => m.score >= min).sort(order); shown = [];
    const groups = by === 'score' ? BANDS.map(b => [b, kept.filter(m => bandOf(m.score) === b)]).filter(g => g[1].length) : kept.length ? [[null, kept]] : [];
    for (const [b, list] of groups) { const s = el('div', 'grp'); if (b) { const h = el('div'); h.append(el('h3', '', b.name), el('span', '', `${b.from} to ${b.to}`)); s.append(h); } const c = el('div', 'cards'); for (const m of list) { shown.push(m); c.append(card(m, shown.length - 1, m.score >= 80)); } s.append(c); out.append(s); }
    const good = all.filter(m => m.score >= 50);
    $('rTitle').textContent = good.length ? `${plural(good.length, 'match', 'matches')} in ${plural(read.length, 'photo')}` : `No match in ${plural(read.length, 'photo')}`;
    $('rSub').textContent = `Compared with ${plural(all.length, 'face')}${query.more.length ? `, using ${query.more.length + 1} photos of the person` : ''}.` + (library.some(i => i.example) ? ' These example faces are computed, not real people.' : '');
    if (!kept.length) out.append(el('p', 'none', all.length ? `Nothing scores ${min} or more. Move the slider left to see weaker likenesses, or try a clearer photo of the face.` : 'No faces were found in these photos. Add photos where faces are larger and sharper.'));
    $('copy').disabled = !kept.length;
  }
  const bad = library.filter(i => i.error || i.faces?.length === 0), sk = $('skipped'); sk.hidden = !bad.length;
  if (bad.length) { sk.firstElementChild.textContent = `${plural(bad.length, 'photo')} skipped`; sk.lastElementChild.replaceChildren(...bad.map(i => el('div', '', `${i.name}: ${i.error ? 'couldn’t be opened' : 'no clear face'}`))); }
}
function people(out, read) {
  const sets = [];
  for (const m of allFaces()) { let best = null, bd = .45; for (const s of sets) { const d = dist(s.mid, m.face.print); if (d < bd) { bd = d; best = s; } } if (best) { best.list.push(m); best.mid = best.mid.map((v, i) => v + (m.face.print[i] - v) / best.list.length); } else sets.push({ mid: Float32Array.from(m.face.print), list: [m] }); }
  sets.sort((a, b) => b.list.length - a.list.length); $('rTitle').textContent = `${plural(sets.length, 'person', 'people')} in ${plural(read.length, 'photo')}`; $('rSub').textContent = 'Faces that look alike are grouped together. One person can land in two groups when the photos differ a lot.';
  sets.forEach((s, n) => { const g = el('div', 'grp person'), h = el('div'), b = el('button', '', 'Find this face'); b.type = 'button'; h.append(el('h3', '', `Person ${n + 1}`), el('span', '', plural(s.list.length, 'photo'))); h.append(b);
    b.onclick = async () => { const m = s.list[0]; query = { faces: [m.face], pick: 0, name: m.it.name, canvas: await open(m.it.src), more: [] }; view = 'matches'; showQuery(); results(); $('results').scrollIntoView(); };
    const c = el('div', 'cards'); s.list.forEach(m => { const k = card(m); k.onclick = () => { shown = s.list.map(q => { const e = gap(q.face); return { ...q, d: e, score: toScore(e) }; }); compare(s.list.indexOf(m)); }; c.append(k); }); g.append(h, c); out.append(g); });
}

/* ---------- side by side ---------- */
let duel = null;           // set by the profile check: { face, label, text(m) }
function compare(i) {
  at = (i + shown.length) % shown.length; const m = shown[at], b = bandOf(m.score), q = duel ? duel.face : query.faces[query.pick];
  for (const [id, f] of [['dA', q], ['dB', m.face]]) { const c = $(id), g = c.getContext('2d'); g.drawImage(f.canvas, 0, 0, c.width, c.height); if (showPts) points(g, f.pts, 0, 0, c.width, 68, 3); }
  $('dL').textContent = duel ? duel.label : 'The face you added'; $('dN').textContent = m.it.name; $('dS').textContent = m.score; $('dV').textContent = b.name + (b.from ? ' match' : ''); $('dT').textContent = `${b.tip} ${query?.more.length ? `Average faceprint distance over ${query.more.length + 1} photos` : 'Faceprint distance'} ${m.d.toFixed(2)}, where 0 is identical.`;
  if (duel) [$('dV').textContent, $('dT').textContent] = duel.text(m);
  $('dPts').textContent = showPts ? 'Hide points' : 'Show points'; $('dPts').setAttribute('aria-pressed', showPts); $('full').hidden = true; $('dFull').textContent = 'Show whole photo'; $('dPrev').disabled = $('dNext').disabled = shown.length < 2;
  if (!$('dlg').open) $('dlg').showModal();
}
$('dFull').onclick = async () => { const f = $('full'); if (!f.hidden) { f.hidden = true; $('dFull').textContent = 'Show whole photo'; return; } const m = shown[at], c = await open(m.it.src), g = f.getContext('2d'), b = m.face.box; f.width = c.width; f.height = c.height; g.drawImage(c, 0, 0); g.strokeStyle = '#ff5a3a'; g.lineWidth = Math.max(3, c.width / 220); g.strokeRect(b.x * c.width, b.y * c.height, b.w * c.width, b.h * c.height); f.hidden = false; $('dFull').textContent = 'Hide whole photo'; f.scrollIntoView({ block: 'nearest' }); };
$('dPrev').onclick = () => compare(at - 1); $('dNext').onclick = () => compare(at + 1); $('dClose').onclick = () => $('dlg').close(); $('dPts').onclick = () => { showPts = !showPts; compare(at); };
$('dlg').onclose = () => { if (duel) { duel = null; shown = []; if (searched) results(); } };
$('dlg').onclick = e => { if (e.target === $('dlg')) $('dlg').close(); }; $('dlg').onkeydown = e => { if (e.key === 'ArrowLeft') compare(at - 1); if (e.key === 'ArrowRight') compare(at + 1); };

/* ---------- controls ---------- */
$('pickQ').onclick = () => $('fQ').click(); $('pickL').onclick = () => $('fL').click(); $('pickF').onclick = () => $('fF').click(); $('run').onclick = run; $('stop').onclick = () => { halt = true; };
$('fQ').onchange = e => { const f = e.target.files[0]; if (f) { if (library.some(i => i.example)) { library = []; libNote(); searched = false; $('results').hidden = true; } setQuery(f, f.name); } e.target.value = ''; };
$('fM').onchange = e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) addMore(l); };
for (const i of ['fL', 'fF']) $(i).onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('clearL').onclick = () => { library = []; searched = false; libNote(); $('results').hidden = true; say('Photos cleared.'); };
$('vM').onclick = () => { view = 'matches'; results(); }; $('vP').onclick = () => { view = 'people'; results(); }; $('min').oninput = $('sort').onchange = results;
$('copy').onclick = async () => { const q = s => /^[=+\-@]/.test(s) ? "'" + s : s, t = ['Score\tBand\tFile\tDistance', ...shown.map(m => [m.score, bandOf(m.score).name, q(m.it.name.replace(/\s+/g, ' ')), m.d.toFixed(3)].join('\t'))].join('\n'); try { await navigator.clipboard.writeText(t); $('copy').textContent = 'Copied'; } catch { $('copy').textContent = 'Copy was blocked'; } setTimeout(() => $('copy').textContent = 'Copy list', 1800); };
const entries = async (en, out) => { if (en.isFile) out.push(await new Promise((a, b) => en.file(a, b))); else { const rd = en.createReader(); for (;;) { const part = await new Promise((a, b) => rd.readEntries(a, b)); if (!part.length) break; for (const p of part) await entries(p, out); } } };
for (const [id, fn] of [['dropQ', async l => l[0] && setQuery(l.find(isPic) || l[0], (l.find(isPic) || l[0]).name)], ['dropL', addFiles]]) { const z = $(id); z.ondragover = e => { e.preventDefault(); z.classList.add('over'); }; z.ondragleave = e => { if (!z.contains(e.relatedTarget)) z.classList.remove('over'); };
  z.ondrop = async e => { e.preventDefault(); z.classList.remove('over'); if (busy) return; const en = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), plain = [...e.dataTransfer.files], out = []; try { for (const n of en) await entries(n, out); } catch { } fn(out.length ? out : plain); }; }
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());

/* ---------- computed example people ---------- */
const CAST = [
  { w: .609, jaw: .307, eye: .328, eyeY: -.14, eyeS: .658, noseL: .189, noseW: .074, noseH: .267, lipW: .211, lipF: .869, mouthY: .458, cheek: .105, brow: .023, browT: 1.752, smile: .784, skin: [240, 200, 174], hair: [150, 84, 44], hairline: -.72, iris: [70, 110, 130], lip: [160, 96, 84], shirt: [60, 90, 110] },
  { w: .654, jaw: .235, eye: .33, eyeY: -.107, eyeS: 1.223, noseL: .289, noseW: .106, noseH: .26, lipW: .137, lipF: 1.061, mouthY: .513, cheek: .117, brow: .034, browT: .77, smile: .458, skin: [112, 72, 52], hair: [26, 20, 18], hairline: -.774, hairLen: .862, iris: [50, 34, 24], lip: [190, 70, 86], shirt: [190, 140, 50] },
  { w: .641, jaw: .26, eye: .258, eyeY: -.166, eyeS: 1.305, noseL: .251, noseW: .143, noseH: .366, lipW: .21, lipF: 1.419, mouthY: .517, cheek: .059, brow: .102, browT: .55, smile: .336, skin: [198, 144, 106], hair: [26, 20, 18], hairline: -.826, hairLen: .56, iris: [50, 34, 24], lip: [190, 70, 86], shirt: [200, 190, 170] },
  { w: .74, jaw: .256, eye: .29, eyeY: -.067, eyeS: 1.449, noseL: .221, noseW: .134, noseH: .22, lipW: .2, lipF: .71, mouthY: .446, cheek: .059, brow: .092, browT: 1.79, smile: .1, skin: [160, 108, 78], hair: [150, 148, 146], hairline: -.828, iris: [50, 34, 24], lip: [160, 96, 84], shirt: [50, 60, 56] }];
const LOOK = [{}, { yaw: .22, light: .5, bg: [170, 150, 120] }, { yaw: -.2, light: -.9, roll: .1, zoom: .88, amb: .5, bg: [70, 90, 80] }, { yaw: .1, light: .9, roll: -.07, amb: .55, bg: [150, 120, 120] }];
function examples() {
  const pic = (p, v, name, day) => ({ name, time: Date.UTC(2026, 5, day), src: Sculpt.portrait(CAST[p], LOOK[v]), key: name, faces: null, example: true });
  const group = el('canvas'); group.width = 780; group.height = 360; const g = group.getContext('2d'); [3, 0, 1].forEach((p, i) => g.drawImage(Sculpt.portrait(CAST[p], { ...LOOK[0], w: 260, h: 360, bg: [150, 140, 120], light: .4 }), i * 260, 0));
  return [pic(0, 1, 'garden-party.jpg', 4), pic(1, 0, 'office-badge.jpg', 9), pic(2, 0, 'graduation.jpg', 12), pic(0, 2, 'lake-weekend.jpg', 15), pic(3, 0, 'retirement.jpg', 16), pic(1, 2, 'book-club.jpg', 18), pic(2, 1, 'train-window.jpg', 21), { name: 'team-lunch.jpg', time: Date.UTC(2026, 5, 23), src: group, key: 'g', faces: null, example: true }, pic(3, 2, 'sunday-walk.jpg', 26)];
}
$('demo').onclick = async () => {
  setBusy(true); say('Making example portraits.'); await new Promise(r => setTimeout(r, 30));
  const q = Sculpt.portrait(CAST[0], { ...LOOK[0], w: 400, h: 480 }); library = examples(); libNote(); searched = false;
  if (await setQuery(q, 'example-face.jpg')) { setBusy(true); try { await scan(); searched = true; view = 'matches'; results(); say('Example finished. Add your own photos to replace it.'); $('results').scrollIntoView(); } catch (e) { fail(e); } finally { setBusy(false); } }
};

/* ---------- how it works pictures ---------- */
// real output of the matcher for the example faces: 68 points, then three faceprints
const REAL = {"box":[0.269,0.284,0.479,0.446],"pts":[[0.247,0.411],[0.255,0.467],[0.271,0.518],[0.285,0.562],[0.307,0.611],[0.339,0.649],[0.377,0.678],[0.427,0.707],[0.5,0.723],[0.572,0.704],[0.617,0.676],[0.653,0.647],[0.685,0.606],[0.708,0.557],[0.722,0.511],[0.734,0.463],[0.741,0.409],[0.28,0.36],[0.309,0.336],[0.348,0.329],[0.388,0.333],[0.421,0.342],[0.565,0.341],[0.598,0.331],[0.635,0.326],[0.675,0.33],[0.704,0.356],[0.495,0.418],[0.496,0.455],[0.496,0.489],[0.496,0.521],[0.457,0.542],[0.474,0.548],[0.497,0.551],[0.519,0.546],[0.537,0.543],[0.331,0.412],[0.353,0.404],[0.388,0.405],[0.42,0.417],[0.392,0.427],[0.356,0.425],[0.567,0.416],[0.597,0.402],[0.632,0.402],[0.655,0.412],[0.631,0.425],[0.595,0.423],[0.407,0.608],[0.439,0.598],[0.476,0.59],[0.496,0.593],[0.514,0.588],[0.553,0.598],[0.585,0.607],[0.554,0.629],[0.526,0.641],[0.496,0.645],[0.469,0.641],[0.438,0.631],[0.413,0.609],[0.469,0.607],[0.496,0.607],[0.522,0.607],[0.577,0.607],[0.523,0.617],[0.497,0.62],[0.47,0.619]],"a":[-0.064,0.115,0.059,-0.03,-0.048,-0.038,0.049,-0.055,0.15,0.032,0.197,-0.103,-0.227,-0.059,-0.061,0.162,-0.173,-0.104,-0.16,-0.092,0.031,0.094,0.031,0.073,-0.104,-0.212,-0.045,-0.123,0.028,-0.131,0.051,0.099,-0.148,-0.034,0.051,0.06,-0.075,-0.079,0.227,0.017,-0.13,0.025,0.048,0.237,0.171,-0.004,0.03,-0.099,0.127,-0.198,-0.013,0.199,0.117,0.122,0.047,-0.119,0.015,0.164,-0.182,0.089,0.037,-0.144,-0.026,-0.085,0.117,0.077,-0.098,-0.184,0.156,-0.177,-0.121,0.143,-0.083,-0.098,-0.276,-0.024,0.354,0.026,-0.161,-0.019,-0.024,-0.072,-0.067,0.136,-0.138,-0.023,-0.089,-0.001,0.196,-0.019,0.003,0.193,-0.001,0.001,-0.006,-0.008,-0.074,-0.003,-0.003,0.007,-0.03,-0.142,-0.03,0.06,-0.138,0.17,-0.052,-0.012,-0.089,-0.031,-0.011,0.062,0.213,-0.215,0.192,0.145,0.009,0.069,-0.006,0.139,-0.065,0.008,-0.15,-0.074,0.03,-0.05,0.019,0.018],"b":[-0.077,0.125,0.092,0.015,-0.063,-0.024,0.014,-0.045,0.135,0.022,0.204,-0.089,-0.231,-0.059,-0.054,0.186,-0.174,-0.079,-0.142,-0.094,0.049,0.116,0.04,0.072,-0.121,-0.262,-0.029,-0.083,0.025,-0.179,0.033,0.092,-0.162,-0.021,0.033,0.076,-0.073,-0.085,0.227,0.064,-0.155,0.052,0.051,0.23,0.171,0.009,0.044,-0.11,0.13,-0.216,-0.011,0.221,0.118,0.103,0.024,-0.119,-0.023,0.138,-0.184,0.067,0.074,-0.108,-0.009,-0.07,0.096,0.095,-0.101,-0.17,0.123,-0.196,-0.104,0.147,-0.061,-0.116,-0.287,-0.023,0.35,0.029,-0.152,-0.048,-0.046,-0.074,-0.066,0.149,-0.123,-0.021,-0.071,0.018,0.195,0.017,0.023,0.216,0.043,0.012,-0.014,0.009,-0.1,-0.024,0.013,-0.0,-0.089,-0.116,-0.007,0.062,-0.154,0.209,-0.056,-0.023,-0.066,-0.005,-0.018,0.046,0.182,-0.218,0.155,0.149,-0.008,0.074,0.007,0.172,-0.081,0.005,-0.134,-0.069,0.006,-0.075,0.019,-0.002],"c":[-0.111,0.031,0.097,0.01,-0.048,-0.062,0.037,-0.104,0.083,-0.062,0.207,-0.039,-0.152,-0.152,-0.004,0.147,-0.163,-0.142,-0.064,-0.13,-0.014,0.029,0.047,0.002,-0.14,-0.276,-0.078,-0.166,0.089,-0.107,0.042,0.039,-0.169,-0.021,0.024,0.057,0.02,-0.032,0.187,-0.012,-0.152,0.038,0.036,0.252,0.14,-0.034,0.035,-0.049,0.062,-0.109,0.001,0.097,0.151,0.041,-0.002,-0.089,-0.012,0.099,-0.201,0.082,0.063,-0.085,-0.058,-0.005,0.191,0.1,-0.145,-0.163,0.14,-0.18,-0.058,0.053,-0.095,-0.05,-0.293,-0.009,0.33,0.025,-0.201,-0.031,-0.1,0.011,-0.025,0.148,-0.126,0.046,-0.062,0.002,0.11,0.026,-0.031,0.147,-0.019,0.015,0.006,0.014,-0.116,-0.056,-0.018,-0.055,-0.018,-0.098,0.042,0.15,-0.155,0.197,-0.052,0.001,-0.007,0.078,0.028,-0.016,0.114,-0.199,0.17,0.194,-0.008,0.088,0.04,0.082,-0.095,0.05,-0.146,-0.042,-0.04,-0.096,0.077,0.019]};
function steps() {
  const fit = id => { const c = $(id), d = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight; c.width = W * d; c.height = H * d; const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return [g, W, H]; };
  const p = steps.p ||= Sculpt.portrait(CAST[0], { w: 500, h: 600, bg: [18, 78, 84] });
  for (const id of ['s1', 's2']) { const [g, W, H] = fit(id); g.drawImage(p, 0, 0, W, H); if (id === 's1') { const [x, y, w, h] = REAL.box; g.strokeStyle = '#ff5a3a'; g.lineWidth = 3; g.strokeRect(x * W, y * H, w * W, h * H); } else { g.fillStyle = '#06363b66'; g.fillRect(0, 0, W, H); const u = REAL.pts.map(q => [q[0], q[1] * H / W]); points(g, u, 0, 0, W, 68, Math.max(1.6, W / 120)); } }
  const tone = v => ['#7a3a22', '#a8603c', '#cf8a5f', '#f0b78f', '#ffe6d3'][Math.max(0, Math.min(4, Math.floor((v + .25) / .1)))];
  const cloth = (g, a, x, y, w, h) => a.forEach((v, i) => { g.fillStyle = tone(v); g.fillRect(x + i * w / 128, y, w / 128 * .72, h); });
  { const [g, W, H] = fit('s3'), m = W * .08; const rows = 4; for (let r = 0; r < rows; r++) for (let i = 0; i < 32; i++) { const v = REAL.a[r * 32 + i], w = (W - 2 * m) / 32, h = (H - 2 * m) / rows, k = Math.min(1, .16 + Math.abs(v) * 3.4); g.fillStyle = tone(v); g.fillRect(m + i * w, m + r * h + (h - 10) * (1 - k) / 2, w * .62, (h - 10) * k); } }
  { const [g, W, H] = fit('s4'), m = W * .08, h = (H - m * 2) * .2, gap = (H - m * 2) * .12; const pair = (a, b, y) => { cloth(g, a, m, y, W - 2 * m, h); for (let i = 0; i < 128; i++) { const d = Math.abs(a[i] - b[i]); if (d > .055) { g.fillStyle = '#ff5a3a'; g.fillRect(m + i * (W - 2 * m) / 128, y + h, (W - 2 * m) / 128 * .72, Math.min(h * .5, d * h * 3)); } } cloth(g, b, m, y + h * 1.18 + h * .32, W - 2 * m, h * .5); }; pair(REAL.a, REAL.b, m + h * .15); pair(REAL.a, REAL.c, H / 2 + h * .12); }
}

/* ---------- start ---------- */
const start = s => {
  if (s?.min) $('min').value = s.min; if (s?.sort) $('sort').value = s.sort; for (const i of s?.signs || []) if ($(i)) { $(i).checked = true; $(i).dispatchEvent(new Event('change', { bubbles: true })); }
  let w = 0; const ro = new ResizeObserver(() => { if (stage.clientWidth === w) return; w = stage.clientWidth; if (grow === 1 || query) drawStage(); }); ro.observe(stage);
  calm ? drawStage() : weave(); let sw = 0; const rs = new ResizeObserver(() => { const n = $('s1').clientWidth; if (n && n !== sw) { sw = n; steps(); } }); rs.observe($('s1'));
  if (!calm && matchMedia('(hover:hover)').matches) { let wait = 0; stage.onpointermove = e => { if (query || grow < 1 || wait) return; const r = stage.getBoundingClientRect(); light = ((e.clientX - r.left) / r.width - .5) * 2.2; wait = requestAnimationFrame(() => { wait = 0; drawStage(); }); }; }
};
window.Faceloom = { $, el, plural, engine, open, readFaces, dist, toScore, copyOf, isPic, entries, CAST, LOOK, versus: (d, list, i) => { duel = d; shown = list; compare(i); } };
start();
}
