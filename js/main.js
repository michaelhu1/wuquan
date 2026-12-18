import { SHAPES, DIRS, resolveCycle, beatRole } from './rules.js';
import { judgeTap, judgeFrames, judgeMotion, moveDirection } from './judge.js';
import { BeatClock } from './beat.js';
import { Music } from './music.js';
import { t, getLang, setLang } from './i18n.js';
import { detectBeat, playableBpm } from './bpm.js';

const $ = (id) => document.getElementById(id);
// 3D hands (js/hand3d.js) load in the background so the menu appears at once. If WebGL is not
// available the game still works: every move is also written out in words.
let hands = null;
import('./hand3d.js').then(m => { hands = m.createHands($('hands3d')); hands.setLayout(S.mode); })
  .catch(err => console.warn('3D hands unavailable', err));
const word = (v) => (v ? t(v) : '');
const show = {
  reset() { hands?.cpu.reset(); hands?.you.reset(); $('cpuMove').textContent = ''; $('youMove').textContent = ''; },
  // Opening: four counts of a handshake swaying left and right, then four counts of up, down, left, right.
  warm(role) {
    if (role.half === 'hold') { const side = role.n % 2 ? 1 : -1; hands?.cpu.shake(side); hands?.you.shake(side); return; }
    const dir = ['up', 'down', 'left', 'right'][(role.n - S.warm / 2) % 4];
    for (const h of [hands?.cpu, hands?.you]) { h?.setShape('rock'); h?.point(dir); }
  },
  cpuThrow(shape) { hands?.cpu.throwShape(shape); $('cpuMove').textContent = word(shape); },
  cpuPoint(dir) { hands?.cpu.point(dir); $('cpuMove').textContent = word(dir); },
  youThrow(shape) { if (shape) hands?.you.throwShape(shape); $('youMove').textContent = shape ? word(shape) : '?'; },
  youPoint(dir) { if (dir) hands?.you.point(dir); $('youMove').textContent = dir ? word(dir) : '?'; },
};
const TEMPOS = { slow: 100, normal: 116, fast: 130 };          // beats per minute
const WINDOWS = { chill: 300, fair: 220, strict: 150 };       // ms after the beat that still counts
const CUPS_TO_LOSE = 3;
const FIRST_WARMUP = 8, NEXT_WARMUP = 4, RESULT_BEATS = 4;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const store = (k, v) => v === undefined ? localStorage.getItem('wuquan.' + k) : localStorage.setItem('wuquan.' + k, v);

const S = {
  mode: 'tap', tempo: store('tempo') in TEMPOS ? store('tempo') : 'normal',
  timing: store('timing') in WINDOWS ? store('timing') : 'fair',
  musicOn: store('music') !== 'off',
  playing: false, over: false, roundStart: 0, warm: FIRST_WARMUP,
  cups: { you: 0, cpu: 0 }, throws: 0, cycle: null, phase: 'throw',
};
let ctx, music, clock, vision = null, frames = [], timers = [];
// Music choice: 'synth', a bundled track id from music/tracks.json, or 'own' (a file from the device).
let tracks = [], musicChoice = 'synth', ownSong = null;

