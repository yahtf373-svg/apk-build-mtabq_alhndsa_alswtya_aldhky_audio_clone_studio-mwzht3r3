import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Send, Sparkles, AlertCircle } from 'lucide-react';
import type { LoadedAudioTrack, SavedTakeRecord } from '../types/audio';
import {
  computeWaveformPeaks,
  encodeWavFromChannels,
  formatDuration,
  formatFileSize,
} from '../audio/dspMath';
import {
  decodeArrayBufferToTrack,
  getSharedAudioContext,
  StudioPlaybackEngine,
} from '../audio/audioEngine';
import { requestStudioWakeLock, type WakeLockController } from '../utils/capacitorBridge';

interface StudioRecorderViewProps {
  takes: SavedTakeRecord[];
  onSaveNewTake: (take: SavedTakeRecord) => Promise<void>;
  onDeleteTake: (id: string) => Promise<void>;
  onSendTakeToTarget: (track: LoadedAudioTrack) => void;
  onSendTakeToReference: (track: LoadedAudioTrack) => void;
}

export const StudioRecorderView: React.FC<StudioRecorderViewProps> = ({
  takes,
  onSaveNewTake,
  onDeleteTake,
  onSendTakeToTarget,
  onSendTakeToReference,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [inputLevelPct, setInputLevelPct] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [playingTakeId, setPlayingTakeId] = useState<string | null>(null);
  const [rawStudioMode, setRawStudioMode] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const wakeLockRef = useRef<WakeLockController | null>(null);
  const playbackRef = useRef<StudioPlaybackEngine | null>(null);

  useEffect(() => {
    playbackRef.current = new StudioPlaybackEngine();
    return () => {
      playbackRef.current?.stop();
      stopLiveResources();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Draw idle baseline on canvas when not recording
  useEffect(() => {
    if (isRecording) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 112;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const isDark = document.documentElement.classList.contains('dark');
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.3)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(12, h / 2);
    ctx.lineTo(w - 12, h / 2);
    ctx.stroke();
  }, [isRecording]);

  const stopLiveResources = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (analyserRef.current) {
      analyserRef.current.disconnect();
      analyserRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (wakeLockRef.current) {
      void wakeLockRef.current.release();
      wakeLockRef.current = null;
    }
  };

  const drawLiveWaveform = () => {
    const analyser = analyserRef.current;
    const canvas = canvasRef.current;
    if (!analyser || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.fftSize;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      if (!analyserRef.current) return;
      analyser.getByteTimeDomainData(dataArray);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 320;
      const h = canvas.clientHeight || 112;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const isDark = document.documentElement.classList.contains('dark');
      ctx.strokeStyle = isDark ? '#2DD4BF' : '#0F766E';
      ctx.lineWidth = 2.2;
      ctx.beginPath();

      let sumSq = 0;
      const sliceWidth = w / bufferLength;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        const v = (dataArray[i] - 128) / 128;
        sumSq += v * v;
        const y = h / 2 + v * (h * 0.42);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }
      ctx.stroke();

      const rms = Math.sqrt(sumSq / bufferLength);
      setInputLevelPct(Math.min(100, Math.round(rms * 320)));

      rafRef.current = requestAnimationFrame(render);
    };

    rafRef.current = requestAnimationFrame(render);
  };

  const startRecording = async (e: React.MouseEvent) => {
    e.preventDefault();
    setMicError(null);
    setStatusMessage(null);
    playbackRef.current?.stop();
    setPlayingTakeId(null);

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setMicError('المتصفح لا يدعم التسجيل المباشر من الميكروفون. يمكنك استيراد ملف صوتي من تبويب الاستنساخ.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: !rawStudioMode,
          noiseSuppression: !rawStudioMode,
          autoGainControl: !rawStudioMode,
          channelCount: 1,
        },
      });

      streamRef.current = stream;
      wakeLockRef.current = await requestStudioWakeLock();

      const audioCtx = getSharedAudioContext();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      src.connect(analyser);
      sourceNodeRef.current = src;
      analyserRef.current = analyser;

      const mimeOptions = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedMime =
        typeof MediaRecorder !== 'undefined'
          ? mimeOptions.find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;

      const recorder = new MediaRecorder(
        stream,
        supportedMime ? { mimeType: supportedMime } : undefined
      );
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const recordedBlob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        stopLiveResources();
        setIsRecording(false);
        setInputLevelPct(0);

        if (recordedBlob.size < 256) {
          setMicError('مدة التسجيل قصيرة جداً. يرجى المحاولة مرة أخرى.');
          return;
        }

        try {
          setStatusMessage('جاري حفظ التسجيل بجودة WAV استوديو...');
          const rawBuf = await recordedBlob.arrayBuffer();
          const ctx = getSharedAudioContext();
          const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
          const chData = decoded.getChannelData(0);
          const wavBytes = encodeWavFromChannels([chData], decoded.sampleRate);
          const peaks = computeWaveformPeaks(chData, 84);

          const wavArrayBuffer = new ArrayBuffer(wavBytes.byteLength);
          new Uint8Array(wavArrayBuffer).set(wavBytes);

          const count = takes.length + 1;
          const takeRecord: SavedTakeRecord = {
            id: `take-${Date.now()}`,
            name: `تسجيل استوديو #${count}`,
            createdAt: new Date().toISOString(),
            duration: decoded.duration,
            sampleRate: decoded.sampleRate,
            wavData: wavArrayBuffer,
            peaks,
          };
          await onSaveNewTake(takeRecord);
          setStatusMessage(`تم حفظ "${takeRecord.name}" (${formatDuration(decoded.duration)}) بنجاح.`);
          setTimeout(() => setStatusMessage(null), 4000);
        } catch {
          setMicError('تعذر معالجة التسجيل الصوتي. يرجى المحاولة مرة أخرى.');
          setStatusMessage(null);
        }
      };

      recorderRef.current = recorder;
      recorder.start(200);
      startTimeRef.current = Date.now();
      setElapsedSec(0);
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        setElapsedSec((Date.now() - startTimeRef.current) / 1000);
      }, 200);

      drawLiveWaveform();
    } catch (err) {
      stopLiveResources();
      const name = (err as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicError('تم رفض إذن الميكروفون. يرجى السماح بصلاحية الميكروفون من إعدادات التطبيق أو المتصفح.');
      } else {
        setMicError('لم يتم العثور على ميكروفون متصل أو تعذر فتحه في هذه الجلسة.');
      }
    }
  };

  const stopRecording = (e: React.MouseEvent) => {
    e.preventDefault();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopLiveResources();
      setIsRecording(false);
    }
  };

  const togglePlayTake = async (take: SavedTakeRecord) => {
    if (playingTakeId === take.id) {
      playbackRef.current?.stop();
      setPlayingTakeId(null);
      return;
    }
    try {
      const track = await decodeArrayBufferToTrack(take.wavData, take.name, 'recording');
      setPlayingTakeId(take.id);
      playbackRef.current?.start({
        buffer: track.buffer,
        reference: null,
        target: null,
        fineTune: {
          reverbAmount: 0,
          reverbDecayScale: 100,
          clarityBoost: 0,
          warmthBoost: 0,
          sharpnessBoost: 0,
          compressionIntensity: 0,
          outputMakeupDb: 0,
        },
        bypass: true,
        offsetSec: 0,
        onProgress: (_t, playing) => {
          if (!playing) setPlayingTakeId(null);
        },
      });
    } catch {
      setMicError('تعذر تشغيل هذا التسجيل.');
    }
  };

  const handleRouteTake = async (take: SavedTakeRecord, destination: 'target' | 'reference') => {
    playbackRef.current?.stop();
    setPlayingTakeId(null);
    const track = await decodeArrayBufferToTrack(take.wavData, take.name, 'recording');
    if (destination === 'target') {
      onSendTakeToTarget(track);
    } else {
      onSendTakeToReference(track);
    }
  };

  return (
    <section aria-label="مسجل الاستوديو المباشر" className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
          مسجل الاستوديو المباشر
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          سجّل صوتك الخام مباشرة من ميكروفون الجوال ثم أرسله بضغطة زر لمطابقة الهندسة الصوتية.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Live Recorder Console */}
        <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-5 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                وحدة التسجيل الحي
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isRecording ? 'جاري الالتقاط الصوتي المباشر...' : 'جاهز للتسجيل بجودة WAV 16-bit'}
              </p>
            </div>
            <div className="font-mono-num text-2xl font-semibold text-slate-900 dark:text-[#D4A853]" dir="ltr">
              {formatDuration(elapsedSec)}
            </div>
          </div>

          {/* Live Oscilloscope Waveform */}
          <div className="rounded-2xl bg-slate-100 dark:bg-[#080C14] border border-slate-200/80 dark:border-slate-800/80 p-3">
            <canvas
              ref={canvasRef}
              data-testid="recorder-live-canvas"
              className="w-full h-28 block"
            />
            <div className="mt-2.5 flex items-center gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                مستوى الإشارة
              </span>
              <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-100 ${
                    inputLevelPct > 84
                      ? 'bg-rose-500'
                      : inputLevelPct > 55
                        ? 'bg-[#D4A853]'
                        : 'bg-[#0F766E] dark:bg-[#2DD4BF]'
                  }`}
                  style={{ width: `${inputLevelPct}%` }}
                />
              </div>
              <span className="font-mono-num text-xs text-slate-600 dark:text-slate-300 w-9 text-left" dir="ltr">
                {inputLevelPct}%
              </span>
            </div>
          </div>

          {/* Mic Capture Mode Toggle */}
          <div className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/70 dark:border-slate-800/70">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                وضع الصوت الخام النقي (بدون فلاتر مكالمات)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يعطّل المعالجة التلقائية للمتصفح لحفظ تفاصيل الصوت قبل الهندسة
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={rawStudioMode}
              disabled={isRecording}
              onClick={(e) => {
                e.preventDefault();
                setRawStudioMode((v) => !v);
              }}
              className={`min-h-[32px] w-12 rounded-full transition-colors p-1 shrink-0 ${
                rawStudioMode
                  ? 'bg-[#0F766E] dark:bg-[#2DD4BF]'
                  : 'bg-slate-300 dark:bg-slate-700'
              } disabled:opacity-50`}
              aria-label="تفعيل وضع الصوت الخام النقي"
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white dark:bg-[#080C14] transition-transform ${
                  rawStudioMode ? '-translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {micError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{micError}</span>
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 text-teal-800 dark:text-teal-200 text-xs"
            >
              {statusMessage}
            </div>
          )}

          {/* Primary Record / Stop CTA */}
          <div className="pt-1">
            {!isRecording ? (
              <button
                type="button"
                onClick={startRecording}
                className="w-full min-h-[52px] rounded-xl bg-[#B58427] dark:bg-[#D4A853] text-white dark:text-[#080C14] font-bold text-sm inline-flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform"
              >
                <Mic className="w-5 h-5" />
                <span>بدء التسجيل من الميكروفون</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="w-full min-h-[52px] rounded-xl bg-rose-600 text-white font-bold text-sm inline-flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>إيقاف وحفظ التسجيل</span>
              </button>
            )}
          </div>
        </div>

        {/* Recorded Takes Library */}
        <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              تسجيلاتك المحفوظة محلياً
            </h2>
            <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
              {takes.length} مقطع
            </span>
          </div>

          {takes.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-dashed border-slate-300 dark:border-slate-700/80">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                لا توجد تسجيلات بعد
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                اضغط «بدء التسجيل من الميكروفون» لالتقاط صوتك الخام، وسيُحفظ تلقائياً في ذاكرة الجهاز لتطبيق الهندسة الصوتية عليه.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {takes.map((take) => {
                const isPlaying = playingTakeId === take.id;
                return (
                  <div
                    key={take.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/80 dark:border-slate-800/80 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            void togglePlayTake(take);
                          }}
                          aria-label={isPlaying ? `إيقاف ${take.name}` : `تشغيل ${take.name}`}
                          className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900 dark:bg-[#1B2538] text-white dark:text-[#2DD4BF] flex items-center justify-center shrink-0"
                        >
                          {isPlaying ? (
                            <Pause className="w-4 h-4" />
                          ) : (
                            <Play className="w-4 h-4 fill-current" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {take.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                            {formatDuration(take.duration)} · {formatFileSize(take.wavData.byteLength)} · WAV
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          if (playingTakeId === take.id) {
                            playbackRef.current?.stop();
                            setPlayingTakeId(null);
                          }
                          void onDeleteTake(take.id);
                        }}
                        aria-label={`حذف ${take.name}`}
                        className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-500 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          void handleRouteTake(take, 'target');
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>إرسال كصوت خام للمعالجة</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          void handleRouteTake(take, 'reference');
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#101725] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#D4A853]"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#B58427] dark:text-[#D4A853]" />
                        <span>تعيين كصوت مرجعي</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
