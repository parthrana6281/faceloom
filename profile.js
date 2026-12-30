/* profile.js: "Check a suspicious profile". Compares a profile's pictures with each
   other, on this device. It never names or looks up the person in them. */
{
// ---------- the decision, kept free of the page so it can be tested alone ----------
// pics: [{ faces: [{ print }] }]. Every picture gets one status:
// same, unsure, other, none (no clear face), copy (same picture again), broken (couldn't open)
const SAME = .5, OTHER = .6, COPY = .03;
const far = (a, b) => { let t = 0; for (let i = 0; i < a.length; i++) t += (a[i] - b[i]) ** 2; return Math.sqrt(t); };
function judge(pics) {
  const out = pics.map(p => ({ status: p.error ? 'broken' : p.faces?.length ? '' : 'none', face: null, d: null })), live = [];
  pics.forEach((p, i) => { if (out[i].status) return; const twin = live.find(j => pics[j].faces.length === p.faces.length && far(pics[j].faces[0].print, p.faces[0].print) < COPY); if (twin != null) out[i] = { status: 'copy', face: p.faces[0], d: 0, of: twin }; else live.push(i); });
  if (live.length < 2) { for (const i of live) out[i] = { status: 'same', face: pics[i].faces[0], d: 0 }; return { verdict: 'few', out, clear: live.length, main: live }; }
  const nearest = (i, group) => { let best = null; for (const f of pics[i].faces) { const rest = group.filter(g => g.i !== i); if (!rest.length) return { f: group.find(g => g.i === i)?.f || f, d: 0 }; const d = rest.reduce((t, g) => t + far(g.f.print, f.print), 0) / rest.length; if (!best || d < best.d) best = { f, d }; } return best; };
  // start from the face that the most pictures agree on
  let main = null;
  for (const i of live) pics[i].faces.forEach((f, rank) => {
    const group = [{ i, f }]; let sum = 0;
    for (const j of live) if (j !== i) { const n = nearest(j, [{ i, f }]); if (n.d <= SAME) { group.push({ i: j, f: n.f }); sum += n.d; } }
    const mean = group.length > 1 ? sum / (group.length - 1) : 9;
    if (!main || group.length > main.group.length || (group.length === main.group.length && (mean < main.mean - 1e-9 || (mean === 9 && main.mean === 9 && rank < main.rank)))) main = { group, mean, rank };
  });
  // then measure every picture against that group's average, twice, so one odd picture can't steer it
  let group = main.group;
  for (let n = 0; n < 3; n++) { const next = live.map(i => ({ i, ...nearest(i, group) })).filter(m => m.d <= SAME).map(m => ({ i: m.i, f: m.f })); if (next.length < 2) break; group = next; }
  for (const i of live) { const n = nearest(i, group); out[i] = { status: n.d <= SAME ? 'same' : n.d <= OTHER ? 'unsure' : 'other', face: n.f, d: n.d }; }
  const count = s => live.filter(i => out[i].status === s).length;
  const verdict = count('other') ? 'mixed' : count('unsure') ? 'unsure' : 'one';
  const pair = count('same') > 1;
  if (!pair) for (const i of live) if (out[i].status === 'same') out[i].status = verdict === 'unsure' ? 'unsure' : 'other';   // nothing for it to be the same as
  return { verdict, out, clear: live.length, main: group.map(g => g.i), ref: group[0].f, pair };
}
if (typeof module !== 'undefined') module.exports = { judge };
else {

const { $, el, plural, engine, open, readFaces, toScore, copyOf, isPic, entries, CAST, LOOK, versus } = window.Faceloom;
const MAX = 40;
let pics = [], busy = false, last = null, round = 0;       // pics: { name, src, key, url, faces|null, error }
const ui = { say: (t, bad) => { $('sayC').textContent = t; $('sayC').classList.toggle('bad', !!bad); }, progress: f => { $('progC').hidden = f == null; $('progC').firstChild.style.width = (f || 0) * 100 + '%'; } };
const setBusy = b => { busy = b; for (const i of ['pickC', 'clearC', 'runC', 'demoC']) $(i).disabled = b; };

/* ---------- pictures ---------- */
function shelf() {
  for (const n of $('cActs').querySelectorAll('.face')) n.remove();
  pics.forEach(p => { const b = el('button', 'face'), i = el('img'); b.type = 'button'; b.title = b.ariaLabel = `Remove ${p.name}`; i.src = p.url ||= p.src instanceof Blob ? URL.createObjectURL(p.src) : p.src.toDataURL('image/jpeg', .8); i.alt = ''; b.append(i); b.onclick = () => { if (busy) return; drop(p); pics = pics.filter(q => q !== p); stale(); shelf(); }; $('cActs').insertBefore(b, $('pickC')); });
  $('clearC').hidden = !pics.length; $('pickC').textContent = pics.length ? 'Add more' : 'Add pictures';
  $('cNote').textContent = pics.length ? `${plural(pics.length, 'picture')} added. Click one to remove it.` : 'Add two or more. Saved pictures and screenshots both work, and you can paste them too.';
}
const drop = p => { if (p.url?.startsWith('blob:')) URL.revokeObjectURL(p.url); };
const stale = () => { last = null; $('cResult').hidden = true; };
function add(files) {
  if (busy) return; const list = [...files], good = list.filter(isPic); if (!list.length) return;
  if (pics.some(p => p.example)) { pics.forEach(drop); pics = []; }
  const have = new Set(pics.map(p => p.key)); let n = 0, full = false;
  for (const f of good) { const key = f.name + f.size + f.lastModified; if (have.has(key)) continue; if (pics.length >= MAX) { full = true; break; } have.add(key); pics.push({ name: f.name, src: f, key, faces: null }); n++; }
  if (n) stale(); shelf();
  ui.say(!good.length ? 'Those files aren’t pictures.' : full ? `Only the first ${MAX} pictures were added.` : !n ? 'Those pictures are already added.' : pics.length < 2 ? 'Add at least one more picture to compare.' : `${plural(pics.length, 'picture')} ready to check.`, !good.length || full);
}

/* ---------- checking ---------- */
async function check() {
  if (busy) return false; if (pics.length < 2) { ui.say('Add at least two pictures from the profile first.', true); return false; }
  setBusy(true); const mine = ++round;
  try {
    await engine(ui); let n = 0;
    for (const p of pics) { ui.say(`Reading picture ${n + 1} of ${pics.length}`); ui.progress(n++ / pics.length); if (p.faces || p.error) continue; await new Promise(r => setTimeout(r)); let c; try { c = await open(p.src); } catch { p.error = true; continue; } p.faces = await readFaces(c, true); }
    if (mine !== round) return false; last = judge(pics); show(); ui.say(''); $('cResult').scrollIntoView(); $('cTitle').focus({ preventScroll: true }); return true;
  } catch (e) {
    console.warn(e); ui.say(location.protocol === 'file:' ? 'The matching engine can’t load from a double-clicked file. Put the site online or start a local server. The README shows how.' : e.message === 'engine' ? 'The matching engine didn’t download. Check your connection and try again.' : 'That didn’t work in this browser. Try again, or use a recent Chrome, Edge, Safari or Firefox.', true); return false;
  } finally { ui.progress(null); setBusy(false); }
}
const label = (o, v) => v.verdict === 'few' && o.status === 'same' ? 'Clear face' : !v.pair && o.status === 'other' ? 'No match found' : NAMES[o.status];
const NAMES = { same: 'Same person', unsure: 'Hard to call', other: 'Looks different', none: 'No clear face', copy: 'Same picture again', broken: 'Couldn’t be opened' };
function words(v) {
  const n = s => v.out.filter(o => o.status === s).length, o = n('other'), u = n('unsure');
  if (v.verdict === 'few') return ['Not enough clear faces to compare', `${v.clear ? 'Only one picture has' : 'None of these pictures has'} a face clear enough to read. Add at least two different pictures where the face is sharp and turned to the camera.`];
  if (v.verdict === 'one') return ['These pictures look like one person', 'That fits a genuine profile, but it isn’t proof. Scammers often steal a whole set of pictures from one person, so do the three steps below before you trust it.'];
  if (v.verdict === 'unsure') return [v.pair ? 'Most of these match, but not all are clear' : 'These pictures are too close to call', `${v.pair ? plural(u, 'picture') + (u === 1 ? ' sits' : ' sit') : 'The faces sit'} between a match and a different person. Age, lighting, make-up and angle can all do that. Click a picture to compare it yourself.`];
  if (!v.pair) return [v.clear === 2 ? 'These look like two different people' : 'No two of these pictures clearly match', 'Check that each picture is meant to show the person, and not a friend or relative. If they are all meant to be them, treat that as a serious warning.'];
  return ['These pictures don’t all look like the same person', `${plural(o, 'picture')} ${o === 1 ? 'looks' : 'look'} like somebody else. Friends, relatives and very old photos are ordinary reasons. If every picture is meant to be this person, treat it as a serious warning.`];
}
function show() {
  const v = last, box = $('cList'), [t, p] = words(v); $('cResult').hidden = false; $('cTitle').textContent = t; $('cText').textContent = p + (pics.some(q => q.example) ? ' These example pictures are computed, not real people.' : ''); box.replaceChildren();
  const rows = v.out.map((o, i) => ({ ...o, i, it: pics[i], score: o.face && o.status !== 'copy' && v.verdict !== 'few' ? toScore(o.d) : null, face: o.face }));
  const parts = [[v.verdict === 'few' ? 'Ready to compare' : 'Look alike', r => r.status === 'same'], ['Hard to call', r => r.status === 'unsure'], [v.pair ? 'Look like somebody else' : 'Don’t match each other', r => r.status === 'other'], ['Not compared', r => ['none', 'copy', 'broken'].includes(r.status)]];
  for (const [name, test] of parts) {
    const list = rows.filter(test); if (!list.length) continue; const g = el('div', 'grp' + (/else|Don/.test(name) ? ' bad' : '')), h = el('div'), c = el('div', 'cards'); h.append(el('h3', '', name), el('span', '', plural(list.length, 'picture'))); g.append(h, c);
    for (const r of list) { const can = r.score != null && r.face !== v.ref, b = el(can ? 'button' : 'div', 'card'); if (can) { b.type = 'button'; b.ariaLabel = `${r.it.name}: ${label(r, v)}. Compare`; b.onclick = () => { const l = rows.filter(q => q.score != null && q.face !== v.ref); versus({ face: v.ref, label: v.main.length > 1 ? 'A picture from the matching group' : pics[v.main[0]].name, text: m => [label(m, v), `${v.main.length > 1 ? 'The score is an average over the pictures that match each other.' : 'The score compares these two pictures.'} Look at the eyes, nose, ears and jaw yourself.`] }, l, l.indexOf(r)); }; }
      if (r.face) b.append(copyOf(r.face.canvas)); else { const k = el('canvas'); k.width = k.height = 10; b.append(k); if (r.status === 'none') open(r.it.src).then(s => { const e = Math.min(s.width, s.height); k.width = k.height = 320; k.getContext('2d').drawImage(s, (s.width - e) / 2, (s.height - e) / 2, e, e, 0, 0, 320, 320); }).catch(() => { }); }
      b.append(el('div', 'tagline', label(r, v))); if (r.score != null && v.pair) b.append(el('em', '', `Likeness ${r.score} of 100`)); b.append(el('em', '', r.it.name)); c.append(b); }
    box.append(g);
  }
}

/* ---------- warning signs ---------- */
const ticked = () => [...document.querySelectorAll('#signs input:checked')];
function answer() {
  const t = ticked(), stop = t.filter(i => 'stop' in i.dataset).length, a = $('answer'); a.className = 'answer' + (stop ? ' stop' : t.length ? ' slow' : '');
  [$('aT').textContent, $('aP').textContent] = stop ? ['Stop, and don’t send anything', 'This is how scams work, whatever the pictures show. Save the messages, stop replying, then block and report the account. If you’ve already paid, call your bank now.']
    : t.length > 1 ? ['Slow down', `${t.length} of these together is a pattern that scammers follow. Don’t share anything private until you’ve had a live video call and met safely.`]
    : t.length ? ['Worth asking about', 'One of these can have an ordinary reason. Ask a direct question and see whether the answer stays the same later.'] : ['Tick anything that has happened', 'The answer here changes as you go. Nothing you tick is saved or sent.'];
}
$('signs').addEventListener('change', answer); answer();
const copy = async (btn, text, was) => { try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Copy was blocked'; } setTimeout(() => btn.textContent = was, 1800); };
$('copyAsk').onclick = e => copy(e.currentTarget, $('ask').textContent, 'Copy message');
$('copyC').onclick = e => { const t = ticked(); copy(e.currentTarget, [`Profile check, ${new Date().toLocaleDateString()}`, '', last ? `Pictures: ${words(last)[0]}.` : 'Pictures: not checked.', ...(last ? last.out.map((o, i) => `- ${pics[i].name}: ${label(o, last)}`) : []), '', t.length ? 'What happened:' : 'What happened: nothing ticked.', ...t.map(i => '- ' + i.parentNode.textContent.trim()), '', 'A picture check measures likeness only. It is not proof of who someone is.'].join('\n'), 'Copy a summary'); };

/* ---------- controls ---------- */
$('pickC').onclick = () => $('fC').click(); $('fC').onchange = e => { const l = [...e.target.files]; e.target.value = ''; add(l); };
$('clearC').onclick = () => { pics.forEach(drop); pics = []; stale(); shelf(); ui.say('Pictures cleared.'); }; $('runC').onclick = check;
$('demoC').onclick = async () => { if (busy) return; pics.forEach(drop); stale(); ui.say('Making example pictures.'); await new Promise(r => setTimeout(r, 30));
  pics = [[3, 0, 'profile-1.jpg'], [3, 1, 'profile-2.jpg'], [0, 2, 'profile-3.jpg'], [3, 2, 'profile-4.jpg'], [3, 3, 'profile-5.jpg']].map(([p, v, name]) => ({ name, key: name, src: Sculpt.portrait(CAST[p], LOOK[v]), faces: null, example: true })); shelf(); if (await check()) ui.say('Example finished. Add your own pictures to replace it.'); };
const zone = $('dropC'); zone.ondragover = e => { e.preventDefault(); zone.classList.add('over'); }; zone.ondragleave = e => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('over'); };
zone.ondrop = async e => { e.preventDefault(); zone.classList.remove('over'); const en = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), plain = [...e.dataTransfer.files], out = []; try { for (const n of en) await entries(n, out); } catch { } add(out.length ? out : plain); };
addEventListener('paste', e => { if (!document.body.classList.contains('checking')) return; const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); add(f.map((x, i) => new File([x], `pasted-${Date.now() % 1e6}-${i + 1}.${(x.type.split('/')[1] || 'png')}`, { type: x.type }))); } });

