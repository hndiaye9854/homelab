import test from 'node:test';
import assert from 'node:assert/strict';
import { UPGRADES, createGame, step, choose, clock, xpForLevel } from '../web/js/sim.js';
import { play } from './bot.js';

const still = { x: 0, y: 0 };

test('une même graine donne la même partie', () => {
  const a = play(7, { maxSeconds: 60 }), b = play(7, { maxSeconds: 60 });
  assert.deepEqual([a.score, a.kills, a.player.x], [b.score, b.kills, b.player.x]);
});

test('rester immobile finit par faire perdre', () => {
  assert.equal(play(3, { idle: true }).status, 'over');
});

test('une partie bien jouée peut être gagnée', () => {
  const s = play(13);
  assert.equal(s.status, 'won');
  assert.ok(s.t >= 300);
});

test('le rollback rend la position et la vie, puis se recharge', () => {
  const s = createGame(1);
  for (let i = 0; i < 60; i++) step(s, { x: 1, y: 0 }, 1 / 60);
  const x = s.player.x;
  s.player.hp = 20;
  step(s, { ...still, rollback: true }, 1 / 60);
  assert.ok(s.player.x < x - 100);
  assert.equal(s.player.hp, 100);
  assert.ok(s.rollbackT > 11);
});

test('un niveau gagné propose trois améliorations différentes', () => {
  const s = createGame(2);
  s.xp = xpForLevel(1);
  step(s, still, 1 / 60);
  assert.equal(s.status, 'levelup');
  assert.equal(new Set(s.choices).size, 3);
  const k = s.choices[1];
  assert.equal(choose(s, 5), false);
  assert.ok(choose(s, 1));
  assert.equal(s.up[k], 1);
  assert.equal(s.status, 'play');
});

test('aucune amélioration ne dépasse son maximum', () => {
  const s = createGame(4);
  s.player.hp = s.player.maxHp = 1e9;
  for (let i = 0; i < 80; i++) {
    s.xp = xpForLevel(s.level);
    step(s, still, 1 / 60);
    if (s.status === 'levelup') choose(s, 0);
  }
  for (const [k, n] of Object.entries(s.up)) assert.ok(n <= UPGRADES[k].max);
  assert.equal(s.status, 'play');
});

test('l’horloge reste à 17:59 pendant le combat final', () => {
  assert.equal(clock({ t: 0 }), '17:00');
  assert.equal(clock({ t: 150 }), '17:30');
  assert.equal(clock({ t: 400 }), '17:59');
});
