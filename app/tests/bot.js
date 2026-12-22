// Joueur automatique : sert aux tests et à l'équilibrage (`node tests/bot.js 20`, ou `node tests/bot.js 5 11` pour 5 parties dès la graine 11).
import { createGame, step, choose, SHIFT_SECONDS } from '../web/js/sim.js';

export function play(seed, { idle = false, maxSeconds = 480 } = {}) {
  const s = createGame(seed);
  while (s.t < maxSeconds && s.status !== 'over' && s.status !== 'won') {
    if (s.status === 'levelup') choose(s, 0);
    step(s, idle ? { x: 0, y: 0 } : think(s), 1 / 60);
    s.events.length = 0;
  }
  return s;
}

// Fuit les menaces proches, sinon va chercher l'expérience.
function think(s) {
  const p = s.player;
  let x = 0, y = 0;
  for (const o of [...s.enemies, ...s.shots]) {
    const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) - o.r;
    if (d < 190) { const w = (190 - d) / 190; x += (dx / (d + o.r + 1)) * w * w * 4; y += (dy / (d + o.r + 1)) * w * w * 4; }
  }
  let g = null, bd = Infinity;
  for (const o of s.gems) { const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < bd) { bd = d; g = o; } }
  if (g) { x += ((g.x - p.x) / (bd || 1)) * 0.6; y += ((g.y - p.y) / (bd || 1)) * 0.6; }
  return { x, y, rollback: p.hp < p.maxHp * 0.45 };
}

if (process.argv[1] === import.meta.filename) {
  const n = Number(process.argv[2] || 10);
  const first = Number(process.argv[3] || 1);
  for (let i = first; i < first + n; i++) {
    const s = play(i);
    console.log(`graine ${i}\t${s.status}\t${s.t.toFixed(0)}s/${SHIFT_SECONDS}\tniveau ${s.level}\tkills ${s.kills}\tscore ${s.score}\tcombo ${s.bestCombo}`);
  }
}
