import React, { useEffect, useState } from 'react';
import { SlidersHorizontal, Bookmark, Mic, Sun, Moon, Layers } from 'lucide-react';
import type {
  AcousticProfile,
  AppTab,
  AudioPreset,
  FineTuneSettings,
  LoadedAudioTrack,
  SavedTakeRecord,
  StudioEffectsSettings,
} from './types/audio';
import { createDefaultFineTune, createDefaultStudioEffects } from './audio/dspMath';
import {
  BUILT_IN_PRESETS,
  createCustomPreset,
  deletePresetById,
  loadPresets,
  renamePresetById,
  savePresets,
  THEME_STORAGE_KEY,
} from './utils/presetsStorage';
import { deleteTakeRecord, listSavedTakes, saveTakeRecord } from './utils/takesDb';
import { CloneStudioView } from './components/CloneStudioView';
import { AcousticRoomsEffectsView } from './components/AcousticRoomsEffectsView';
import { PresetsLibraryView } from './components/PresetsLibraryView';
import { StudioRecorderView } from './components/StudioRecorderView';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('clone');
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light') return false;
    return true;
  });

  const [presets, setPresets] = useState<AudioPreset[]>(() => loadPresets());
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  const [referenceTrack, setReferenceTrack] = useState<LoadedAudioTrack | null>(null);
  const [activeProfile, setActiveProfile] = useState<AcousticProfile | null>(null);
  const [activeProfileSourceName, setActiveProfileSourceName] = useState<string>('');
  const [targetTrack, setTargetTrack] = useState<LoadedAudioTrack | null>(null);
  const [fineTune, setFineTune] = useState<FineTuneSettings>(() => createDefaultFineTune());
  const [effects, setEffects] = useState<StudioEffectsSettings>(() => createDefaultStudioEffects());

  const [savedTakes, setSavedTakes] = useState<SavedTakeRecord[]>([]);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#080C14' : '#F5F7FA');
    }
  }, [isDark]);

  // Load saved IndexedDB voice takes on mount
  useEffect(() => {
    void listSavedTakes().then(setSavedTakes);
  }, []);

  const handleSetReferenceTrack = (track: LoadedAudioTrack) => {
    setReferenceTrack(track);
    setActiveProfile(track.profile);
    setActiveProfileSourceName(track.name);
    setActivePresetId(null);
    setFineTune(createDefaultFineTune(track.profile));
  };

  const handleSaveCustomPreset = (name: string) => {
    if (!activeProfile) return;
    const newPreset = createCustomPreset({
      name,
      sourceName: activeProfileSourceName || 'ملف مرجعي',
      profile: activeProfile,
      fineTune,
    });
    const next = [newPreset, ...presets];
    setPresets(next);
    savePresets(next);
    setActivePresetId(newPreset.id);
  };

  const handleApplyPreset = (preset: AudioPreset, switchToStudio = true) => {
    setActivePresetId(preset.id);
    setActiveProfile(structuredClone(preset.profile));
    setActiveProfileSourceName(`قالب: ${preset.shortTitle ?? preset.name}`);
    setFineTune(structuredClone(preset.fineTune));
    setReferenceTrack(null);
    if (switchToStudio) {
      setActiveTab('clone');
    }
  };

  const handleEnsureDefaultProfile = () => {
    if (!activeProfile) {
      handleApplyPreset(BUILT_IN_PRESETS[0], false);
    }
  };

  const handleDeletePreset = (id: string) => {
    const next = deletePresetById(presets, id);
    setPresets(next);
    savePresets(next);
    if (activePresetId === id) {
      setActivePresetId(null);
    }
  };

  const handleRenamePreset = (id: string, name: string) => {
    const next = renamePresetById(presets, id, name);
    setPresets(next);
    savePresets(next);
    if (activePresetId === id) {
      setActiveProfileSourceName(`قالب: ${name.trim()}`);
    }
  };

  const handleImportPresets = (imported: AudioPreset[]) => {
    const existingIds = new Set(presets.map((p) => p.id));
    const additions = imported.filter((p) => !existingIds.has(p.id));
    const next = [...additions, ...presets];
    setPresets(next);
    savePresets(next);
  };

  const handleSaveNewTake = async (take: SavedTakeRecord) => {
    await saveTakeRecord(take);
    setSavedTakes((prev) => [take, ...prev]);
  };

  const handleDeleteTake = async (id: string) => {
    await deleteTakeRecord(id);
    setSavedTakes((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSendTakeToTarget = (track: LoadedAudioTrack) => {
    setTargetTrack(track);
    setActiveTab('clone');
  };

  const handleSendTakeToReference = (track: LoadedAudioTrack) => {
    handleSetReferenceTrack(track);
    setActiveTab('clone');
  };

  const navItems: { id: AppTab; label: string; mobileLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'clone', label: 'استنساخ الهندسة', mobileLabel: 'الاستوديو', icon: SlidersHorizontal },
    { id: 'rooms', label: 'الغرف والمؤثرات', mobileLabel: 'الغرف والجو', icon: Layers },
    { id: 'presets', label: 'القوالب الجاهزة', mobileLabel: 'القوالب', icon: Bookmark },
    { id: 'recorder', label: 'مسجل الاستوديو', mobileLabel: 'المسجل', icon: Mic },
  ];

  const readyMadePresets = presets.filter((p) => p.isBuiltIn);

  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col bg-[#F5F7FA] text-[#0F172A] dark:bg-[#080C14] dark:text-[#F1F5F9] transition-colors duration-200">
      {/* Compact Sticky Top Bar (52px — adheres to 3-zone top bar contract & 15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-[52px] pt-safe bg-[#F5F7FA]/92 dark:bg-[#080C14]/92 backdrop-blur-md border-b border-slate-200/90 dark:border-slate-800/80">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Title */}
          <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            مُطابق الهندسة الصوتية
          </span>

          {/* Zone 2: Desktop Single-Line Navigation Links */}
          <nav
            aria-label="التنقل الرئيسي"
            className="hidden lg:flex items-center gap-7"
          >
            {navItems.map((item) => {
              const isCurrent = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setActiveTab(item.id);
                  }}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={`h-[52px] px-1 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isCurrent
                      ? 'border-[#B58427] dark:border-[#D4A853] text-slate-900 dark:text-[#D4A853]'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Action — Light/Dark Theme Switch */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setIsDark((prev) => !prev);
              }}
              aria-label={isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
              className="min-h-[40px] px-3 rounded-xl text-xs font-semibold bg-white dark:bg-[#101725] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#D4A853] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              {isDark ? (
                <>
                  <Sun className="w-4 h-4 text-[#D4A853]" />
                  <span>نهاري</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-slate-700" />
                  <span>ليلي</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 lg:pb-10">
        {activeTab === 'clone' && (
          <CloneStudioView
            referenceTrack={referenceTrack}
            activeProfile={activeProfile}
            activeProfileSourceName={activeProfileSourceName}
            activePresetId={activePresetId}
            readyMadePresets={readyMadePresets}
            targetTrack={targetTrack}
            fineTune={fineTune}
            effects={effects}
            onSetReferenceTrack={handleSetReferenceTrack}
            onSetTargetTrack={setTargetTrack}
            onUpdateFineTune={setFineTune}
            onApplyPreset={(preset) => handleApplyPreset(preset, false)}
            onSaveCustomPreset={handleSaveCustomPreset}
            onOpenRecorderTab={() => setActiveTab('recorder')}
            onOpenPresetsTab={() => setActiveTab('presets')}
            onOpenRoomsTab={() => setActiveTab('rooms')}
          />
        )}

        {activeTab === 'rooms' && (
          <AcousticRoomsEffectsView
            activeProfile={activeProfile}
            activeProfileSourceName={activeProfileSourceName}
            targetTrack={targetTrack}
            fineTune={fineTune}
            effects={effects}
            onUpdateEffects={setEffects}
            onSetTargetTrack={setTargetTrack}
            onEnsureDefaultProfile={handleEnsureDefaultProfile}
            onGoToExport={() => setActiveTab('clone')}
          />
        )}

        {activeTab === 'presets' && (
          <PresetsLibraryView
            presets={presets}
            activePresetId={activePresetId}
            onApplyPreset={(preset) => handleApplyPreset(preset, true)}
            onDeletePreset={handleDeletePreset}
            onRenamePreset={handleRenamePreset}
            onImportPresets={handleImportPresets}
          />
        )}

        {activeTab === 'recorder' && (
          <StudioRecorderView
            takes={savedTakes}
            onSaveNewTake={handleSaveNewTake}
            onDeleteTake={handleDeleteTake}
            onSendTakeToTarget={handleSendTakeToTarget}
            onSendTakeToReference={handleSendTakeToReference}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (58px — thumb zone ergonomics for 20:9 Android screens) */}
      <nav
        aria-label="القائمة السفلية"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#0D131F]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800/90 pb-safe"
      >
        <div className="grid grid-cols-4 h-[58px] max-w-lg mx-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isCurrent = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveTab(item.id);
                }}
                aria-current={isCurrent ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors ${
                  isCurrent
                    ? 'text-[#B58427] dark:text-[#D4A853]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-semibold whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
