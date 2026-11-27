import type {
  AcousticProfile,
  AcousticRoomId,
  ArabicMaqamId,
  FineTuneSettings,
  FiveBandEq,
  RoomSizeCategory,
  StudioEffectsSettings,
  ToneCategory,
} from '../types/audio';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function linearToDb(linear: number, floorDb = -96): number {
  if (!Number.isFinite(linear) || linear <= 1e-9) return floorDb;
  return Math.max(floorDb, 20 * Math.log10(linear));
}

/**
 * In-place Radix-2 Cooley-Tukey FFT. Length must be a power of 2.
 */
export function computeRadix2Fft(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  if (n <= 1 || (n & (n - 1)) !== 0) {
    throw new Error('FFT size must be a power of 2 greater than 1.');
  }

  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      const ti = imag[i];
      real[i] = real[j];
      imag[i] = imag[j];
      real[j] = tr;
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const angle = angleStep * k;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;
        const tr = wr * real[oddIdx] - wi * imag[oddIdx];
        const ti = wr * imag[oddIdx] + wi * real[oddIdx];

        real[oddIdx] = real[evenIdx] - tr;
        imag[oddIdx] = imag[evenIdx] - ti;
        real[evenIdx] += tr;
        imag[evenIdx] += ti;
      }
    }
  }
}

export interface SpectrumAnalysis {
  bassPct: number;
  midPct: number;
  treblePct: number;
  spectralCentroidHz: number;
  bandEnergiesDb: FiveBandEq;
}

/**
 * Computes averaged 5-band spectral energy and Bass/Mid/Treble distribution
 * from sampled Hann-windowed FFT frames.
 */
export function analyzeSpectrumBands(
  mono: Float32Array,
  sampleRate: number
): SpectrumAnalysis {
  const fftSize = 2048;
  if (mono.length < 64 || sampleRate <= 0) {
    return {
      bassPct: 33,
      midPct: 34,
      treblePct: 33,
      spectralCentroidHz: 1400,
      bandEnergiesDb: { subBass: 0, warmth: 0, midBody: 0, presence: 0, air: 0 },
    };
  }

  const maxFrames = 18;
  const usableLen = Math.max(fftSize, mono.length);
  const hop = Math.max(fftSize, Math.floor((usableLen - fftSize) / Math.max(1, maxFrames - 1)));
  const bins = fftSize / 2;
  const avgMag = new Float64Array(bins);
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);

  let framesUsed = 0;
  for (let offset = 0; offset + fftSize <= mono.length && framesUsed < maxFrames; offset += hop) {
    let frameEnergy = 0;
    for (let i = 0; i < fftSize; i++) {
      const s = mono[offset + i];
      frameEnergy += s * s;
      // Hann window
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
      real[i] = s * w;
      imag[i] = 0;
    }
    if (frameEnergy < 1e-8 && framesUsed > 0) continue;

    computeRadix2Fft(real, imag);
    for (let b = 1; b < bins; b++) {
      avgMag[b] += Math.hypot(real[b], imag[b]);
    }
    framesUsed++;
  }

  // Fallback for very short buffers (< fftSize)
  if (framesUsed === 0) {
    real.fill(0);
    imag.fill(0);
    const len = Math.min(fftSize, mono.length);
    for (let i = 0; i < len; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, len - 1)));
      real[i] = mono[i] * w;
    }
    computeRadix2Fft(real, imag);
    for (let b = 1; b < bins; b++) {
      avgMag[b] = Math.hypot(real[b], imag[b]);
    }
    framesUsed = 1;
  }

  const binHz = sampleRate / fftSize;
  let subBass = 0;
  let warmth = 0;
  let midBody = 0;
  let presence = 0;
  let air = 0;
  let totalMag = 0;
  let weightedFreqSum = 0;

  let cSub = 0;
  let cWarm = 0;
  let cMid = 0;
  let cPres = 0;
  let cAir = 0;

  for (let b = 1; b < bins; b++) {
    const freq = b * binHz;
    const mag = avgMag[b] / framesUsed;
    totalMag += mag;
    weightedFreqSum += freq * mag;

    if (freq >= 45 && freq < 220) {
      subBass += mag;
      cSub++;
    } else if (freq >= 220 && freq < 750) {
      warmth += mag;
      cWarm++;
    } else if (freq >= 750 && freq < 2400) {
      midBody += mag;
      cMid++;
    } else if (freq >= 2400 && freq < 6500) {
      presence += mag;
      cPres++;
    } else if (freq >= 6500 && freq <= 16500) {
      air += mag;
      cAir++;
    }
  }

  const avgSub = subBass / Math.max(1, cSub);
  const avgWarm = warmth / Math.max(1, cWarm);
  const avgMid = midBody / Math.max(1, cMid);
  const avgPres = presence / Math.max(1, cPres);
  const avgAir = air / Math.max(1, cAir);

  // Perceptual weights so 3-band percentages reflect human hearing balance
  const bassWeight = avgSub * 1.15 + avgWarm * 0.45;
  const midWeight = avgWarm * 0.55 + avgMid * 1.25;
  const trebleWeight = avgPres * 1.35 + avgAir * 1.1;
  const sum3 = bassWeight + midWeight + trebleWeight + 1e-9;

  const bassPct = Math.round(clamp((bassWeight / sum3) * 100, 8, 82));
  const treblePct = Math.round(clamp((trebleWeight / sum3) * 100, 8, 82));
  const midPct = Math.max(8, 100 - bassPct - treblePct);

  const spectralCentroidHz = Math.round(
    clamp(totalMag > 1e-9 ? weightedFreqSum / totalMag : 1400, 120, 9500)
  );

  // Convert band averages to relative dB offsets around mean band energy
  const rawDb = [
    linearToDb(avgSub, -72),
    linearToDb(avgWarm, -72),
    linearToDb(avgMid, -72),
    linearToDb(avgPres, -72),
    linearToDb(avgAir, -72),
  ];
  const meanDb = rawDb.reduce((acc, v) => acc + v, 0) / rawDb.length;

  return {
    bassPct,
    midPct,
    treblePct,
    spectralCentroidHz,
    bandEnergiesDb: {
      subBass: Number(clamp((rawDb[0] - meanDb) * 0.42, -7.5, 7.5).toFixed(1)),
      warmth: Number(clamp((rawDb[1] - meanDb) * 0.38, -6.5, 6.5).toFixed(1)),
      midBody: Number(clamp((rawDb[2] - meanDb) * 0.32, -6.0, 6.0).toFixed(1)),
      presence: Number(clamp((rawDb[3] - meanDb) * 0.42, -7.0, 7.5).toFixed(1)),
      air: Number(clamp((rawDb[4] - meanDb) * 0.36, -7.0, 7.5).toFixed(1)),
    },
  };
}

/**
 * Estimates real Reverb Decay (RT60) and Wet/Dry Ratio by tracking RMS energy decay
 * across silence/pause gaps between verses & vocal phrases, combined with post-phrase
 * tail energy density and stereo decorrelation.
 */
