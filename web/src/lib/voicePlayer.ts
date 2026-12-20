/**
 * Warm regional female voice player for Mama (ages 4–6).
 *
 * Playback pipeline:
 * 1. Online (!soundSynth.isMuted && navigator.onLine): calls POST /v1/public/tts
 *    ({ text, language_tag }), caches Blob + ObjectURL in a 120-entry LRU Map
 *    (revoking evicted ObjectURLs), plays via HTMLAudioElement, and drives
 *    smooth lip-sync viseme levels.
 * 2. Offline / error fallback: selects a regional FEMALE browser SpeechSynthesisVoice
 *    (strictly blocklisting male OS voices such as Ravi, Hemant, Madhur, Manohar,
 *    Valluvar, Mohan, Prabhat, David, Mark, George, Daniel, Rishi, Guy, James, Richard)
 *    with distinct warm female pitch (1.14–1.24) and calm child-friendly rate (0.86).
 */

import type { LanguageTag } from '../types/contracts';
import { soundSynth } from './soundSynth';

export interface SpeakMamaOptions {
  text: string;
  languageTag: LanguageTag;
  onStateChange?: (state: 'speaking' | 'idle') => void;
  onVisemeLevel?: (level: number) => void;
  onDone?: () => void;
}

interface CachedAudioEntry {
  blob: Blob;
  objectUrl: string;
}

const MAX_AUDIO_CACHE_ENTRIES = 120;
const MAX_TTS_CHARS = 220;

const MALE_VOICE_TOKENS: readonly string[] = [
  'ravi',
  'hemant',
  'madhur',
  'manohar',
  'valluvar',
  'mohan',
  'prabhat',
  'david',
  'mark',
  'george',
  'daniel',
  'rishi',
  'guy',
  'james',
  'richard',
  'alex',
  'fred',
  'thomas',
  'oliver',
  'arthur',
  'christopher',
  'eric',
  'steffan',
  'roger',
];

const FEMALE_VOICE_TOKENS: readonly string[] = [
  'aarohi',
  'swara',
  'pallavi',
  'shruti',
  'neerja',
  'heera',
  'kalpana',
  'lekha',
  'veena',
  'zira',
  'samantha',
  'victoria',
  'karen',
  'moira',
  'tessa',
  'aria',
  'jenny',
  'sonia',
  'hazel',
  'susan',
  'kalyani',
  'vani',
  'ananya',
  'kavya',
  'google मराठी',
  'google हिन्दी',
  'google தமிழ்',
  'google తెలుగు',
];

const REGIONAL_FEMALE_PREFS: Record<
  LanguageTag,
  {
    langPrefixes: readonly string[];
    preferredNames: readonly string[];
    bcp47: string;
    pitch: number;
    rate: number;
  }
