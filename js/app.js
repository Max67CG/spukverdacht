// Spukverdacht – App (Nutzer, Übersicht, Spiel). Alles bleibt lokal auf dem Gerät.
import { FIGURES, OBJECTS, DIFFS, USER_COLORS, rankFor, SCENES } from './data.js';
import { geo, roomInfo, clueText, clueCells, clueExplain, nextHint, personName } from './logic.js';
import { figureSVG, objectSVG, icon, GHOST } from './art.js';

const app = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DIFF = Object.fromEntries(DIFFS.map((d) => [d.id, d]));
const fmtTime = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const nf = new Intl.NumberFormat('de-DE');

// ---------- Speicher ----------
// Die Schlüssel heißen aus alten Zeiten noch "murdoku.*". Nicht umbenennen, sonst ist der Fortschritt auf den Geräten weg.
const META_KEY = 'murdoku.v1';
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn(e); } };
let meta = load(META_KEY, null);
if (!meta) {
  meta = { users: [], current: null };
  save(META_KEY, meta);
}
const saveMeta = () => save(META_KEY, meta);
const DEFAULT_SETTINGS = { limit: true, autoclean: true, highlight: true, timer: true };
function userData(id) {
  const d = load('murdoku.u.' + id, {});
  d.solved ??= {}; d.games ??= {}; d.started ??= {}; d.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
  return d;
}
let U = null, UD = null; // aktueller Nutzer + Daten
const saveUD = () => { if (U) save('murdoku.u.' + U.id, UD); };
const solvedCount = (ud) => Object.keys(ud.solved).length;

// ---------- Fälle laden ----------
const cache = {};
async function loadSet(name) {
  if (!cache[name]) cache[name] = fetch(`data/${name}.json`).then((r) => r.json());
  return cache[name];
}
const caseKey = (diff, idx) => `${diff}-${idx}`;

// Fall des Tages: Mo leicht, Di–Mi mittel, Do–Fr schwer, Sa–So Experte
const EPOCH = Date.UTC(2026, 0, 5); // ein Montag
const DAILY_PLAN = [['leicht', 0, 1], ['mittel', 0, 2], ['mittel', 1, 2], ['schwer', 0, 2], ['schwer', 1, 2], ['experte', 0, 2], ['experte', 1, 2]];
function dateStr(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dailyInfo(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 86400000);
  const dow = ((days % 7) + 7) % 7;
  const week = Math.floor(days / 7);
  const [diff, slot, per] = DAILY_PLAN[dow];
  return { diff, n: week * per + slot };
}
async function dailyCase(ds) {
  const { diff, n } = dailyInfo(ds);
  const list = await loadSet('daily-' + diff);
  return { puz: list[((n % list.length) + list.length) % list.length], diff };
}
const todayStr = () => dateStr(new Date());
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
function streak(ud) {
  let s = 0;
  const d = new Date();
  if (!ud.solved['daily-' + dateStr(d)]) d.setDate(d.getDate() - 1);
  while (ud.solved['daily-' + dateStr(d)]) { s++; d.setDate(d.getDate() - 1); }
  return s;
}

// ---------- Kleinkram ----------
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
function initials(name) { const n = name.trim(); return (n[0] || '?').toUpperCase() + (n[1] || '').toLowerCase(); }
function avatar(u, cls = '') { return `<div class="avatar ${cls}" style="--c:${u.color};background:${u.color}">${esc(initials(u.name))}</div>`; }
function greeting() { const h = new Date().getHours(); return h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend'; }

function openModal(html, onClick) {
  modalRoot.innerHTML = `<div class="modal" data-backdrop="1">${html}</div>`;
  const m = modalRoot.firstElementChild;
  m.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (b) onClick?.(b.dataset.m, b, e);
    else if (e.target === m && m.dataset.backdrop) { /* außen tippen schließt nicht – verhindert Fehltipps */ }
  });
  return m;
}
const closeModal = () => { modalRoot.innerHTML = ''; };

// ---------- Navigation ----------
let screen = 'users';
let view = { casesDiff: 'leicht', editUsers: false, month: null };
function go(s) { screen = s; document.getElementById('toast').classList.remove('show'); document.querySelectorAll('.confetti').forEach((x) => x.remove()); if (s !== 'game') stopTimer(); render(); window.scrollTo(0, 0); }
function render() {
  if (screen === 'users') return renderUsers();
  if (!U) { screen = 'users'; return renderUsers(); }
  if (screen === 'home') return renderHome();
  if (screen === 'cases') return renderCases();
  if (screen === 'daily') return renderDaily();
  if (screen === 'stats') return renderStats();
  if (screen === 'game') return renderGame();
}
function tabs(active) {
  const T = [['home', 'Start'], ['cases', 'Fälle'], ['daily', 'Fall des Tages'], ['stats', 'Statistik']];
  return `<nav class="tabs" aria-label="Hauptmenü">${T.map(([k, l]) => `<button data-act="tab" data-arg="${k}" class="${k === active ? 'on' : ''}">${l}</button>`).join('')}</nav>`;
}
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, arg = el.dataset.arg;
  ACTIONS[act]?.(arg, el, e);
});

// ---------- Nutzerauswahl ----------
function renderUsers() {
  const cards = meta.users.map((u) => {
    const ud = userData(u.id), n = solvedCount(ud);
    return `<button class="ucard" data-act="${view.editUsers ? 'noop' : 'pickUser'}" data-arg="${u.id}" style="--c:${u.color}">
      ${view.editUsers ? `<span class="del" data-act="delUser" data-arg="${u.id}" aria-label="${esc(u.name)} löschen">${icon('trash', 20)}</span>` : ''}
      ${avatar(u)}
      <div class="uname">${esc(u.name)}</div>
      <div class="rank">${rankFor(n)}</div>
      <div class="badge">${icon('flame', 16)} ${n} ${n === 1 ? 'Fall' : 'Fälle'}</div>
    </button>`;
  }).join('');
  app.innerHTML = `<div class="screen users">
    <svg class="sky" aria-hidden="true" viewBox="0 0 1194 834" preserveAspectRatio="xMidYMid slice">
      <circle cx="1040" cy="120" r="64" fill="#FFD166" opacity="0.9"/><circle cx="1068" cy="104" r="58" fill="#1E1633"/>
      <g fill="#F5EEDC" opacity="0.5"><circle cx="120" cy="90" r="2"/><circle cx="260" cy="160" r="1.5"/><circle cx="900" cy="60" r="2"/><circle cx="980" cy="230" r="1.5"/><circle cx="60" cy="300" r="1.5"/><circle cx="1130" cy="320" r="2"/><circle cx="420" cy="50" r="1.5"/><circle cx="700" cy="120" r="1.5"/></g>
      <path d="M170 210 q14 -14 28 0 q8 -10 16 0 q8 -10 16 0 q14 -14 28 0 q-20 -2 -30 10 q-6 -6 -14 0 q-10 -12 -30 -10 z" fill="#0F0A1E"/>
      <path d="M880 300 q10 -10 20 0 q6 -7 12 0 q6 -7 12 0 q10 -10 20 0 q-14 -1 -22 7 q-4 -4 -10 0 q-8 -8 -22 -7 z" fill="#0F0A1E"/>
      <path d="M0 834 L0 720 Q80 690 160 716 Q260 680 340 712 Q460 676 600 708 Q740 672 860 706 Q980 676 1080 704 Q1140 690 1194 700 L1194 834 Z" fill="#150F26"/>
    </svg>
    <div class="logo creep">Spukverdacht</div>
    <h1>Wer löst heute den Fall?</h1>
    <p class="sub">${view.editUsers ? 'Tippe auf das rote Symbol, um jemanden zu löschen.' : meta.users.length ? 'Tippe auf deinen Namen, um weiterzuspielen.' : 'Leg dich zuerst als Detektivin an.'}</p>
    <div class="ugrid">${cards}
      ${view.editUsers ? '' : `<button class="ucard new" data-act="newUser"><div class="plusring">${icon('plus', 44)}</div><div class="uname">Neue Detektivin</div><div class="rank">Nutzer erstellen</div></button>`}
    </div>
    <div class="foot">
      ${meta.users.length || view.editUsers ? `<button class="linkbtn" data-act="toggleEditUsers">${view.editUsers ? 'Fertig' : 'Nutzer verwalten'}</button>` : ''}
      <div>Dein Fortschritt bleibt auf diesem iPad gespeichert.</div>
    </div>
  </div>`;
}