export function estimateReverbMetrics(
  left: Float32Array,
  right: Float32Array | null,
  sampleRate: number
): {
  reverbRoomLabel: string;
  reverbCategory: RoomSizeCategory;
  reverbDecaySec: number;
  reverbWetMix: number;
  reverbDampingHz: number;
  preDelayMs: number;
} {
  const frameSec = 0.025; // 25ms high-resolution RMS frames
  const frameLen = Math.max(128, Math.floor(sampleRate * frameSec));
  const frameCount = Math.floor(left.length / frameLen);
  const env = new Float32Array(frameCount);
  const envDb = new Float32Array(frameCount);

  for (let f = 0; f < frameCount; f++) {
    let sum = 0;
    const base = f * frameLen;
    if (right && right.length === left.length) {
      for (let i = 0; i < frameLen; i++) {
        const l = left[base + i];
        const r = right[base + i];
        sum += 0.5 * (l * l + r * r);
      }
    } else {
      for (let i = 0; i < frameLen; i++) {
        const s = left[base + i];
        sum += s * s;
      }
    }
    const rms = Math.sqrt(sum / frameLen);
    env[f] = rms;
    envDb[f] = linearToDb(rms, -80);
  }

  const sortedDb = Array.from(envDb).sort((a, b) => a - b);
  const floorDb = sortedDb[Math.floor(sortedDb.length * 0.1)] ?? -72;
  const activeDb = sortedDb[Math.floor(sortedDb.length * 0.88)] ?? -18;
  const phraseThresholdDb = activeDb - 14;

  // Detect phrase endings transitioning into pauses/silence between verses & sentences
  const rt60Estimates: number[] = [];
  const tailRatios: number[] = [];

  const maxPauseFrames = Math.min(80, Math.floor(2.0 / frameSec)); // up to 2.0s pause scan
  for (let f = 2; f < frameCount - 10; f++) {
    const curDb = envDb[f];
    if (curDb < phraseThresholdDb) continue;

    // Look for a clear downward release out of an active vocal phrase
    const dropShort = curDb - envDb[f + 3];
    const dropMid = curDb - envDb[f + 6];
    if (dropShort < 1.2 || dropMid < 2.5) continue;

    // Measure post-phrase tail energy density (100ms..600ms after release)
    const tailStart = f + 4;
    const tailEnd = Math.min(frameCount, f + 24);
    let tailSum = 0;
    let tailCount = 0;
    for (let k = tailStart; k < tailEnd; k++) {
      // Stop if next verse/syllable attacks strongly
      if (k > tailStart + 2 && envDb[k] > envDb[k - 1] + 4.5) break;
      tailSum += env[k];
      tailCount++;
    }
    if (tailCount >= 4 && env[f] > 1e-5) {
      const avgTailRms = tailSum / tailCount;
      tailRatios.push(clamp(avgTailRms / env[f], 0, 0.95));
    }

    // Track dB decay curve during the pause window to regress true RT60
    const xs: number[] = [];
    const ys: number[] = [];
    let minSeenDb = curDb;
    const scanLimit = Math.min(frameCount, f + maxPauseFrames);

    for (let k = f + 2; k < scanLimit; k++) {
      const db = envDb[k];
      // Stop if voice re-enters (next verse begins)
      if (db > minSeenDb + 4.5 && xs.length >= 3) break;
      if (db < minSeenDb) minSeenDb = db;
      // Stop once signal hits ambient noise floor
      if (db <= floorDb + 3.5 && xs.length >= 4) break;
      xs.push((k - f) * frameSec);
      ys.push(db);
    }

    if (xs.length >= 6) {
      const n = xs.length;
      let sumX = 0;
      let sumY = 0;
      let sumXY = 0;
      let sumXX = 0;
      for (let idx = 0; idx < n; idx++) {
        sumX += xs[idx];
        sumY += ys[idx];
        sumXY += xs[idx] * ys[idx];
        sumXX += xs[idx] * xs[idx];
      }
      const denom = n * sumXX - sumX * sumX;
      if (Math.abs(denom) > 1e-6) {
        const slopeDbPerSec = (n * sumXY - sumX * sumY) / denom;
        if (slopeDbPerSec < -6 && slopeDbPerSec > -160) {
          const rt60 = clamp(-60 / slopeDbPerSec, 0.35, 3.6);
          rt60Estimates.push(rt60);
        }
      }
    }

    // Advance past this release transition so one pause isn't counted ten times
    f += 8;
  }

  // Compute robust medians for RT60 and Tail Energy Density
  const median = (arr: number[], fallback: number) => {
    if (arr.length === 0) return fallback;
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  // Stereo decorrelation / width measurement
  let stereoWidth = 0.14;
  if (right && right.length === left.length) {
    let midE = 0;
    let sideE = 0;
    const step = Math.max(1, Math.floor(left.length / 28000));
    for (let i = 0; i < left.length; i += step) {
      const m = 0.5 * (left[i] + right[i]);
      const s = 0.5 * (left[i] - right[i]);
      midE += m * m;
      sideE += s * s;
    }
    stereoWidth = clamp(Math.sqrt(sideE / (midE + 1e-9)), 0, 1);
  }

  // Fallback ambience indicator if track has continuous signal without long pauses
  const p20 = sortedDb[Math.floor(sortedDb.length * 0.2)] ?? -65;
  const sustainIndex = clamp((p20 - activeDb + 42) / 36, 0, 1);

  const measuredRt60 = median(rt60Estimates, 0.75 + sustainIndex * 1.45 + stereoWidth * 0.65);
  const measuredTailDensity = median(tailRatios, clamp(sustainIndex * 0.38 + stereoWidth * 0.2, 0.06, 0.75));

  // Combined acoustic spaciousness score calibrated conservatively for real studio & recitation tracks
  const rt60Norm = clamp((measuredRt60 - 0.6) / 2.2, 0, 1);
  const tailNorm = clamp((measuredTailDensity - 0.1) / 0.45, 0, 1);
  const reverbIntensity = clamp(rt60Norm * 0.5 + tailNorm * 0.35 + stereoWidth * 0.22, 0.04, 1);

  let reverbCategory: RoomSizeCategory;
  let reverbRoomLabel: string;
  let reverbDecaySec: number;
  let reverbWetMix: number;
  let reverbDampingHz: number;
  let preDelayMs: number;

  // Massive cathedral/mosque reverb only triggers when both RT60 and tail density are unmistakably huge
  const isMassiveReverb =
    reverbIntensity >= 0.78 && measuredRt60 >= 2.35 && measuredTailDensity >= 0.36;

  if (reverbIntensity < 0.22 && measuredRt60 < 0.95) {
    reverbCategory = 'dry';
    reverbRoomLabel = 'جاف ونقي (عزل ميكروفون قريب)';
    reverbDecaySec = Number(clamp(0.55 + reverbIntensity * 1.6, 0.55, 0.95).toFixed(2));
    reverbWetMix = Number(clamp(0.08 + reverbIntensity * 0.32, 0.08, 0.15).toFixed(2));
    reverbDampingHz = 3800;
    preDelayMs = 25;
  } else if (reverbIntensity < 0.56) {
    // Modern soft studio recitation: realistic 0.18..0.28 wet, 1.1s..1.5s warm damped decay
    const t = clamp((reverbIntensity - 0.22) / 0.34, 0, 1);
    reverbCategory = 'studio';
    reverbRoomLabel = 'صدى استوديو ناعم ودافئ';
    reverbDecaySec = Number((1.1 + t * 0.4).toFixed(2));
    reverbWetMix = Number((0.18 + t * 0.1).toFixed(2));
    reverbDampingHz = 3600;
    preDelayMs = 25;
  } else if (!isMassiveReverb) {
    // Rich medium hall / spacious studio: capped <= 0.35 automatically
    const t = clamp((reverbIntensity - 0.56) / 0.28, 0, 1);
    reverbCategory = 'hall';
    reverbRoomLabel = 'صدى استوديو رحب ومتوازن';
    reverbDecaySec = Number((1.5 + t * 0.45).toFixed(2));
    reverbWetMix = Number(clamp(0.28 + t * 0.07, 0.28, 0.35).toFixed(2));
    reverbDampingHz = 3400;
    preDelayMs = 25;
  } else {
    // Truly massive mosque/cathedral ambience detected in reference
    const t = clamp((reverbIntensity - 0.78) / 0.22, 0, 1);
    reverbCategory = 'mosque';
    reverbRoomLabel = 'صدى مسجد واسع وعميق';
    reverbDecaySec = Number((2.0 + t * 0.65).toFixed(2));
    reverbWetMix = Number(clamp(0.36 + t * 0.1, 0.36, 0.46).toFixed(2));
    reverbDampingHz = 3200;
    preDelayMs = 25;
  }

  return {
    reverbRoomLabel,
    reverbCategory,
    reverbDecaySec,
    reverbWetMix,
    reverbDampingHz,
    preDelayMs,
  };
}

/**
 * Computes RMS, Peak, Crest factor, and matched DynamicsCompressorNode settings.
 */
export function estimateDynamics(mono: Float32Array): AcousticProfile['dynamics'] {
  if (mono.length === 0) {
    return {
      rmsDb: -18,
      peakDb: -3,
      crestFactorDb: 15,
      compressionLabel: 'ضغط متوازن متوسط',
      presenceScore: 72,
      thresholdDb: -18,
      ratio: 3.2,
      attackSec: 0.012,
      releaseSec: 0.16,
    };
  }

  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    const abs = Math.abs(mono[i]);
    if (abs > peak) peak = abs;
    sumSq += mono[i] * mono[i];
  }

  const rms = Math.sqrt(sumSq / mono.length);
  const rmsDb = Number(linearToDb(rms, -60).toFixed(1));
  const peakDb = Number(linearToDb(peak, -60).toFixed(1));
  const crestFactorDb = Number(clamp(peakDb - rmsDb, 3, 24).toFixed(1));

  let compressionLabel = 'ضغط متوازن احترافي';
  let thresholdDb = -18;
  let ratio = 3.2;
  let attackSec = 0.012;
  let releaseSec = 0.16;

  if (crestFactorDb <= 9.5) {
    compressionLabel = 'ضغط إذاعي قوي ومتماسك';
    thresholdDb = -24;
    ratio = 5.2;
    attackSec = 0.006;
    releaseSec = 0.12;
  } else if (crestFactorDb <= 14.5) {
    compressionLabel = 'ضغط استوديو ناعم ومتوازن';
    thresholdDb = -19;
    ratio = 3.5;
    attackSec = 0.012;
    releaseSec = 0.16;
  } else {
    compressionLabel = 'ديناميكية طبيعية واسعة';
    thresholdDb = -14;
    ratio = 2.2;
    attackSec = 0.022;
    releaseSec = 0.22;
  }

  const presenceScore = Math.round(clamp(100 - (crestFactorDb - 6) * 3.1, 48, 96));

  return {
    rmsDb,
    peakDb,
    crestFactorDb,
    compressionLabel,
    presenceScore,
    thresholdDb,
    ratio,
    attackSec,
    releaseSec,
  };
}

