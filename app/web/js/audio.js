// Sons synthétisés avec Web Audio : aucun fichier à télécharger.
let ac = null, out = null, beat = 0, nextBeat = 0;
const last = {};
export let muted = localStorage.getItem('muted') === '1';

export function unlock() {
  if (!ac) {
    if (!window.AudioContext) return;
    ac = new AudioContext();
    out = ac.createGain();
    out.gain.value = muted ? 0 : 0.5;
    out.connect(ac.destination);
  }
  ac.resume();
}
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('muted', muted ? '1' : '0');
  if (out) out.gain.value = muted ? 0 : 0.5;
  return muted;
}
function tone(f0, f1, dur, vol, type = 'square', at = ac.currentTime) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at); o.stop(at + dur);
}
const arp = (notes, gap, vol, type) => notes.forEach((n, i) => tone(n, n, gap * 2.2, vol, type, ac.currentTime + i * gap));
const SOUNDS = {
  fire: () => tone(620, 240, 0.07, 0.035),
  kill: () => tone(200 + Math.random() * 90, 60, 0.12, 0.08, 'triangle'),
  xp: () => tone(880, 1320, 0.05, 0.03, 'sine'),
  hurt: () => tone(170, 45, 0.28, 0.25, 'sawtooth'),
  zap: () => tone(1500, 90, 0.14, 0.06, 'sawtooth'),
  coffee: () => arp([523, 659, 784], 0.06, 0.08, 'triangle'),
  levelup: () => arp([523, 659, 784, 1047], 0.07, 0.1, 'triangle'),
  rollback: () => tone(110, 1300, 0.4, 0.14, 'sine'),
  alert: () => arp([440, 330, 440, 330], 0.13, 0.1, 'square'),
  bossfire: () => tone(130, 70, 0.2, 0.1),
  over: () => arp([392, 330, 262, 196], 0.17, 0.14, 'triangle'),
  won: () => arp([523, 659, 784, 1047, 784, 1047, 1319], 0.12, 0.14, 'triangle'),
};
export function play(name) {
  if (!ac || muted || !SOUNDS[name]) return;
  if (ac.currentTime - (last[name] || 0) < 0.045) return; // évite la saturation
  last[name] = ac.currentTime;
  SOUNDS[name]();
}
const BASS = [55, 55, 65.4, 55, 73.4, 55, 65.4, 49];
// Ligne de basse qui accélère à l'approche de 18:00.
export function music(progress) {
  if (!ac || muted || ac.currentTime < nextBeat) return;
  const gap = 0.3 - 0.12 * Math.min(1, progress);
  nextBeat = ac.currentTime + gap;
  const n = BASS[beat++ % BASS.length];
  tone(n * 2, n * 2, gap * 0.9, 0.07, 'triangle');
  if (beat % 4 === 0) tone(1900, 300, 0.03, 0.02);
}