> = {
  'mr-IN': {
    langPrefixes: ['mr-in', 'mr', 'hi-in', 'en-in'],
    preferredNames: ['aarohi', 'google मराठी', 'swara', 'neerja', 'heera'],
    bcp47: 'mr-IN',
    pitch: 1.16,
    rate: 0.86,
  },
  minglish: {
    langPrefixes: ['mr-in', 'en-in', 'mr', 'en'],
    preferredNames: ['aarohi', 'neerja', 'heera', 'veena', 'google मराठी'],
    bcp47: 'mr-IN',
    pitch: 1.22,
    rate: 0.86,
  },
  'hi-IN': {
    langPrefixes: ['hi-in', 'hi', 'en-in'],
    preferredNames: ['swara', 'kalpana', 'lekha', 'google हिन्दी', 'neerja'],
    bcp47: 'hi-IN',
    pitch: 1.15,
    rate: 0.86,
  },
  hinglish: {
    langPrefixes: ['hi-in', 'en-in', 'hi', 'en'],
    preferredNames: ['neerja', 'swara', 'heera', 'lekha', 'veena'],
    bcp47: 'en-IN',
    pitch: 1.2,
    rate: 0.86,
  },
  'ta-IN': {
    langPrefixes: ['ta-in', 'ta', 'en-in'],
    preferredNames: ['pallavi', 'google தமிழ்', 'neerja', 'veena', 'heera'],
    bcp47: 'ta-IN',
    pitch: 1.17,
    rate: 0.86,
  },
  tanglish: {
    langPrefixes: ['ta-in', 'en-in', 'ta', 'en'],
    preferredNames: ['pallavi', 'neerja', 'veena', 'heera', 'google தமிழ்'],
    bcp47: 'en-IN',
    pitch: 1.23,
    rate: 0.86,
  },
  'te-IN': {
    langPrefixes: ['te-in', 'te', 'en-in'],
    preferredNames: ['shruti', 'google తెలుగు', 'neerja', 'heera', 'veena'],
    bcp47: 'te-IN',
    pitch: 1.14,
    rate: 0.86,
  },
  tinglish: {
    langPrefixes: ['te-in', 'en-in', 'te', 'en'],
    preferredNames: ['shruti', 'neerja', 'heera', 'veena', 'google తెలుగు'],
    bcp47: 'en-IN',
    pitch: 1.24,
    rate: 0.86,
  },
  'en-IN': {
    langPrefixes: ['en-in', 'en-gb', 'en-au', 'en-us', 'en'],
    preferredNames: ['neerja', 'heera', 'veena', 'samantha', 'zira', 'victoria', 'karen'],
    bcp47: 'en-IN',
    pitch: 1.18,
    rate: 0.86,
  },
};

function isBlockedMaleVoice(voice: Pick<SpeechSynthesisVoice, 'name' | 'voiceURI'>): boolean {
  const haystack = `${voice.name ?? ''} ${voice.voiceURI ?? ''}`.toLowerCase();
  // Match standalone word "male" without matching "female".
  if (/\bmale\b/i.test(haystack)) {
    return true;
  }
  for (const maleToken of MALE_VOICE_TOKENS) {
    const escaped = maleToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(haystack) || haystack.includes(`microsoft ${maleToken}`)) {
      return true;
    }
  }
  return false;
}

function hasFemaleSignal(voice: Pick<SpeechSynthesisVoice, 'name' | 'voiceURI'>): boolean {
  const haystack = `${voice.name ?? ''} ${voice.voiceURI ?? ''}`.toLowerCase();
  if (/\bfemale\b|\bwoman\b|\bgirl\b/i.test(haystack)) {
    return true;
  }
  return FEMALE_VOICE_TOKENS.some((token) => haystack.includes(token));
}

export function selectFemaleBrowserVoice(
  voices: readonly SpeechSynthesisVoice[],
  languageTag: LanguageTag
): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) {
    return null;
  }

  const prefs = REGIONAL_FEMALE_PREFS[languageTag] ?? REGIONAL_FEMALE_PREFS['en-IN'];
  const safeVoices = voices.filter((v) => !isBlockedMaleVoice(v));
  if (safeVoices.length === 0) {
    return null;
  }

  let bestVoice: SpeechSynthesisVoice | null = null;
  let bestScore = -Infinity;

  for (const voice of safeVoices) {
    const vLang = (voice.lang ?? '').toLowerCase().replace(/_/g, '-');
    const vText = `${voice.name ?? ''} ${voice.voiceURI ?? ''}`.toLowerCase();

    let score = 0;

    // Language affinity score
    const langIdx = prefs.langPrefixes.findIndex(
      (prefix) => vLang === prefix || vLang.startsWith(`${prefix}-`)
    );
    if (langIdx === 0) {
      score += 120;
    } else if (langIdx === 1) {
      score += 85;
    } else if (langIdx >= 2) {
      score += 50 - langIdx * 5;
    } else if (vLang.startsWith('en')) {
      score += 15;
    }

    // Regional preferred female voice name bonus
    const nameIdx = prefs.preferredNames.findIndex((pref) => vText.includes(pref));
    if (nameIdx !== -1) {
      score += 90 - nameIdx * 8;
    }

    // General female signal bonus
    if (hasFemaleSignal(voice)) {
      score += 45;
    }

    if (voice.localService) {
      score += 4;
    }

    if (score > bestScore) {
      bestScore = score;
      bestVoice = voice;
    }
  }

  return bestVoice;
}

