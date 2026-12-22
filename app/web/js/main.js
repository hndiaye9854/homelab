import { UPGRADES, SHIFT_SECONDS, ROLLBACK_COOLDOWN, createGame, step, choose, clock, comboMultiplier, xpForLevel } from './sim.js';
import { createRenderer } from './render.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
const renderer = createRenderer($('game'));
const touch = matchMedia('(pointer: coarse)').matches;
const fmt = (n) => n.toLocaleString('fr-FR');

let game = createGame(Date.now());
let screen = 'menu'; // menu | play | pause | levelup | end
let rollbackPressed = false, last = 0, endT = 0, alertT = 0, submitted = false, chooseAt = 0;
const keys = new Set();
const stick = { id: null, x0: 0, y0: 0, x: 0, y: 0 };
document.body.classList.toggle('touch', touch);

function show(name) {
  screen = name;
  for (const p of document.querySelectorAll('.screen')) p.hidden = p.id !== name;
  $('hud').hidden = name === 'menu';
  keys.clear();
  stick.id = null; stick.x = stick.y = 0;
}
function start() {
  audio.unlock();
  game = createGame(Date.now());
  renderer.clear();
  submitted = false; endT = 0; alertT = 0; last = 0;
  $('alert').hidden = true;
  $('upgrades').replaceChildren();
  show('play');
  document.activeElement?.blur();
}
const pause = () => { if (screen === 'play') { show('pause'); $('resume').focus(); } };
const resume = () => { if (screen === 'pause') { audio.unlock(); show('play'); } };

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text; // textContent : un pseudo ne peut pas injecter de HTML
  return n;
}

function openLevelup() {
  $('cards').replaceChildren(...game.choices.map((k, i) => {
    const u = UPGRADES[k], have = game.up[k] || 0;
    const b = el('button', 'card');
    b.type = 'button';
    b.append(el('span', 'icon', u.icon), el('strong', '', u.name), el('span', 'desc', u.text),
      el('span', 'lvl', have ? `Niveau ${have} → ${have + 1}` : 'Nouveau'), el('kbd', '', String(i + 1)));
    b.addEventListener('click', () => pick(i));
    return b;
  }));
  show('levelup');
  chooseAt = performance.now() + 250; // évite un choix involontaire en plein combat
}
function pick(i) {
  if (screen !== 'levelup' || performance.now() < chooseAt || !choose(game, i)) return;
  $('upgrades').replaceChildren(...Object.entries(game.up).map(([k, n]) => {
    const c = el('span', 'chip', `${UPGRADES[k].icon} ${n}`);
    c.title = UPGRADES[k].name;
    return c;
  }));
  if (game.status === 'levelup') openLevelup(); else show('play');
}

function openEnd() {
  const won = game.status === 'won';
  const best = Number(localStorage.getItem('best') || 0);
  if (game.score > best) localStorage.setItem('best', String(game.score));
  $('end-title').textContent = won ? 'Bon week-end !' : 'Astreinte tout le week-end';
  $('end-text').textContent = won ? 'Le Monolithe est migré, la prod tient debout. Tu peux fermer ton ordinateur.' : `La prod est tombée à ${clock(game)}. On ne déploie pas le vendredi…`;
  $('end-score').textContent = fmt(game.score);
  $('end-best').textContent = game.score > best ? 'Nouveau record personnel' : `Ton record : ${fmt(best)}`;
  $('end-stats').textContent = `${fmt(game.kills)} incidents résolus · niveau ${game.level} · meilleure série ${game.bestCombo}`;
  $('name').value = localStorage.getItem('name') || '';
  $('save').hidden = false;
  $('save-msg').textContent = '';
  show('end');
  loadScores($('end-board'));
}

async function loadScores(list, mine) {
  try {
    const res = await fetch('api/scores');
    if (!res.ok) throw new Error(res.status);
    const rows = await res.json();
    if (!rows.length) { list.replaceChildren(el('li', 'empty', 'Aucun score. La première place est libre.')); return; }
    list.replaceChildren(...rows.map((r) => {
      const li = el('li', r.id === mine ? 'mine' : '');
      li.append(el('span', '', r.name), el('span', '', `${r.won ? '★ ' : ''}${fmt(r.score)}`));
      return li;
    }));
  } catch {
    list.replaceChildren(el('li', 'empty', 'Classement indisponible pour le moment.'));
  }
}

$('save').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const name = $('name').value.trim();
  if (!name || submitted) return;
  submitted = true;
  try {
    const res = await fetch('api/scores', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, score: game.score, seconds: Math.round(game.t), kills: game.kills, won: game.status === 'won' }),
    });
    if (!res.ok) throw new Error(res.status);
    const saved = await res.json();
    localStorage.setItem('name', name);
    $('save').hidden = true;
    $('save-msg').textContent = 'Score enregistré.';
    loadScores($('end-board'), saved.id);
  } catch {
    submitted = false;
    $('save-msg').textContent = 'Score non enregistré. Réessaie dans un instant.';
  }
});

