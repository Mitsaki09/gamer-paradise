(() => {
'use strict';
const CFG = window.GP_CONFIG;
const $ = id => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const NICK_RE = /^[A-Za-zА-Яа-яЁёІіЇїЄєҐґ0-9 _.\-]+$/;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];

// ================= Сервер (Supabase RPC) =================
async function rpc(fn, body) {
  const r = await fetch(`${CFG.supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: CFG.supabaseKey, Authorization: `Bearer ${CFG.supabaseKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  if (!r.ok) throw new Error(`${fn}: ${r.status}`);
  return r.json();
}
function netError(msg) {
  const e = $('netErr'); e.textContent = msg; e.classList.remove('hidden');
  clearTimeout(netError.t); netError.t = setTimeout(() => e.classList.add('hidden'), 5000);
}

// ================= Звук =================
const Sound = {
  ctx: null, gain: null, vol: LS.get('gp_volume', 60) / 100,
  menu: new Audio(CFG.season.menuMusic), game: new Audio(CFG.season.gameMusic),
  // фразы при поимке: можно одну или список — тогда каждый раз выбирается случайная
  fatalityList: [].concat(CFG.season.fatalitySound || []).map(p => new Audio(p)),
  boost: CFG.season.boostMusic ? new Audio(CFG.season.boostMusic) : null,        // музыка супер-скорости
  boostVoice: CFG.season.boostVoice ? new Audio(CFG.season.boostVoice) : null,   // фраза Вити на супер-скорости
  lb: CFG.season.leaderboardMusic ? new Audio(CFG.season.leaderboardMusic) : null, // музыка в таблице лидеров
  flash: CFG.flash && CFG.flash.sound ? new Audio(CFG.flash.sound) : null,           // звук «25-го кадра»
  // другие фразы Вити: у каждого момента одна фраза или список (тогда случайная)
  voices: Object.fromEntries(Object.entries(CFG.season.voices || {}).map(([k, p]) => [k, [].concat(p || []).map(x => new Audio(x))])),
  current: null,
  all() { return [this.menu, this.game, this.boost, this.lb, this.flash, ...this.fatalityList, this.boostVoice, ...Object.values(this.voices).flat()].filter(Boolean); },
  init() {
    for (const a of [this.menu, this.game, this.boost, this.lb].filter(Boolean)) { a.loop = true; a.preload = 'auto'; }
    for (const a of [...this.fatalityList, this.boostVoice, ...Object.values(this.voices).flat()].filter(Boolean)) a.preload = 'auto';
    this.applyVolume();
  },
  unlock() { // вызывается на первом действии пользователя
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
      for (const a of this.all()) {
        this.ctx.createMediaElementSource(a).connect(this.gain);
        a.volume = 1;
      }
    } catch (e) { this.ctx = null; }
    this.applyVolume();
  },
  applyVolume() {
    if (this.gain) this.gain.gain.value = this.vol;
    else for (const a of this.all()) a.volume = this.vol;
  },
  play(which) {
    if (!this[which]) return;
    if (this.current === which && !this[which].paused) return;
    this.stopMusic();
    this.current = which;
    const a = this[which];
    a.currentTime = 0;
    a.play().catch(() => {});
  },
  resumeMusic() { if (this.current) this[this.current].play().catch(() => {}); },
  pauseMusic() { if (this.current) this[this.current].pause(); },
  stopMusic() { for (const a of [this.menu, this.game, this.boost, this.lb].filter(Boolean)) a.pause(); this.inLb = false; this.current = null; },
  playVoice(name) { const list = this.voices[name]; if (list && list.length) { const a = pick(list); a.currentTime = 0; a.play().catch(() => {}); } },
  // таблица лидеров: пока открыта, играет только её песня, потом возвращается прежняя музыка
  enterLeaderboard() {
    if (!this.lb || this.inLb) return;
    this.inLb = true;
    for (const a of [this.menu, this.game, this.boost].filter(Boolean)) a.pause();
    this.lb.currentTime = 0; this.lb.play().catch(() => {});
  },
  leaveLeaderboard() {
    if (!this.lb || !this.inLb) return;
    this.inLb = false; this.lb.pause();
    this.resumeMusic();
  },
  playBoostVoice() { if (this.boostVoice) { this.boostVoice.currentTime = 0; this.boostVoice.play().catch(() => {}); } },
  playFatality() {
    if (this.fatalityList.length) { const a = pick(this.fatalityList); a.currentTime = 0; a.play().catch(() => {}); return; }
    if (!this.ctx) return;
    // Временная заглушка: тяжёлый удар + гонг, пока Витя не пришлёт запись
    const c = this.ctx, t = c.currentTime, out = this.gain;
    const boom = c.createOscillator(), bg = c.createGain();
    boom.type = 'sine'; boom.frequency.setValueAtTime(140, t); boom.frequency.exponentialRampToValueAtTime(38, t + .5);
    bg.gain.setValueAtTime(1.2, t); bg.gain.exponentialRampToValueAtTime(.001, t + .7);
    boom.connect(bg).connect(out); boom.start(t); boom.stop(t + .75);
    const len = c.sampleRate * .25, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const n = c.createBufferSource(), ng = c.createGain(); n.buffer = buf; ng.gain.value = .7;
    n.connect(ng).connect(out); n.start(t);
    [110, 164.8, 220, 277].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = i % 2 ? 'triangle' : 'sawtooth'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + .35); g.gain.linearRampToValueAtTime(.12 / (i + 1), t + .4);
      g.gain.exponentialRampToValueAtTime(.001, t + 2.6);
      o.connect(g).connect(out); o.start(t + .35); o.stop(t + 2.7);
    });
  }
};
Sound.init();

// Громкость
const volRange = $('volRange');
function setVolUI(p) {
  volRange.value = p; $('volPct').textContent = p + '%';
  volRange.style.setProperty('--p', p + '%');
  $('wave1').style.opacity = p > 0 ? 1 : .2; $('wave2').style.opacity = p > 45 ? 1 : .2;
}
setVolUI(Math.round(Sound.vol * 100));
volRange.addEventListener('input', () => {
  const p = +volRange.value; setVolUI(p);
  Sound.vol = p / 100; Sound.applyVolume(); LS.set('gp_volume', p);
});

