import type { ChildProfile, LanguageTag, ModuleId } from '../types/contracts';

export interface LanguageOption {
  tag: LanguageTag;
  label: string;
  nativeBadge: string;
  regionHint: string;
}

export const ALL_LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { tag: 'en-IN', label: 'English (India)', nativeBadge: 'English', regionHint: 'Indian English' },
  { tag: 'hi-IN', label: 'Hindi', nativeBadge: 'हिन्दी', regionHint: 'Devanagari' },
  { tag: 'mr-IN', label: 'Marathi', nativeBadge: 'मराठी', regionHint: 'Maharashtra' },
  { tag: 'ta-IN', label: 'Tamil', nativeBadge: 'தமிழ்', regionHint: 'Tamil Nadu' },
  { tag: 'te-IN', label: 'Telugu', nativeBadge: 'తెలుగు', regionHint: 'Telangana & AP' },
  { tag: 'hinglish', label: 'Hinglish', nativeBadge: 'Hi + En', regionHint: 'Hindi-English Mix' },
  { tag: 'tinglish', label: 'Tinglish', nativeBadge: 'Te + En', regionHint: 'Telugu-English Mix' },
  { tag: 'tanglish', label: 'Tanglish', nativeBadge: 'Ta + En', regionHint: 'Tamil-English Mix' },
  { tag: 'minglish', label: 'Minglish', nativeBadge: 'Mr + En', regionHint: 'Marathi-English Mix' },
];

export interface ModuleOption {
  id: ModuleId;
  title: string;
  shortDesc: string;
  accentHex: string;
}

export const ALL_MODULE_OPTIONS: readonly ModuleOption[] = [
  {
    id: 'phonics_echo',
    title: 'Phonics Echo',
    shortDesc: 'Playful Indian vowel & consonant sound echoes',
    accentHex: '#43A047',
  },
  {
    id: 'number_grab',
    title: 'Number Grab',
    shortDesc: 'Tactile counting, subitizing & mango math',
    accentHex: '#FB8C00',
  },
  {
    id: 'sort_classify',
    title: 'Sort & Classify',
    shortDesc: 'Shape, colour & nature basket grouping',
    accentHex: '#1E88E5',
  },
  {
    id: 'cause_effect',
    title: 'Cause & Effect',
    shortDesc: 'Gentle everyday curiosity & motion lab',
    accentHex: '#00897B',
  },
  {
    id: 'story_sequence',
    title: 'Story Sequence',
    shortDesc: '3-panel warm Indian family story order',
    accentHex: '#8E24AA',
  },
  {
    id: 'pattern_mat',
    title: 'Pattern Mat',
    shortDesc: 'Tabla rhythm & rangoli visual sequences',
    accentHex: '#F4511E',
  },
  {
    id: 'habits_emotion',
    title: 'Habits & Emotion',
    shortDesc: 'Kindness, calm breathing & daily habits',
    accentHex: '#EC407A',
  },
  {
    id: 'book_scavenger',
    title: 'Book Scavenger',
    shortDesc: 'Concepts derived safely from family books',
    accentHex: '#3949AB',
  },
];

export const ALL_MODULE_IDS: ModuleId[] = ALL_MODULE_OPTIONS.map((m) => m.id);

export interface AvatarOption {
  id: string;
  label: string;
  spritePath: string;
  bgTint: string;
}

