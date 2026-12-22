import { ENEMIES, SHIFT_SECONDS, auraRadius, pickupRadius, sidecars } from './sim.js';

const TAU = Math.PI * 2;
const INK = '#191423';
const COLORS = { bug: '#7ddf9a', latency: '#ffd166', leak: '#6fb7ff', fork: '#ff9ecb', packet: '#ff7a5c', hotfix: '#ff4f5e', monolith: '#c9bfae' };
// Le soleil se couche pendant la partie.
const SKY = [[92, 48, 58], [58, 36, 68], [24, 24, 46]];

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, h = 0, scale = 1;
  let parts = [], floats = [], rings = [], zaps = [], shake = 0;

  function resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    // Même surface de jeu visible sur tous les écrans, téléphone compris.
    scale = Math.sqrt((canvas.width * canvas.height) / (1280 * 720));
    w = canvas.width / scale;
    h = canvas.height / scale;
  }
  addEventListener('resize', resize);
  resize();

  const burst = (x, y, color, n, speed) => {
    if (parts.length > 500) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = speed * (0.3 + Math.random());
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5, r: 2 + Math.random() * 3, color });
    }
  };
  const ring = (x, y, r, color) => rings.push({ x, y, r, color, life: 0.45 });

  function handle(e) {
    if (e.t === 'kill') {
      const boss = ENEMIES[e.type].boss;
      burst(e.x, e.y, COLORS[e.type], boss ? 90 : 9, boss ? 420 : 170);
      if (boss) { ring(e.x, e.y, 320, '#fff3dc'); shake = 16; }
      if (boss || e.pts >= 30) floats.push({ x: e.x, y: e.y, text: `+${e.pts}`, life: 0.8 });
    } else if (e.t === 'hit') burst(e.x, e.y, '#fff3dc', 2, 90);
    else if (e.t === 'hurt') { shake = 9; burst(e.x, e.y, '#ff4f5e', 12, 200); }
    else if (e.t === 'over') { shake = 18; burst(e.x, e.y, '#ff8a3d', 70, 340); }
    else if (e.t === 'zap') zaps.push({ x: e.x, y: e.y, life: 0.2 });
    else if (e.t === 'coffee') floats.push({ x: e.x, y: e.y - 20, text: 'Café !', life: 1 });
    else if (e.t === 'rollback') { ring(e.x, e.y, 230, '#7de3f4'); ring(e.from.x, e.from.y, 60, '#7de3f4'); shake = 8; }
  }

  const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); };

  function eyes(x, y, gap, r, lx, ly, angry) {
    for (const sgn of [-1, 1]) {
      ctx.fillStyle = '#fff'; circle(x + sgn * gap, y, r); ctx.fill();
      ctx.fillStyle = INK; circle(x + sgn * gap + lx * r * 0.45, y + ly * r * 0.45, r * 0.5); ctx.fill();
      if (angry) {
        ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2, r * 0.4);
        ctx.beginPath(); ctx.moveTo(x + sgn * (gap + r), y - r * 1.5); ctx.lineTo(x + sgn * (gap - r), y - r * 0.7); ctx.stroke();
      }
    }
  }

  function drawEnemy(e, p) {
    const d = Math.hypot(p.x - e.x, p.y - e.y) || 1;
    const lx = (p.x - e.x) / d, ly = (p.y - e.y) / d, r = e.r;
    ctx.save();
    ctx.translate(e.x, e.y);
    const body = e.flash > 0 ? '#fff' : COLORS[e.type];
    ctx.fillStyle = body;
    ctx.strokeStyle = COLORS[e.type];
    if (e.type === 'bug') {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (const sgn of [-1, 1]) for (const k of [-0.6, 0, 0.6]) {
        const wob = Math.sin(e.age * 14 + k * 5) * 3;
        ctx.moveTo(0, k * r); ctx.lineTo(sgn * r * 1.5, k * r * 1.5 + wob);
      }
      ctx.stroke();
      circle(0, 0, r); ctx.fill();
      eyes(0, -2, 5, 4, lx, ly);
    } else if (e.type === 'latency') { // sablier
      ctx.rotate(e.age * 3);
      ctx.beginPath(); ctx.moveTo(-r, -r); ctx.lineTo(r, -r); ctx.lineTo(-r, r); ctx.lineTo(r, r); ctx.closePath(); ctx.fill();
    } else if (e.type === 'leak') { // goutte qui gonfle
      ctx.beginPath(); ctx.moveTo(0, -r * 1.45);
      ctx.quadraticCurveTo(r * 1.15, -r * 0.2, r, r * 0.25); ctx.arc(0, r * 0.15, r, 0.1, Math.PI - 0.1);
      ctx.quadraticCurveTo(-r * 1.15, -r * 0.2, 0, -r * 1.45); ctx.fill();
      eyes(0, 1, r * 0.35, r * 0.24, lx, ly);
    } else if (e.type === 'fork') { // deux corps soudés
      circle(-r * 0.5, 0, r * 0.75); ctx.fill(); circle(r * 0.5, 0, r * 0.75); ctx.fill();
      eyes(0, -2, r * 0.5, 4, lx, ly);
    } else if (e.type === 'packet') {
      ctx.rotate(Math.atan2(ly, lx));
      ctx.beginPath(); ctx.moveTo(r * 1.3, 0); ctx.lineTo(-r, -r); ctx.lineTo(-r * 0.4, 0); ctx.lineTo(-r, r); ctx.closePath(); ctx.fill();
    } else if (e.type === 'hotfix') { // pansement bardé de pointes
      ctx.rotate(Math.sin(e.age * 2) * 0.2);
      ctx.beginPath();
      for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, q = i % 2 ? r * 0.85 : r * 1.12; ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd9b0'; ctx.beginPath(); ctx.roundRect(-r * 0.75, r * 0.2, r * 1.5, r * 0.34, 7); ctx.fill();
      eyes(0, -r * 0.2, r * 0.32, r * 0.2, lx, ly, true);
    } else { // monolithe : une armoire de serveurs d'un seul bloc
      ctx.beginPath(); ctx.roundRect(-r * 0.8, -r * 1.05, r * 1.6, r * 2.1, 6); ctx.fill();
      ctx.fillStyle = INK;
      for (let i = 0; i < 4; i++) ctx.fillRect(-r * 0.62, r * (0.18 + i * 0.2), r * 1.24, r * 0.08);
      ctx.fillStyle = Math.sin(e.age * 9) > 0 ? '#ff4f5e' : '#5a2030';
      for (let i = 0; i < 4; i++) ctx.fillRect(r * 0.45, r * (0.18 + i * 0.2), r * 0.12, r * 0.08);
      eyes(0, -r * 0.45, r * 0.32, r * 0.2, lx, ly, true);
    }
    ctx.restore();
    if (ENEMIES[e.type].boss) {
      ctx.fillStyle = INK; ctx.fillRect(e.x - r, e.y - r * 1.4, r * 2, 7);
      ctx.fillStyle = '#ff4f5e'; ctx.fillRect(e.x - r, e.y - r * 1.4, r * 2 * Math.max(0, e.hp / e.maxHp), 7);
    }
  }

  function drawPlayer(s) { // un petit serveur plein de bonne volonté
    const p = s.player;
    if (p.hurtT > 0 && Math.floor(p.hurtT * 18) % 2) return;
    const bob = p.moving ? Math.sin(s.t * 15) * 2 : 0;
    ctx.save();
    ctx.translate(p.x, p.y + bob);
    ctx.fillStyle = INK; ctx.beginPath(); ctx.roundRect(-19, -21, 38, 42, 9); ctx.fill();
    ctx.fillStyle = '#fff3dc'; ctx.beginPath(); ctx.roundRect(-16, -18, 32, 36, 7); ctx.fill();
    ctx.fillStyle = '#ff8a3d'; ctx.fillRect(-16, 7, 32, 5);
    ctx.fillStyle = p.hp / p.maxHp > 0.35 || Math.floor(s.t * 6) % 2 ? '#2fae6b' : '#ff4f5e'; circle(10, 14.5, 2); ctx.fill();
    eyes(0, -5, 7, 5.5, p.fx, p.fy);
    ctx.restore();
  }

  function arrow(s, e) { // indique un boss hors de l'écran
    const p = s.player, dx = e.x - p.x, dy = e.y - p.y;
    if (Math.abs(dx) < w / 2 && Math.abs(dy) < h / 2) return;
    const k = Math.min((w / 2 - 40) / Math.abs(dx || 1), (h / 2 - 90) / Math.abs(dy || 1));
    ctx.save(); ctx.translate(p.x + dx * k, p.y + dy * k); ctx.rotate(Math.atan2(dy, dx));
    ctx.fillStyle = '#ff4f5e'; ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-12, -13); ctx.lineTo(-12, 13); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function draw(s, dt) {
    s.spawnR = Math.hypot(w, h) / 2 + 50;
    const p = s.player;
    const k = Math.min(1.999, (s.t / SHIFT_SECONDS) * 2), i = Math.floor(k), f = k - i;
    const rgb = SKY[i].map((c, n) => Math.round(c + (SKY[i + 1][n] - c) * f));
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = `rgb(${rgb})`; ctx.fillRect(0, 0, w, h);
    shake = Math.max(0, shake - dt * 36);
    const sx = calm ? 0 : (Math.random() - 0.5) * shake, sy = calm ? 0 : (Math.random() - 0.5) * shake;
    ctx.translate(w / 2 - p.x + sx, h / 2 - p.y + sy);

    // Dalles du datacenter
    const G = 80, x0 = Math.floor((p.x - w / 2) / G) - 1, y0 = Math.floor((p.y - h / 2) / G) - 1;
    for (let gx = x0; gx < x0 + w / G + 3; gx++) for (let gy = y0; gy < y0 + h / G + 3; gy++) {
      const n = Math.abs((gx * 73856093) ^ (gy * 19349663)) % 17;
      ctx.fillStyle = n === 0 ? 'rgba(255,243,220,.075)' : 'rgba(255,243,220,.028)';
      ctx.fillRect(gx * G + 2, gy * G + 2, G - 4, G - 4);
      if (n === 3) { ctx.fillStyle = 'rgba(20,14,30,.3)'; for (let q = 0; q < 4; q++) ctx.fillRect(gx * G + 18, gy * G + 20 + q * 11, G - 36, 4); }
    }

    const aura = auraRadius(s);
    if (aura) {
      ctx.fillStyle = 'rgba(255,138,61,.13)'; circle(p.x, p.y, aura); ctx.fill();
      ctx.strokeStyle = 'rgba(255,138,61,.65)'; ctx.lineWidth = 2; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -s.t * 40; ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.strokeStyle = 'rgba(255,243,220,.07)'; ctx.lineWidth = 1; circle(p.x, p.y, pickupRadius(s)); ctx.stroke();

    for (const g of s.gems) {
      if (g.kind === 'coffee') {
        ctx.fillStyle = '#fff3dc'; ctx.fillRect(g.x - 8, g.y - 7, 14, 15);
        ctx.strokeStyle = '#fff3dc'; ctx.lineWidth = 3; circle(g.x + 7, g.y, 4); ctx.stroke();
        ctx.fillStyle = '#6b3f2a'; ctx.fillRect(g.x - 6, g.y - 5, 10, 4);
      } else {
        const r = g.v > 3 ? 7 : g.v > 1 ? 5.5 : 4;
        ctx.fillStyle = g.v > 1 ? '#7de3f4' : '#a5f0c5';
        ctx.beginPath(); ctx.moveTo(g.x, g.y - r); ctx.lineTo(g.x + r, g.y); ctx.lineTo(g.x, g.y + r); ctx.lineTo(g.x - r, g.y); ctx.closePath(); ctx.fill();
      }
    }
    for (const e of s.enemies) drawEnemy(e, p);
    for (const o of sidecars(s)) {
      ctx.fillStyle = '#7de3f4'; ctx.beginPath(); ctx.roundRect(o.x - 12, o.y - 9, 24, 18, 3); ctx.fill();
      ctx.fillStyle = INK; for (const q of [-6, 0, 6]) ctx.fillRect(o.x + q - 1, o.y - 6, 2, 12);
    }
    if (s.status !== 'over') drawPlayer(s);
    ctx.lineCap = 'round'; ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 5;
    ctx.beginPath(); for (const b of s.bolts) { ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022); } ctx.stroke();
    for (const b of s.shots) { ctx.fillStyle = '#ff4f5e'; circle(b.x, b.y, b.r + 1.5); ctx.fill(); ctx.fillStyle = '#fff3dc'; circle(b.x, b.y, b.r * 0.5); ctx.fill(); }

    for (const z of zaps) {
      z.life -= dt; ctx.strokeStyle = '#fffbe6'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(z.x + 30, z.y - 420);
      for (let q = 1; q < 7; q++) ctx.lineTo(z.x + (Math.random() - 0.5) * 46, z.y - 420 + q * 60);
      ctx.lineTo(z.x, z.y); ctx.stroke();
    }
    for (const q of parts) {
      q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.95; q.vy *= 0.95;
      ctx.globalAlpha = Math.max(0, q.life * 2); ctx.fillStyle = q.color; ctx.fillRect(q.x - q.r / 2, q.y - q.r / 2, q.r, q.r);
    }
    for (const q of rings) {
      q.life -= dt; const a = Math.max(0, q.life / 0.45);
      ctx.globalAlpha = a; ctx.strokeStyle = q.color; ctx.lineWidth = 3 + a * 9; circle(q.x, q.y, q.r * (1 - a * a)); ctx.stroke();
    }
    ctx.font = '700 17px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff3dc';
    for (const q of floats) { q.life -= dt; q.y -= 36 * dt; ctx.globalAlpha = Math.max(0, Math.min(1, q.life * 2)); ctx.fillText(q.text, q.x, q.y); }
    ctx.globalAlpha = 1;
    const alive = (q) => q.life > 0;
    parts = parts.filter(alive); rings = rings.filter(alive); floats = floats.filter(alive); zaps = zaps.filter(alive);
    for (const e of s.enemies) if (ENEMIES[e.type].boss) arrow(s, e);
  }

  return { draw, handle, clear() { parts = []; rings = []; floats = []; zaps = []; shake = 0; } };
}
