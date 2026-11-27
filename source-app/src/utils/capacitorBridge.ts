import type { ExportResult } from '../types/audio';
import { uint8ArrayToBase64 } from '../audio/dspMath';

export interface WakeLockController {
  release: () => Promise<void>;
  active: boolean;
}

/**
 * Requests Screen Wake Lock if supported so audio rendering/recording
 * continues uninterrupted on Android mobile devices.
 */
export async function requestStudioWakeLock(): Promise<WakeLockController> {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<{ release: () => Promise<void> }>;
      };
    };
    if (nav.wakeLock && typeof nav.wakeLock.request === 'function') {
      const sentinel = await nav.wakeLock.request('screen');
      return {
        active: true,
        release: async () => {
          try {
            await sentinel.release();
          } catch {
            // Already released
          }
        },
      };
    }
  } catch {
    // Wake Lock denied or unavailable in headless/background tab
  }
  return {
    active: false,
    release: async () => {},
  };
}

export function buildExportFileName(baseName: string, extension = 'wav'): string {
  const safeBase = baseName
    .replace(/\.[^/.]+$/, '')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
  ].join('');
  return `${safeBase || 'AudioClone'}_Studio_${stamp}.${extension}`;
}

export function isCapacitorNativeAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.Plugins?.Filesystem);
}

/**
 * Exports processed WAV audio bytes using:
 * 1. Capacitor 6 global Plugins.Filesystem (Directory.Documents, Base64) + Plugins.Share on Android APK.
 * 2. Fallback to browser direct download (and optional Web Share API when requested).
 */
export async function saveAndShareExportedAudio(
  wavBytes: Uint8Array,
  fileName: string,
  options?: { preferShareSheet?: boolean }
): Promise<ExportResult> {
  const size = wavBytes.byteLength;

  // 1. Android Capacitor 6 Native Path (Filesystem -> DOCUMENTS + Share)
  const capPlugins = typeof window !== 'undefined' ? window.Capacitor?.Plugins : undefined;
  if (capPlugins?.Filesystem) {
    try {
      const base64Data = uint8ArrayToBase64(wavBytes);
      const saved = await capPlugins.Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: 'DOCUMENTS',
        recursive: true,
      });

      if (capPlugins.Share) {
        await capPlugins.Share.share({
          title: 'مُطابق الهندسة الصوتية الذكي',
          text: `تمت هندسة الملف الصوتي: ${fileName}`,
          url: saved.uri,
          dialogTitle: 'مشاركة وحفظ الصوت المعدّل',
        });
      }

      return {
        success: true,
        method: 'capacitor',
        fileName,
        fileSizeBytes: size,
        savedPath: saved.uri,
        message: `تم الحفظ في مجلد المستندات (Documents) وفتح نافذة المشاركة بنجاح.`,
      };
    } catch (err) {
      // Fall through to browser download if native plugin fails
      console.warn('Capacitor save/share fallback:', err);
    }
  }

  const wavCopy = new Uint8Array(wavBytes.byteLength);
  wavCopy.set(wavBytes);
  const blob = new Blob([wavCopy.buffer], { type: 'audio/wav' });

  // 2. Mobile Web Share API (if user explicitly triggers share and browser supports File sharing)
  if (
    options?.preferShareSheet &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  ) {
    try {
      const file = new File([blob], fileName, { type: 'audio/wav' });
      const navWithCanShare = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      if (!navWithCanShare.canShare || navWithCanShare.canShare({ files: [file] })) {
        await navigator.share({
          title: 'مُطابق الهندسة الصوتية الذكي',
          text: `الصوت النهائي بعد مطابقة الهندسة الصوتية`,
          files: [file],
        });
        return {
          success: true,
          method: 'web_share',
          fileName,
          fileSizeBytes: size,
          message: 'تم فتح نافذة المشاركة الأصلية للملف الصوتي.',
        };
      }
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        return {
          success: false,
          method: 'web_share',
          fileName,
          fileSizeBytes: size,
          message: 'تم إلغاء نافذة المشاركة.',
        };
      }
    }
  }

  // 3. Browser Direct Download Fallback
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);

  return {
    success: true,
    method: 'browser_download',
    fileName,
    fileSizeBytes: size,
    message: `تم تجهيز وتنزيل الملف (${fileName}) بنجاح.`,
  };
}
