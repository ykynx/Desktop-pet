export const DEFAULT_BPM = 112;
export const MIN_BPM = 65;
export const MAX_BPM = 165;

export function createBeatState() {
  return { average: 0, lastEnergy: 0, lastBeatMs: -1, bpm: 0 };
}

export function resetBeatState(state) {
  if (!state) return state;
  state.average = 0;
  state.lastEnergy = 0;
  state.lastBeatMs = -1;
  state.bpm = 0;
  return state;
}

export function normalizeBpm(value, min = MIN_BPM, max = MAX_BPM) {
  let bpm = Number(value);
  if (!Number.isFinite(bpm) || bpm <= 0) return 0;
  while (bpm > max) bpm /= 2;
  while (bpm < min) bpm *= 2;
  return bpm;
}

export function updateBeat(state, energy, nowMs, options = {}) {
  if (!state) return false;
  const e = Number.isFinite(energy) ? Math.max(0, energy) : 0;
  const t = Number.isFinite(nowMs) ? nowMs : 0;
  const minLevel = Number.isFinite(options.minLevel) ? options.minLevel : 10;
  const riseRatio = Number.isFinite(options.riseRatio) ? options.riseRatio : 1.35;
  const decay = Number.isFinite(options.decay) ? options.decay : 0.92;
  const refractoryMs = Number.isFinite(options.refractoryMs) ? options.refractoryMs : 260;
  const minIntervalMs = Number.isFinite(options.minIntervalMs) ? options.minIntervalMs : 300;
  const maxIntervalMs = Number.isFinite(options.maxIntervalMs) ? options.maxIntervalMs : 1250;
  const alpha = Number.isFinite(options.alpha) ? options.alpha : 0.25;

  let beat = false;
  const rising = e > state.lastEnergy;
  const threshold = Math.max(minLevel, state.average * riseRatio);
  if (rising && e >= threshold && (state.lastBeatMs < 0 || t - state.lastBeatMs >= refractoryMs)) {
    beat = true;
    if (state.lastBeatMs >= 0) {
      const interval = t - state.lastBeatMs;
      if (interval >= minIntervalMs && interval <= maxIntervalMs) {
        const candidate = normalizeBpm(60000 / interval);
        if (candidate > 0) {
          state.bpm = state.bpm > 0 ? state.bpm * (1 - alpha) + candidate * alpha : candidate;
        }
      }
    }
    state.lastBeatMs = t;
  }
  state.average = state.average * decay + e * (1 - decay);
  state.lastEnergy = e;
  return beat;
}

export function tempoFromBpm(bpm, fallback = DEFAULT_BPM) {
  const clean = Number.isFinite(bpm) && bpm > 0 ? bpm : fallback;
  return Math.max(60, Math.min(180, clean));
}

export function danceSpeedScale(bpm, baseBpm = DEFAULT_BPM) {
  const tempo = tempoFromBpm(bpm, baseBpm);
  return Math.max(0.75, Math.min(1.35, tempo / baseBpm));
}

export function bassEnergy(freqData, sampleRate, maxHz = 180) {
  if (!freqData || !freqData.length) return 0;
  const nyquist = (Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000) / 2;
  const maxBin = Math.max(1, Math.min(freqData.length - 1, Math.round((maxHz / nyquist) * freqData.length)));
  let sum = 0;
  let count = 0;
  for (let i = 1; i <= maxBin; i++) {
    sum += freqData[i];
    count++;
  }
  return count ? sum / count : 0;
}