// ---------- text ----------
function applyText() {
  document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
  $('how').replaceChildren(...t('how').map(s => Object.assign(document.createElement('li'), { textContent: s })));
  $('langBtn').textContent = getLang() === 'zh' ? 'EN' : '中文';
  renderCups(); renderMusicSel();
}
function renderMusicSel() {
  const opt = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
  const opts = [opt('synth', t('builtIn')), ...tracks.map(tr => opt(tr.id, [tr.title, tr.artist].filter(Boolean).join(' · ')))];
  if (ownSong) opts.push(opt('own', t('songReady', ownSong.title, Math.round(ownSong.bpm * 10) / 10)));
  opts.push(opt('search', t('searchSong')), opt('pick', t('ownSong')));
  $('songQuery').placeholder = t('searchHint');
  $('musicSel').replaceChildren(...opts);
  $('musicSel').value = musicChoice;
  $('tempoSeg').classList.toggle('off', musicChoice !== 'synth');   // a song sets its own tempo
}
function renderCups() {
  for (const [id, n] of [['cupsYou', S.cups.you], ['cupsCpu', S.cups.cpu]]) {
    $(id).replaceChildren(...Array.from({ length: CUPS_TO_LOSE }, (_, i) =>
      Object.assign(document.createElement('i'), { className: i < n ? 'full' : '' })));
    $(id).setAttribute('aria-label', `${n}/${CUPS_TO_LOSE}`);
  }
}
function call(text, cls = '') {
  const c = $('call'); c.textContent = text; c.className = 'call ' + cls;
  void c.offsetWidth; c.classList.add('pop');
}
const note = (text) => { $('note').textContent = text; };
function badge(res) {
  const b = $('badge');
  if (!res) { b.textContent = ''; return; }
  b.className = 'badge ' + (res.foul ? 'bad' : 'ok');
  b.textContent = res.foul ? t(res.foul) : `${t('onTime')} ${res.offset >= 0 ? '+' : ''}${Math.round(Math.max(res.offset, -999))} ms`;
}
function bounce() {
  hands?.cpu.beat(); hands?.you.beat();
}
function setDots(k) { [...$('dots').children].forEach((d, i) => d.classList.toggle('on', i === k)); }
function setSeg(id, value) { $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === value)); }

// ---------- timing ----------
const later = (fn, atPerf) => timers.push(setTimeout(fn, Math.max(0, atPerf - performance.now())));
const camMode = () => S.mode === 'cam';
/** The foul window, shortened at fast tempos so each beat is judged before the next one lands. */
const CAM_BONUS = 80;                                         // extra ms of grace for camera lag
const effWindow = () => camMode() ? Math.min(WINDOWS[S.timing] + CAM_BONUS, clock.intervalMs - 240)
  : Math.min(WINDOWS[S.timing], clock.intervalMs - 80);
const evalDelay = () => effWindow() + (camMode() ? 200 : 40);

function roleAt(i) {
  if (!S.playing || S.over) return { kind: 'idle' };
  return beatRole(i - S.roundStart, S.warm);
}

function onSchedule(i, audioTime, perfTime) {
  if (!music.trackOn) music.scheduleBeat(i, audioTime, clock.interval);
  const role = roleAt(i);
  if (role.kind === 'throw' || role.kind === 'point') music.cue(role.kind, audioTime);
  later(() => onBeat(i, perfTime), perfTime);
}

function onBeat(i, tp) {
  const role = roleAt(i);
  if (role.kind === 'idle') return;
  bounce();
  $('pads').className = 'pads';
  switch (role.kind) {
    case 'warm':
      if (role.n === 0) { show.reset(); note(''); badge(null); }
      show.warm(role);
      setDots(role.n % 4);
      call(`${t(role.half)} ${(role.n % (S.warm / 2)) + 1}`);
      break;
    case 'prep':
      setDots(role.k);
      if (role.k === 0) {
        S.cycle = { cpu: { shape: pick(SHAPES), dir: pick(DIRS), foul: null }, presses: { throw: [], point: [] },
          throwBeat: tp + clock.intervalMs, pointBeat: tp + 3 * clock.intervalMs };
        show.reset(); badge(null);
        call(t('ready')); S.phase = 'throw';
        $('pads').className = 'pads phase-throw';
      } else { call('·'); $('pads').className = 'pads phase-point'; }
      break;
    case 'throw': {
      const c = S.cycle; c.throwBeat = tp;
      setDots(1); show.cpuThrow(c.cpu.shape); call(t('throw'), 'hit'); note('');
      later(() => evalThrow(c), tp + evalDelay());
      break;
    }
    case 'point': {
      const c = S.cycle; c.pointBeat = tp; c.pointIndex = i;
      setDots(3); show.cpuPoint(c.cpu.dir); call(t('point'), 'hit');
      later(() => evalPoint(c), tp + evalDelay());
      break;
    }
  }
}

