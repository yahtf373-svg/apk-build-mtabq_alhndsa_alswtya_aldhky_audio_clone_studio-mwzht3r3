import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACOUSTIC_ROOM_LIST,
  ARABIC_MAQAM_LIST,
  analyzeAcousticProfile,
  analyzeSpectrumBands,
  applyArabicMaqamAutoTune,
  applySoftNoiseGate,
  computeEffectiveDecaySec,
  computeMatchedEqGains,
  computeRadix2Fft,
  computeWaveformPeaks,
  computeWetDryGains,
  createDefaultFineTune,
  encodeWavFromChannels,
  estimateReverbMetrics,
  findNearestMaqamFrequency,
  formatDuration,
  generateAcousticRoomImpulseSamples,
  generateGentleWindSamples,
  generateSoftRainSamples,
  generateStudioImpulseSamples,
  uint8ArrayToBase64,
} from './dspMath';

function makeSine(freqHz: number, sampleRate: number, durationSec: number, amp = 0.6): Float32Array {
  const len = Math.floor(sampleRate * durationSec);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amp;
  }
  return out;
}

/**
 * Generates a realistic multi-phrase vocal test signal with pauses between verses.
 * When rt60Sec > 0, appends an exponential stereo reverb tail into each silence gap.
 */
function makeRecitationWithPauses(
  sampleRate: number,
  rt60Sec: number,
  tailAmp: number
): [Float32Array, Float32Array] {
  const totalSec = 7.0;
  const len = Math.floor(sampleRate * totalSec);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  const phrases = [
    { start: 0.2, end: 1.2 },
    { start: 2.6, end: 3.6 },
    { start: 5.0, end: 5.8 },
  ];

  for (const p of phrases) {
    const startIdx = Math.floor(p.start * sampleRate);
    const endIdx = Math.floor(p.end * sampleRate);
    for (let i = startIdx; i < endIdx && i < len; i++) {
      const t = i / sampleRate;
      const v =
        (Math.sin(2 * Math.PI * 150 * t) * 0.5 + Math.sin(2 * Math.PI * 450 * t) * 0.25) * 0.65;
      left[i] += v;
      right[i] += v;
    }

    if (rt60Sec > 0 && tailAmp > 0) {
      const decaySamples = Math.floor(rt60Sec * sampleRate);
      const decayRate = 6.907755 / decaySamples;
      for (let d = 0; d < decaySamples && endIdx + d < len; d++) {
        const idx = endIdx + d;
        const t = idx / sampleRate;
        const env = Math.exp(-decayRate * d) * tailAmp;
        left[idx] += Math.sin(2 * Math.PI * 150 * t + 0.3) * env;
        right[idx] += Math.sin(2 * Math.PI * 150 * t + 1.4) * env;
      }
    }
  }

  return [left, right];
}

test('computeRadix2Fft peaks at the exact input sine bin', () => {
  const n = 256;
  const targetBin = 12;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    real[i] = Math.cos((2 * Math.PI * targetBin * i) / n);
  }
  computeRadix2Fft(real, imag);

  let maxBin = 0;
  let maxMag = 0;
  for (let b = 0; b < n / 2; b++) {
    const mag = Math.hypot(real[b], imag[b]);
    if (mag > maxMag) {
      maxMag = mag;
      maxBin = b;
    }
  }
  assert.equal(maxBin, targetBin);
  assert.ok(maxMag > 100);
});

test('analyzeSpectrumBands distinguishes bass-heavy vs treble-heavy signals', () => {
  const sr = 44100;
  const bassSignal = makeSine(120, sr, 0.5);
  const trebleSignal = makeSine(4500, sr, 0.5);

  const bassSpec = analyzeSpectrumBands(bassSignal, sr);
  const trebleSpec = analyzeSpectrumBands(trebleSignal, sr);

  assert.ok(bassSpec.bassPct > trebleSpec.bassPct, '120Hz sine should have higher bass percentage');
  assert.ok(trebleSpec.treblePct > bassSpec.treblePct, '4500Hz sine should have higher treble percentage');
  assert.equal(bassSpec.bassPct + bassSpec.midPct + bassSpec.treblePct, 100);
  assert.equal(trebleSpec.bassPct + trebleSpec.midPct + trebleSpec.treblePct, 100);
});

