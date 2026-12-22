// Moteur du jeu : aucune dépendance au navigateur, donc testable avec Node.
// Le rendu et le son lisent l'état et la liste `events` produite à chaque pas.

export const SHIFT_SECONDS = 300; // 17:00 -> 18:00
export const ROLLBACK_COOLDOWN = 12;
const REWIND_SECONDS = 3;
const MAX_ENEMIES = 260;
const COMBO_WINDOW = 1.4;

export const ENEMIES = {
  bug:     { name: 'Bug',            hp: 10, speed: 100,  r: 13, dmg: 9,  xp: 1, score: 10 },
  latency: { name: 'Latence',        hp: 9,  speed: 155, r: 11, dmg: 7,  xp: 1, score: 15 },
  leak:    { name: 'Fuite mémoire',  hp: 42, speed: 66,  r: 17, dmg: 14, xp: 4, score: 40 },
  fork:    { name: 'Fork bomb',      hp: 26, speed: 92,  r: 16, dmg: 10, xp: 2, score: 25 },
  packet:  { name: 'Paquet DDoS',    hp: 6,  speed: 118,  r: 9,  dmg: 6,  xp: 1, score: 8 },
  hotfix:  { name: 'Hotfix non testé', hp: 650,  speed: 84, r: 40, dmg: 20, xp: 25, score: 1000, boss: true },
  monolith:{ name: 'Le Monolithe',   hp: 2600, speed: 78, r: 62, dmg: 28, xp: 0,  score: 5000, boss: true },
};

export const UPGRADES = {
  replicas: { name: 'Replicas',       icon: '+1', max: 4, text: 'Un projectile de plus à chaque tir.' },
  pipeline: { name: 'Pipeline CI/CD', icon: '>>', max: 5, text: 'Cadence de tir +22 %.' },
  cpu:      { name: 'Limite CPU',     icon: '%',  max: 5, text: 'Dégâts des tirs +30 %.' },
  balancer: { name: 'Load balancer',  icon: '->', max: 3, text: 'Les tirs traversent un ennemi de plus.' },
  sidecar:  { name: 'Sidecar',        icon: '@',  max: 4, text: 'Un conteneur tourne autour de toi et percute les bugs.' },
  firewall: { name: 'Pare-feu',       icon: '#',  max: 4, text: 'Une zone brûle tout ce qui approche.' },
  chaos:    { name: 'Chaos Monkey',   icon: '!',  max: 4, text: 'La foudre tombe sur des ennemis au hasard.' },
  cache:    { name: 'Cache Redis',    icon: '[]', max: 3, text: 'Ramasse l’expérience de plus loin.' },
  fiber:    { name: 'Fibre optique',  icon: '~',  max: 3, text: 'Vitesse de déplacement +12 %.' },
  memory:   { name: 'RAM ajoutée',    icon: 'Gi', max: 4, text: 'Vie maximale +25, et 40 points de vie rendus.' },
  probe:    { name: 'Liveness probe', icon: 'ok', max: 3, text: 'Régénère ta vie en continu.' },
};

// Générateur pseudo-aléatoire à graine : une même graine donne la même partie.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const xpForLevel = (level) => Math.round(5 + (level - 1) * 3.2 + Math.max(0, level - 12) * 4);

export function createGame(seed = 1) {
  return {
    rand: rng(seed), status: 'play', t: 0, score: 0, kills: 0,
    combo: 0, comboT: 0, bestCombo: 0,
    level: 1, xp: 0, choices: [], pendingLevels: 0, up: {},
    player: { x: 0, y: 0, r: 15, hp: 100, maxHp: 100, hurtT: 0, fx: 1, fy: 0, moving: false },
    enemies: [], bolts: [], shots: [], gems: [], events: [],
    fireT: 0, chaosT: 2, spawnT: 0, orbit: 0,
    rollbackT: 0, history: [], historyT: 0,
    waves: [
      { at: 75, type: 'ddos', n: 26 }, { at: 120, type: 'hotfix' }, { at: 165, type: 'ddos', n: 36 },
      { at: 210, type: 'hotfix' }, { at: 255, type: 'ddos', n: 46 }, { at: SHIFT_SECONDS, type: 'monolith' },
    ],
    spawnR: 780, nextId: 1,
  };
}