function judge(c, kind) {
  const beat = kind === 'throw' ? c.throwBeat : c.pointBeat, window = effWindow();
  if (!camMode()) return judgeTap(c.presses[kind], beat, { window, early: 0.6 * clock.intervalMs });
  if (kind === 'throw')
    return judgeFrames(frames.map(f => ({ t: f.t, label: f.shape })), beat, { window });
  // Point beat: where the hand moved after the throw, whatever its shape. If the hand stayed
  // put, fall back to where the fingers point.
  const moved = judgeMotion(frames, beat, { window, restFrom: c.throwBeat - 100, moveFrom: c.restUntil });
  if (moved.value) return moved;
  const pointed = judgeFrames(frames.map(f => ({ t: f.t, label: f.dir })), beat, { window });
  return pointed.value ? pointed : moved;
}

function evalThrow(c) {
  if (!S.playing || c !== S.cycle) return;
  c.throw = judge(c, 'throw'); S.throws++; S.phase = 'point';
  // Where the hand rests right after the throw; the point is judged as movement away from here.
  c.restUntil = performance.now() - (camMode() ? 60 : 0);
  const recent = frames.filter(f => f.palm && f.t >= c.throwBeat - 100).map(f => f.palm);
  c.rest = recent.length ? recent[Math.floor(recent.length / 2)] : null;
  show.youThrow(c.throw.value);
  badge(c.throw);
}

function evalPoint(c) {
  if (!S.playing || c !== S.cycle) return;
  c.point = judge(c, 'point');
  show.youPoint(c.point.value); S.phase = 'done';
  badge(c.point.foul ? c.point : (c.throw.foul ? c.throw : c.point));
  const you = { shape: c.throw.value, dir: c.point.value, foul: c.throw.foul || c.point.foul };
  const r = resolveCycle(you, c.cpu);                       // a = you, b = CPU
  if (r.outcome === 'continue') {
    if (r.reason === 'tie') { call(t('tie')); note(t('tieNote')); }
    else { call(t('escape')); note(`${t(r.winner === 'a' ? 'youWinThrow' : 'cpuWinThrow')} · ${t('escapeNote')}`); }
    return;
  }
  const loser = r.loser === 'a' ? 'you' : 'cpu';
  S.cups[loser]++; renderCups();
  call(t(loser === 'you' ? 'youCup' : 'cpuCup'), loser === 'you' ? 'bad' : 'good');
  note(r.reason === 'foul' ? t('youFoul') : t(r.winner === 'a' ? 'youWinThrow' : 'cpuWinThrow'));
  S.cycle = null; S.phase = 'throw'; S.warm = NEXT_WARMUP; S.roundStart = c.pointIndex + 1 + RESULT_BEATS;
  setDots(-1);
  if (S.cups[loser] >= CUPS_TO_LOSE) later(() => gameOver(loser), performance.now() + 1100);
}

// ---------- input ----------
function press(kind, value) {
  if (!S.playing || S.over || camMode()) return;
  if (S.cycle) S.cycle.presses[kind].push({ t: performance.now(), value });
  if (kind === 'throw') show.youThrow(value); else show.youPoint(value);
}
$('pads').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  e.preventDefault();
  if (b.dataset.throw) press('throw', b.dataset.throw); else press('point', b.dataset.point);
});
const KEYS = { '1': ['throw', 'rock'], '2': ['throw', 'paper'], '3': ['throw', 'scissors'],
  j: ['throw', 'rock'], k: ['throw', 'paper'], l: ['throw', 'scissors'],
  arrowup: ['point', 'up'], arrowdown: ['point', 'down'], arrowleft: ['point', 'left'], arrowright: ['point', 'right'],
  w: ['point', 'up'], s: ['point', 'down'], a: ['point', 'left'], d: ['point', 'right'] };
addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = KEYS[e.key.toLowerCase()];
  if (!k || !S.playing) return;
  e.preventDefault();
  press(...k);
  const btn = document.querySelector(`[data-${k[0]}="${k[1]}"]`);
  btn?.classList.add('down'); setTimeout(() => btn?.classList.remove('down'), 120);
});

