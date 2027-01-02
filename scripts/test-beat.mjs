import {
  DEFAULT_BPM,
  MIN_BPM,
  MAX_BPM,
  createBeatState,
  resetBeatState,
  normalizeBpm,
  updateBeat,
  tempoFromBpm,
  danceSpeedScale,
  bassEnergy
} from '../lib/beat.js';

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

// Bass band energy from frequency data
const freq = new Uint8Array(512);
freq.fill(0);
for (let i = 1; i <= 4; i++) freq[i] = 200;
assert(bassEnergy(freq, 48000) === 200, 'averages the bass bins only');
freq.fill(255);
const all = bassEnergy(new Uint8Array(512).fill(255), 48000);
assert(all > 0 && all <= 255, 'handles loud full-band audio');
assert(bassEnergy(null, 48000) === 0 && bassEnergy([], 48000) === 0, 'empty frequency data is zero');
const hi = new Uint8Array(512).fill(0);
for (let i = 100; i < 512; i++) hi[i] = 250;
assert(bassEnergy(hi, 48000) === 0, 'ignores treble bins');

// BPM normalization
assert(normalizeBpm(300) === 150, 'halves very fast tempos');
assert(normalizeBpm(40) === 80, 'doubles slow tempos');
assert(normalizeBpm(120) === 120, 'keeps normal tempos');
assert(normalizeBpm(0) === 0 && normalizeBpm(NaN) === 0, 'invalid bpm is zero');
assert(MIN_BPM === 65 && MAX_BPM === 165 && DEFAULT_BPM === 112, 'tempo limits');

// Beat detection at 120 BPM (a pulse every 500 ms)
function simulate(intervalMs, seconds, pulse) {
  const state = createBeatState();
  const step = 16;
  let beats = 0;
  let nextPulse = intervalMs;
  for (let t = 0; t <= seconds * 1000; t += step) {
    let isPulse = false;
    if (pulse && t >= nextPulse) {
      isPulse = true;
      nextPulse += intervalMs;
    }
    const energy = isPulse ? 140 : 12;
    if (updateBeat(state, energy, t)) beats++;
  }
  return { state, beats };
}

const fast = simulate(500, 12, true);
assert(fast.beats >= 10, 'detects beats every 500 ms');
assert(Math.abs(fast.state.bpm - 120) < 8, `estimates 120 BPM (got ${fast.state.bpm.toFixed(1)})`);

const slower = simulate(667, 12, true);
assert(Math.abs(slower.state.bpm - 90) < 8, `estimates 90 BPM (got ${slower.state.bpm.toFixed(1)})`);

const faster = simulate(400, 12, true);
assert(Math.abs(faster.state.bpm - 150) < 10, `estimates 150 BPM (got ${faster.state.bpm.toFixed(1)})`);

const quiet = simulate(500, 6, false);
assert(quiet.beats === 0 && quiet.state.bpm === 0, 'silence produces no beats');

// Sustained loud audio triggers only one onset (rising edge)
const steady = createBeatState();
let steadyBeats = 0;
for (let t = 0; t < 2000; t += 16) {
  if (updateBeat(steady, 120, t)) steadyBeats++;
}
assert(steadyBeats === 1, 'constant loud energy does not retrigger');
assert(steady.bpm === 0, 'no tempo with a single onset');

// Refractory period suppresses double triggers
const quick = createBeatState();
let quickBeats = 0;
let nextQuickPulse = 100;
for (let t = 0; t < 2000; t += 16) {
  let pulse = false;
  if (t >= nextQuickPulse) {
    pulse = true;
    nextQuickPulse += 100;
  }
  if (updateBeat(quick, pulse ? 140 : 10, t)) quickBeats++;
}
assert(quickBeats <= 8, 'refractory period limits triggers');

// Long gap between beats is ignored for tempo instead of producing nonsense
const gap = createBeatState();
updateBeat(gap, 140, 100);
updateBeat(gap, 10, 120);
updateBeat(gap, 140, 3000);
assert(gap.bpm === 0, 'long gaps do not set a tempo');
updateBeat(gap, 10, 3100);
updateBeat(gap, 140, 3500);
assert(gap.bpm > 0, 'tempo resumes after a real beat pair');

// Reset
resetBeatState(fast.state);
assert(fast.state.bpm === 0 && fast.state.lastBeatMs === -1 && fast.state.average === 0, 'state resets cleanly');

// Tempo helpers
assert(tempoFromBpm(0) === DEFAULT_BPM && tempoFromBpm(140) === 140, 'tempo fallback');
assert(tempoFromBpm(20) === 60 && tempoFromBpm(400) === 180, 'tempo clamps to 60-180');
assert(Math.abs(danceSpeedScale(140) - 140 / 112) < 0.001, 'dance speed follows the beat');
assert(danceSpeedScale(0) === 1, 'unknown tempo uses normal speed');
assert(danceSpeedScale(30) === 0.75 && danceSpeedScale(300) === 1.35, 'dance speed stays in a safe range');

console.log('beat tests passed');