/**
 * Estimates vocal fundamental frequency via normalized autocorrelation on active frame.
 */
export function estimatePitchAndTone(
  mono: Float32Array,
  sampleRate: number,
  spectralCentroidHz: number
): AcousticProfile['tone'] {
  const windowSize = Math.min(2048, mono.length);
  let bestStart = 0;
  let bestEnergy = 0;
  const stride = Math.max(512, Math.floor(mono.length / 20));

  for (let start = 0; start + windowSize <= mono.length; start += stride) {
    let e = 0;
    for (let i = 0; i < windowSize; i++) {
      const s = mono[start + i];
      e += s * s;
    }
    if (e > bestEnergy) {
      bestEnergy = e;
      bestStart = start;
    }
  }

  const minLag = Math.max(12, Math.floor(sampleRate / 420)); // ~420Hz upper vocal bound
  const maxLag = Math.min(Math.floor(windowSize / 2), Math.floor(sampleRate / 70)); // ~70Hz lower bound

  const corrs = new Float32Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let normA = 0;
    let normB = 0;
    const limit = windowSize - lag;
    for (let i = 0; i < limit; i += 2) {
      const a = mono[bestStart + i];
      const b = mono[bestStart + i + lag];
      corr += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB) + 1e-9;
    corrs[lag] = corr / denom;
  }

  // Skip initial downward slope from lag=0 before searching for the true fundamental peak
  let searchStart = minLag;
  while (searchStart < maxLag - 1 && corrs[searchStart + 1] <= corrs[searchStart]) {
    searchStart++;
  }

  let bestLag = Math.floor(sampleRate / 165);
  let bestCorr = -1;
  for (let lag = searchStart; lag <= maxLag; lag++) {
    if (corrs[lag] > bestCorr) {
      bestCorr = corrs[lag];
      bestLag = lag;
    }
  }

  // Fallback if signal was purely decaying without a valley
  if (bestCorr < 0.15) {
    bestCorr = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (corrs[lag] > bestCorr) {
        bestCorr = corrs[lag];
        bestLag = lag;
      }
    }
  }

  const fundamentalHz = Math.round(clamp(sampleRate / Math.max(1, bestLag), 75, 420));

  let toneCategory: ToneCategory;
  let toneLabel: string;
  if (spectralCentroidHz < 1350 || fundamentalHz < 135) {
    toneCategory = 'warm_deep';
    toneLabel = 'نبرة رخيمة ودافئة العمق';
  } else if (spectralCentroidHz < 2450) {
    toneCategory = 'balanced_smooth';
    toneLabel = 'نبرة متوازنة وناعمة';
  } else {
    toneCategory = 'bright_crisp';
    toneLabel = 'نبرة مشرقة وحادة الوضوح';
  }

  return {
    fundamentalHz,
    spectralCentroidHz,
    toneCategory,
    toneLabel,
  };
}

/**
 * Full pure-DSP Acoustic Profile extractor from raw channel samples.
 */
export function analyzeAcousticProfile(
  left: Float32Array,
  right: Float32Array | null,
  sampleRate: number
): AcousticProfile {
  const mono = new Float32Array(left.length);
  if (right && right.length === left.length) {
    for (let i = 0; i < left.length; i++) {
      mono[i] = 0.5 * (left[i] + right[i]);
    }
  } else {
    mono.set(left);
  }

  const spectrum = analyzeSpectrumBands(mono, sampleRate);
  const reverb = estimateReverbMetrics(left, right, sampleRate);
  const dynamics = estimateDynamics(mono);
  const tone = estimatePitchAndTone(mono, sampleRate, spectrum.spectralCentroidHz);

  return {
    ...reverb,
    eqDistribution: {
      bass: spectrum.bassPct,
      mid: spectrum.midPct,
      treble: spectrum.treblePct,
    },
    targetEqDb: spectrum.bandEnergiesDb,
    dynamics,
    tone,
  };
}

/**
 * Computes the 5-band corrective & studio-enhancement EQ curve:
 * - Includes built-in vocal warmth (+2.5dB lowshelf @ 180Hz) and articulation clarity (+3.0dB peaking @ 3200Hz)
 * - Blends reference-to-target spectral matching and user fine-tuning sliders, safely clamped within headroom.
 */
export function computeMatchedEqGains(
  reference: AcousticProfile,
  target: AcousticProfile | null,
  fineTune: FineTuneSettings
): FiveBandEq {
  const refEq = reference.targetEqDb;
  const tgtEq = target?.targetEqDb ?? {
    subBass: 0,
    warmth: 0,
    midBody: 0,
    presence: 0,
    air: 0,
  };

  // Studio vocal foundation: +2.5dB warmth at 180Hz and +3.0dB articulation clarity at 3200Hz
  const baseVocalWarmthDb = 2.5;
  const baseVocalClarityDb = 3.0;

  const deltaSub =
    baseVocalWarmthDb + (refEq.subBass - tgtEq.subBass) * 0.55 + fineTune.warmthBoost * 0.8;
  const deltaWarmth = (refEq.warmth - tgtEq.warmth) * 0.55 + fineTune.warmthBoost * 0.45;
  const deltaMid = (refEq.midBody - tgtEq.midBody) * 0.55;
  const deltaPresence =
    baseVocalClarityDb +
    (refEq.presence - tgtEq.presence) * 0.55 +
    fineTune.sharpnessBoost * 0.75 +
    fineTune.clarityBoost * 0.35;
  const deltaAir =
    0.8 +
    (refEq.air - tgtEq.air) * 0.55 +
    fineTune.clarityBoost * 0.8 +
    fineTune.sharpnessBoost * 0.3;

  return {
    subBass: Number(clamp(deltaSub, -8, 9).toFixed(2)),
    warmth: Number(clamp(deltaWarmth, -7, 7).toFixed(2)),
    midBody: Number(clamp(deltaMid, -6, 6).toFixed(2)),
    presence: Number(clamp(deltaPresence, -7, 9.5).toFixed(2)),
    air: Number(clamp(deltaAir, -7, 9).toFixed(2)),
  };
}

