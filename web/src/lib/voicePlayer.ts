/**
 * Warm regional female voice player for Mama (ages 4–6).
 *
 * Playback & Pacing Guarantees:
 * 1. `speak(options)` stays pending until playback genuinely completes (`HTMLAudioElement`
 *    `ended` / `error`, `SpeechSynthesisUtterance` `end` / `error`, explicit cancellation
 *    by a newer `speak`/`stop` call, or an `8000ms` safety ceiling) — NEVER resolving early
 *    when fetch returns, so celebrations and prompts are never cut off mid-sentence!
 * 2. `prefetch(texts, languageTag)` warms the 120-entry LRU Blob cache asynchronously
 *    (deduplicating in-flight requests, max 3 concurrent) so scene prompts and cheers
 *    start in ~0ms.
 * 3. Offline / error fallback selects a regional FEMALE browser `SpeechSynthesisVoice`
 *    (strictly blocklisting male OS voices) at a gentle rate (`0.84`) and playful female
 *    pitch (`1.16–1.24`).
 */

import type { LanguageTag } from '../types/contracts';
import { soundSynth } from './soundSynth';

export interface SpeakMamaOptions {
  text: string;
  languageTag: LanguageTag;
  priority?: 'prompt' | 'reaction' | 'celebration' | 'word';
  interrupt?: boolean;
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
const MAX_PREFETCH_CONCURRENCY = 3;
const PLAYBACK_SAFETY_TIMEOUT_MS = 8000;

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
    pitch: 1.18,
    rate: 0.84,
  },
  minglish: {
    langPrefixes: ['mr-in', 'en-in', 'mr', 'en'],
    preferredNames: ['aarohi', 'neerja', 'heera', 'veena', 'google मराठी'],
    bcp47: 'mr-IN',
    pitch: 1.22,
    rate: 0.84,
  },
  'hi-IN': {
    langPrefixes: ['hi-in', 'hi', 'en-in'],
    preferredNames: ['swara', 'kalpana', 'lekha', 'google हिन्दी', 'neerja'],
    bcp47: 'hi-IN',
    pitch: 1.17,
    rate: 0.84,
  },
  hinglish: {
    langPrefixes: ['hi-in', 'en-in', 'hi', 'en'],
    preferredNames: ['neerja', 'swara', 'heera', 'lekha', 'veena'],
    bcp47: 'en-IN',
    pitch: 1.21,
    rate: 0.84,
  },
  'ta-IN': {
    langPrefixes: ['ta-in', 'ta', 'en-in'],
    preferredNames: ['pallavi', 'google தமிழ்', 'neerja', 'veena', 'heera'],
    bcp47: 'ta-IN',
    pitch: 1.18,
    rate: 0.84,
  },
  tanglish: {
    langPrefixes: ['ta-in', 'en-in', 'ta', 'en'],
    preferredNames: ['pallavi', 'neerja', 'veena', 'heera', 'google தமிழ்'],
    bcp47: 'en-IN',
    pitch: 1.23,
    rate: 0.84,
  },
  'te-IN': {
    langPrefixes: ['te-in', 'te', 'en-in'],
    preferredNames: ['shruti', 'google తెలుగు', 'neerja', 'heera', 'veena'],
    bcp47: 'te-IN',
    pitch: 1.16,
    rate: 0.84,
  },
  tinglish: {
    langPrefixes: ['te-in', 'en-in', 'te', 'en'],
    preferredNames: ['shruti', 'neerja', 'heera', 'veena', 'google తెలుగు'],
    bcp47: 'en-IN',
    pitch: 1.24,
    rate: 0.84,
  },
  'en-IN': {
    langPrefixes: ['en-in', 'en-gb', 'en-au', 'en-us', 'en'],
    preferredNames: ['neerja', 'heera', 'veena', 'samantha', 'zira', 'victoria', 'karen'],
    bcp47: 'en-IN',
    pitch: 1.19,
    rate: 0.84,
  },
};