const lvl = (s, k) => s.up[k] || 0;
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const comboMultiplier = (s) => 1 + Math.min(4, Math.floor(s.combo / 15) * 0.5);
export const auraRadius = (s) => (lvl(s, 'firewall') ? 66 + lvl(s, 'firewall') * 20 : 0);
export const pickupRadius = (s) => 78 * (1 + 0.5 * lvl(s, 'cache'));

export function sidecars(s) {
  const n = lvl(s, 'sidecar');
  return Array.from({ length: n }, (_, i) => {
    const a = s.orbit + (i / n) * Math.PI * 2;
    return { x: s.player.x + Math.cos(a) * 88, y: s.player.y + Math.sin(a) * 88, r: 13 };
  });
}

function spawn(s, type, x, y) {
  const d = ENEMIES[type];
  if (!d.boss && s.enemies.length >= MAX_ENEMIES) return;
  if (x === undefined) {
    const a = s.rand() * Math.PI * 2;
    x = s.player.x + Math.cos(a) * s.spawnR;
    y = s.player.y + Math.sin(a) * s.spawnR;
  }
  let hp = d.hp * (1 + s.t / 110);
  if (type === 'hotfix') hp = d.hp * (s.t > 180 ? 2.6 : 1);
  if (type === 'monolith') hp = d.hp;
  s.enemies.push({ id: s.nextId++, type, x, y, r: d.r, hp, maxHp: hp, speed: d.speed * (0.9 + s.rand() * 0.2),
    age: s.rand() * 6, flash: 0, orbT: 0, shootT: 2.5, vx: 0, vy: 0 });
}

function pickType(s) {
  const r = s.rand();
  if (s.t > 140 && r < 0.17) return 'fork';
  if (s.t > 85 && r < 0.32) return 'leak';
  if (s.t > 35 && r < 0.55) return 'latency';
  return 'bug';
}

function director(s, dt) {
  while (s.waves.length && s.t >= s.waves[0].at) {
    const w = s.waves.shift();
    if (w.type === 'ddos') {
      for (let i = 0; i < w.n; i++) {
        const a = (i / w.n) * Math.PI * 2;
        spawn(s, 'packet', s.player.x + Math.cos(a) * s.spawnR * 0.8, s.player.y + Math.sin(a) * s.spawnR * 0.8);
      }
      s.events.push({ t: 'alert', text: 'Attaque DDoS détectée' });
    } else {
      spawn(s, w.type);
      s.events.push({ t: 'alert', text: w.type === 'monolith' ? 'Le Monolithe refuse la migration' : 'Quelqu’un a poussé un hotfix' });
    }
  }
  s.spawnT -= dt;
  if (s.spawnT <= 0) {
    // Pendant le combat final, on allège les renforts.
    const calm = s.t >= SHIFT_SECONDS ? 1.8 : 1;
    s.spawnT = Math.max(0.2, 0.95 - s.t * 0.0029) * calm;
    const n = 1 + Math.floor(s.t / 75);
    for (let i = 0; i < n; i++) spawn(s, pickType(s));
  }
}

function dropGem(s, x, y, v, kind = 'xp') {
  if (kind === 'xp' && s.gems.length > 320) {
    s.gems[Math.floor(s.rand() * s.gems.length)].v += v; // on fusionne au lieu de perdre l'expérience
    return;
  }
  s.gems.push({ x, y, v, kind, pull: false });
}