export const AVATAR_OPTIONS: readonly AvatarOption[] = [
  { id: 'avatar_mango', label: 'Sunny Mango', spritePath: '/catalog/evergreen_v1/sprites/mango.svg', bgTint: '#FFF8E1' },
  { id: 'avatar_lotus', label: 'Pink Lotus', spritePath: '/catalog/evergreen_v1/sprites/lotus.svg', bgTint: '#FCE4EC' },
  { id: 'avatar_star', label: 'Twinkle Star', spritePath: '/catalog/evergreen_v1/sprites/star.svg', bgTint: '#FFFDE7' },
  { id: 'avatar_rainbow', label: 'Monsoon Rainbow', spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg', bgTint: '#E3F2FD' },
  { id: 'avatar_tabla', label: 'Rhythm Tabla', spritePath: '/catalog/evergreen_v1/sprites/tabla.svg', bgTint: '#FFF3E0' },
  { id: 'avatar_auto_rickshaw', label: 'Little Auto', spritePath: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg', bgTint: '#E8F5E9' },
  { id: 'avatar_sprout', label: 'Garden Sprout', spritePath: '/catalog/evergreen_v1/sprites/sprout.svg', bgTint: '#F1F8E9' },
  { id: 'avatar_train', label: 'Chuk-Chuk Train', spritePath: '/catalog/evergreen_v1/sprites/train.svg', bgTint: '#E0F7FA' },
  { id: 'avatar_clay_pot', label: 'Clay Matka', spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg', bgTint: '#FBE9E7' },
  { id: 'avatar_ball', label: 'Bouncy Ball', spritePath: '/catalog/evergreen_v1/sprites/ball.svg', bgTint: '#EDE7F6' },
];

export function resolveAvatarSprite(avatarId?: string): AvatarOption {
  if (!avatarId) return AVATAR_OPTIONS[0];
  const base = avatarId
    .toLowerCase()
    .replace(/^avatar_/, '')
    .replace(/^sprite_/, '')
    .replace(/\.svg$/, '');
  const canonical = `avatar_${base}`;
  return (
    AVATAR_OPTIONS.find((opt) => opt.id === canonical || opt.id === avatarId) ??
    AVATAR_OPTIONS[0]
  );
}

export const WEEKLY_CURRICULUM_THEMES: readonly string[] = [
  'Mandi Fruits',
  'Monsoon & Puddles',
  'Trains & Autos',
  'Kitchen & Spices',
  'Rangoli & Shapes',
  'Jungle & Farm Animals',
  'Festivals of Light',
  'Night Sky & Moon',
  'Rivers & Boats',
  'Musical Instruments',
  'Community Helpers',
  'Garden & Seeds',
  'Healthy Habits',
  'Colors of India',
  'Counting Coins & Beads',
  'Weather Seasons',
  'Birds & Trees',
  'Toy Workshop',
  'Family & Sharing',
  'Shapes Around Home',
  'Water Float & Sink',
  'Shadows & Light',
  'Market Basket',
  'Morning & Bedtime Routines',
  'Storytelling Puppets',
  'Earth & Nature Care',
];

export function getCurriculumThemeForDay(dayIndex: number): string {
  const safeDay = Math.max(1, Math.min(180, Math.round(dayIndex || 1)));
  const weekIdx = Math.min(WEEKLY_CURRICULUM_THEMES.length - 1, Math.floor((safeDay - 1) / 7));
  return WEEKLY_CURRICULUM_THEMES[weekIdx];
}

export const PLAN_TIER_DAILY_LIMITS: Record<
  'FREE' | 'STANDARD' | 'PREMIUM',
  {
    liveVoiceSec: number;
    bookUploads: number;
    maxPdfPages: number;
    customPacks: number;
  }
> = {
  FREE: { liveVoiceSec: 180, bookUploads: 1, maxPdfPages: 30, customPacks: 1 },
  STANDARD: { liveVoiceSec: 600, bookUploads: 3, maxPdfPages: 30, customPacks: 3 },
  PREMIUM: { liveVoiceSec: 1800, bookUploads: 5, maxPdfPages: 30, customPacks: 10 },
};

export function createVolatilePreviewChildren(): ChildProfile[] {
  return [
    {
      child_id: 'preview-aarav-4',
      family_id: 'offline-preview-family',
      display_name: 'Aarav',
      age_years: 4,
      avatar_id: 'avatar_mango',
      preferred_languages: ['hinglish', 'en-IN'],
      cap_minutes: 15,
      enabled_modules: [...ALL_MODULE_IDS],
      curriculum_day_index: 1,
    },
    {
      child_id: 'preview-ananya-5',
      family_id: 'offline-preview-family',
      display_name: 'Ananya',
      age_years: 5,
      avatar_id: 'avatar_lotus',
      preferred_languages: ['mr-IN', 'minglish', 'en-IN'],
      cap_minutes: 15,
      enabled_modules: [...ALL_MODULE_IDS],
      curriculum_day_index: 8,
    },
    {
      child_id: 'preview-karthik-6',
      family_id: 'offline-preview-family',
      display_name: 'Karthik',
      age_years: 6,
      avatar_id: 'avatar_train',
      preferred_languages: ['ta-IN', 'tanglish', 'en-IN'],
      cap_minutes: 20,
      enabled_modules: [...ALL_MODULE_IDS],
      curriculum_day_index: 15,
    },
  ];
}