function isBlockedMaleVoice(voice: Pick<SpeechSynthesisVoice, 'name' | 'voiceURI'>): boolean {
  const haystack = `${voice.name ?? ''} ${voice.voiceURI ?? ''}`.toLowerCase();
  if (/\bmale\b/i.test(haystack)) {
    return true;
  }
  for (const maleToken of MALE_VOICE_TOKENS) {
    const escaped = maleToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (
      new RegExp(`\\b${escaped}\\b`, 'i').test(haystack) ||
      haystack.includes(`microsoft ${maleToken}`)
    ) {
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

    const nameIdx = prefs.preferredNames.findIndex((pref) => vText.includes(pref));
    if (nameIdx !== -1) {
      score += 90 - nameIdx * 8;
    }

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
const inFlightTtsFetches = new Map<string, Promise<CachedAudioEntry | null>>();
const prefetchQueue: Array<{ safeText: string; languageTag: LanguageTag }> = [];
const queuedPrefetchKeys = new Set<string>();
let activePrefetchWorkers = 0;

function makeCacheKey(languageTag: LanguageTag, safeText: string): string {
  return `${languageTag}:${safeText}`;
}

function getCachedAudio(key: string): CachedAudioEntry | undefined {
  const existing = audioBlobCache.get(key);
  if (!existing) {
    return undefined;
  }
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
        // Ignore URL revocation errors.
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
        // Ignore URL revocation errors.
      }
    }
  }

  const objectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : 'blob:mama-tts';
  const entry: CachedAudioEntry = { blob, objectUrl };
  audioBlobCache.set(key, entry);
  return entry;
}

async function fetchOrDedupeTtsEntry(
  safeText: string,
  languageTag: LanguageTag,
  signal?: AbortSignal
): Promise<CachedAudioEntry | null> {
  const key = makeCacheKey(languageTag, safeText);
  const hit = getCachedAudio(key);
  if (hit) {
    return hit;
  }

  const existingInFlight = inFlightTtsFetches.get(key);
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async (): Promise<CachedAudioEntry | null> => {
    try {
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
        signal,
      });
      if (!response.ok) {
        return null;
      }
      const blob = await response.blob();
      if (!blob || blob.size === 0) {
        return null;
      }
      return putCachedAudio(key, blob);
    } catch {
      return null;
    } finally {
      inFlightTtsFetches.delete(key);
    }
  })();

  inFlightTtsFetches.set(key, promise);
  return promise;
}

function drainPrefetchQueue(): void {
  while (
    activePrefetchWorkers < MAX_PREFETCH_CONCURRENCY &&
    prefetchQueue.length > 0
  ) {
    const next = prefetchQueue.shift();
    if (!next) break;
    const key = makeCacheKey(next.languageTag, next.safeText);
    queuedPrefetchKeys.delete(key);

    if (audioBlobCache.has(key) || inFlightTtsFetches.has(key)) {
      continue;
    }

    activePrefetchWorkers += 1;
    void fetchOrDedupeTtsEntry(next.safeText, next.languageTag).finally(() => {
      activePrefetchWorkers = Math.max(0, activePrefetchWorkers - 1);
      drainPrefetchQueue();
    });
  }
}

let activeSeq = 0;
let currentlySpeaking = false;
let activeAbort: AbortController | null = null;
let activeAudio: HTMLAudioElement | null = null;
let activeCancelPlaybackResolver: (() => void) | null = null;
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
    const wave =
      0.52 +
      0.26 * Math.sin(tick * 0.85) +
      0.14 * Math.cos(tick * 1.65);
    onVisemeLevel(Math.max(0.15, Math.min(0.95, Number(wave.toFixed(3)))));
  }, 65);
}