function newUserDialog() {
  let color = USER_COLORS.find((c) => !meta.users.some((u) => u.color === c)) || USER_COLORS[0];
  const draw = () => `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="nu-h">
    <h2 id="nu-h">Neue Detektivin</h2>
    <label class="field">Name<input id="nu-name" maxlength="14" autocomplete="off" placeholder="z. B. Emma"></label>
    <div class="field">Farbe<div class="swatches">${USER_COLORS.map((c) => `<button data-m="color" data-c="${c}" class="${c === color ? 'on' : ''}" style="background:${c}" aria-label="Farbe ${c}"></button>`).join('')}</div></div>
    <div class="actions"><button class="pill" data-m="cancel">Abbrechen</button><button class="pill primary" data-m="ok">Erstellen</button></div>
  </div>`;
  const m = openModal(draw(), (a, b) => {
    if (a === 'color') { color = b.dataset.c; m.querySelectorAll('.swatches button').forEach((x) => x.classList.toggle('on', x === b)); }
    if (a === 'cancel') closeModal();
    if (a === 'ok') {
      const name = m.querySelector('#nu-name').value.trim();
      if (!name) { toast('Bitte einen Namen eingeben.'); return; }
      if (meta.users.some((u) => u.name.toLowerCase() === name.toLowerCase())) { toast('Diesen Namen gibt es schon.'); return; }
      const u = { id: 'u' + Date.now().toString(36), name, color };
      meta.users.push(u); saveMeta(); closeModal(); render();
    }
  });
  setTimeout(() => m.querySelector('#nu-name').focus(), 50);
}

// ---------- Start ----------
async function nextCaseIndex(diff) {
  const list = await loadSet(diff);
  for (let i = 0; i < list.length; i++) if (!UD.solved[caseKey(diff, i)]) return i;
  return Math.floor(Math.random() * list.length);
}
async function renderHome() {
  const counts = {};
  await Promise.all(DIFFS.map(async (d) => { counts[d.id] = (await loadSet(d.id)).length; }));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const n = solvedCount(UD);
  const td = todayStr(), di = dailyInfo(td);
  const daily = await dailyCase(td);
  const now = new Date();
  const solvedToday = !!UD.solved['daily-' + td];
  const last = UD.last && UD.games[UD.last] ? UD.last : null;
  let resumeHTML = '';
  if (last) {
    const g = UD.games[last];
    resumeHTML = `<div class="resume"><div class="ico">${icon('clock', 26)}</div>
      <div class="txt"><div class="kicker" style="color:var(--muted)">Weiterspielen</div><b>${esc(g.label || '')}</b></div>
      <div class="muted" style="font-weight:700">${fmtTime(g.time || 0)} · Fehler ${g.mistakes || 0}/3</div>
      <button class="roundbtn" style="background:var(--mint);color:var(--bg)" data-act="resume" aria-label="Weiterspielen">${icon('play', 18)}</button></div>`;
  }
  const levelCards = DIFFS.map((d) => {
    const done = Object.keys(UD.solved).filter((k) => k.startsWith(d.id + '-')).length;
    const size = { leicht: '5×5 – 6×6', mittel: '6×6 – 7×7', schwer: '7×7 – 8×8', experte: '8×8 – 9×9' }[d.id];
    return `<button class="lvcard" data-act="newCase" data-arg="${d.id}" style="--c:${d.color}">
      <div class="t"><span class="chip">${size}</span><span class="playdot">${icon('play', 20)}</span></div>
      <div class="name">${d.name}</div><div class="desc">${d.desc}</div>
      <div class="prog"><span>${done} gelöst</span><span class="muted">von ${nf.format(counts[d.id])}</span></div>
      <div class="bar"><div style="width:${Math.min(100, (done / counts[d.id]) * 100)}%"></div></div>
    </button>`;
  }).join('');
  app.innerHTML = `<div class="screen">
    <header class="top">
      <div class="who">${avatar(U)}<div><h1>${greeting()}, ${esc(U.name)}!</h1><div class="muted" style="font-weight:700">${rankFor(n)} · ${n} ${n === 1 ? 'Fall' : 'Fälle'} gelöst</div></div></div>
      <div class="right"><div class="brand creep">Spukverdacht</div>
        <button class="roundbtn" data-act="help" aria-label="Spielregeln">${icon('help')}</button>
        <button class="pill" data-act="switchUser">${icon('swap', 20)} Nutzer wechseln</button></div>
    </header>
    <div class="scroll"><main class="home">
      <section class="main">
        <div class="rowhead"><h2>Neuer Fall</h2><button class="linkbtn" data-act="tab" data-arg="cases">Alle ${nf.format(total)} Fälle ansehen</button></div>
        <div class="levels">${levelCards}</div>
        ${resumeHTML}
      </section>
      <aside>
        <div class="daily-card">${GHOST}
          <span class="tag">FALL DES TAGES</span>
          <div class="muted" style="color:var(--soft);font-weight:700">${WDAYS[now.getDay()]}, ${now.getDate()}. ${MONTHS[now.getMonth()]}</div>
          <h2>${esc(daily.puz.t)}</h2>
          <div style="font-weight:800;color:var(--soft)">${DIFF[di.diff].name} · ${daily.puz.n}×${daily.puz.n} · ${daily.puz.p.length} Verdächtige</div>
          <div style="display:flex;align-items:center;gap:8px;color:var(--ink)"><span style="color:#FF9F5A">${icon('flame', 24)}</span><b>${streak(UD)} ${streak(UD) === 1 ? 'Tag' : 'Tage'} in Folge</b></div>
          <button class="pill primary go" data-act="playDaily" data-arg="${td}">${solvedToday ? icon('check', 20) + ' Gelöst! Nochmal ansehen' : icon('play', 18) + ' Jetzt lösen'}</button>
        </div>
        <div class="minicard"><div class="kicker">Deine Bilanz</div>
          <div style="display:flex;justify-content:space-between;font-weight:800"><span class="muted">Gelöst</span><span>${n}</span></div>
          <div style="display:flex;justify-content:space-between;font-weight:800"><span class="muted">Rang</span><span>${rankFor(n)}</span></div>
        </div>
      </aside>
    </main></div>
    ${tabs('home')}
  </div>`;
}