const audioBlobCache = new Map<string, CachedAudioEntry>();

function getCachedAudio(key: string): CachedAudioEntry | undefined {
  const existing = audioBlobCache.get(key);
  if (!existing) {
    return undefined;
  }
  // Refresh LRU order
  audioBlobCache.delete(key);
  audioBlobCache.set(key, existing);
  return existing;
}

function putCachedAudio(key: string, blob: Blob): CachedAudioEntry {
  const existing = audioBlobCache.get(key);
  if (existing) {
    audioBlobCache.delete(key);
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(existing.objectUrl);
      } catch {
        // Ignore URL revocation failures in headless test environments.
      }
    }
  }

  while (audioBlobCache.size >= MAX_AUDIO_CACHE_ENTRIES) {
    const oldestKey = audioBlobCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = audioBlobCache.get(oldestKey);
    audioBlobCache.delete(oldestKey);
    if (oldest && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(oldest.objectUrl);
      } catch {
        // Ignore URL revocation failures.
      }
    }
  }

  const objectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : '';
  const entry: CachedAudioEntry = { blob, objectUrl };
  audioBlobCache.set(key, entry);
  return entry;
}

let activeSeq = 0;
let activeAbort: AbortController | null = null;
let activeAudio: HTMLAudioElement | null = null;
let activeVisemeTimer: ReturnType<typeof setInterval> | null = null;
let activeCallbacks: {
  onStateChange?: (state: 'speaking' | 'idle') => void;
  onVisemeLevel?: (level: number) => void;
} | null = null;

function clearVisemeTimer(): void {
  if (activeVisemeTimer !== null) {
    clearInterval(activeVisemeTimer);
    activeVisemeTimer = null;
  }
}

function startVisemeEnvelope(
  seq: number,
  onVisemeLevel?: (level: number) => void
): void {
  clearVisemeTimer();
  if (!onVisemeLevel) {
    return;
  }
  let tick = 0;
  onVisemeLevel(0.45);
  activeVisemeTimer = setInterval(() => {
    if (seq !== activeSeq) {
      clearVisemeTimer();
      return;
    }
    tick += 1;
    // Natural syllable cadence envelope between 0.22 and 0.92
    const wave =
      0.52 +
      0.26 * Math.sin(tick * 0.85) +
      0.14 * Math.cos(tick * 1.65);
    onVisemeLevel(Math.max(0.15, Math.min(0.95, Number(wave.toFixed(3)))));
  }, 65);
}

function stopInternal(notifyIdle: boolean): void {
  activeSeq += 1;
  clearVisemeTimer();

  if (activeAbort) {
    try {
      activeAbort.abort();
    } catch {
      // Ignore abort errors.
    }
    activeAbort = null;
  }

  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // Ignore audio pause errors.
    }
    activeAudio = null;
  }

  if (typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis) {
    try {
      globalThis.speechSynthesis.cancel();
    } catch {
      // Ignore speechSynthesis cancel errors.
    }
  }

  if (notifyIdle && activeCallbacks) {
    activeCallbacks.onVisemeLevel?.(0);
    activeCallbacks.onStateChange?.('idle');
  }
  activeCallbacks = null;
}

