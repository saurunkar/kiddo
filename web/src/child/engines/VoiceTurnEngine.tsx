import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Mic, Square, Volume2 } from 'lucide-react';
import type { ChildProfile, PackScene, VoiceTurnSpec } from '../../types/contracts';
import { apiClient } from '../../lib/apiClient';
import { soundSynth } from '../../lib/soundSynth';
import { describeItemVisual, LANGUAGE_META } from '../curriculumMeta';
import type { MamaMascotState } from '../MamaMascot';

export interface VoiceTurnEngineProps {
  child: ChildProfile;
  scene: PackScene;
  themeId?: string | null;
  isOfflinePreview: boolean;
  disabled?: boolean;
  onMamaStateChange: (state: MamaMascotState) => void;
  onVisemeLevel: (level: number) => void;
  onGentleRetry: (cue: string) => void;
  onComplete: () => void;
}

const TOKU_STRIP_PALETTES = [
  { bg: '#EF9235', text: '#FFFFFF', subBg: '#D97B1E' }, // toku Numbers orange
  { bg: '#499903', text: '#FFFFFF', subBg: '#3A7B02' }, // toku Family green
  { bg: '#7D40A2', text: '#FFFFFF', subBg: '#643085' }, // toku Colors purple
  { bg: '#47A5CB', text: '#FFFFFF', subBg: '#3489AC' }, // toku Phrases sky-blue
];

/**
 * Discards empty or <= 4-byte leading all-zero PCM chunks (mirrors live4_service.py).
 */
export function filterLeadingZeroPcmChunk(chunk: Uint8Array): Uint8Array | null {
  if (!chunk || chunk.byteLength === 0) return null;
  if (chunk.byteLength <= 4 && chunk.every((b) => b === 0)) {
    return null;
  }
  return chunk;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function downsampleTo16kHzInt16(input: Float32Array, inputSampleRate: number): Uint8Array {
  const targetRate = 16000;
  const ratio = inputSampleRate / targetRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const pcm16 = new Int16Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const srcIdx = Math.min(input.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, input[srcIdx]));
    pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return new Uint8Array(pcm16.buffer);
}