function stopInternal(notifyIdle: boolean): void {
  activeSeq += 1;
  currentlySpeaking = false;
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
    const audioToStop = activeAudio;
    activeAudio = null;
    try {
      audioToStop.onended = null;
      audioToStop.onerror = null;
      audioToStop.pause();
      audioToStop.currentTime = 0;
    } catch {
      // Ignore audio pause errors.
    }
  }

  if (typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis) {
    try {
      globalThis.speechSynthesis.cancel();
    } catch {
      // Ignore speechSynthesis cancel errors.
    }
  }

  if (activeCancelPlaybackResolver) {
    const cancelResolve = activeCancelPlaybackResolver;
    activeCancelPlaybackResolver = null;
    cancelResolve();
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
): Promise<'played' | 'canceled' | 'fallback'> {
  if (typeof Audio === 'undefined') {
    return 'fallback';
  }

  const controller = new AbortController();
  activeAbort = controller;
  const cached = await fetchOrDedupeTtsEntry(safeText, languageTag, controller.signal);
  if (activeAbort === controller) {
    activeAbort = null;
  }

  if (seq !== activeSeq) {
    return 'canceled';
  }
  if (!cached || !cached.objectUrl) {
    return 'fallback';
  }

  return new Promise<'played' | 'canceled' | 'fallback'>((resolve) => {
    let settled = false;
    const audio = new Audio(cached.objectUrl);
    activeAudio = audio;

    const safetyTimer = setTimeout(() => {
      finish('played');
    }, PLAYBACK_SAFETY_TIMEOUT_MS);

    const finish = (outcome: 'played' | 'canceled' | 'fallback') => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      if (activeAudio === audio) {
        activeAudio = null;
      }
      if (activeCancelPlaybackResolver === cancelHandler) {
        activeCancelPlaybackResolver = null;
      }
      if (seq === activeSeq) {
        clearVisemeTimer();
        if (outcome === 'played') {
          currentlySpeaking = false;
          options.onVisemeLevel?.(0);
          options.onStateChange?.('idle');
          options.onDone?.();
          activeCallbacks = null;
        } else if (outcome === 'fallback') {
          currentlySpeaking = false;
          options.onVisemeLevel?.(0);
        }
      }
      resolve(outcome);
    };

    const cancelHandler = () => {
      finish('canceled');
    };
    activeCancelPlaybackResolver = cancelHandler;

    audio.onended = () => finish('played');
    audio.onerror = () => finish('fallback');

    currentlySpeaking = true;
    options.onStateChange?.('speaking');
    startVisemeEnvelope(seq, options.onVisemeLevel);

    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => finish('fallback'));
      }
    } catch {
      finish('fallback');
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
      currentlySpeaking = false;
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

    let settled = false;
    const utterance = new SpeechSynthesisUtterance(safeText);
    utterance.lang = chosenFemale?.lang || prefs.bcp47;
    if (chosenFemale) {
      utterance.voice = chosenFemale;
    }
    utterance.pitch = prefs.pitch;
    utterance.rate = prefs.rate;

    const safetyTimer = setTimeout(() => {
      complete(true);
    }, PLAYBACK_SAFETY_TIMEOUT_MS);

    const complete = (naturalEnd: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      if (activeCancelPlaybackResolver === cancelHandler) {
        activeCancelPlaybackResolver = null;
      }
      if (seq === activeSeq) {
        currentlySpeaking = false;
        clearVisemeTimer();
        options.onVisemeLevel?.(0);
        options.onStateChange?.('idle');
        if (naturalEnd) {
          options.onDone?.();
        }
        activeCallbacks = null;
      }
      resolve();
    };

    const cancelHandler = () => {
      complete(false);
    };
    activeCancelPlaybackResolver = cancelHandler;

    utterance.onstart = () => {
      if (seq === activeSeq) {
        currentlySpeaking = true;
        options.onStateChange?.('speaking');
        startVisemeEnvelope(seq, options.onVisemeLevel);
      }
    };
    utterance.onboundary = () => {
      if (seq === activeSeq) {
        options.onVisemeLevel?.(0.88);
      }
    };
    utterance.onend = () => complete(true);
    utterance.onerror = () => complete(true);

    try {
      currentlySpeaking = true;
      options.onStateChange?.('speaking');
      startVisemeEnvelope(seq, options.onVisemeLevel);
      synth.speak(utterance);
    } catch {
      complete(true);
    }
  });
}

export const voicePlayer = {
  get isSpeaking(): boolean {
    return currentlySpeaking;
  },

  resetCacheForTest(): void {
    stopInternal(false);
    audioBlobCache.clear();
    inFlightTtsFetches.clear();
    prefetchQueue.length = 0;
    queuedPrefetchKeys.clear();
  },

  prefetch(texts: readonly string[], languageTag: LanguageTag): void {
    const isOnline =
      typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    if (!isOnline || soundSynth.isMuted || !Array.isArray(texts)) {
      return;
    }

    for (const raw of texts) {
      const safeText = (raw ?? '').trim().slice(0, MAX_TTS_CHARS);
      if (!safeText) continue;
      const key = makeCacheKey(languageTag, safeText);
      if (
        audioBlobCache.has(key) ||
        inFlightTtsFetches.has(key) ||
        queuedPrefetchKeys.has(key)
      ) {
        continue;
      }
      queuedPrefetchKeys.add(key);
      prefetchQueue.push({ safeText, languageTag });
    }

    drainPrefetchQueue();
  },

  async speak(options: SpeakMamaOptions): Promise<void> {
    if (options.interrupt === false && currentlySpeaking) {
      return;
    }

    stopInternal(true);

    const safeText = (options.text ?? '').trim().slice(0, MAX_TTS_CHARS);
    if (!safeText || soundSynth.isMuted) {
      currentlySpeaking = false;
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
      const outcome = await playViaCloudTts(seq, safeText, options.languageTag, options);
      if (outcome === 'played' || outcome === 'canceled' || seq !== activeSeq) {
        return;
      }
    }

    await playViaBrowserSpeech(seq, safeText, options.languageTag, options);
  },

  stop(): void {
    stopInternal(true);
  },

  selectFemaleBrowserVoice,
};
