import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  CloudRain,
  Wind,
  Music,
  Play,
  Pause,
  RotateCcw,
  ArrowUpLeft,
  Sliders,
} from 'lucide-react';
import type {
  AcousticProfile,
  AcousticRoomId,
  ArabicMaqamId,
  FineTuneSettings,
  LoadedAudioTrack,
  StudioEffectsSettings,
} from '../types/audio';
import {
  ACOUSTIC_ROOM_LIST,
  ACOUSTIC_ROOM_SPECS,
  ARABIC_MAQAM_LIST,
  ARABIC_MAQAM_SPECS,
  createDefaultStudioEffects,
  formatDuration,
} from '../audio/dspMath';
import { generateStudioSampleTrack, StudioPlaybackEngine } from '../audio/audioEngine';
import { BUILT_IN_PRESETS } from '../utils/presetsStorage';

interface AcousticRoomsEffectsViewProps {
  activeProfile: AcousticProfile | null;
  activeProfileSourceName: string;
  targetTrack: LoadedAudioTrack | null;
  fineTune: FineTuneSettings;
  effects: StudioEffectsSettings;
  onUpdateEffects: (next: StudioEffectsSettings) => void;
  onSetTargetTrack: (track: LoadedAudioTrack) => void;
  onEnsureDefaultProfile: () => void;
  onGoToExport: () => void;
}