function kill(s, e) {
  const d = ENEMIES[e.type];
  e.dead = true;
  s.kills++;
  s.combo++;
  s.comboT = COMBO_WINDOW;
  s.bestCombo = Math.max(s.bestCombo, s.combo);
  const pts = Math.round(d.score * comboMultiplier(s));
  s.score += pts;
  s.events.push({ t: 'kill', type: e.type, x: e.x, y: e.y, r: e.r, pts });
  if (d.boss) {
    for (let i = 0; i < d.xp; i++) dropGem(s, e.x + (s.rand() - 0.5) * 130, e.y + (s.rand() - 0.5) * 130, 2);
    dropGem(s, e.x, e.y, 40, 'coffee');
    if (e.type === 'monolith') {
      s.status = 'won';
      s.score += Math.round(s.player.hp) * 20;
      s.events.push({ t: 'won' });
    }
    return;
  }
  if (e.type === 'fork') for (const o of [-14, 14]) spawn(s, 'packet', e.x + o, e.y + o);
  dropGem(s, e.x, e.y, d.xp);
  if (s.rand() < 0.012) dropGem(s, e.x + 10, e.y, 25, 'coffee');
}

function hurt(s, e, dmg, kx = 0, ky = 0) {
  if (e.dead) return;
  e.hp -= dmg;
  e.flash = 0.09;
  if (!ENEMIES[e.type].boss) { e.vx += kx; e.vy += ky; }
  if (e.hp <= 0) kill(s, e);
}

function hurtPlayer(s, dmg) {
  const p = s.player;
  if (p.hurtT > 0 || s.status !== 'play') return;
  p.hp -= dmg;
  p.hurtT = 0.55;
  s.events.push({ t: 'hurt', x: p.x, y: p.y });
  if (p.hp <= 0) {
    p.hp = 0;
    s.status = 'over';
    s.events.push({ t: 'over', x: p.x, y: p.y });
  }
}

// Retour à la position d'il y a 3 secondes, avec la vie de ce moment-là si elle était meilleure.
function rollback(s) {
  const p = s.player;
  const past = s.history[0];
  if (s.rollbackT > 0 || !past) return;
  const from = { x: p.x, y: p.y };
  p.x = past.x; p.y = past.y;
  p.hp = Math.min(p.maxHp, Math.max(p.hp, past.hp));
  p.hurtT = 1;
  s.rollbackT = ROLLBACK_COOLDOWN;
  s.history = [];
  s.shots = [];
  for (const e of s.enemies) {
    const d = Math.sqrt(dist2(e, p)) || 1;
    if (d < 230) hurt(s, e, 35 + s.level * 2, ((e.x - p.x) / d) * 520, ((e.y - p.y) / d) * 520);
  }
  s.events.push({ t: 'rollback', from, x: p.x, y: p.y });
}

function movePlayer(s, input, dt) {
  const p = s.player;
  const len = Math.hypot(input.x, input.y);
  p.moving = len > 0.1;
  if (p.moving) {
    const k = Math.min(1, len) / len;
    const speed = 205 * (1 + 0.12 * lvl(s, 'fiber'));
    p.x += input.x * k * speed * dt;
    p.y += input.y * k * speed * dt;
    p.fx = input.x / len;
    p.fy = input.y / len;
  }
  p.hurtT = Math.max(0, p.hurtT - dt);
  p.hp = Math.min(p.maxHp, p.hp + lvl(s, 'probe') * 0.7 * dt);
  s.historyT -= dt;
  if (s.historyT <= 0) {
    s.historyT = 0.1;
    s.history.push({ x: p.x, y: p.y, hp: p.hp });
    if (s.history.length > REWIND_SECONDS * 10) s.history.shift();
  }
}

