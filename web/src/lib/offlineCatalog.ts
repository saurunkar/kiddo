/**
 * Offline-first 540-pack Evergreen Catalog loader & volatile child name hydrator.
 *
 * - Decompresses /catalog/evergreen_v1/packs_540.jsonl.gz in-browser via
 *   DecompressionStream('gzip') with graceful fallback to /v1/evergreen/packs/{age}/{day}.
 * - Hydrates {{CHILD_NAME}} strictly in volatile memory (never mutates cached templates
 *   and never writes child PII to Web Storage or console logs).
 * - Provides 3 cheerful Indian Offline Preview sibling profiles in volatile memory
 *   making ZERO backend API calls.
 */

import {
  ALL_MODULES,
  type AgeYears,
  type ChildProfile,
  type DailyPack,
  type EvergreenCatalogManifest,
} from '../types/contracts';

const CHILD_NAME_PLACEHOLDER = '{{CHILD_NAME}}';
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/g;

let cachedManifest: EvergreenCatalogManifest | null = null;
let cachedPackIndex: Map<string, DailyPack> | null = null;
let loadingPackIndexPromise: Promise<Map<string, DailyPack>> | null = null;

function packKey(ageYears: AgeYears, dayIndex: number): string {
  return `${ageYears}:${dayIndex}`;
}

function normalizeDayIndex(dayIndex: number): number {
  const safe = Number.isFinite(dayIndex) ? Math.max(1, Math.round(dayIndex)) : 1;
  return ((safe - 1) % 180) + 1;
}

function sanitizeChildName(rawName: string): string {
  const cleaned = rawName.replace(CONTROL_CHARS_RE, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 64) : 'friend';
}

function replaceChildToken(template: string, safeName: string, maxLen = 500): string {
  return template.split(CHILD_NAME_PLACEHOLDER).join(safeName).slice(0, maxLen);
}

async function decompressGzipJsonl(response: Response): Promise<Map<string, DailyPack>> {
  if (!response.body) {
    throw new Error('Response body unavailable for streaming decompression');
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is not supported in this runtime');
  }

  const decompressedStream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const text = await new Response(decompressedStream).text();
  const map = new Map<string, DailyPack>();

  for (const rawLine of text.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const parsed = JSON.parse(trimmed) as DailyPack;
    if (parsed.age_years && parsed.day_index) {
      map.set(packKey(parsed.age_years, parsed.day_index), parsed);
    }
  }
  return map;
}