// ---------- camera ----------
function onFrame(f) {
  frames.push(f);
  if (frames.length > 120) frames.splice(0, frames.length - 120);
  // Show only what the referee is reading right now: the throw, or the direction.
  let seen = f.shape;
  if (S.phase === 'point') {                                // live arrow: movement first, then fingers
    const rest = S.cycle?.rest;
    const dx = rest && f.palm ? f.palm.x - rest.x : 0, dy = rest && f.palm ? f.palm.y - rest.y : 0;
    seen = rest && Math.hypot(dx, dy) >= 0.5 * rest.size ? moveDirection(dx, dy) : f.dir;
  }
  if (S.phase !== 'done') $('youMove').textContent = word(seen);   // live reading until the beat is judged
  const cv = $('overlay'), v = $('cam');
  if (cv.width !== v.videoWidth) { cv.width = v.videoWidth; cv.height = v.videoHeight; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  if (!f.landmarks) return;
  g.fillStyle = '#ffd23f';
  for (const p of f.landmarks) { g.beginPath(); g.arc(p.x * cv.width, p.y * cv.height, 4, 0, 7); g.fill(); }
}

// ---------- songs ----------
function ensureAudio() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume();
  music ??= new Music(ctx);
  music.setMusicOn(S.musicOn);
}
/** Decode a song and find its beat, unless the manifest already gives bpm and offset. */
async function loadSong(arrayBuffer, known = {}) {
  const buffer = await ctx.decodeAudioData(arrayBuffer);
  let { bpm, offset } = known;
  if (!bpm || offset === undefined) {
    const mono = buffer.getChannelData(0);
    const found = detectBeat(mono, buffer.sampleRate);
    bpm = bpm || found.bpm; offset = offset ?? found.offset;
  }
  return { buffer, bpm, offset };
}
async function currentSong() {
  if (musicChoice === 'synth') return null;
  if (musicChoice === 'own') return ownSong;
  const tr = tracks.find(x => x.id === musicChoice);
  if (!tr) return null;
  if (!tr.song) {
    $('status').textContent = t('loadingMusic');
    let url = new URL('../music/' + tr.file, import.meta.url);
    if (tr.apple) {                                         // streamed: ask Apple for the current preview address
      const info = (await (await fetch(`${APPLE}/lookup?id=${tr.apple}`)).json()).results[0];
      url = info.previewUrl; tr.link = info.trackViewUrl;
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error('music ' + res.status);
    tr.song = await loadSong(await res.arrayBuffer(), tr);
  }
  return tr.song;
}

// Song search. Apple's public catalogue API gives a 30 second preview of almost any song, which
// the game streams (never stores), finds the beat of, and loops on a bar line.
const APPLE = 'https://itunes.apple.com';
function addStreamed(tr) {
  tracks = [tr, ...tracks.filter(x => x.id !== tr.id)];
  musicChoice = tr.id; store('musicChoice', tr.id);
  store('streamed', JSON.stringify({ id: tr.id, title: tr.title, artist: tr.artist, apple: tr.apple }));
}
$('songSearch').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('songQuery').value.trim(); if (!q) return;
  const box = $('songResults'); box.hidden = false;
  const say = (text) => box.replaceChildren(Object.assign(document.createElement('p'), { textContent: text }));
  say(t('searching'));
  try {
    const data = await (await fetch(`${APPLE}/search?entity=song&limit=8&term=${encodeURIComponent(q)}`)).json();
    const found = data.results.filter(r => r.previewUrl);
    if (!found.length) return say(t('noResults'));
    box.replaceChildren(...found.map(r => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: `${r.trackName} · ${r.artistName}` });
      b.addEventListener('click', () => {
        addStreamed({ id: 'apple-' + r.trackId, title: r.trackName, artist: r.artistName, apple: r.trackId });
        $('songSearch').hidden = box.hidden = true; renderMusicSel();
      });
      return b;
    }));
  } catch (err) { console.error(err); say(t('searchError')); }
});
$('musicSel').addEventListener('change', () => {
  const v = $('musicSel').value;
  $('songSearch').hidden = $('songResults').hidden = true;
  if (v === 'pick') { $('musicSel').value = musicChoice; $('songFile').click(); return; }
  if (v === 'search') { $('musicSel').value = musicChoice; $('songSearch').hidden = false; $('songQuery').focus(); return; }
  musicChoice = v; store('musicChoice', v === 'own' ? 'synth' : v); renderMusicSel();
});
$('songFile').addEventListener('change', async () => {
  const file = $('songFile').files[0]; if (!file) return;
  ensureAudio();
  $('status').textContent = t('analysing');
  $('playTap').disabled = $('playCam').disabled = true;
  try {
    const song = await loadSong(await file.arrayBuffer());
    ownSong = { ...song, title: file.name.replace(/\.[^.]+$/, '').slice(0, 40) };
    musicChoice = 'own'; $('status').textContent = '';
  } catch (err) { console.error(err); $('status').textContent = t('songError'); }
  $('playTap').disabled = $('playCam').disabled = false;
  $('songFile').value = '';
  renderMusicSel();
});
// music/local/ is git-ignored: songs you keep on your own machine and do not publish.
const readList = (path, dir) => fetch(new URL(path, import.meta.url)).then(r => r.ok ? r.json() : [])
  .then(list => (Array.isArray(list) ? list : []).map(tr => (tr.file ? { ...tr, file: dir + tr.file } : tr))).catch(() => []);
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
Promise.all([isLocal ? readList('../music/local/tracks.json', 'local/') : [], readList('../music/tracks.json', '')]).then(([local, bundled]) => {
  tracks = [...local, ...bundled];
  try {
    const last = JSON.parse(store('streamed') || 'null');
    if (last?.apple && !tracks.some(x => x.id === last.id)) tracks.unshift(last);
  } catch { /* ignore a corrupt saved pick */ }
  const saved = store('musicChoice');
  if (tracks.some(x => x.id === saved)) musicChoice = saved;
  else if (saved !== 'synth' && tracks.length) musicChoice = tracks[0].id;      // real music by default
  renderMusicSel();
}).catch(() => {});