// Первое действие пользователя разблокирует звук (ограничение браузеров)
let unlocked = false;
function firstGesture() {
  Sound.unlock();
  if (!unlocked) {
    unlocked = true;
    if (state === 'nick' || state === 'menu') Sound.play('menu');
  }
}
['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.addEventListener(ev, firstGesture, { capture: true, passive: true }));

// ================= Состояние игрока =================
let player = LS.get('gp_player', null);     // {id, token, nick}
let avatarURL = LS.get('gp_avatar', null);  // dataURL
let avatarImg = null;
let me = null;                              // {best, rank, total, season}
function loadAvatar(url) {
  return new Promise(res => {
    if (!url) return res(null);
    const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url;
  });
}

// ================= Экраны =================
let state = 'boot';
const screens = ['nickScreen', 'menuScreen'];
function show(id) { screens.forEach(s => $(s).classList.toggle('hidden', s !== id)); }
$('menuBg').style.backgroundImage = `url("${CFG.season.menuBackground}")`;

function toNick(msg) {
  state = 'nick'; show('nickScreen');
  $('game').classList.add('hidden'); $('menuBg').classList.remove('hidden');
  if (player) $('nickInput').value = player.nick || '';
  if (msg) { $('nickHint').textContent = msg; $('nickHint').classList.add('err'); }
  drawAvatarPreview(); validateNick();
  if (unlocked) Sound.play('menu');
}
function toMenu() {
  state = 'menu'; show('menuScreen');
  document.body.classList.remove('playing');
  $('game').classList.add('hidden'); $('menuBg').classList.remove('hidden');
  ['resultWrap', 'pauseWrap', 'overlay', 'ctrlHint'].forEach(i => $(i).classList.add('hidden'));
  renderMenuInfo();
  if (unlocked) Sound.play('menu');
}
function renderMenuInfo() {
  const n = escapeHtml(player.nick);
  let s = `Привет, <span class="y">${n}</span>!`;
  if (me && me.best > 0) s += `<br>Рекорд: <span class="y">${me.best}</span> · Место: <span class="y">${me.rank}</span> из ${me.total}`;
  else s += `<br>Сыграй первую игру и попади в таблицу!`;
  $('menuInfo').innerHTML = s;
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ---------- Ник и фото ----------
const nickInput = $('nickInput');
function validateNick() {
  const v = nickInput.value.trim().replace(/\s+/g, ' ');
  let ok = true, msg = '2–16 символов: буквы, цифры, пробел, _ . -';
  if (v.length && !NICK_RE.test(v)) { ok = false; msg = 'Можно только буквы, цифры, пробел и _ . -'; }
  else if (v.length < 2) ok = false;
  else if (v.length > 16) { ok = false; msg = 'Максимум 16 символов'; }
  const h = $('nickHint'); h.textContent = msg; h.classList.toggle('err', v.length > 0 && !ok);
  $('acceptBtn').disabled = !(ok && avatarImg);
  return ok;
}
nickInput.addEventListener('input', validateNick);
nickInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !$('acceptBtn').disabled) $('acceptBtn').click(); });
$('avatarBox').addEventListener('click', () => $('avatarFile').click());
$('avatarFile').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  const hint = $('avatarHint'); hint.classList.remove('err'); hint.textContent = '';
  if (!f) return;
  if (!/^image\//.test(f.type)) { hint.textContent = 'Это не картинка. Выбери фото (JPG, PNG…)'; hint.classList.add('err'); return; }
  if (f.size > 25 * 1024 * 1024) { hint.textContent = 'Файл слишком большой (макс. 25 МБ)'; hint.classList.add('err'); return; }
  const url = URL.createObjectURL(f);
  const img = await loadAvatar(url); URL.revokeObjectURL(url);
  if (!img) { hint.textContent = 'Не получилось открыть это фото, попробуй другое'; hint.classList.add('err'); return; }
  // Квадратная обрезка по центру, 240×240, JPEG
  const c = document.createElement('canvas'); c.width = c.height = 240;
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const x = c.getContext('2d');
  x.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2.4, s, s, 0, 0, 240, 240);
  const data = c.toDataURL('image/jpeg', .85);
  avatarImg = await loadAvatar(data); avatarURL = data;
  hint.textContent = 'Отлично! Вот так ты будешь выглядеть 🐵';
  drawAvatarPreview(); validateNick();
});
function drawAvatarPreview() {
  const c = $('avatarPreview'), x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  x.save(); x.translate(110, 205); x.scale(1.75, 1.75);
  drawMonkey(x, 0, 0, { phase: 0, pose: 'stand', face: avatarImg });
  x.restore();
}
$('acceptBtn').addEventListener('click', async () => {
  if (!validateNick() || !avatarImg) return;
  const btn = $('acceptBtn'); btn.disabled = true; const old = btn.textContent; btn.textContent = '...';
  const nick = nickInput.value.trim().replace(/\s+/g, ' ');
  try {
    const res = await rpc('register_player', { p_nick: nick });
    if (res.error) {
      const m = { taken: 'Этот ник уже занят, придумай другой', length: '2–16 символов', chars: 'Недопустимые символы', no_season: 'Сезон ещё не начался' }[res.error] || 'Ошибка';
      $('nickHint').textContent = m; $('nickHint').classList.add('err');
      return;
    }
    player = { id: res.player_id, token: res.token, nick: res.nick };
    LS.set('gp_player', player); LS.set('gp_avatar', avatarURL);
    me = { best: 0, rank: null, total: 0 };
    toMenu();
  } catch (e) {
    $('nickHint').textContent = 'Нет связи с сервером. Попробуй ещё раз'; $('nickHint').classList.add('err');
  } finally { btn.textContent = old; validateNick(); }
});

// ---------- Таблица лидеров ----------
async function openLeaderboard() {
  Sound.unlock(); Sound.enterLeaderboard();
  $('lbWrap').classList.remove('hidden');
  $('lbList').innerHTML = '<div class="hint" style="text-align:center;padding:30px">Загрузка...</div>';
  $('lbMine').textContent = '';
  try {
    const [rows, season] = await Promise.all([rpc('get_leaderboard', { p_limit: 100 }), rpc('get_season')]);
    if (season && season.name) $('lbTitle').textContent = season.name;
    if (!rows.length) { $('lbList').innerHTML = '<div class="hint" style="text-align:center;padding:30px">Пока никто не играл. Будь первым!</div>'; }
    else {
      let html = '<table>';
      let mineShown = false;
      for (const r of rows) {
        const mine = player && r.player_id === player.id; if (mine) mineShown = true;
        const podium = r.place <= 3;   // 1 — золото, 2 — серебро, 3 — бронза
        const nickHtml = podium
          ? `<span class="crown">👑</span><span class="nick">${escapeHtml(r.nick)}</span>`
          : escapeHtml(r.nick);
        html += `<tr class="${mine ? 'me' : ''} ${podium ? 'podium top' + r.place : ''}"><td>${r.place}</td><td>${nickHtml}</td><td>${r.best}</td></tr>`;
      }
      $('lbList').innerHTML = html + '</table>';
      if (player && !mineShown && me && me.best > 0) $('lbMine').textContent = `Твоё место: ${me.rank} из ${me.total} (рекорд ${me.best})`;
      const meRow = $('lbList').querySelector('tr.me'); if (meRow) meRow.scrollIntoView({ block: 'center' });
    }
  } catch (e) { $('lbList').innerHTML = '<div class="hint err" style="text-align:center;padding:30px">Не удалось загрузить таблицу</div>'; }
}
$('lbBtn').addEventListener('click', openLeaderboard);
$('resLbBtn').addEventListener('click', openLeaderboard);
function closeLeaderboard() { $('lbWrap').classList.add('hidden'); Sound.leaveLeaderboard(); }
$('lbClose').addEventListener('click', closeLeaderboard);
$('lbWrap').addEventListener('click', e => { if (e.target.id === 'lbWrap') closeLeaderboard(); });

$('playBtn').addEventListener('click', startCountdown);
$('againBtn').addEventListener('click', startCountdown);
$('menuBtn').addEventListener('click', toMenu);
$('resumeBtn').addEventListener('click', resume);
// пауза: начать заново или выйти в меню (результат этого забега не сохраняется)
function abandonRun() { if (!G) return; G.paused = false; G.mode = 'over'; $('pauseWrap').classList.add('hidden'); Sound.stopMusic(); }
$('restartBtn').addEventListener('click', () => { abandonRun(); startCountdown(); });
$('pauseMenuBtn').addEventListener('click', () => { abandonRun(); cancelAnimationFrame(raf); toMenu(); });

