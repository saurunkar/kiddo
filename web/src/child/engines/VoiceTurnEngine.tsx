import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Mic, Square, Volume2 } from 'lucide-react';
import type {
  AgeYears,
  ChildProfile,
  LanguageTag,
  PackScene,
  VoiceTurnSpec,
} from '../../types/contracts';
import { apiClient } from '../../lib/apiClient';
import { soundSynth } from '../../lib/soundSynth';
import { voicePlayer } from '../../lib/voicePlayer';
import {
  describeItemVisual,
  LANGUAGE_META,
  type ChildMistakeReaction,
} from '../curriculumMeta';
import { HandHintOverlay } from '../HandHintOverlay';
import type { MamaMascotState } from '../MamaMascot';

export interface VoiceTurnEngineProps {
  child: ChildProfile;
  scene: PackScene;
  themeId?: string | null;
  ageYears?: AgeYears;
  languageTag?: LanguageTag;
  isOfflinePreview: boolean;
  disabled?: boolean;
  onMamaStateChange: (state: MamaMascotState) => void;
  onVisemeLevel: (level: number) => void;
  onChildReaction?: (reaction: ChildMistakeReaction) => void;
  onGentleRetry?: (cue: string) => void;
  onComplete: () => void;
}

interface BrowserSpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognitionInstance;