// ---------- flow ----------
function resetMatch() {
  S.cups = { you: 0, cpu: 0 }; S.throws = 0; S.cycle = null; S.over = false; S.warm = FIRST_WARMUP;
  renderCups(); note(''); badge(null); call(''); setDots(-1);
  show.reset();
}

async function start(mode) {
  ensureAudio();
  $('playTap').disabled = $('playCam').disabled = true;
  $('status').textContent = '';
  let song = null;
  try {
    try { song = await currentSong(); }
    catch (err) {                                         // a streamed song is unreachable: use a bundled one
      const spare = tracks.find(x => x.file);
      if (!tracks.find(x => x.id === musicChoice)?.apple || !spare) throw err;
      console.warn(err); musicChoice = spare.id; renderMusicSel();
      song = await currentSong();
    }
  } catch (err) {                                           // say so instead of silently using the built-in beat
    console.error(err);
    $('status').textContent = t('songError');
    $('playTap').disabled = $('playCam').disabled = false;
    return;
  }
  try {
    if (mode === 'cam') {
      $('status').textContent = t('loadingCam');
      const { startVision } = await import('./vision.js');
      vision = await startVision($('cam'), onFrame);
    }
  } catch (err) {
    console.error(err);
    $('status').textContent = t('camError');
    $('playTap').disabled = $('playCam').disabled = false;
    return;
  }
  $('playTap').disabled = $('playCam').disabled = false;
  S.mode = mode; frames = [];
  $('stage').classList.toggle('cam', mode === 'cam');
  $('cam').hidden = $('overlay').hidden = mode !== 'cam';
  hands?.setLayout(mode);
  $('pads').hidden = mode === 'cam';
  $('camHint').hidden = mode !== 'cam';
  $('status').textContent = '';
  resetMatch();
  S.playing = true; S.roundStart = 0;
  $('menu').hidden = true; $('over').hidden = true; $('quitBtn').hidden = false;
  clock = new BeatClock(ctx, song ? playableBpm(song.bpm) : TEMPOS[S.tempo], onSchedule);
  clock.start();
  // Beat 0 of the game is the song's first beat. The song keeps its own tempo; if that is too
  // fast or slow to play, the game counts every second beat or twice per beat instead.
  const tr = tracks.find(x => x.id === musicChoice);
  $('nowPlaying').textContent = '♪ ' + (!song ? t('builtIn') : tr ? [tr.title, tr.artist].filter(Boolean).join(' · ') : ownSong.title)
    + ` · ${Math.round(song ? song.bpm : TEMPOS[S.tempo])} BPM`;
  $('nowLink').hidden = !tr?.link; $('nowLink').href = tr?.link || '#'; $('nowLink').textContent = t('onApple');
  if (song) music.startTrack(song.buffer, clock.next, song.offset, 60 / song.bpm);
}

