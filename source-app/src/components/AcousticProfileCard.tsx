import React, { useState } from 'react';
import { BookmarkPlus, Check, Waves, SlidersHorizontal, Gauge, AudioLines } from 'lucide-react';
import type { AcousticProfile } from '../types/audio';

interface AcousticProfileCardProps {
  profile: AcousticProfile;
  sourceName: string;
  onSavePreset: (name: string) => void;
}

export const AcousticProfileCard: React.FC<AcousticProfileCardProps> = ({
  profile,
  sourceName,
  onSavePreset,
}) => {
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleSaveSubmit = (e: React.FormEvent | React.MouseEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) {
      setSaveError('يرجى كتابة اسم مناسب للقالب (مثلاً: هندسة تلاوة خاشعة).');
      return;
    }
    setSaveError(null);
    onSavePreset(trimmed);
    setPresetName('');
    setShowSaveForm(false);
    setSavedNotice(`تم حفظ القالب "${trimmed}" في قوالبك المحفوظة.`);
    setTimeout(() => setSavedNotice(null), 4000);
  };

  return (
    <div
      className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800/90 p-4 sm:p-5"
      data-testid="acoustic-profile-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800/80">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            البصمة الصوتية المستخرجة
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[260px] sm:max-w-md">
            المصدر: {sourceName}
          </p>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            setShowSaveForm((prev) => !prev);
            setSaveError(null);
          }}
          className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#B58427]/40 dark:border-[#D4A853]/40 text-[#9A6E1C] dark:text-[#D4A853] hover:bg-[#D4A853]/10 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <BookmarkPlus className="w-4 h-4" />
          <span>حفظ كقالب جاهز</span>
        </button>
      </div>

      {savedNotice && (
        <div
          role="status"
          className="mt-3 px-3.5 py-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/60 text-teal-800 dark:text-teal-200 text-xs flex items-center gap-2"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {showSaveForm && (
        <form
          onSubmit={handleSaveSubmit}
          className="mt-3.5 p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 space-y-2.5"
        >
          <label
            htmlFor="preset-name-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            اسم البصمة الصوتية الجديدة
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="preset-name-input"
              type="text"
              value={presetName}
              onChange={(e) => {
                setPresetName(e.target.value);
                if (saveError) setSaveError(null);
              }}
              placeholder="مثال: هندسة تلاوة خاشعة"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#101725] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#D4A853]"
            />
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-[#B58427] dark:bg-[#D4A853] text-white dark:text-[#080C14] text-sm font-semibold hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
            >
              تأكيد الحفظ
            </button>
          </div>
          {saveError && (
            <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
              {saveError}
            </p>
          )}
        </form>
      )}

      {/* 4 Acoustic Profile Dimensions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
        {/* 1. Reverb Room Size & Decay */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/70 dark:border-slate-800/70">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Waves className="w-3.5 h-3.5 text-[#B58427] dark:text-[#D4A853]" />
              حجم وعمق الصدى
            </span>
            <span className="font-mono-num text-xs font-semibold text-[#9A6E1C] dark:text-[#D4A853]" dir="ltr">
              {profile.reverbDecaySec.toFixed(2)}s
            </span>
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {profile.reverbRoomLabel}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono-num">
            نسبة المزج {Math.round(profile.reverbWetMix * 100)}% · تأخير أولي {profile.preDelayMs}ms
          </p>
        </div>

        {/* 2. Dynamics & Presence */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/70 dark:border-slate-800/70">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
              ديناميكية الصوت والضغط
            </span>
            <span className="font-mono-num text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
              حضور {profile.dynamics.presenceScore}%
            </span>
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {profile.dynamics.compressionLabel}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono-num" dir="ltr">
            RMS {profile.dynamics.rmsDb} dB · Crest {profile.dynamics.crestFactorDb} dB · {profile.dynamics.ratio.toFixed(1)}:1
          </p>
        </div>

        {/* 3. EQ Spectrum Distribution */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/70 dark:border-slate-800/70">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#B58427] dark:text-[#D4A853]" />
              توزيع الترددات (EQ)
            </span>
          </div>
          <div className="space-y-2">
            {[
              { label: 'البيس والعمق (Bass)', value: profile.eqDistribution.bass, bar: 'bg-[#B58427] dark:bg-[#D4A853]' },
              { label: 'دفء الصوت (Mid)', value: profile.eqDistribution.mid, bar: 'bg-slate-600 dark:bg-slate-300' },
              { label: 'وضوح وحدة (Treble)', value: profile.eqDistribution.treble, bar: 'bg-[#0F766E] dark:bg-[#2DD4BF]' },
            ].map((band) => (
              <div key={band.label}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-700 dark:text-slate-300">{band.label}</span>
                  <span className="font-mono-num text-slate-600 dark:text-slate-300">{band.value}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${band.bar} transition-all duration-300`}
                    style={{ width: `${band.value}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 4. Pitch & Tone Analysis */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B101B] border border-slate-200/70 dark:border-slate-800/70 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <AudioLines className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                الطبقة الصوتية والنبرة
              </span>
              <span className="font-mono-num text-xs font-semibold text-slate-700 dark:text-slate-200" dir="ltr">
                {profile.tone.fundamentalHz} Hz
              </span>
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {profile.tone.toneLabel}
            </p>
          </div>
          <div className="pt-2.5 mt-2.5 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>مركز الطيف الصوتي</span>
            <span className="font-mono-num text-slate-700 dark:text-slate-300" dir="ltr">
              {profile.tone.spectralCentroidHz} Hz
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
