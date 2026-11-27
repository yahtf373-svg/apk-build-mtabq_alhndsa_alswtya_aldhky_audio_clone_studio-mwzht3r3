import type {
  AcousticProfile,
  AcousticRoomId,
  ExportQuality,
  FineTuneSettings,
  LoadedAudioTrack,
  StudioEffectsSettings,
} from '../types/audio';
import {
  ACOUSTIC_ROOM_SPECS,
  analyzeAcousticProfile,
  applyArabicMaqamAutoTune,
  applySoftNoiseGate,
  clamp,
  computeEffectiveDecaySec,
  computeMatchedEqGains,
  computeWaveformPeaks,
  computeWetDryGains,
  createDefaultStudioEffects,
  dbToLinear,
  encodeWavFromChannels,
  generateAcousticRoomImpulseSamples,
  generateGentleWindSamples,
  generateSoftRainSamples,
  generateStudioImpulseSamples,
} from './dspMath';
import { requestStudioWakeLock } from '../utils/capacitorBridge';

type AudioContextCtor = typeof AudioContext;

function getAudioContextConstructor(): AudioContextCtor {
  const win = window as Window & { webkitAudioContext?: AudioContextCtor };
  const Ctor = window.AudioContext || win.webkitAudioContext;
  if (!Ctor) {
    throw new Error('المتصفح الحالي لا يدعم محرك Web Audio API.');
  }
  return Ctor;
}

let sharedDecodeCtx: AudioContext | null = null;

export function getSharedAudioContext(): AudioContext {
  if (!sharedDecodeCtx || sharedDecodeCtx.state === 'closed') {
    const Ctor = getAudioContextConstructor();
    sharedDecodeCtx = new Ctor();
  }
  return sharedDecodeCtx;
}

export function extractMonoChannel(buffer: AudioBuffer): Float32Array {
  const len = buffer.length;
  const mono = new Float32Array(len);
  const left = buffer.getChannelData(0);
  if (buffer.numberOfChannels > 1) {
    const right = buffer.getChannelData(1);
    for (let i = 0; i < len; i++) {
      mono[i] = 0.5 * (left[i] + right[i]);
    }
  } else {
    mono.set(left);
  }
  return mono;
}