/**
 * Computes calibrated Studio Dry/Wet Gain values shared identically by real-time playback
 * and OfflineAudioContext export:
 * - Dry gain stays anchored at 0.85 for crisp clarity & clip-free headroom
 * - Wet gain maps cleanly 1:1 (18% -> 0.18, 25% -> 0.25, 28% -> 0.28, up to 80% -> 0.80)
 *   so modern studio recitations stay velvety and sit naturally behind the voice.
 */
export function computeWetDryGains(reverbAmountPct: number): {
  dryGain: number;
  wetGain: number;
} {
  const wetRatio = clamp(reverbAmountPct / 100, 0, 0.8);
  const dryGain = Number((wetRatio > 0.65 ? 0.85 - (wetRatio - 0.65) * 0.2 : 0.85).toFixed(3));
  const wetGain = Number(wetRatio.toFixed(3));
  return { dryGain, wetGain };
}

/**
 * Computes effective stereo reverb decay duration (seconds) shared by live playback & offline export.
 */
export function computeEffectiveDecaySec(
  reference: AcousticProfile,
  fineTune: FineTuneSettings
): number {
  return Number(
    clamp(reference.reverbDecaySec * (fineTune.reverbDecayScale / 100), 0.35, 3.6).toFixed(2)
  );
}

/**
 * Smart Soft-Knee RMS Noise Gate (default threshold -38 dBFS) applied to the reverb send
 * BEFORE ConvolverNode so quiet room ambience, mic hiss, and light breathing are suppressed
 * and never amplified into a muddy reverb wash.
 */
export function applySoftNoiseGate(
  samples: Float32Array,
  sampleRate: number,
  options?: {
    thresholdDb?: number;
    kneeDb?: number;
    floorGain?: number;
    attackMs?: number;
    holdMs?: number;
    releaseMs?: number;
  }
): Float32Array<ArrayBuffer> {
  const thresholdDb = options?.thresholdDb ?? -38;
  const kneeDb = options?.kneeDb ?? 6;
  const floorGain = options?.floorGain ?? 0.04; // ~ -28 dB attenuation below gate
  const attackSamples = Math.max(1, Math.floor(((options?.attackMs ?? 8) / 1000) * sampleRate));
  const holdSamples = Math.max(1, Math.floor(((options?.holdMs ?? 45) / 1000) * sampleRate));
  const releaseSamples = Math.max(1, Math.floor(((options?.releaseMs ?? 110) / 1000) * sampleRate));

  const out = new Float32Array(new ArrayBuffer(samples.length * 4));
  if (samples.length === 0) return out;

  // Fast sliding RMS energy tracker (~10ms window)
  const rmsAlpha = 1 - Math.exp(-1 / Math.max(1, Math.floor(sampleRate * 0.01)));
  const attackCoeff = 1 - Math.exp(-1 / attackSamples);
  const releaseCoeff = 1 - Math.exp(-1 / releaseSamples);

  let meanSq = 0;
  let currentGain = floorGain;
  let holdCounter = 0;
  const lowerKnee = thresholdDb - kneeDb;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    meanSq += rmsAlpha * (s * s - meanSq);
    const envDb = linearToDb(Math.sqrt(meanSq), -90);

    let targetGain: number;
    if (envDb >= thresholdDb) {
      targetGain = 1.0;
      holdCounter = holdSamples;
    } else if (holdCounter > 0) {
      holdCounter--;
      targetGain = 1.0;
    } else if (envDb > lowerKnee) {
      const frac = (envDb - lowerKnee) / Math.max(0.1, kneeDb);
      targetGain = floorGain + (1 - floorGain) * (frac * frac);
    } else {
      targetGain = floorGain;
    }

    if (targetGain > currentGain) {
      currentGain += attackCoeff * (targetGain - currentGain);
    } else {
      currentGain += releaseCoeff * (targetGain - currentGain);
    }

    out[i] = s * currentGain;
  }

  return out;
}

/**
 * Generates a warm, velvety, dual-channel (Stereo) studio impulse response:
 * - True 25ms pre-delay silence gap keeping reciter consonants crisp & separated
 * - Smooth exponential RT60 decay (-60 dB at tail end) with progressive fast high-frequency
 *   damping so the reverb melts warmly behind the voice without metallic shimmer
 * - Restrained calibrated L2 studio energy (0.85, used with convolver.normalize = false)
 */
export function generateStudioImpulseSamples(
  sampleRate: number,
  decaySec: number,
  dampingHz = 3600,
  preDelayMs = 25
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const safeDecay = clamp(decaySec, 0.35, 3.8);
  const preDelaySamples = Math.floor((clamp(preDelayMs, 0, 80) / 1000) * sampleRate);
  const tailLength = Math.max(Math.floor(sampleRate * 0.25), Math.floor(sampleRate * safeDecay));
  const length = preDelaySamples + tailLength;
  const attackSamples = Math.max(24, Math.floor(sampleRate * 0.02));

  const left = new Float32Array(new ArrayBuffer(length * 4));
  const right = new Float32Array(new ArrayBuffer(length * 4));

  // Independent deterministic stereo PRNG seeds for smooth stereo width
  let seedL = 2463534242;
  let seedR = 1357924681;
  const nextGaussL = () => {
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      seedL ^= seedL << 13;
      seedL ^= seedL >>> 17;
      seedL ^= seedL << 5;
      sum += ((seedL >>> 0) / 0xffffffff) * 2 - 1;
    }
    return sum / 3;
  };
  const nextGaussR = () => {
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      seedR ^= seedR << 13;
      seedR ^= seedR >>> 17;
      seedR ^= seedR << 5;
      sum += ((seedR >>> 0) / 0xffffffff) * 2 - 1;
    }
    return sum / 3;
  };

  const dt = 1 / sampleRate;
  const startCutoff = clamp(dampingHz, 2200, 4200);
  const endCutoff = clamp(startCutoff * 0.38, 950, 1800);

  let lpL = 0;
  let lpR = 0;

  // True exponential RT60 decay constant: ln(1000) = 6.907755 (-60 dB at tail end)
  const decayRate = 6.907755 / Math.max(1, tailLength);

  for (let t = 0; t < tailLength; t++) {
    const idx = preDelaySamples + t;
    const progress = t / Math.max(1, tailLength);
    const attack = t < attackSamples ? t / attackSamples : 1;
    const env = attack * Math.exp(-decayRate * t);

    // Progressive fast HF damping: high frequencies decay faster than warm mids/lows
    const curCutoff = startCutoff * Math.pow(endCutoff / startCutoff, Math.min(1, progress * 1.4));
    const rc = 1 / (2 * Math.PI * curCutoff);
    const alpha = clamp(dt / (rc + dt), 0.04, 0.75);

    const rawL = nextGaussL() * env;
    const rawR = nextGaussR() * env;

    lpL = lpL + alpha * (rawL - lpL);
    lpR = lpR + alpha * (rawR - lpR);

    left[idx] = lpL;
    right[idx] = lpR;
  }

  // Restrained studio L2 energy normalization (0.85) so reverb sits smoothly behind the vocal
  let sumSqL = 0;
  let sumSqR = 0;
  for (let i = preDelaySamples; i < length; i++) {
    sumSqL += left[i] * left[i];
    sumSqR += right[i] * right[i];
  }
  const targetL2 = 0.85;
  const scaleL = targetL2 / Math.max(Math.sqrt(sumSqL), 1e-6);
  const scaleR = targetL2 / Math.max(Math.sqrt(sumSqR), 1e-6);

  for (let i = preDelaySamples; i < length; i++) {
    left[i] = clamp(left[i] * scaleL, -1, 1);
    right[i] = clamp(right[i] * scaleR, -1, 1);
  }

  return [left, right];
}