function weapons(s, dt) {
  const p = s.player;
  s.fireT -= dt;
  if (s.fireT <= 0) {
    let best = null, bd = 520 ** 2;
    for (const e of s.enemies) { const d = dist2(e, p); if (d < bd) { bd = d; best = e; } }
    if (best) {
      s.fireT = 0.46 / (1 + 0.22 * lvl(s, 'pipeline'));
      const n = 1 + lvl(s, 'replicas');
      const a0 = Math.atan2(best.y - p.y, best.x - p.x);
      for (let i = 0; i < n; i++) {
        const a = a0 + (i - (n - 1) / 2) * 0.15;
        s.bolts.push({ x: p.x, y: p.y, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560, r: 5, life: 1.1,
          dmg: 10 * (1 + 0.3 * lvl(s, 'cpu')), pierce: lvl(s, 'balancer'), hit: new Set() });
      }
      s.events.push({ t: 'fire' });
    }
  }
  s.orbit += dt * 2.7;
  const orbs = sidecars(s);
  const aura = auraRadius(s);
  for (const e of s.enemies) {
    if (e.dead) continue;
    e.orbT -= dt;
    if (e.orbT <= 0 && orbs.some((o) => dist2(o, e) < (o.r + e.r) ** 2)) {
      e.orbT = 0.35;
      const d = Math.sqrt(dist2(e, p)) || 1;
      hurt(s, e, 13 + 4 * lvl(s, 'sidecar'), ((e.x - p.x) / d) * 170, ((e.y - p.y) / d) * 170);
    }
    if (aura && dist2(e, p) < (aura + e.r) ** 2) {
      const flash = e.flash;
      hurt(s, e, (7 + 6 * lvl(s, 'firewall')) * dt);
      e.flash = flash; // dégâts continus : pas de clignotement
    }
  }
  if (lvl(s, 'chaos')) {
    s.chaosT -= dt;
    if (s.chaosT <= 0) {
      s.chaosT = 2.1;
      const near = s.enemies.filter((e) => !e.dead && dist2(e, p) < 480 ** 2);
      for (let i = 0; i < 1 + lvl(s, 'chaos') && near.length; i++) {
        const [e] = near.splice(Math.floor(s.rand() * near.length), 1);
        s.events.push({ t: 'zap', x: e.x, y: e.y });
        hurt(s, e, 26 + 9 * lvl(s, 'chaos'));
      }
    }
  }
}

function moveBolts(s, dt) {
  for (const b of s.bolts) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    for (const e of s.enemies) {
      if (e.dead || b.hit.has(e.id) || dist2(b, e) > (b.r + e.r) ** 2) continue;
      b.hit.add(e.id);
      s.events.push({ t: 'hit', x: b.x, y: b.y });
      hurt(s, e, b.dmg, b.vx * 0.16, b.vy * 0.16);
      if (b.pierce-- <= 0) { b.life = 0; break; }
    }
  }
  s.bolts = s.bolts.filter((b) => b.life > 0);
  for (const b of s.shots) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (dist2(b, s.player) < (b.r + s.player.r) ** 2) { b.life = 0; hurtPlayer(s, 12); }
  }
  s.shots = s.shots.filter((b) => b.life > 0);
}

function moveEnemies(s, dt) {
  const p = s.player;
  const list = s.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.dead) continue;
    e.age += dt;
    e.flash = Math.max(0, e.flash - dt);
    const d = Math.sqrt(dist2(e, p)) || 1;
    let speed = e.speed * (1 + Math.min(s.t, SHIFT_SECONDS) / 1000);
    // Le Monolithe s'énerve : le combat final ne peut pas durer éternellement.
    if (e.type === 'monolith') speed *= 1 + Math.max(0, s.t - SHIFT_SECONDS) / 60;
    if (e.type === 'latency') speed *= Math.sin(e.age * 2.6) > 0 ? 1.55 : 0.25; // avance par à-coups
    if (e.type === 'leak' && e.r < 34) { e.r += dt * 1.1; e.hp += dt * 2; e.maxHp += dt * 2; }
    const drag = Math.exp(-7 * dt);
    e.vx *= drag; e.vy *= drag;
    e.x += (((p.x - e.x) / d) * speed + e.vx) * dt;
    e.y += (((p.y - e.y) / d) * speed + e.vy) * dt;
    if (d > s.spawnR * 1.5) { // semé : il revient de l'autre côté
      e.x = p.x + (p.x - e.x) * 0.6; e.y = p.y + (p.y - e.y) * 0.6;
    }
    for (let j = i + 1; j < list.length; j++) { // évite que les ennemis se superposent
      const o = list[j];
      const dx = o.x - e.x, dy = o.y - e.y, min = (e.r + o.r) * 0.85;
      const q = dx * dx + dy * dy;
      if (q > min * min || q === 0) continue;
      const m = Math.sqrt(q), push = ((min - m) / m) * 0.5;
      const eb = ENEMIES[e.type].boss, ob = ENEMIES[o.type].boss;
      if (!eb) { e.x -= dx * push; e.y -= dy * push; }
      if (!ob) { o.x += dx * push; o.y += dy * push; }
    }
    if (ENEMIES[e.type].boss) {
      e.shootT -= dt;
      if (e.shootT <= 0) {
        const n = e.type === 'monolith' ? 16 : 10;
        e.shootT = e.type === 'monolith' ? 1.9 : 2.6;
        const off = s.rand() * Math.PI;
        for (let k = 0; k < n; k++) {
          const a = off + (k / n) * Math.PI * 2;
          s.shots.push({ x: e.x, y: e.y, vx: Math.cos(a) * 165, vy: Math.sin(a) * 165, r: 7, life: 5 });
        }
        s.events.push({ t: 'bossfire' });
      }
    }
    if (dist2(e, p) < (e.r + p.r) ** 2) hurtPlayer(s, ENEMIES[e.type].dmg);
  }
}

