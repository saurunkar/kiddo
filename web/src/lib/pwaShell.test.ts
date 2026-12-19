import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { resolveInitialBootstrapState } from '../App';
import { apiClient } from './apiClient';
import { offlineCatalog } from './offlineCatalog';
import { soundSynth } from './soundSynth';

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
      soundSynth.playSuccess();
      soundSynth.playGentleRetry();
      soundSynth.playCompletionStamp();
      soundSynth.startSoftWrapLullaby();
      assert.ok(createdBuffers >= 5);
      assert.ok(startedSources >= 5);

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
