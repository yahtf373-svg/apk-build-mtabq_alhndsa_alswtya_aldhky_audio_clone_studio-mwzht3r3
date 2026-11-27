import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Mic,
  Sliders,
  Download,
  Share2,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileAudio,
  Film,
  Bookmark,
  Layers,
  Check,
} from 'lucide-react';
import type {
  AcousticProfile,
  AudioPreset,
  ExportQuality,
  ExportResult,
  FineTuneSettings,
  LoadedAudioTrack,
  StudioEffectsSettings,
} from '../types/audio';
import {
  ACOUSTIC_ROOM_SPECS,
  ARABIC_MAQAM_SPECS,
  computeEffectiveDecaySec,
  computeMatchedEqGains,
  computeWetDryGains,
  createDefaultFineTune,
  formatDuration,
  formatFileSize,
} from '../audio/dspMath';
import {
  decodeMediaFileToTrack,
  generateStudioSampleTrack,
  renderProcessedAudioOffline,
  StudioPlaybackEngine,
} from '../audio/audioEngine';
import {
  buildExportFileName,
  isCapacitorNativeAvailable,
  saveAndShareExportedAudio,
} from '../utils/capacitorBridge';
import { WaveformDisplay } from './WaveformDisplay';
import { AcousticProfileCard } from './AcousticProfileCard';

interface CloneStudioViewProps {
  referenceTrack: LoadedAudioTrack | null;
  activeProfile: AcousticProfile | null;
  activeProfileSourceName: string;
  activePresetId: string | null;
  readyMadePresets: AudioPreset[];
  targetTrack: LoadedAudioTrack | null;
  fineTune: FineTuneSettings;
  effects: StudioEffectsSettings;
  onSetReferenceTrack: (track: LoadedAudioTrack) => void;
  onSetTargetTrack: (track: LoadedAudioTrack) => void;
  onUpdateFineTune: (next: FineTuneSettings) => void;
  onApplyPreset: (preset: AudioPreset) => void;
  onSaveCustomPreset: (name: string) => void;
  onOpenRecorderTab: () => void;
  onOpenPresetsTab: () => void;
  onOpenRoomsTab: () => void;
}