// ---------- Fälle ----------
async function renderCases() {
  const d = view.casesDiff;
  const list = await loadSet(d);
  const done = Object.keys(UD.solved).filter((k) => k.startsWith(d + '-')).length;
  const counts = {};
  await Promise.all(DIFFS.map(async (x) => { counts[x.id] = (await loadSet(x.id)).length; }));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const cells = list.map((_, i) => {
    const k = caseKey(d, i), s = UD.solved[k], open = UD.games[k];
    return `<button class="case ${s ? 'solved' : open ? 'open' : ''}" data-act="openCase" data-arg="${i}" aria-label="Fall ${i + 1}${s ? ', gelöst' : open ? ', angefangen' : ''}"><b>${i + 1}</b><small>${s ? fmtTime(s.t) : open ? 'läuft' : ''}</small></button>`;
  }).join('');
  app.innerHTML = `<div class="screen">
    <div class="scroll">
      <div class="pagehead"><div><h1 class="creep">Alle Fälle</h1><div class="muted" style="margin-top:6px;font-weight:700">${nf.format(total)} Fälle, jeder mit genau einer Lösung</div></div>
        <button class="pill" style="background:#C9A2FF;border-color:#C9A2FF;color:var(--bg);font-weight:900" data-act="randomCase">${icon('dice')} Zufälliger Fall</button></div>
      <div class="pagehead" style="padding-top:16px">
        <div class="chips" role="group" aria-label="Schwierigkeit">${DIFFS.map((x) => `<button data-act="casesDiff" data-arg="${x.id}" class="${x.id === d ? 'on' : ''}">${x.name} <span style="opacity:.75;font-weight:700">${counts[x.id]}</span></button>`).join('')}</div>
        <div class="legend"><span><i style="background:var(--mint)"></i>gelöst</span><span><i style="border:2px solid var(--moon)"></i>angefangen</span><span><i style="background:var(--card);border:2px solid var(--line)"></i>neu</span></div>
      </div>
      <div style="padding:16px 40px 10px;font-size:18px;font-weight:900">${DIFF[d].name} · ${done} von ${list.length} gelöst</div>
      <div class="casegrid">${cells}</div>
    </div>
    ${tabs('cases')}
  </div>`;
}