const TOKU_STRIP_PALETTES = [
  { bg: '#EF9235', text: '#FFFFFF', subBg: '#D97B1E' },
  { bg: '#499903', text: '#FFFFFF', subBg: '#3A7B02' },
  { bg: '#7D40A2', text: '#FFFFFF', subBg: '#643085' },
  { bg: '#47A5CB', text: '#FFFFFF', subBg: '#3489AC' },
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
  ageYears = 5,
  languageTag,
  isOfflinePreview,
  disabled = false,
  onMamaStateChange,
  onVisemeLevel,
  onComplete,
}) => {
  const primaryLang: LanguageTag = languageTag ?? child.preferred_languages?.[0] ?? 'en-IN';
  const langMeta = LANGUAGE_META[primaryLang] ?? LANGUAGE_META['en-IN'];
  const isAge4 = ageYears === 4;

  const spec: VoiceTurnSpec = useMemo(() => {
    if (scene.interaction_spec && scene.interaction_spec.kind === 'voice_turn') {
      return scene.interaction_spec;
    }
    return {
      kind: 'voice_turn',
      prompt_key: `${scene.scene_id}.voice`,
      expected_cues: ['mango', 'namaste'],
      language_register: primaryLang,
      max_turns: 2,
      offline_touch_choices: ['mango', 'yes', 'repeat_with_mama'],
    };
  }, [scene.interaction_spec, scene.scene_id, primaryLang]);

  const touchChoices = useMemo(() => {
    if (spec.offline_touch_choices && spec.offline_touch_choices.length > 0) {
      return spec.offline_touch_choices;
    }
    if (spec.expected_cues && spec.expected_cues.length > 0) {
      return [...spec.expected_cues, 'repeat_with_mama'];
    }
    return ['namaste', 'repeat_with_mama'];
  }, [spec.offline_touch_choices, spec.expected_cues]);

  const primaryPracticeChoiceId = useMemo(
    () =>
      touchChoices.find((c) => c !== 'repeat_with_mama') ??
      spec.expected_cues?.[0] ??
      'mango',
    [touchChoices, spec.expected_cues],
  );

  const [isMicActive, setIsMicActive] = useState(false);
  const [micBounceLevel, setMicBounceLevel] = useState(0);
  const [rollingCaptions, setRollingCaptions] = useState<string[]>([]);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [practicePulseChoice, setPracticePulseChoice] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognitionInstance | null>(null);
  const localRmsIntervalRef = useRef<number | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const turnTimeoutRef = useRef<number | null>(null);
  const completedGuardRef = useRef<boolean>(false);

  const stopAllLiveResources = useCallback(() => {
    if (turnTimeoutRef.current !== null) {
      window.clearTimeout(turnTimeoutRef.current);
      turnTimeoutRef.current = null;
    }

    if (localRmsIntervalRef.current !== null) {
      window.clearInterval(localRmsIntervalRef.current);
      localRmsIntervalRef.current = null;
    }

    if (speechRecRef.current) {
      try {
        speechRecRef.current.onresult = null;
        speechRecRef.current.onend = null;
        speechRecRef.current.onerror = null;
        speechRecRef.current.abort();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }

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

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    const sid = activeSessionIdRef.current;
    activeSessionIdRef.current = null;
    if (sid) {
      void apiClient
        .revokeLiveVoiceToken({ session_id: sid, child_id: child.child_id })
        .catch(() => undefined);
    }

    setIsMicActive(false);
    setMicBounceLevel(0);
    onVisemeLevel(0);
  }, [child.child_id, onVisemeLevel]);

  useEffect(() => {
    setRollingCaptions([]);
    setSelectedChoice(null);
    setPracticePulseChoice(null);
    setCompleted(false);
    completedGuardRef.current = false;
    return () => {
      stopAllLiveResources();
      if (outputAudioCtxRef.current) {
        void outputAudioCtxRef.current.close().catch(() => undefined);
        outputAudioCtxRef.current = null;
      }
    };
  }, [scene.scene_id, stopAllLiveResources]);

  const finishKidVoiceSuccess = useCallback(() => {
    if (completedGuardRef.current) return;
    completedGuardRef.current = true;
    setCompleted(true);
    stopAllLiveResources();
    soundSynth.playMagicSparkle();
    onMamaStateChange('encouraging');
    onComplete();
  }, [onComplete, onMamaStateChange, stopAllLiveResources]);

  const appendCaption = useCallback((line: string) => {
    const clean = line.trim();
    if (!clean) return;
    setRollingCaptions((prev) => [...prev.slice(-2), clean]);
  }, []);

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

  /**
   * Real local / Offline-Preview Kid Microphone Interaction (up to 3.3s):
   * Uses SpeechRecognition + optional getUserMedia RMS energy bounce ring
   * (immediately stopping all MediaStreamTracks on finish/unmount!), with a
   * graceful 3.0s interactive listening window when mic hardware is unavailable.
   */
  const startLocalKidListeningTurn = useCallback(async () => {
    stopAllLiveResources();
    voicePlayer.stop();
    setPracticePulseChoice(null);
    setIsMicActive(true);
    onMamaStateChange('listening');

    const startedAt = Date.now();

    // 1. Browser SpeechRecognition if supported
    const g = window as unknown as {
      SpeechRecognition?: BrowserSpeechRecognitionCtor;
      webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
    };
    const RecCtor = g.SpeechRecognition ?? g.webkitSpeechRecognition;
    if (RecCtor) {
      try {
        const rec = new RecCtor();
        rec.lang = langMeta.bcp47;
        rec.continuous = false;
        rec.interimResults = true;
        rec.onresult = (ev) => {
          const first = ev.results?.[0]?.[0]?.transcript?.trim();
          if (first) {
            appendCaption(first);
            const elapsed = Date.now() - startedAt;
            const waitMore = Math.max(150, 750 - elapsed);
            window.setTimeout(() => {
              finishKidVoiceSuccess();
            }, waitMore);
          }
        };
        rec.start();
        speechRecRef.current = rec;
      } catch {
        speechRecRef.current = null;
      }
    }

    // 2. Optional active-only getUserMedia RMS bounce ring (tracks stopped immediately on end)
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        if (completedGuardRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const inCtx = new AudioCtx();
          inputAudioCtxRef.current = inCtx;
          const src = inCtx.createMediaStreamSource(stream);
          const analyser = inCtx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          let vocalFrames = 0;

          localRmsIntervalRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(buf);
            let sumSq = 0;
            for (let i = 0; i < buf.length; i++) {
              const norm = (buf[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / buf.length);
            setMicBounceLevel(Math.min(1, rms * 4.5));

            if (rms > 0.045 && Date.now() - startedAt > 550) {
              vocalFrames += 1;
              if (vocalFrames >= 4) {
                finishKidVoiceSuccess();
              }
            }
          }, 85);
        }
      } catch {
        // Headless Chrome or mic permission blocked — animated 3.0s listening window runs cleanly!
      }
    }

    // 3. Bounded 3.1s kid listening window
    turnTimeoutRef.current = window.setTimeout(() => {
      finishKidVoiceSuccess();
    }, 3100);
  }, [appendCaption, finishKidVoiceSuccess, langMeta.bcp47, onMamaStateChange, stopAllLiveResources]);

  const handleMicPress = async () => {
    if (disabled || completed) return;
    navigator.vibrate?.(20);

    if (isMicActive) {
      finishKidVoiceSuccess();
      return;
    }

    voicePlayer.stop();
    soundSynth.playTap();
    const online = typeof navigator !== 'undefined' ? navigator.onLine : false;

    if (isOfflinePreview || !online) {
      await startLocalKidListeningTurn();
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
      if (tokenRes.mode !== 'LIVE_4_CONSTRAINED' || !authToken || !tokenRes.ws_url) {
        if (tokenRes.session_id) {
          void apiClient
            .revokeLiveVoiceToken({
              session_id: tokenRes.session_id,
              child_id: child.child_id,
            })
            .catch(() => undefined);
        }
        await startLocalKidListeningTurn();
        return;
      }

      activeSessionIdRef.current = tokenRes.session_id ?? null;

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

      setPracticePulseChoice(null);
      setIsMicActive(true);
      onMamaStateChange('listening');

      turnTimeoutRef.current = window.setTimeout(() => {
        finishKidVoiceSuccess();
      }, 18000);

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
                  setPracticePulseChoice(targetId);
                  soundSynth.playTap();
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
                  soundSynth.playGentleRetry();
                }
                functionResponses.push({
                  id: callId,
                  name: fnName,
                  response: { status: 'ok', replayed: cue },
                });
              } else if (fnName === 'complete_voice_scene') {
                appendCaption(`🌟 ${langMeta.praiseWord}!`);
                functionResponses.push({
                  id: callId,
                  name: fnName,
                  response: { status: 'ok', completed: true },
                });
                finishKidVoiceSuccess();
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
        void startLocalKidListeningTurn();
      };

      ws.onclose = () => {
        if (!completedGuardRef.current) {
          stopAllLiveResources();
        }
      };
    } catch {
      await startLocalKidListeningTurn();
    }
  };

  const handleTouchChoiceTap = async (choiceRaw: string) => {
    if (disabled || completed) return;
    navigator.vibrate?.(20);

    // CRITICAL FIX: repeat_with_mama NEVER completes the scene!
    // It models the target word slowly and pulses the Mic + target card so the child can try!
    if (choiceRaw === 'repeat_with_mama') {
      stopAllLiveResources();
      soundSynth.playTap();
      const targetVis = describeItemVisual(primaryPracticeChoiceId, themeId, primaryLang);
      setPracticePulseChoice(primaryPracticeChoiceId);
      await voicePlayer.speak({
        text: `${targetVis.spokenWord}!`,
        languageTag: primaryLang,
        priority: 'prompt',
        interrupt: true,
        onStateChange: (st) => onMamaStateChange(st),
        onVisemeLevel: (lvl) => onVisemeLevel(lvl),
      });
      return;
    }

    stopAllLiveResources();
    setSelectedChoice(choiceRaw);
    setPracticePulseChoice(null);
    completedGuardRef.current = true;
    setCompleted(true);

    const vis = describeItemVisual(choiceRaw, themeId, primaryLang);
    soundSynth.playCountNote(2);

    const speakDone = voicePlayer.speak({
      text: vis.spokenWord,
      languageTag: primaryLang,
      priority: 'word',
      interrupt: true,
      onStateChange: (st) => onMamaStateChange(st),
      onVisemeLevel: (lvl) => onVisemeLevel(lvl),
    });

    await Promise.race([
      speakDone,
      new Promise<void>((resolve) => window.setTimeout(resolve, 900)),
    ]);
    onComplete();
  };

  return (
    <div
      data-testid="voice-turn-engine"
      data-mic-listening={isMicActive ? 'true' : 'false'}
      className="relative w-full flex flex-col items-center gap-4 select-none"
    >
      <HandHintOverlay mode="voice" sceneKey={scene.scene_id} />

      {/* Giant 80px Radial-Gradient Mic Button (#4ECDC4 -> #44A08D) */}
      <div className="relative flex items-center justify-center">
        {(isMicActive || practicePulseChoice !== null) && (
          <motion.span
            aria-hidden="true"
            animate={{
              scale: isMicActive ? [1, 1.38 + micBounceLevel * 0.25, 1] : [1, 1.22, 1],
              opacity: [0.6, 0.12, 0.6],
            }}
            transition={{ duration: isMicActive ? 0.9 : 1.4, repeat: Infinity }}
            className="absolute w-24 h-24 rounded-full bg-teal-400/55 pointer-events-none"
          />
        )}

        <motion.button
          type="button"
          disabled={disabled}
          data-testid="giant-mic-button"
          whileHover={!disabled ? { scale: 1.05 } : undefined}
          whileTap={!disabled ? { scale: 0.93 } : undefined}
          onClick={() => void handleMicPress()}
          aria-label={isMicActive ? 'Stop' : 'Speak'}
          className={`relative rounded-full text-white shadow-xl flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-300 ${
            practicePulseChoice !== null && !isMicActive ? 'ring-4 ring-amber-400' : ''
          }`}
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

      {/* Live Rolling Captions (Age 5-6 only when live speech arrives) */}
      {!isAge4 && rollingCaptions.length > 0 && (
        <div
          data-testid="voice-bilingual-captions"
          className="w-full max-w-md rounded-2xl bg-[#FFFDF7] border-2 border-teal-200 px-4 py-2.5 text-center shadow-2xs space-y-1"
        >
          {rollingCaptions.map((cap, idx) => (
            <p key={`${idx}-${cap}`} className="text-sm font-extrabold text-emerald-900">
              {cap}
            </p>
          ))}
        </div>
      )}

      {/* Toku-Style Sound Choice Strips */}
      <div
        className={`w-full max-w-xl ${
          isAge4 ? 'grid grid-cols-3 gap-3.5' : 'space-y-2.5'
        }`}
        data-testid="offline-touch-choices"
      >
        {touchChoices.map((choiceId, idx) => {
          const vis = describeItemVisual(choiceId, themeId, primaryLang);
          const palette = TOKU_STRIP_PALETTES[idx % TOKU_STRIP_PALETTES.length];
          const isPicked = selectedChoice === choiceId;
          const isPracticePulsed = practicePulseChoice === choiceId && !isPicked;

          if (isAge4) {
            return (
              <motion.button
                key={choiceId}
                type="button"
                disabled={disabled}
                aria-label={vis.spokenWord}
                data-testid={`voice-choice-${choiceId}`}
                data-spotlight={isPracticePulsed ? 'true' : undefined}
                animate={isPracticePulsed ? { scale: [1, 1.06, 1] } : { scale: 1 }}
                transition={
                  isPracticePulsed
                    ? { duration: 1.0, repeat: Infinity, ease: 'easeInOut' }
                    : undefined
                }
                whileHover={!disabled ? { scale: 1.04 } : undefined}
                whileTap={!disabled ? { scale: 0.95 } : undefined}
                onClick={() => void handleTouchChoiceTap(choiceId)}
                className={`min-h-[118px] rounded-3xl p-3 shadow-md flex flex-col items-center justify-between transition cursor-pointer ${
                  isPicked
                    ? 'ring-4 ring-emerald-400'
                    : isPracticePulsed
                      ? 'ring-4 ring-amber-400 shadow-xl'
                      : ''
                }`}
                style={{ backgroundColor: palette.bg, color: palette.text }}
              >
                <div className="my-auto">
                  {vis.spritePath ? (
                    <img src={vis.spritePath} alt="" className="w-15 h-15 object-contain" />
                  ) : (
                    <span className="text-5xl" aria-hidden="true">
                      {vis.emoji}
                    </span>
                  )}
                </div>
                <span className="w-8 h-8 rounded-full bg-white/25 flex items-center justify-center">
                  <Volume2 className="w-4 h-4 text-white" />
                </span>
              </motion.button>
            );
          }

          return (
            <motion.button
              key={choiceId}
              type="button"
              disabled={disabled}
              aria-label={vis.spokenWord}
              data-testid={`voice-choice-${choiceId}`}
              data-spotlight={isPracticePulsed ? 'true' : undefined}
              animate={isPracticePulsed ? { scale: [1, 1.025, 1] } : { scale: 1 }}
              transition={
                isPracticePulsed
                  ? { duration: 1.0, repeat: Infinity, ease: 'easeInOut' }
                  : undefined
              }
              whileHover={!disabled ? { scale: 1.015 } : undefined}
              whileTap={!disabled ? { scale: 0.98 } : undefined}
              onClick={() => void handleTouchChoiceTap(choiceId)}
              className={`w-full rounded-2xl overflow-hidden shadow-sm flex items-stretch text-left transition cursor-pointer ${
                isPicked
                  ? 'ring-4 ring-emerald-400'
                  : isPracticePulsed
                    ? 'ring-4 ring-amber-400 shadow-xl'
                    : ''
              }`}
              style={{ backgroundColor: palette.bg, color: palette.text }}
            >
              <div
                className="w-16 flex items-center justify-center text-3xl shrink-0"
                style={{ backgroundColor: palette.subBg }}
              >
                {vis.spritePath ? (
                  <img src={vis.spritePath} alt="" className="w-10 h-10 object-contain" />
                ) : (
                  <span aria-hidden="true">{vis.emoji}</span>
                )}
              </div>

              <div className="flex-1 px-4 py-3.5 flex items-center justify-between gap-2">
                <span className="text-lg font-extrabold leading-tight">{vis.label}</span>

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
