import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { resolveInitialBootstrapState } from '../App';
import { ALL_LANGUAGES } from '../types/contracts';
import { apiClient } from './apiClient';
import { offlineCatalog } from './offlineCatalog';
import { soundSynth } from './soundSynth';
import { voicePlayer } from './voicePlayer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_ROOT = path.resolve(__dirname, '..', '..');
const REPO_ROOT = path.resolve(WEB_ROOT, '..');

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  apiClient.clearVolatileSession();
  offlineCatalog.resetCacheForTest();
  if (soundSynth.isMuted) {
    soundSynth.toggleMute();
  }
  soundSynth.stopLullaby();
  voicePlayer.resetCacheForTest();
});

describe('apiClient security & CSRF invariants', () => {
  it('stores CSRF nonce in volatile memory only, sends X-Mama-CSRF on mutating calls, and clears on logout', async () => {
    const observedCalls: Array<{
      url: string;
      method: string;
      credentials?: RequestCredentials;
      keepalive?: boolean;
      headers: Record<string, string>;
      body?: string;
    }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = Object.fromEntries(
        Object.entries((init?.headers as Record<string, string>) ?? {})
      );
      observedCalls.push({
        url,
        method,
        credentials: init?.credentials,
        keepalive: init?.keepalive,
        headers,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (url === '/v1/parent/auth/me') {
        return new Response(
          JSON.stringify({
            authenticated: true,
            family_id: 'fam-101',
            csrf_token: 'csrf-volatile-123',
            totp_enrolled: true,
            totp_elevated: false,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url === '/v1/timer/heartbeat') {
        return new Response(
          JSON.stringify({
            family_id: 'fam-101',
            child_id: 'ch-1',
            date_ist: '2026-12-19',
            cap_minutes: 15,
            consumed_sec: 30,
            last_monotonic_ms: 15000,
            boot_id: 'boot-a',
            paused: false,
            lock_state: 'ACTIVE',
            override_count: 0,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url === '/v1/voice/live-token') {
        return new Response(
          JSON.stringify({
            mode: 'LIVE_4_CONSTRAINED',
            session_id: 'lv-99',
            ephemeral_token: 'eph-handle-abc',
            child_id: 'ch-1',
            scene_id: 's-1',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ logged_out: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const status = await apiClient.getAuthStatus();
    assert.equal(status.authenticated, true);
    assert.equal(apiClient.getCsrfNonce(), 'csrf-volatile-123');
    assert.equal(observedCalls[0].credentials, 'same-origin');
    assert.equal(observedCalls[0].headers['X-Mama-CSRF'], undefined);

    await apiClient.sendTimerHeartbeat(
      { child_id: 'ch-1', boot_id: 'boot-a', monotonic_ms: 15000 },
      true
    );
    assert.equal(observedCalls[1].method, 'POST');
    assert.equal(observedCalls[1].credentials, 'same-origin');
    assert.equal(observedCalls[1].keepalive, true);
    assert.equal(observedCalls[1].headers['X-Mama-CSRF'], 'csrf-volatile-123');

    const voice = await apiClient.mintLiveVoiceToken({
      child_id: 'ch-1',
      scene: {
        scene_id: 's-1',
        module: 'phonics_echo',
        interaction: 'voice_turn',
        mama_prompt: 'Hello {{CHILD_NAME}}',
        localized_prompts: { 'en-IN': 'Hello {{CHILD_NAME}}' },
        assets: [],
        max_sec: 60,
        wrap_safe: true,
      },
    });
    assert.equal(voice.auth_token, 'eph-handle-abc');
    assert.equal(voice.ephemeral_token, 'eph-handle-abc');

    await apiClient.logout();
    assert.equal(apiClient.getCsrfNonce(), null);
  });

  it('never touches localStorage or sessionStorage in apiClient or offlineCatalog', () => {
    const apiSrc = fs.readFileSync(path.join(__dirname, 'apiClient.ts'), 'utf8');
    const catalogSrc = fs.readFileSync(path.join(__dirname, 'offlineCatalog.ts'), 'utf8');
    assert.equal(apiSrc.includes('localStorage'), false);
    assert.equal(apiSrc.includes('sessionStorage'), false);
    assert.equal(catalogSrc.includes('localStorage'), false);
    assert.equal(catalogSrc.includes('sessionStorage'), false);
  });
});

describe('offlineCatalog 540-pack decompression & volatile hydration', () => {
  it('provides 3 Indian Offline Preview children in memory with zero network calls', () => {
    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      throw new Error('Should not call fetch for preview profiles');
    }) as typeof fetch;

    const preview = offlineCatalog.getPreviewChildren();
    assert.equal(preview.length, 3);
    assert.deepEqual(
      preview.map((c) => c.age_years),
      [4, 5, 6]
    );
    assert.equal(fetchCount, 0);
  });

  it('decompresses real packs_540.jsonl.gz via DecompressionStream and hydrates {{CHILD_NAME}} immutably', async () => {
    const gzPath = path.join(REPO_ROOT, 'catalog', 'evergreen_v1', 'packs_540.jsonl.gz');
    const gzBytes = fs.readFileSync(gzPath);

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/catalog/evergreen_v1/packs_540.jsonl.gz') {
        return new Response(gzBytes, {
          status: 200,
          headers: { 'content-type': 'application/gzip' },
        });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const templatePack = await offlineCatalog.getPack(5, 12);
    assert.equal(templatePack.age_years, 5);
    assert.equal(templatePack.day_index, 12);
    assert.ok(templatePack.scenes.length >= 6);

    const previewChild = offlineCatalog.getPreviewChildren()[1]; // Ananya (mr-IN)
    const hydrated = offlineCatalog.hydratePackInMemory(templatePack, previewChild);

    assert.equal(
      templatePack.scenes.some((s) => s.mama_prompt.includes('{{CHILD_NAME}}')),
      true,
      'Original template pack must stay unmutated with {{CHILD_NAME}} token'
    );
    assert.equal(
      hydrated.scenes.every((s) => !s.mama_prompt.includes('{{CHILD_NAME}}')),
      true,
      'Hydrated scenes must replace {{CHILD_NAME}} everywhere'
    );
    assert.equal(
      hydrated.scenes.some((s) => s.mama_prompt.includes('Ananya')),
      true,
      'Hydrated prompt should greet Ananya by name in memory'
    );
  });
});

describe('soundSynth WebAudio harmonic synthesis', () => {
  it('toggles mute cleanly and synthesizes audio buffers when AudioContext is available', () => {
    let createdBuffers = 0;
    let startedSources = 0;
    let stoppedSources = 0;

    class MockAudioContext {
      public sampleRate = 22050;
      public currentTime = 0;
      public state = 'running';
      public destination = {};
      public async resume(): Promise<void> {}
      public createBuffer(_channels: number, length: number, sampleRate: number) {
        createdBuffers += 1;
        const arr = new Float32Array(length);
        return {
          length,
          sampleRate,
          getChannelData: () => arr,
        };
      }
      public createBufferSource() {
        return {
          buffer: null as unknown,
          loop: false,
          connect: () => undefined,
          disconnect: () => undefined,
          start: () => {
            startedSources += 1;
          },
          stop: () => {
            stoppedSources += 1;
          },
        };
      }
      public createGain() {
        return {
          gain: {
            setValueAtTime: () => undefined,
            linearRampToValueAtTime: () => undefined,
          },
          connect: () => undefined,
          disconnect: () => undefined,
        };
      }
    }

    const g = globalThis as unknown as { AudioContext?: unknown };
    const prevCtx = g.AudioContext;
    g.AudioContext = MockAudioContext;

    try {
      assert.equal(soundSynth.isMuted, false);
      soundSynth.playTap();
      soundSynth.playCountNote(0);
      soundSynth.playCountNote(4);
      soundSynth.playGiggle();
      soundSynth.playMagicSparkle();
      soundSynth.playSuccess();
      soundSynth.playGentleRetry();
      soundSynth.playCompletionStamp();
      soundSynth.startSoftWrapLullaby();
      assert.ok(createdBuffers >= 9);
      assert.ok(startedSources >= 9);

      const mutedNow = soundSynth.toggleMute();
      assert.equal(mutedNow, true);
      assert.equal(soundSynth.isMuted, true);
      assert.ok(stoppedSources >= 1);

      const beforeMutedPlay = startedSources;
      soundSynth.playTap();
      assert.equal(startedSources, beforeMutedPlay);
    } finally {
      g.AudioContext = prevCtx;
    }
  });
});

describe('PWA static shell & Service Worker security rules', () => {
  it('enforces zero external CDN links in index.html and bypasses /v1, /internal, /a2a in sw.js', () => {
    const indexHtml = fs.readFileSync(path.join(WEB_ROOT, 'index.html'), 'utf8');
    assert.equal(indexHtml.includes('fonts.googleapis.com'), false);
    assert.equal(indexHtml.includes('fonts.gstatic.com'), false);
    assert.equal(/https?:\/\//i.test(indexHtml), false);

    const swSource = fs.readFileSync(path.join(WEB_ROOT, 'public', 'sw.js'), 'utf8');
    assert.equal(swSource.includes("pathname.startsWith('/v1/')"), true);
    assert.equal(swSource.includes("pathname.startsWith('/internal/')"), true);
    assert.equal(swSource.includes("pathname.startsWith('/a2a/')"), true);
    assert.equal(swSource.includes("pathname.startsWith('/catalog/evergreen_v1/')"), true);
  });

  it('keeps initial offline bootstrap on parent consent screen without auto-entering offlinePreview', () => {
    const offlineStart = resolveInitialBootstrapState({ currentlyOnline: false });
    assert.equal(offlineStart.authState.authenticated, false);
    assert.equal(offlineStart.authState.offlinePreview, false);
    assert.equal(offlineStart.surfaceMode, 'parent');
    assert.deepEqual(offlineStart.childrenProfiles, []);

    const onlineUnauthed = resolveInitialBootstrapState({
      currentlyOnline: true,
      status: {
        authenticated: false,
        family_id: null,
        totp_enrolled: false,
        totp_elevated: false,
      },
    });
    assert.equal(onlineUnauthed.authState.offlinePreview, false);
    assert.equal(onlineUnauthed.surfaceMode, 'parent');
  });
});

describe('voicePlayer regional female voice selection & emergency pack purity', () => {
  it('never selects male OS voices (Manohar, Madhur, Valluvar, Ravi, Hemant) and prioritizes regional female voices', () => {
    const makeVoice = (name: string, lang: string): SpeechSynthesisVoice =>
      ({
        name,
        voiceURI: name,
        lang,
        localService: true,
        default: false,
      }) as SpeechSynthesisVoice;

    const maleOnlyVoices: SpeechSynthesisVoice[] = [
      makeVoice('Microsoft Manohar Online (Natural) - Marathi (India)', 'mr-IN'),
      makeVoice('Microsoft Madhur Online (Natural) - Hindi (India)', 'hi-IN'),
      makeVoice('Microsoft Valluvar Online (Natural) - Tamil (India)', 'ta-IN'),
      makeVoice('Microsoft Mohan Online (Natural) - Telugu (India)', 'te-IN'),
      makeVoice('Microsoft Ravi - English (India)', 'en-IN'),
      makeVoice('Microsoft Prabhat Online - English (India)', 'en-IN'),
      makeVoice('Google UK English Male', 'en-GB'),
    ];

    for (const lang of ALL_LANGUAGES) {
      assert.equal(
        voicePlayer.selectFemaleBrowserVoice(maleOnlyVoices, lang),
        null,
        `Expected null when only male OS voices are installed for ${lang}`
      );
    }

    const mixedVoices: SpeechSynthesisVoice[] = [
      ...maleOnlyVoices,
      makeVoice('Microsoft Aarohi Online (Natural) - Marathi (India)', 'mr-IN'),
      makeVoice('Microsoft Swara Online (Natural) - Hindi (India)', 'hi-IN'),
      makeVoice('Microsoft Pallavi Online (Natural) - Tamil (India)', 'ta-IN'),
      makeVoice('Microsoft Shruti Online (Natural) - Telugu (India)', 'te-IN'),
      makeVoice('Microsoft Neerja Online (Natural) - English (India)', 'en-IN'),
    ];

    assert.match(
      voicePlayer.selectFemaleBrowserVoice(mixedVoices, 'mr-IN')?.name ?? '',
      /Aarohi/
    );
    assert.match(
      voicePlayer.selectFemaleBrowserVoice(mixedVoices, 'minglish')?.name ?? '',
      /Aarohi/
    );
    assert.match(
      voicePlayer.selectFemaleBrowserVoice(mixedVoices, 'hi-IN')?.name ?? '',
      /Swara/
    );
    assert.match(
      voicePlayer.selectFemaleBrowserVoice(mixedVoices, 'ta-IN')?.name ?? '',
      /Pallavi/
    );
    assert.match(
      voicePlayer.selectFemaleBrowserVoice(mixedVoices, 'te-IN')?.name ?? '',
      /Shruti/
    );
    assert.match(
      voicePlayer.selectFemaleBrowserVoice(mixedVoices, 'en-IN')?.name ?? '',
      /Neerja/
    );
  });

  it('provides pure, concise 9-language emergency offline prompts with zero Hindi leaks in Marathi/Tamil/Telugu/English', async () => {
    globalThis.fetch = (async () => new Response('Offline', { status: 503 })) as typeof fetch;
    const emergency = await offlineCatalog.getPack(4, 1);

    const hindiForbiddenInMarathi = [
      'चलो',
      'गिनो',
      'गिनें',
      'पीला',
      'पीले',
      'हरा',
      'हरे',
      'कौन',
      'शाबाश',
      'बोले',
    ];

    for (let idx = 0; idx < emergency.scenes.length; idx++) {
      const scene = emergency.scenes[idx];
      for (const lang of ALL_LANGUAGES) {
        const prompt = scene.localized_prompts[lang];
        assert.ok(prompt && prompt.length > 0, `Missing ${lang} prompt in ${scene.scene_id}`);
        if (idx === 0) {
          assert.equal(
            prompt.includes('{{CHILD_NAME}}'),
            true,
            `Scene 1 (${lang}) should greet with {{CHILD_NAME}}`
          );
        } else {
          assert.equal(
            /नमस्कार|नमस्ते|வணக்கம்|నమస్కారం|namaste|namaskar|hello/i.test(prompt),
            false,
            `Scene ${idx + 1} (${lang}) must not repeat formal greeting: ${prompt}`
          );
        }
        const stripped = prompt.replace(/\{\{CHILD_NAME\}\}/g, '').trim();
        if (lang === 'mr-IN') {
          assert.equal(/[A-Za-z]/.test(stripped), false, `Latin leak in mr-IN: ${prompt}`);
          for (const bad of hindiForbiddenInMarathi) {
            assert.equal(stripped.includes(bad), false, `Hindi word ${bad} in mr-IN: ${prompt}`);
          }
        }
        if (lang === 'ta-IN') {
          assert.equal(/[A-Za-z\u0900-\u097F\u0C00-\u0C7F]/.test(stripped), false);
        }
        if (lang === 'te-IN') {
          assert.equal(/[A-Za-z\u0900-\u097F\u0B80-\u0BFF]/.test(stripped), false);
        }
        if (lang === 'en-IN') {
          assert.equal(/[\u0900-\u0DFF]/.test(stripped), false);
          assert.equal(/namaste|shabash/i.test(stripped), false);
        }
      }
    }
  });

  it('fetches POST /v1/public/tts, caches audio Blobs in memory, animates visemes, and honors mute', async () => {
    let ttsFetchCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/v1/public/tts' && init?.method === 'POST') {
        ttsFetchCount += 1;
        return new Response(new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]), {
          status: 200,
          headers: { 'content-type': 'audio/wav' },
        });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    class MockAudioElement {
      public src: string;
      public currentTime = 0;
      public onended: (() => void) | null = null;
      public onerror: (() => void) | null = null;
      constructor(src = '') {
        this.src = src;
      }
      public async play(): Promise<void> {
        setTimeout(() => {
          this.onended?.();
        }, 15);
      }
      public pause(): void {}
    }

    const g = globalThis as unknown as { Audio?: unknown };
    const prevAudio = g.Audio;
    g.Audio = MockAudioElement;

    try {
      const states: string[] = [];
      const visemes: number[] = [];
      let doneCalls = 0;

      await voicePlayer.speak({
        text: 'नमस्कार अनन्या! तीन आंबे मोजूया.',
        languageTag: 'mr-IN',
        onStateChange: (s) => states.push(s),
        onVisemeLevel: (v) => visemes.push(v),
        onDone: () => {
          doneCalls += 1;
        },
      });

      assert.equal(ttsFetchCount, 1);
      assert.deepEqual(states, ['speaking', 'idle']);
      assert.ok(visemes.some((v) => v > 0));
      assert.equal(visemes[visemes.length - 1], 0);
      assert.equal(doneCalls, 1);

      // Second call for identical (languageTag, text) hits in-memory cache without network call
      await voicePlayer.speak({
        text: 'नमस्कार अनन्या! तीन आंबे मोजूया.',
        languageTag: 'mr-IN',
      });
      assert.equal(ttsFetchCount, 1);

      // Muted state skips playback cleanly
      soundSynth.toggleMute();
      await voicePlayer.speak({
        text: 'Hello Aarav! Tap three mangoes.',
        languageTag: 'en-IN',
      });
      assert.equal(ttsFetchCount, 1);
    } finally {
      g.Audio = prevAudio;
      voicePlayer.stop();
    }
  });

  it('keeps voicePlayer.speak pending until HTMLAudioElement ended fires and warms LRU cache via prefetch()', async () => {
    let ttsFetchCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/v1/public/tts' && init?.method === 'POST') {
        ttsFetchCount += 1;
        return new Response(new Uint8Array([82, 73, 70, 70, 9, 9, 9, 9]), {
          status: 200,
          headers: { 'content-type': 'audio/mpeg' },
        });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    let activeInstance: { triggerEnded: () => void } | null = null;
    class ControlledAudioElement {
      public src: string;
      public currentTime = 0;
      public onended: (() => void) | null = null;
      public onerror: (() => void) | null = null;
      constructor(src = '') {
        this.src = src;
        activeInstance = {
          triggerEnded: () => {
            this.onended?.();
          },
        };
      }
      public async play(): Promise<void> {
        // Deliberately do NOT fire onended yet — simulates real 1.5s speech playback!
      }
      public pause(): void {}
    }

    const g = globalThis as unknown as { Audio?: unknown };
    const prevAudio = g.Audio;
    g.Audio = ControlledAudioElement;

    try {
      // Warm 2 lines via prefetch (plus duplicate string to verify deduplication)
      voicePlayer.prefetch(
        ['अरे वा अनन्या! चल खेळूया!', 'य्ये! शाब्बास बाळा!', 'अरे वा अनन्या! चल खेळूया!'],
        'mr-IN'
      );
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(ttsFetchCount, 2, 'prefetch must deduplicate and warm both unique lines');

      let resolved = false;
      const speakPromise = voicePlayer
        .speak({
          text: 'अरे वा अनन्या! चल खेळूया!',
          languageTag: 'mr-IN',
          priority: 'celebration',
        })
        .then(() => {
          resolved = true;
        });

      await new Promise((r) => setTimeout(r, 25));
      assert.equal(ttsFetchCount, 2, 'prefetched line must play with 0 extra network calls');
      assert.equal(voicePlayer.isSpeaking, true);
      assert.equal(
        resolved,
        false,
        'speak() Promise MUST stay pending while audio is still playing'
      );

      assert.ok(activeInstance, 'ControlledAudioElement should be mounted');
      (activeInstance as { triggerEnded: () => void }).triggerEnded();
      await speakPromise;

      assert.equal(resolved, true, 'speak() Promise resolves once audio ended fires');
      assert.equal(voicePlayer.isSpeaking, false);
    } finally {
      g.Audio = prevAudio;
      voicePlayer.stop();
    }
  });
});