// ---------- Fall des Tages ----------
async function renderDaily() {
  const now = new Date();
  const m = view.month || { y: now.getFullYear(), m: now.getMonth() };
  view.month = m;
  const first = new Date(m.y, m.m, 1);
  const daysIn = new Date(m.y, m.m + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const td = todayStr();
  let solvedMonth = 0;
  const days = [];
  for (let i = 0; i < lead; i++) days.push('<span class="day blank"></span>');
  for (let d = 1; d <= daysIn; d++) {
    const ds = dateStr(new Date(m.y, m.m, d));
    const s = UD.solved['daily-' + ds];
    if (s) solvedMonth++;
    const future = ds > td;
    const info = dailyInfo(ds);
    days.push(`<button class="day ${s ? 'solved' : ''} ${ds === td ? 'today' : ''} ${future ? 'future' : ''}" ${future ? 'disabled' : ''} data-act="playDaily" data-arg="${ds}" aria-label="${d}. ${MONTHS[m.m]}${s ? ', gelöst' : ''}">${d}<i>${DIFF[info.diff].name}</i></button>`);
  }
  const todayCase = await dailyCase(td);
  const st = streak(UD);
  app.innerHTML = `<div class="screen"><div class="scroll">
    <div class="pagehead"><div><h1 class="creep">Fall des Tages</h1><div class="muted" style="margin-top:6px;font-weight:700">Jeden Tag ein neuer Fall. Montag leicht, am Wochenende für Profis.</div></div></div>
    <div class="dailywrap">
      <div class="cal">
        <div class="mhead"><button class="roundbtn" data-act="month" data-arg="-1" aria-label="Voriger Monat">${icon('back')}</button>
          <h2>${MONTHS[m.m]} ${m.y}</h2>
          <button class="roundbtn" data-act="month" data-arg="1" aria-label="Nächster Monat" style="transform:scaleX(-1)">${icon('back')}</button></div>
        <div class="grid">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((x) => `<div class="dow">${x}</div>`).join('')}${days.join('')}</div>
      </div>
      <div style="width:320px;max-width:100%;display:flex;flex-direction:column;gap:16px">
        <div class="daily-card" style="min-height:260px">${GHOST}<span class="tag">HEUTE</span>
          <h2>${esc(todayCase.puz.t)}</h2>
          <div style="font-weight:800;color:var(--soft)">${DIFF[todayCase.diff].name} · ${todayCase.puz.n}×${todayCase.puz.n}</div>
          <button class="pill primary go" data-act="playDaily" data-arg="${td}">${UD.solved['daily-' + td] ? icon('check', 20) + ' Gelöst' : icon('play', 18) + ' Jetzt lösen'}</button></div>
        <div class="minicard"><div class="kicker">Serie</div><div style="display:flex;align-items:center;gap:10px;font-size:22px;font-weight:900"><span style="color:#FF9F5A">${icon('flame', 28)}</span>${st} ${st === 1 ? 'Tag' : 'Tage'} in Folge</div></div>
        <div class="minicard"><div class="kicker">Diesen Monat</div><div style="display:flex;align-items:center;gap:10px;font-size:22px;font-weight:900"><span style="color:var(--moon)">${icon('trophy', 28)}</span>${solvedMonth} von ${daysIn} Tagen</div>
          <div class="muted" style="font-weight:700">${solvedMonth === daysIn ? 'Monatstrophäe gewonnen!' : 'Löse alle Tage für die Monatstrophäe.'}</div></div>
      </div>
    </div>
  </div>${tabs('daily')}</div>`;
}

// ---------- Statistik ----------
function renderStats() {
  const cards = DIFFS.map((d) => {
    const started = Object.keys(UD.started).filter((k) => k.startsWith(d.id + '-')).length;
    const sol = Object.entries(UD.solved).filter(([k]) => k.startsWith(d.id + '-')).map(([, v]) => v);
    const perfect = sol.filter((v) => !v.m).length;
    const best = sol.length ? Math.min(...sol.map((v) => v.t)) : null;
    const avg = sol.length ? sol.reduce((a, v) => a + v.t, 0) / sol.length : null;
    return `<div class="stat" style="--c:${d.color}"><h3>${d.name}</h3><dl>
      <dt>Gespielt</dt><dd>${Math.max(started, sol.length)}</dd><dt>Gelöst</dt><dd>${sol.length}</dd>
      <dt>Ohne Fehler</dt><dd>${perfect}</dd><dt>Bestzeit</dt><dd>${best !== null ? fmtTime(best) : '–'}</dd><dt>Durchschnitt</dt><dd>${avg !== null ? fmtTime(avg) : '–'}</dd></dl></div>`;
  }).join('');
  const dailySolved = Object.keys(UD.solved).filter((k) => k.startsWith('daily-')).length;
  const ranking = meta.users.map((u) => ({ u, n: solvedCount(userData(u.id)) })).sort((a, b) => b.n - a.n);
  app.innerHTML = `<div class="screen"><div class="scroll">
    <div class="pagehead"><div><h1 class="creep">Statistik</h1><div class="muted" style="margin-top:6px;font-weight:700">${esc(U.name)} · ${rankFor(solvedCount(UD))}</div></div>
      <button class="pill" data-act="settings">${icon('gear', 20)} Einstellungen</button></div>
    <div class="statgrid">${cards}
      <div class="stat" style="--c:#C9A2FF"><h3>Fall des Tages</h3><dl><dt>Gelöst</dt><dd>${dailySolved}</dd><dt>Serie</dt><dd>${streak(UD)}</dd></dl></div>
    </div>
    <div class="board-list"><div class="kicker">Rangliste auf diesem iPad</div>
      <ol>${ranking.map((r, i) => `<li><span class="pos">${i + 1}</span>${avatar(r.u)}<span>${esc(r.u.name)}</span><span class="muted" style="font-size:15px">${rankFor(r.n)}</span><span class="n">${r.n} ${r.n === 1 ? 'Fall' : 'Fälle'}</span></li>`).join('')}</ol>
      <p class="muted" style="margin:14px 0 0;font-weight:700;font-size:14px">Eine gemeinsame Rangliste über alle iPads kann später dazukommen.</p>
    </div>
  </div>${tabs('stats')}</div>`;
}

function settingsDialog(after) {
  const S = UD.settings;
  const rows = [
    ['limit', 'Fehlergrenze', 'Nach 3 Fehlern ist der Fall verloren.'],
    ['autoclean', 'Automatisch aufräumen', 'Gesetzte Person: Zeile und Spalte werden gekreuzt, Notizen entfernt.'],
    ['highlight', 'Hervorhebungen', 'Zeile und Spalte des gewählten Feldes leuchten.'],
    ['timer', 'Uhr anzeigen', 'Die Zeit läuft trotzdem mit.'],
  ];
  const draw = () => `<div class="dialog" role="dialog" aria-modal="true"><h2>Einstellungen</h2>
    ${rows.map(([k, t, s]) => `<button class="toggle ${S[k] ? 'on' : ''}" data-m="t" data-k="${k}" role="switch" aria-checked="${S[k]}"><span>${t}<small>${s}</small></span><span class="switch"></span></button>`).join('')}
    <div class="actions"><button class="pill primary" data-m="close">Fertig</button></div></div>`;
  const m = openModal(draw(), (a, b) => {
    if (a === 't') { S[b.dataset.k] = !S[b.dataset.k]; saveUD(); m.innerHTML = draw(); }
    if (a === 'close') { closeModal(); after?.(); render(); }
  });
}

function helpDialog(after) {
  const walk = 'sebtn'.split(''), block = 'TPFWRUK'.split('');
  const tile = (c, b) => `<div><span class="sq ${b ? 'blocked' : ''}">${objectSVG(c, 42)}</span>${OBJECTS[c].name}</div>`;
  openModal(`<div class="dialog wide" role="dialog" aria-modal="true"><h2 class="creep">So geht's</h2>
    <ol class="rules">
      <li>Setze alle Verdächtigen auf den Grundriss. In jeder <b>Reihe</b> und jeder <b>Spalte</b> steht genau eine Person.</li>
      <li>Die <b>Hinweise</b> rechts verraten, wo die Personen waren. Jeder Fall hat genau eine Lösung, Raten ist nie nötig.</li>
      <li>Auf <b>gelben</b> Möbeln darf jemand stehen, sitzen oder liegen. <b>Gestreifte</b> Felder sind blockiert.</li>
      <li>Über das <b>Opfer</b> gibt es keinen Hinweis. Wo es lag, findest du erst am Ende heraus: auf dem letzten freien Feld.</li>
      <li>Wenn alle stehen: Der Täter ist die einzige Person, die <b>allein mit dem Opfer</b> in einem Raum war.</li>
      <li>Tippe einen <b>Hinweis</b> an: Dann leuchten die passenden Felder und du siehst, was genau gemeint ist. <b>Neben</b> heißt direkt darüber, darunter, links oder rechts im selben Raum, schräg zählt nicht. <b>Ganz links</b> heißt in der linken Spalte.</li>
      <li>Mit <b>Probieren</b> kannst du wie mit Bleistift Personen zur Probe hinstellen und Felder anstreichen. Das wird nie geprüft und zählt nie als Fehler. „Probe weg“ radiert alles wieder aus.</li>
      <li>Der <b>Tipp</b> verrät keine Lösung, sondern zeigt dir, worauf du achten solltest.</li>
      <li>Tippe ein Feld an und dann eine Person. Mit <b>Notizen</b> merkst du dir, wer wo sein könnte, mit dem <b>Kreuz</b> markierst du Felder, wo niemand ist.</li>
      <li>Jede falsch gesetzte Person kostet einen Fehler. Nach <b>3 Fehlern</b> ist der Fall verloren.</li>
    </ol>
    <div class="kicker">Begehbar</div><div class="legend-objs">${walk.map((c) => tile(c, false)).join('')}</div>
    <div class="kicker">Blockiert</div><div class="legend-objs">${block.map((c) => tile(c, true)).join('')}</div>
    <div class="actions"><button class="pill primary" data-m="ok">Los geht's</button></div></div>`, (a) => { if (a === 'ok') { closeModal(); after?.(); } });
}

// ---------- Spiel ----------
let G = null; // laufendes Spiel
let timerId = null;
function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }
function startTimer() {
  stopTimer();
  timerId = setInterval(() => {
    if (!G || G.paused || G.over || document.hidden || modalRoot.innerHTML) return;
    G.time += 1;
    const t = document.getElementById('timer');
    if (t) t.textContent = UD.settings.timer ? fmtTime(G.time) : '';
    if (G.time % 5 === 0) persist();
  }, 1000);
}

async function openGame(key, puz, label, diff, daily, idx = 0) {
  const saved = UD.games[key];
  G = {
    key, puz, label, diff, daily, idx,
    placed: {}, notes: {}, crosses: {}, trial: {}, tcross: {}, mistakes: 0, hints: 0, time: 0, second: false,
    sel: -1, armed: -1, mode: 'place', undo: [], flash: null, clueHL: -1, over: false, paused: false,
  };
  if (saved && !UD.solved[key]) Object.assign(G, { placed: saved.placed || {}, notes: saved.notes || {}, crosses: saved.crosses || {}, trial: saved.trial || {}, tcross: saved.tcross || {}, mistakes: saved.mistakes || 0, hints: saved.hints || 0, hintSeen: saved.hintSeen || [], time: saved.time || 0, second: !!saved.second });
  geo(puz);
  UD.started[key] = 1;
  if (!UD.solved[key]) { UD.last = key; persist(); } else saveUD();
  screen = 'game';
  render();
  startTimer();
  if (!UD.seenHelp) { UD.seenHelp = true; saveUD(); helpDialog(); }
  if (UD.solved[key]) showSolvedView();
}
function persist() {
  if (!G || G.over) return;
  UD.games[G.key] = { placed: G.placed, notes: G.notes, crosses: G.crosses, trial: G.trial, tcross: G.tcross, mistakes: G.mistakes, hints: G.hints, hintSeen: G.hintSeen || [], time: G.time, second: G.second, label: G.label };
  saveUD();
}
function snapshot() {
  G.undo.push(JSON.stringify({ placed: G.placed, notes: G.notes, crosses: G.crosses, trial: G.trial, tcross: G.tcross }));
  if (G.undo.length > 300) G.undo.shift();
}