/* ---------- the six thread portraits ---------- */
const WARM = ['#0f4a4d', '#7a3a22', '#a8603c', '#cf8a5f', '#f0b78f', '#ffdcc0', '#fff4e8'], COOL = ['#0f4a4d', '#1f6d72', '#2f9195', '#57b6b4', '#93d5cf', '#c9ece6', '#f1fffb'];
const SIX = [[.34, -.8], [.1, .7], [-.3, -.5], [-.12, .9], [.4, .2], [.24, -.8]].map(([yaw, light], i) => ({ yaw, light, tones: i < 5 ? WARM : COOL, face: i < 5 ? {} : { w: .64, jaw: .4, eye: .26, eyeS: 1.4, noseL: .2, noseW: .08, noseH: .24, lipW: .16, lipF: 1.4, mouthY: .44, browT: .6 } }));
const sheet = $('sheet'); sheet.append(...SIX.map(() => el('canvas'))); let wide = 0;
const paint = () => { const w = sheet.clientWidth; if (!w || w === wide) return; wide = w; [...sheet.children].forEach((c, i) => Sculpt.threads(c, { ...SIX[i], n: Math.max(30, Math.round(c.clientWidth / 5.4)) })); };
const eye = new ResizeObserver(paint); eye.observe(sheet);

/* ---------- which page is showing ---------- */
function route() {
  const id = location.hash.slice(1), on = id === 'check-a-profile', was = document.body.classList.contains('checking'); document.body.classList.toggle('checking', on);
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', on && a.hash === '#check-a-profile');
  if (on !== was) { if (on || !id || id === 'top') scrollTo({ top: 0, behavior: 'instant' }); else document.getElementById(id)?.scrollIntoView({ behavior: 'instant' }); }
}
addEventListener('hashchange', route); route();
}
}