async function playViaCloudTts(
  seq: number,
  safeText: string,
  languageTag: LanguageTag,
  options: SpeakMamaOptions
): Promise<boolean> {
  if (typeof Audio === 'undefined') {
    return false;
  }

  const cacheKey = `${languageTag}:${safeText}`;
  let cached = getCachedAudio(cacheKey);

  if (!cached) {
    const controller = new AbortController();
    activeAbort = controller;
    const response = await fetch('/v1/public/tts', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg, audio/wav, audio/*',
      },
      body: JSON.stringify({
        text: safeText,
        language_tag: languageTag,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return false;
    }
    const blob = await response.blob();
    if (!blob || blob.size === 0) {
      return false;
    }
    cached = putCachedAudio(cacheKey, blob);
  }

  if (seq !== activeSeq || !cached.objectUrl) {
    return seq !== activeSeq;
  }

  return new Promise<boolean>((resolve) => {
    const audio = new Audio(cached!.objectUrl);
    activeAudio = audio;

    const finish = (ok: boolean) => {
      if (activeAudio === audio) {
        activeAudio = null;
      }
      if (seq === activeSeq) {
        clearVisemeTimer();
        options.onVisemeLevel?.(0);
        options.onStateChange?.('idle');
        if (ok) {
          options.onDone?.();
          activeCallbacks = null;
        }
      }
      resolve(ok);
    };

    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);

    options.onStateChange?.('speaking');
    startVisemeEnvelope(seq, options.onVisemeLevel);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => finish(false));
    }
  });
}

async function playViaBrowserSpeech(
  seq: number,
  safeText: string,
  languageTag: LanguageTag,
  options: SpeakMamaOptions
): Promise<void> {
  if (
    typeof globalThis === 'undefined' ||
    !('speechSynthesis' in globalThis) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    if (seq === activeSeq) {
      options.onVisemeLevel?.(0);
      options.onStateChange?.('idle');
      options.onDone?.();
      activeCallbacks = null;
    }
    return;
  }

  const synth = globalThis.speechSynthesis;
  const prefs = REGIONAL_FEMALE_PREFS[languageTag] ?? REGIONAL_FEMALE_PREFS['en-IN'];
  const voices = synth.getVoices?.() ?? [];
  const chosenFemale = selectFemaleBrowserVoice(voices, languageTag);

  return new Promise<void>((resolve) => {
    if (seq !== activeSeq) {
      resolve();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(safeText);
    utterance.lang = chosenFemale?.lang || prefs.bcp47;
    if (chosenFemale) {
      utterance.voice = chosenFemale;
    }
    utterance.pitch = prefs.pitch;
    utterance.rate = prefs.rate;

    const complete = () => {
      if (seq === activeSeq) {
        clearVisemeTimer();
        options.onVisemeLevel?.(0);
        options.onStateChange?.('idle');
        options.onDone?.();
        activeCallbacks = null;
      }
      resolve();
    };

    utterance.onstart = () => {
      if (seq === activeSeq) {
        options.onStateChange?.('speaking');
        startVisemeEnvelope(seq, options.onVisemeLevel);
      }
    };
    utterance.onboundary = () => {
      if (seq === activeSeq) {
        options.onVisemeLevel?.(0.88);
      }
    };
    utterance.onend = complete;
    utterance.onerror = complete;

    try {
      options.onStateChange?.('speaking');
      startVisemeEnvelope(seq, options.onVisemeLevel);
      synth.speak(utterance);
    } catch {
      complete();
    }
  });
}

export const voicePlayer = {
  async speak(options: SpeakMamaOptions): Promise<void> {
    stopInternal(true);

    const safeText = (options.text ?? '').trim().slice(0, MAX_TTS_CHARS);
    if (!safeText || soundSynth.isMuted) {
      options.onVisemeLevel?.(0);
      options.onStateChange?.('idle');
      options.onDone?.();
      return;
    }

    const seq = activeSeq;
    activeCallbacks = {
      onStateChange: options.onStateChange,
      onVisemeLevel: options.onVisemeLevel,
    };

    const isOnline =
      typeof navigator !== 'undefined' ? navigator.onLine !== false : true;

    if (isOnline) {
      try {
        const played = await playViaCloudTts(seq, safeText, options.languageTag, options);
        if (played || seq !== activeSeq) {
          return;
        }
      } catch {
        if (seq !== activeSeq) {
          return;
        }
        // Fall through to regional female browser voice fallback.
      }
    }

    await playViaBrowserSpeech(seq, safeText, options.languageTag, options);
  },

  stop(): void {
    stopInternal(true);
  },

  selectFemaleBrowserVoice,
};