export const AcousticRoomsEffectsView: React.FC<AcousticRoomsEffectsViewProps> = ({
  activeProfile,
  activeProfileSourceName,
  targetTrack,
  fineTune,
  effects,
  onUpdateEffects,
  onSetTargetTrack,
  onEnsureDefaultProfile,
  onGoToExport,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [playTime, setPlayTime] = useState(0);
  const [abMode, setAbMode] = useState<'processed' | 'original'>('processed');
  const engineRef = useRef<StudioPlaybackEngine | null>(null);

  const effectiveProfile = activeProfile ?? BUILT_IN_PRESETS[0].profile;
  const activeRoomSpec = ACOUSTIC_ROOM_SPECS[effects.roomId];
  const activeMaqamSpec = ARABIC_MAQAM_SPECS[effects.maqam];

  useEffect(() => {
    engineRef.current = new StudioPlaybackEngine();
    return () => {
      engineRef.current?.stop();
    };
  }, []);

  // Push live changes immediately to active preview engine (Rooms, Rain, Wind, Arabic Auto-Tune, A/B)
  useEffect(() => {
    if (isPlaying && engineRef.current?.getPlaying()) {
      engineRef.current.updateLiveParams(
        effectiveProfile,
        targetTrack?.profile ?? null,
        fineTune,
        abMode === 'original',
        effects
      );
    }
  }, [isPlaying, effectiveProfile, targetTrack, fineTune, abMode, effects]);

  const handleTogglePreview = () => {
    if (!targetTrack || !engineRef.current) return;
    if (isPlaying && engineRef.current.getPlaying()) {
      const paused = engineRef.current.pause();
      setPlayTime(paused);
      setIsPlaying(false);
      return;
    }

    if (!activeProfile) {
      onEnsureDefaultProfile();
    }

    setIsPlaying(true);
    engineRef.current.start({
      buffer: targetTrack.buffer,
      reference: effectiveProfile,
      target: targetTrack.profile,
      fineTune,
      effects,
      bypass: abMode === 'original',
      offsetSec: playTime >= targetTrack.duration - 0.1 ? 0 : playTime,
      onProgress: (time, playing) => {
        setPlayTime(time);
        if (!playing) setIsPlaying(false);
      },
    });
  };

  const handleLoadQuickRawSample = () => {
    const sample = generateStudioSampleTrack('target_raw');
    onSetTargetTrack(sample);
    if (!activeProfile) {
      onEnsureDefaultProfile();
    }
    setPlayTime(0);
  };

  const handleSelectRoom = (roomId: AcousticRoomId) => {
    onUpdateEffects({
      ...effects,
      roomEnabled: true,
      roomId,
      roomDepth: effects.roomDepth === 0 ? 45 : effects.roomDepth,
    });
  };

  const handleSelectMaqam = (maqam: ArabicMaqamId) => {
    onUpdateEffects({
      ...effects,
      autoTuneEnabled: true,
      maqam,
    });
  };

  const retuneFeelLabel =
    effects.retuneSpeed <= 35
      ? 'طبيعي وناعم (يحافظ على العُرب والخشوع)'
      : effects.retuneSpeed <= 70
        ? 'متوازن للاستوديو (تنعيم وتثبيت الطبقة)'
        : 'تصحيح قوي ومشدود (التزام كامل بالمقام)';

  const activeEffectsCount =
    (effects.roomEnabled ? 1 : 0) +
    (effects.rainVolume > 0 ? 1 : 0) +
    (effects.windVolume > 0 ? 1 : 0) +
    (effects.autoTuneEnabled ? 1 : 0);

  return (
    <div className="space-y-6">
      {/* Page Title & Quick Reset */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
            الغرف والمؤثرات الصوتية
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            محاكاة أبعاد الغرف الصوتية، أجواء المطر والرياح الطبيعية، ومعالج الأوتوتيون للمقامات العربية — تُدمج جميعها بدقة عند التصدير.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onUpdateEffects(createDefaultStudioEffects());
            }}
            className="min-h-[44px] px-3.5 rounded-xl text-xs font-medium bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#D4A853] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>تصفير المؤثرات</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              engineRef.current?.stop();
              setIsPlaying(false);
              onGoToExport();
            }}
            className="min-h-[44px] px-4 rounded-xl text-xs font-bold bg-[#B58427] dark:bg-[#D4A853] text-white dark:text-[#080C14] hover:opacity-95 transition-opacity inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>العودة للتصدير</span>
            <ArrowUpLeft className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Preview Bar (Zero friction testing right inside Rooms & Effects tab) */}
      <section
        aria-label="معاينة فورية للمؤثرات والغرف"
        className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {activeProfileSourceName
                ? `البصمة النشطة: ${activeProfileSourceName}`
                : `البصمة الافتراضية: ${BUILT_IN_PRESETS[0].shortTitle}`}
              {' · '}
              {activeEffectsCount > 0 ? `${activeEffectsCount} مؤثرات مفعّلة` : 'لا توجد مؤثرات إضافية مفعّلة'}
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
              {targetTrack ? targetTrack.name : 'لم يتم تحميل صوتك الخام بعد'}
            </p>
          </div>

          {targetTrack ? (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div
                role="group"
                aria-label="مقارنة قبل وبعد المؤثرات"
                className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setAbMode('processed');
                  }}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    abMode === 'processed'
                      ? 'bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14]'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  بالمؤثرات
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setAbMode('original');
                  }}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    abMode === 'original'
                      ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  الأصلي
                </button>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  handleTogglePreview();
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14] text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlaying ? 'إيقاف المعاينة' : 'استماع حي'}</span>
                <span className="font-mono-num opacity-85" dir="ltr">
                  {formatDuration(playTime)} / {formatDuration(targetTrack.duration)}
                </span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                handleLoadQuickRawSample();
              }}
              className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14] text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Sliders className="w-4 h-4" />
              <span>تحميل عيّنة صوت خام للتجربة الفورية</span>
            </button>
          )}
        </div>
      </section>

      {/* Main Responsive 2-Column Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Column 1: Acoustic Room Simulator (7 cols on desktop) */}
        <section
          aria-label="محاكي الغرف الصوتية"
          className="lg:col-span-7 min-w-0 rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Box className="w-4 h-4 text-[#B58427] dark:text-[#D4A853] shrink-0" />
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  1. اختيار الغرفة الصوتية (Acoustic Room Simulator)
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                محاكاة الأبعاد الهندسية للغرف عبر مصفوفة DelayNode متعددة القنوات و ConvolverNode ستيريو.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={effects.roomEnabled}
              data-testid="toggle-room-simulator"
              onClick={(e) => {
                e.preventDefault();
                onUpdateEffects({ ...effects, roomEnabled: !effects.roomEnabled });
              }}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
                effects.roomEnabled
                  ? 'bg-[#B58427] dark:bg-[#D4A853] text-white dark:text-[#080C14] border-transparent'
                  : 'bg-slate-100 dark:bg-[#0B101B] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              {effects.roomEnabled ? 'مُفعّل' : 'مُعطّل'}
            </button>
          </div>

          {/* 5 Geometric Rooms List */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {ACOUSTIC_ROOM_LIST.map((room) => {
              const isSelected = effects.roomEnabled && effects.roomId === room.id;
              return (
                <button
                  key={room.id}
                  type="button"
                  data-testid={`room-option-${room.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    handleSelectRoom(room.id);
                  }}
                  className={`text-right p-3.5 rounded-xl border transition-colors min-h-[76px] flex flex-col justify-between gap-1.5 ${
                    isSelected
                      ? 'bg-[#B58427]/10 dark:bg-[#D4A853]/12 border-[#B58427] dark:border-[#D4A853]'
                      : 'bg-slate-50/70 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {room.name}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {room.description}
                  </p>
                  <span className="text-[11px] font-mono-num text-[#9A6E1C] dark:text-[#D4A853] font-semibold">
                    {room.dimensionsLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Room Depth Slider */}
          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="slider-room-depth"
                className="font-semibold text-slate-700 dark:text-slate-200"
              >
                حجم الغرفة وانعكاس الصوت (Room Depth)
              </label>
              <span className="font-mono-num font-bold text-[#9A6E1C] dark:text-[#D4A853]">
                {effects.roomEnabled ? `${effects.roomDepth}%` : 'مُعطّل'}
              </span>
            </div>
            <input
              id="slider-room-depth"
              type="range"
              min={0}
              max={100}
              step={2}
              value={effects.roomDepth}
              onChange={(e) => {
                const val = Number(e.target.value);
                onUpdateEffects({
                  ...effects,
                  roomEnabled: val > 0,
                  roomDepth: val,
                });
              }}
              className="w-full studio-slider"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
              {effects.roomEnabled
                ? `الغرفة النشطة: ${activeRoomSpec.name} · انعكاس L/R: ${Math.round(
                    activeRoomSpec.delayLeftSec * 1000
                  )}ms / ${Math.round(activeRoomSpec.delayRightSec * 1000)}ms`
                : 'اختر أي غرفة أعلاه أو اسحب المؤشر لتفعيل محاكاة الأبعاد الهندسية.'}
            </p>
          </div>
        </section>

        {/* Column 2: Ambient Natural Layers + Arabic Auto-Tune (5 cols on desktop) */}
        <div className="lg:col-span-5 min-w-0 space-y-5">
          {/* 2. Ambient Background Layers (Soft Rain & Gentle Wind) */}
          <section
            aria-label="مؤثرات الأجواء الطبيعية المدمجة"
            className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                2. مؤثرات الأجواء الطبيعية المدمجة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                توليد صوتي نقي محلياً عبر Web Audio API (بدون ملفات خارجية) يُدمج تلقائياً في ملف WAV.
              </p>
            </div>

            {/* Soft Rain Control */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/80 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="slider-ambient-rain"
                  className="text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2"
                >
                  <CloudRain className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
                  <span>صوت مطر هادئ وخفيف (Soft Rain)</span>
                </label>
                <span className="font-mono-num text-xs font-bold text-[#0F766E] dark:text-[#2DD4BF]">
                  {effects.rainVolume}%
                </span>
              </div>
              <input
                id="slider-ambient-rain"
                type="range"
                min={0}
                max={100}
                step={2}
                value={effects.rainVolume}
                onChange={(e) =>
                  onUpdateEffects({ ...effects, rainVolume: Number(e.target.value) })
                }
                className="w-full studio-slider slider-teal"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {[0, 25, 50, 75].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onUpdateEffects({ ...effects, rainVolume: pct });
                    }}
                    className={`min-h-[36px] rounded-lg text-xs font-mono-num font-semibold border transition-colors ${
                      effects.rainVolume === pct
                        ? 'bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14] border-transparent'
                        : 'bg-white dark:bg-[#101725] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {pct === 0 ? 'إيقاف' : `${pct}%`}
                  </button>
                ))}
              </div>
            </div>

            {/* Gentle Wind Control */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/80 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="slider-ambient-wind"
                  className="text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2"
                >
                  <Wind className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
                  <span>صوت رياح ونسيم طبيعي (Gentle Wind)</span>
                </label>
                <span className="font-mono-num text-xs font-bold text-[#0F766E] dark:text-[#2DD4BF]">
                  {effects.windVolume}%
                </span>
              </div>
              <input
                id="slider-ambient-wind"
                type="range"
                min={0}
                max={100}
                step={2}
                value={effects.windVolume}
                onChange={(e) =>
                  onUpdateEffects({ ...effects, windVolume: Number(e.target.value) })
                }
                className="w-full studio-slider slider-teal"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {[0, 20, 45, 70].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onUpdateEffects({ ...effects, windVolume: pct });
                    }}
                    className={`min-h-[36px] rounded-lg text-xs font-mono-num font-semibold border transition-colors ${
                      effects.windVolume === pct
                        ? 'bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14] border-transparent'
                        : 'bg-white dark:bg-[#101725] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {pct === 0 ? 'إيقاف' : `${pct}%`}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 3. Arabic Maqam Auto-Tune / Pitch Tuner */}
          <section
            aria-label="معالج الأوتوتيون العربي"
            className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Music className="w-4 h-4 text-[#B58427] dark:text-[#D4A853] shrink-0" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    3. معالج الأوتوتيون العربي (Arabic Auto-Tune)
                  </h2>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  تصحيح وتنعيم الطبقة الصوتية (Pitch & Formant Smoothing) بدعم كامل لأرباع التون في المقامات العربية.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={effects.autoTuneEnabled}
                data-testid="toggle-arabic-autotune"
                onClick={(e) => {
                  e.preventDefault();
                  onUpdateEffects({ ...effects, autoTuneEnabled: !effects.autoTuneEnabled });
                }}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
                  effects.autoTuneEnabled
                    ? 'bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14] border-transparent'
                    : 'bg-slate-100 dark:bg-[#0B101B] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {effects.autoTuneEnabled ? 'مُفعّل' : 'مُعطّل'}
              </button>
            </div>

            {/* 7 Arabic Maqamat Selector */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                اختر المقام العربي:
              </span>
              <div
                role="group"
                aria-label="المقامات العربية"
                className="grid grid-cols-4 sm:grid-cols-4 gap-1.5"
              >
                {ARABIC_MAQAM_LIST.map((m) => {
                  const isActive = effects.autoTuneEnabled && effects.maqam === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`maqam-option-${m.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        handleSelectMaqam(m.id);
                      }}
                      className={`min-h-[42px] px-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-[#B58427] dark:bg-[#D4A853] text-white dark:text-[#080C14] border-transparent'
                          : 'bg-slate-50 dark:bg-[#0B101B] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#D4A853]'
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  مقام {activeMaqamSpec.name}:
                </span>{' '}
                {activeMaqamSpec.character} ·{' '}
                <span className="text-slate-500 dark:text-slate-400">
                  {activeMaqamSpec.scaleNotes}
                </span>
              </p>
            </div>

            {/* Retune Speed Slider */}
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="slider-retune-speed"
                  className="font-semibold text-slate-700 dark:text-slate-200"
                >
                  سرعة ودرجة التصحيح (Retune Speed)
                </label>
                <span className="font-mono-num font-bold text-[#0F766E] dark:text-[#2DD4BF]">
                  {effects.autoTuneEnabled ? `${effects.retuneSpeed}%` : 'مُعطّل'}
                </span>
              </div>
              <input
                id="slider-retune-speed"
                type="range"
                min={0}
                max={100}
                step={2}
                value={effects.retuneSpeed}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateEffects({
                    ...effects,
                    autoTuneEnabled: val > 0,
                    retuneSpeed: val,
                  });
                }}
                className="w-full studio-slider slider-teal"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {effects.autoTuneEnabled
                  ? retuneFeelLabel
                  : 'فعّل الأوتوتيون واختر المقام العربي لتنعيم الطبقة الصوتية بدقة.'}
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
