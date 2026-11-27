import type { AcousticProfile, AudioPreset, FineTuneSettings } from '../types/audio';
import { createDefaultFineTune } from '../audio/dspMath';

export const PRESETS_STORAGE_KEY = 'audio_clone_studio_presets_v2';
export const LEGACY_PRESETS_STORAGE_KEY = 'audio_clone_studio_presets_v1';
export const THEME_STORAGE_KEY = 'audio_clone_studio_theme_v1';

/**
 * 6 Ready-Made Reciter Style & Studio Presets calibrated directly for Web Audio API
 * (instant 1-tap studio engineering without needing a reference file).
 */
export const BUILT_IN_PRESETS: AudioPreset[] = [
  {
    id: 'preset-islam-sobhi',
    name: 'أسلوب القارئ إسلام صبحي (خاشع ودافئ)',
    shortTitle: 'أسلوب إسلام صبحي',
    subtitle: 'خاشع ودافئ',
    description:
      'صدى استوديو ناعم وممتد قليلاً (Wet 26% · Decay 1.5s · Lowpass 4200Hz) مع تعزيز الدفء عند 180Hz (+3dB) وتنعيم الترددات الحادة وضغط هادئ ومريح.',
    sourceName: 'قالب قارئ جاهز',
    createdAt: '2026-02-01T08:00:00.000Z',
    isBuiltIn: true,
    profile: {
      reverbRoomLabel: 'صدى استوديو خاشع ودافئ',
      reverbCategory: 'studio',
      reverbDecaySec: 1.5,
      reverbWetMix: 0.26,
      reverbDampingHz: 3500,
      reverbLowpassHz: 4200,
      preDelayMs: 25,
      eqDistribution: { bass: 38, mid: 39, treble: 23 },
      targetEqDb: { subBass: 3.0, warmth: 1.8, midBody: 0.5, presence: 1.4, air: -1.0 },
      dynamics: {
        rmsDb: -16.2,
        peakDb: -1.8,
        crestFactorDb: 14.4,
        compressionLabel: 'ضغط استوديو هادئ ومريح',
        presenceScore: 84,
        thresholdDb: -18,
        ratio: 2.8,
        attackSec: 0.018,
        releaseSec: 0.21,
      },
      tone: {
        fundamentalHz: 136,
        spectralCentroidHz: 1480,
        toneCategory: 'warm_deep',
        toneLabel: 'نبرة رخيمة ودافئة العمق',
      },
    },
    fineTune: {
      reverbAmount: 26,
      reverbDecayScale: 100,
      clarityBoost: -0.5,
      warmthBoost: 1.0,
      sharpnessBoost: -0.5,
      compressionIntensity: 44,
      outputMakeupDb: 0.4,
    },
  },
  {
    id: 'preset-abdulrahman-mossad',
    name: 'أسلوب القارئ عبد الرحمن مسعد (مخملي وهادئ)',
    shortTitle: 'أسلوب عبد الرحمن مسعد',
    subtitle: 'مخملي وهادئ',
    description:
      'صدى قريب وناعم جداً (Wet 22% · Decay 1.3s · Pre-delay 25ms) مع صفاء عالٍ في مخارج الحروف عند 3000Hz (+2.5dB) وعزل كامل للضوضاء الخلفية.',
    sourceName: 'قالب قارئ جاهز',
    createdAt: '2026-02-02T08:00:00.000Z',
    isBuiltIn: true,
    profile: {
      reverbRoomLabel: 'صدى مخملي قريب وهادئ',
      reverbCategory: 'studio',
      reverbDecaySec: 1.3,
      reverbWetMix: 0.22,
      reverbDampingHz: 3600,
      reverbLowpassHz: 4200,
      preDelayMs: 25,
      eqDistribution: { bass: 31, mid: 37, treble: 32 },
      targetEqDb: { subBass: 1.8, warmth: 1.2, midBody: 0.4, presence: 2.5, air: 1.6 },
      dynamics: {
        rmsDb: -15.6,
        peakDb: -1.6,
        crestFactorDb: 14.0,
        compressionLabel: 'ضغط مخملي ناعم وعزل ضوضاء',
        presenceScore: 88,
        thresholdDb: -19,
        ratio: 3.1,
        attackSec: 0.015,
        releaseSec: 0.19,
      },
      tone: {
        fundamentalHz: 158,
        spectralCentroidHz: 1840,
        toneCategory: 'balanced_smooth',
        toneLabel: 'نبرة مخملية صافية المخارج',
      },
    },
    fineTune: {
      reverbAmount: 22,
      reverbDecayScale: 100,
      clarityBoost: 1.0,
      warmthBoost: 0.5,
      sharpnessBoost: 0.5,
      compressionIntensity: 48,
      outputMakeupDb: 0.4,
    },
  },
  {
    id: 'preset-haram-makki',
    name: 'قالب الحرم المكي / المسجد الكبير',
    shortTitle: 'الحرم المكي',
    subtitle: 'مسجد كبير رحب',
    description:
      'صدى رحب وواسع (Wet 34% · Decay 2.2s) يحاكي رحابة المساجد الكبرى مع الحفاظ على وضوح الكلمات وفصل مخارج الحروف.',
    sourceName: 'قالب مسجد جاهز',
    createdAt: '2026-02-03T08:00:00.000Z',
    isBuiltIn: true,
    profile: {
      reverbRoomLabel: 'صدى الحرم والمسجد الكبير',
      reverbCategory: 'mosque',
      reverbDecaySec: 2.2,
      reverbWetMix: 0.34,
      reverbDampingHz: 3300,
      reverbLowpassHz: 4200,
      preDelayMs: 28,
      eqDistribution: { bass: 33, mid: 38, treble: 29 },
      targetEqDb: { subBass: 2.0, warmth: 1.4, midBody: 0.6, presence: 2.4, air: 1.2 },
      dynamics: {
        rmsDb: -15.2,
        peakDb: -1.4,
        crestFactorDb: 13.8,
        compressionLabel: 'ضغط متوازن للرحابة والوضوح',
        presenceScore: 86,
        thresholdDb: -20,
        ratio: 3.5,
        attackSec: 0.013,
        releaseSec: 0.18,
      },
      tone: {
        fundamentalHz: 144,
        spectralCentroidHz: 1710,
        toneCategory: 'warm_deep',
        toneLabel: 'نبرة جهورية رحبة ومهيبة',
      },
    },
    fineTune: {
      reverbAmount: 34,
      reverbDecayScale: 100,
      clarityBoost: 0.8,
      warmthBoost: 0.5,
      sharpnessBoost: 0.6,
      compressionIntensity: 54,
      outputMakeupDb: 0.5,
    },
  },
  {
    id: 'preset-broadcast-studio',
    name: 'قالب الاستوديو الإذاعي الصافي',
    shortTitle: 'الاستوديو الإذاعي',
    subtitle: 'صوت قريب وصافٍ',
    description:
      'صوت قريب وواضح وفخم (Wet 14% · Decay 0.9s) مع ضغط صوتي احترافي متماسك مناسب للتسجيلات الواضحة والبودكاست.',
    sourceName: 'قالب استوديو جاهز',
    createdAt: '2026-02-04T08:00:00.000Z',
    isBuiltIn: true,
    profile: {
      reverbRoomLabel: 'استوديو إذاعي قريب وصافٍ',
      reverbCategory: 'dry',
      reverbDecaySec: 0.9,
      reverbWetMix: 0.14,
      reverbDampingHz: 3800,
      reverbLowpassHz: 4200,
      preDelayMs: 22,
      eqDistribution: { bass: 35, mid: 36, treble: 29 },
      targetEqDb: { subBass: 2.6, warmth: 1.6, midBody: -0.4, presence: 2.8, air: 2.0 },
      dynamics: {
        rmsDb: -13.0,
        peakDb: -1.1,
        crestFactorDb: 11.9,
        compressionLabel: 'ضغط إذاعي احترافي متماسك',
        presenceScore: 93,
        thresholdDb: -22,
        ratio: 4.5,
        attackSec: 0.008,
        releaseSec: 0.13,
      },
      tone: {
        fundamentalHz: 132,
        spectralCentroidHz: 1960,
        toneCategory: 'balanced_smooth',
        toneLabel: 'نبرة إذاعية فخمة ومباشرة',
      },
    },
    fineTune: {
      reverbAmount: 14,
      reverbDecayScale: 100,
      clarityBoost: 1.0,
      warmthBoost: 0.8,
      sharpnessBoost: 0.6,
      compressionIntensity: 68,
      outputMakeupDb: 0.6,
    },
  },
  {
    id: 'preset-fajr-deep',
    name: 'قالب التلاوة الحزينة / الفجرية',
    shortTitle: 'التلاوة الفجرية',
    subtitle: 'عميق ودافئ',
    description:
      'صدى عميق ودافئ (Wet 28% · Decay 1.7s) مع تخفيف الترددات الحادة وإبراز عمق النبرة وهدوء الخشوع.',
    sourceName: 'قالب تلاوة جاهز',
    createdAt: '2026-02-05T08:00:00.000Z',
    isBuiltIn: true,
    profile: {
      reverbRoomLabel: 'صدى فجري عميق ودافئ',
      reverbCategory: 'hall',
      reverbDecaySec: 1.7,
      reverbWetMix: 0.28,
      reverbDampingHz: 3200,
      reverbLowpassHz: 3800,
      preDelayMs: 25,
      eqDistribution: { bass: 41, mid: 38, treble: 21 },
      targetEqDb: { subBass: 3.4, warmth: 2.2, midBody: 0.8, presence: 0.6, air: -1.6 },
      dynamics: {
        rmsDb: -16.8,
        peakDb: -1.9,
        crestFactorDb: 14.9,
        compressionLabel: 'ضغط ناعم يحفظ الهمس والمدود',
        presenceScore: 81,
        thresholdDb: -18.5,
        ratio: 2.9,
        attackSec: 0.017,
        releaseSec: 0.22,
      },
      tone: {
        fundamentalHz: 126,
        spectralCentroidHz: 1320,
        toneCategory: 'warm_deep',
        toneLabel: 'نبرة عميقة هادئة ومؤثرة',
      },
    },
    fineTune: {
      reverbAmount: 28,
      reverbDecayScale: 100,
      clarityBoost: -1.0,
      warmthBoost: 1.4,
      sharpnessBoost: -1.0,
      compressionIntensity: 46,
      outputMakeupDb: 0.4,
    },
  },
  {
    id: 'preset-nasheed-poetry',
    name: 'قالب الإنشاد والقصائد الصوتية',
    shortTitle: 'الإنشاد والقصائد',
    subtitle: 'توازن ووضوح عالٍ',
    description:
      'توازن ديناميكي قوي مع صدى متوسط متماسك (Wet 25% · Decay 1.4s) ووضوح عالٍ يبرز الأداء الإنشادي والقصائد.',
    sourceName: 'قالب إنشاد جاهز',
    createdAt: '2026-02-06T08:00:00.000Z',
    isBuiltIn: true,
    profile: {
      reverbRoomLabel: 'صدى إنشادي متوازن وواضح',
      reverbCategory: 'studio',
      reverbDecaySec: 1.4,
      reverbWetMix: 0.25,
      reverbDampingHz: 3600,
      reverbLowpassHz: 4200,
      preDelayMs: 25,
      eqDistribution: { bass: 29, mid: 37, treble: 34 },
      targetEqDb: { subBass: 1.6, warmth: 1.2, midBody: 1.0, presence: 3.0, air: 2.2 },
      dynamics: {
        rmsDb: -13.8,
        peakDb: -1.0,
        crestFactorDb: 12.8,
        compressionLabel: 'توازن ديناميكي قوي للإنشاد',
        presenceScore: 90,
        thresholdDb: -21,
        ratio: 4.1,
        attackSec: 0.01,
        releaseSec: 0.15,
      },
      tone: {
        fundamentalHz: 176,
        spectralCentroidHz: 2150,
        toneCategory: 'bright_crisp',
        toneLabel: 'نبرة مشرقة عالية الوضوح',
      },
    },
    fineTune: {
      reverbAmount: 25,
      reverbDecayScale: 100,
      clarityBoost: 1.2,
      warmthBoost: 0.4,
      sharpnessBoost: 0.8,
      compressionIntensity: 62,
      outputMakeupDb: 0.6,
    },
  },
];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadPresets(storage?: StorageLike | null): AudioPreset[] {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return [...BUILT_IN_PRESETS];
  try {
    const rawV2 = store.getItem(PRESETS_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const customOnly = (parsed as AudioPreset[]).filter((p) => !p.isBuiltIn);
        const existingBuiltIns = new Map(
          (parsed as AudioPreset[]).filter((p) => p.isBuiltIn).map((p) => [p.id, p])
        );
        const mergedBuiltIns = BUILT_IN_PRESETS.map((b) => existingBuiltIns.get(b.id) ?? b);
        return [...customOnly, ...mergedBuiltIns];
      }
    }

    // Migrate any user custom presets from v1 cleanly while seeding all 6 new Reciter Presets
    const rawLegacy = store.getItem(LEGACY_PRESETS_STORAGE_KEY);
    let legacyCustom: AudioPreset[] = [];
    if (rawLegacy) {
      const parsedLegacy = JSON.parse(rawLegacy);
      if (Array.isArray(parsedLegacy)) {
        legacyCustom = (parsedLegacy as AudioPreset[]).filter((p) => !p.isBuiltIn);
      }
    }
    const merged = [...legacyCustom, ...BUILT_IN_PRESETS];
    store.setItem(PRESETS_STORAGE_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return [...BUILT_IN_PRESETS];
  }
}

