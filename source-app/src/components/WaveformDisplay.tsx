import React, { useEffect, useRef } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDuration } from '../audio/dspMath';

interface WaveformDisplayProps {
  peaks: number[];
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  accent?: 'gold' | 'teal' | 'neutral';
  label: string;
  sublabel?: string;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  testId?: string;
}

export const WaveformDisplay: React.FC<WaveformDisplayProps> = ({
  peaks,
  duration,
  currentTime,
  isPlaying,
  accent = 'gold',
  label,
  sublabel,
  onTogglePlay,
  onSeek,
  testId,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 300;
    const height = canvas.clientHeight || 64;
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const isDark = document.documentElement.classList.contains('dark');
    const activeColor =
      accent === 'teal'
        ? isDark
          ? '#2DD4BF'
          : '#0D9488'
        : accent === 'neutral'
          ? isDark
            ? '#94A3B8'
            : '#475569'
          : isDark
            ? '#D4A853'
            : '#B58427';

    const inactiveColor = isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(100, 116, 139, 0.24)';

    const count = peaks.length;
    if (count === 0) return;

    const gap = 2;
    const barWidth = Math.max(2, (width - gap * (count - 1)) / count);
    const centerY = height / 2;
    const maxBarHeight = height * 0.84;

    // RTL visual progression: starts from right edge and sweeps left, matching Arabic reading flow
    for (let i = 0; i < count; i++) {
      const ratio = i / count;
      const x = width - (i + 1) * barWidth - i * gap;
      const barH = Math.max(4, peaks[i] * maxBarHeight);
      const y = centerY - barH / 2;

      ctx.fillStyle = ratio <= progress ? activeColor : inactiveColor;
      ctx.beginPath();
      const radius = Math.min(2, barWidth / 2);
      ctx.roundRect(x, y, barWidth, barH, radius);
      ctx.fill();
    }

    // Crisp playhead hairline
    if (progress > 0 && progress < 1) {
      const headX = width - progress * width;
      ctx.fillStyle = activeColor;
      ctx.fillRect(Math.max(0, Math.min(width - 2, headX - 1)), 4, 2, height - 8);
    }
  }, [peaks, progress, accent]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!canvasRef.current || duration <= 0) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    // RTL mapping: right edge is 0s, left edge is duration
    const rtlFraction = 1 - Math.min(1, Math.max(0, clickX / rect.width));
    onSeek(rtlFraction * duration);
  };

  return (
    <div
      className="rounded-2xl bg-slate-100/80 dark:bg-[#0B101B] border border-slate-200/80 dark:border-slate-800/80 p-3.5"
      data-testid={testId}
    >
      <div className="flex items-center justify-between gap-3 mb-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onTogglePlay();
            }}
            aria-label={isPlaying ? `إيقاف مؤقت — ${label}` : `تشغيل — ${label}`}
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center shrink-0 transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF] ${
              accent === 'teal'
                ? 'bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14]'
                : accent === 'neutral'
                  ? 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900'
                  : 'bg-[#B58427] dark:bg-[#D4A853] text-white dark:text-[#080C14]'
            }`}
          >
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current" />}
          </button>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {label}
            </p>
            {sublabel && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {sublabel}
              </p>
            )}
          </div>
        </div>
        <div className="font-mono-num text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0" dir="ltr">
          {formatDuration(currentTime)} / {formatDuration(duration)}
        </div>
      </div>

      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        role="slider"
        aria-label={`شريط الموجة الصوتية — ${label}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        className="w-full h-16 cursor-pointer block rounded-lg"
      />
    </div>
  );
};