function caseLabel(diff, idx, puz, daily) {
  return daily ? `Fall des Tages · ${daily.split('-').reverse().join('.')} · ${puz.t}` : `${DIFF[diff].name} · Fall ${idx + 1} · ${puz.t}`;
}

function boardCellSize(n) {
  // Erste Schätzung; fitBoard() misst danach den echten Platz
  const w = window.innerWidth, h = window.innerHeight;
  const portrait = h > w;
  const availW = portrait ? w - 32 : w - 360 - 40;
  const availH = portrait ? h * 0.58 : h - 300;
  return Math.max(28, Math.floor(Math.min(availW, availH) / n));
}
function fitBoard() {
  const board = document.getElementById('board');
  const area = board && board.closest('.playarea');
  if (!area || !G) return;
  const n = G.puz.n;
  const cs = getComputedStyle(area);
  const padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const padH = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const gap = parseFloat(cs.rowGap) || 12;
  let others = 0;
  for (const el of area.children) if (el !== board) others += el.offsetHeight;
  const portrait = window.matchMedia('(max-aspect-ratio: 1/1)').matches;
  const availH = (portrait ? window.innerHeight * 0.6 : area.clientHeight - padV - others - gap * (area.children.length - 1)) - 8;
  const availW = area.clientWidth - padH - 8;
  const cell = Math.max(26, Math.floor(Math.min(availW, availH) / n));
  board.style.setProperty('--cell', cell + 'px');
}

