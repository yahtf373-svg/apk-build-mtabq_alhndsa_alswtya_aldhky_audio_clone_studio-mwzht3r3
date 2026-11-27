export type RoomSizeCategory = 'dry' | 'studio' | 'hall' | 'mosque';
export type ToneCategory = 'warm_deep' | 'balanced_smooth' | 'bright_crisp';
export type AppTab = 'clone' | 'rooms' | 'presets' | 'recorder';
export type ExportQuality = 'wav_48k' | 'wav_44k' | 'wav_compact';

export type AcousticRoomId =
  | 'studio_isolated'
  | 'room_4d'
  | 'room_5d'
  | 'room_6d_3d'
  | 'grand_mihrab';

export type ArabicMaqamId =
  | 'bayati'
  | 'rast'
  | 'saba'
  | 'hijaz'
  | 'nahawand'
  | 'kurd'
  | 'ajam';

export interface StudioEffectsSettings {
  roomEnabled: boolean;
  roomId: AcousticRoomId;
  roomDepth: number; // 0 to 100 (%)
  rainVolume: number; // 0 to 100 (%)
  windVolume: number; // 0 to 100 (%)
  autoTuneEnabled: boolean;
  maqam: ArabicMaqamId;
  retuneSpeed: number; // 0 to 100 (natural gentle -> tight strong)
}

export interface FiveBandEq {
  subBass: number;   // 180 Hz lowshelf (dB)
  warmth: number;    // 420 Hz peaking (dB)
  midBody: number;   // 1400 Hz peaking (dB)
  presence: number;  // 3200 Hz peaking (dB)
  air: number;       // 9500 Hz highshelf (dB)
}

export interface AcousticProfile {
  reverbRoomLabel: string;
  reverbCategory: RoomSizeCategory;
  reverbDecaySec: number;     // 0.25s to 4.2s
  reverbWetMix: number;       // 0 to 0.75
  reverbDampingHz: number;    // 2500Hz to 9500Hz
  reverbLowpassHz?: number;   // Optional reverb output lowpass (default 4200Hz)
  preDelayMs: number;         // 8ms to 45ms

  eqDistribution: {
    bass: number;             // 0 - 100%
    mid: number;              // 0 - 100%
    treble: number;           // 0 - 100%
  };
  targetEqDb: FiveBandEq;

  dynamics: {
    rmsDb: number;
    peakDb: number;
    crestFactorDb: number;
    compressionLabel: string;
    presenceScore: number;    // 0 - 100
    thresholdDb: number;      // -32 to -8 dB
    ratio: number;            // 1.5 to 8
    attackSec: number;
    releaseSec: number;
  };

  tone: {
    fundamentalHz: number;
    spectralCentroidHz: number;
    toneCategory: ToneCategory;
    toneLabel: string;
  };
}

export interface FineTuneSettings {
  reverbAmount: number;       // 0 to 80 (%)
  reverbDecayScale: number;   // 50 to 150 (%)
  clarityBoost: number;       // -6 to +6 dB
  warmthBoost: number;        // -6 to +6 dB
  sharpnessBoost: number;     // -6 to +6 dB
  compressionIntensity: number; // 10 to 100 (%)
  outputMakeupDb: number;     // -3 to +6 dB
}

export interface AudioPreset {
  id: string;
  name: string;
  shortTitle?: string;
  subtitle?: string;
  description: string;
  sourceName: string;
  createdAt: string;
  isBuiltIn?: boolean;
  profile: AcousticProfile;
  fineTune: FineTuneSettings;
}

export interface LoadedAudioTrack {
  id: string;
  name: string;
  duration: number;
  sampleRate: number;
  channels: number;
  sourceType: 'audio' | 'video' | 'recording' | 'sample';
  buffer: AudioBuffer;
  peaks: number[];
  profile: AcousticProfile;
}

export interface SavedTakeRecord {
  id: string;
  name: string;
  createdAt: string;
  duration: number;
  sampleRate: number;
  wavData: ArrayBuffer;
  peaks: number[];
}

export interface ExportResult {
  success: boolean;
  method: 'capacitor' | 'web_share' | 'browser_download';
  fileName: string;
  fileSizeBytes: number;
  savedPath?: string;
  message: string;
}

export interface CapacitorFilesystemPlugin {
  writeFile(options: {
    path: string;
    data: string;
    directory?: string;
    recursive?: boolean;
  }): Promise<{ uri: string }>;
}

export interface CapacitorSharePlugin {
  share(options: {
    title?: string;
    text?: string;
    url?: string;
    dialogTitle?: string;
  }): Promise<void>;
}

export interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Filesystem?: CapacitorFilesystemPlugin;
    Share?: CapacitorSharePlugin;
  };
}

declare global {
  interface Window {
    Capacitor?: CapacitorGlobal;
  }
}