$('start').addEventListener('click', start);
$('again').addEventListener('click', start);
$('resume').addEventListener('click', resume);
$('home').addEventListener('click', () => { game = createGame(Date.now()); renderer.clear(); show('menu'); loadScores($('menu-board')); });
$('pause-btn').addEventListener('click', pause);
$('rollback').addEventListener('pointerdown', (e) => { e.preventDefault(); rollbackPressed = true; });
const mute = () => { const m = audio.toggleMute(); $('mute').textContent = m ? 'Son coupé' : 'Son activé'; };
$('mute').textContent = audio.muted ? 'Son coupé' : 'Son activé';
$('mute').addEventListener('click', mute);

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (screen === 'play' && (e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyP' || e.code === 'Escape') { if (screen === 'pause') resume(); else pause(); }
  else if (e.key.toLowerCase() === 'm') mute();
  else if (e.code === 'Space' && screen === 'play') rollbackPressed = true;
  else if (screen === 'levelup') { const m = /^(?:Digit|Numpad)([123])$/.exec(e.code); if (m) pick(m[1] - 1); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// Tactile : le joystick apparaît là où le doigt se pose.
const cv = $('game');
cv.addEventListener('pointerdown', (e) => {
  if (screen !== 'play' || stick.id !== null) return;
  stick.id = e.pointerId; stick.x0 = e.clientX; stick.y0 = e.clientY; stick.x = stick.y = 0;
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stick.id) return;
  const dx = e.clientX - stick.x0, dy = e.clientY - stick.y0, d = Math.max(50, Math.hypot(dx, dy));
  stick.x = dx / d; stick.y = dy / d;
});
for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, (e) => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; } });

function input() {
  const on = (...c) => (c.some((k) => keys.has(k)) ? 1 : 0);
  // `code` désigne la position physique : WASD et ZQSD marchent tous les deux.
  const x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + stick.x;
  const y = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') + stick.y;
  const r = rollbackPressed;
  rollbackPressed = false;
  return { x, y, rollback: r };
}

function hud() {
  const p = game.player;
  $('hp').style.transform = `scaleX(${p.hp / p.maxHp})`;
  $('hp-text').textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
  $('xp').style.transform = `scaleX(${Math.min(1, game.xp / xpForLevel(game.level))})`;
  $('level').textContent = `Niveau ${game.level}`;
  $('clock').textContent = clock(game);
  $('score').textContent = fmt(game.score);
  $('combo').textContent = game.combo >= 15 ? `Série ${game.combo} · x${comboMultiplier(game).toLocaleString('fr-FR')}` : '';
  $('rollback').classList.toggle('ready', game.rollbackT <= 0);
  $('rollback-fill').style.transform = `scaleY(${1 - game.rollbackT / ROLLBACK_COOLDOWN})`;
}

// Partie de démonstration, muette, derrière le menu.
function demo(dt) {
  if (game.t > 90) game = createGame(Date.now());
  game.player.hp = game.player.maxHp;
  if (game.status === 'levelup') choose(game, 0);
  step(game, { x: Math.cos(game.t * 0.7), y: Math.sin(game.t * 0.7) }, Math.min(dt, 0.02));
  game.events.forEach(renderer.handle);
  game.events.length = 0;
}

function frame(now) {
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
  last = now;
  if (screen === 'play') {
    // Découpé en petits pas : le jeu reste juste même si l'affichage ralentit.
    const i = input(), n = Math.max(1, Math.ceil(dt / 0.018));
    for (let k = 0; k < n; k++) step(game, { ...i, rollback: i.rollback && k === 0 }, dt / n);
    for (const e of game.events) {
      renderer.handle(e);
      audio.play(e.t);
      if (e.t === 'alert') { $('alert').textContent = e.text; $('alert').hidden = false; alertT = 3; }
    }
    game.events.length = 0;
    alertT -= dt;
    if (alertT <= 0) $('alert').hidden = true;
    audio.music(game.t / SHIFT_SECONDS);
    hud();
    if (game.status === 'levelup') openLevelup();
    else if (game.status !== 'play') { endT += dt; if (endT > 1.5) openEnd(); }
  }
  if (screen === 'menu') demo(dt);
  renderer.draw(game, screen === 'play' || screen === 'menu' ? dt : 0);
  requestAnimationFrame(frame);
}

async function loadInfo() {
  try {
    const i = await (await fetch('api/info')).json();
    $('info').textContent = `version ${i.version} · servi par ${i.instance}`;
  } catch { /* information facultative */ }
}

show('menu');
loadInfo();
loadScores($('menu-board'));
requestAnimationFrame(frame);