test('estimateReverbMetrics calibrates dry, soft modern studio (0.18-0.28 / 1.1-1.5s), and caps <= 0.35 unless massive', () => {
  const sr = 22050;
  const [dryL, dryR] = makeRecitationWithPauses(sr, 0, 0);
  const [studioL, studioR] = makeRecitationWithPauses(sr, 1.35, 0.14);
  const [richL, richR] = makeRecitationWithPauses(sr, 1.85, 0.24);
  const [hugeL, hugeR] = makeRecitationWithPauses(sr, 2.9, 0.48);

  const dryRes = estimateReverbMetrics(dryL, dryR, sr);
  const studioRes = estimateReverbMetrics(studioL, studioR, sr);
  const richRes = estimateReverbMetrics(richL, richR, sr);
  const hugeRes = estimateReverbMetrics(hugeL, hugeR, sr);

  assert.ok(dryRes.reverbWetMix <= 0.16, `Dry recitation wetMix (${dryRes.reverbWetMix}) should stay <= 0.16`);
  assert.equal(dryRes.preDelayMs, 25);

  assert.ok(
    studioRes.reverbWetMix >= 0.18 && studioRes.reverbWetMix <= 0.28,
    `Soft studio wetMix (${studioRes.reverbWetMix}) should be in 0.18-0.28 range`
  );
  assert.ok(
    studioRes.reverbDecaySec >= 1.1 && studioRes.reverbDecaySec <= 1.5,
    `Soft studio decay (${studioRes.reverbDecaySec}s) should be in 1.1s-1.5s range`
  );
  assert.equal(studioRes.preDelayMs, 25);

  assert.ok(
    richRes.reverbWetMix <= 0.35,
    `Non-massive hall wetMix (${richRes.reverbWetMix}) must stay <= 0.35 automatically`
  );
  assert.ok(
    hugeRes.reverbWetMix > 0.35 && hugeRes.reverbWetMix <= 0.46,
    `Truly massive mosque reverb wetMix (${hugeRes.reverbWetMix}) should exceed 0.35 cleanly`
  );
  assert.equal(hugeRes.preDelayMs, 25);
});

test('analyzeAcousticProfile extracts valid pitch, dynamics, and reverb profile', () => {
  const sr = 44100;
  const signal = makeSine(180, sr, 1.2, 0.5);
  const profile = analyzeAcousticProfile(signal, signal, sr);

  assert.ok(profile.tone.fundamentalHz >= 165 && profile.tone.fundamentalHz <= 195);
  assert.ok(profile.reverbDecaySec >= 0.4 && profile.reverbDecaySec <= 3.8);
  assert.ok(profile.dynamics.presenceScore >= 40 && profile.dynamics.presenceScore <= 100);
  assert.ok(profile.reverbRoomLabel.length > 0);
});

test('computeMatchedEqGains includes 180Hz warmth (+2.5dB) & 3200Hz clarity (+3.0dB) baseline and clamps safely', () => {
  const sr = 44100;
  const refProfile = analyzeAcousticProfile(makeSine(180, sr, 0.5), null, sr);
  const neutralFineTune = {
    ...createDefaultFineTune(refProfile),
    clarityBoost: 0,
    warmthBoost: 0,
    sharpnessBoost: 0,
  };
  // Identical ref & target should still preserve the +2.5dB warmth (180Hz) & +3.0dB clarity (3200Hz) studio vocal foundation
  const neutralEq = computeMatchedEqGains(refProfile, refProfile, neutralFineTune);
  assert.equal(neutralEq.subBass, 2.5);
  assert.equal(neutralEq.presence, 3.0);

  const extremeGains = computeMatchedEqGains(refProfile, null, {
    ...neutralFineTune,
    clarityBoost: 6,
    warmthBoost: 6,
    sharpnessBoost: 6,
  });
  for (const val of Object.values(extremeGains)) {
    assert.ok(Number.isFinite(val));
    assert.ok(val >= -8 && val <= 9.5, `EQ gain ${val} exceeded safe clamp bounds`);
  }
});