async function ensureLocalPackIndex(): Promise<Map<string, DailyPack>> {
  if (cachedPackIndex) {
    return cachedPackIndex;
  }
  if (loadingPackIndexPromise) {
    return loadingPackIndexPromise;
  }

  loadingPackIndexPromise = (async () => {
    try {
      const response = await fetch('/catalog/evergreen_v1/packs_540.jsonl.gz', {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error(`Catalog archive HTTP ${response.status}`);
      }
      const index = await decompressGzipJsonl(response);
      if (index.size > 0) {
        cachedPackIndex = index;
        return index;
      }
      throw new Error('Catalog archive produced zero packs');
    } finally {
      loadingPackIndexPromise = null;
    }
  })();

  return loadingPackIndexPromise;
}

function buildEmergencyOfflinePack(ageYears: AgeYears, dayIndex: number): DailyPack {
  const packId = `evergreen_v1_age${ageYears}_d${String(dayIndex).padStart(3, '0')}`;
  return {
    pack_id: packId,
    date_ist: '2026-01-01',
    day_index: dayIndex,
    age_years: ageYears,
    source_tier: 'evergreen',
    theme_id: 'mandi_fruits',
    cap_minutes: 15,
    modules_used: ['phonics_echo', 'number_grab', 'sort_classify'],
    parent_agent_verdict: 'APPROVED',
    scenes: [
      {
        scene_id: `${packId}_s1`,
        module: 'phonics_echo',
        interaction: 'voice_turn',
        mama_prompt: 'Hello {{CHILD_NAME}}! Say mango with Mama.',
        mama_prompt_template: 'Hello {{CHILD_NAME}}! Say mango with Mama.',
        localized_prompts: {
          'en-IN': 'Hello {{CHILD_NAME}}! Say mango with Mama.',
          'mr-IN': 'नमस्कार {{CHILD_NAME}}! आंबा असे म्हणूया.',
          'hi-IN': 'नमस्ते {{CHILD_NAME}}! म से आम बोलें।',
          'ta-IN': 'வணக்கம் {{CHILD_NAME}}! மாம்பழம் என்று சொல்வோமா?',
          'te-IN': 'నమస్కారం {{CHILD_NAME}}! మామిడి అని చెబుదామా?',
          minglish: 'Namaskar {{CHILD_NAME}}! Chala mango mhanuya!',
          hinglish: 'Namaste {{CHILD_NAME}}! Saath mein mango bolein!',
          tanglish: 'Vanakkam {{CHILD_NAME}}! Vaa mango sollalam!',
          tinglish: 'Namaskaram {{CHILD_NAME}}! Ra mango chebudam!',
        },
        assets: ['sprite_mango', 'anim_mama_speaking_lipsync'],
        max_sec: 60,
        wrap_safe: true,
        interaction_spec: {
          kind: 'voice_turn',
          prompt_key: 'mandi_fruits.phonics_echo',
          expected_cues: ['mango', 'm'],
          language_register: 'en-IN',
          max_turns: 2,
          offline_touch_choices: ['mango', 'banana', 'repeat_with_mama'],
        },
      },
      {
        scene_id: `${packId}_s2`,
        module: 'number_grab',
        interaction: 'tap',
        mama_prompt: 'Wonderful {{CHILD_NAME}}! Tap three sweet mangoes.',
        mama_prompt_template: 'Wonderful {{CHILD_NAME}}! Tap three sweet mangoes.',
        localized_prompts: {
          'en-IN': 'Wonderful {{CHILD_NAME}}! Tap three sweet mangoes.',
          'mr-IN': 'शाब्बास {{CHILD_NAME}}! तीन आंबे मोजूया.',
          'hi-IN': 'शाबाश {{CHILD_NAME}}! तीन मीठे आम गिनें।',
          'ta-IN': 'அருமை {{CHILD_NAME}}! மூன்று மாம்பழங்கள் தொடுவோம்.',
          'te-IN': 'శభాష్ {{CHILD_NAME}}! మూడు మామిడిపండ్లు తాకుదాం.',
          minglish: 'Chhan {{CHILD_NAME}}! Teen mangoes tap karuya!',
          hinglish: 'Shabash {{CHILD_NAME}}! Teen mangoes tap karo!',
          tanglish: 'Semma {{CHILD_NAME}}! Moonu mangoes tap pannu!',
          tinglish: 'Super {{CHILD_NAME}}! Moodu mangoes tap cheyi!',
        },
        assets: ['sprite_mango', 'anim_mama_encouraging'],
        max_sec: 60,
        wrap_safe: true,
        interaction_spec: {
          kind: 'tap',
          target_ids: ['mangoes_1', 'mangoes_2', 'mangoes_3'],
          correct_target_ids: ['mangoes_1', 'mangoes_2', 'mangoes_3'],
          gentle_retry_cue: 'Tap each golden mango.',
        },
      },
      {
        scene_id: `${packId}_s3`,
        module: 'sort_classify',
        interaction: 'sort',
        mama_prompt: 'Sort yellow and green fruits, {{CHILD_NAME}}.',
        mama_prompt_template: 'Sort yellow and green fruits, {{CHILD_NAME}}.',
        localized_prompts: {
          'en-IN': 'Sort yellow and green fruits, {{CHILD_NAME}}.',
          'mr-IN': '{{CHILD_NAME}}, पिवळी आणि हिरवी फळे वेगळी करूया.',
          'hi-IN': '{{CHILD_NAME}}, पीले और हरे फल छाँटें।',
          'ta-IN': '{{CHILD_NAME}}, மஞ்சள் பச்சை பழங்களை பிரிப்போம்.',
          'te-IN': '{{CHILD_NAME}}, పసుపు ఆకుపచ్చ పండ్లు వేరుచేద్దాం.',
          minglish: '{{CHILD_NAME}}, pivli aani hirvi fruits sort karuya!',
          hinglish: '{{CHILD_NAME}}, yellow aur green fruits sort karo!',
          tanglish: '{{CHILD_NAME}}, yellow matrum green fruits sort pannu!',
          tinglish: '{{CHILD_NAME}}, yellow mariyu green fruits sort cheyi!',
        },
        assets: ['sprite_mango', 'anim_mama_soft_wrap_wave'],
        max_sec: 65,
        wrap_safe: true,
        interaction_spec: {
          kind: 'sort',
          buckets: ['yellow', 'green'],
          item_bucket_map: {
            mango: 'yellow',
            banana: 'yellow',
            guava: 'green',
            grapes: 'green',
          },
          gentle_retry_cue: 'Match the fruit color.',
        },
      },
    ],
  };
}

export const offlineCatalog = {
  resetCacheForTest(): void {
    cachedManifest = null;
    cachedPackIndex = null;
    loadingPackIndexPromise = null;
  },

  async loadManifest(): Promise<EvergreenCatalogManifest> {
    if (cachedManifest) {
      return cachedManifest;
    }
    try {
      const staticRes = await fetch('/catalog/evergreen_v1/manifest.json', {
        credentials: 'same-origin',
      });
      if (staticRes.ok) {
        cachedManifest = (await staticRes.json()) as EvergreenCatalogManifest;
        return cachedManifest;
      }
    } catch {
      // Fall through to API endpoint when static bundle is unreachable.
    }

    const apiRes = await fetch('/v1/evergreen/manifest', {
      credentials: 'same-origin',
    });
    if (!apiRes.ok) {
      throw new Error(`Unable to load evergreen manifest (HTTP ${apiRes.status})`);
    }
    cachedManifest = (await apiRes.json()) as EvergreenCatalogManifest;
    return cachedManifest;
  },

  async getPack(ageYears: 4 | 5 | 6, dayIndex: number): Promise<DailyPack> {
    const normalizedDay = normalizeDayIndex(dayIndex);
    try {
      const index = await ensureLocalPackIndex();
      const found = index.get(packKey(ageYears, normalizedDay));
      if (found) {
        return structuredClone(found);
      }
    } catch {
      // Graceful fallback to /v1/evergreen/packs/{age}/{day} below.
    }

    try {
      const fallbackRes = await fetch(
        `/v1/evergreen/packs/${ageYears}/${normalizedDay}`,
        { credentials: 'same-origin' }
      );
      if (fallbackRes.ok) {
        return (await fallbackRes.json()) as DailyPack;
      }
    } catch {
      // Offline emergency fallback so child play never breaks.
    }

    return buildEmergencyOfflinePack(ageYears, normalizedDay);
  },

  hydratePackInMemory(pack: DailyPack, child: ChildProfile): DailyPack {
    const safeName = sanitizeChildName(child.display_name);
    const primaryLang = child.preferred_languages[0] ?? 'en-IN';
    const cloned = structuredClone(pack);

    cloned.cap_minutes = child.cap_minutes || cloned.cap_minutes;
    cloned.scenes = cloned.scenes.map((scene) => {
      const localized: Record<string, string> = {};
      for (const [langKey, templateText] of Object.entries(scene.localized_prompts ?? {})) {
        localized[langKey] = replaceChildToken(templateText, safeName, 500);
      }

      const chosenPrompt =
        localized[primaryLang] ??
        localized['en-IN'] ??
        (scene.mama_prompt_template
          ? replaceChildToken(scene.mama_prompt_template, safeName, 500)
          : replaceChildToken(scene.mama_prompt, safeName, 500));

      const hydratedVideo =
        scene.video_cue && scene.video_cue.captions_text
          ? {
              ...scene.video_cue,
              captions_text: replaceChildToken(scene.video_cue.captions_text, safeName, 300),
            }
          : scene.video_cue;

      return {
        ...scene,
        localized_prompts: localized,
        mama_prompt: chosenPrompt,
        video_cue: hydratedVideo,
      };
    });

    return cloned;
  },

  /**
   * Returns 3 cheerful Indian sibling profiles strictly in volatile JS memory
   * making ZERO backend API calls.
   */
  getPreviewChildren(): ChildProfile[] {
    return [
      {
        child_id: 'preview-aarav-4',
        family_id: 'preview-local-family',
        display_name: 'Aarav',
        age_years: 4,
        avatar_id: 'sprite_mango',
        preferred_languages: ['hinglish', 'hi-IN', 'en-IN'],
        cap_minutes: 15,
        enabled_modules: [...ALL_MODULES],
        curriculum_day_index: 1,
      },
      {
        child_id: 'preview-ananya-5',
        family_id: 'preview-local-family',
        display_name: 'Ananya',
        age_years: 5,
        avatar_id: 'sprite_lotus',
        preferred_languages: ['mr-IN', 'minglish', 'en-IN'],
        cap_minutes: 15,
        enabled_modules: [...ALL_MODULES],
        curriculum_day_index: 8,
      },
      {
        child_id: 'preview-karthik-6',
        family_id: 'preview-local-family',
        display_name: 'Karthik',
        age_years: 6,
        avatar_id: 'sprite_train',
        preferred_languages: ['tanglish', 'ta-IN', 'en-IN'],
        cap_minutes: 20,
        enabled_modules: [...ALL_MODULES],
        curriculum_day_index: 15,
      },
    ];
  },
};