export const CloneStudioView: React.FC<CloneStudioViewProps> = ({
  referenceTrack,
  activeProfile,
  activeProfileSourceName,
  activePresetId,
  readyMadePresets,
  targetTrack,
  fineTune,
  effects,
  onSetReferenceTrack,
  onSetTargetTrack,
  onUpdateFineTune,
  onApplyPreset,
  onSaveCustomPreset,
  onOpenRecorderTab,
  onOpenPresetsTab,
  onOpenRoomsTab,
}) => {
  const [isLoadingRef, setIsLoadingRef] = useState(false);
  const [isLoadingTarget, setIsLoadingTarget] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Playback states (separate ref playback vs matched A/B playback)
  const [activeDeck, setActiveDeck] = useState<'none' | 'reference' | 'target'>('none');
  const [refTime, setRefTime] = useState(0);
  const [targetTime, setTargetTime] = useState(0);
  const [abMode, setAbMode] = useState<'processed' | 'original'>('processed');

  // Export states
  const [exportQuality, setExportQuality] = useState<ExportQuality>('wav_44k');
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStage, setExportStage] = useState('');
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [lastExportedWav, setLastExportedWav] = useState<{
    bytes: Uint8Array;
    fileName: string;
    peaks: number[];
  } | null>(null);

  const engineRef = useRef<StudioPlaybackEngine | null>(null);
  const refInputRef = useRef<HTMLInputElement | null>(null);
  const targetInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    engineRef.current = new StudioPlaybackEngine();
    return () => {
      engineRef.current?.stop();
    };
  }, []);

  // Live update DSP graph when user moves Fine-Tuning sliders, toggles A/B, or changes Rooms/Effects
  useEffect(() => {
    if (activeDeck === 'target' && activeProfile && engineRef.current?.getPlaying()) {
      engineRef.current.updateLiveParams(
        activeProfile,
        targetTrack?.profile ?? null,
        fineTune,
        abMode === 'original',
        effects
      );
    }
  }, [activeDeck, activeProfile, targetTrack, fineTune, abMode, effects]);

  const matchedEq = useMemo(() => {
    if (!activeProfile) return null;
    return computeMatchedEqGains(activeProfile, targetTrack?.profile ?? null, fineTune);
  }, [activeProfile, targetTrack, fineTune]);

  const handleImportFile = async (
    file: File | undefined,
    role: 'reference' | 'target'
  ) => {
    if (!file) return;
    setErrorMsg(null);
    engineRef.current?.stop();
    setActiveDeck('none');

    if (role === 'reference') setIsLoadingRef(true);
    else setIsLoadingTarget(true);

    try {
      const track = await decodeMediaFileToTrack(file);
      if (role === 'reference') {
        onSetReferenceTrack(track);
        setRefTime(0);
      } else {
        onSetTargetTrack(track);
        setTargetTime(0);
        setExportResult(null);
        setLastExportedWav(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء قراءة الملف الصوتي.');
    } finally {
      if (role === 'reference') setIsLoadingRef(false);
      else setIsLoadingTarget(false);
    }
  };

  const handleLoadQuickSample = (
    kind: 'reference_mosque' | 'reference_podcast' | 'target_raw'
  ) => {
    setErrorMsg(null);
    engineRef.current?.stop();
    setActiveDeck('none');
    try {
      const sample = generateStudioSampleTrack(kind);
      if (kind === 'target_raw') {
        onSetTargetTrack(sample);
        setTargetTime(0);
        setExportResult(null);
        setLastExportedWav(null);
      } else {
        onSetReferenceTrack(sample);
        setRefTime(0);
      }
    } catch {
      setErrorMsg('تعذر تهيئة محرك Web Audio API في هذا المتصفح.');
    }
  };

  const togglePlayReference = () => {
    if (!referenceTrack || !engineRef.current) return;
    if (activeDeck === 'reference' && engineRef.current.getPlaying()) {
      const pausedAt = engineRef.current.pause();
      setRefTime(pausedAt);
      setActiveDeck('none');
      return;
    }

    setActiveDeck('reference');
    engineRef.current.start({
      buffer: referenceTrack.buffer,
      reference: null,
      target: null,
      fineTune,
      bypass: true,
      offsetSec: refTime >= referenceTrack.duration - 0.1 ? 0 : refTime,
      onProgress: (time, playing) => {
        setRefTime(time);
        if (!playing) setActiveDeck('none');
      },
    });
  };

  const seekReference = (timeSec: number) => {
    setRefTime(timeSec);
    if (activeDeck === 'reference' && referenceTrack && engineRef.current?.getPlaying()) {
      engineRef.current.start({
        buffer: referenceTrack.buffer,
        reference: null,
        target: null,
        fineTune,
        bypass: true,
        offsetSec: timeSec,
        onProgress: (time, playing) => {
          setRefTime(time);
          if (!playing) setActiveDeck('none');
        },
      });
    }
  };

  const togglePlayTarget = () => {
    if (!targetTrack || !engineRef.current) return;
    if (activeDeck === 'target' && engineRef.current.getPlaying()) {
      const pausedAt = engineRef.current.pause();
      setTargetTime(pausedAt);
      setActiveDeck('none');
      return;
    }

    setActiveDeck('target');
    engineRef.current.start({
      buffer: targetTrack.buffer,
      reference: activeProfile,
      target: targetTrack.profile,
      fineTune,
      effects,
      bypass: abMode === 'original',
      offsetSec: targetTime >= targetTrack.duration - 0.1 ? 0 : targetTime,
      onProgress: (time, playing) => {
        setTargetTime(time);
        if (!playing) setActiveDeck('none');
      },
    });
  };

  const seekTarget = (timeSec: number) => {
    setTargetTime(timeSec);
    if (activeDeck === 'target' && targetTrack && engineRef.current?.getPlaying()) {
      engineRef.current.start({
        buffer: targetTrack.buffer,
        reference: activeProfile,
        target: targetTrack.profile,
        fineTune,
        effects,
        bypass: abMode === 'original',
        offsetSec: timeSec,
        onProgress: (time, playing) => {
          setTargetTime(time);
          if (!playing) setActiveDeck('none');
        },
      });
    }
  };

  const handleExportMaster = async (preferShareSheet = false) => {
    if (!targetTrack || !activeProfile || isExporting) return;
    setErrorMsg(null);
    setExportResult(null);
    engineRef.current?.stop();
    setActiveDeck('none');

    setIsExporting(true);
    setExportProgress(8);
    setExportStage('تفعيل وضع الاستمرار وتجهيز المعالج...');

    try {
      const { wavBytes, peaks } = await renderProcessedAudioOffline({
        targetTrack,
        referenceProfile: activeProfile,
        fineTune,
        effects,
        quality: exportQuality,
        onProgress: (pct, stage) => {
          setExportProgress(pct);
          setExportStage(stage);
        },
      });

      const fileName = buildExportFileName(targetTrack.name, 'wav');
      setLastExportedWav({ bytes: wavBytes, fileName, peaks });

      const result = await saveAndShareExportedAudio(wavBytes, fileName, {
        preferShareSheet,
      });
      setExportResult(result);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء المعالجة والتصدير. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleReShareLastExport = async (preferShareSheet: boolean) => {
    if (!lastExportedWav) return;
    const result = await saveAndShareExportedAudio(
      lastExportedWav.bytes,
      lastExportedWav.fileName,
      { preferShareSheet }
    );
    setExportResult(result);
  };

  const isReadyToMatch = Boolean(activeProfile && targetTrack);
  const isCapacitor = isCapacitorNativeAvailable();

  return (
    <div className="space-y-5">
      {/* Studio Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
            استنساخ ومطابقة الهندسة الصوتية
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            استخرج بصمة الصدى والترددات والضغط من أي صوت أو فيديو وطبّقها محلياً على تسجيلك.
          </p>
        </div>

        {/* Concise workflow progress readout (unboxed metadata) */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className={activeProfile ? 'text-[#0F766E] dark:text-[#2DD4BF] font-semibold' : ''}>
            1. المرجع {activeProfile ? '✓' : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span className={targetTrack ? 'text-[#0F766E] dark:text-[#2DD4BF] font-semibold' : ''}>
            2. الصوت الخام {targetTrack ? '✓' : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span className={isReadyToMatch ? 'text-[#9A6E1C] dark:text-[#D4A853] font-semibold' : ''}>
            3. المطابقة والتصدير
          </span>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-words min-w-0">{errorMsg}</span>
        </div>
      )}

      {/* Prominent Ready-Made Reciter Style Presets Section (1-tap engineering without reference file) */}
      <section
        aria-label="قوالب الهندسة الجاهزة"
        data-testid="ready-made-presets-section"
        className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              قوالب الهندسة الجاهزة
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              طبّق هندسة استوديو احترافية على تلاوتك أو نشيدك بضغطة زر واحدة بدون الحاجة لعينة مرجعية، مع إمكانية التعديل اليدوي لاحقاً.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                onOpenRoomsTab();
              }}
              className="min-h-[40px] px-3 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#2DD4BF] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
              <span>الغرف والمؤثرات والأوتوتيون</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {readyMadePresets.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`quick-preset-${preset.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onApplyPreset(preset);
                }}
                className={`text-right p-3.5 rounded-xl border transition-colors min-h-[78px] flex flex-col justify-between gap-1.5 ${
                  isSelected
                    ? 'bg-[#B58427]/10 dark:bg-[#D4A853]/12 border-[#B58427] dark:border-[#D4A853]'
                    : 'bg-slate-50/75 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 hover:border-[#D4A853]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {preset.name}
                  </span>
                  {isSelected && (
                    <Check className="w-4 h-4 text-[#B58427] dark:text-[#D4A853] shrink-0 mt-0.5" />
                  )}
                </div>
                <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  Wet {preset.fineTune.reverbAmount}% · Decay {preset.profile.reverbDecaySec.toFixed(1)}s · Pre-delay {preset.profile.preDelayMs}ms
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Responsive 2-Column Workbench on Desktop, Vertical Ergonomic Flow on Mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Column 1 (Steps 1 & 2: Sources & Acoustic Analysis) */}
        <div className="lg:col-span-6 min-w-0 space-y-5">
          {/* STEP 1: Reference Audio / Video Import */}
          <section
            aria-label="الخطوة الأولى: استيراد الصوت أو الفيديو المرجعي"
            className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  1. الصوت أو الفيديو المرجعي
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  اختر مقطعاً تحب هندسته الصوتية (MP3, WAV, M4A, OGG أو فيديو MP4, MOV)
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPresetsTab();
                }}
                className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Bookmark className="w-3.5 h-3.5 text-[#B58427] dark:text-[#D4A853]" />
                <span>اختر من قوالبي</span>
              </button>
            </div>

            <input
              ref={refInputRef}
              type="file"
              accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.mp4,.mov,.webm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleImportFile(file, 'reference');
              }}
              className="sr-only"
              aria-label="رفع ملف صوت أو فيديو مرجعي"
            />

            <button
              type="button"
              disabled={isLoadingRef}
              onClick={(e) => {
                e.preventDefault();
                refInputRef.current?.click();
              }}
              className="w-full min-h-[54px] px-4 py-3 rounded-xl border border-dashed border-[#B58427]/60 dark:border-[#D4A853]/50 bg-[#D4A853]/[0.06] hover:bg-[#D4A853]/[0.12] transition-colors flex items-center justify-center gap-2.5 text-sm font-semibold text-[#9A6E1C] dark:text-[#D4A853]"
            >
              {isLoadingRef ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>جاري استخراج الصوت وتحليل البصمة...</span>
                </>
              ) : (
                <>
                  <Upload className="w-5 h-5" />
                  <span>استيراد صوت أو فيديو مرجعي من الجهاز</span>
                </>
              )}
            </button>

            {/* Instant studio reference demo loaders */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                أو جرّب عيّنة فورية:
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  handleLoadQuickSample('reference_mosque');
                }}
                className="min-h-[38px] px-3 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#D4A853] transition-colors whitespace-nowrap"
              >
                تلاوة مسجد واسع
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  handleLoadQuickSample('reference_podcast');
                }}
                className="min-h-[38px] px-3 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#D4A853] transition-colors whitespace-nowrap"
              >
                بودكاست استوديو دافئ
              </button>
            </div>

            {referenceTrack && (
              <WaveformDisplay
                peaks={referenceTrack.peaks}
                duration={referenceTrack.duration}
                currentTime={refTime}
                isPlaying={activeDeck === 'reference'}
                accent="gold"
                label={referenceTrack.name}
                sublabel={`${referenceTrack.sourceType === 'video' ? 'مستخرج من فيديو' : 'مسار مرجعي'} · ${(referenceTrack.sampleRate / 1000).toFixed(1)} kHz · ${referenceTrack.channels > 1 ? 'ستيريو' : 'أحادي'}`}
                onTogglePlay={togglePlayReference}
                onSeek={seekReference}
                testId="reference-waveform"
              />
            )}
          </section>

          {/* Acoustic Profile Analysis Card */}
          {activeProfile && (
            <AcousticProfileCard
              profile={activeProfile}
              sourceName={activeProfileSourceName}
              onSavePreset={onSaveCustomPreset}
            />
          )}

          {/* STEP 2: Target Raw Audio Import or Mic Recording */}
          <section
            aria-label="الخطوة الثانية: الصوت الخام المراد هندسته"
            className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                2. صوتك الخام (للتطبيق عليه)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                استورد تسجيلاً صوتياً أو فيديو من جوالك، أو سجّل مباشرة من الميكروفون.
              </p>
            </div>

            <input
              ref={targetInputRef}
              type="file"
              accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.mp4,.mov,.webm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleImportFile(file, 'target');
              }}
              className="sr-only"
              aria-label="رفع ملف صوت أو فيديو خام"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isLoadingTarget}
                onClick={(e) => {
                  e.preventDefault();
                  targetInputRef.current?.click();
                }}
                className="min-h-[52px] px-4 rounded-xl bg-slate-100 dark:bg-[#0B101B] border border-slate-300 dark:border-slate-700/90 hover:border-[#2DD4BF] text-slate-900 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {isLoadingTarget ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري فك الصوت...</span>
                  </>
                ) : (
                  <>
                    <FileAudio className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                    <span>استيراد صوت / فيديو</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenRecorderTab();
                }}
                className="min-h-[52px] px-4 rounded-xl bg-slate-100 dark:bg-[#0B101B] border border-slate-300 dark:border-slate-700/90 hover:border-[#D4A853] text-slate-900 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Mic className="w-4 h-4 text-[#B58427] dark:text-[#D4A853]" />
                <span>تسجيل مباشر بالميكروفون</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5" />
                يدعم استخراج الصوت من MP4 و MOV تلقائياً
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  handleLoadQuickSample('target_raw');
                }}
                className="min-h-[36px] px-2.5 rounded-lg font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-teal-500/10 transition-colors"
              >
                تحميل عيّنة صوت خام للتجربة
              </button>
            </div>

            {targetTrack && !activeProfile && (
              <WaveformDisplay
                peaks={targetTrack.peaks}
                duration={targetTrack.duration}
                currentTime={targetTime}
                isPlaying={activeDeck === 'target'}
                accent="neutral"
                label={targetTrack.name}
                sublabel={`صوت خام جاهز · ${formatDuration(targetTrack.duration)}`}
                onTogglePlay={togglePlayTarget}
                onSeek={seekTarget}
                testId="target-raw-waveform"
              />
            )}
          </section>
        </div>

        {/* Column 2 (Steps 3 & 4: Matching Console, Fine-Tuning & Export) */}
        <div className="lg:col-span-6 min-w-0 space-y-5">
          {/* STEP 3: Real-Time Acoustic Matching & Fine-Tuning */}
          <section
            aria-label="الخطوة الثالثة: مطابقة الهندسة الصوتية والتحكم الذكي"
            className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <span>3. مطابقة الهندسة والتحكم اليدوي</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  معالجة فورية عبر BiquadFilter · ConvolverNode · DynamicsCompressor
                </p>
              </div>

              {activeProfile && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    onUpdateFineTune(createDefaultFineTune(activeProfile));
                  }}
                  className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة التلقائي</span>
                </button>
              )}
            </div>

            {!isReadyToMatch ? (
              <div className="py-9 px-4 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-dashed border-slate-300 dark:border-slate-700/80 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {!activeProfile && !targetTrack
                    ? 'ابدأ باستيراد الصوت المرجعي وصوتك الخام لتفعيل استوديو المطابقة'
                    : !activeProfile
                      ? 'بانتظار الخطوة 1: استورد صوتاً مرجعياً أو اختر قالباً من «قوالبي المحفوظة»'
                      : 'بانتظار الخطوة 2: استورد صوتك الخام أو سجّله بالميكروفون لبدء المطابقة الفورية'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تعمل المعالجة الفورية والمقارنة قبل/بعد محلياً بالكامل دون رفع ملفاتك للإنترنت.
                </p>
              </div>
            ) : (
              <>
                {/* Instant A/B Before / After Segmented Switch */}
                <div className="space-y-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                    مقارنة فورية أثناء التشغيل
                  </span>
                  <div
                    role="group"
                    aria-label="مقارنة الصوت قبل وبعد الهندسة"
                    className="grid grid-cols-2 p-1 rounded-xl bg-slate-200/80 dark:bg-[#080C14] border border-slate-200 dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setAbMode('processed');
                      }}
                      aria-pressed={abMode === 'processed'}
                      className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                        abMode === 'processed'
                          ? 'bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14]'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      صوتك بعد الهندسة
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setAbMode('original');
                      }}
                      aria-pressed={abMode === 'original'}
                      className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                        abMode === 'original'
                          ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      صوتك الأصلي (قبل)
                    </button>
                  </div>
                </div>

                {/* Live Interactive Processed Waveform */}
                {targetTrack && (
                  <WaveformDisplay
                    peaks={lastExportedWav?.peaks ?? targetTrack.peaks}
                    duration={targetTrack.duration}
                    currentTime={targetTime}
                    isPlaying={activeDeck === 'target'}
                    accent={abMode === 'processed' ? 'teal' : 'neutral'}
                    label={
                      abMode === 'processed'
                        ? `معاينة حية (بعد المطابقة) — ${targetTrack.name}`
                        : `الصوت الأصلي (قبل الهندسة) — ${targetTrack.name}`
                    }
                    sublabel={
                      abMode === 'processed'
                        ? `البصمة المطبّقة: ${activeProfileSourceName}`
                        : 'بدون فلاتر — المسار الخام المباشر'
                    }
                    onTogglePlay={togglePlayTarget}
                    onSeek={seekTarget}
                    testId="processed-waveform"
                  />
                )}

                {/* 5-Band Matched EQ & Reverb Chain Readout */}
                {matchedEq && activeProfile && (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/70 dark:border-slate-800/70 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        سلسلة الصوت والصدى الاحترافية (Biquad EQ + Reverb Filter)
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                        dB
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5 text-center" dir="ltr">
                      {[
                        { freq: '180Hz', label: 'دفء', val: matchedEq.subBass },
                        { freq: '420Hz', label: 'جسم', val: matchedEq.warmth },
                        { freq: '1.4kHz', label: 'وسط', val: matchedEq.midBody },
                        { freq: '3.2kHz', label: 'وضوح', val: matchedEq.presence },
                        { freq: '9.5kHz', label: 'نقاء', val: matchedEq.air },
                      ].map((band) => (
                        <div
                          key={band.freq}
                          className="min-w-0 py-2 px-0.5 rounded-lg bg-white dark:bg-[#101725] border border-slate-200/70 dark:border-slate-800"
                        >
                          <span className="block text-[10px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                            {band.freq}
                          </span>
                          <span
                            className={`block text-xs font-mono-num font-bold mt-0.5 ${
                              band.val >= 0
                                ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                                : 'text-[#B58427] dark:text-[#D4A853]'
                            }`}
                          >
                            {band.val >= 0 ? `+${band.val.toFixed(1)}` : band.val.toFixed(1)}
                          </span>
                          <span className="block text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {band.label}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p
                      data-testid="studio-chain-readout"
                      className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num leading-relaxed"
                    >
                      بوابة عزل الضوضاء -38dB · تنقية الصدى: 250Hz–
                      {((activeProfile.reverbLowpassHz ?? 4200) / 1000).toFixed(1)}kHz · تأخير أولي{' '}
                      {activeProfile.preDelayMs}ms · توازن Dry{' '}
                      {computeWetDryGains(fineTune.reverbAmount).dryGain.toFixed(2)} / Wet{' '}
                      {computeWetDryGains(fineTune.reverbAmount).wetGain.toFixed(2)}
                    </p>

                    {/* Active Acoustic Rooms / Ambient / Arabic Auto-Tune Status Line */}
                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
                      <span
                        data-testid="active-effects-summary"
                        className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed"
                      >
                        {effects.roomEnabled
                          ? `غرفة: ${ACOUSTIC_ROOM_SPECS[effects.roomId].shortName} (${effects.roomDepth}%)`
                          : 'الغرفة الصوتية: افتراضي'}
                        {' · '}
                        {effects.rainVolume > 0 || effects.windVolume > 0
                          ? `أجواء: مطر ${effects.rainVolume}% / رياح ${effects.windVolume}%`
                          : 'المطر/الرياح: 0%'}
                        {' · '}
                        {effects.autoTuneEnabled
                          ? `أوتوتيون: مقام ${ARABIC_MAQAM_SPECS[effects.maqam].name} (${effects.retuneSpeed}%)`
                          : 'الأوتوتيون العربي: مطفأ'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          onOpenRoomsTab();
                        }}
                        className="text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] hover:underline whitespace-nowrap"
                      >
                        تخصيص الغرف والمؤثرات
                      </button>
                    </div>
                  </div>
                )}

                {/* Smart Fine-Tuning Sliders */}
                <div className="space-y-3.5 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
                    {/* Reverb Mix (up to 80% real-time & OfflineAudioContext parity) */}
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label
                          htmlFor="slider-reverb-amount"
                          className="font-medium text-slate-700 dark:text-slate-200"
                        >
                          قوة الصدى (Reverb Mix)
                        </label>
                        <span className="font-mono-num text-[#9A6E1C] dark:text-[#D4A853] font-semibold">
                          {fineTune.reverbAmount}%
                        </span>
                      </div>
                      <input
                        id="slider-reverb-amount"
                        type="range"
                        min={0}
                        max={80}
                        step={1}
                        value={fineTune.reverbAmount}
                        onChange={(e) =>
                          onUpdateFineTune({ ...fineTune, reverbAmount: Number(e.target.value) })
                        }
                        className="w-full studio-slider"
                      />
                    </div>

                    {/* Reverb Decay (shows exact active RT60 seconds applied in real-time & export) */}
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label
                          htmlFor="slider-reverb-decay"
                          className="font-medium text-slate-700 dark:text-slate-200"
                        >
                          عمق وتلاشي الصدى (Decay)
                        </label>
                        <span className="font-mono-num text-[#9A6E1C] dark:text-[#D4A853] font-semibold" dir="ltr">
                          {activeProfile
                            ? `${computeEffectiveDecaySec(activeProfile, fineTune).toFixed(2)}s`
                            : `${fineTune.reverbDecayScale}%`}
                        </span>
                      </div>
                      <input
                        id="slider-reverb-decay"
                        type="range"
                        min={50}
                        max={150}
                        step={5}
                        value={fineTune.reverbDecayScale}
                        onChange={(e) =>
                          onUpdateFineTune({ ...fineTune, reverbDecayScale: Number(e.target.value) })
                        }
                        className="w-full studio-slider"
                      />
                    </div>

                    {/* Clarity / Air */}
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label
                          htmlFor="slider-clarity"
                          className="font-medium text-slate-700 dark:text-slate-200"
                        >
                          النقاء والصفاء العلوي
                        </label>
                        <span className="font-mono-num text-[#0F766E] dark:text-[#2DD4BF] font-semibold" dir="ltr">
                          {fineTune.clarityBoost >= 0 ? `+${fineTune.clarityBoost}` : fineTune.clarityBoost} dB
                        </span>
                      </div>
                      <input
                        id="slider-clarity"
                        type="range"
                        min={-6}
                        max={6}
                        step={0.5}
                        value={fineTune.clarityBoost}
                        onChange={(e) =>
                          onUpdateFineTune({ ...fineTune, clarityBoost: Number(e.target.value) })
                        }
                        className="w-full studio-slider slider-teal"
                      />
                    </div>

                    {/* Warmth / Bass */}
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label
                          htmlFor="slider-warmth"
                          className="font-medium text-slate-700 dark:text-slate-200"
                        >
                          دفء الصوت والبيس
                        </label>
                        <span className="font-mono-num text-[#0F766E] dark:text-[#2DD4BF] font-semibold" dir="ltr">
                          {fineTune.warmthBoost >= 0 ? `+${fineTune.warmthBoost}` : fineTune.warmthBoost} dB
                        </span>
                      </div>
                      <input
                        id="slider-warmth"
                        type="range"
                        min={-6}
                        max={6}
                        step={0.5}
                        value={fineTune.warmthBoost}
                        onChange={(e) =>
                          onUpdateFineTune({ ...fineTune, warmthBoost: Number(e.target.value) })
                        }
                        className="w-full studio-slider slider-teal"
                      />
                    </div>

                    {/* Sharpness / Presence */}
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label
                          htmlFor="slider-sharpness"
                          className="font-medium text-slate-700 dark:text-slate-200"
                        >
                          حدة ووضوح المخارج
                        </label>
                        <span className="font-mono-num text-[#0F766E] dark:text-[#2DD4BF] font-semibold" dir="ltr">
                          {fineTune.sharpnessBoost >= 0 ? `+${fineTune.sharpnessBoost}` : fineTune.sharpnessBoost} dB
                        </span>
                      </div>
                      <input
                        id="slider-sharpness"
                        type="range"
                        min={-6}
                        max={6}
                        step={0.5}
                        value={fineTune.sharpnessBoost}
                        onChange={(e) =>
                          onUpdateFineTune({ ...fineTune, sharpnessBoost: Number(e.target.value) })
                        }
                        className="w-full studio-slider slider-teal"
                      />
                    </div>

                    {/* Compression & Balance */}
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label
                          htmlFor="slider-compression"
                          className="font-medium text-slate-700 dark:text-slate-200"
                        >
                          توازن الصوت والضغط
                        </label>
                        <span className="font-mono-num text-[#9A6E1C] dark:text-[#D4A853] font-semibold">
                          {fineTune.compressionIntensity}%
                        </span>
                      </div>
                      <input
                        id="slider-compression"
                        type="range"
                        min={10}
                        max={100}
                        step={2}
                        value={fineTune.compressionIntensity}
                        onChange={(e) =>
                          onUpdateFineTune({
                            ...fineTune,
                            compressionIntensity: Number(e.target.value),
                          })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* STEP 4: High-Speed Offline Export, Android Capacitor Save & Share */}
          <section
            aria-label="الخطوة الرابعة: التصدير والحفظ والمشاركة"
            className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                4. التصدير السريع والحفظ والمشاركة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isCapacitor
                  ? 'وضع الأندرويد الأصلي نشط — يُحفظ الملف في Documents وتُفتح نافذة المشاركة تلقائياً.'
                  : 'معالجة فائقة السرعة عبر OfflineAudioContext + Web Worker مع منع تقطيع التشويش.'}
              </p>
            </div>

            {/* Quality Segmented Selector */}
            <div
              role="group"
              aria-label="جودة ملف التصدير"
              className="grid grid-cols-3 p-1 rounded-xl bg-slate-100 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800"
            >
              {(
                [
                  { id: 'wav_48k', title: 'WAV 48kHz', desc: 'ماستر' },
                  { id: 'wav_44k', title: 'WAV 44.1kHz', desc: 'استوديو' },
                  { id: 'wav_compact', title: 'WAV مدمج', desc: 'حجم أصغر' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setExportQuality(opt.id);
                  }}
                  className={`min-h-[44px] py-1.5 px-2 rounded-lg text-center transition-colors ${
                    exportQuality === opt.id
                      ? 'bg-white dark:bg-[#1B2538] text-slate-900 dark:text-[#D4A853] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <span className="block text-xs font-bold font-mono-num">{opt.title}</span>
                  <span className="block text-[11px] opacity-80">{opt.desc}</span>
                </button>
              ))}
            </div>

            {isExporting && (
              <div className="space-y-2 p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {exportStage}
                  </span>
                  <span className="font-mono-num font-bold text-[#0F766E] dark:text-[#2DD4BF]">
                    {exportProgress}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0F766E] dark:bg-[#2DD4BF] transition-all duration-200"
                    style={{ width: `${exportProgress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!isReadyToMatch || isExporting}
                onClick={(e) => {
                  e.preventDefault();
                  void handleExportMaster(false);
                }}
                className="min-h-[52px] px-5 rounded-xl bg-[#B58427] dark:bg-[#D4A853] text-white dark:text-[#080C14] font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98] transition-transform"
              >
                {isExporting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Download className="w-5 h-5" />
                )}
                <span>تصدير وحفظ WAV نهائي</span>
              </button>

              <button
                type="button"
                disabled={!isReadyToMatch || isExporting}
                onClick={(e) => {
                  e.preventDefault();
                  if (lastExportedWav) {
                    void handleReShareLastExport(true);
                  } else {
                    void handleExportMaster(true);
                  }
                }}
                className="min-h-[52px] px-5 rounded-xl bg-slate-900 dark:bg-[#1B2538] text-white dark:text-slate-100 border border-slate-800 dark:border-slate-700 font-semibold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98] transition-transform"
              >
                <Share2 className="w-4 h-4 text-[#2DD4BF]" />
                <span>حفظ ومشاركة للأندرويد</span>
              </button>
            </div>

            {exportResult && (
              <div
                role="status"
                data-testid="export-result-banner"
                className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/70 space-y-1.5 overflow-hidden"
              >
                <div className="flex items-start gap-2 text-teal-800 dark:text-teal-200 text-xs font-bold">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words min-w-0">{exportResult.message}</span>
                </div>
                <p className="text-xs text-teal-700/90 dark:text-teal-300/80 font-mono-num break-all" dir="ltr">
                  {exportResult.fileName} · {formatFileSize(exportResult.fileSizeBytes)}
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