export function buildLoadedTrackFromBuffer(
  buffer: AudioBuffer,
  name: string,
  sourceType: LoadedAudioTrack['sourceType']
): LoadedAudioTrack {
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const mono = extractMonoChannel(buffer);
  const profile = analyzeAcousticProfile(left, right, buffer.sampleRate);
  const peaks = computeWaveformPeaks(mono, 96);

  return {
    id: `track-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    sourceType,
    buffer,
    peaks,
    profile,
  };
}

/**
 * Decodes audio (MP3, WAV, M4A, OGG) or extracts audio from video (MP4, MOV, WebM)
 * natively on-device using Web Audio API decodeAudioData.
 */
export async function decodeMediaFileToTrack(file: File): Promise<LoadedAudioTrack> {
  const isVideo =
    file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name);
  const ctx = getSharedAudioContext();
  const arrayBuffer = await file.arrayBuffer();

  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    return buildLoadedTrackFromBuffer(decoded, file.name, isVideo ? 'video' : 'audio');
  } catch {
    throw new Error(
      isVideo
        ? 'تعذر استخراج مسار الصوت من هذا الفيديو. جرّب صيغة MP4 (AAC) أو ملفاً صوتياً مثل MP3 / WAV.'
        : 'تعذر فك ترميز الملف الصوتي. تأكد أن الملف سليم وبصيغة MP3 أو WAV أو M4A أو OGG.'
    );
  }
}

export async function decodeArrayBufferToTrack(
  arrayBuffer: ArrayBuffer,
  name: string,
  sourceType: LoadedAudioTrack['sourceType'] = 'recording'
): Promise<LoadedAudioTrack> {
  const ctx = getSharedAudioContext();
  const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
  return buildLoadedTrackFromBuffer(decoded, name, sourceType);
}

/**
 * Synthesizes realistic multi-formant vocal-like harmonic demo tracks locally
 * so users can test Reference Analysis, Matching, Presets, Rooms, Ambient, Auto-Tune & WAV Export immediately.
 */
export function generateStudioSampleTrack(
  kind: 'reference_mosque' | 'reference_podcast' | 'target_raw'
): LoadedAudioTrack {
  const ctx = getSharedAudioContext();
  const sampleRate = 44100;
  const durationSec = 5.2;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const syllables = [
    { start: 0.15, end: 0.85, f0: 146 },
    { start: 1.0, end: 1.85, f0: 164 },
    { start: 2.0, end: 2.75, f0: 155 },
    { start: 2.95, end: 3.7, f0: 138 },
    { start: 3.85, end: 4.55, f0: 146 },
  ];

  let prng = 123456789;
  const nextNoise = () => {
    prng = (1664525 * prng + 1013904223) >>> 0;
    return (prng / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    let voice = 0;

    for (const syl of syllables) {
      if (t >= syl.start && t <= syl.end) {
        const localT = t - syl.start;
        const dur = syl.end - syl.start;
        const env =
          Math.min(1, localT / 0.05) *
          Math.min(1, (dur - localT) / 0.09) *
          (0.88 + 0.12 * Math.sin(2 * Math.PI * 5.2 * localT));
        const vibrato = 1 + 0.007 * Math.sin(2 * Math.PI * 5.4 * localT);
        const f0 = syl.f0 * vibrato;

        const lowBody =
          Math.sin(2 * Math.PI * f0 * t) * 0.44 +
          Math.sin(2 * Math.PI * f0 * 2 * t) * 0.3;
        const midFormant =
          Math.sin(2 * Math.PI * f0 * 6 * t) * 0.28 +
          Math.sin(2 * Math.PI * f0 * 9 * t) * 0.22;
        const presenceFormant =
          Math.sin(2 * Math.PI * f0 * 22 * t) * 0.16 +
          Math.sin(2 * Math.PI * f0 * 31 * t) * 0.11;
        const airBreath =
          Math.sin(2 * Math.PI * f0 * 48 * t) * 0.06 +
          nextNoise() * 0.035;

        if (kind === 'reference_mosque') {
          voice +=
            (lowBody * 0.85 + midFormant * 0.95 + presenceFormant * 0.9 + airBreath * 0.75) *
            env *
            0.52;
        } else if (kind === 'reference_podcast') {
          voice +=
            (lowBody * 1.1 + midFormant * 0.85 + presenceFormant * 1.15 + airBreath * 1.0) *
            env *
            0.6;
        } else {
          const micUneven = syl.start > 2.5 ? 0.56 : 0.94;
          voice +=
            (lowBody * 0.35 + midFormant * 1.35 + presenceFormant * 0.35 + airBreath * 0.18) *
            env *
            0.46 *
            micUneven;
        }
      }
    }

    if (kind === 'reference_mosque') {
      const d1 = i >= 1764 ? left[i - 1764] * 0.44 : 0;
      const d2 = i >= 3821 ? right[i - 3821] * 0.42 : 0;
      const d3 = i >= 6847 ? left[i - 6847] * 0.34 : 0;
      const d4 = i >= 9973 ? right[i - 9973] * 0.3 : 0;
      left[i] = clamp(voice * 0.82 + d1 + d3 * 0.8 - d2 * 0.25, -0.92, 0.92);
      right[i] = clamp(voice * 0.78 + d2 + d4 * 0.82 + d1 * 0.25, -0.92, 0.92);
    } else if (kind === 'reference_podcast') {
      const softSat = Math.tanh(voice * 1.55) * 0.8;
      left[i] = softSat;
      right[i] = softSat;
    } else {
      left[i] = clamp(voice, -0.9, 0.9);
      right[i] = clamp(voice, -0.9, 0.9);
    }
  }

  const labelMap = {
    reference_mosque: 'عيّنة مرجعية — تلاوة مسجد واسع',
    reference_podcast: 'عيّنة مرجعية — بودكاست استوديو دافئ',
    target_raw: 'عيّنة صوت خام — تسجيل جوال مباشر',
  };

  return buildLoadedTrackFromBuffer(buffer, labelMap[kind], 'sample');
}

function buildConvolverBuffer(
  ctx: BaseAudioContext,
  decaySec: number,
  dampingHz: number,
  preDelayMs: number
): AudioBuffer {
  const [irL, irR] = generateStudioImpulseSamples(
    ctx.sampleRate,
    decaySec,
    dampingHz,
    preDelayMs
  );
  const irBuffer = ctx.createBuffer(2, irL.length, ctx.sampleRate);
  irBuffer.copyToChannel(irL, 0);
  irBuffer.copyToChannel(irR, 1);
  return irBuffer;
}

function buildAcousticRoomIrBuffer(
  ctx: BaseAudioContext,
  roomId: AcousticRoomId,
  roomDepthPct: number
): AudioBuffer {
  const [irL, irR] = generateAcousticRoomImpulseSamples(ctx.sampleRate, roomId, roomDepthPct);
  const irBuffer = ctx.createBuffer(2, irL.length, ctx.sampleRate);
  irBuffer.copyToChannel(irL, 0);
  irBuffer.copyToChannel(irR, 1);
  return irBuffer;
}

// Cached synthesized ambient PCM buffers by sampleRate (100% local, zero external files)
const ambientRawCache = new Map<
  number,
  {
    rain: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
    wind: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
  }
>();

function buildAmbientBuffersForContext(ctx: BaseAudioContext): {
  rainBuffer: AudioBuffer;
  windBuffer: AudioBuffer;
} {
  const sr = Math.round(ctx.sampleRate);
  let cached = ambientRawCache.get(sr);
  if (!cached) {
    cached = {
      rain: generateSoftRainSamples(sr, 8.0),
      wind: generateGentleWindSamples(sr, 10.0),
    };
    ambientRawCache.set(sr, cached);
  }

  const rainBuffer = ctx.createBuffer(2, cached.rain[0].length, sr);
  rainBuffer.copyToChannel(cached.rain[0], 0);
  rainBuffer.copyToChannel(cached.rain[1], 1);

  const windBuffer = ctx.createBuffer(2, cached.wind[0].length, sr);
  windBuffer.copyToChannel(cached.wind[0], 0);
  windBuffer.copyToChannel(cached.wind[1], 1);

  return { rainBuffer, windBuffer };
}

function buildAutoTunedBuffer(
  ctx: BaseAudioContext,
  sourceBuffer: AudioBuffer,
  effects: StudioEffectsSettings
): AudioBuffer {
  if (!effects.autoTuneEnabled || effects.retuneSpeed <= 1) {
    return sourceBuffer;
  }
  const tuned = ctx.createBuffer(
    sourceBuffer.numberOfChannels,
    sourceBuffer.length,
    sourceBuffer.sampleRate
  );
  for (let c = 0; c < sourceBuffer.numberOfChannels; c++) {
    const channelData = sourceBuffer.getChannelData(c);
    const tunedSamples = applyArabicMaqamAutoTune(channelData, sourceBuffer.sampleRate, {
      maqam: effects.maqam,
      retuneSpeed: effects.retuneSpeed,
    });
    tuned.copyToChannel(tunedSamples, c);
  }
  return tuned;
}

function buildNoiseGatedBuffer(ctx: BaseAudioContext, sourceBuffer: AudioBuffer): AudioBuffer {
  const gated = ctx.createBuffer(
    sourceBuffer.numberOfChannels,
    sourceBuffer.length,
    sourceBuffer.sampleRate
  );
  for (let c = 0; c < sourceBuffer.numberOfChannels; c++) {
    const channelData = sourceBuffer.getChannelData(c);
    const gatedSamples = applySoftNoiseGate(channelData, sourceBuffer.sampleRate, {
      thresholdDb: -38,
      kneeDb: 6,
      floorGain: 0.04,
      attackMs: 8,
      holdMs: 45,
      releaseMs: 110,
    });
    gated.copyToChannel(gatedSamples, c);
  }
  return gated;
}

interface ProcessingNodes {
  input: GainNode;
  reverbSendInput: GainNode;
  dryBypassGain: GainNode;
  wetChainGain: GainNode;
  eqSub: BiquadFilterNode;
  eqWarmth: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqPresence: BiquadFilterNode;
  eqAir: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  reverbDryGain: GainNode;
  reverbWetGain: GainNode;
  reverbHighpass: BiquadFilterNode;
  reverbLowpass: BiquadFilterNode;
  convolver: ConvolverNode;

  // Acoustic Room Simulator (Multi-Channel DelayNode + Geometric ConvolverNode)
  roomDelayL: DelayNode;
  roomDelayR: DelayNode;
  roomFeedbackL: GainNode;
  roomFeedbackR: GainNode;
  roomEarlyGain: GainNode;
  roomConvolver: ConvolverNode;
  roomTailGain: GainNode;
  roomMasterGain: GainNode;

  // Synthesized Ambient Background Gains (Rain & Wind)
  rainGain: GainNode;
  windGain: GainNode;
  ambientBusGain: GainNode;

  makeupGain: GainNode;
  output: GainNode;
}

function createStudioProcessingGraph(
  ctx: BaseAudioContext,
  reference: AcousticProfile,
  target: AcousticProfile | null,
  fineTune: FineTuneSettings,
  effects: StudioEffectsSettings,
  bypass: boolean
): ProcessingNodes {
  const input = ctx.createGain();
  const reverbSendInput = ctx.createGain();
  const dryBypassGain = ctx.createGain();
  const wetChainGain = ctx.createGain();
  const output = ctx.createGain();

  // Sub-rumble cleaner (75Hz) to remove handheld mic wind & low mud before vocal EQ
  const rumbleHp = ctx.createBiquadFilter();
  rumbleHp.type = 'highpass';
  rumbleHp.frequency.value = 75;
  rumbleHp.Q.value = 0.707;

  // 5-band Studio Vocal & Reference-Matched EQ Chain
  const eqSub = ctx.createBiquadFilter();
  eqSub.type = 'lowshelf';
  eqSub.frequency.value = 180;

  const eqWarmth = ctx.createBiquadFilter();
  eqWarmth.type = 'peaking';
  eqWarmth.frequency.value = 420;
  eqWarmth.Q.value = 1.0;

  const eqMid = ctx.createBiquadFilter();
  eqMid.type = 'peaking';
  eqMid.frequency.value = 1400;
  eqMid.Q.value = 1.0;

  const eqPresence = ctx.createBiquadFilter();
  eqPresence.type = 'peaking';
  eqPresence.frequency.value = 3200;
  eqPresence.Q.value = 1.1;

  const eqAir = ctx.createBiquadFilter();
  eqAir.type = 'highshelf';
  eqAir.frequency.value = 9500;

  // Balanced Vocal Dynamics Compressor
  const compressor = ctx.createDynamicsCompressor();
  compressor.knee.value = 14;

  // Main Studio Stereo Reverb Send (Parallel Dry 0.85 + Noise-Gated Filtered Stereo Convolver)
  const convolver = ctx.createConvolver();
  convolver.normalize = false;

  const reverbHighpass = ctx.createBiquadFilter();
  reverbHighpass.type = 'highpass';
  reverbHighpass.frequency.value = 250;
  reverbHighpass.Q.value = 0.707;

  const reverbLowpass = ctx.createBiquadFilter();
  reverbLowpass.type = 'lowpass';
  reverbLowpass.frequency.value = reference.reverbLowpassHz ?? 4200;
  reverbLowpass.Q.value = 0.707;

  const reverbDryGain = ctx.createGain();
  const reverbWetGain = ctx.createGain();

  // Acoustic Room Simulator Network (Multi-Channel DelayNode Cross-Reflections + Geometric ConvolverNode)
  const roomDelayL = ctx.createDelay(0.5);
  const roomDelayR = ctx.createDelay(0.5);
  const roomFeedbackL = ctx.createGain();
  const roomFeedbackR = ctx.createGain();
  const roomDelayLpL = ctx.createBiquadFilter();
  roomDelayLpL.type = 'lowpass';
  roomDelayLpL.frequency.value = 3400;
  const roomDelayLpR = ctx.createBiquadFilter();
  roomDelayLpR.type = 'lowpass';
  roomDelayLpR.frequency.value = 3400;
  const roomDelayMerger = ctx.createChannelMerger(2);
  const roomEarlyGain = ctx.createGain();

  const roomConvolver = ctx.createConvolver();
  roomConvolver.normalize = false;
  const roomHp = ctx.createBiquadFilter();
  roomHp.type = 'highpass';
  roomHp.frequency.value = 220;
  const roomLp = ctx.createBiquadFilter();
  roomLp.type = 'lowpass';
  roomLp.frequency.value = 4200;
  const roomTailGain = ctx.createGain();
  const roomMasterGain = ctx.createGain();

  // Synthesized Ambient Background Gains (Soft Rain & Gentle Wind)
  const rainGain = ctx.createGain();
  const windGain = ctx.createGain();
  const ambientBusGain = ctx.createGain();
  ambientBusGain.gain.value = 1;

  // Output Makeup Gain & True-Peak Safety Limiter
  const makeupGain = ctx.createGain();
  const safetyLimiter = ctx.createDynamicsCompressor();
  safetyLimiter.threshold.value = -1.0;
  safetyLimiter.knee.value = 3;
  safetyLimiter.ratio.value = 18;
  safetyLimiter.attack.value = 0.002;
  safetyLimiter.release.value = 0.08;

  // Bypass path (Original Unprocessed Audio)
  input.connect(dryBypassGain);
  dryBypassGain.connect(output);

  // Processed Studio Direct Vocal Path
  input.connect(rumbleHp);
  rumbleHp.connect(eqSub);
  eqSub.connect(eqWarmth);
  eqWarmth.connect(eqMid);
  eqMid.connect(eqPresence);
  eqPresence.connect(eqAir);
  eqAir.connect(compressor);
  compressor.connect(reverbDryGain);

  // Noise-Gated (-38dB) Parallel Main Reverb Path -> Convolver -> HP 250Hz -> LP 4200Hz -> WetGain
  reverbSendInput.connect(convolver);
  convolver.connect(reverbHighpass);
  reverbHighpass.connect(reverbLowpass);
  reverbLowpass.connect(reverbWetGain);

  // Noise-Gated (-38dB) Parallel Acoustic Room Simulator Path:
  // (a) Multi-channel Stereo Cross-Coupled DelayNode Early Reflections
  reverbSendInput.connect(roomDelayL);
  reverbSendInput.connect(roomDelayR);
  roomDelayL.connect(roomDelayLpL);
  roomDelayR.connect(roomDelayLpR);
  roomDelayLpL.connect(roomDelayMerger, 0, 0);
  roomDelayLpR.connect(roomDelayMerger, 0, 1);
  // Cross-channel feedback L -> R and R -> L for natural room geometry diffusion
  roomDelayLpL.connect(roomFeedbackL);
  roomFeedbackL.connect(roomDelayR);
  roomDelayLpR.connect(roomFeedbackR);
  roomFeedbackR.connect(roomDelayL);
  roomDelayMerger.connect(roomEarlyGain);
  roomEarlyGain.connect(roomMasterGain);

  // (b) Geometric Room Stereo ConvolverNode
  reverbSendInput.connect(roomConvolver);
  roomConvolver.connect(roomHp);
  roomHp.connect(roomLp);
  roomLp.connect(roomTailGain);
  roomTailGain.connect(roomMasterGain);

  // Sum Dry + Main Reverb + Acoustic Room Simulator -> Makeup -> Limiter -> WetChain
  reverbDryGain.connect(makeupGain);
  reverbWetGain.connect(makeupGain);
  roomMasterGain.connect(makeupGain);
  makeupGain.connect(safetyLimiter);
  safetyLimiter.connect(wetChainGain);

  // Ambient Natural Layers join wetChainGain after vocal compressor so vocals never duck/pump rain/wind
  rainGain.connect(ambientBusGain);
  windGain.connect(ambientBusGain);
  ambientBusGain.connect(wetChainGain);

  wetChainGain.connect(output);

  const nodes: ProcessingNodes = {
    input,
    reverbSendInput,
    dryBypassGain,
    wetChainGain,
    eqSub,
    eqWarmth,
    eqMid,
    eqPresence,
    eqAir,
    compressor,
    reverbDryGain,
    reverbWetGain,
    reverbHighpass,
    reverbLowpass,
    convolver,
    roomDelayL,
    roomDelayR,
    roomFeedbackL,
    roomFeedbackR,
    roomEarlyGain,
    roomConvolver,
    roomTailGain,
    roomMasterGain,
    rainGain,
    windGain,
    ambientBusGain,
    makeupGain,
    output,
  };

  applyParamsToGraph(ctx, nodes, reference, target, fineTune, effects, bypass, true, true);
  return nodes;
}

function setParamSmoothOrImmediate(
  ctx: BaseAudioContext,
  param: AudioParam,
  value: number,
  timeConstant = 0.02
): void {
  const isOffline =
    typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
  if (isOffline) {
    param.setValueAtTime(value, 0);
  } else {
    param.setTargetAtTime(value, ctx.currentTime, timeConstant);
  }
}

function applyParamsToGraph(
  ctx: BaseAudioContext,
  nodes: ProcessingNodes,
  reference: AcousticProfile,
  target: AcousticProfile | null,
  fineTune: FineTuneSettings,
  effects: StudioEffectsSettings,
  bypass: boolean,
  rebuildMainIr: boolean,
  rebuildRoomIr: boolean
): void {
  const eq = computeMatchedEqGains(reference, target, fineTune);

  setParamSmoothOrImmediate(ctx, nodes.eqSub.gain, eq.subBass);
  setParamSmoothOrImmediate(ctx, nodes.eqWarmth.gain, eq.warmth);
  setParamSmoothOrImmediate(ctx, nodes.eqMid.gain, eq.midBody);
  setParamSmoothOrImmediate(ctx, nodes.eqPresence.gain, eq.presence);
  setParamSmoothOrImmediate(ctx, nodes.eqAir.gain, eq.air);

  // Balanced Vocal Compression scaled by user intensity slider
  const compScale = clamp(fineTune.compressionIntensity / 50, 0.1, 2.0);
  const threshold = clamp(reference.dynamics.thresholdDb - (compScale - 1) * 7, -34, -8);
  const ratio = clamp(1.4 + (reference.dynamics.ratio - 1.4) * compScale, 1.4, 8);
  setParamSmoothOrImmediate(ctx, nodes.compressor.threshold, threshold);
  setParamSmoothOrImmediate(ctx, nodes.compressor.ratio, ratio);
  setParamSmoothOrImmediate(ctx, nodes.compressor.attack, reference.dynamics.attackSec);
  setParamSmoothOrImmediate(ctx, nodes.compressor.release, reference.dynamics.releaseSec);

  // Main Reverb Lowpass (4200Hz default, or preset-calibrated e.g. 3800Hz for deep Fajr)
  setParamSmoothOrImmediate(ctx, nodes.reverbLowpass.frequency, reference.reverbLowpassHz ?? 4200);

  // Calibrated Studio Wet/Dry Mix (dryGain anchored at 0.85, wetGain 1:1 up to 80%)
  const { dryGain, wetGain } = computeWetDryGains(fineTune.reverbAmount);
  setParamSmoothOrImmediate(ctx, nodes.reverbDryGain.gain, dryGain);
  setParamSmoothOrImmediate(ctx, nodes.reverbWetGain.gain, wetGain);

  if (rebuildMainIr) {
    const scaledDecay = computeEffectiveDecaySec(reference, fineTune);
    nodes.convolver.buffer = buildConvolverBuffer(
      ctx,
      scaledDecay,
      reference.reverbDampingHz,
      reference.preDelayMs
    );
  }

  // Acoustic Room Simulator parameters
  const roomSpec = ACOUSTIC_ROOM_SPECS[effects.roomId] ?? ACOUSTIC_ROOM_SPECS.room_4d;
  const depthNorm = clamp(effects.roomDepth / 100, 0, 1);
  const roomActiveLevel = effects.roomEnabled ? depthNorm : 0;

  setParamSmoothOrImmediate(
    ctx,
    nodes.roomDelayL.delayTime,
    clamp(roomSpec.delayLeftSec * (0.85 + depthNorm * 0.35), 0.005, 0.25)
  );
  setParamSmoothOrImmediate(
    ctx,
    nodes.roomDelayR.delayTime,
    clamp(roomSpec.delayRightSec * (0.85 + depthNorm * 0.35), 0.005, 0.25)
  );
  setParamSmoothOrImmediate(
    ctx,
    nodes.roomFeedbackL.gain,
    effects.roomEnabled ? clamp(roomSpec.crossFeedback * (0.6 + depthNorm * 0.4), 0, 0.4) : 0
  );
  setParamSmoothOrImmediate(
    ctx,
    nodes.roomFeedbackR.gain,
    effects.roomEnabled ? clamp(roomSpec.crossFeedback * (0.58 + depthNorm * 0.4), 0, 0.4) : 0
  );
  setParamSmoothOrImmediate(ctx, nodes.roomEarlyGain.gain, 0.26 * roomActiveLevel);
  setParamSmoothOrImmediate(ctx, nodes.roomTailGain.gain, 0.38 * roomActiveLevel);
  setParamSmoothOrImmediate(ctx, nodes.roomMasterGain.gain, effects.roomEnabled ? 1.0 : 0);

  if (rebuildRoomIr) {
    nodes.roomConvolver.buffer = buildAcousticRoomIrBuffer(ctx, effects.roomId, effects.roomDepth);
  }

  // Ambient Natural Background Layers (smooth logarithmic-feel curve so 0-100% feels natural)
  const rainNorm = clamp(effects.rainVolume / 100, 0, 1);
  const windNorm = clamp(effects.windVolume / 100, 0, 1);
  setParamSmoothOrImmediate(ctx, nodes.rainGain.gain, Math.pow(rainNorm, 1.25) * 0.28);
  setParamSmoothOrImmediate(ctx, nodes.windGain.gain, Math.pow(windNorm, 1.25) * 0.32);

  // Loudness matching makeup gain
  const targetRms = target?.dynamics.rmsDb ?? -18;
  const autoLevelDiff = clamp((reference.dynamics.rmsDb - targetRms) * 0.3, -2.5, 4.0);
  const totalMakeupDb = clamp(autoLevelDiff + fineTune.outputMakeupDb, -5, 7);
  setParamSmoothOrImmediate(ctx, nodes.makeupGain.gain, dbToLinear(totalMakeupDb));

  // Seamless click-free A/B crossfade
  setParamSmoothOrImmediate(ctx, nodes.dryBypassGain.gain, bypass ? 1 : 0, 0.015);
  setParamSmoothOrImmediate(ctx, nodes.wetChainGain.gain, bypass ? 0 : 1, 0.015);
}

/**
 * Live interactive Web Audio playback controller supporting instant A/B comparison,
 * real-time slider adjustments, Acoustic Rooms, Rain/Wind layers, and Arabic Auto-Tune.
 */
export class StudioPlaybackEngine {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gatedReverbSource: AudioBufferSourceNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private cachedRawBuffer: AudioBuffer | null = null;
  private cachedAutoTuneKey = '';
  private cachedVocalBuffer: AudioBuffer | null = null;
  private cachedGatedBuffer: AudioBuffer | null = null;
  private nodes: ProcessingNodes | null = null;
  private currentBuffer: AudioBuffer | null = null;
  private currentRef: AcousticProfile | null = null;
  private currentTarget: AcousticProfile | null = null;
  private currentFineTune: FineTuneSettings | null = null;
  private currentEffects: StudioEffectsSettings = createDefaultStudioEffects();
  private currentBypass = false;
  private startedAtCtxTime = 0;
  private offsetSec = 0;
  private isPlaying = false;
  private lastMainIrKey = '';
  private lastRoomIrKey = '';
  private rafId: number | null = null;
  private onProgress?: (timeSec: number, playing: boolean) => void;

  private getAutoTuneCacheKey(effects: StudioEffectsSettings): string {
    return effects.autoTuneEnabled ? `${effects.maqam}-${Math.round(effects.retuneSpeed)}` : 'off';
  }

  public start(params: {
    buffer: AudioBuffer;
    reference: AcousticProfile | null;
    target: AcousticProfile | null;
    fineTune: FineTuneSettings;
    effects?: StudioEffectsSettings;
    bypass: boolean;
    offsetSec?: number;
    onProgress?: (timeSec: number, playing: boolean) => void;
  }): void {
    this.stop(false);
    const ctx = getSharedAudioContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const effects = params.effects ?? createDefaultStudioEffects();
    this.ctx = ctx;
    this.currentBuffer = params.buffer;
    this.currentRef = params.reference;
    this.currentTarget = params.target;
    this.currentFineTune = params.fineTune;
    this.currentEffects = effects;
    this.currentBypass = params.bypass;
    this.onProgress = params.onProgress;
    this.offsetSec = clamp(
      params.offsetSec ?? this.offsetSec,
      0,
      Math.max(0, params.buffer.duration - 0.02)
    );

    const source = ctx.createBufferSource();
    let gatedSource: AudioBufferSourceNode | null = null;
    let rainSource: AudioBufferSourceNode | null = null;
    let windSource: AudioBufferSourceNode | null = null;

    if (params.reference) {
      const atKey = this.getAutoTuneCacheKey(effects);
      if (
        this.cachedRawBuffer !== params.buffer ||
        this.cachedAutoTuneKey !== atKey ||
        !this.cachedVocalBuffer ||
        !this.cachedGatedBuffer
      ) {
        this.cachedRawBuffer = params.buffer;
        this.cachedAutoTuneKey = atKey;
        this.cachedVocalBuffer = buildAutoTunedBuffer(ctx, params.buffer, effects);
        this.cachedGatedBuffer = buildNoiseGatedBuffer(ctx, this.cachedVocalBuffer);
      }

      // Raw original stays available for A/B bypass if auto-tune is on:
      // Wait: when bypass is false, vocal uses cachedVocalBuffer; when bypass is true,
      // user hears raw unprocessed original (params.buffer)!
      source.buffer = params.bypass ? params.buffer : this.cachedVocalBuffer;

      this.nodes = createStudioProcessingGraph(
        ctx,
        params.reference,
        params.target,
        params.fineTune,
        effects,
        params.bypass
      );
      this.lastMainIrKey = `${params.reference.reverbDecaySec}-${params.reference.reverbDampingHz}-${params.fineTune.reverbDecayScale}`;
      this.lastRoomIrKey = `${effects.roomId}-${Math.round(effects.roomDepth / 5) * 5}`;

      source.connect(this.nodes.input);

      gatedSource = ctx.createBufferSource();
      gatedSource.buffer = this.cachedGatedBuffer;
      gatedSource.connect(this.nodes.reverbSendInput);

      // Synthesized looping Soft Rain & Gentle Wind layers
      const { rainBuffer, windBuffer } = buildAmbientBuffersForContext(ctx);
      rainSource = ctx.createBufferSource();
      rainSource.buffer = rainBuffer;
      rainSource.loop = true;
      rainSource.connect(this.nodes.rainGain);

      windSource = ctx.createBufferSource();
      windSource.buffer = windBuffer;
      windSource.loop = true;
      windSource.connect(this.nodes.windGain);

      this.nodes.output.connect(ctx.destination);
    } else {
      this.nodes = null;
      source.buffer = params.buffer;
      source.connect(ctx.destination);
    }

    source.onended = () => {
      if (this.source === source && this.isPlaying) {
        this.stop(true);
      }
    };

    this.source = source;
    this.gatedReverbSource = gatedSource;
    this.rainSource = rainSource;
    this.windSource = windSource;

    const startAt = ctx.currentTime + 0.005;
    this.startedAtCtxTime = startAt;
    this.isPlaying = true;

    source.start(startAt, this.offsetSec);
    if (gatedSource) gatedSource.start(startAt, this.offsetSec);
    if (rainSource) rainSource.start(startAt, this.offsetSec % rainSource.buffer!.duration);
    if (windSource) windSource.start(startAt, this.offsetSec % windSource.buffer!.duration);
    this.tickProgress();
  }

  public updateLiveParams(
    reference: AcousticProfile,
    target: AcousticProfile | null,
    fineTune: FineTuneSettings,
    bypass: boolean,
    effects?: StudioEffectsSettings
  ): void {
    if (!this.ctx || !this.nodes) return;
    const nextEffects = effects ?? this.currentEffects;
    const nextAtKey = this.getAutoTuneCacheKey(nextEffects);
    const needsAutoTuneBufferSwap =
      (nextAtKey !== this.cachedAutoTuneKey ||
        (nextEffects.autoTuneEnabled && bypass !== this.currentBypass)) &&
      this.isPlaying &&
      this.currentBuffer;

    if (needsAutoTuneBufferSwap && this.currentBuffer) {
      const pos = this.getCurrentTime();
      this.start({
        buffer: this.currentBuffer,
        reference,
        target,
        fineTune,
        effects: nextEffects,
        bypass,
        offsetSec: pos,
        onProgress: this.onProgress,
      });
      return;
    }

    this.currentRef = reference;
    this.currentTarget = target;
    this.currentFineTune = fineTune;
    this.currentEffects = nextEffects;
    this.currentBypass = bypass;

    const mainIrKey = `${reference.reverbDecaySec}-${reference.reverbDampingHz}-${fineTune.reverbDecayScale}`;
    const roomIrKey = `${nextEffects.roomId}-${Math.round(nextEffects.roomDepth / 5) * 5}`;
    const rebuildMainIr = mainIrKey !== this.lastMainIrKey;
    const rebuildRoomIr = roomIrKey !== this.lastRoomIrKey;
    if (rebuildMainIr) this.lastMainIrKey = mainIrKey;
    if (rebuildRoomIr) this.lastRoomIrKey = roomIrKey;

    applyParamsToGraph(
      this.ctx,
      this.nodes,
      reference,
      target,
      fineTune,
      nextEffects,
      bypass,
      rebuildMainIr,
      rebuildRoomIr
    );
  }

  public pause(): number {
    const pos = this.getCurrentTime();
    this.stop(false);
    this.offsetSec = pos;
    this.onProgress?.(pos, false);
    return pos;
  }

  public stop(resetOffset = true): void {
    this.cancelRaf();
    const stopNode = (node: AudioBufferSourceNode | null) => {
      if (!node) return;
      node.onended = null;
      try {
        node.stop();
      } catch {
        // Already stopped
      }
      node.disconnect();
    };
    stopNode(this.source);
    stopNode(this.gatedReverbSource);
    stopNode(this.rainSource);
    stopNode(this.windSource);
    this.source = null;
    this.gatedReverbSource = null;
    this.rainSource = null;
    this.windSource = null;

    if (this.nodes) {
      this.nodes.output.disconnect();
      this.nodes = null;
    }
    this.isPlaying = false;
    if (resetOffset) {
      this.offsetSec = 0;
      this.onProgress?.(0, false);
    }
  }

  public getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx || !this.currentBuffer) {
      return this.offsetSec;
    }
    return clamp(
      this.offsetSec + (this.ctx.currentTime - this.startedAtCtxTime),
      0,
      this.currentBuffer.duration
    );
  }

  public getPlaying(): boolean {
    return this.isPlaying;
  }

  private tickProgress(): void {
    this.cancelRaf();
    const loop = () => {
      if (!this.isPlaying) return;
      this.onProgress?.(this.getCurrentTime(), true);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private cancelRaf(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}

/**
 * Offloads 16-bit PCM WAV encoding to a dedicated Web Worker so UI stays responsive
 * and background tab processing continues cleanly on mobile browsers.
 */
function encodeWavInWorker(
  channels: Float32Array[],
  sampleRate: number
): Promise<Uint8Array> {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined') {
    return Promise.resolve(encodeWavFromChannels(channels, sampleRate));
  }

  return new Promise((resolve) => {
    const workerCode = `
      self.onmessage = function(e) {
        const { channels, sampleRate, ceilingDb } = e.data;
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
        const ceiling = Math.pow(10, ceilingDb / 20);
        const gain = maxAbs > 1e-6 ? Math.min(ceiling / maxAbs, 4.0) : 1.0;
        const blockAlign = numChannels * 2;
        const dataSize = numFrames * blockAlign;
        const buffer = new ArrayBuffer(44 + dataSize);
        const view = new DataView(buffer);
        const writeStr = (off, str) => {
          for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
        };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + dataSize, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, numChannels, true);
        view.setUint32(24, Math.round(sampleRate), true);
        view.setUint32(28, Math.round(sampleRate) * blockAlign, true);
        view.setUint16(32, blockAlign, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, dataSize, true);
        let offset = 44;
        for (let i = 0; i < numFrames; i++) {
          for (let c = 0; c < numChannels; c++) {
            let s = channels[c][i] * gain;
            if (s > 1) s = 1;
            else if (s < -1) s = -1;
            view.setInt16(offset, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
            offset += 2;
          }
        }
        self.postMessage(buffer, [buffer]);
      };
    `;

    try {
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const workerUrl = URL.createObjectURL(blob);
      const worker = new Worker(workerUrl);

      worker.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        URL.revokeObjectURL(workerUrl);
        worker.terminate();
        resolve(new Uint8Array(event.data));
      };

      worker.onerror = () => {
        URL.revokeObjectURL(workerUrl);
        worker.terminate();
        resolve(encodeWavFromChannels(channels, sampleRate));
      };

      const copies = channels.map((ch) => new Float32Array(ch));
      worker.postMessage(
        { channels: copies, sampleRate, ceilingDb: -0.5 },
        copies.map((c) => c.buffer)
      );
    } catch {
      resolve(encodeWavFromChannels(channels, sampleRate));
    }
  });
}

/**
 * Renders the full matched DSP pipeline — Presets, EQ, Compressor, Noise Gate (-38dB),
 * Velvety Reverb, Acoustic Room Simulator (DelayNode + ConvolverNode), Ambient Rain/Wind Layers,
 * and Arabic Maqam Auto-Tune — faster-than-realtime via OfflineAudioContext with 100% live parity.
 */
export async function renderProcessedAudioOffline(params: {
  targetTrack: LoadedAudioTrack;
  referenceProfile: AcousticProfile;
  fineTune: FineTuneSettings;
  effects?: StudioEffectsSettings;
  quality: ExportQuality;
  onProgress?: (pct: number, stageLabel: string) => void;
}): Promise<{ wavBytes: Uint8Array; renderedBuffer: AudioBuffer; peaks: number[] }> {
  const wakeLock = await requestStudioWakeLock();
  const effects = params.effects ?? createDefaultStudioEffects();

  try {
    params.onProgress?.(
      12,
      effects.autoTuneEnabled
        ? 'معالجة الأوتوتيون العربي وسلسلة الفلاتر...'
        : 'تجهيز سلسلة الفلاتر والغرفة الصوتية...'
    );

    const targetRate =
      params.quality === 'wav_48k'
        ? 48000
        : params.quality === 'wav_compact'
          ? 24000
          : 44100;
    const outChannels = params.quality === 'wav_compact' ? 1 : 2;

    // Add full reverb/room decay tail padding so trailing ambience fades out naturally
    const effectiveDecay = computeEffectiveDecaySec(params.referenceProfile, params.fineTune);
    const roomSpec = ACOUSTIC_ROOM_SPECS[effects.roomId] ?? ACOUSTIC_ROOM_SPECS.room_4d;
    const roomDecay = effects.roomEnabled
      ? roomSpec.baseDecaySec + (roomSpec.maxDecaySec - roomSpec.baseDecaySec) * (effects.roomDepth / 100)
      : 0;
    const tailPadSec = clamp(Math.max(effectiveDecay, roomDecay) * 0.9, 0.5, 3.2);
    const totalDurationSec = params.targetTrack.duration + tailPadSec;
    const totalFrames = Math.ceil(totalDurationSec * targetRate);

    const offlineCtx = new OfflineAudioContext(outChannels, totalFrames, targetRate);

    // 1. Arabic Maqam Auto-Tune pre-stage (100% identical to live playback)
    const vocalBuffer = buildAutoTunedBuffer(offlineCtx, params.targetTrack.buffer, effects);
    const src = offlineCtx.createBufferSource();
    src.buffer = vocalBuffer;

    // 2. Noise-Gated (-38dB) reverb & room send identical to real-time playback
    const gatedSendBuffer = buildNoiseGatedBuffer(offlineCtx, vocalBuffer);
    const gatedSrc = offlineCtx.createBufferSource();
    gatedSrc.buffer = gatedSendBuffer;

    const nodes = createStudioProcessingGraph(
      offlineCtx,
      params.referenceProfile,
      params.targetTrack.profile,
      params.fineTune,
      effects,
      false
    );

    src.connect(nodes.input);
    gatedSrc.connect(nodes.reverbSendInput);

    // 3. Ambient Rain & Wind layers merged with smooth fade-in & fade-out
    if (effects.rainVolume > 0 || effects.windVolume > 0) {
      const { rainBuffer, windBuffer } = buildAmbientBuffersForContext(offlineCtx);
      const fadeIn = Math.min(0.35, totalDurationSec * 0.15);
      const fadeOut = Math.min(0.85, Math.max(0.3, tailPadSec * 0.85));
      nodes.ambientBusGain.gain.setValueAtTime(0.001, 0);
      nodes.ambientBusGain.gain.linearRampToValueAtTime(1.0, fadeIn);
      nodes.ambientBusGain.gain.setValueAtTime(1.0, Math.max(fadeIn, totalDurationSec - fadeOut));
      nodes.ambientBusGain.gain.linearRampToValueAtTime(0.0001, totalDurationSec);

      if (effects.rainVolume > 0) {
        const rainSrc = offlineCtx.createBufferSource();
        rainSrc.buffer = rainBuffer;
        rainSrc.loop = true;
        rainSrc.connect(nodes.rainGain);
        rainSrc.start(0);
        rainSrc.stop(totalDurationSec);
      }

      if (effects.windVolume > 0) {
        const windSrc = offlineCtx.createBufferSource();
        windSrc.buffer = windBuffer;
        windSrc.loop = true;
        windSrc.connect(nodes.windGain);
        windSrc.start(0);
        windSrc.stop(totalDurationSec);
      }
    }

    nodes.output.connect(offlineCtx.destination);
    src.start(0);
    gatedSrc.start(0);

    params.onProgress?.(44, 'دمج الصوت والمؤثرات عبر OfflineAudioContext...');
    const renderedBuffer = await offlineCtx.startRendering();

    params.onProgress?.(78, 'ترميز ملف WAV عالي الجودة في الخلفية...');
    const channelArrays: Float32Array[] = [];
    for (let c = 0; c < renderedBuffer.numberOfChannels; c++) {
      channelArrays.push(renderedBuffer.getChannelData(c));
    }

    const wavBytes = await encodeWavInWorker(channelArrays, targetRate);
    const mono = extractMonoChannel(renderedBuffer);
    const peaks = computeWaveformPeaks(mono, 96);

    params.onProgress?.(100, 'اكتمل التصدير بنجاح');
    return { wavBytes, renderedBuffer, peaks };
  } finally {
    await wakeLock.release();
  }
}