/**
 * Extracts normalized waveform bar heights (0.04..1.0) for canvas visualization.
 */
export function computeWaveformPeaks(mono: Float32Array, barCount = 96): number[] {
  if (mono.length === 0 || barCount <= 0) {
    return Array.from({ length: Math.max(1, barCount) }, () => 0.08);
  }

  const blockSize = Math.max(1, Math.floor(mono.length / barCount));
  const raw: number[] = [];
  let maxPeak = 1e-6;

  for (let b = 0; b < barCount; b++) {
    const start = b * blockSize;
    const end = Math.min(mono.length, start + blockSize);
    let peak = 0;
    for (let i = start; i < end; i++) {
      const v = Math.abs(mono[i]);
      if (v > peak) peak = v;
    }
    raw.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return raw.map((v) => Number(clamp(v / maxPeak, 0.05, 1.0).toFixed(3)));
}

/**
 * Encodes Float32Array audio channels to standard 16-bit PCM WAV bytes,
 * with automatic peak ceiling normalization (-0.5 dBFS) to prevent digital clipping.
 */
export function encodeWavFromChannels(
  channels: Float32Array[],
  sampleRate: number,
  normalizeCeilingDb = -0.5
): Uint8Array {
  if (channels.length === 0) {
    throw new Error('At least one audio channel is required to encode WAV.');
  }

  const numChannels = Math.min(2, channels.length);
  const numFrames = channels[0].length;

  let maxAbs = 0;
  for (let c = 0; c < numChannels; c++) {
    const ch = channels[c];
    for (let i = 0; i < numFrames; i++) {
      const a = Math.abs(ch[i]);
      if (a > maxAbs) maxAbs = a;
    }
  }

  const ceiling = dbToLinear(normalizeCeilingDb);
  const gain = maxAbs > 1e-6 ? Math.min(ceiling / maxAbs, 4.0) : 1.0;

  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, Math.round(sampleRate), true);
  view.setUint32(28, Math.round(sampleRate) * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = clamp(channels[c][i] * gain, -1, 1);
      const int16 = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

/**
 * Chunked Uint8Array to Base64 conversion that never overflows call stack
 * on multi-megabyte audio files in Android WebView / Capacitor.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000; // 32KB chunks
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let binary = '';
    for (let j = 0; j < slice.length; j++) {
      binary += String.fromCharCode(slice[j]);
    }
    parts.push(binary);
  }
  const fullBinary = parts.join('');
  if (typeof btoa === 'function') {
    return btoa(fullBinary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function createDefaultFineTune(profile?: AcousticProfile): FineTuneSettings {
  return {
    reverbAmount: profile ? Math.round(clamp(profile.reverbWetMix * 100, 0, 80)) : 24,
    reverbDecayScale: 100,
    clarityBoost: 0,
    warmthBoost: 0,
    sharpnessBoost: 0,
    compressionIntensity: profile
      ? Math.round(clamp((profile.dynamics.ratio - 1.2) * 16, 20, 88))
      : 50,
    outputMakeupDb: 0.4,
  };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ============================================================================
// 1. Acoustic Room Simulator (5 Geometric Rooms via Multi-Channel Delays + IR)
// ============================================================================

export interface AcousticRoomSpec {
  id: AcousticRoomId;
  name: string;
  shortName: string;
  description: string;
  dimensionsLabel: string;
  delayLeftSec: number;
  delayRightSec: number;
  crossFeedback: number; // Strictly < 0.42 for stable warm decay
  baseDecaySec: number;
  maxDecaySec: number;
  dampingHz: number;
  stereoWidth: number; // 0.3..1.0 (higher = deeper 3D wrap)
  earlyTapsMs: number[];
}

export const ACOUSTIC_ROOM_SPECS: Record<AcousticRoomId, AcousticRoomSpec> = {
  studio_isolated: {
    id: 'studio_isolated',
    name: 'غرفة استوديو معزولة (صغيرة)',
    shortName: 'استوديو معزول',
    description: 'انعكاسات قريبة ومضبوطة تمنح الصوت دفئاً وحضوراً مباشراً بلا تشويش.',
    dimensionsLabel: 'معزولة · انعكاس 11ms',
    delayLeftSec: 0.011,
    delayRightSec: 0.016,
    crossFeedback: 0.14,
    baseDecaySec: 0.48,
    maxDecaySec: 0.95,
    dampingHz: 3900,
    stereoWidth: 0.42,
    earlyTapsMs: [11, 16, 23, 31],
  },
  room_4d: {
    id: 'room_4d',
    name: 'غرفة رباعية الأبعاد (متوازنة)',
    shortName: 'غرفة رباعية',
    description: 'توزيع متوازن بين الجدران الأربعة يعطي اتساعاً طبيعياً ومريحاً للتلاوة.',
    dimensionsLabel: 'رباعية · انعكاس 19–27ms',
    delayLeftSec: 0.019,
    delayRightSec: 0.027,
    crossFeedback: 0.22,
    baseDecaySec: 0.95,
    maxDecaySec: 1.65,
    dampingHz: 3700,
    stereoWidth: 0.65,
    earlyTapsMs: [19, 27, 41, 53, 68],
  },
  room_5d: {
    id: 'room_5d',
    name: 'غرفة خماسية الأبعاد (انتشار صوتي ناعم)',
    shortName: 'غرفة خماسية',
    description: 'زوايا غير متوازية تمنع الرنين المعدني وتوزّع الصدى بنعومة مخملية متصلة.',
    dimensionsLabel: 'خماسية · انتشار ناعم',
    delayLeftSec: 0.023,
    delayRightSec: 0.034,
    crossFeedback: 0.28,
    baseDecaySec: 1.25,
    maxDecaySec: 2.05,
    dampingHz: 3500,
    stereoWidth: 0.78,
    earlyTapsMs: [23, 34, 49, 67, 83, 101],
  },
  room_6d_3d: {
    id: 'room_6d_3d',
    name: 'غرفة سداسية الأبعاد (عمق محيطي ثلاثي الأبعاد 3D)',
    shortName: 'سداسية 3D',
    description: 'انفراج ستيريو محيطي ثلاثي الأبعاد يلفّ الصوت بعمق فضائي رحب ومتدرج.',
    dimensionsLabel: 'سداسية · عمق 3D محيطي',
    delayLeftSec: 0.029,
    delayRightSec: 0.043,
    crossFeedback: 0.33,
    baseDecaySec: 1.5,
    maxDecaySec: 2.45,
    dampingHz: 3400,
    stereoWidth: 0.96,
    earlyTapsMs: [29, 43, 61, 83, 107, 131, 157],
  },
  grand_mihrab: {
    id: 'grand_mihrab',
    name: 'قاعة / محراب واسع',
    shortName: 'محراب واسع',
    description: 'يحاكي قبة المحراب والمساجد الرحبة بعمق مهيب مع بقاء مخارج الحروف واضحة.',
    dimensionsLabel: 'محراب · امتداد 2.2s+',
    delayLeftSec: 0.038,
    delayRightSec: 0.059,
    crossFeedback: 0.36,
    baseDecaySec: 1.85,
    maxDecaySec: 3.0,
    dampingHz: 3200,
    stereoWidth: 0.92,
    earlyTapsMs: [38, 59, 89, 127, 163, 211],
  },
};

export const ACOUSTIC_ROOM_LIST: AcousticRoomSpec[] = [
  ACOUSTIC_ROOM_SPECS.studio_isolated,
  ACOUSTIC_ROOM_SPECS.room_4d,
  ACOUSTIC_ROOM_SPECS.room_5d,
  ACOUSTIC_ROOM_SPECS.room_6d_3d,
  ACOUSTIC_ROOM_SPECS.grand_mihrab,
];

/**
 * Generates a geometric stereo impulse response matching the chosen Acoustic Room
 * with discrete architectural early reflections + smooth diffuse tail.
 */
export function generateAcousticRoomImpulseSamples(
  sampleRate: number,
  roomId: AcousticRoomId,
  roomDepthPct: number
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const spec = ACOUSTIC_ROOM_SPECS[roomId] ?? ACOUSTIC_ROOM_SPECS.room_4d;
  const depthNorm = clamp(roomDepthPct / 100, 0, 1);
  const decaySec = spec.baseDecaySec + (spec.maxDecaySec - spec.baseDecaySec) * depthNorm;
  const preDelayMs = Math.round(spec.delayLeftSec * 1000);

  const [left, right] = generateStudioImpulseSamples(
    sampleRate,
    decaySec,
    spec.dampingHz,
    preDelayMs
  );

  // Inject crisp architectural early reflections with alternating stereo polarity for 3D depth
  const earlyScale = 0.24 + depthNorm * 0.22;
  for (let idx = 0; idx < spec.earlyTapsMs.length; idx++) {
    const tapMs = spec.earlyTapsMs[idx] * (0.85 + depthNorm * 0.3);
    const samplePos = Math.floor((tapMs / 1000) * sampleRate);
    if (samplePos <= 0 || samplePos >= left.length - 4) continue;

    const tapDecay = Math.pow(0.76, idx) * earlyScale;
    const isLeftLead = idx % 2 === 0;
    const widthSign = spec.stereoWidth > 0.85 && idx >= 2 ? -1 : 1;
    const lGain = (isLeftLead ? 1.0 : 1.0 - spec.stereoWidth * 0.45) * tapDecay;
    const rGain = (isLeftLead ? 1.0 - spec.stereoWidth * 0.45 : 1.0) * tapDecay * widthSign;

    // Soft 3-sample reflection pulse (prevents harsh metallic clicks)
    left[samplePos - 1] = clamp(left[samplePos - 1] + lGain * 0.25, -1, 1);
    left[samplePos] = clamp(left[samplePos] + lGain * 0.65, -1, 1);
    left[samplePos + 1] = clamp(left[samplePos + 1] + lGain * 0.25, -1, 1);

    right[samplePos - 1] = clamp(right[samplePos - 1] + rGain * 0.25, -1, 1);
    right[samplePos] = clamp(right[samplePos] + rGain * 0.65, -1, 1);
    right[samplePos + 1] = clamp(right[samplePos + 1] + rGain * 0.25, -1, 1);
  }

  // Re-normalize to restrained L2 studio room energy (0.80)
  let sumL = 0;
  let sumR = 0;
  for (let i = 0; i < left.length; i++) {
    sumL += left[i] * left[i];
    sumR += right[i] * right[i];
  }
  const targetL2 = 0.8;
  const sL = targetL2 / Math.max(Math.sqrt(sumL), 1e-6);
  const sR = targetL2 / Math.max(Math.sqrt(sumR), 1e-6);
  for (let i = 0; i < left.length; i++) {
    left[i] = clamp(left[i] * sL, -1, 1);
    right[i] = clamp(right[i] * sR, -1, 1);
  }

  return [left, right];
}

// ============================================================================
// 2. Ambient Natural Background Synthesizers (Soft Rain & Gentle Wind)
// ============================================================================

function applySeamlessLoopCrossfade(
  left: Float32Array<ArrayBuffer>,
  right: Float32Array<ArrayBuffer>,
  fadeSamples: number
): void {
  const n = left.length;
  const fade = Math.min(fadeSamples, Math.floor(n / 6));
  if (fade <= 1) return;
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    const tailIdx = n - fade + i;
    // Equal-power blend of tail into start, then mirror at end for click-free loop
    const wIn = Math.sin(t * Math.PI * 0.5);
    const wOut = Math.cos(t * Math.PI * 0.5);
    left[i] = left[i] * wIn + left[tailIdx] * wOut;
    right[i] = right[i] * wIn + right[tailIdx] * wOut;
  }
}

/**
 * Pure Web Audio Soft Rain Synthesizer (Pink noise bed + warm rainfall band shaping +
 * subtle organic stereo raindrop micro-transients, seamlessly loopable).
 */
export function generateSoftRainSamples(
  sampleRate: number,
  durationSec = 8.0
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const length = Math.max(sampleRate, Math.floor(sampleRate * durationSec));
  const left = new Float32Array(new ArrayBuffer(length * 4));
  const right = new Float32Array(new ArrayBuffer(length * 4));

  let seedL = 987654321;
  let seedR = 362436069;
  const nextWhiteL = () => {
    seedL = (1664525 * seedL + 1013904223) >>> 0;
    return (seedL / 0xffffffff) * 2 - 1;
  };
  const nextWhiteR = () => {
    seedR = (1664525 * seedR + 1013904223) >>> 0;
    return (seedR / 0xffffffff) * 2 - 1;
  };

  // Paul Kellet pink noise filters (independent L/R stereo channels)
  let b0L = 0, b1L = 0, b2L = 0, b3L = 0, b4L = 0, b5L = 0, b6L = 0;
  let b0R = 0, b1R = 0, b2R = 0, b3R = 0, b4R = 0, b5R = 0, b6R = 0;

  // Warm rain bandpass/smoothing states (removes harsh hiss > 4.2kHz and sub-rumble < 350Hz)
  let hpL = 0, lpL = 0;
  let hpR = 0, lpR = 0;
  const dt = 1 / sampleRate;
  const hpAlpha = dt / (1 / (2 * Math.PI * 380) + dt);
  const lpAlpha = dt / (1 / (2 * Math.PI * 3900) + dt);

  for (let i = 0; i < length; i++) {
    const wL = nextWhiteL();
    const wR = nextWhiteR();

    b0L = 0.99886 * b0L + wL * 0.0555179;
    b1L = 0.99332 * b1L + wL * 0.0750759;
    b2L = 0.96900 * b2L + wL * 0.1538520;
    b3L = 0.86650 * b3L + wL * 0.3104856;
    b4L = 0.55000 * b4L + wL * 0.5329522;
    b5L = -0.7616 * b5L - wL * 0.0168980;
    const pinkL = (b0L + b1L + b2L + b3L + b4L + b5L + b6L + wL * 0.5362) * 0.09;
    b6L = wL * 0.115926;

    b0R = 0.99886 * b0R + wR * 0.0555179;
    b1R = 0.99332 * b1R + wR * 0.0750759;
    b2R = 0.96900 * b2R + wR * 0.1538520;
    b3R = 0.86650 * b3R + wR * 0.3104856;
    b4R = 0.55000 * b4R + wR * 0.5329522;
    b5R = -0.7616 * b5R - wR * 0.0168980;
    const pinkR = (b0R + b1R + b2R + b3R + b4R + b5R + b6R + wR * 0.5362) * 0.09;
    b6R = wR * 0.115926;

    // Gentle rainfall shower modulation
    const t = i / sampleRate;
    const swellL = 0.88 + 0.12 * Math.sin(2 * Math.PI * (1 / durationSec) * t);
    const swellR = 0.88 + 0.12 * Math.sin(2 * Math.PI * (1 / durationSec) * t + 1.7);

    hpL += hpAlpha * (pinkL - hpL);
    const highPassedL = pinkL - hpL;
    lpL += lpAlpha * (highPassedL - lpL);

    hpR += hpAlpha * (pinkR - hpR);
    const highPassedR = pinkR - hpR;
    lpR += lpAlpha * (highPassedR - lpR);

    left[i] = lpL * swellL * 0.85;
    right[i] = lpR * swellR * 0.85;
  }

  // Add gentle organic water droplets across stereo field
  const dropCount = Math.floor(durationSec * 22);
  let dropSeed = 51505150;
  const nextRand = () => {
    dropSeed = (1664525 * dropSeed + 1013904223) >>> 0;
    return dropSeed / 0xffffffff;
  };
  for (let d = 0; d < dropCount; d++) {
    const start = Math.floor(nextRand() * (length - Math.floor(sampleRate * 0.06)));
    const freq = 950 + nextRand() * 1900;
    const dropDur = Math.floor(sampleRate * (0.012 + nextRand() * 0.022));
    const amp = 0.028 + nextRand() * 0.042;
    const pan = nextRand(); // 0=left, 1=right
    const gL = Math.cos(pan * Math.PI * 0.5) * amp;
    const gR = Math.sin(pan * Math.PI * 0.5) * amp;

    for (let k = 0; k < dropDur && start + k < length; k++) {
      const env = Math.exp((-6.5 * k) / dropDur);
      const pitchGlide = freq * (1 + 0.25 * (k / dropDur));
      const s = Math.sin((2 * Math.PI * pitchGlide * k) / sampleRate) * env;
      left[start + k] = clamp(left[start + k] + s * gL, -0.95, 0.95);
      right[start + k] = clamp(right[start + k] + s * gR, -0.95, 0.95);
    }
  }

  applySeamlessLoopCrossfade(left, right, Math.floor(sampleRate * 0.25));
  return [left, right];
}

/**
 * Pure Web Audio Gentle Natural Wind & Breeze Synthesizer (stereo slowly drifting resonant
 * airflow beds with zero harsh rumble or whistle, seamlessly loopable).
 */
export function generateGentleWindSamples(
  sampleRate: number,
  durationSec = 10.0
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const length = Math.max(sampleRate, Math.floor(sampleRate * durationSec));
  const left = new Float32Array(new ArrayBuffer(length * 4));
  const right = new Float32Array(new ArrayBuffer(length * 4));

  let seedL = 777123456;
  let seedR = 222987654;
  const nextWhiteL = () => {
    seedL = (1664525 * seedL + 1013904223) >>> 0;
    return (seedL / 0xffffffff) * 2 - 1;
  };
  const nextWhiteR = () => {
    seedR = (1664525 * seedR + 1013904223) >>> 0;
    return (seedR / 0xffffffff) * 2 - 1;
  };

  // Dual state-variable bandpass resonators per channel for organic sweeping breeze
  let lowL = 0, bandL = 0;
  let lowR = 0, bandR = 0;
  let airL = 0, airR = 0;
  let dcL = 0, dcR = 0;
  const baseCycles = 1 / durationSec;

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const wL = nextWhiteL();
    const wR = nextWhiteR();

    // Smooth breeze gust envelope (periodic over durationSec for seamless loop)
    const gustL = 0.58 + 0.34 * Math.sin(2 * Math.PI * baseCycles * t) + 0.14 * Math.sin(4 * Math.PI * baseCycles * t + 0.8);
    const gustR = 0.58 + 0.34 * Math.sin(2 * Math.PI * baseCycles * t + 1.9) + 0.14 * Math.sin(4 * Math.PI * baseCycles * t + 2.4);

    // Sweeping center frequency between 210Hz and 520Hz
    const fL = 240 + 210 * (0.5 + 0.5 * Math.sin(2 * Math.PI * baseCycles * t + 0.3));
    const fR = 260 + 220 * (0.5 + 0.5 * Math.sin(2 * Math.PI * baseCycles * t + 2.1));

    const coeffL = clamp(2 * Math.sin((Math.PI * fL) / sampleRate), 0.01, 0.35);
    const coeffR = clamp(2 * Math.sin((Math.PI * fR) / sampleRate), 0.01, 0.35);
    const qDamp = 0.42; // Soft, airy resonance (no whistling)

    const highL = wL - lowL - qDamp * bandL;
    bandL += coeffL * highL;
    lowL += coeffL * bandL;

    const highR = wR - lowR - qDamp * bandR;
    bandR += coeffR * highR;
    lowR += coeffR * bandR;

    // Gentle high-air shimmer (~1.1kHz lowpass)
    airL += 0.14 * (wL - airL);
    airR += 0.14 * (wR - airR);

    const mixL = (bandL * 0.24 + airL * 0.032) * gustL;
    const mixR = (bandR * 0.24 + airR * 0.032) * gustR;

    // Remove DC / sub-60Hz mud
    dcL += 0.008 * (mixL - dcL);
    dcR += 0.008 * (mixR - dcR);

    left[i] = clamp(mixL - dcL, -0.9, 0.9);
    right[i] = clamp(mixR - dcR, -0.9, 0.9);
  }

  applySeamlessLoopCrossfade(left, right, Math.floor(sampleRate * 0.3));
  return [left, right];
}