export const VoiceTurnEngine: React.FC<VoiceTurnEngineProps> = ({
  child,
  scene,
  themeId,
  isOfflinePreview,
  disabled = false,
  onMamaStateChange,
  onVisemeLevel,
  onComplete,
}) => {
  const spec: VoiceTurnSpec = useMemo(() => {
    if (scene.interaction_spec && scene.interaction_spec.kind === 'voice_turn') {
      return scene.interaction_spec;
    }
    return {
      kind: 'voice_turn',
      prompt_key: `${scene.scene_id}.voice`,
      expected_cues: ['mango', 'namaste'],
      language_register: child.preferred_languages?.[0] ?? 'en-IN',
      max_turns: 2,
      offline_touch_choices: ['mango', 'yes', 'repeat_with_mama'],
    };
  }, [scene.interaction_spec, scene.scene_id, child.preferred_languages]);

  const touchChoices = useMemo(() => {
    if (spec.offline_touch_choices && spec.offline_touch_choices.length > 0) {
      return spec.offline_touch_choices;
    }
    if (spec.expected_cues && spec.expected_cues.length > 0) {
      return [...spec.expected_cues, 'repeat_with_mama'];
    }
    return ['namaste', 'repeat_with_mama'];
  }, [spec.offline_touch_choices, spec.expected_cues]);

  const primaryLang = child.preferred_languages?.[0] ?? 'en-IN';
  const langMeta = LANGUAGE_META[primaryLang] ?? LANGUAGE_META['en-IN'];

  const [isMicActive, setIsMicActive] = useState(false);
  const [voiceModeLabel, setVoiceModeLabel] = useState<'READY' | 'LIVE_4' | 'OFFLINE_TTS'>(
    isOfflinePreview ? 'OFFLINE_TTS' : 'READY',
  );
  const [rollingCaptions, setRollingCaptions] = useState<string[]>([]);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);

  // Active-only mic & WebSocket refs — cleaned up immediately on turn end or unmount!
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const turnTimeoutRef = useRef<number | null>(null);

  const stopAllLiveResources = useCallback(() => {
    if (turnTimeoutRef.current !== null) {
      window.clearTimeout(turnTimeoutRef.current);
      turnTimeoutRef.current = null;
    }

    // 1. Immediately stop ALL MediaStreamTracks so mic hardware indicator turns off right away!
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current = null;
    }

    // 2. Disconnect & close input AudioContext
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => undefined);
      inputAudioCtxRef.current = null;
    }

    // 3. Close constrained WebSocket
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    // 4. Revoke server live voice session if active
    const sid = activeSessionIdRef.current;
    activeSessionIdRef.current = null;
    if (sid) {
      void apiClient
        .revokeLiveVoiceToken({ session_id: sid, child_id: child.child_id })
        .catch(() => undefined);
    }

    setIsMicActive(false);
    onVisemeLevel(0);
  }, [child.child_id, onVisemeLevel]);

  useEffect(() => {
    setRollingCaptions([]);
    setSelectedChoice(null);
    setVoiceModeLabel(isOfflinePreview ? 'OFFLINE_TTS' : 'READY');
    return () => {
      stopAllLiveResources();
      if (outputAudioCtxRef.current) {
        void outputAudioCtxRef.current.close().catch(() => undefined);
        outputAudioCtxRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [scene.scene_id, isOfflinePreview, stopAllLiveResources]);

  const appendCaption = useCallback((line: string) => {
    const clean = line.trim();
    if (!clean) return;
    setRollingCaptions((prev) => [...prev.slice(-3), clean]);
  }, []);

  const speakBrowserTts = useCallback(
    (textToSpeak: string, onDone?: () => void) => {
      if (soundSynth.isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        onDone?.();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(textToSpeak);
        utter.rate = 0.85; // Calm child-friendly rate = 0.85
        utter.pitch = 1.05;
        utter.lang = langMeta.bcp47;

        const voices = window.speechSynthesis.getVoices();
        const matchingVoice =
          voices.find((v) => v.lang.toLowerCase() === langMeta.bcp47.toLowerCase()) ??
          voices.find((v) => v.lang.toLowerCase().startsWith('en-in'));
        if (matchingVoice) {
          utter.voice = matchingVoice;
        }

        utter.onstart = () => {
          onMamaStateChange('speaking');
          onVisemeLevel(0.45);
        };
        utter.onend = () => {
          onVisemeLevel(0);
          onMamaStateChange('idle');
          onDone?.();
        };
        utter.onerror = () => {
          onVisemeLevel(0);
          onMamaStateChange('idle');
          onDone?.();
        };
        window.speechSynthesis.speak(utter);
      } catch {
        onDone?.();
      }
    },
    [langMeta.bcp47, onMamaStateChange, onVisemeLevel],
  );

  const play24kHzPcmChunk = useCallback(
    (rawBytes: Uint8Array) => {
      const filtered = filterLeadingZeroPcmChunk(rawBytes);
      if (!filtered || soundSynth.isMuted) return;

      const sampleCount = Math.floor(filtered.byteLength / 2);
      if (sampleCount <= 0) return;

      const view = new DataView(filtered.buffer, filtered.byteOffset, filtered.byteLength);
      const floatSamples = new Float32Array(sampleCount);
      let sumSq = 0;

      for (let i = 0; i < sampleCount; i++) {
        const s16 = view.getInt16(i * 2, true);
        const f = s16 / 32768;
        floatSamples[i] = f;
        sumSq += f * f;
      }

      const rms = Math.min(1, Math.sqrt(sumSq / sampleCount) * 3.2);
      onMamaStateChange('speaking');
      onVisemeLevel(rms);

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
        outputAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
        nextPlayTimeRef.current = 0;
      }
      const ctx = outputAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }

      const audioBuffer = ctx.createBuffer(1, sampleCount, 24000);
      audioBuffer.getChannelData(0).set(floatSamples);

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(ctx.destination);

      const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
      src.start(startAt);
      nextPlayTimeRef.current = startAt + audioBuffer.duration;

      src.onended = () => {
        if (ctx.currentTime >= nextPlayTimeRef.current - 0.05) {
          onVisemeLevel(0);
          onMamaStateChange(isMicActive ? 'listening' : 'encouraging');
        }
      };
    },
    [isMicActive, onMamaStateChange, onVisemeLevel],
  );

  const activateOfflineFallback = useCallback(
    (reasonNote?: string) => {
      stopAllLiveResources();
      setVoiceModeLabel('OFFLINE_TTS');
      appendCaption(
        reasonNote ?? `${langMeta.pillLabel}: ${scene.mama_prompt}`,
      );
      speakBrowserTts(scene.mama_prompt);
    },
    [appendCaption, langMeta.pillLabel, scene.mama_prompt, speakBrowserTts, stopAllLiveResources],
  );

  const handleMicPress = async () => {
    if (disabled) return;
    navigator.vibrate?.(20);

    if (isMicActive) {
      // Ending active voice turn stops MediaStreamTracks immediately!
      stopAllLiveResources();
      soundSynth.playSuccess();
      onMamaStateChange('encouraging');
      window.setTimeout(() => {
        onComplete();
      }, 650);
      return;
    }

    soundSynth.playTap();
    const online = typeof navigator !== 'undefined' ? navigator.onLine : false;

    // Offline Preview or browser offline -> immediate local TTS + toku bilingual choice strips
    if (isOfflinePreview || !online) {
      activateOfflineFallback();
      return;
    }

    try {
      const tokenRes = await apiClient.mintLiveVoiceToken({
        family_id: child.family_id,
        child_id: child.child_id,
        scene,
        thinking_level: 'MINIMAL',
        use_live_api: true,
      });

      const authToken = tokenRes.auth_token ?? tokenRes.ephemeral_token;
      if (
        tokenRes.mode !== 'LIVE_4_CONSTRAINED' ||
        !authToken ||
        !tokenRes.ws_url
      ) {
        if (tokenRes.session_id) {
          void apiClient
            .revokeLiveVoiceToken({
              session_id: tokenRes.session_id,
              child_id: child.child_id,
            })
            .catch(() => undefined);
        }
        activateOfflineFallback();
        return;
      }

      activeSessionIdRef.current = tokenRes.session_id ?? null;

      // Request microphone ONLY while voice turn is active
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const sep = tokenRes.ws_url.includes('?') ? '&' : '?';
      const constrainedUrl = `${tokenRes.ws_url}${sep}access_token=${encodeURIComponent(authToken)}`;
      const ws = new WebSocket(constrainedUrl);
      wsRef.current = ws;

      setVoiceModeLabel('LIVE_4');
      setIsMicActive(true);
      onMamaStateChange('listening');
      appendCaption(`🎙️ Listening in ${langMeta.pillLabel}...`);

      // Bound single child voice turn to 20s max so mic never stays open indefinitely
      turnTimeoutRef.current = window.setTimeout(() => {
        stopAllLiveResources();
        onMamaStateChange('encouraging');
      }, 20000);

      ws.onopen = () => {
        if (tokenRes.setup) {
          ws.send(JSON.stringify({ setup: tokenRes.setup }));
        }

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx || !mediaStreamRef.current) return;

        const inCtx = new AudioCtx();
        inputAudioCtxRef.current = inCtx;
        const micSource = inCtx.createMediaStreamSource(mediaStreamRef.current);
        const processor = inCtx.createScriptProcessor(2048, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
          const floatData = ev.inputBuffer.getChannelData(0);
          const pcm16Bytes = downsampleTo16kHzInt16(floatData, inCtx.sampleRate);
          const b64 = uint8ToBase64(pcm16Bytes);
          wsRef.current.send(
            JSON.stringify({
              realtimeInput: {
                mediaChunks: [
                  {
                    mimeType: 'audio/pcm;rate=16000',
                    data: b64,
                  },
                ],
              },
            }),
          );
        };

        micSource.connect(processor);
        processor.connect(inCtx.destination);
      };

      ws.onmessage = async (event) => {
        try {
          const textData =
            typeof event.data === 'string'
              ? event.data
              : event.data instanceof Blob
                ? await event.data.text()
                : '';
          if (!textData) return;

          const msg = JSON.parse(textData) as Record<string, unknown>;

          // Handle NON_BLOCKING Gemini 4 Live UI function calls (`toolCall` / `tool_call`)
          const toolCallEnvelope = (msg.toolCall ?? msg.tool_call) as
            | {
                functionCalls?: Array<{
                  id?: string;
                  name?: string;
                  args?: Record<string, unknown>;
                }>;
                function_calls?: Array<{
                  id?: string;
                  name?: string;
                  args?: Record<string, unknown>;
                }>;
              }
            | undefined;
          const fnCalls = toolCallEnvelope?.functionCalls ?? toolCallEnvelope?.function_calls;
          if (Array.isArray(fnCalls) && fnCalls.length > 0) {
            const functionResponses: Array<{
              id: string;
              name: string;
              response: Record<string, unknown>;
            }> = [];
            const validExpressions: ReadonlySet<MamaMascotState> = new Set([
              'idle',
              'listening',
              'speaking',
              'encouraging',
              'soft_wrap_wave',
            ]);

            for (const fc of fnCalls) {
              const callId = typeof fc.id === 'string' && fc.id ? fc.id : `fc_${Date.now()}`;
              const fnName = typeof fc.name === 'string' ? fc.name : '';
              const args = fc.args ?? {};

              if (fnName === 'highlight_hint_target') {
                const targetId = typeof args.target_id === 'string' ? args.target_id : '';
                if (targetId) {
                  setSelectedChoice(targetId);
                  soundSynth.playTap();
                  appendCaption(`✨ Hint: ${targetId}`);
                }
                functionResponses.push({
                  id: callId,
                  name: fnName,
                  response: { status: 'ok', highlighted: targetId },
                });
              } else if (fnName === 'trigger_mama_expression') {
                const expr =
                  typeof args.expression === 'string'
                    ? (args.expression as MamaMascotState)
                    : 'encouraging';
                if (validExpressions.has(expr)) {
                  onMamaStateChange(expr);
                }
                functionResponses.push({
                  id: callId,
                  name: fnName,
                  response: { status: 'ok', expression: expr },
                });
              } else if (fnName === 'replay_slow_phonics') {
                const cue = typeof args.phonics_cue === 'string' ? args.phonics_cue : '';
                if (cue) {
                  appendCaption(`🔤 Slow Phonics: ${cue}`);
                  soundSynth.playGentleRetry();
                }
                functionResponses.push({
                  id: callId,
                  name: fnName,
                  response: { status: 'ok', replayed: cue },
                });
              } else if (fnName === 'complete_voice_scene') {
                const badge =
                  typeof args.encouragement_badge === 'string'
                    ? args.encouragement_badge
                    : 'star_smile';
                appendCaption(`🌟 Shabash! (${badge})`);
                soundSynth.playSuccess();
                onMamaStateChange('encouraging');
                functionResponses.push({
                  id: callId,
                  name: fnName,
                  response: { status: 'ok', completed: true },
                });
                window.setTimeout(() => {
                  stopAllLiveResources();
                  onComplete();
                }, 750);
              }
            }

            if (
              functionResponses.length > 0 &&
              wsRef.current &&
              wsRef.current.readyState === WebSocket.OPEN
            ) {
              wsRef.current.send(
                JSON.stringify({
                  toolResponse: {
                    functionResponses,
                  },
                }),
              );
            }
          }

          const serverContent = (msg.serverContent ?? msg.server_content) as
            | Record<string, unknown>
            | undefined;
          if (!serverContent) return;

          const outTranscript = (serverContent.outputTranscription ??
            serverContent.output_transcription) as { text?: string } | undefined;
          if (outTranscript?.text) {
            appendCaption(outTranscript.text);
          }

          const modelTurn = (serverContent.modelTurn ?? serverContent.model_turn) as
            | { parts?: Array<Record<string, unknown>> }
            | undefined;
          if (modelTurn?.parts) {
            for (const part of modelTurn.parts) {
              if (typeof part.text === 'string' && part.text.trim()) {
                appendCaption(part.text);
              }
              const inline = (part.inlineData ?? part.inline_data) as
                | { mimeType?: string; mime_type?: string; data?: string }
                | undefined;
              if (inline?.data) {
                const rawBytes = base64ToUint8(inline.data);
                play24kHzPcmChunk(rawBytes);
              }
            }
          }

          if (serverContent.turnComplete || serverContent.turn_complete) {
            onVisemeLevel(0);
            onMamaStateChange('encouraging');
          }
        } catch {
          // Ignore malformed non-JSON frame
        }
      };

      ws.onerror = () => {
        activateOfflineFallback();
      };

      ws.onclose = () => {
        stopAllLiveResources();
      };
    } catch {
      activateOfflineFallback();
    }
  };

  const handleTouchChoiceTap = (choiceRaw: string) => {
    if (disabled) return;
    navigator.vibrate?.(20);
    setSelectedChoice(choiceRaw);
    const vis = describeItemVisual(choiceRaw, themeId);

    const spokenPhrase =
      choiceRaw === 'repeat_with_mama'
        ? scene.mama_prompt
        : `${vis.label}! Shabash, ${child.display_name}!`;

    appendCaption(`${vis.emoji} ${vis.label} (${vis.bilingualHint})`);
    soundSynth.playSuccess();
    onMamaStateChange('encouraging');

    speakBrowserTts(spokenPhrase, () => {
      onMamaStateChange('encouraging');
    });

    window.setTimeout(() => {
      onComplete();
    }, 850);
  };

  const enPrompt = scene.localized_prompts?.['en-IN'] ?? scene.mama_prompt;

  return (
    <div
      data-testid="voice-turn-engine"
      className="w-full flex flex-col items-center gap-4 select-none"
    >
      {/* Giant 80px Radial-Gradient Mic Button (#4ECDC4 -> #44A08D) */}
      <div className="flex flex-col items-center">
        <div className="relative flex items-center justify-center">
          {isMicActive && (
            <motion.span
              aria-hidden="true"
              animate={{ scale: [1, 1.38, 1], opacity: [0.55, 0.08, 0.55] }}
              transition={{ duration: 1.3, repeat: Infinity }}
              className="absolute w-24 h-24 rounded-full bg-teal-400/50 pointer-events-none"
            />
          )}

          <motion.button
            type="button"
            disabled={disabled}
            data-testid="giant-mic-button"
            whileHover={!disabled ? { scale: 1.05 } : undefined}
            whileTap={!disabled ? { scale: 0.93 } : undefined}
            onClick={() => void handleMicPress()}
            aria-label={isMicActive ? 'Stop voice turn' : 'Start voice turn with Mama'}
            className="relative rounded-full text-white shadow-xl flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-300"
            style={{
              width: '80px',
              height: '80px',
              background: isMicActive
                ? 'radial-gradient(circle, #FF6B6B 0%, #E53935 100%)'
                : 'radial-gradient(circle, #4ECDC4 0%, #44A08D 100%)',
            }}
          >
            {isMicActive ? (
              <Square className="w-8 h-8 fill-white" />
            ) : (
              <Mic className="w-9 h-9 stroke-[2.4]" />
            )}
          </motion.button>
        </div>

        <span className="mt-2 text-xs sm:text-sm font-extrabold text-slate-800">
          {isMicActive
            ? 'Listening! Tap Red Button When Done'
            : voiceModeLabel === 'OFFLINE_TTS'
              ? 'Tap Mic to Hear Mama • Or Tap a Strip Below!'
              : 'Tap Giant Mic to Speak with Mama'}
        </span>
      </div>

      {/* Rolling Bilingual Captions Card */}
      <div
        data-testid="voice-bilingual-captions"
        className="w-full max-w-xl rounded-2xl bg-[#FFFDF7] border-2 border-teal-200 px-4 py-3 text-center shadow-2xs"
      >
        <p className="text-sm font-extrabold text-teal-950">{scene.mama_prompt}</p>
        {enPrompt !== scene.mama_prompt && (
          <p className="text-xs font-semibold text-slate-600 mt-0.5">{enPrompt}</p>
        )}
        {rollingCaptions.length > 0 && (
          <div className="mt-2 pt-2 border-t border-teal-100 space-y-1">
            {rollingCaptions.map((cap, idx) => (
              <p key={`${idx}-${cap}`} className="text-xs font-bold text-emerald-800">
                {cap}
              </p>
            ))}
          </div>
        )}
      </div>

      {/* Toku-Style Bilingual Audio Choice Strips (Always accessible & offline-ready!) */}
      <div className="w-full max-w-xl space-y-2.5" data-testid="offline-touch-choices">
        <p className="text-center text-xs font-extrabold uppercase tracking-wide text-slate-500">
          Tap a Bilingual Sound Strip • बोलो या छुओ
        </p>

        {touchChoices.map((choiceId, idx) => {
          const vis = describeItemVisual(choiceId, themeId);
          const palette = TOKU_STRIP_PALETTES[idx % TOKU_STRIP_PALETTES.length];
          const isPicked = selectedChoice === choiceId;

          return (
            <motion.button
              key={choiceId}
              type="button"
              disabled={disabled}
              data-testid={`voice-choice-${choiceId}`}
              whileHover={!disabled ? { scale: 1.015 } : undefined}
              whileTap={!disabled ? { scale: 0.98 } : undefined}
              onClick={() => handleTouchChoiceTap(choiceId)}
              className={`w-full rounded-2xl overflow-hidden shadow-sm flex items-stretch text-left transition cursor-pointer ${
                isPicked ? 'ring-4 ring-emerald-400' : ''
              }`}
              style={{ backgroundColor: palette.bg, color: palette.text }}
            >
              <div
                className="w-15 flex items-center justify-center text-2xl shrink-0"
                style={{ backgroundColor: palette.subBg }}
              >
                {vis.spritePath ? (
                  <img src={vis.spritePath} alt="" className="w-9 h-9 object-contain" />
                ) : (
                  <span>{vis.emoji}</span>
                )}
              </div>

              <div className="flex-1 px-4 py-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-base font-extrabold leading-tight">{vis.label}</p>
                  <p className="text-xs font-semibold opacity-95">{vis.bilingualHint}</p>
                </div>

                <span className="w-9 h-9 rounded-full bg-white/25 flex items-center justify-center shrink-0">
                  <Volume2 className="w-5 h-5 text-white" />
                </span>
              </div>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
};