test('computeWetDryGains anchors dryGain at 0.85 and maps wetGain 1:1 from 0% up to 80%', () => {
  const g0 = computeWetDryGains(0);
  const g24 = computeWetDryGains(24);
  const g35 = computeWetDryGains(35);
  const g65 = computeWetDryGains(65);
  const g80 = computeWetDryGains(80);

  assert.equal(g0.dryGain, 0.85);
  assert.equal(g0.wetGain, 0);
  assert.equal(g24.dryGain, 0.85);
  assert.equal(g24.wetGain, 0.24);
  assert.equal(g35.dryGain, 0.85);
  assert.equal(g35.wetGain, 0.35);
  assert.equal(g65.dryGain, 0.85);
  assert.equal(g65.wetGain, 0.65);
  assert.equal(g80.wetGain, 0.8);
  assert.ok(g80.dryGain <= 0.85 && g80.dryGain >= 0.8);
});

test('applySoftNoiseGate suppresses signals below -38dB while passing active vocals cleanly', () => {
  const sr = 22050;
  const totalSec = 1.5;
  const len = Math.floor(sr * totalSec);
  const input = new Float32Array(len);

  // 0.0s..0.4s: quiet room noise / breath (~ -46 dBFS RMS -> peak ~0.007)
  // 0.4s..0.9s: active vocal phrase (~ -14 dBFS RMS -> peak ~0.28)
  // 0.9s..1.5s: quiet room noise (~ -46 dBFS RMS -> peak ~0.007)
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const isVocal = t >= 0.4 && t < 0.9;
    const amp = isVocal ? 0.28 : 0.007;
    input[i] = Math.sin(2 * Math.PI * 220 * t) * amp;
  }

  const gated = applySoftNoiseGate(input, sr, { thresholdDb: -38 });
  assert.equal(gated.length, input.length);

  const segmentRms = (arr: Float32Array, startSec: number, endSec: number) => {
    const s = Math.floor(startSec * sr);
    const e = Math.floor(endSec * sr);
    let sumSq = 0;
    for (let i = s; i < e; i++) sumSq += arr[i] * arr[i];
    return Math.sqrt(sumSq / Math.max(1, e - s));
  };

  const preIn = segmentRms(input, 0.1, 0.35);
  const preOut = segmentRms(gated, 0.1, 0.35);
  const vocalIn = segmentRms(input, 0.5, 0.85);
  const vocalOut = segmentRms(gated, 0.5, 0.85);
  const postIn = segmentRms(input, 1.25, 1.48);
  const postOut = segmentRms(gated, 1.25, 1.48);

  assert.ok(
    preOut < preIn * 0.15,
    `Pre-phrase -46dB room noise should be heavily gated (in=${preIn}, out=${preOut})`
  );
  assert.ok(
    vocalOut > vocalIn * 0.9,
    `Active -14dB vocal should pass near unity (in=${vocalIn}, out=${vocalOut})`
  );
  assert.ok(
    postOut < postIn * 0.2,
    `Post-phrase -46dB room noise should gate down cleanly after release (in=${postIn}, out=${postOut})`
  );
});