function renderGame() {
  const P = G.puz, g = geo(P), n = P.n;
  const S = UD.settings;
  const cell = boardCellSize(n);
  const selRow = G.sel >= 0 ? Math.floor(G.sel / n) : -1, selCol = G.sel >= 0 ? G.sel % n : -1;
  const hlCells = G.clueHL >= 0 ? new Set(clueCells(P, P.c[G.clueHL])) : G.hint && G.hint.cells.length ? new Set(G.hint.cells) : null;
  const placedAt = {}; for (const [p, c] of Object.entries(G.placed)) placedAt[c] = Number(p);
  const labelDone = new Set();
  const tints = ['#3B3570', '#5A2F63', '#2D4F66', '#2F5A48', '#5E4130', '#6A3350', '#3D5A2E', '#4A3F7A', '#30566B', '#5C4A22', '#2B5555', '#55305A'];
  const cells = [];
  for (let i = 0; i < g.N; i++) {
    const r = Math.floor(i / n), c = i % n, rm = g.room[i];
    const cls = ['cell'];
    if (r > 0) cls.push(g.room[i - n] !== rm ? 'bt' : 'tt');
    if (c > 0) cls.push(g.room[i - 1] !== rm ? 'bl' : 'tl');
    if (!g.walk[i]) cls.push('blocked');
    if (i === G.sel) cls.push('sel');
    else if (S.highlight && G.sel >= 0 && (r === selRow || c === selCol)) cls.push('line');
    if (hlCells && hlCells.has(i)) cls.push('cluehl');
    if (G.armed >= 0 && G.notes[i]?.includes(G.armed)) cls.push('focus');
    let inner = '<span class="hlay"></span>';
    if (!labelDone.has(rm)) { labelDone.add(rm); inner += `<span class="rlabel">${esc(roomInfo(P, rm).name)}</span>`; }
    const o = g.obj[i];
    const person = placedAt[i] !== undefined ? placedAt[i] : (G.flash && G.flash.cell === i ? G.flash.p : -1);
    const notes = G.notes[i] || [];
    const trialP = person < 0 ? Object.keys(G.trial).map(Number).find((p) => G.trial[p] === i) : undefined;
    if (G.tcross[i] && person < 0) inner += `<span class="tx">${icon('cross', Math.round(cell * 0.5))}</span>`;
    if (person < 0 && trialP !== undefined) {
      if (o) inner += `<span class="ob small" style="opacity:.55">${objectSVG(o, Math.round(cell * 0.3))}</span>`;
      inner += `<span class="person trial">${figureSVG(P.p[trialP], Math.round(cell * 0.72))}</span>`;
    } else if (person >= 0) {
      if (o) inner += `<span class="ob small">${objectSVG(o, Math.round(cell * 0.32))}</span>`;
      inner += `<span class="person ${G.flash && G.flash.cell === i ? 'wrong' : ''}">${figureSVG(P.p[person], Math.round(cell * 0.72))}</span>`;
    } else if (notes.length) {
      if (o) inner += `<span class="ob small" style="opacity:.55">${objectSVG(o, Math.round(cell * 0.3))}</span>`;
      inner += `<span class="notes">${notes.slice().sort((a, b) => a - b).map((p) => `<span style="color:${FIGURES[P.p[p]].color}">${FIGURES[P.p[p]].short[0]}</span>`).join('')}</span>`;
    } else if (G.crosses[i] && g.walk[i]) {
      if (o) inner += `<span class="ob small" style="opacity:.55">${objectSVG(o, Math.round(cell * 0.3))}</span>`;
      inner += `<span class="x">${icon('cross', Math.round(cell * 0.36))}</span>`;
    } else if (o) {
      inner += `<span class="ob">${objectSVG(o, Math.round(cell * 0.68))}</span>`;
    }
    const aria = `Reihe ${r + 1}, Spalte ${c + 1}, ${roomInfo(P, rm).name}${o ? ', ' + OBJECTS[o].name : ''}${!g.walk[i] ? ' (blockiert)' : ''}${person >= 0 ? ', ' + personName(P, person) : ''}`;
    cells.push(`<div class="${cls.join(' ')}" data-cell="${i}" role="button" aria-label="${esc(aria)}" style="background-color:${tints[rm % tints.length]}">${inner}</div>`);
  }
  // Info zum gewählten Feld
  let info = '&nbsp;';
  if (G.sel >= 0) {
    const o = g.obj[G.sel];
    info = `${esc(roomInfo(P, g.room[G.sel]).name)}${o ? ' · ' + OBJECTS[o].name + (OBJECTS[o].walk ? ' (begehbar)' : ' (blockiert, hier kann niemand sein)') : ' · freier Boden'}`;
  } else if (G.mode === 'trial') info = G.armed >= 0 ? `Probieren: ${esc(personName(P, G.armed))} zur Probe setzen. Wird nicht geprüft.` : 'Probieren: Person wählen oder Felder anstreichen. Zählt nie als Fehler.';
  else if (G.armed >= 0) info = `${esc(personName(P, G.armed))} gewählt: tippe auf ein Feld.`;
  const people = P.p.map((id, p) => {
    const f = FIGURES[id];
    const used = G.placed[p] !== undefined;
    return `<button class="pbtn ${used ? 'used' : ''} ${G.armed === p ? 'armed' : ''} ${p === P.v ? 'victim' : ''}" data-act="person" data-arg="${p}" aria-label="${esc(f.name)}${p === P.v ? ' (Opfer)' : ''}${used ? ', gesetzt' : ''}">
      <span class="ring">${figureSVG(id, 50)}</span><span>${esc(f.short)} <em style="color:${f.color}">${f.short[0]}</em></span></button>`;
  }).join('');
  const tool = (act, ic, label, on, dis) => `<button class="tool ${on ? 'on' : ''}" data-act="${act}" ${dis ? 'disabled' : ''}>${icon(ic, 24)}${label}</button>`;
  const hintsLeft = 3 - G.hints;
  const allPlaced = Object.keys(G.placed).length === P.p.length;
  const clues = P.c.map((cl, idx) => {
    const ps = [cl[0], ['above', 'left', 'rows', 'diag', 'same', 'nsame', 'with'].includes(cl[1]) ? cl[2] : -1].filter((x) => x >= 0);
    const done = ps.length ? ps.every((p) => G.placed[p] !== undefined) : allPlaced;
    const face = cl[0] >= 0 ? figureSVG(P.p[cl[0]], 36) : `<span class="gen">${icon('search', 18)}</span>`;
    const hl = G.clueHL === idx || (G.hint && G.hint.p >= 0 && !G.hint.cells.length && cl[0] === G.hint.p);
    return `<li class="${done ? 'done' : ''}"><button class="${hl ? 'hl' : ''}" data-act="clue" data-arg="${idx}">${face}<span class="txt">${esc(clueText(P, cl))}${G.clueHL === idx ? `<small class="explain">${esc(clueExplain(P, cl))}</small>` : ''}</span>${done ? `<span style="color:var(--mint)">${icon('check', 20)}</span>` : ''}</button></li>`;
  }).join('');
  const skulls = [0, 1, 2].map((k) => k < G.mistakes
    ? `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24"><path d="M12 2a8 8 0 0 0-8 8c0 3 1.5 5 3 6v3h10v-3c1.5-1 3-3 3-6a8 8 0 0 0-8-8z" fill="#FF6B6B"/><circle cx="9" cy="10.5" r="2" fill="#1E1633"/><circle cx="15" cy="10.5" r="2" fill="#1E1633"/></svg>`
    : `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#6B5A99" stroke-width="1.8"><path d="M12 2a8 8 0 0 0-8 8c0 3 1.5 5 3 6v3h10v-3c1.5-1 3-3 3-6a8 8 0 0 0-8-8z"/><circle cx="9" cy="10.5" r="1.6"/><circle cx="15" cy="10.5" r="1.6"/></svg>`).join('');
  const left = P.p.length - Object.keys(G.placed).length;
  const sub = G.daily ? `Fall des Tages · ${DIFF[G.diff].name} · ${n}×${n}` : `${DIFF[G.diff].name} · Fall ${G.idx + 1} · ${n}×${n}`;
  app.innerHTML = `<div class="game">
    <header class="ghead">
      <div class="l"><button class="roundbtn" data-act="leaveGame" aria-label="Zurück">${icon('back')}</button>
        <div><h1>${esc(P.t)}</h1><div class="sub">${sub}</div></div></div>
      <div class="r">
        <div class="skulls" aria-label="Fehler ${G.mistakes} von 3"><b>Fehler ${G.mistakes}/3</b>${UD.settings.limit ? skulls : ''}</div>
        <div class="timer" id="timer">${S.timer ? fmtTime(G.time) : ''}</div>
        <button class="roundbtn" data-act="help" aria-label="Spielregeln">${icon('help')}</button>
        <button class="roundbtn" data-act="pause" aria-label="Pause">${icon('pause', 20)}</button>
      </div>
    </header>
    <div class="gbody">
      <section class="playarea">
        <div class="board" id="board" style="--n:${n};--cell:${cell}px">${cells.join('')}</div>
        <div class="cellinfo">${info}</div>
        <div class="people">${people}</div>
        <div class="tools">
          ${tool('undo', 'undo', 'Rückgängig', false, !G.undo.length)}
          ${G.mode === 'trial' ? tool('clearTrial', 'trash', 'Probe weg', false, !Object.keys(G.trial).length && !Object.keys(G.tcross).length) : tool('erase', 'erase', 'Radierer', false, false)}
          ${tool('notes', 'pencil', G.mode === 'notes' ? 'Notizen an' : 'Notizen', G.mode === 'notes')}
          ${tool('crossmode', 'cross', 'Kreuz', G.mode === 'cross')}
          ${tool('trialmode', 'flask', G.mode === 'trial' ? 'Probieren an' : 'Probieren', G.mode === 'trial')}
          ${tool('hint', 'bulb', `Tipp (${hintsLeft})`, false, hintsLeft <= 0 || allPlaced)}
        </div>
      </section>
      <aside class="side">
        ${G.hint ? `<div class="hintbox">${icon('bulb', 22)}<div><div class="kicker">Tipp</div>${esc(G.hint.text)}</div></div>` : ''}
        <div class="story"><div class="kicker">Der Fall</div><p>${esc(P.st)}</p>
          <div class="victim">${figureSVG(P.p[P.v], 40)}<span><b>Opfer: ${esc(personName(P, P.v))}</b></span></div></div>
        <h2>Hinweise</h2>
        <ul class="clues">${clues}</ul>
        <div class="accuse">
          <button class="pill ${allPlaced ? 'primary' : 'ghost'}" data-act="accuse" ${allPlaced ? '' : 'disabled'}>${icon('search', 22)} Täter benennen</button>
          <div class="note">${allPlaced ? 'Wer war allein mit dem Opfer?' : `Noch ${left} ${left === 1 ? 'Person' : 'Personen'} platzieren`}</div>
        </div>
      </aside>
    </div>
  </div>`;
  fitBoard();
}

// Feld-Tipp (eigener Listener, damit Tippen auf dem Brett schnell reagiert)
app.addEventListener('click', (e) => {
  const c = e.target.closest('[data-cell]');
  if (!c || !G || screen !== 'game' || G.over) return;
  tapCell(Number(c.dataset.cell));
});