// ================= Отрисовка персонажей =================
function drawMonkey(x, px, py, o) {
  // px,py — точка между ступнями на земле. Высота ~95.
  const ph = o.phase || 0, pose = o.pose || 'run';
  x.save(); x.translate(px, py);
  if (o.rot) x.rotate(o.rot);
  const fur = '#7a4a2a', furD = '#5a3418', skin = '#e9b98c';
  const sw = pose === 'run' ? Math.sin(ph) : 0;
  const bob = pose === 'run' ? Math.abs(Math.sin(ph)) * 4 : 0;
  x.translate(0, -bob);
  x.lineCap = 'round'; x.lineJoin = 'round';
  // хвост
  x.strokeStyle = furD; x.lineWidth = 7; x.beginPath();
  x.moveTo(-14, -34); x.bezierCurveTo(-40, -30, -46, -62, -30, -66 + sw * 3); x.bezierCurveTo(-20, -68, -20, -56, -28, -56); x.stroke();
  // ноги
  const leg = (a, col) => {
    x.strokeStyle = col; x.lineWidth = 10; x.beginPath();
    if (pose === 'jump') { x.moveTo(a * 4, -28); x.lineTo(a * 6 + 10, -16); x.lineTo(a * 6 + 4, -6); }
    else if (pose === 'stand') { x.moveTo(a * 7, -28); x.lineTo(a * 8, -4); }
    else { const s = a * sw; x.moveTo(a * 4, -28); x.lineTo(s * 14, -14); x.lineTo(s * 18 + 4, -3); }
    x.stroke();
  };
  leg(-1, furD);
  // туловище
  x.fillStyle = fur; x.beginPath(); x.ellipse(0, -40, 20, 24, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = skin; x.beginPath(); x.ellipse(3, -37, 12, 16, 0, 0, Math.PI * 2); x.fill();
  leg(1, fur);
  // руки
  const arm = (a, col) => {
    x.strokeStyle = col; x.lineWidth = 9; x.beginPath(); x.moveTo(a * 6, -52);
    if (pose === 'jump') { x.lineTo(a * 10 + 6, -70); x.lineTo(a * 12 + 12, -82); }
    else if (pose === 'held') { x.lineTo(a * 14, -72); x.lineTo(a * 18, -88); }
    else if (pose === 'stand') { x.lineTo(a * 16, -38); x.lineTo(a * 18, -26); }
    else { const s = -a * sw; x.lineTo(s * 16 + 4, -40); x.lineTo(s * 20 + 10, -30); }
    x.stroke();
  };
  arm(-1, furD);
  // голова (крупная, чтобы было видно фото)
  const hy = -86;
  x.fillStyle = fur;
  x.beginPath(); x.arc(-32, hy, 13, 0, Math.PI * 2); x.arc(32, hy, 13, 0, Math.PI * 2); x.fill();
  x.fillStyle = skin; x.beginPath(); x.arc(-32, hy, 7, 0, Math.PI * 2); x.arc(32, hy, 7, 0, Math.PI * 2); x.fill();
  x.fillStyle = fur; x.beginPath(); x.arc(0, hy, 35, 0, Math.PI * 2); x.fill();
  if (o.face) {
    x.save(); x.beginPath(); x.arc(1, hy + 3, 28, 0, Math.PI * 2); x.clip();
    x.drawImage(o.face, -27, hy - 25, 56, 56); x.restore();
    x.strokeStyle = skin; x.lineWidth = 3.5; x.beginPath(); x.arc(1, hy + 3, 28, 0, Math.PI * 2); x.stroke();
  } else {
    x.fillStyle = skin; x.beginPath(); x.ellipse(2, hy + 5, 25, 22, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#2a160b'; x.beginPath(); x.arc(-8, hy - 1, 4, 0, Math.PI * 2); x.arc(12, hy - 1, 4, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#2a160b'; x.lineWidth = 2.5; x.beginPath(); x.arc(2, hy + 10, 8, .2, Math.PI - .2); x.stroke();
  }
  // шапочка
  x.fillStyle = '#d42f3a'; x.beginPath(); x.moveTo(-29, hy - 22); x.quadraticCurveTo(2, hy - 62, 31, hy - 22); x.closePath(); x.fill();
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(-32, hy - 27, 64, 10, 5); x.fill();
  x.beginPath(); x.arc(6, hy - 50, 6.5, 0, Math.PI * 2); x.fill();
  arm(1, fur);
  x.restore();
}

let flashImg = null;   // картинка «25-го кадра» (config.js -> flash.image)
if (CFG.flash && CFG.flash.image) loadAvatar(CFG.flash.image).then(i => { flashImg = i; });
let vityaHead = null;
loadAvatar(CFG.chaser.head).then(i => { vityaHead = i; });
function drawVitya(x, px, py, o) {
  // Высота ~255. Голова большая (с фото), тело мультяшное, повернуто вправо (в сторону обезьянки).
  const ph = o.phase || 0, walk = o.walk !== false;
  const sw = walk ? Math.sin(ph) : 0;
  x.save(); x.translate(px, py);
  x.lineCap = 'round'; x.lineJoin = 'round';
  const red = '#c4202b', redD = '#931620', white = '#f7f3ea';
  const bob = walk ? Math.abs(Math.cos(ph)) * 3 : 0;
  // ноги-сапоги, носки вправо
  const leg = (a, col) => {
    const s = a * sw, hx = a * 10, fx = hx + s * 20;
    x.strokeStyle = col; x.lineWidth = 22; x.beginPath(); x.moveTo(hx, -62); x.lineTo(fx, -18); x.stroke();
    x.fillStyle = '#1b1414'; x.beginPath(); x.roundRect(fx - 13, -24, 38, 24, [8, 14, 4, 4]); x.fill();
    x.fillStyle = white; x.beginPath(); x.roundRect(fx - 14, -30, 30, 9, 4); x.fill();
  };
  leg(-1, redD);
  x.translate(0, -bob);
  x.save(); x.rotate(.07);   // лёгкий наклон вперёд, в сторону погони
  // рука сзади (видна частично)
  const armBack = o.armBack ?? (walk ? sw * .45 - .15 : 0);
  drawArm(x, -14, -122, armBack, redD, white);
  // шуба: спина ровнее, живот выпирает вправо
  x.fillStyle = red;
  x.beginPath(); x.moveTo(-34, -132);
  x.quadraticCurveTo(-46, -90, -42, -50); x.lineTo(56, -50);
  x.quadraticCurveTo(72, -92, 36, -132); x.quadraticCurveTo(0, -144, -34, -132); x.fill();
  // мех снизу и вертикальная полоса, смещённая вперёд
  x.fillStyle = white; x.beginPath(); x.roundRect(-45, -62, 104, 14, 7); x.fill();
  x.beginPath(); x.roundRect(20, -134, 15, 76, 6); x.fill();
  // ремень и пряжка спереди
  x.fillStyle = '#1b1414'; x.beginPath(); x.moveTo(-45, -95); x.lineTo(64, -95); x.lineTo(63, -82); x.lineTo(-44, -82); x.fill();
  x.fillStyle = '#e8b730'; x.fillRect(30, -97, 21, 17); x.fillStyle = '#1b1414'; x.fillRect(35, -93, 11, 9);
  x.restore();
  leg(1, red);
  // голова (фото, смотрит вправо)
  if (vityaHead) {
    const h = 165, w = h * vityaHead.naturalWidth / vityaHead.naturalHeight;
    const tilt = o.headTilt || 0;
    x.save(); x.translate(6, -120); x.rotate(tilt + .04 + sw * .03);
    x.drawImage(vityaHead, -w / 2 + 4, -h + 22, w, h);
    if (o.redEyes) drawRedEyes(x, -w / 2 + 4, -h + 22, w, h, o.t || 0);
    x.restore();
  } else {
    x.fillStyle = '#f0c8a8'; x.beginPath(); x.arc(0, -180, 55, 0, Math.PI * 2); x.fill();
  }
  // рука спереди
  const armFront = o.armFront ?? (walk ? -sw * .5 - .15 : 0);
  drawArm(x, 26, -120, armFront, red, white);
  x.restore();
}
function drawArm(x, sx, sy, ang, col, white) {
  x.save(); x.translate(sx, sy); x.rotate(ang);
  x.strokeStyle = col; x.lineWidth = 17; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, 54); x.stroke();
  x.fillStyle = white; x.beginPath(); x.roundRect(-11, 46, 22, 10, 4); x.fill();
  x.beginPath(); x.arc(0, 64, 10, 0, Math.PI * 2); x.fill();
  x.restore();
}

// ================= Тема: зима =================
const Theme = {
  layers: [], gifts: [],
  build() {
    this.layers = [makeMountains(), makeHills(), makeForest()];
    this.gifts = [];
    const palettes = [['#d9333f', '#ffd447'], ['#2f9a46', '#f3f3f3'], ['#2b6cd0', '#ffcf3a'], ['#8b3fc4', '#7ef0ff'], ['#f08a1c', '#2f9a46'], ['#e9e9e9', '#d9333f']];
    for (const [c, r] of palettes) for (const [w, h] of [[52, 46], [66, 60], [80, 52]]) this.gifts.push(makeGift(w, h, c, r));
  }
};
function tileCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function makeMountains() {
  const W = 1800, H = 300, c = tileCanvas(W, H), x = c.getContext('2d');
  const peaks = [];
  for (let i = 0; i < 9; i++) peaks.push({ px: i * W / 9 + rnd(-40, 40), h: rnd(150, 270), w: rnd(220, 340) });
  for (const off of [-W, 0, W]) for (const p of peaks) {
    const cx = p.px + off, top = H - p.h;
    const g = x.createLinearGradient(0, top, 0, H); g.addColorStop(0, '#8fa3cf'); g.addColorStop(1, '#5f73a6');
    x.fillStyle = g; x.beginPath(); x.moveTo(cx - p.w, H); x.lineTo(cx, top); x.lineTo(cx + p.w, H); x.fill();
    x.fillStyle = '#eef3ff'; x.beginPath(); x.moveTo(cx, top);
    const sx = p.w * .32, sy = p.h * .32;
    x.lineTo(cx - sx, top + sy); x.lineTo(cx - sx * .45, top + sy * .8); x.lineTo(cx - sx * .1, top + sy * 1.05);
    x.lineTo(cx + sx * .35, top + sy * .78); x.lineTo(cx + sx, top + sy); x.closePath(); x.fill();
  }
  return { canvas: c, speed: .08, y: 600 - 120 - H + 20 };
}
function drawPine(x, cx, base, h, col, snow) {
  const w = h * .42;
  x.fillStyle = '#3b2a20'; x.fillRect(cx - h * .04, base - h * .14, h * .08, h * .14);
  for (let i = 0; i < 3; i++) {
    const t = base - h * .12 - i * h * .26, tw = w * (1 - i * .24), th = h * .42;
    x.fillStyle = col; x.beginPath(); x.moveTo(cx - tw, t); x.lineTo(cx, t - th); x.lineTo(cx + tw, t); x.fill();
    x.fillStyle = snow; x.beginPath(); x.moveTo(cx - tw * .55, t - th * .45); x.lineTo(cx, t - th); x.lineTo(cx + tw * .5, t - th * .5);
    x.quadraticCurveTo(cx, t - th * .38, cx - tw * .55, t - th * .45); x.fill();
  }
}
function makeHills() {
  const W = 1600, H = 260, c = tileCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#c9d8f0'; x.beginPath(); x.moveTo(0, H);
  for (let i = 0; i <= W; i += 10) x.lineTo(i, 120 + Math.sin(i / W * Math.PI * 4) * 24 + Math.sin(i / W * Math.PI * 10) * 10);
  x.lineTo(W, H); x.fill();
  const trees = []; for (let i = 0; i < 26; i++) trees.push([rnd(0, W), rnd(50, 95)]);
  for (const off of [-W, 0, W]) for (const [tx, h] of trees) {
    const base = 130 + Math.sin(tx / W * Math.PI * 4) * 24 + Math.sin(tx / W * Math.PI * 10) * 10;
    drawPine(x, tx + off, base, h, '#3d6a78', '#e6eefb');
  }
  return { canvas: c, speed: .25, y: 600 - 120 - H + 70 };
}
function makeForest() {
  const W = 1700, H = 280, c = tileCanvas(W, H), x = c.getContext('2d');
  const trees = []; for (let i = 0; i < 14; i++) trees.push([rnd(0, W), rnd(130, 210)]);
  trees.sort((a, b) => a[1] - b[1]);
  for (const off of [-W, 0, W]) for (const [tx, h] of trees) drawPine(x, tx + off, H - 6, h, '#1f4d45', '#f4f8ff');
  x.fillStyle = '#eaf1fd'; x.beginPath(); x.moveTo(0, H);
  for (let i = 0; i <= W; i += 10) x.lineTo(i, H - 14 + Math.sin(i / W * Math.PI * 6) * 6);
  x.lineTo(W, H); x.fill();
  return { canvas: c, speed: .55, y: 600 - 120 - H + 40 };
}
function makeGift(w, h, col, rib) {
  const pad = 26, c = tileCanvas(w + pad * 2, h + pad + 6), x = c.getContext('2d');
  const ox = pad, oy = pad;
  x.fillStyle = 'rgba(0,0,0,.18)'; x.beginPath(); x.ellipse(ox + w / 2, oy + h + 1, w / 2 + 4, 5, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = col; x.beginPath(); x.roundRect(ox, oy + 8, w, h - 8, 4); x.fill();
  x.fillStyle = 'rgba(255,255,255,.12)';
  for (let i = -h; i < w; i += 16) { x.save(); x.beginPath(); x.rect(ox, oy + 8, w, h - 8); x.clip(); x.fillRect(ox + i, oy, 6, h * 2); x.restore(); }
  x.fillStyle = shade(col, -18); x.beginPath(); x.roundRect(ox - 4, oy, w + 8, 14, 4); x.fill();
  x.fillStyle = rib;
  x.fillRect(ox + w / 2 - 6, oy, 12, h); x.fillRect(ox, oy + 8 + (h - 8) / 2 - 5, w, 10);
  x.fillRect(ox - 4, oy + 3, w + 8, 8);
  // бант
  x.beginPath(); x.ellipse(ox + w / 2 - 12, oy - 6, 13, 8, -.5, 0, Math.PI * 2); x.ellipse(ox + w / 2 + 12, oy - 6, 13, 8, .5, 0, Math.PI * 2); x.fill();
  x.fillStyle = shade(rib, -25); x.beginPath(); x.arc(ox + w / 2, oy - 2, 6, 0, Math.PI * 2); x.fill();
  return { canvas: c, w, h, col, rib, pad };
}
function shade(hex, p) {
  const n = parseInt(hex.slice(1), 16);
  const f = v => clamp(Math.round(v + 255 * p / 100), 0, 255);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// ================= Игровой движок =================
const cv = $('game'), ctx = cv.getContext('2d');
let W = 1200, scale = 1, dpr = 1;
const H = 680, GROUND = 520;   // H больше 600: камера отдалена, видно дальше
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = window.innerWidth, ch = window.innerHeight;
  scale = ch / H; W = Math.max(cw / scale, 700);
  if (cw / scale < 700) scale = cw / 700;
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
}
window.addEventListener('resize', resize); resize();

let G = null;            // текущая игра
let raf = 0, lastT = 0;
const snow = [];
for (let i = 0; i < 140; i++) snow.push({ x: rnd(0, 2400), y: rnd(0, H), r: rnd(1, 3.4), s: rnd(30, 90), d: rnd(0, 6) });

function newGame() {
  const monkeyX = clamp(W * .3, 340, 520);   // левее, чтобы видеть подарки заранее
  const vityaBase = 105;
  return {
    t: 0, dist: 0, speed: 600, score: 0, lives: 3, inv: 0, shake: 0,
    mode: 'ready',                       // ready | run | caught | over
    monkey: { x: monkeyX, y: GROUND, vy: 0, onGround: true, holdT: 0, phase: 0, flash: 0 },
    vitya: { x: vityaBase, base: vityaBase, phase: 0, smashT: 1, target: vityaBase },
    obs: [], parts: [], nextGap: 700, holding: false,
    caught: null, runId: undefined, submitted: null, paused: false
  };
}
function vityaTargetX() {
  const m = G.monkey, gap = Math.max(25, (m.x - 150 - G.vitya.base) / 3);
  return G.vitya.base + (3 - G.lives) * gap;
}

function startCountdown() {
  if (!player) return toNick();
  $('resultWrap').classList.add('hidden'); $('lbWrap').classList.add('hidden');
  show(null); state = 'countdown';
  document.body.classList.add('playing');
  $('menuBg').classList.add('hidden'); $('game').classList.remove('hidden');
  resize();
  if (!Theme.layers.length) Theme.build();
  G = newGame();
  Sound.stopMusic();
  const ov = $('overlay'), cd = $('countdown');
  ov.classList.remove('hidden'); $('ctrlHint').classList.remove('hidden');
  const steps = ['3', '2', '1', 'Беги!'];
  let i = 0;
  const tick = () => {
    if (state !== 'countdown') return;
    cd.textContent = steps[i]; cd.classList.remove('pop'); void cd.offsetWidth; cd.classList.add('pop');
    if (i === 3) { setTimeout(beginRun, 350); return; }
    i++; setTimeout(tick, 1000);
  };
  tick();
  loop();
}
async function beginRun() {
  if (state !== 'countdown') return;
  $('overlay').classList.add('hidden'); $('ctrlHint').classList.add('hidden');
  state = 'game'; G.mode = 'run';
  Sound.play('game');
  const g = G;
  try {
    const r = await rpc('start_run', { p_id: player.id, p_token: player.token });
    if (r.error === 'not_found') { g.runId = 'lost'; } else g.runId = r.run_id;
  } catch { g.runId = null; }
}

function loop() {
  cancelAnimationFrame(raf);
  lastT = performance.now();
  const f = now => {
    const dt = Math.min((now - lastT) / 1000, 1 / 30); lastT = now;
    if (G && !G.paused) update(dt);
    if (G) render();
    if (state === 'countdown' || state === 'game' || state === 'over') raf = requestAnimationFrame(f);
  };
  raf = requestAnimationFrame(f);
}

// ---------- Управление ----------
function pressJump() {
  if (!G || G.mode !== 'run' || G.paused) return;
  G.holding = true;
  const m = G.monkey;
  if (m.onGround) { m.k = jumpK(G.speed); m.vy = -jumpV0(m.k); m.onGround = false; m.holdT = 0; }
}
function releaseJump() { if (G) G.holding = false; }
window.addEventListener('keydown', e => {
  if (state !== 'game' && state !== 'countdown') return;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); if (!e.repeat) pressJump(); }
  if ((e.code === 'Escape' || e.code === 'KeyP') && G && G.mode === 'run') { G.paused ? resume() : pause(); }
});
window.addEventListener('keyup', e => { if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') releaseJump(); });
cv.addEventListener('pointerdown', e => { e.preventDefault(); pressJump(); });
window.addEventListener('pointerup', releaseJump);
window.addEventListener('pointercancel', releaseJump);
document.addEventListener('visibilitychange', () => { if (document.hidden && G && G.mode === 'run' && !G.paused) pause(); });
function pause() { G.paused = true; Sound.pauseMusic(); $('pauseWrap').classList.remove('hidden'); }
function resume() { if (!G) return; $('pauseWrap').classList.add('hidden'); G.paused = false; lastT = performance.now(); Sound.resumeMusic(); }

// ---------- Обновление ----------
function update(dt) {
  const g = G, m = g.monkey, v = g.vitya;
  g.t += dt;
  for (const s of snow) { s.y += s.s * dt; s.x += Math.sin(g.t + s.d) * 12 * dt - (g.mode === 'run' ? g.speed * .15 * dt * (s.r / 3) : 0); if (s.y > H) { s.y = -5; s.x = rnd(0, W + 200); } if (s.x < -10) s.x += W + 200; }
  g.shake = Math.max(0, g.shake - dt * 2.2);
  updateParts(dt);

  if (g.mode === 'ready') { v.phase += dt * 2; return; }

  if (g.mode === 'run') {
    // разгон до 2150; после 4000 очков — супер-скорость до 2500
    if (!g.boost && g.score >= 4000) {
      g.boost = true; g.boostT = 0; g.speedFlash = 1.8; g.flashText = 'СУПЕР-СКОРОСТЬ! »»»';
      Sound.playBoostVoice();          // Витя говорит фразу
      Sound.play('boost');             // меняется фоновая музыка (если задана в config.js)
    }
    if (g.boost) g.boostT += dt;
    g.speed = Math.min(g.boost ? 2500 : 2150, g.speed + 26 * dt);
    const tier = Math.floor((g.speed - 600) / 250);
    if (tier > (g.tier || 0)) {
      g.tier = tier;
      if (!g.speedFlash) {
        g.speedFlash = 1.2; g.flashText = 'Быстрее! »»';
        g.fastCount = (g.fastCount || 0) + 1;
        if (g.fastCount === 3) Sound.playVoice('faster3');   // на третьем «Быстрее!» Витя кричит «Беги!»
      }
    }
    // через 4 секунды после старта забега — фраза «сало»
    g.runT = (g.runT || 0) + dt;
    // «25-й кадр»: с шансом flash.chance один раз за забег, между 3-й секундой и третьим «Быстрее!»
    if (g.flashAt === undefined) {
      const F = CFG.flash || {};
      g.flashAt = (flashImg && Math.random() < (F.chance ?? .2)) ? rnd(3, 27) : null;
    }
    if (g.flashAt !== null && !g.flashDone && g.runT >= g.flashAt && (g.fastCount || 0) < 3) {
      g.flashDone = true; g.flashT = (CFG.flash && CFG.flash.duration) || .12; g.flashX = rnd(W * .55, W * .88);
      if (Sound.flash) { Sound.flash.currentTime = 0; Sound.flash.play().catch(() => {}); }
    }
    if (g.flashT > 0) g.flashT -= dt;
    if (!g.saidStart && g.runT >= 4) { g.saidStart = true; Sound.playVoice('start4s'); }
    g.speedFlash = Math.max(0, (g.speedFlash || 0) - dt);
    // каждые 4000 очков (начиная с 8000) — крупная надпись по центру
    if (!g.nextMilestone) g.nextMilestone = 8000;
    if (g.score >= g.nextMilestone) { g.msValue = g.nextMilestone; g.msT = 2; g.nextMilestone += 4000; }
    g.msT = Math.max(0, (g.msT || 0) - dt);
    const dx = g.speed * dt;
    g.dist += dx;
    g.score += dx / 40;
    // прыжок
    if (!m.onGround) {
      // на большой скорости прыжок той же высоты, но быстрее, а вниз обезьянка падает ещё быстрее
      const k = m.k || 1, gUp = jumpG(k);
      let grav = m.vy < 0 ? gUp : gUp * fallMul(k);
      if (g.holding && m.vy < 0 && m.holdT < .22 / Math.pow(k, .45)) { grav = gUp * .4; m.holdT += dt; }
      m.vy += grav * dt; m.y += m.vy * dt;
      if (m.y >= GROUND) { m.y = GROUND; m.vy = 0; m.onGround = true; }
    }
    m.phase += dt * (8 + g.speed / 80);
    m.flash = Math.max(0, m.flash - dt);
    g.inv = Math.max(0, g.inv - dt);
    // Витя
    v.target = vityaTargetX();
    v.x += (v.target - v.x) * Math.min(1, dt * 2.5);
    v.phase += dt * (5 + g.speed / 150);
    v.smashT = Math.min(1, v.smashT + dt / .35);
    // препятствия
    g.nextGap -= dx;
    if (g.nextGap <= 0) spawnObstacle();
    for (const o of g.obs) o.x -= dx;
    // столкновение
    const mb = { l: m.x - 18, r: m.x + 20, t: m.y - 100, b: m.y - 4 };
    for (const o of g.obs) {
      if (o.hit) continue;
      const ob = { l: o.x + 6, r: o.x + o.w - 6, t: GROUND - o.h + 8, b: GROUND };
      if (g.inv <= 0 && mb.r > ob.l && mb.l < ob.r && mb.b > ob.t && mb.t < ob.b) {
        o.hit = true; hitPlayer(); break;
      }
    }
    // Витя ломает подарки
    for (const o of g.obs) {
      if (!o.broken && o.x <= v.x + 62) { o.broken = true; v.smashT = 0; breakGift(o); g.shake = Math.max(g.shake, .25); }
    }
    g.obs = g.obs.filter(o => !o.broken);
  } else if (g.mode === 'caught') updateCaught(dt);
}
function jumpK(speed) { return clamp(speed / 600, 1, 4.2); }
function jumpV0(k) { return 930 * Math.pow(k, .45); }
function jumpG(k) { return 2500 * Math.pow(k, .9); }       // высота v0²/2g не меняется
function fallMul(k) { return 1 + .5 * (k - 1) / 2.2; }     // чем быстрее бег, тем быстрее падение
function airDistance(speed) {
  const k = jumpK(speed), v0 = jumpV0(k), g = jumpG(k), h = v0 * v0 / (2 * g);
  return speed * (v0 / g + Math.sqrt(2 * h / (g * fallMul(k))));
}
function spawnObstacle() {
  const g = G, t = g.t;
  const sizes = Theme.gifts;
  const roll = Math.random();
  let pieces;
  if (t > 14 && roll < .28) pieces = [{ g: pick(sizes.filter(s => s.w <= 66)), dy: 0 }, { g: pick(sizes.filter(s => s.w <= 52)), dy: 1 }];   // стопка
  else if (t > 6 && roll < .58) pieces = [{ g: pick(sizes.filter(s => s.w <= 66)), dx: 0 }, { g: pick(sizes.filter(s => s.w <= 66)), dx: 1 }];  // два рядом
  else pieces = [{ g: pick(sizes) }];
  let w = 0, h = 0;
  const parts = [];
  if (pieces.length === 2 && pieces[1].dy) {
    const a = pieces[0].g, b = pieces[1].g;
    parts.push({ g: a, ox: 0, oy: 0 }, { g: b, ox: (a.w - b.w) / 2, oy: a.h - 2 });
    w = a.w; h = a.h + b.h - 2;
  } else if (pieces.length === 2) {
    const a = pieces[0].g, b = pieces[1].g;
    parts.push({ g: a, ox: 0, oy: 0 }, { g: b, ox: a.w + 2, oy: 0 });
    w = a.w + b.w + 2; h = Math.max(a.h, b.h);
  } else { parts.push({ g: pieces[0].g, ox: 0, oy: 0 }); w = pieces[0].g.w; h = pieces[0].g.h; }
  g.obs.push({ x: W + 40, w, h, parts, hit: false, broken: false });
  const s = g.speed;
  // иногда два препятствия подряд с коротким разрывом — нужно прыгать дважды
  const air = airDistance(s);   // сколько пролетает обезьянка за обычный прыжок
  // расстояние до следующего препятствия — случайно: то вплотную, то средне, то длинная передышка
  const r = Math.random();
  if (t > 10 && r < .25) g.nextGap = air + rnd(s * .17, s * .3) + 100 + w;          // впритык: прыгать дважды быстро
  else if (r < .7) g.nextGap = air + rnd(s * .3, s * .75) + 120 + w;                 // обычно
  else g.nextGap = air + rnd(s * .75, s * 1.5) + 160 + w;                            // длинная пауза
}
function hitPlayer() {
  const g = G;
  g.lives--; g.inv = 1.4; g.monkey.flash = 1.4; g.shake = .5;
  burst(g.monkey.x, g.monkey.y - 50, ['#ffffff', '#ffd447', '#ff6b6b'], 14, 260);
  Sound.playVoice('hit');   // звук, когда обезьянка теряет жизнь
  if (g.lives <= 0) startCaught();
}
function breakGift(o) {
  for (const p of o.parts) {
    const cx = o.x + p.ox + p.g.w / 2, cy = GROUND - p.oy - p.g.h / 2;
    burst(cx, cy, [p.g.col, p.g.col, p.g.rib, '#ffffff'], 16, 380, true);
  }
}
function burst(x0, y0, cols, n, sp, rect) {
  for (let i = 0; i < n; i++) {
    const a = rnd(-Math.PI, 0), s = rnd(sp * .3, sp);
    G.parts.push({ x: x0, y: y0, vx: Math.cos(a) * s - (G.mode === 'run' ? G.speed * .3 : 0), vy: Math.sin(a) * s, life: rnd(.6, 1.1), t: 0,
      col: pick(cols), w: rect ? rnd(5, 11) : rnd(3, 6), h: rect ? rnd(3, 7) : 0, rot: rnd(0, 6), vr: rnd(-10, 10) });
  }
}
function updateParts(dt) {
  for (const p of G.parts) { p.t += dt; p.vy += 1100 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; if (p.y > GROUND + 4) { p.y = GROUND + 4; p.vx *= .6; p.vy *= -.25; } }
  G.parts = G.parts.filter(p => p.t < p.life);
}

// ---------- Поимка ----------
function startCaught() {
  const g = G;
  g.mode = 'caught'; g.holding = false;
  g.caught = { t: 0, vx0: g.vitya.x, slammed: false, textShown: false, panelShown: false, startSpeed: g.speed };
  Sound.stopMusic();
}
function updateCaught(dt) {
  const g = G, c = g.caught, m = g.monkey, v = g.vitya;
  c.t += dt;
  // мир останавливается
  g.speed = Math.max(0, c.startSpeed * (1 - c.t / .5));
  const dx = g.speed * dt; for (const o of g.obs) o.x -= dx;
  // обезьянка падает на землю
  if (c.t < .9) {
    if (!m.onGround) { m.vy += 2500 * dt; m.y += m.vy * dt; if (m.y >= GROUND) { m.y = GROUND; m.onGround = true; } }
    m.phase += dt * 4;
  }
  // Витя подходит
  const grabX = m.x - 92;
  if (c.t < .9) { v.x = lerp(c.vx0, grabX, ease(clamp(c.t / .9, 0, 1))); v.phase += dt * 9; }
  else v.x = grabX;
  // подарки рядом ломаются
  for (const o of g.obs) if (!o.broken && o.x <= v.x + 62) { o.broken = true; breakGift(o); }
  g.obs = g.obs.filter(o => !o.broken);
  // удар
  if (c.t >= 1.42 && !c.slammed) {
    c.slammed = true; g.shake = 1;
    burst(m.x + 20, GROUND - 6, ['#ffffff', '#e6eefb', '#cfe0ff'], 40, 520);
    Sound.playFatality();
    submitScore();
  }
  if (c.t >= 1.9 && !c.textShown) c.textShown = true;
  if (c.t >= 3.4 && !c.panelShown) { c.panelShown = true; showResult(); }
}
async function submitScore() {
  const g = G, score = Math.floor(g.score);
  g.submitted = 'pending';
  try {
    for (let i = 0; i < 20 && g.runId === undefined; i++) await new Promise(r => setTimeout(r, 100));
    if (!g.runId || g.runId === 'lost') throw new Error(g.runId === 'lost' ? 'lost' : 'norun');
    const r = await rpc('submit_score', { p_id: player.id, p_token: player.token, p_run: g.runId, p_score: score });
    if (r.error) throw new Error(r.error);
    me = { best: r.best, rank: r.rank, total: r.total };
    g.submitted = r;
  } catch (e) { g.submitted = { error: e.message }; }
  if (g.caught && g.caught.panelShown) fillResult();
}
function showResult() {
  state = 'over';
  $('resultWrap').classList.remove('hidden');
  $('resScore').textContent = Math.floor(G.score);
  $('resRecord').classList.add('hidden');
  $('resInfo').textContent = 'Сохраняю результат...';
  fillResult();
}
function fillResult() {
  const s = G.submitted;
  if (!s || s === 'pending') return;
  if (s.error) {
    if (s.error === 'lost' || s.error === 'not_found') {
      $('resInfo').innerHTML = 'Твой ник больше не найден (возможно, начался новый сезон).<br>Введи ник заново.';
      LS.del('gp_player'); player = null;
      $('againBtn').classList.add('hidden'); $('resLbBtn').classList.add('hidden');
      $('menuBtn').textContent = 'Ввести ник'; $('menuBtn').onclick = () => { resetResultButtons(); toNick(); };
      return;
    }
    $('resInfo').textContent = 'Не удалось сохранить результат (нет связи).';
    return;
  }
  $('resRecord').classList.toggle('hidden', !s.record);
  $('resInfo').innerHTML = `Рекорд: ${s.best} · Место: ${s.rank} из ${s.total}`;
}
function resetResultButtons() {
  $('againBtn').classList.remove('hidden'); $('resLbBtn').classList.remove('hidden');
  $('menuBtn').textContent = 'В меню'; $('menuBtn').onclick = null;
}

// ---------- Отрисовка ----------
function render() {
  const g = G, m = g.monkey, v = g.vitya;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sh = g.shake > 0 ? g.shake * 12 : 0;
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, rnd(-sh, sh) * scale * dpr, rnd(-sh, sh) * scale * dpr);
  // небо
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, '#1d2550'); sky.addColorStop(.45, '#4a5a9a'); sky.addColorStop(.8, '#a9b9e2'); sky.addColorStop(1, '#dfe7f7');
  ctx.fillStyle = sky; ctx.fillRect(-20, -20, W + 40, H + 40);
  // луна и звёзды
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  for (let i = 0; i < 40; i++) { const sx = (i * 137.5 % 1) * 0 + (i * 211) % W, sy = (i * 97) % 180; ctx.globalAlpha = .3 + .5 * Math.abs(Math.sin(g.t * .8 + i)); ctx.fillRect(sx, sy, 2, 2); }
  ctx.globalAlpha = 1;
  const mg = ctx.createRadialGradient(W * .78, 95, 10, W * .78, 95, 90); mg.addColorStop(0, 'rgba(255,250,225,.55)'); mg.addColorStop(1, 'rgba(255,250,225,0)');
  ctx.fillStyle = mg; ctx.fillRect(W * .78 - 90, 5, 180, 180);
  ctx.fillStyle = '#fff8e0'; ctx.beginPath(); ctx.arc(W * .78, 95, 34, 0, Math.PI * 2); ctx.fill();
  // слои
  for (const L of Theme.layers) {
    const cw = L.canvas.width, off = -((g.dist * L.speed) % cw);
    for (let xx = off; xx < W; xx += cw) ctx.drawImage(L.canvas, xx, L.y);
  }
  // земля
  const gg = ctx.createLinearGradient(0, GROUND - 10, 0, H); gg.addColorStop(0, '#ffffff'); gg.addColorStop(1, '#c8d8f2');
  ctx.fillStyle = gg; ctx.fillRect(-20, GROUND - 4, W + 40, H - GROUND + 30);
  ctx.fillStyle = 'rgba(150,175,220,.45)';
  const go = -(g.dist % 160);
  for (let xx = go; xx < W + 160; xx += 160) { ctx.beginPath(); ctx.ellipse(xx + 40, GROUND + 30, 46, 5, 0, 0, Math.PI * 2); ctx.ellipse(xx + 120, GROUND + 55, 30, 4, 0, 0, Math.PI * 2); ctx.fill(); }
  // «25-й кадр»: полупрозрачно на заднем плане, на мгновение
  if (g.flashT > 0 && flashImg) {
    const fh = 300, fw = fh * flashImg.naturalWidth / flashImg.naturalHeight;
    ctx.save(); ctx.globalAlpha = (CFG.flash && CFG.flash.opacity) || .55;
    ctx.drawImage(flashImg, g.flashX - fw / 2, GROUND - fh + 10, fw, fh);
    ctx.restore();
  }
  // подарки
  for (const o of g.obs) for (const p of o.parts) {
    const gi = p.g; ctx.drawImage(gi.canvas, o.x + p.ox - gi.pad, GROUND - p.oy - gi.h - gi.pad + 4);
  }
  // Витя
  const vOpts = { phase: v.phase, redEyes: !!g.boost, t: g.t };
  if (g.mode === 'run' && v.smashT < 1) {
    const s = v.smashT; vOpts.armFront = s < .4 ? lerp(-.2, -2.7, s / .4) : lerp(-2.7, -.7, (s - .4) / .6);
  }
  let monkeyPose = null;
  if (g.mode === 'caught') {
    const c = g.caught.t;
    if (c >= .9) vOpts.walk = false;
    if (c >= .9 && c < 1.3) { const k = ease((c - .9) / .4); vOpts.armFront = lerp(0, -2.9, k); vOpts.armBack = lerp(0, -2.9, k); vOpts.headTilt = -.08 * k;
      monkeyPose = { x: lerp(m.x, v.x + 12, k), y: lerp(GROUND, GROUND - 235, k), rot: lerp(0, -.4, k), pose: 'held' }; }
    else if (c >= 1.3 && c < 1.42) { const k = (c - 1.3) / .12; vOpts.armFront = lerp(-2.9, -1.0, k); vOpts.armBack = lerp(-2.9, -.9, k); vOpts.headTilt = .12 * k;
      monkeyPose = { x: lerp(v.x + 12, v.x + 112, k), y: lerp(GROUND - 235, GROUND + 6, k * k), rot: lerp(-.4, 1.57, k), pose: 'held' }; }
    else if (c >= 1.42) { vOpts.armFront = -1.0; vOpts.armBack = -.9; vOpts.headTilt = .1; monkeyPose = { x: v.x + 112, y: GROUND + 6, rot: 1.57, pose: 'stand', lying: true }; }
  }
  // обезьянка (если не в руках — рисуем до Вити, если в руках — после)
  const drawM = () => {
    if (monkeyPose) {
      drawMonkey(ctx, monkeyPose.x, monkeyPose.y, { pose: monkeyPose.pose, rot: monkeyPose.rot, face: avatarImg, phase: 0 });
      if (monkeyPose.lying) drawStars(monkeyPose.x + 86, GROUND - 50, g.t);
    } else {
      if (m.flash > 0 && Math.floor(m.flash * 12) % 2 === 0) return;
      drawMonkey(ctx, m.x, m.y, { phase: m.phase, pose: m.onGround ? (g.mode === 'run' ? 'run' : 'stand') : 'jump', face: avatarImg });
    }
  };
  // тени
  ctx.fillStyle = 'rgba(40,60,110,.22)';
  ctx.beginPath(); ctx.ellipse(v.x, GROUND + 2, 52, 8, 0, 0, Math.PI * 2); ctx.fill();
  if (!monkeyPose) { const k = clamp(1 - (GROUND - m.y) / 260, .35, 1); ctx.beginPath(); ctx.ellipse(m.x, GROUND + 2, 26 * k, 5 * k, 0, 0, Math.PI * 2); ctx.fill(); }
  const held = monkeyPose && !monkeyPose.lying;
  if (!held) drawM();
  drawVitya(ctx, v.x, GROUND, vOpts);
  if (held) drawM();
  // частицы
  for (const p of g.parts) {
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1); ctx.fillStyle = p.col;
    if (p.h) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.w, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  // снег
  ctx.fillStyle = '#fff';
  for (const s of snow) { if (s.x > W + 10) continue; ctx.globalAlpha = .5 + s.r / 7; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); }
  ctx.globalAlpha = 1;
  // полосы скорости
  if (g.mode === 'run' && g.speed > 900) {
    const a = clamp((g.speed - 900) / 1000, 0, .5);
    ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const yy = 120 + ((i * 53) % 380), len = 60 + (i % 4) * 40, xx = W - ((g.dist * (1.4 + (i % 3) * .3) + i * 211) % (W + 300));
      ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx + len, yy); ctx.stroke();
    }
  }
  // красный эффект супер-скорости
  if (g.boost) drawBoostOverlay(g);
  // HUD
  drawHud();
  // надпись «8 000!», «12 000!» … по центру экрана
  if (g.msT > 0 && g.mode === 'run') drawMilestone(g);
  // надпись поимки
  if (g.mode === 'caught' && g.caught.textShown) drawCaughtText(g.caught.t - 1.9);
}
// ---------- Супер-скорость: красные глаза Вити и красная рамка экрана ----------
function drawRedEyes(x, ix, iy, w, h, t) {
  const eyes = (CFG.chaser.eyes || []), r = (CFG.chaser.eyeSize || .022) * w;
  const pulse = .75 + .25 * Math.sin(t * 8);
  for (const [fx, fy] of eyes) {
    const ex = ix + fx * w, ey = iy + fy * h;
    const gl = x.createRadialGradient(ex, ey, 0, ex, ey, r * 4.5);
    gl.addColorStop(0, `rgba(255,40,30,${.7 * pulse})`); gl.addColorStop(1, 'rgba(255,0,0,0)');
    x.fillStyle = gl; x.beginPath(); x.arc(ex, ey, r * 4.5, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#ff1a1a'; x.beginPath(); x.arc(ex, ey, r * 1.15, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#ffd0c0'; x.beginPath(); x.arc(ex - r * .3, ey - r * .3, r * .35, 0, Math.PI * 2); x.fill();
  }
}
function drawBoostOverlay(g) {
  const k = Math.min(1, (g.boostT || 0) / 1.2);            // плавное появление
  const pulse = .5 + .5 * Math.sin(g.t * 3);
  ctx.save(); ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  const cx = W / 2, cy = H / 2, R = Math.hypot(W, H) / 2;
  const v = ctx.createRadialGradient(cx, cy, R * .45, cx, cy, R);
  v.addColorStop(0, 'rgba(200,0,20,0)');
  v.addColorStop(1, `rgba(200,0,20,${(.28 + .08 * pulse) * k})`);
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = `rgba(255,30,40,${.05 * k})`; ctx.fillRect(0, 0, W, H);   // лёгкий общий оттенок
  ctx.restore();
}
function drawMilestone(g) {
  const T2 = 2 - g.msT;                                   // сколько секунд прошло с появления
  const pop = T2 < .25 ? ease(T2 / .25) : 1;               // быстрое появление
  const fade = g.msT < .5 ? g.msT / .5 : 1;                // плавное исчезновение
  const s = lerp(2.2, 1, pop) * (1 + .03 * Math.sin(T2 * 12));
  const num = g.msValue.toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
  ctx.save(); ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  ctx.globalAlpha = fade;
  ctx.translate(W / 2, H * .4); ctx.scale(s, s);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // подложка-свечение, чтобы надпись читалась на любом фоне
  const gl = ctx.createRadialGradient(0, 0, 10, 0, 0, 260);
  gl.addColorStop(0, 'rgba(0,0,0,.45)'); gl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gl; ctx.fillRect(-300, -140, 600, 280);
  ctx.font = '900 96px Rubik, sans-serif';
  ctx.lineWidth = 14; ctx.strokeStyle = '#2a0508'; ctx.strokeText(num, 0, -8);
  const gr = ctx.createLinearGradient(0, -50, 0, 40); gr.addColorStop(0, '#fff6b0'); gr.addColorStop(.5, '#ffd447'); gr.addColorStop(1, '#ff8a1f');
  ctx.fillStyle = gr; ctx.fillText(num, 0, -8);
  ctx.font = '900 34px Rubik, sans-serif';
  ctx.lineWidth = 8; ctx.strokeText('ОЧКОВ!', 0, 58);
  ctx.fillStyle = '#ffffff'; ctx.fillText('ОЧКОВ!', 0, 58);
  ctx.restore();
}
function drawStars(x, y, t) {
  ctx.fillStyle = '#ffd447';
  for (let i = 0; i < 4; i++) {
    const a = t * 4 + i * Math.PI / 2, sx = x + Math.cos(a) * 28, sy = y + Math.sin(a) * 9;
    star(sx, sy, 8);
  }
}
function star(x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * .45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath(); ctx.fill();
}
function heart(x, y, s, full) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.beginPath(); ctx.moveTo(0, 6);
  ctx.bezierCurveTo(-14, -4, -8, -16, 0, -8); ctx.bezierCurveTo(8, -16, 14, -4, 0, 6); ctx.closePath();
  ctx.fillStyle = full ? '#e8283a' : 'rgba(255,255,255,.25)'; ctx.fill();
  ctx.lineWidth = 1.6; ctx.strokeStyle = full ? '#7a0f18' : 'rgba(0,0,0,.35)'; ctx.stroke();
  if (full) { ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.arc(-4.5, -6, 2.2, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}
function drawHud() {
  const g = G;
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  for (let i = 0; i < 3; i++) heart(42 + i * 50, 44, 2.2, i < g.lives);
  ctx.font = '900 40px Rubik, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const sc = String(Math.floor(g.score)).padStart(5, '0');
  ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(20,20,50,.65)'; ctx.strokeText(sc, W / 2, 22);
  ctx.fillStyle = '#fff'; ctx.fillText(sc, W / 2, 22);
  if (g.speedFlash > 0 && g.mode === 'run') {
    const k = Math.min(1, g.speedFlash / 1.2);
    ctx.save(); ctx.globalAlpha = Math.min(1, k * 2); ctx.translate(W / 2, 150); ctx.scale(1 + (1 - k) * .4, 1 + (1 - k) * .4);
    ctx.font = '900 46px Rubik, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 8; ctx.strokeStyle = '#2a0508'; ctx.strokeText(g.flashText || 'Быстрее! »»', 0, 0);
    ctx.fillStyle = g.boost && g.flashText !== 'Быстрее! »»' ? '#ff5a3c' : '#ffd447'; ctx.fillText(g.flashText || 'Быстрее! »»', 0, 0); ctx.restore();
  }
  if (me && me.best > 0) {
    ctx.font = '700 18px Rubik, sans-serif'; ctx.lineWidth = 4; const t = `Рекорд: ${me.best}`;
    ctx.strokeText(t, W / 2, 68); ctx.fillStyle = '#ffe9a0'; ctx.fillText(t, W / 2, 68);
  }
}
function drawCaughtText(t) {
  const k = clamp(t / .35, 0, 1), s = lerp(2.2, 1, ease(k));
  ctx.save(); ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  ctx.globalAlpha = k;
  ctx.translate(W / 2, 190); ctx.scale(s, s);
  ctx.font = '900 64px Rubik, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const txt = CFG.season.caughtText, emo = CFG.season.caughtEmoji || '';
  const tw = ctx.measureText(txt).width, ew = emo ? 84 : 0, total = tw + ew;
  const maxW = W * .9; if (total > maxW) ctx.scale(maxW / total, maxW / total);
  const tx = -total / 2 + tw / 2;
  ctx.lineWidth = 12; ctx.strokeStyle = '#2a0508'; ctx.strokeText(txt, tx, 6);
  const gr = ctx.createLinearGradient(0, -34, 0, 34); gr.addColorStop(0, '#ffdf5c'); gr.addColorStop(.5, '#ff6a1f'); gr.addColorStop(1, '#c4101c');
  ctx.fillStyle = gr; ctx.fillText(txt, tx, 0);
  if (emo) {   // смайлик отдельно, без обводки, слегка покачивается
    ctx.save(); ctx.translate(total / 2 - ew / 2 + 6, 2); ctx.rotate(Math.sin(t * 10) * .15);
    ctx.font = '64px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; ctx.fillStyle = '#ffcc33';
    ctx.fillText(emo, 0, 0); ctx.restore();
  }
  ctx.restore();
}

// ================= Старт =================
async function boot() {
  avatarImg = await loadAvatar(avatarURL);
  if (!player || !avatarImg) { if (!avatarImg) avatarURL = null; return toNick(); }
  try {
    const r = await rpc('get_me', { p_id: player.id, p_token: player.token });
    if (r.error) {
      LS.del('gp_player'); const old = player.nick; player = null;
      $('nickInput').value = old;
      return toNick('Начался новый сезон или ник освобождён. Введи ник заново');
    }
    me = r; player.nick = r.nick; LS.set('gp_player', player);
    toMenu();
  } catch (e) {
    me = null; toMenu(); netError('Нет связи с сервером. Таблица и рекорды временно недоступны');
  }
}
boot();
})();
