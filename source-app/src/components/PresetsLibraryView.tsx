import React, { useMemo, useState } from 'react';
import { Check, Pencil, Search, Trash2, ArrowUpLeft, Download, Upload } from 'lucide-react';
import type { AudioPreset } from '../types/audio';

interface PresetsLibraryViewProps {
  presets: AudioPreset[];
  activePresetId: string | null;
  onApplyPreset: (preset: AudioPreset) => void;
  onDeletePreset: (id: string) => void;
  onRenamePreset: (id: string, name: string) => void;
  onImportPresets: (imported: AudioPreset[]) => void;
}

export const PresetsLibraryView: React.FC<PresetsLibraryViewProps> = ({
  presets,
  activePresetId,
  onApplyPreset,
  onDeletePreset,
  onRenamePreset,
  onImportPresets,
}) => {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'custom' | 'builtin'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return presets.filter((preset) => {
      if (filterMode === 'custom' && preset.isBuiltIn) return false;
      if (filterMode === 'builtin' && !preset.isBuiltIn) return false;
      if (!q) return true;
      return (
        preset.name.toLowerCase().includes(q) ||
        preset.description.toLowerCase().includes(q) ||
        preset.profile.reverbRoomLabel.toLowerCase().includes(q)
      );
    });
  }, [presets, search, filterMode]);

  const customCount = presets.filter((p) => !p.isBuiltIn).length;

  const handleBackupExport = (e: React.MouseEvent) => {
    e.preventDefault();
    const json = JSON.stringify(presets, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'AudioCloneStudio_Presets.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setFeedback('تم تصدير نسخة احتياطية لجميع قوالبك بصيغة JSON.');
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleBackupImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) throw new Error('invalid');
      const valid = parsed.filter(
        (item) => item && typeof item.name === 'string' && item.profile && item.fineTune
      ) as AudioPreset[];
      if (valid.length === 0) throw new Error('empty');
      onImportPresets(valid);
      setFeedback(`تم استيراد ${valid.length} قالب صوتي بنجاح.`);
      setTimeout(() => setFeedback(null), 3500);
    } catch {
      setFeedback('ملف النسخة الاحتياطية غير صالح. يرجى اختيار ملف JSON مُصدّر من التطبيق.');
    }
  };

  return (
    <section aria-label="قوالبي الصوتية المحفوظة" className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
            قوالب الهندسة الجاهزة وقوالبي
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {presets.length} قالب متاح · {presets.filter((p) => p.isBuiltIn).length} قوالب قراء واستوديو جاهزة · {customCount} بصمة مخصصة
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleBackupExport}
            className="min-h-[44px] px-3.5 rounded-xl text-xs font-medium bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#D4A853] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>نسخ احتياطي</span>
          </button>
          <label className="min-h-[44px] px-3.5 rounded-xl text-xs font-medium bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#2DD4BF] transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            <Upload className="w-4 h-4" />
            <span>استيراد قوالب</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleBackupImport}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/60 text-teal-800 dark:text-teal-200 text-xs font-medium"
        >
          {feedback}
        </div>
      )}

      {/* Search + Segmented Filter */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم القالب أو نوع الصدى..."
            aria-label="بحث في القوالب الصوتية"
            className="w-full min-h-[44px] pr-10 pl-4 rounded-xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#D4A853]"
          />
        </div>

        <div
          role="group"
          aria-label="تصفية القوالب"
          className="grid grid-cols-3 p-1 rounded-xl bg-slate-200/70 dark:bg-[#101725] border border-slate-200 dark:border-slate-800"
        >
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'builtin', label: 'قوالب جاهزة' },
              { id: 'custom', label: 'قوالبي' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setFilterMode(item.id);
              }}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                filterMode === item.id
                  ? 'bg-white dark:bg-[#1B2538] text-slate-900 dark:text-[#D4A853] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Presets List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800 p-8 text-center">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            لا توجد قوالب مطابقة للبحث الحالي
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            استورد مقطعاً مرجعياً في تبويب «استنساخ الهندسة» واحفظ بصمته لتظهر هنا فوراً.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((preset) => {
            const isActive = activePresetId === preset.id;
            const isEditing = editingId === preset.id;
            return (
              <article
                key={preset.id}
                className={`rounded-2xl bg-white dark:bg-[#101725] border p-4 sm:p-5 transition-colors flex flex-col justify-between gap-4 ${
                  isActive
                    ? 'border-[#B58427] dark:border-[#D4A853]'
                    : 'border-slate-200 dark:border-slate-800/90'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                            aria-label={`تعديل اسم ${preset.name}`}
                            className="flex-1 min-h-[40px] px-3 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-[#D4A853] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              if (draftName.trim()) {
                                onRenamePreset(preset.id, draftName);
                              }
                              setEditingId(null);
                            }}
                            aria-label="حفظ الاسم الجديد"
                            className="min-h-[40px] min-w-[40px] rounded-lg bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14] flex items-center justify-center"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                          {preset.name}
                        </h2>
                      )}
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {preset.isBuiltIn ? 'قالب استوديو معتمد' : 'بصمة مخصصة'} · {preset.sourceName}
                      </p>
                    </div>

                    {!preset.isBuiltIn && !isEditing && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            setEditingId(preset.id);
                            setDraftName(preset.name);
                          }}
                          aria-label={`إعادة تسمية ${preset.name}`}
                          className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            onDeletePreset(preset.id);
                          }}
                          aria-label={`حذف ${preset.name}`}
                          className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 leading-relaxed">
                    {preset.description}
                  </p>

                  {/* Unboxed technical acoustic metadata */}
                  <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-slate-800/70 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">الصدى</span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {preset.profile.reverbDecaySec.toFixed(1)}s · {preset.fineTune.reverbAmount}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">الترددات</span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200" dir="ltr">
                        {preset.profile.eqDistribution.bass}/{preset.profile.eqDistribution.mid}/{preset.profile.eqDistribution.treble}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">الضغط</span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200" dir="ltr">
                        {preset.profile.dynamics.ratio.toFixed(1)}:1
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    onApplyPreset(preset);
                  }}
                  className={`w-full min-h-[44px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                    isActive
                      ? 'bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#080C14]'
                      : 'bg-slate-900 dark:bg-[#D4A853] text-white dark:text-[#080C14] hover:opacity-95'
                  }`}
                >
                  <span>{isActive ? 'القالب مُطبّق حالياً — افتح الاستوديو' : `تطبيق "${preset.name}"`}</span>
                  <ArrowUpLeft className="w-4 h-4 shrink-0" />
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