function tapCell(i) {
  const g = geo(G.puz);
  G.clueHL = -1; G.hint = null;
  const occupied = Object.values(G.placed).includes(i);
  if (G.mode === 'trial') {
    if (occupied || !g.walk[i]) return renderGame();
    snapshot();
    if (G.armed >= 0) {
      if (G.trial[G.armed] === i) delete G.trial[G.armed]; else G.trial[G.armed] = i;
      delete G.tcross[i];
    } else {
      const tp = Object.keys(G.trial).find((p) => G.trial[p] === i);
      if (tp !== undefined) delete G.trial[tp];
      else if (G.tcross[i]) delete G.tcross[i]; else G.tcross[i] = 1;
    }
    persist(); return renderGame();
  }
  if (G.mode === 'cross') {
    if (occupied || !g.walk[i]) { G.sel = i; return renderGame(); }
    snapshot();
    if (G.crosses[i]) delete G.crosses[i]; else { G.crosses[i] = 1; delete G.notes[i]; }
    G.sel = i; persist(); return renderGame();
  }
  if (G.armed >= 0 && !occupied) {
    if (G.mode === 'notes') { toggleNote(i, G.armed); G.sel = i; return renderGame(); }
    placePerson(G.armed, i);
    return;
  }
  G.sel = G.sel === i ? -1 : i;
  renderGame();
}

function toggleNote(i, p) {
  const g = geo(G.puz);
  if (!g.walk[i]) { toast('Hier kann niemand sein: das Feld ist blockiert.'); return; }
  snapshot();
  const a = G.notes[i] ? G.notes[i].slice() : [];
  const k = a.indexOf(p);
  if (k >= 0) a.splice(k, 1); else a.push(p);
  if (a.length) { G.notes[i] = a; delete G.crosses[i]; } else delete G.notes[i];
  persist();
}

function placePerson(p, i) {
  const P = G.puz, g = geo(P);
  if (G.placed[p] !== undefined) { toast(`${personName(P, p)} steht schon richtig.`); return; }
  if (!g.walk[i]) { toast('Hier kann niemand sein: das Feld ist blockiert.'); return; }
  if (P.s[p] === i) {
    snapshot();
    G.placed[p] = i;
    delete G.notes[i]; delete G.crosses[i]; delete G.trial[p]; delete G.tcross[i];
    for (const q of Object.keys(G.trial)) if (G.trial[q] === i) delete G.trial[q];
    if (UD.settings.autoclean) autoClean(p, i);
    G.armed = -1; G.sel = -1;
    persist(); renderGame();
    if (Object.keys(G.placed).length === P.p.length) setTimeout(() => toast('Alle stehen! Wer ist der Täter?'), 300);
  } else {
    G.mistakes++;
    G.flash = { cell: i, p };
    renderGame();
    toast(`Falsch! ${personName(P, p)} war nicht hier.`);
    persist();
    setTimeout(() => { G.flash = null; if (screen === 'game') renderGame(); checkLost(); }, 700);
  }
}
function autoClean(p, i) {
  const n = G.puz.n, r = Math.floor(i / n), c = i % n;
  for (const k of Object.keys(G.notes)) {
    const a = G.notes[k].filter((x) => x !== p);
    if (a.length) G.notes[k] = a; else delete G.notes[k];
  }
  const occupied = new Set(Object.values(G.placed));
  for (let k = 0; k < n; k++) {
    for (const j of [r * n + k, k * n + c]) {
      if (j === i || occupied.has(j) || !geo(G.puz).walk[j]) continue;
      G.crosses[j] = 1; delete G.notes[j];
    }
  }
}
function checkLost() {
  if (!UD.settings.limit || G.mistakes < 3 || G.over) return;
  G.over = true;
  const P = G.puz;
  const m = openModal(`<div class="dialog" role="dialog" aria-modal="true">
    <h2 class="creep">Entwischt!</h2>
    <p>Drei Fehler, und der Täter ist im Nebel verschwunden. Aber so leicht gibst du nicht auf, oder?</p>
    <div class="actions">
      <button class="pill" data-m="leave">Zur Übersicht</button>
      <button class="pill" data-m="restart">Neu starten</button>
      ${G.second ? '' : '<button class="pill primary" data-m="second">Zweite Chance</button>'}
    </div></div>`, (a) => {
    closeModal();
    if (a === 'second') { G.over = false; G.second = true; G.mistakes = 2; persist(); renderGame(); toast('Zweite Chance! Noch ein Fehler frei.'); }
    if (a === 'restart') { delete UD.games[G.key]; saveUD(); if (G.daily) openDaily(G.daily); else openFree(G.diff, G.idx); }
    if (a === 'leave') { delete UD.games[G.key]; saveUD(); go('home'); }
  });
  return m;
}

function accuseDialog() {
  const P = G.puz;
  let pick = -1;
  const draw = () => `<div class="dialog wide" role="dialog" aria-modal="true">
    <h2>Wer war es?</h2>
    <p>${esc(personName(P, P.v))} ist das Opfer. Der Täter war als Einziger allein mit ${FIGURES[P.p[P.v]].g === 'f' ? 'ihr' : 'ihm'} im selben Raum.</p>
    <div class="suspects">${P.p.map((id, p) => p === P.v ? '' : `<button class="suspect ${pick === p ? 'on' : ''}" data-m="pick" data-p="${p}">${figureSVG(id, 72)}${esc(FIGURES[id].name)}</button>`).join('')}</div>
    <div class="actions"><button class="pill" data-m="cancel">Abbrechen</button><button class="pill primary" data-m="ok" ${pick < 0 ? 'disabled' : ''}>Anklagen</button></div></div>`;
  const m = openModal(draw(), (a, b) => {
    if (a === 'pick') { pick = Number(b.dataset.p); m.innerHTML = draw(); }
    if (a === 'cancel') closeModal();
    if (a === 'ok' && pick >= 0) {
      closeModal();
      if (pick === P.m) win();
      else {
        G.mistakes++;
        persist(); renderGame();
        toast(`${personName(P, pick)} hat ein Alibi! Das war falsch.`);
        checkLost();
      }
    }
  });
}

function confetti() {
  const box = document.createElement('div'); box.className = 'confetti';
  const colors = ['#FFD166', '#7EE8C4', '#FF7FA3', '#C9A2FF', '#FF9F5A'];
  for (let i = 0; i < 60; i++) {
    const s = document.createElement('i');
    s.style.left = Math.random() * 100 + '%'; s.style.background = colors[i % colors.length];
    s.style.animationDelay = Math.random() * 0.8 + 's'; s.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
    box.appendChild(s);
  }
  document.body.appendChild(box); setTimeout(() => box.remove(), 4000);
}

function win() {
  const P = G.puz;
  G.over = true; stopTimer();
  const first = !UD.solved[G.key];
  if (first) UD.solved[G.key] = { t: G.time, m: G.mistakes, d: todayStr() };
  delete UD.games[G.key];
  if (UD.last === G.key) UD.last = null;
  saveUD();
  confetti();
  resultDialog(true);
}
function resultDialog(fresh) {
  const P = G.puz;
  const s = UD.solved[G.key] || { t: G.time, m: G.mistakes };
  const M = P.p[P.m];
  openModal(`<div class="dialog" role="dialog" aria-modal="true">
    <h2 class="creep">${fresh ? 'Fall gelöst!' : 'Schon gelöst'}</h2>
    <div class="reveal">${figureSVG(M, 84)}<div><div class="kicker">Der Täter</div><div style="font-size:24px;font-weight:900">${esc(FIGURES[M].name)}</div></div></div>
    <p>${esc(P.en)}</p>
    <div class="result-stats"><div><b>${fmtTime(s.t)}</b><span>Zeit</span></div><div><b>${s.m}</b><span>Fehler</span></div><div><b>${solvedCount(UD)}</b><span>Fälle gelöst</span></div></div>
    <div class="actions"><button class="pill" data-m="home">Zur Übersicht</button>${G.daily ? '' : '<button class="pill primary" data-m="next">Nächster Fall</button>'}</div></div>`, (a) => {
    closeModal();
    if (a === 'home') go(G.daily ? 'daily' : 'home');
    if (a === 'next') openFree(G.diff, G.idx + 1);
  });
}
function showSolvedView() {
  // Gelöster Fall: Lösung zeigen
  G.puz.s.forEach((c, p) => (G.placed[p] = c));
  G.over = true; stopTimer();
  renderGame();
  resultDialog(false);
}