export function savePresets(presets: AudioPreset[], storage?: StorageLike | null): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Storage quota exceeded — ignore silently without crashing studio
  }
}

export function createCustomPreset(params: {
  name: string;
  description?: string;
  sourceName: string;
  profile: AcousticProfile;
  fineTune?: FineTuneSettings;
}): AudioPreset {
  const trimmedName = params.name.trim();
  if (!trimmedName) {
    throw new Error('يرجى إدخال اسم القالب قبل الحفظ.');
  }
  return {
    id: `preset-custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: trimmedName,
    description:
      params.description?.trim() ||
      `${params.profile.reverbRoomLabel} · ${params.profile.tone.toneLabel}`,
    sourceName: params.sourceName,
    createdAt: new Date().toISOString(),
    isBuiltIn: false,
    profile: structuredClone(params.profile),
    fineTune: params.fineTune
      ? structuredClone(params.fineTune)
      : createDefaultFineTune(params.profile),
  };
}

export function deletePresetById(presets: AudioPreset[], id: string): AudioPreset[] {
  return presets.filter((p) => p.id !== id);
}

export function renamePresetById(
  presets: AudioPreset[],
  id: string,
  newName: string
): AudioPreset[] {
  const clean = newName.trim();
  if (!clean) return presets;
  return presets.map((p) => (p.id === id ? { ...p, name: clean } : p));
}