function gameOver(loser) {
  if (!S.playing) return;
  S.over = true;
  const won = loser === 'cpu';
  $('overTitle').textContent = t(won ? 'winTitle' : 'loseTitle');
  $('overCups').textContent = `${t('you')} ${S.cups.you}  ·  ${t('cpu')} ${S.cups.cpu}`;
  $('overSummary').textContent = t('summary', S.cups.you, S.cups.cpu, S.throws);
  $('shareBtn').textContent = t('share');
  $('over').hidden = false;
  $('againBtn').focus();
}

function again() {
  $('over').hidden = true;
  resetMatch();
  S.roundStart = clock.index + 1;       // music never stops; the next round starts on the next beat
}

function toMenu(message = '') {
  S.playing = false; S.over = false;
  clock?.stop(); music?.stopTrack(); timers.forEach(clearTimeout); timers = [];
  vision?.stop(); vision = null;
  $('over').hidden = true; $('menu').hidden = false; $('quitBtn').hidden = true;
  $('stage').classList.remove('cam'); $('cam').hidden = $('overlay').hidden = true; show.reset();
  $('status').textContent = message;
}

async function share() {
  const won = S.cups.cpu >= CUPS_TO_LOSE;
  const text = t(won ? 'shareWin' : 'shareLose', S.cups.you, S.cups.cpu, S.throws);
  const url = location.origin + location.pathname;
  try {
    if (navigator.share) await navigator.share({ text, url });
    else { await navigator.clipboard.writeText(`${text}\n${url}`); $('shareBtn').textContent = t('copied'); }
  } catch { /* the player closed the share sheet */ }
}

// ---------- wiring ----------
$('playTap').addEventListener('click', () => start('tap'));
$('playCam').addEventListener('click', () => start('cam'));
$('againBtn').addEventListener('click', again);
$('menuBtn').addEventListener('click', () => toMenu());
$('quitBtn').addEventListener('click', () => toMenu());
$('shareBtn').addEventListener('click', share);
$('langBtn').addEventListener('click', () => { setLang(getLang() === 'zh' ? 'en' : 'zh'); applyText(); renderMusicBtn(); });
$('musicBtn').addEventListener('click', () => {
  S.musicOn = !S.musicOn; store('music', S.musicOn ? 'on' : 'off');
  music?.setMusicOn(S.musicOn); renderMusicBtn();
});
function renderMusicBtn() {
  $('musicBtn').textContent = `♪ ${t(S.musicOn ? 'on' : 'off')}`;
  $('musicBtn').setAttribute('aria-pressed', S.musicOn);
  $('musicBtn').setAttribute('aria-label', t('music'));
}
for (const [seg, key] of [['tempoSeg', 'tempo'], ['timingSeg', 'timing']]) {
  $(seg).addEventListener('click', (e) => {
    const v = e.target.dataset?.v; if (!v) return;
    S[key] = v; store(key, v); setSeg(seg, v);
  });
  setSeg(seg, S[key]);
}
document.addEventListener('visibilitychange', () => { if (document.hidden && S.playing) toMenu(t('paused')); });
if (!navigator.mediaDevices?.getUserMedia) $('playCam').hidden = true;
applyText(); renderMusicBtn();