async function openFree(diff, idx) {
  const list = await loadSet(diff);
  idx = ((idx % list.length) + list.length) % list.length;
  const puz = list[idx];
  await openGame(caseKey(diff, idx), puz, caseLabel(diff, idx, puz), diff, null, idx);
}
async function openDaily(ds) {
  const { puz, diff } = await dailyCase(ds);
  await openGame('daily-' + ds, puz, caseLabel(diff, 0, puz, ds), diff, ds);
}

function pauseDialog() {
  G.paused = true;
  openModal(`<div class="dialog" role="dialog" aria-modal="true" style="align-items:center;text-align:center">
    <h2 class="creep">Pause</h2><p>Die Uhr steht still. Die Geister warten auf dich.</p>
    <div class="actions" style="justify-content:center"><button class="pill" data-m="settings">${icon('gear', 20)} Einstellungen</button><button class="pill primary" data-m="go">${icon('play', 18)} Weiter</button></div></div>`, (a) => {
    if (a === 'go') { closeModal(); G.paused = false; }
    if (a === 'settings') { closeModal(); settingsDialog(() => { G.paused = false; }); }
  });
}

const ACTIONS = {
  noop() {},
  tab(arg) { go(arg); },
  pickUser(id) { U = meta.users.find((u) => u.id === id); UD = userData(id); meta.current = id; saveMeta(); go('home'); },
  newUser() { newUserDialog(); },
  toggleEditUsers() { view.editUsers = !view.editUsers; render(); },
  delUser(id, el, e) {
    e.stopPropagation();
    const u = meta.users.find((x) => x.id === id);
    openModal(`<div class="dialog" role="dialog" aria-modal="true"><h2>${esc(u.name)} löschen?</h2><p>Alle gelösten Fälle von ${esc(u.name)} auf diesem iPad gehen verloren.</p>
      <div class="actions"><button class="pill" data-m="no">Behalten</button><button class="pill" style="background:var(--red);border-color:var(--red);color:var(--bg)" data-m="yes">Löschen</button></div></div>`, (a) => {
      closeModal();
      if (a === 'yes') { meta.users = meta.users.filter((x) => x.id !== id); localStorage.removeItem('murdoku.u.' + id); if (meta.current === id) meta.current = null; saveMeta(); render(); }
    });
  },
  switchUser() { U = null; UD = null; meta.current = null; saveMeta(); go('users'); },
  help() { if (G && screen === 'game') G.paused = true; helpDialog(() => { if (G) G.paused = false; }); },
  settings() { settingsDialog(); },
  async newCase(diff) { openFree(diff, await nextCaseIndex(diff)); },
  resume() {
    const k = UD.last;
    if (k.startsWith('daily-')) openDaily(k.slice(6));
    else { const [d, i] = k.split('-'); openFree(d, Number(i)); }
  },
  casesDiff(d) { view.casesDiff = d; render(); },
  openCase(i) { openFree(view.casesDiff, Number(i)); },
  async randomCase() {
    const d = view.casesDiff, list = await loadSet(d);
    const open = list.map((_, i) => i).filter((i) => !UD.solved[caseKey(d, i)]);
    const pool = open.length ? open : list.map((_, i) => i);
    openFree(d, pool[Math.floor(Math.random() * pool.length)]);
  },
  playDaily(ds) { if (ds > todayStr()) return; openDaily(ds); },
  month(arg) { const m = view.month; let mm = m.m + Number(arg), y = m.y; if (mm < 0) { mm = 11; y--; } if (mm > 11) { mm = 0; y++; } view.month = { y, m: mm }; render(); },
  leaveGame() { persist(); stopTimer(); G = null; go(UD.last && UD.last.startsWith('daily-') ? 'daily' : 'home'); },
  pause() { pauseDialog(); },
  person(arg) {
    if (G.over) return;
    const p = Number(arg);
    if (G.mode === 'trial') { G.armed = G.armed === p ? -1 : p; G.sel = -1; return renderGame(); }
    if (G.sel >= 0 && !Object.values(G.placed).includes(G.sel)) {
      if (G.mode === 'notes') { toggleNote(G.sel, p); return renderGame(); }
      if (G.mode === 'place') { placePerson(p, G.sel); return; }
    }
    G.armed = G.armed === p ? -1 : p;
    G.sel = -1;
    renderGame();
  },
  undo() {
    if (!G.undo.length || G.over) return;
    const s = JSON.parse(G.undo.pop());
    G.placed = s.placed; G.notes = s.notes; G.crosses = s.crosses; G.trial = s.trial || {}; G.tcross = s.tcross || {};
    persist(); renderGame();
  },
  erase() {
    if (G.over) return;
    if (G.sel < 0) { toast('Tippe zuerst ein Feld an.'); return; }
    if (Object.values(G.placed).includes(G.sel)) { toast('Richtig gesetzte Personen bleiben stehen.'); return; }
    snapshot(); delete G.notes[G.sel]; delete G.crosses[G.sel]; persist(); renderGame();
  },
  notes() { G.mode = G.mode === 'notes' ? 'place' : 'notes'; renderGame(); },
  trialmode() {
    G.mode = G.mode === 'trial' ? 'place' : 'trial'; G.sel = -1; G.armed = -1;
    if (G.mode === 'trial') toast('Probieren: Person wählen und auf Felder tippen. Ohne Person streichst du Felder an. Zählt nie als Fehler.');
    renderGame();
  },
  clearTrial() { snapshot(); G.trial = {}; G.tcross = {}; G.armed = -1; persist(); renderGame(); },
  crossmode() { G.mode = G.mode === 'cross' ? 'place' : 'cross'; G.armed = -1; renderGame(); },
  hint() {
    if (G.over || G.hints >= 3) return;
    G.hintSeen ||= [];
    const h = nextHint(G.puz, G.placed, G.hintSeen);
    if (h.p >= 0) G.hintSeen.push(h.p);
    G.hints++;
    G.hint = h;
    G.sel = -1; G.armed = -1; G.clueHL = -1;
    persist(); renderGame();
  },
  clue(arg) {
    const idx = Number(arg);
    G.hint = null;
    G.clueHL = G.clueHL === idx ? -1 : idx;
    renderGame();
  },
  accuse() { if (!G.over) accuseDialog(); },
};

// Größe anpassen beim Drehen
let rz;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (screen === 'game' && G) renderGame(); }, 120); });
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

// Start: Beim Öffnen der App immer zuerst die Nutzerauswahl
render();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