// ============================================================================
// 3. Arabic Maqam Auto-Tune (Microtonal Scale Mapping & Pitch/Formant Smoothing)
// ============================================================================

export interface ArabicMaqamSpec {
  id: ArabicMaqamId;
  name: string;
  character: string;
  scaleNotes: string;
  cents: number[]; // Intervals in cents within 1200-cent octave (supports authentic quarter-tones!)
}

export const ARABIC_MAQAM_SPECS: Record<ArabicMaqamId, ArabicMaqamSpec> = {
  bayati: {
    id: 'bayati',
    name: 'بياتي',
    character: 'خشوع وتأمل ودفء عربي أصيل',
    scaleNotes: 'ربع تون على الدرجة الثانية (150 سنت)',
    cents: [0, 150, 300, 500, 700, 800, 1000],
  },
  rast: {
    id: 'rast',
    name: 'رست',
    character: 'وقار وفخامة واستقرار صوتي',
    scaleNotes: 'ربع تون على الثالثة والسابعة (350 · 1050)',
    cents: [0, 200, 350, 500, 700, 900, 1050],
  },
  saba: {
    id: 'saba',
    name: 'صبا',
    character: 'روحانية وشجن عميق للتلاوات المؤثرة',
    scaleNotes: 'ربع تون ثانية مع رابعة ناقصة (150 · 400)',
    cents: [0, 150, 300, 400, 700, 800, 1000],
  },
  hijaz: {
    id: 'hijaz',
    name: 'حجاز',
    character: 'أصالة شرقية مهيبة وامتداد روحاني',
    scaleNotes: 'بعد زائد شرقي مميز (100 ← 400 سنت)',
    cents: [0, 100, 400, 500, 700, 800, 1000],
  },
  nahawand: {
    id: 'nahawand',
    name: 'نهاوند',
    character: 'عذوبة وهدوء وتدفق ناعم قريب للقلب',
    scaleNotes: 'سلم ناعم متدرج بدون ربع تون',
    cents: [0, 200, 300, 500, 700, 800, 1100],
  },
  kurd: {
    id: 'kurd',
    name: 'كرد',
    character: 'رقة وعصرية تناسب التلاوات الحديثة والإنشاد',
    scaleNotes: 'بداية نصف تون ناعمة ومريحة للأذن',
    cents: [0, 100, 300, 500, 700, 800, 1000],
  },
  ajam: {
    id: 'ajam',
    name: 'عجم',
    character: 'وضوح وإشراق وقوة في مخارج الصوت',
    scaleNotes: 'سلم مشرق وواضح عالي النقاء',
    cents: [0, 200, 400, 500, 700, 900, 1100],
  },
};