function collect(s, dt) {
  const p = s.player;
  const pr2 = pickupRadius(s) ** 2;
  for (const g of s.gems) {
    const d2 = dist2(g, p);
    if (d2 < pr2) g.pull = true;
    if (g.pull) {
      const d = Math.sqrt(d2) || 1;
      g.x += ((p.x - g.x) / d) * 460 * dt;
      g.y += ((p.y - g.y) / d) * 460 * dt;
    }
    if (d2 < 24 ** 2) {
      g.taken = true;
      if (g.kind === 'coffee') { p.hp = Math.min(p.maxHp, p.hp + g.v); s.events.push({ t: 'coffee', x: p.x, y: p.y }); }
      else { s.xp += g.v; s.events.push({ t: 'xp' }); }
    }
  }
  s.gems = s.gems.filter((g) => !g.taken);
  while (s.xp >= xpForLevel(s.level)) { s.xp -= xpForLevel(s.level); s.level++; s.pendingLevels++; }
  if (s.pendingLevels && s.status === 'play') offer(s);
}

function offer(s) {
  const pool = Object.keys(UPGRADES).filter((k) => lvl(s, k) < UPGRADES[k].max);
  s.pendingLevels--;
  if (!pool.length) { s.player.hp = Math.min(s.player.maxHp, s.player.hp + 20); return; }
  s.choices = [];
  while (s.choices.length < 3 && pool.length) s.choices.push(pool.splice(Math.floor(s.rand() * pool.length), 1)[0]);
  s.status = 'levelup';
  s.events.push({ t: 'levelup' });
}

export function choose(s, i) {
  const k = s.choices[i];
  if (s.status !== 'levelup' || !k) return false;
  s.up[k] = lvl(s, k) + 1;
  if (k === 'memory') { s.player.maxHp += 25; s.player.hp = Math.min(s.player.maxHp, s.player.hp + 40); }
  s.choices = [];
  s.status = 'play';
  if (s.pendingLevels) offer(s);
  return true;
}

export function step(s, input, dt) {
  if (s.status !== 'play') return;
  s.t += dt;
  s.rollbackT = Math.max(0, s.rollbackT - dt);
  s.comboT -= dt;
  if (s.comboT <= 0) s.combo = 0;
  movePlayer(s, input, dt);
  if (input.rollback) rollback(s);
  director(s, dt);
  weapons(s, dt);
  moveBolts(s, dt);
  moveEnemies(s, dt);
  s.enemies = s.enemies.filter((e) => !e.dead);
  collect(s, dt);
}

// Horloge affichée : 5 minutes de jeu = une heure de bureau.
export function clock(s) {
  const m = Math.min(59, Math.floor((s.t / SHIFT_SECONDS) * 60));
  return `17:${String(m).padStart(2, '0')}`;
}