test('generateStudioImpulseSamples enforces 25ms pre-delay, fast progressive damping, and 0.85 L2 energy', () => {
  const sr = 44100;
  const [irL, irR] = generateStudioImpulseSamples(sr, 1.35, 3600, 25);
  assert.equal(irL.length, irR.length);

  const preDelaySamples = Math.floor(0.025 * sr);
  for (let i = 0; i < preDelaySamples; i++) {
    assert.equal(irL[i], 0, 'Pre-delay samples must remain silent');
    assert.equal(irR[i], 0, 'Pre-delay samples must remain silent');
  }

  let totalEnergyL = 0;
  let earlyEnergy = 0;
  let lateEnergy = 0;
  for (let i = 0; i < irL.length; i++) {
    assert.ok(Number.isFinite(irL[i]) && Number.isFinite(irR[i]));
    totalEnergyL += irL[i] * irL[i];
    if (i > preDelaySamples + 1000 && i < preDelaySamples + 12000) earlyEnergy += irL[i] * irL[i];
    if (i > irL.length - 12000) lateEnergy += irL[i] * irL[i];
  }
  const l2 = Math.sqrt(totalEnergyL);
  assert.ok(l2 >= 0.78 && l2 <= 0.92, `Expected calibrated velvety studio L2 energy ~0.85, got ${l2}`);
  assert.ok(earlyEnergy > lateEnergy * 10, 'Reverb impulse should decay strongly toward tail');

  const profile = analyzeAcousticProfile(makeSine(180, sr, 0.5), null, sr);
  assert.ok(computeEffectiveDecaySec(profile, createDefaultFineTune(profile)) >= 0.4);
});

test('encodeWavFromChannels writes valid RIFF/WAVE PCM16 header and Base64 round-trips', () => {
  const sr = 44100;
  const chL = makeSine(440, sr, 0.1, 0.9);
  const chR = makeSine(660, sr, 0.1, 0.9);
  const wav = encodeWavFromChannels([chL, chR], sr);

  const headerText = String.fromCharCode(...wav.slice(0, 4));
  const waveText = String.fromCharCode(...wav.slice(8, 12));
  const view = new DataView(wav.buffer);

  assert.equal(headerText, 'RIFF');
  assert.equal(waveText, 'WAVE');
  assert.equal(view.getUint16(22, true), 2); // stereo
  assert.equal(view.getUint32(24, true), sr);
  assert.equal(view.getUint16(34, true), 16); // 16-bit
  assert.equal(wav.byteLength, 44 + chL.length * 4);

  const b64 = uint8ArrayToBase64(wav);
  const decoded = Buffer.from(b64, 'base64');
  assert.equal(decoded.byteLength, wav.byteLength);
  assert.equal(decoded[0], wav[0]);
  assert.equal(decoded[decoded.length - 1], wav[wav.length - 1]);
});

test('computeWaveformPeaks and formatDuration return clean UI-ready values', () => {
  const peaks = computeWaveformPeaks(makeSine(300, 8000, 0.25), 64);
  assert.equal(peaks.length, 64);
  assert.ok(peaks.every((p) => p >= 0.05 && p <= 1));
  assert.equal(formatDuration(125), '02:05');
  assert.equal(formatDuration(0), '00:00');
});

test('generateAcousticRoomImpulseSamples generates 5 distinct calibrated geometric room IRs', () => {
  assert.equal(ACOUSTIC_ROOM_LIST.length, 5);
  const sr = 22050;
  const [smallL, smallR] = generateAcousticRoomImpulseSamples(sr, 'studio_isolated', 50);
  const [room6dL, room6dR] = generateAcousticRoomImpulseSamples(sr, 'room_6d_3d', 60);
  const [mihrabL] = generateAcousticRoomImpulseSamples(sr, 'grand_mihrab', 70);

  assert.equal(smallL.length, smallR.length);
  assert.ok(room6dL.length > smallL.length, '6D 3D room should have longer decay than isolated studio');
  assert.ok(mihrabL.length > room6dL.length, 'Grand Mihrab should have longer decay than 6D room');

  let diff6d = 0;
  let energyL = 0;
  for (let i = 0; i < room6dL.length; i++) {
    assert.ok(Number.isFinite(room6dL[i]) && Number.isFinite(room6dR[i]));
    diff6d += Math.abs(room6dL[i] - room6dR[i]);
    energyL += room6dL[i] * room6dL[i];
  }
  assert.ok(diff6d > 5, '6D 3D room must have strong stereo decorrelation');
  const l2 = Math.sqrt(energyL);
  assert.ok(l2 >= 0.72 && l2 <= 0.88, `Room IR L2 energy should be calibrated around 0.80, got ${l2}`);
});