export const ARABIC_MAQAM_LIST: ArabicMaqamSpec[] = [
  ARABIC_MAQAM_SPECS.bayati,
  ARABIC_MAQAM_SPECS.rast,
  ARABIC_MAQAM_SPECS.saba,
  ARABIC_MAQAM_SPECS.hijaz,
  ARABIC_MAQAM_SPECS.nahawand,
  ARABIC_MAQAM_SPECS.kurd,
  ARABIC_MAQAM_SPECS.ajam,
];

/**
 * Finds the nearest authentic frequency (Hz) belonging to the chosen Arabic Maqam
 * relative to the vocal's root tonic frequency (supports microtonal quarter-tones).
 */
export function findNearestMaqamFrequency(
  freqHz: number,
  rootFreqHz: number,
  maqamId: ArabicMaqamId
): number {
  if (!Number.isFinite(freqHz) || freqHz <= 40 || !Number.isFinite(rootFreqHz) || rootFreqHz <= 40) {
    return freqHz;
  }
  const spec = ARABIC_MAQAM_SPECS[maqamId] ?? ARABIC_MAQAM_SPECS.bayati;
  const totalCents = 1200 * Math.log2(freqHz / rootFreqHz);
  const octave = Math.floor(totalCents / 1200);
  const remCents = totalCents - octave * 1200; // 0..1200

  let bestDiff = Infinity;
  let bestTargetCents = totalCents;

  // Check current octave degrees + wrap-around to next octave tonic (1200)
  for (let i = 0; i <= spec.cents.length; i++) {
    const degree = i < spec.cents.length ? spec.cents[i] : 1200;
    const diff = degree - remCents;
    if (Math.abs(diff) < Math.abs(bestDiff)) {
      bestDiff = diff;
      bestTargetCents = octave * 1200 + degree;
    }
  }

  return rootFreqHz * Math.pow(2, bestTargetCents / 1200);
}