test('generateSoftRainSamples and generateGentleWindSamples synthesize clean bounded stereo ambient beds', () => {
  const sr = 22050;
  const [rainL, rainR] = generateSoftRainSamples(sr, 2.0);
  const [windL, windR] = generateGentleWindSamples(sr, 2.0);

  assert.equal(rainL.length, rainR.length);
  assert.equal(windL.length, windR.length);

  const calcStats = (arr: Float32Array) => {
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < arr.length; i++) {
      assert.ok(Number.isFinite(arr[i]));
      const a = Math.abs(arr[i]);
      if (a > peak) peak = a;
      sumSq += arr[i] * arr[i];
    }
    return { rms: Math.sqrt(sumSq / arr.length), peak };
  };

  const rainStats = calcStats(rainL);
  const windStats = calcStats(windL);

  assert.ok(rainStats.rms > 0.005 && rainStats.peak <= 0.96, `Rain stats out of range: ${JSON.stringify(rainStats)}`);
  assert.ok(windStats.rms > 0.005 && windStats.peak <= 0.92, `Wind stats out of range: ${JSON.stringify(windStats)}`);
});

test('findNearestMaqamFrequency supports authentic microtonal Arabic Maqamat and applyArabicMaqamAutoTune corrects pitch cleanly', () => {
  assert.equal(ARABIC_MAQAM_LIST.length, 7);

  // Bayati 2nd degree is +150 cents (quarter-flat): root 146.83 Hz (D3) -> ~160.12 Hz
  const rootD3 = 146.832;
  const expectedBayati2nd = rootD3 * Math.pow(2, 150 / 1200);
  const snappedBayati = findNearestMaqamFrequency(rootD3 * Math.pow(2, 138 / 1200), rootD3, 'bayati');
  assert.ok(Math.abs(snappedBayati - expectedBayati2nd) < 0.25, 'Bayati must snap to authentic +150 cent quarter-tone');

  // Rast 3rd degree is +350 cents (sikah): root 130.81 Hz (C3)
  const rootC3 = 130.813;
  const expectedRast3rd = rootC3 * Math.pow(2, 350 / 1200);
  const snappedRast = findNearestMaqamFrequency(rootC3 * Math.pow(2, 365 / 1200), rootC3, 'rast');
  assert.ok(Math.abs(snappedRast - expectedRast3rd) < 0.25, 'Rast must snap to authentic +350 cent quarter-tone');

  // Feed a slightly sharp tone (+180 cents above D3) into Bayati Auto-Tune and confirm clean output
  const sr = 22050;
  const sharpHz = rootD3 * Math.pow(2, 180 / 1200);
  const vocal = makeSine(sharpHz, sr, 0.8, 0.45);
  const tuned = applyArabicMaqamAutoTune(vocal, sr, {
    maqam: 'bayati',
    retuneSpeed: 90,
    rootFreqHz: rootD3,
  });

  assert.equal(tuned.length, vocal.length);
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < tuned.length; i++) {
    assert.ok(Number.isFinite(tuned[i]));
    const a = Math.abs(tuned[i]);
    if (a > peak) peak = a;
    sumSq += tuned[i] * tuned[i];
  }
  const rms = Math.sqrt(sumSq / tuned.length);
  assert.ok(peak <= 0.99 && rms > 0.15, `Auto-tuned audio should stay clean and unclipped (peak=${peak}, rms=${rms})`);
});