/**
 * Fast voiced pitch estimator on a single short analysis frame using decimated normalized
 * autocorrelation (only fires on tonal vocal frames, ignoring unvoiced consonants & noise).
 */
function detectFramePitchHz(
  samples: Float32Array,
  startIdx: number,
  frameSize: number,
  sampleRate: number
): { freqHz: number; clarity: number; rms: number } {
  const end = Math.min(samples.length, startIdx + frameSize);
  const len = end - startIdx;
  if (len < 256) return { freqHz: 0, clarity: 0, rms: 0 };

  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const v = samples[startIdx + i];
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / len);
  if (rms < 0.014) return { freqHz: 0, clarity: 0, rms }; // Below ~-37 dBFS: unvoiced / quiet

  // Decimate by 2 for crisp mobile speed (Nyquist >= 11kHz easily covers 75-460Hz vocal f0)
  const decim = sampleRate >= 32000 ? 2 : 1;
  const effRate = sampleRate / decim;
  const minLag = Math.max(8, Math.floor(effRate / 460));
  const maxLag = Math.min(Math.floor(len / decim) - 8, Math.floor(effRate / 75));
  if (maxLag <= minLag) return { freqHz: 0, clarity: 0, rms };

  const dLen = Math.floor(len / decim);
  let bestLag = -1;
  let bestCorr = 0;
  let seenDrop = false;
  let prevCorr = 1.0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let dot = 0;
    let eA = 0;
    let eB = 0;
    const limit = dLen - lag;
    for (let i = 0; i < limit; i++) {
      const a = samples[startIdx + i * decim];
      const b = samples[startIdx + (i + lag) * decim];
      dot += a * b;
      eA += a * a;
      eB += b * b;
    }
    const corr = dot / Math.max(Math.sqrt(eA * eB), 1e-8);
    if (!seenDrop && corr < prevCorr && corr < 0.55) {
      seenDrop = true;
    }
    if (seenDrop && corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
    prevCorr = corr;
  }

  if (bestLag < 0 || bestCorr < 0.56) {
    return { freqHz: 0, clarity: bestCorr, rms };
  }

  return { freqHz: effRate / bestLag, clarity: bestCorr, rms };
}

/**
 * Arabic Auto-Tune & Formant Smoothing DSP:
 * - Quantizes detected voiced vocal pitch toward the nearest microtonal degree of the selected
 *   Arabic Maqam (Bayati, Rast, Saba, Hijaz, Nahawand, Kurd, Ajam)
 * - Uses 50%-overlap Hann-windowed pitch-period-coherent resampling so duration stays identical,
 *   consonants stay untouched, and Retune Speed smoothly blends from natural human warmth (0-40%)
 *   to crisp studio tuning (70-100%).
 */
export function applyArabicMaqamAutoTune(
  samples: Float32Array,
  sampleRate: number,
  options: {
    maqam: ArabicMaqamId;
    retuneSpeed: number; // 0..100
    rootFreqHz?: number;
  }
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(new ArrayBuffer(samples.length * 4));
  if (samples.length === 0) return out;

  const speedNorm = clamp(options.retuneSpeed / 100, 0, 1);
  if (speedNorm <= 0.01) {
    out.set(samples);
    return out;
  }

  // Anchor tonic to reciter's natural vocal key (snapped to nearest concert semitone) unless provided
  let rootFreqHz = options.rootFreqHz;
  if (!rootFreqHz || rootFreqHz < 65 || rootFreqHz > 420) {
    const pitchEst = estimatePitchAndTone(samples, sampleRate, 1600);
    const midi = Math.round(69 + 12 * Math.log2(clamp(pitchEst.fundamentalHz, 85, 320) / 440));
    rootFreqHz = 440 * Math.pow(2, (midi - 69) / 12);
  }

  // Frame size ~32ms (power of 2 friendly) with 50% overlap Hann window
  const frameSize = sampleRate >= 36000 ? 1408 : 768;
  const hop = frameSize >> 1;
  const window = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }

  const weightAcc = new Float32Array(samples.length);
  const strength = 0.25 + speedNorm * 0.72; // 25% gentle pull -> 97% crisp lock
  const trackAlpha = 0.16 + speedNorm * 0.62; // Slow smooth glide -> fast retune
  let smoothedRatio = 1.0;

  for (let pos = 0; pos < samples.length; pos += hop) {
    const { freqHz, clarity } = detectFramePitchHz(samples, pos, frameSize, sampleRate);

    let targetRatio = 1.0;
    if (freqHz > 75 && freqHz < 460 && clarity >= 0.56) {
      const maqamHz = findNearestMaqamFrequency(freqHz, rootFreqHz, options.maqam);
      const rawRatio = clamp(maqamHz / freqHz, 0.91, 1.1);
      // Blend toward exact maqam ratio based on retune strength & pitch clarity
      const effStrength = strength * clamp((clarity - 0.5) * 2.2, 0.35, 1.0);
      targetRatio = 1 + (rawRatio - 1) * effStrength;
    }

    smoothedRatio += trackAlpha * (targetRatio - smoothedRatio);

    const frameEnd = Math.min(samples.length, pos + frameSize);
    const actualLen = frameEnd - pos;

    if (Math.abs(smoothedRatio - 1) < 0.0025 || freqHz <= 0) {
      // Pass frame cleanly untouched (preserves consonants & silent air)
      for (let i = 0; i < actualLen; i++) {
        const w = window[i];
        out[pos + i] += samples[pos + i] * w;
        weightAcc[pos + i] += w;
      }
    } else {
      // Period-coherent windowed resampling around frame center to minimize phase smearing
      const center = actualLen * 0.5;
      const periodSamples = sampleRate / clamp(freqHz, 75, 460);

      for (let i = 0; i < actualLen; i++) {
        const w = window[i];
        let rel = (i - center) * smoothedRatio;
        // Wrap smoothly by pitch periods if resampling reaches outside frame bounds
        while (center + rel < 0) rel += periodSamples;
        while (center + rel >= actualLen - 1) rel -= periodSamples;

        const readPos = pos + clamp(center + rel, 0, actualLen - 1.001);
        const i0 = Math.floor(readPos);
        const frac = readPos - i0;
        const s0 = samples[i0];
        const s1 = samples[Math.min(samples.length - 1, i0 + 1)];
        const interp = s0 + (s1 - s0) * frac;

        out[pos + i] += interp * w;
        weightAcc[pos + i] += w;
      }
    }
  }

  // Normalize overlap-add weights + apply subtle formant smoothing warmth
  let prev = 0;
  const formSmooth = speedNorm * 0.09; // Subtle vocal polish without dulling consonants
  for (let i = 0; i < samples.length; i++) {
    const raw = weightAcc[i] > 1e-4 ? out[i] / weightAcc[i] : samples[i];
    const polished = raw * (1 - formSmooth) + prev * formSmooth;
    prev = polished;
    out[i] = clamp(polished, -0.98, 0.98);
  }

  return out;
}

export function createDefaultStudioEffects(): StudioEffectsSettings {
  return {
    roomEnabled: false,
    roomId: 'room_4d',
    roomDepth: 45,
    rainVolume: 0,
    windVolume: 0,
    autoTuneEnabled: false,
    maqam: 'bayati',
    retuneSpeed: 38,
  };
}

