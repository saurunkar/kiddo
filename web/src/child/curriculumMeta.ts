import type { LanguageTag, ModuleId } from '../types/contracts';

export type NineLangMap = Record<LanguageTag, string>;

export interface MamaRegionalStyle {
  regionKey: string;
  mamaName: string;
  sariColor: string;
  palluColor: string;
  borderAccent: string;
  haloBg: string;
  bindiStyle: 'chandrakor' | 'round' | 'kungumam' | 'bottu' | 'tiny';
  bindiColor: string;
  hairFlower: 'mogra' | 'marigold' | 'jasmine' | 'kanakambaram' | 'lotus' | 'rose';
  jewelry: 'nath' | 'jhumka' | 'studs';
}

export const MAMA_REGIONAL_STYLE: Record<LanguageTag, MamaRegionalStyle> = {
  'mr-IN': {
    regionKey: 'mr_paithani',
    mamaName: 'मामा',
    sariColor: '#7B1FA2',
    palluColor: '#2E7D32',
    borderAccent: '#FFD54F',
    haloBg: '#F3E5F5',
    bindiStyle: 'chandrakor',
    bindiColor: '#C62828',
    hairFlower: 'mogra',
    jewelry: 'nath',
  },
  minglish: {
    regionKey: 'minglish_festive',
    mamaName: 'Mama',
    sariColor: '#D81B60',
    palluColor: '#FFB300',
    borderAccent: '#FFE082',
    haloBg: '#FCE4EC',
    bindiStyle: 'chandrakor',
    bindiColor: '#AD1457',
    hairFlower: 'rose',
    jewelry: 'studs',
  },
  'hi-IN': {
    regionKey: 'hi_banarasi',
    mamaName: 'मामा',
    sariColor: '#E65100',
    palluColor: '#C62828',
    borderAccent: '#FFD54F',
    haloBg: '#FFF3E0',
    bindiStyle: 'round',
    bindiColor: '#B71C1C',
    hairFlower: 'marigold',
    jewelry: 'jhumka',
  },
  hinglish: {
    regionKey: 'hinglish_pastel',
    mamaName: 'Mama',
    sariColor: '#00897B',
    palluColor: '#FF8A65',
    borderAccent: '#ECEFF1',
    haloBg: '#E0F2F1',
    bindiStyle: 'tiny',
    bindiColor: '#00695C',
    hairFlower: 'lotus',
    jewelry: 'jhumka',
  },
  'ta-IN': {
    regionKey: 'ta_kanchipuram',
    mamaName: 'மாமா',
    sariColor: '#1B5E20',
    palluColor: '#AD1457',
    borderAccent: '#FFCA28',
    haloBg: '#E8F5E9',
    bindiStyle: 'kungumam',
    bindiColor: '#C62828',
    hairFlower: 'jasmine',
    jewelry: 'jhumka',
  },
  tanglish: {
    regionKey: 'tanglish_breezy',
    mamaName: 'Mama',
    sariColor: '#0277BD',
    palluColor: '#F57C00',
    borderAccent: '#FFE082',
    haloBg: '#E1F5FE',
    bindiStyle: 'kungumam',
    bindiColor: '#880E4F',
    hairFlower: 'jasmine',
    jewelry: 'studs',
  },
  'te-IN': {
    regionKey: 'te_pochampally',
    mamaName: 'మామా',
    sariColor: '#C2185B',
    palluColor: '#1565C0',
    borderAccent: '#FFD54F',
    haloBg: '#FCE4EC',
    bindiStyle: 'bottu',
    bindiColor: '#880E4F',
    hairFlower: 'kanakambaram',
    jewelry: 'jhumka',
  },
  tinglish: {
    regionKey: 'tinglish_kalamkari',
    mamaName: 'Mama',
    sariColor: '#6A1B9A',
    palluColor: '#00ACC1',
    borderAccent: '#CFD8DC',
    haloBg: '#EDE7F6',
    bindiStyle: 'bottu',
    bindiColor: '#4A148C',
    hairFlower: 'kanakambaram',
    jewelry: 'studs',
  },
  'en-IN': {
    regionKey: 'en_handloom',
    mamaName: 'Mama',
    sariColor: '#283593',
    palluColor: '#26A69A',
    borderAccent: '#E0E0E0',
    haloBg: '#E8EAF6',
    bindiStyle: 'tiny',
    bindiColor: '#880E4F',
    hairFlower: 'lotus',
    jewelry: 'studs',
  },
};

export interface LanguageMeta {
  tag: LanguageTag;
  pillLabel: string;
  mamaName: string;
  bcp47: string;
  greetingPrefix: string;
  praiseWord: string;
  seeYouTomorrow: string;
  parentsWord: string;
  playWord: string;
  clearWord: string;
  pillBg: string;
  pillText: string;
  pillBorder: string;
}

export const LANGUAGE_META: Record<LanguageTag, LanguageMeta> = {
  'mr-IN': {
    tag: 'mr-IN',
    pillLabel: 'मराठी',
    mamaName: 'मामा',
    bcp47: 'mr-IN',
    greetingPrefix: 'अरे वा',
    praiseWord: 'शाब्बास',
    seeYouTomorrow: 'उद्या भेटूया!',
    parentsWord: 'पालक',
    playWord: 'खेळा',
    clearWord: 'पुसा',
    pillBg: '#FCE4EC',
    pillText: '#880E4F',
    pillBorder: '#F48FB1',
  },
  minglish: {
    tag: 'minglish',
    pillLabel: 'Minglish',
    mamaName: 'Mama',
    bcp47: 'mr-IN',
    greetingPrefix: 'Hey',
    praiseWord: 'Chhan',
    seeYouTomorrow: 'Udya bhetuya!',
    parentsWord: 'Parents',
    playWord: 'Play',
    clearWord: 'Clear',
    pillBg: '#FBE9E7',
    pillText: '#BF360C',
    pillBorder: '#FFAB91',
  },
  'hi-IN': {
    tag: 'hi-IN',
    pillLabel: 'हिन्दी',
    mamaName: 'मामा',
    bcp47: 'hi-IN',
    greetingPrefix: 'अरे वाह',
    praiseWord: 'शाबाश',
    seeYouTomorrow: 'कल मिलेंगे!',
    parentsWord: 'अभिभावक',
    playWord: 'खेलें',
    clearWord: 'मिटाएं',
    pillBg: '#FFF8E1',
    pillText: '#E65100',
    pillBorder: '#FFE082',
  },
  hinglish: {
    tag: 'hinglish',
    pillLabel: 'Hinglish',
    mamaName: 'Mama',
    bcp47: 'hi-IN',
    greetingPrefix: 'Hey',
    praiseWord: 'Shabash',
    seeYouTomorrow: 'Kal milte hain!',
    parentsWord: 'Parents',
    playWord: 'Play',
    clearWord: 'Clear',
    pillBg: '#FFF3E0',
    pillText: '#BF360C',
    pillBorder: '#FFCC80',
  },
  'ta-IN': {
    tag: 'ta-IN',
    pillLabel: 'தமிழ்',
    mamaName: 'மாமா',
    bcp47: 'ta-IN',
    greetingPrefix: 'வா',
    praiseWord: 'அருமை',
    seeYouTomorrow: 'நாளை சந்திப்போம்!',
    parentsWord: 'பெற்றோர்',
    playWord: 'விளையாடு',
    clearWord: 'அழி',
    pillBg: '#E8F5E9',
    pillText: '#1B5E20',
    pillBorder: '#A5D6A7',
  },
  tanglish: {
    tag: 'tanglish',
    pillLabel: 'Tanglish',
    mamaName: 'Mama',
    bcp47: 'ta-IN',
    greetingPrefix: 'Vaa',
    praiseWord: 'Semma',
    seeYouTomorrow: 'Naalai sandhippom!',
    parentsWord: 'Parents',
    playWord: 'Play',
    clearWord: 'Clear',
    pillBg: '#F3E5F5',
    pillText: '#4A148C',
    pillBorder: '#CE93D8',
  },
  'te-IN': {
    tag: 'te-IN',
    pillLabel: 'తెలుగు',
    mamaName: 'మామా',
    bcp47: 'te-IN',
    greetingPrefix: 'రా',
    praiseWord: 'శభాష్',
    seeYouTomorrow: 'రేపు కలుద్దాం!',
    parentsWord: 'పెద్దలు',
    playWord: 'ఆడుదాం',
    clearWord: 'తుడుచు',
    pillBg: '#E3F2FD',
    pillText: '#0D47A1',
    pillBorder: '#90CAF9',
  },
  tinglish: {
    tag: 'tinglish',
    pillLabel: 'Tinglish',
    mamaName: 'Mama',
    bcp47: 'te-IN',
    greetingPrefix: 'Raa',
    praiseWord: 'Super',
    seeYouTomorrow: 'Repu kaluddam!',
    parentsWord: 'Parents',
    playWord: 'Play',
    clearWord: 'Clear',
    pillBg: '#E0F7FA',
    pillText: '#006064',
    pillBorder: '#80DEEA',
  },
  'en-IN': {
    tag: 'en-IN',
    pillLabel: 'English',
    mamaName: 'Mama',
    bcp47: 'en-IN',
    greetingPrefix: 'Yay',
    praiseWord: 'Wonderful',
    seeYouTomorrow: 'See you tomorrow!',
    parentsWord: 'Parents',
    playWord: 'Play',
    clearWord: 'Clear',
    pillBg: '#E8EAF6',
    pillText: '#1A237E',
    pillBorder: '#9FA8DA',
  },
};

export function formatNumeralsForLang(num: number | string, lang: LanguageTag): string {
  const str = String(num);
  if (lang === 'mr-IN' || lang === 'hi-IN') {
    const devDigits = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
    return str.replace(/\d/g, (d) => devDigits[Number(d)] ?? d);
  }
  return str;
}

export function formatGlyphForLang(glyph: string, lang: LanguageTag): string {
  const upper = glyph.trim().toUpperCase();
  if (!/^[A-Z0-9]$/.test(upper)) return glyph;
  if (/^\d$/.test(upper)) {
    return formatNumeralsForLang(upper, lang);
  }
  if (lang === 'mr-IN' || lang === 'hi-IN') {
    const map: Record<string, string> = {
      A: 'अ', B: 'ब', C: 'क', D: 'द', E: 'ए', F: 'फ', G: 'ग', H: 'ह', I: 'इ',
      J: 'ज', K: 'क', L: 'ल', M: 'म', N: 'न', O: 'ओ', P: 'प', Q: 'क', R: 'र',
      S: 'स', T: 'त', U: 'उ', V: 'व', W: 'व', X: 'क्ष', Y: 'य', Z: 'झ',
    };
    return map[upper] ?? 'अ';
  }
  if (lang === 'ta-IN') {
    const map: Record<string, string> = {
      A: 'அ', B: 'ப', C: 'க', D: 'த', E: 'எ', F: 'ப', G: 'க', H: 'ஹ', I: 'இ',
      J: 'ஜ', K: 'க', L: 'ல', M: 'ம', N: 'ந', O: 'ஒ', P: 'ப', Q: 'க', R: 'ர',
      S: 'ச', T: 'த', U: 'உ', V: 'வ', W: 'வ', X: 'க', Y: 'ய', Z: 'ழ',
    };
    return map[upper] ?? 'அ';
  }
  if (lang === 'te-IN') {
    const map: Record<string, string> = {
      A: 'అ', B: 'బ', C: 'క', D: 'ద', E: 'ఎ', F: 'ఫ', G: 'గ', H: 'హ', I: 'ఇ',
      J: 'జ', K: 'క', L: 'ల', M: 'మ', N: 'న', O: 'ఒ', P: 'ప', Q: 'క', R: 'ర',
      S: 'స', T: 'త', U: 'ఉ', V: 'వ', W: 'వ', X: 'క్ష', Y: 'య', Z: 'జ',
    };
    return map[upper] ?? 'అ';
  }
  return glyph;
}

export interface ModuleBadgeMeta {
  id: ModuleId;
  emoji: string;
  bgColor: string;
  ringColor: string;
  textColor: string;
  spritePath: string;
  labels: NineLangMap;
}

export const ALL_MODULE_META: readonly ModuleBadgeMeta[] = [
  {
    id: 'phonics_echo',
    emoji: '🗣️',
    bgColor: '#FFEBEE',
    ringColor: '#EF5350',
    textColor: '#B71C1C',
    spritePath: '/catalog/evergreen_v1/sprites/tabla.svg',
    labels: {
      'mr-IN': 'आवाज',
      minglish: 'Awaaz',
      'hi-IN': 'ध्वनि',
      hinglish: 'Sound',
      'ta-IN': 'ஒலி',
      tanglish: 'Oli',
      'te-IN': 'ధ్వని',
      tinglish: 'Sound',
      'en-IN': 'Sounds',
    },
  },
  {
    id: 'number_grab',
    emoji: '🔢',
    bgColor: '#FFF8E1',
    ringColor: '#FFA726',
    textColor: '#E65100',
    spritePath: '/catalog/evergreen_v1/sprites/mango.svg',
    labels: {
      'mr-IN': 'मोजणी',
      minglish: 'Mojani',
      'hi-IN': 'गिनती',
      hinglish: 'Numbers',
      'ta-IN': 'எண்கள்',
      tanglish: 'Numbers',
      'te-IN': 'అంకెలు',
      tinglish: 'Numbers',
      'en-IN': 'Numbers',
    },
  },
  {
    id: 'sort_classify',
    emoji: '🧺',
    bgColor: '#E8F5E9',
    ringColor: '#66BB6A',
    textColor: '#1B5E20',
    spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg',
    labels: {
      'mr-IN': 'वर्गीकरण',
      minglish: 'Sort',
      'hi-IN': 'छांटना',
      hinglish: 'Sort',
      'ta-IN': 'பிரி',
      tanglish: 'Sort',
      'te-IN': 'వేరుచేయి',
      tinglish: 'Sort',
      'en-IN': 'Sorting',
    },
  },
  {
    id: 'cause_effect',
    emoji: '✨',
    bgColor: '#E0F7FA',
    ringColor: '#26C6DA',
    textColor: '#006064',
    spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg',
    labels: {
      'mr-IN': 'जादू',
      minglish: 'Jaadu',
      'hi-IN': 'प्रयोग',
      hinglish: 'Wonder',
      'ta-IN': 'அதிசயம்',
      tanglish: 'Wonder',
      'te-IN': 'మ్యాజిక్',
      tinglish: 'Wonder',
      'en-IN': 'Wonder',
    },
  },
  {
    id: 'story_sequence',
    emoji: '📖',
    bgColor: '#F3E5F5',
    ringColor: '#AB47BC',
    textColor: '#4A148C',
    spritePath: '/catalog/evergreen_v1/sprites/train.svg',
    labels: {
      'mr-IN': 'गोष्ट',
      minglish: 'Goshta',
      'hi-IN': 'कहानी',
      hinglish: 'Story',
      'ta-IN': 'கதை',
      tanglish: 'Kadhai',
      'te-IN': 'కథ',
      tinglish: 'Katha',
      'en-IN': 'Stories',
    },
  },
  {
    id: 'pattern_mat',
    emoji: '🌸',
    bgColor: '#FCE4EC',
    ringColor: '#EC407A',
    textColor: '#880E4F',
    spritePath: '/catalog/evergreen_v1/sprites/lotus.svg',
    labels: {
      'mr-IN': 'रांगोळी',
      minglish: 'Rangoli',
      'hi-IN': 'पैटर्न',
      hinglish: 'Pattern',
      'ta-IN': 'கோலம்',
      tanglish: 'Kolam',
      'te-IN': 'ముగ్గు',
      tinglish: 'Muggu',
      'en-IN': 'Patterns',
    },
  },
  {
    id: 'habits_emotion',
    emoji: '💛',
    bgColor: '#FFFDE7',
    ringColor: '#FBC02D',
    textColor: '#F57F17',
    spritePath: '/catalog/evergreen_v1/sprites/star.svg',
    labels: {
      'mr-IN': 'सवय',
      minglish: 'Savay',
      'hi-IN': 'आदत',
      hinglish: 'Habits',
      'ta-IN': 'பழக்கம்',
      tanglish: 'Habits',
      'te-IN': 'అలవాటు',
      tinglish: 'Habits',
      'en-IN': 'Habits',
    },
  },
  {
    id: 'book_scavenger',
    emoji: '🔍',
    bgColor: '#E3F2FD',
    ringColor: '#42A5F5',
    textColor: '#0D47A1',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    labels: {
      'mr-IN': 'शोध',
      minglish: 'Shodh',
      'hi-IN': 'खोज',
      hinglish: 'Find',
      'ta-IN': 'தேடு',
      tanglish: 'Thedu',
      'te-IN': 'వెతుకు',
      tinglish: 'Find',
      'en-IN': 'Search',
    },
  },
] as const;

export const MODULE_META_BY_ID: Record<ModuleId, ModuleBadgeMeta> = Object.fromEntries(
  ALL_MODULE_META.map((m) => [m.id, m]),
) as Record<ModuleId, ModuleBadgeMeta>;

const KNOWN_SPRITES: Record<string, string> = {
  auto_rickshaw: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg',
  auto: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg',
  ball: '/catalog/evergreen_v1/sprites/ball.svg',
  clay_pot: '/catalog/evergreen_v1/sprites/clay_pot.svg',
  pot: '/catalog/evergreen_v1/sprites/clay_pot.svg',
  lotus: '/catalog/evergreen_v1/sprites/lotus.svg',
  mango: '/catalog/evergreen_v1/sprites/mango.svg',
  rainbow: '/catalog/evergreen_v1/sprites/rainbow.svg',
  sprout: '/catalog/evergreen_v1/sprites/sprout.svg',
  star: '/catalog/evergreen_v1/sprites/star.svg',
  tabla: '/catalog/evergreen_v1/sprites/tabla.svg',
  train: '/catalog/evergreen_v1/sprites/train.svg',
};

const SPRITE_LIST = Object.values(KNOWN_SPRITES);

export function resolveAvatarSprite(avatarId?: string, fallbackIndex = 0): string {
  if (!avatarId) {
    return SPRITE_LIST[fallbackIndex % SPRITE_LIST.length];
  }
  const normalized = avatarId
    .toLowerCase()
    .replace(/^avatar_/, '')
    .replace(/^sprite_/, '')
    .replace(/\.svg$/, '');
  if (KNOWN_SPRITES[normalized]) {
    return KNOWN_SPRITES[normalized];
  }
  for (const [key, url] of Object.entries(KNOWN_SPRITES)) {
    if (normalized.includes(key)) {
      return url;
    }
  }
  return SPRITE_LIST[fallbackIndex % SPRITE_LIST.length];
}

export interface IndianWeeklyTheme {
  weekNumber: number;
  themeId: string;
  medallionEmoji: string;
  spritePath: string;
  accentBg: string;
  accentBorder: string;
  accentColor: string;
  startDay: number;
  endDay: number;
  titles: NineLangMap;
}

function makeLangMap(
  mr: string,
  ming: string,
  hi: string,
  hing: string,
  ta: string,
  tang: string,
  te: string,
  ting: string,
  en: string,
): NineLangMap {
  return {
    'mr-IN': mr,
    minglish: ming,
    'hi-IN': hi,
    hinglish: hing,
    'ta-IN': ta,
    tanglish: tang,
    'te-IN': te,
    tinglish: ting,
    'en-IN': en,
  };
}

export const INDIAN_WEEKLY_THEMES: readonly IndianWeeklyTheme[] = [
  {
    weekNumber: 1,
    themeId: 'mandi_fruits',
    medallionEmoji: '🥭',
    spritePath: '/catalog/evergreen_v1/sprites/mango.svg',
    accentBg: '#FFF8E1',
    accentBorder: '#FFB300',
    accentColor: '#E65100',
    startDay: 1,
    endDay: 7,
    titles: makeLangMap('गोड फळे', 'God Phale', 'मीठे फल', 'Meethe Fruits', 'இனிப்பு பழம்', 'Sweet Pazham', 'తీపి పండ్లు', 'Sweet Pandlu', 'Fresh Fruits'),
  },
  {
    weekNumber: 2,
    themeId: 'monsoon_puddles',
    medallionEmoji: '🌈',
    spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg',
    accentBg: '#E3F2FD',
    accentBorder: '#42A5F5',
    accentColor: '#0D47A1',
    startDay: 8,
    endDay: 14,
    titles: makeLangMap('रिमझिम पाऊस', 'Rimjhim Paus', 'रिमझिम बारिश', 'Monsoon Rain', 'மழை துளி', 'Mazhai Rain', 'వాన చినుకు', 'Vaana Drops', 'Rainy Puddles'),
  },
  {
    weekNumber: 3,
    themeId: 'trains_autos',
    medallionEmoji: '🛺',
    spritePath: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#66BB6A',
    accentColor: '#1B5E20',
    startDay: 15,
    endDay: 21,
    titles: makeLangMap('आगगाडी रिक्षा', 'Train Rickshaw', 'रेल और ऑटो', 'Trains Autos', 'ரயில் ஆட்டோ', 'Train Auto', 'రైలు ఆటో', 'Train Auto', 'Trains Autos'),
  },
  {
    weekNumber: 4,
    themeId: 'kitchen_spices',
    medallionEmoji: '🏺',
    spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg',
    accentBg: '#FFF3E0',
    accentBorder: '#FFA726',
    accentColor: '#BF360C',
    startDay: 22,
    endDay: 28,
    titles: makeLangMap('आपले स्वयंपाकघर', 'Aapla Kitchen', 'हमारी रसोई', 'Cozy Kitchen', 'சமையல் அறை', 'Cozy Samayal', 'వంట గది', 'Cozy Vanta', 'Cozy Kitchen'),
  },
  {
    weekNumber: 5,
    themeId: 'rangoli_shapes',
    medallionEmoji: '🪷',
    spritePath: '/catalog/evergreen_v1/sprites/lotus.svg',
    accentBg: '#FCE4EC',
    accentBorder: '#EC407A',
    accentColor: '#880E4F',
    startDay: 29,
    endDay: 35,
    titles: makeLangMap('सुंदर रांगोळी', 'Sundar Rangoli', 'रंगोली आकार', 'Rangoli Shapes', 'வண்ண கோலம்', 'Kolam Shapes', 'రంగుల ముగ్గు', 'Muggu Shapes', 'Bright Shapes'),
  },
  {
    weekNumber: 6,
    themeId: 'jungle_farm_animals',
    medallionEmoji: '🐘',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#43A047',
    accentColor: '#1B5E20',
    startDay: 36,
    endDay: 42,
    titles: makeLangMap('प्राणी मित्र', 'Prani Friends', 'पशु मित्र', 'Animal Friends', 'விலங்கு நண்பர்', 'Animal Friends', 'జంతు మిత్రులు', 'Animal Friends', 'Animal Friends'),
  },
  {
    weekNumber: 7,
    themeId: 'festivals_of_light',
    medallionEmoji: '🪔',
    spritePath: '/catalog/evergreen_v1/sprites/star.svg',
    accentBg: '#FFFDE7',
    accentBorder: '#FBC02D',
    accentColor: '#E65100',
    startDay: 43,
    endDay: 49,
    titles: makeLangMap('प्रकाशाचा सण', 'Diya Festival', 'दीप उत्सव', 'Diya Lights', 'தீப திருநாள்', 'Deepam Lights', 'దీపాల పండుగ', 'Deepam Lights', 'Bright Lanterns'),
  },
  {
    weekNumber: 8,
    themeId: 'night_sky_moon',
    medallionEmoji: '🌙',
    spritePath: '/catalog/evergreen_v1/sprites/star.svg',
    accentBg: '#E8EAF6',
    accentBorder: '#7986CB',
    accentColor: '#1A237E',
    startDay: 50,
    endDay: 56,
    titles: makeLangMap('चांदोबा चांदण्या', 'Chandoba Stars', 'चंदा तारे', 'Chanda Stars', 'நிலா விண்மீன்', 'Nila Stars', 'చందమామ చుక్కలు', 'Chandamama Stars', 'Moon Stars'),
  },
  {
    weekNumber: 9,
    themeId: 'rivers_boats',
    medallionEmoji: '⛵',
    spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg',
    accentBg: '#E0F7FA',
    accentBorder: '#26C6DA',
    accentColor: '#006064',
    startDay: 57,
    endDay: 63,
    titles: makeLangMap('नदी होडी', 'Nadi Boat', 'नदी नाव', 'River Boats', 'ஆறு படகு', 'Aaru Boat', 'నది పడవ', 'Nadi Boat', 'River Boats'),
  },
  {
    weekNumber: 10,
    themeId: 'musical_instruments',
    medallionEmoji: '🥁',
    spritePath: '/catalog/evergreen_v1/sprites/tabla.svg',
    accentBg: '#FFF3E0',
    accentBorder: '#FB8C00',
    accentColor: '#BF360C',
    startDay: 64,
    endDay: 70,
    titles: makeLangMap('तबला बासरी', 'Tabla Bansuri', 'तबला बांसुरी', 'Music Beats', 'மத்தளம் புல்லாங்குழல்', 'Music Thalams', 'తబలా వేణువు', 'Music Beats', 'Happy Music'),
  },
  {
    weekNumber: 11,
    themeId: 'community_helpers',
    medallionEmoji: '🤝',
    spritePath: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#66BB6A',
    accentColor: '#1B5E20',
    startDay: 71,
    endDay: 77,
    titles: makeLangMap('आपले मदतनीस', 'Kind Helpers', 'हमारे मददगार', 'Kind Helpers', 'நல்ல உதவியாளர்', 'Kind Helpers', 'మన సహాయకులు', 'Kind Helpers', 'Kind Helpers'),
  },
  {
    weekNumber: 12,
    themeId: 'garden_seeds',
    medallionEmoji: '🌱',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    accentBg: '#F1F8E9',
    accentBorder: '#7CB342',
    accentColor: '#33691E',
    startDay: 78,
    endDay: 84,
    titles: makeLangMap('हिरवी बाग', 'Hirvi Baag', 'हरी बगिया', 'Green Garden', 'பசுமை தோட்டம்', 'Pasumai Garden', 'పచ్చని తోట', 'Pachhani Garden', 'Green Garden'),
  },
  {
    weekNumber: 13,
    themeId: 'healthy_habits',
    medallionEmoji: '🪥',
    spritePath: '/catalog/evergreen_v1/sprites/ball.svg',
    accentBg: '#E3F2FD',
    accentBorder: '#29B6F6',
    accentColor: '#01579B',
    startDay: 85,
    endDay: 91,
    titles: makeLangMap('चांगल्या सवयी', 'Chhan Savayi', 'अच्छी आदतें', 'Good Habits', 'நல்ல பழக்கம்', 'Nalla Habits', 'మంచి అలవాట్లు', 'Manchi Habits', 'Healthy Habits'),
  },
  {
    weekNumber: 14,
    themeId: 'colors_of_india',
    medallionEmoji: '🦚',
    spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg',
    accentBg: '#FCE4EC',
    accentBorder: '#F06292',
    accentColor: '#880E4F',
    startDay: 92,
    endDay: 98,
    titles: makeLangMap('इंद्रधनुषी रंग', 'Sundar Rang', 'प्यारे रंग', 'Bright Colors', 'அழகிய நிறங்கள்', 'Azhagu Colors', 'అందమైన రంగులు', 'Bright Rangulu', 'Bright Colors'),
  },
  {
    weekNumber: 15,
    themeId: 'counting_coins_beads',
    medallionEmoji: '📿',
    spritePath: '/catalog/evergreen_v1/sprites/ball.svg',
    accentBg: '#FFF8E1',
    accentBorder: '#FFCA28',
    accentColor: '#E65100',
    startDay: 99,
    endDay: 105,
    titles: makeLangMap('रंगीत मणी', 'Rangit Mani', 'रंगीन मोती', 'Beads Count', 'வண்ண மணிகள்', 'Mani Beads', 'రంగుల పూసలు', 'Poosalu Beads', 'Colorful Beads'),
  },
  {
    weekNumber: 16,
    themeId: 'weather_seasons',
    medallionEmoji: '☀️',
    spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg',
    accentBg: '#E0F7FA',
    accentBorder: '#4DD0E1',
    accentColor: '#006064',
    startDay: 106,
    endDay: 112,
    titles: makeLangMap('ऊन वारा', 'Sun Breeze', 'धूप हवा', 'Sunny Breeze', 'வெயில் காற்று', 'Veyil Breeze', 'ఎండ గాలి', 'Enda Breeze', 'Sunny Weather'),
  },
  {
    weekNumber: 17,
    themeId: 'birds_trees',
    medallionEmoji: '🐦',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#66BB6A',
    accentColor: '#1B5E20',
    startDay: 113,
    endDay: 119,
    titles: makeLangMap('पक्षी झाडे', 'Pakshi Zhaade', 'पंछी पेड़', 'Birds Trees', 'பறவை மரம்', 'Paravai Trees', 'పక్షులు చెట్లు', 'Birds Chettu', 'Birds Trees'),
  },
  {
    weekNumber: 18,
    themeId: 'toy_workshop',
    medallionEmoji: '🚂',
    spritePath: '/catalog/evergreen_v1/sprites/train.svg',
    accentBg: '#F3E5F5',
    accentBorder: '#BA68C8',
    accentColor: '#4A148C',
    startDay: 120,
    endDay: 126,
    titles: makeLangMap('खेळणी घर', 'Khelni Ghar', 'खिलौना घर', 'Toy Box', 'பொம்மை வீடு', 'Bommai Toys', 'బొమ్మల ఇల్లు', 'Bommala Toys', 'Playful Toys'),
  },
  {
    weekNumber: 19,
    themeId: 'family_sharing',
    medallionEmoji: '💛',
    spritePath: '/catalog/evergreen_v1/sprites/lotus.svg',
    accentBg: '#FCE4EC',
    accentBorder: '#EC407A',
    accentColor: '#880E4F',
    startDay: 127,
    endDay: 133,
    titles: makeLangMap('आपले कुटुंब', 'Sweet Kutumb', 'प्यारा परिवार', 'Cozy Family', 'அன்பு குடும்பம்', 'Anbu Family', 'మన కుటుంబం', 'Sweet Kutumbam', 'Loving Family'),
  },
  {
    weekNumber: 20,
    themeId: 'shapes_around_home',
    medallionEmoji: '⚽',
    spritePath: '/catalog/evergreen_v1/sprites/ball.svg',
    accentBg: '#FFF3E0',
    accentBorder: '#FFA726',
    accentColor: '#E65100',
    startDay: 134,
    endDay: 140,
    titles: makeLangMap('घरचे आकार', 'Home Aakar', 'घर के आकार', 'Home Shapes', 'வீட்டு வடிவம்', 'Veedu Shapes', 'ఇంటి ఆకారాలు', 'Inti Shapes', 'Home Shapes'),
  },
  {
    weekNumber: 21,
    themeId: 'water_float_sink',
    medallionEmoji: '💧',
    spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg',
    accentBg: '#E3F2FD',
    accentBorder: '#42A5F5',
    accentColor: '#0D47A1',
    startDay: 141,
    endDay: 147,
    titles: makeLangMap('पाणी खेळ', 'Paani Play', 'पानी खेल', 'Water Play', 'தண்ணீர் விளையாட்டு', 'Thanni Play', 'నీటి ఆట', 'Neellu Play', 'Water Play'),
  },
  {
    weekNumber: 22,
    themeId: 'shadows_light',
    medallionEmoji: '🌟',
    spritePath: '/catalog/evergreen_v1/sprites/star.svg',
    accentBg: '#FFFDE7',
    accentBorder: '#FDD835',
    accentColor: '#F57F17',
    startDay: 148,
    endDay: 154,
    titles: makeLangMap('प्रकाश सावली', 'Light Savali', 'धूप छाया', 'Light Shadow', 'ஒளி நிழல்', 'Oli Shadow', 'వెలుగు నీడ', 'Velugu Shadow', 'Light Shadows'),
  },
  {
    weekNumber: 23,
    themeId: 'market_basket',
    medallionEmoji: '🧺',
    spritePath: '/catalog/evergreen_v1/sprites/mango.svg',
    accentBg: '#F1F8E9',
    accentBorder: '#8BC34A',
    accentColor: '#33691E',
    startDay: 155,
    endDay: 161,
    titles: makeLangMap('भाजी मंडई', 'Bhaji Basket', 'सब्ज़ी टोकरी', 'Sabzi Basket', 'காய்கறி கூடை', 'Kaaikari Basket', 'కూరగాయల బుట్ట', 'Veggie Butta', 'Market Basket'),
  },
  {
    weekNumber: 24,
    themeId: 'morning_bedtime_routines',
    medallionEmoji: '🌅',
    spritePath: '/catalog/evergreen_v1/sprites/lotus.svg',
    accentBg: '#EDE7F6',
    accentBorder: '#9575CD',
    accentColor: '#311B92',
    startDay: 162,
    endDay: 168,
    titles: makeLangMap('सकाळ संध्याकाळ', 'Sakal Ratra', 'सुबह शाम', 'Day Night', 'காலை மாலை', 'Kaalai Maalai', 'ఉదయం రాత్రి', 'Udayam Ratri', 'Daily Rhythm'),
  },
  {
    weekNumber: 25,
    themeId: 'storytelling_puppets',
    medallionEmoji: '🎭',
    spritePath: '/catalog/evergreen_v1/sprites/tabla.svg',
    accentBg: '#FFF3E0',
    accentBorder: '#FF8A65',
    accentColor: '#BF360C',
    startDay: 169,
    endDay: 175,
    titles: makeLangMap('बाहुल्यांची गोष्ट', 'Bahuli Story', 'कठपुतली खेल', 'Puppet Story', 'பொம்மை கதை', 'Bommai Story', 'బొమ్మల కథ', 'Bommala Story', 'Puppet Tales'),
  },
  {
    weekNumber: 26,
    themeId: 'earth_nature_care',
    medallionEmoji: '🌍',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#4CAF50',
    accentColor: '#1B5E20',
    startDay: 176,
    endDay: 180,
    titles: makeLangMap('हिरवी वसुंधरा', 'Hirvi Dharti', 'हरी धरती', 'Green Earth', 'பசுமை பூமி', 'Pasumai Earth', 'పచ్చని భూమి', 'Green Bhoomi', 'Green Earth'),
  },
] as const;

export const THEME_BY_ID: Record<string, IndianWeeklyTheme> = Object.fromEntries(
  INDIAN_WEEKLY_THEMES.map((t) => [t.themeId, t]),
);

export function getThemeForDay(dayIndex: number): IndianWeeklyTheme {
  const clamped = Math.max(1, Math.min(180, dayIndex));
  const weekIdx = Math.min(25, Math.floor((clamped - 1) / 7));
  return INDIAN_WEEKLY_THEMES[weekIdx];
}

interface ObjectLexiconEntry {
  emoji: string;
  spritePath?: string;
  words: NineLangMap;
}

const OBJECT_LEXICON: Record<string, ObjectLexiconEntry> = {
  mango: { emoji: '🥭', spritePath: '/catalog/evergreen_v1/sprites/mango.svg', words: makeLangMap('आंबा', 'Aamba', 'आम', 'Aam', 'மாம்பழம்', 'Mambazham', 'మామిడి', 'Mamidi', 'Mango') },
  mangoes: { emoji: '🥭', spritePath: '/catalog/evergreen_v1/sprites/mango.svg', words: makeLangMap('आंबा', 'Aamba', 'आम', 'Mango', 'மாம்பழம்', 'Mango', 'మామిడి', 'Mango', 'Mango') },
  banana: { emoji: '🍌', words: makeLangMap('केळे', 'Kele', 'केला', 'Kela', 'வாழைப்பழம்', 'Vazhaipazham', 'అరటి', 'Arati', 'Banana') },
  chikoo: { emoji: '🤎', words: makeLangMap('चिकू', 'Chikoo', 'चीकू', 'Chikoo', 'சப்போட்டா', 'Sapota', 'సపోటా', 'Sapota', 'Chikoo') },
  guava: { emoji: '🍐', words: makeLangMap('पेरू', 'Peru', 'अमरूद', 'Amrood', 'கொய்யா', 'Koyya', 'జామ', 'Jaama', 'Guava') },
  papaya: { emoji: '🧡', words: makeLangMap('पपई', 'Papai', 'पपीता', 'Papita', 'பப்பாளி', 'Pappali', 'బొప్పాయి', 'Boppayi', 'Papaya') },
  grapes: { emoji: '🍇', words: makeLangMap('द्राक्षे', 'Drakshe', 'अंगूर', 'Angoor', 'திராட்சை', 'Thiratchai', 'ద్రాక్ష', 'Draksha', 'Grapes') },
  apple: { emoji: '🍎', words: makeLangMap('सफरचंद', 'Safarchand', 'सेब', 'Apple', 'ஆப்பிள்', 'Apple', 'ఆపిల్', 'Apple', 'Apple') },
  orange: { emoji: '🍊', words: makeLangMap('संत्रे', 'Santre', 'संतरा', 'Santra', 'ஆரஞ்சு', 'Orange', 'నారింజ', 'Narinja', 'Orange') },
  tomato: { emoji: '🍅', words: makeLangMap('टोमॅटो', 'Tomato', 'टमाटर', 'Tamatar', 'தக்காளி', 'Thakkali', 'టమాటా', 'Tamata', 'Tomato') },
  tomatoes: { emoji: '🍅', words: makeLangMap('टोमॅटो', 'Tomato', 'टमाटर', 'Tomato', 'தக்காளி', 'Thakkali', 'టమాటా', 'Tamata', 'Tomato') },
  potato: { emoji: '🥔', words: makeLangMap('बटाटा', 'Batata', 'आलू', 'Aloo', 'உருளை', 'Urulai', 'బంగాళదుంప', 'Aloo', 'Potato') },
  carrot: { emoji: '🥕', words: makeLangMap('गाजर', 'Gajar', 'गाजर', 'Gajar', 'கேரட்', 'Carrot', 'క్యారెట్', 'Carrot', 'Carrot') },
  umbrella: { emoji: '☂️', words: makeLangMap('छत्री', 'Chhatri', 'छाता', 'Chhata', 'குடை', 'Kudai', 'గొడుగు', 'Godugu', 'Umbrella') },
  raindrop: { emoji: '💧', words: makeLangMap('थेंब', 'Themb', 'बूंद', 'Raindrop', 'துளி', 'Thuli', 'చినుకు', 'Chinuku', 'Raindrop') },
  raindrops: { emoji: '💧', words: makeLangMap('थेंब', 'Themb', 'बूंदें', 'Drops', 'துளிகள்', 'Thuli', 'చినుకులు', 'Chinukulu', 'Drops') },
  drop: { emoji: '💧', words: makeLangMap('थेंब', 'Themb', 'बूंद', 'Drop', 'துளி', 'Thuli', 'చుక్క', 'Chukka', 'Drop') },
  puddle: { emoji: '🌊', words: makeLangMap('डबके', 'Dabke', 'पानी', 'Puddle', 'குட்டை', 'Kuttai', 'నీరు', 'Neeru', 'Puddle') },
  paper_boat: { emoji: '⛵', words: makeLangMap('होडी', 'Hodi', 'नाव', 'Naav', 'படகு', 'Padagu', 'పడవ', 'Padava', 'Boat') },
  boat: { emoji: '🚣', words: makeLangMap('होडी', 'Hodi', 'नाव', 'Naav', 'படகு', 'Padagu', 'పడవ', 'Padava', 'Boat') },
  gumboot: { emoji: '🥾', words: makeLangMap('बूट', 'Boot', 'बूट', 'Boot', 'காலணி', 'Boot', 'బూటు', 'Boot', 'Boots') },
  cloud: { emoji: '☁️', words: makeLangMap('ढग', 'Dhag', 'बादल', 'Baadal', 'மேகம்', 'Megam', 'మేఘం', 'Megham', 'Cloud') },
  clouds: { emoji: '☁️', words: makeLangMap('ढग', 'Dhag', 'बादल', 'Clouds', 'மேகம்', 'Megam', 'మేఘాలు', 'Meghalu', 'Clouds') },
  rainbow: { emoji: '🌈', spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg', words: makeLangMap('इंद्रधनुष्य', 'Rainbow', 'इंद्रधनुष', 'Rainbow', 'வானவில்', 'Vaanavil', 'హరివిల్లు', 'Harivillu', 'Rainbow') },
  auto: { emoji: '🛺', spritePath: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg', words: makeLangMap('रिक्षा', 'Rickshaw', 'ऑटो', 'Auto', 'ஆட்டோ', 'Auto', 'ఆటో', 'Auto', 'Auto') },
  train: { emoji: '🚂', spritePath: '/catalog/evergreen_v1/sprites/train.svg', words: makeLangMap('आगगाडी', 'Train', 'रेलगाड़ी', 'Train', 'ரயில்', 'Rayil', 'రైలు', 'Railu', 'Train') },
  tricycle: { emoji: '🚲', words: makeLangMap('सायकल', 'Cycle', 'साइकिल', 'Cycle', 'மிதிவண்டி', 'Cycle', 'సైకిల్', 'Cycle', 'Cycle') },
  bus: { emoji: '🚌', words: makeLangMap('बस', 'Bus', 'बस', 'Bus', 'பேருந்து', 'Bus', 'బస్సు', 'Bus', 'Bus') },
  wheel: { emoji: '🛞', words: makeLangMap('चाक', 'Chaak', 'पहिया', 'Wheel', 'சக்கரம்', 'Chakkaram', 'చక్రం', 'Chakram', 'Wheel') },
  wheels: { emoji: '🛞', words: makeLangMap('चाके', 'Chaake', 'पहिए', 'Wheels', 'சக்கரம்', 'Wheels', 'చక్రాలు', 'Wheels', 'Wheels') },
  ticket: { emoji: '🎟️', words: makeLangMap('तिकीट', 'Ticket', 'टिकट', 'Ticket', 'சீட்டு', 'Ticket', 'టిక్కెట్టు', 'Ticket', 'Ticket') },
  bell: { emoji: '🔔', words: makeLangMap('घंटा', 'Ghanta', 'घंटी', 'Ghanti', 'மணி', 'Mani', 'గంట', 'Ganta', 'Bell') },
  whistle: { emoji: '🪈', words: makeLangMap('शिट्टी', 'Shitti', 'सीटी', 'Seeti', 'ஊதல்', 'Whistle', 'ఈల', 'Whistle', 'Whistle') },
  spoon: { emoji: '🥄', words: makeLangMap('चमचा', 'Chamcha', 'चम्मच', 'Spoon', 'கரண்டி', 'Karandi', 'చెంచా', 'Chencha', 'Spoon') },
  spoons: { emoji: '🥄', words: makeLangMap('चमचे', 'Chamche', 'चम्मच', 'Spoons', 'கரண்டி', 'Karandi', 'చెంచాలు', 'Spoons', 'Spoons') },
  bowl: { emoji: '🥣', words: makeLangMap('वाटी', 'Vaati', 'कटोरी', 'Katori', 'கிண்ணம்', 'Kinnam', 'గిన్నె', 'Ginne', 'Bowl') },
  pot: { emoji: '🏺', spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg', words: makeLangMap('माठ', 'Maath', 'मटका', 'Matka', 'பானை', 'Paanai', 'కుండ', 'Kunda', 'Pot') },
  turmeric: { emoji: '🟡', words: makeLangMap('हळद', 'Halad', 'हल्दी', 'Haldi', 'மஞ்சள்', 'Manjal', 'పసుపు', 'Pasupu', 'Turmeric') },
  cardamom: { emoji: '🌿', words: makeLangMap('वेलची', 'Velchi', 'इलायची', 'Elaichi', 'ஏலக்காய்', 'Elakkai', 'యాలకులు', 'Yalakulu', 'Cardamom') },
  cup: { emoji: '☕', words: makeLangMap('पेला', 'Pela', 'कप', 'Cup', 'கோப்பை', 'Cup', 'కప్పు', 'Cup', 'Cup') },
  cups: { emoji: '🥤', words: makeLangMap('पेले', 'Pele', 'कप', 'Cups', 'கோப்பை', 'Cups', 'కప్పులు', 'Cups', 'Cups') },
  plate: { emoji: '🍽️', words: makeLangMap('ताट', 'Taat', 'थाली', 'Thaali', 'தட்டு', 'Thattu', 'పళ్ళెం', 'Pallem', 'Plate') },
  dot: { emoji: '🟣', words: makeLangMap('ठिपका', 'Thipka', 'बिंदु', 'Dot', 'புள்ளி', 'Pulli', 'చుక్క', 'Chukka', 'Dot') },
  circle: { emoji: '🟠', words: makeLangMap('वर्तुळ', 'Vartul', 'गोला', 'Circle', 'வட்டம்', 'Vattam', 'వృత్తం', 'Circle', 'Circle') },
  petal: { emoji: '🌸', words: makeLangMap('पाकळी', 'Pakali', 'पंखुड़ी', 'Petal', 'இதழ்', 'Idhazh', 'రేకు', 'Reku', 'Petal') },
  petals: { emoji: '🌸', words: makeLangMap('पाकळ्या', 'Pakalya', 'पंखुड़ी', 'Petals', 'இதழ்கள்', 'Petals', 'రేకులు', 'Petals', 'Petals') },
  lotus: { emoji: '🪷', spritePath: '/catalog/evergreen_v1/sprites/lotus.svg', words: makeLangMap('कमळ', 'Kamal', 'कमल', 'Kamal', 'தாமரை', 'Thamarai', 'తామర', 'Thamara', 'Lotus') },
  triangle: { emoji: '🔺', words: makeLangMap('त्रिकोण', 'Trikon', 'तिकोन', 'Triangle', 'முக்கோணம்', 'Mukkonam', 'త్రిభుజం', 'Triangle', 'Triangle') },
  square: { emoji: '🟦', words: makeLangMap('चौरस', 'Chauras', 'चौकोर', 'Square', 'சதுரம்', 'Sadhuram', 'చతురస్రం', 'Square', 'Square') },
  star: { emoji: '⭐', spritePath: '/catalog/evergreen_v1/sprites/star.svg', words: makeLangMap('चांदणी', 'Chandani', 'तारा', 'Taara', 'விண்மீன்', 'Vinmeen', 'నక్షత్రం', 'Chukka', 'Star') },
  stars: { emoji: '🌟', spritePath: '/catalog/evergreen_v1/sprites/star.svg', words: makeLangMap('चांदण्या', 'Chandanya', 'तारे', 'Stars', 'விண்மீன்', 'Stars', 'చుక్కలు', 'Stars', 'Stars') },
  cow: { emoji: '🐄', words: makeLangMap('गाय', 'Gaay', 'गाय', 'Gaay', 'பசு', 'Pasu', 'ఆవు', 'Aavu', 'Cow') },
  elephant: { emoji: '🐘', words: makeLangMap('हत्ती', 'Hatti', 'हाथी', 'Haathi', 'யானை', 'Yaanai', 'ఏనుగు', 'Enugu', 'Elephant') },
  parrot: { emoji: '🦜', words: makeLangMap('पोपट', 'Popat', 'तोता', 'Tota', 'கிளி', 'Kili', 'చిలుక', 'Chiluka', 'Parrot') },
  goat: { emoji: '🐐', words: makeLangMap('शेळी', 'Sheli', 'बकरी', 'Bakri', 'ஆடு', 'Aadu', 'మేక', 'Meka', 'Goat') },
  frog: { emoji: '🐸', words: makeLangMap('बेडूक', 'Beduk', 'मेंढक', 'Frog', 'தவளை', 'Thavalai', 'కప్ప', 'Kappa', 'Frog') },
  cat: { emoji: '🐱', words: makeLangMap('मांजर', 'Manjar', 'बिल्ली', 'Billi', 'பூனை', 'Poonai', 'పిల్లి', 'Pilli', 'Cat') },
  diya: { emoji: '🪔', words: makeLangMap('पणती', 'Panti', 'दीया', 'Diya', 'விளக்கு', 'Vilakku', 'దీపం', 'Deepam', 'Lamp') },
  diyas: { emoji: '🪔', words: makeLangMap('पणत्या', 'Pantya', 'दीये', 'Diyas', 'விளக்கு', 'Deepam', 'దీపాలు', 'Deepalu', 'Lamps') },
  lantern: { emoji: '🏮', words: makeLangMap('कंदील', 'Kandil', 'कंदील', 'Lantern', 'விளக்கு', 'Lantern', 'లాంతరు', 'Lantern', 'Lantern') },
  garland: { emoji: '🌼', words: makeLangMap('माळ', 'Maal', 'माला', 'Maala', 'மாலை', 'Maalai', 'దండ', 'Danda', 'Garland') },
  moon: { emoji: '🌙', words: makeLangMap('चांदोबा', 'Chandoba', 'चंदा', 'Chanda', 'நிலா', 'Nila', 'చందమామ', 'Chandamama', 'Moon') },
  sun: { emoji: '☀️', words: makeLangMap('सूर्य', 'Surya', 'सूरज', 'Sooraj', 'சூரியன்', 'Sooriyan', 'సూర్యుడు', 'Suryudu', 'Sun') },
  kite: { emoji: '🪁', words: makeLangMap('पतंग', 'Patang', 'पतंग', 'Patang', 'பட்டம்', 'Pattam', 'గాలిపటం', 'Galipatam', 'Kite') },
  tabla: { emoji: '🥁', spritePath: '/catalog/evergreen_v1/sprites/tabla.svg', words: makeLangMap('तबला', 'Tabla', 'तबला', 'Tabla', 'மத்தளம்', 'Tabla', 'తబలా', 'Tabla', 'Tabla') },
  drum: { emoji: '🥁', words: makeLangMap('ढोल', 'Dhol', 'ढोल', 'Dhol', 'மேளம்', 'Melam', 'డోలు', 'Dolu', 'Drum') },
  flute: { emoji: '🪈', words: makeLangMap('बासरी', 'Bansuri', 'बांसुरी', 'Bansuri', 'புல்லாங்குழல்', 'Flute', 'వేణువు', 'Flute', 'Flute') },
  beats: { emoji: '🎵', words: makeLangMap('ताल', 'Taal', 'ताल', 'Taal', 'தாளம்', 'Thalam', 'తాళం', 'Thalam', 'Beats') },
  seed: { emoji: '🌰', words: makeLangMap('बी', 'Bee', 'बीज', 'Beej', 'விதை', 'Vidhai', 'విత్తనం', 'Vittanam', 'Seed') },
  seeds: { emoji: '🌰', words: makeLangMap('बिया', 'Biya', 'बीज', 'Seeds', 'விதைகள்', 'Seeds', 'విత్తనాలు', 'Seeds', 'Seeds') },
  sprout: { emoji: '🌱', spritePath: '/catalog/evergreen_v1/sprites/sprout.svg', words: makeLangMap('कोंब', 'Komb', 'अंकुर', 'Sprout', 'முளை', 'Mulai', 'మొలక', 'Molaka', 'Sprout') },
  leaf: { emoji: '🍃', words: makeLangMap('पान', 'Paan', 'पत्ता', 'Patta', 'இலை', 'Ilai', 'ఆకు', 'Aaku', 'Leaf') },
  leaves: { emoji: '🍃', words: makeLangMap('पाने', 'Paane', 'पत्ते', 'Leaves', 'இலைகள்', 'Ilai', 'ఆకులు', 'Aakulu', 'Leaves') },
  mango_leaf: { emoji: '🍃', words: makeLangMap('पान', 'Paan', 'पत्ता', 'Leaf', 'இலை', 'Ilai', 'ఆకు', 'Aaku', 'Leaf') },
  dry_leaf: { emoji: '🍂', words: makeLangMap('पाचोळा', 'Paan', 'पत्ता', 'Leaf', 'இலை', 'Ilai', 'ఆకు', 'Aaku', 'Leaf') },
  root: { emoji: '🌿', words: makeLangMap('मूळ', 'Mool', 'जड़', 'Root', 'வேர்', 'Ver', 'వేరు', 'Veru', 'Root') },
  flower: { emoji: '🌺', words: makeLangMap('फूल', 'Phool', 'फूल', 'Phool', 'மலர்', 'Malar', 'పువ్వు', 'Puvvu', 'Flower') },
  tree: { emoji: '🌳', words: makeLangMap('झाड', 'Zhaad', 'पेड़', 'Ped', 'மரம்', 'Maram', 'చెట్టు', 'Chettu', 'Tree') },
  ball: { emoji: '⚽', spritePath: '/catalog/evergreen_v1/sprites/ball.svg', words: makeLangMap('चेंडू', 'Chendu', 'गेंद', 'Ball', 'பந்து', 'Pandhu', 'బంతి', 'Banthi', 'Ball') },
  block: { emoji: '🧱', words: makeLangMap('ठोकळा', 'Thokla', 'ब्लॉक', 'Block', 'கட்டை', 'Block', 'దిమ్మె', 'Block', 'Block') },
  blocks: { emoji: '🧱', words: makeLangMap('ठोकळे', 'Thokle', 'ब्लॉक', 'Blocks', 'கட்டை', 'Blocks', 'దిమ్మెలు', 'Blocks', 'Blocks') },
  box: { emoji: '📦', words: makeLangMap('पेटी', 'Peti', 'डिब्बा', 'Box', 'பெட்டி', 'Petti', 'పెట్టె', 'Pette', 'Box') },
  top: { emoji: '🪀', words: makeLangMap('भोवरा', 'Bhovra', 'लट्टू', 'Lattoo', 'பம்பரம்', 'Pambaram', 'బొంగరం', 'Bongaram', 'Top') },
  doll: { emoji: '🪆', words: makeLangMap('बाहुली', 'Bahuli', 'गुड़िया', 'Gudiya', 'பொம்மை', 'Bommai', 'బొమ్మ', 'Bomma', 'Doll') },
  book: { emoji: '📘', words: makeLangMap('पुस्तक', 'Pustak', 'किताब', 'Kitaab', 'புத்தகம்', 'Puthagam', 'పుస్తకం', 'Pustakam', 'Book') },
  story_book: { emoji: '📖', words: makeLangMap('पुस्तक', 'Pustak', 'कहानी', 'Book', 'கதை', 'Book', 'కథ', 'Book', 'Storybook') },
  chalk: { emoji: '🖍️', words: makeLangMap('खडू', 'Khadu', 'चॉक', 'Chalk', 'சுண்ணாம்பு', 'Chalk', 'సుద్ద', 'Chalk', 'Chalk') },
  letter: { emoji: '✉️', words: makeLangMap('पत्र', 'Patra', 'पत्र', 'Letter', 'கடிதம்', 'Kadidham', 'ఉత్తరం', 'Uttaram', 'Letter') },
  letters: { emoji: '✉️', words: makeLangMap('पत्रे', 'Patre', 'पत्र', 'Letters', 'கடிதம்', 'Letters', 'ఉత్తరాలు', 'Letters', 'Letters') },
  bag: { emoji: '👜', words: makeLangMap('पिशवी', 'Pishvi', 'थैला', 'Bag', 'பை', 'Pai', 'సంచి', 'Sanchi', 'Bag') },
  cloth_bag: { emoji: '👜', words: makeLangMap('पिशवी', 'Pishvi', 'थैला', 'Thaila', 'துணிப்பை', 'Pai', 'సంచి', 'Sanchi', 'Bag') },
  cap: { emoji: '🧢', words: makeLangMap('टोपी', 'Topi', 'टोपी', 'Topi', 'தொப்பி', 'Thoppi', 'టోపీ', 'Topi', 'Cap') },
  hat: { emoji: '👒', words: makeLangMap('टोपी', 'Topi', 'टोपी', 'Hat', 'தொப்பி', 'Hat', 'టోపీ', 'Hat', 'Hat') },
  crown: { emoji: '👑', words: makeLangMap('मुकुट', 'Mukut', 'मुकुट', 'Crown', 'கிரீடம்', 'Crown', 'కిరీటం', 'Crown', 'Crown') },
  broom: { emoji: '🧹', words: makeLangMap('झाडू', 'Zhaadu', 'झाड़ू', 'Jhaadu', 'துடைப்பம்', 'Broom', 'చీపురు', 'Cheepuru', 'Broom') },
  basket: { emoji: '🧺', words: makeLangMap('टोपली', 'Topli', 'टोकरी', 'Tokri', 'கூடை', 'Koodai', 'బుట్ట', 'Butta', 'Basket') },
  brush: { emoji: '🪥', words: makeLangMap('ब्रश', 'Brush', 'ब्रश', 'Brush', 'துலக்கி', 'Brush', 'బ్రష్', 'Brush', 'Brush') },
  soap: { emoji: '🧼', words: makeLangMap('साबण', 'Saban', 'साबुन', 'Soap', 'சோப்பு', 'Soap', 'సబ్బు', 'Sabbu', 'Soap') },
  towel: { emoji: '🧣', words: makeLangMap('पंचा', 'Pancha', 'तौलिया', 'Towel', 'துண்டு', 'Thundu', 'తువ్వాలు', 'Towel', 'Towel') },
  glass: { emoji: '🥛', words: makeLangMap('भांडे', 'Bhande', 'गिलास', 'Glass', 'டம்ளர்', 'Glass', 'గ్లాసు', 'Glass', 'Glass') },
  comb: { emoji: '🪮', words: makeLangMap('फणी', 'Phani', 'कंघी', 'Comb', 'சீப்பு', 'Seeppu', 'దువ్వెన', 'Duvvena', 'Comb') },
  pillow: { emoji: '🛌', words: makeLangMap('उशी', 'Ushi', 'तकिया', 'Takiya', 'தலையணை', 'Pillow', 'దిండు', 'Dindu', 'Pillow') },
  blanket: { emoji: '🧣', words: makeLangMap('पांघरूण', 'Panghrun', 'कंबल', 'Kambal', 'போர்வை', 'Blanket', 'దుప్పటి', 'Duppati', 'Blanket') },
  scarf: { emoji: '🧣', words: makeLangMap('उपरणे', 'Scarf', 'दुपट्टा', 'Scarf', 'சால்வை', 'Scarf', 'కండువా', 'Scarf', 'Scarf') },
  sweater: { emoji: '🧥', words: makeLangMap('स्वेटर', 'Sweater', 'स्वेटर', 'Sweater', 'சட்டை', 'Sweater', 'స్వెటర్', 'Sweater', 'Sweater') },
  fan: { emoji: '🪭', words: makeLangMap('पंखा', 'Pankha', 'पंखा', 'Pankha', 'விசிறி', 'Visiri', 'విసనకర్ర', 'Fan', 'Fan') },
  roti: { emoji: '🫓', words: makeLangMap('पोळी', 'Poli', 'रोटी', 'Roti', 'ரொட்டி', 'Rotti', 'రొట్టె', 'Rotte', 'Roti') },
  window: { emoji: '🪟', words: makeLangMap('खिडकी', 'Khidki', 'खिड़की', 'Khidki', 'ஜன்னல்', 'Jannal', 'కిటికీ', 'Kitiki', 'Window') },
  door: { emoji: '🚪', words: makeLangMap('दार', 'Daar', 'दरवाज़ा', 'Door', 'கதவு', 'Kadhavu', 'తలుపు', 'Thalupu', 'Door') },
  mat: { emoji: '🧶', words: makeLangMap('चटई', 'Chatai', 'चटाई', 'Mat', 'பாய்', 'Paai', 'చాప', 'Chaapa', 'Mat') },
  crayons: { emoji: '🖍️', words: makeLangMap('रंगकाडी', 'Crayons', 'रंग', 'Crayons', 'வண்ணம்', 'Crayons', 'రంగులు', 'Crayons', 'Crayons') },
  pebble: { emoji: '🪨', words: makeLangMap('गोटा', 'Gota', 'कंकड़', 'Pebble', 'கூழாங்கல்', 'Kal', 'గులకరాయి', 'Raayi', 'Pebble') },
  pebbles: { emoji: '🪨', words: makeLangMap('गोटे', 'Gote', 'कंकड़', 'Pebbles', 'கற்கள்', 'Pebbles', 'రాళ్ళు', 'Pebbles', 'Pebbles') },
  stone: { emoji: '🪨', words: makeLangMap('दगड', 'Dagad', 'पत्थर', 'Stone', 'கல்', 'Kal', 'రాయి', 'Raayi', 'Stone') },
  coin: { emoji: '🪙', words: makeLangMap('नाणे', 'Naane', 'सिक्का', 'Coin', 'நாணயம்', 'Coin', 'నాణెం', 'Coin', 'Coin') },
  sponge: { emoji: '🧽', words: makeLangMap('स्पंज', 'Sponge', 'स्पंज', 'Sponge', 'பஞ்சு', 'Sponge', 'స్పాంజి', 'Sponge', 'Sponge') },
  sparrow: { emoji: '🐦', words: makeLangMap('चिमणी', 'Chimni', 'गौरैया', 'Sparrow', 'குருவி', 'Kuruvi', 'పిచ్చుక', 'Pichhuka', 'Sparrow') },
  crow: { emoji: '🐦‍⬛', words: makeLangMap('कावळा', 'Kavla', 'कौआ', 'Crow', 'காகம்', 'Kaagam', 'కాకి', 'Kaaki', 'Crow') },
  feather: { emoji: '🪶', words: makeLangMap('पीस', 'Pees', 'पंख', 'Feather', 'இறகு', 'Iragu', 'ఈక', 'Eeka', 'Feather') },
  feathers: { emoji: '🪶', words: makeLangMap('पिसे', 'Pise', 'पंख', 'Feathers', 'இறகு', 'Feathers', 'ఈకలు', 'Feathers', 'Feathers') },
  nest: { emoji: '🪺', words: makeLangMap('घरटे', 'Gharte', 'घोंसला', 'Nest', 'கூடு', 'Koodu', 'గూడు', 'Goodu', 'Nest') },
  branch: { emoji: '🌿', words: makeLangMap('फांदी', 'Phandi', 'डाली', 'Branch', 'கிளை', 'Kilai', 'కొమ్మ', 'Komma', 'Branch') },
  marigold: { emoji: '🌼', words: makeLangMap('झेंडू', 'Zhendu', 'गेंदा', 'Genda', 'சாமந்தி', 'Samanthi', 'బంతిపువ్వు', 'Banthi', 'Marigold') },
  peacock: { emoji: '🦚', words: makeLangMap('मोर', 'Mor', 'मोर', 'Mor', 'மயில்', 'Mayil', 'నెమలి', 'Nemali', 'Peacock') },
  bangle: { emoji: '⭕', words: makeLangMap('बांगडी', 'Bangdi', 'चूड़ी', 'Bangle', 'வளையல்', 'Valaiyal', 'గాజు', 'Gaaju', 'Bangle') },
  bangles: { emoji: '⭕', words: makeLangMap('बांगड्या', 'Bangdya', 'चूड़ियां', 'Bangles', 'வளையல்', 'Bangles', 'గాజులు', 'Bangles', 'Bangles') },
  bead: { emoji: '📿', words: makeLangMap('मणी', 'Mani', 'मोती', 'Bead', 'மணி', 'Mani', 'పూస', 'Poosa', 'Bead') },
  beads: { emoji: '📿', words: makeLangMap('मणी', 'Mani', 'मोती', 'Beads', 'மணிகள்', 'Beads', 'పూసలు', 'Beads', 'Beads') },
  red_bead: { emoji: '🔴', words: makeLangMap('मणी', 'Mani', 'मोती', 'Bead', 'மணி', 'Mani', 'పూస', 'Poosa', 'Bead') },
  blue_bead: { emoji: '🔵', words: makeLangMap('मणी', 'Mani', 'मोती', 'Bead', 'மணி', 'Mani', 'పూస', 'Poosa', 'Bead') },
  button: { emoji: '🔘', words: makeLangMap('बटण', 'Button', 'बटन', 'Button', 'பொத்தான்', 'Button', 'గుండీ', 'Gundi', 'Button') },
  red_button: { emoji: '🔴', words: makeLangMap('बटण', 'Button', 'बटन', 'Button', 'பொத்தான்', 'Button', 'గుండీ', 'Gundi', 'Button') },
  shell: { emoji: '🐚', words: makeLangMap('शिंपला', 'Shimpla', 'सीप', 'Shell', 'சிப்பி', 'Sippi', 'గవ్వ', 'Gavva', 'Shell') },
  blue_shell: { emoji: '🐚', words: makeLangMap('शिंपला', 'Shimpla', 'सीप', 'Shell', 'சிப்பி', 'Sippi', 'గవ్వ', 'Gavva', 'Shell') },
  ring: { emoji: '💍', words: makeLangMap('कडी', 'Kadi', 'अंगूठी', 'Ring', 'மோதிரம்', 'Ring', 'ఉంగరం', 'Ring', 'Ring') },
  jar: { emoji: '🫙', words: makeLangMap('बरणी', 'Barni', 'बरनी', 'Jar', 'ஜாடி', 'Jaadi', 'జాడీ', 'Jaadi', 'Jar') },
  earth: { emoji: '🌍', words: makeLangMap('वसुंधरा', 'Dharti', 'धरती', 'Earth', 'பூமி', 'Boomi', 'భూమి', 'Bhoomi', 'Earth') },
  bin: { emoji: '🗑️', words: makeLangMap('डबा', 'Daba', 'डब्बा', 'Bin', 'தொட்டி', 'Bin', 'డబ్బా', 'Bin', 'Bin') },
  peel: { emoji: '🍌', words: makeLangMap('साल', 'Saal', 'छिलका', 'Peel', 'தோல்', 'Peel', 'తొక్క', 'Peel', 'Peel') },
  clock: { emoji: '⏰', words: makeLangMap('घड्याळ', 'Ghadyal', 'घड़ी', 'Clock', 'கடிகாரம்', 'Clock', 'గడియారం', 'Clock', 'Clock') },
  tiffin: { emoji: '🍱', words: makeLangMap('डबा', 'Daba', 'टिफ़िन', 'Tiffin', 'உணவுப்பெட்டி', 'Tiffin', 'డబ్బా', 'Tiffin', 'Lunchbox') },
  sunbeam: { emoji: '🌤️', words: makeLangMap('किरण', 'Kiran', 'किरण', 'Sunbeam', 'கதிர்', 'Kathir', 'కిరణం', 'Kiranam', 'Sunlight') },
  lamp: { emoji: '💡', words: makeLangMap('दिवा', 'Diva', 'दीपक', 'Lamp', 'விளக்கு', 'Vilakku', 'దీపం', 'Deepam', 'Lamp') },
  shadow: { emoji: '👤', words: makeLangMap('सावली', 'Savali', 'छाया', 'Shadow', 'நிழல்', 'Nizhal', 'నీడ', 'Needa', 'Shadow') },
  shadows: { emoji: '👤', words: makeLangMap('सावल्या', 'Savali', 'छाया', 'Shadows', 'நிழல்', 'Shadows', 'నీడలు', 'Shadows', 'Shadows') },
  shade: { emoji: '🌳', words: makeLangMap('सावली', 'Savali', 'छाया', 'Shade', 'நிழல்', 'Nizhal', 'నీడ', 'Needa', 'Shade') },
  hand: { emoji: '✋', words: makeLangMap('हात', 'Haat', 'हाथ', 'Hand', 'கை', 'Kai', 'చేయి', 'Cheyi', 'Hand') },
  wall: { emoji: '🧱', words: makeLangMap('भिंत', 'Bhint', 'दीवार', 'Wall', 'சுவர்', 'Suvar', 'గోడ', 'Goda', 'Wall') },
  puppet: { emoji: '🎭', words: makeLangMap('बाहुला', 'Bahula', 'कठपुतली', 'Puppet', 'பொம்மை', 'Bommai', 'బొమ్మ', 'Bomma', 'Puppet') },
  puppets: { emoji: '🎭', words: makeLangMap('बाहुले', 'Bahule', 'कठपुतली', 'Puppets', 'பொம்மை', 'Puppets', 'బొమ్మలు', 'Puppets', 'Puppets') },
  curtain: { emoji: '🪟', words: makeLangMap('पडदा', 'Padda', 'पर्दा', 'Curtain', 'திரை', 'Thirai', 'తెర', 'Thera', 'Curtain') },
  lion: { emoji: '🦁', words: makeLangMap('सिंह', 'Simha', 'शेर', 'Sher', 'சிங்கம்', 'Singam', 'సింహం', 'Simham', 'Lion') },
  mouse: { emoji: '🐭', words: makeLangMap('उंदीर', 'Undir', 'चूहा', 'Mouse', 'எலி', 'Eli', 'ఎలుక', 'Eluka', 'Mouse') },
  whisper: { emoji: '🤫', words: makeLangMap('कुजबुज', 'Halu', 'फुसफुस', 'Soft', 'மெதுவாக', 'Soft', 'మెల్లగా', 'Soft', 'Whisper') },
  owl: { emoji: '🦉', words: makeLangMap('घुबड', 'Ghubad', 'उल्लू', 'Owl', 'ஆந்தை', 'Aandhai', 'గుడ్లగూబ', 'Owl', 'Owl') },
  paddle: { emoji: '🛶', words: makeLangMap('वल्हे', 'Valhe', 'चप्पू', 'Paddle', 'துடுப்பு', 'Paddle', 'తెడ్డు', 'Paddle', 'Paddle') },
  duck: { emoji: '🦆', words: makeLangMap('बदक', 'Badak', 'बतख', 'Duck', 'வாத்து', 'Vaathu', 'బాతు', 'Baathu', 'Duck') },
  bridge: { emoji: '🌉', words: makeLangMap('पूल', 'Pool', 'पुल', 'Bridge', 'பாலம்', 'Paalam', 'వంతెన', 'Vantena', 'Bridge') },
  shaker: { emoji: '🪇', words: makeLangMap('खुळखुळा', 'Khulkhula', 'झुनझुना', 'Shaker', 'கிளுகிளுப்பை', 'Shaker', 'గిలక', 'Gilaka', 'Shaker') },
  clap: { emoji: '👏', words: makeLangMap('टाळी', 'Taali', 'ताली', 'Clap', 'கைதட்டு', 'Clap', 'చప్పట్లు', 'Clap', 'Clap') },
  watering_can: { emoji: '🚿', words: makeLangMap('झारी', 'Zhaari', 'फव्वारा', 'Can', 'பூவாளி', 'Can', 'నీళ్ళు', 'Can', 'Watering') },
  footprints: { emoji: '🐾', words: makeLangMap('पाऊल', 'Paaul', 'कदम', 'Steps', 'காலடி', 'Steps', 'అడుగులు', 'Steps', 'Steps') },
  sips: { emoji: '💧', words: makeLangMap('घोट', 'Ghot', 'घूंट', 'Sips', 'மிடறு', 'Sips', 'గుక్క', 'Sips', 'Sips') },
  hugs: { emoji: '🤗', words: makeLangMap('मिठी', 'Mithi', 'झप्पी', 'Hugs', 'அணைப்பு', 'Hugs', 'కౌగిలి', 'Hugs', 'Hugs') },
  corners: { emoji: '🔺', words: makeLangMap('कोपरे', 'Kopre', 'कोने', 'Corners', 'மூலை', 'Corners', 'మూలలు', 'Corners', 'Corners') },
  breaths: { emoji: '🌬️', words: makeLangMap('श्वास', 'Shwas', 'सांस', 'Breath', 'மூச்சு', 'Breath', 'శ్వాస', 'Breath', 'Breath') },
  yes: { emoji: '👍', words: makeLangMap('होय', 'Hoy', 'हां', 'Haan', 'ஆம்', 'Aam', 'అవును', 'Avunu', 'Yes') },
  namaste: { emoji: '🙏', words: makeLangMap('नमस्कार', 'Namaskar', 'नमस्ते', 'Namaste', 'வணக்கம்', 'Vanakkam', 'నమస్కారం', 'Namaskaram', 'Hello') },
  repeat_with_mama: { emoji: '🗣️', words: makeLangMap('बोला', 'Bola', 'बोलो', 'Speak', 'சொல்லு', 'Sollu', 'చెప్పు', 'Cheppu', 'Repeat') },
  step_1: { emoji: '1️⃣', words: makeLangMap('आधी', 'Aadhi', 'एक', 'First', 'முதல்', 'Mudhal', 'మొదట', 'Mundu', 'First') },
  step_2: { emoji: '2️⃣', words: makeLangMap('नंतर', 'Nantar', 'दो', 'Next', 'அடுத்து', 'Aduthu', 'తరువాత', 'Tarvata', 'Next') },
  step_3: { emoji: '3️⃣', words: makeLangMap('शेवटी', 'Shevati', 'तीन', 'Last', 'கடைசி', 'Kadaisi', 'చివర', 'Chivara', 'Last') },
  cause_action: { emoji: '✨', words: makeLangMap('करा', 'Kara', 'करें', 'Try', 'செய்', 'Sei', 'చేయి', 'Cheyi', 'Try') },
  distractor_cloud: { emoji: '☁️', words: makeLangMap('थांबा', 'Thamba', 'रुको', 'Wait', 'நில்', 'Wait', 'ఆగు', 'Aagu', 'Wait') },
  clue_try_again: { emoji: '👀', words: makeLangMap('पहा', 'Paha', 'देखें', 'Look', 'பார்', 'Paar', 'చూడు', 'Choodu', 'Look') },
};

interface BucketLexiconEntry {
  emoji: string;
  bgTint: string;
  borderHex: string;
  textHex: string;
  words: NineLangMap;
}

const BUCKET_LEXICON: Record<string, BucketLexiconEntry> = {
  yellow: { emoji: '💛', bgTint: '#FFFDE7', borderHex: '#FBC02D', textHex: '#E65100', words: makeLangMap('पिवळा', 'Pivla', 'पीला', 'Yellow', 'மஞ்சள்', 'Manjal', 'పసుపు', 'Pasupu', 'Yellow') },
  green: { emoji: '💚', bgTint: '#E8F5E9', borderHex: '#43A047', textHex: '#1B5E20', words: makeLangMap('हिरवा', 'Hirva', 'हरा', 'Green', 'பச்சை', 'Pachai', 'ఆకుపచ్చ', 'Green', 'Green') },
  dry: { emoji: '☀️', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#BF360C', words: makeLangMap('कोरडे', 'Korde', 'सूखा', 'Dry', 'உலர்ந்த', 'Dry', 'పొడి', 'Podi', 'Dry') },
  wet: { emoji: '💧', bgTint: '#E1F5FE', borderHex: '#29B6F6', textHex: '#01579B', words: makeLangMap('ओले', 'Ole', 'गीला', 'Wet', 'ஈரம்', 'Eeram', 'తడి', 'Tadi', 'Wet') },
  three_wheels: { emoji: '🛺', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#E65100', words: makeLangMap('तीनचाकी', 'Auto', 'तिपहिया', 'Auto', 'மூன்று', 'Auto', 'మూడు', 'Auto', 'Three') },
  many_wheels: { emoji: '🚂', bgTint: '#E8F5E9', borderHex: '#66BB6A', textHex: '#1B5E20', words: makeLangMap('अनेकचाकी', 'Train', 'बड़े', 'Train', 'பல', 'Train', 'ఎక్కువ', 'Train', 'Many') },
  big: { emoji: '🏺', bgTint: '#FFF3E0', borderHex: '#FB8C00', textHex: '#BF360C', words: makeLangMap('मोठे', 'Mothe', 'बड़ा', 'Big', 'பெரிய', 'Periya', 'పెద్ద', 'Pedda', 'Big') },
  small: { emoji: '🥄', bgTint: '#E0F7FA', borderHex: '#26C6DA', textHex: '#006064', words: makeLangMap('लहान', 'Lahan', 'छोटा', 'Small', 'சிறிய', 'Chinna', 'చిన్న', 'Chinna', 'Small') },
  round: { emoji: '🟠', bgTint: '#FFF3E0', borderHex: '#FFA726', textHex: '#E65100', words: makeLangMap('गोल', 'Gol', 'गोल', 'Round', 'வட்டம்', 'Round', 'గుండ్రం', 'Round', 'Round') },
  corners: { emoji: '🔺', bgTint: '#FCE4EC', borderHex: '#EC407A', textHex: '#880E4F', words: makeLangMap('कोपरे', 'Kopre', 'कोने', 'Corners', 'மூலை', 'Corners', 'మూలలు', 'Corners', 'Corners') },
  farm: { emoji: '🐄', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#E65100', words: makeLangMap('गोठा', 'Gotha', 'खेत', 'Farm', 'பண்ணை', 'Farm', 'పొలం', 'Farm', 'Farm') },
  jungle: { emoji: '🐘', bgTint: '#E8F5E9', borderHex: '#43A047', textHex: '#1B5E20', words: makeLangMap('जंगल', 'Jungle', 'जंगल', 'Jungle', 'காடு', 'Kaadu', 'అడవి', 'Adavi', 'Forest') },
  glows: { emoji: '🪔', bgTint: '#FFFDE7', borderHex: '#FBC02D', textHex: '#E65100', words: makeLangMap('उजळणारे', 'Glow', 'चमक', 'Glow', 'ஒளி', 'Oli', 'వెలుగు', 'Velugu', 'Bright') },
  hangs: { emoji: '🏮', bgTint: '#FCE4EC', borderHex: '#EC407A', textHex: '#880E4F', words: makeLangMap('टांगणारे', 'Hang', 'लटकन', 'Hang', 'தொங்கும்', 'Hang', 'వేలాడే', 'Hang', 'Hanging') },
  day: { emoji: '☀️', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#E65100', words: makeLangMap('दिवस', 'Divas', 'दिन', 'Day', 'பகல்', 'Pagal', 'పగలు', 'Pagalu', 'Day') },
  night: { emoji: '🌙', bgTint: '#EDE7F6', borderHex: '#7E57C2', textHex: '#311B92', words: makeLangMap('रात्र', 'Ratra', 'रात', 'Night', 'இரவு', 'Iravu', 'రాత్రి', 'Ratri', 'Night') },
  floats: { emoji: '⛵', bgTint: '#E0F7FA', borderHex: '#26C6DA', textHex: '#006064', words: makeLangMap('तरंगते', 'Float', 'तैरे', 'Float', 'மிதக்கும்', 'Float', 'తేలేవి', 'Float', 'Floats') },
  sinks: { emoji: '🪨', bgTint: '#ECEFF1', borderHex: '#78909C', textHex: '#37474F', words: makeLangMap('बुडते', 'Sink', 'डूबे', 'Sink', 'மூழ்கும்', 'Sink', 'మునిగేవి', 'Sink', 'Sinks') },
  tap: { emoji: '🥁', bgTint: '#FFF3E0', borderHex: '#FB8C00', textHex: '#BF360C', words: makeLangMap('थाप', 'Thaap', 'थाप', 'Tap', 'தட்டு', 'Thattu', 'దరువు', 'Tap', 'Tap') },
  blow: { emoji: '🪈', bgTint: '#E3F2FD', borderHex: '#42A5F5', textHex: '#0D47A1', words: makeLangMap('फुंकर', 'Blow', 'फूंक', 'Blow', 'ஊது', 'Oodhu', 'ఊదు', 'Blow', 'Blow') },
  school: { emoji: '📘', bgTint: '#E3F2FD', borderHex: '#42A5F5', textHex: '#0D47A1', words: makeLangMap('शाळा', 'Shala', 'स्कूल', 'School', 'பள்ளி', 'Palli', 'బడి', 'Badi', 'School') },
  street: { emoji: '🛺', bgTint: '#E8F5E9', borderHex: '#66BB6A', textHex: '#1B5E20', words: makeLangMap('रस्ता', 'Rasta', 'गली', 'Street', 'தெரு', 'Theru', 'వీధి', 'Veedhi', 'Street') },
  above_soil: { emoji: '🌿', bgTint: '#E8F5E9', borderHex: '#43A047', textHex: '#1B5E20', words: makeLangMap('वरचे', 'Varche', 'ऊपर', 'Top', 'மேலே', 'Mele', 'పైన', 'Paina', 'Top') },
  in_soil: { emoji: '🌰', bgTint: '#EFEBE9', borderHex: '#8D6E63', textHex: '#3E2723', words: makeLangMap('मातीतले', 'Mati', 'मिट्टी', 'Soil', 'மண்', 'Man', 'మట్టి', 'Matti', 'Soil') },
  morning: { emoji: '🌅', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#E65100', words: makeLangMap('सकाळ', 'Sakal', 'सुबह', 'Morning', 'காலை', 'Kaalai', 'ఉదయం', 'Udayam', 'Morning') },
  bedtime: { emoji: '🌙', bgTint: '#EDE7F6', borderHex: '#7E57C2', textHex: '#311B92', words: makeLangMap('झोपवेळ', 'Zhop', 'रात', 'Night', 'இரவு', 'Iravu', 'రాత్రి', 'Ratri', 'Night') },
  warm: { emoji: '🌼', bgTint: '#FFF3E0', borderHex: '#FB8C00', textHex: '#E65100', words: makeLangMap('उबदार', 'Warm', 'गर्म', 'Warm', 'கதகதப்பு', 'Warm', 'వెచ్చని', 'Warm', 'Warm') },
  cool: { emoji: '🦚', bgTint: '#E0F7FA', borderHex: '#00ACC1', textHex: '#006064', words: makeLangMap('थंड', 'Thand', 'ठंडा', 'Cool', 'குளிர்', 'Kulir', 'చల్లని', 'Cool', 'Cool') },
  red_beads: { emoji: '🔴', bgTint: '#FFEBEE', borderHex: '#EF5350', textHex: '#B71C1C', words: makeLangMap('लाल', 'Laal', 'लाल', 'Red', 'சிவப்பு', 'Sivappu', 'ఎరుపు', 'Erupu', 'Red') },
  blue_beads: { emoji: '🔵', bgTint: '#E3F2FD', borderHex: '#42A5F5', textHex: '#0D47A1', words: makeLangMap('निळे', 'Nile', 'नीला', 'Blue', 'நீலம்', 'Neelam', 'నీలం', 'Neelam', 'Blue') },
  sunny: { emoji: '☀️', bgTint: '#FFFDE7', borderHex: '#FBC02D', textHex: '#E65100', words: makeLangMap('ऊन', 'Oon', 'धूप', 'Sunny', 'வெயில்', 'Veyil', 'ఎండ', 'Enda', 'Sunny') },
  chilly: { emoji: '🧣', bgTint: '#E1F5FE', borderHex: '#29B6F6', textHex: '#01579B', words: makeLangMap('गारवा', 'Garva', 'ठंड', 'Cool', 'குளிர்', 'Kulir', 'చలి', 'Chali', 'Cozy') },
  flies: { emoji: '🐦', bgTint: '#E3F2FD', borderHex: '#42A5F5', textHex: '#0D47A1', words: makeLangMap('उडणारे', 'Fly', 'उड़ान', 'Fly', 'பறக்கும்', 'Fly', 'ఎగిరేవి', 'Fly', 'Flies') },
  stands: { emoji: '🌳', bgTint: '#E8F5E9', borderHex: '#66BB6A', textHex: '#1B5E20', words: makeLangMap('उभे', 'Stand', 'स्थिर', 'Stand', 'நிற்கும்', 'Stand', 'నిలిచేవి', 'Stand', 'Stands') },
  rolls: { emoji: '⚽', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#E65100', words: makeLangMap('गडगडणारे', 'Roll', 'गोल', 'Roll', 'உருளும்', 'Roll', 'దొర్లేవి', 'Roll', 'Rolls') },
  stacks: { emoji: '🧱', bgTint: '#FCE4EC', borderHex: '#EC407A', textHex: '#880E4F', words: makeLangMap('रचणारे', 'Stack', 'जमाएं', 'Stack', 'அடுக்கு', 'Stack', 'పేర్చేవి', 'Stack', 'Stacks') },
  share_two: { emoji: '🤝', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#E65100', words: makeLangMap('वाटून', 'Turns', 'बारी', 'Turns', 'பகிர்', 'Share', 'వంతు', 'Turns', 'Turns') },
  together: { emoji: '🪷', bgTint: '#FCE4EC', borderHex: '#EC407A', textHex: '#880E4F', words: makeLangMap('एकत्र', 'Ekatra', 'साथ', 'Together', 'ஒன்றாக', 'Together', 'కలిసి', 'Kalisi', 'Together') },
  circle_like: { emoji: '🫓', bgTint: '#FFF3E0', borderHex: '#FFA726', textHex: '#E65100', words: makeLangMap('वर्तुळ', 'Gol', 'गोल', 'Round', 'வட்டம்', 'Round', 'గుండ్రం', 'Round', 'Round') },
  box_like: { emoji: '🪟', bgTint: '#E3F2FD', borderHex: '#42A5F5', textHex: '#0D47A1', words: makeLangMap('चौकोन', 'Chaukon', 'चौकोर', 'Box', 'சதுரம்', 'Box', 'చౌక', 'Box', 'Square') },
  stays_top: { emoji: '🍃', bgTint: '#E8F5E9', borderHex: '#66BB6A', textHex: '#1B5E20', words: makeLangMap('तरंगते', 'Float', 'ऊपर', 'Float', 'மிதக்கும்', 'Float', 'తేలుతుంది', 'Float', 'Floats') },
  goes_down: { emoji: '🥄', bgTint: '#E3F2FD', borderHex: '#42A5F5', textHex: '#0D47A1', words: makeLangMap('बुडते', 'Sink', 'नीचे', 'Sink', 'மூழ்கும்', 'Sink', 'మునుగుతుంది', 'Sink', 'Sinks') },
  bright: { emoji: '💡', bgTint: '#FFFDE7', borderHex: '#FBC02D', textHex: '#E65100', words: makeLangMap('प्रकाश', 'Prakash', 'उजाला', 'Bright', 'வெளிச்சம்', 'Bright', 'వెలుగు', 'Bright', 'Bright') },
  shaded: { emoji: '🌳', bgTint: '#E8F5E9', borderHex: '#66BB6A', textHex: '#1B5E20', words: makeLangMap('सावली', 'Savali', 'छाया', 'Shade', 'நிழல்', 'Shade', 'నీడ', 'Shade', 'Shade') },
  fruits: { emoji: '🥭', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#E65100', words: makeLangMap('फळे', 'Phale', 'फल', 'Fruits', 'பழம்', 'Pazham', 'పండ్లు', 'Pandlu', 'Fruits') },
  veggies: { emoji: '🍅', bgTint: '#E8F5E9', borderHex: '#43A047', textHex: '#1B5E20', words: makeLangMap('भाज्या', 'Bhajya', 'सब्ज़ी', 'Veggies', 'காய்', 'Kaai', 'కూరలు', 'Kooralu', 'Veggies') },
  wake_up: { emoji: '☀️', bgTint: '#FFF8E1', borderHex: '#FFB300', textHex: '#E65100', words: makeLangMap('सकाळ', 'Sakal', 'सवेरा', 'Wake', 'காலை', 'Wake', 'ఉదయం', 'Wake', 'Awake') },
  sleep_time: { emoji: '🌙', bgTint: '#EDE7F6', borderHex: '#7E57C2', textHex: '#311B92', words: makeLangMap('निजवेळ', 'Zhop', 'नींद', 'Sleep', 'தூக்கம்', 'Sleep', 'నిద్ర', 'Sleep', 'Sleep') },
  loud_voice: { emoji: '🦁', bgTint: '#FFF3E0', borderHex: '#FB8C00', textHex: '#BF360C', words: makeLangMap('मोठा', 'Motha', 'तेज़', 'Loud', 'சத்தம்', 'Loud', 'పెద్ద', 'Loud', 'Loud') },
  soft_voice: { emoji: '🐭', bgTint: '#E0F7FA', borderHex: '#26C6DA', textHex: '#006064', words: makeLangMap('हळू', 'Halu', 'धीमा', 'Soft', 'மெதுவாக', 'Soft', 'మెల్లగా', 'Soft', 'Soft') },
  reuse: { emoji: '👜', bgTint: '#E3F2FD', borderHex: '#42A5F5', textHex: '#0D47A1', words: makeLangMap('वापरा', 'Reuse', 'दोबारा', 'Reuse', 'மீண்டும்', 'Reuse', 'మళ్ళీ', 'Reuse', 'Reuse') },
  compost: { emoji: '🍃', bgTint: '#E8F5E9', borderHex: '#66BB6A', textHex: '#1B5E20', words: makeLangMap('खत', 'Khat', 'खाद', 'Soil', 'உரம்', 'Soil', 'ఎరువు', 'Soil', 'Soil') },
};

const GENERIC_FALLBACK_WORD: NineLangMap = makeLangMap(
  'खेळणी',
  'Khelni',
  'खिलौना',
  'Picture',
  'படம்',
  'Padam',
  'బొమ్మ',
  'Bomma',
  'Picture',
);

const GENERIC_FALLBACK_BUCKET: NineLangMap = makeLangMap(
  'टोपली',
  'Topli',
  'टोकरी',
  'Basket',
  'கூடை',
  'Koodai',
  'బుట్ట',
  'Butta',
  'Basket',
);

export const SEQUENCE_SLOT_WORDS: readonly [NineLangMap, NineLangMap, NineLangMap] = [
  makeLangMap('आधी', 'Aadhi', 'एक', 'First', 'முதல்', 'Mudhal', 'మొదట', 'Mundu', 'First'),
  makeLangMap('नंतर', 'Nantar', 'दो', 'Next', 'அடுத்து', 'Aduthu', 'తరువాత', 'Tarvata', 'Next'),
  makeLangMap('शेवटी', 'Shevati', 'तीन', 'Last', 'கடைசி', 'Kadaisi', 'చివర', 'Chivara', 'Last'),
];

export interface VisualItemDescriptor {
  id: string;
  label: string;
  spokenWord: string;
  emoji: string;
  spritePath?: string;
  countBadge?: number;
}

export function describeItemVisual(
  rawId: string,
  themeId?: string | null,
  languageTag: LanguageTag = 'en-IN',
): VisualItemDescriptor {
  const theme = themeId ? THEME_BY_ID[themeId] : undefined;

  if (OBJECT_LEXICON[rawId]) {
    const entry = OBJECT_LEXICON[rawId];
    const word = entry.words[languageTag] ?? entry.words['en-IN'];
    return {
      id: rawId,
      label: word,
      spokenWord: word,
      emoji: entry.emoji,
      spritePath: entry.spritePath ?? (rawId === 'cause_action' ? theme?.spritePath : undefined),
    };
  }

  let cleaned = rawId.replace(/^clue_/, '');
  let countBadge: number | undefined;
  const countMatch = cleaned.match(/^(.+)_(\d+)$/);
  if (countMatch) {
    const candidateBase = countMatch[1];
    const num = Number(countMatch[2]);
    if (!['step', 'slot', 'mat_slot'].includes(candidateBase)) {
      cleaned = candidateBase;
      countBadge = num;
    }
  }

  const found = OBJECT_LEXICON[cleaned];
  if (found) {
    const word = found.words[languageTag] ?? found.words['en-IN'];
    return {
      id: rawId,
      label: word,
      spokenWord: word,
      emoji: found.emoji,
      spritePath: found.spritePath,
      countBadge,
    };
  }

  // Fallback for single-letter phonics cues (e.g. "m", "r", "a")
  if (cleaned.length === 1 && /^[a-z0-9]$/i.test(cleaned)) {
    const scriptChar = formatGlyphForLang(cleaned, languageTag);
    return {
      id: rawId,
      label: scriptChar,
      spokenWord: scriptChar,
      emoji: theme?.medallionEmoji ?? '🔤',
      spritePath: theme?.spritePath,
    };
  }

  const fallbackWord = GENERIC_FALLBACK_WORD[languageTag] ?? GENERIC_FALLBACK_WORD['en-IN'];
  return {
    id: rawId,
    label: fallbackWord,
    spokenWord: fallbackWord,
    emoji: theme?.medallionEmoji ?? '🌟',
    spritePath: theme?.spritePath,
    countBadge,
  };
}

export interface BucketVisualDescriptor {
  id: string;
  label: string;
  spokenWord: string;
  emoji: string;
  bgTint: string;
  borderHex: string;
  textHex: string;
}

export function describeBucketVisual(
  bucketId: string,
  languageTag: LanguageTag = 'en-IN',
): BucketVisualDescriptor {
  const known = BUCKET_LEXICON[bucketId];
  if (known) {
    const word = known.words[languageTag] ?? known.words['en-IN'];
    return {
      id: bucketId,
      label: word,
      spokenWord: word,
      emoji: known.emoji,
      bgTint: known.bgTint,
      borderHex: known.borderHex,
      textHex: known.textHex,
    };
  }
  const fallback = GENERIC_FALLBACK_BUCKET[languageTag] ?? GENERIC_FALLBACK_BUCKET['en-IN'];
  return {
    id: bucketId,
    label: fallback,
    spokenWord: fallback,
    emoji: '🧺',
    bgTint: '#FFF8E1',
    borderHex: '#FFB300',
    textHex: '#E65100',
  };
}

export type ChildMistakeReactionKind =
  | 'wrong_item'
  | 'wrong_bucket'
  | 'wrong_slot'
  | 'trace_nudge';

export interface ChildMistakeReaction {
  kind: ChildMistakeReactionKind;
  attempt: number;
  touchedWord?: string;
  expectedWord?: string;
}

function cleanChildFirstName(rawName: string): string {
  const cleaned = (rawName ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim();
  return cleaned.slice(0, 40);
}

export function buildPlayfulMistakeHint(params: {
  kind: ChildMistakeReactionKind;
  languageTag: LanguageTag;
  attempt: number;
  touchedWord?: string;
  expectedWord?: string;
}): string {
  const { kind, languageTag, touchedWord, expectedWord } = params;
  const idx = Math.max(0, (params.attempt || 1) - 1) % 4;
  const isTrace = kind === 'trace_nudge' || (!touchedWord && !expectedWord);
  const t = touchedWord ?? '';
  const e = expectedWord ?? '';

  switch (languageTag) {
    case 'mr-IN':
      if (isTrace) {
        return [
          'अरे गम्मत! चमकणाऱ्या ठिपक्यावरून बोट फिरव बाळा!',
          'हळूहळू बाळा! सोनेरी रेषेवर हात फिरवूया!',
          'हे बघ इथे! या ठिपक्यापासून सुरू करूया बाळा!',
          'मस्त प्रयत्न बाळा! अजून थोडं पुढे जाऊया!',
        ][idx];
      }
      return [
        t && e
          ? `अरे गम्मत! ते तर ${t} आहे — आपण ${e} शोधूया?`
          : `अरे गम्मत! आपण ${e || t} शोधूया बाळा?`,
        e
          ? `जवळ आलास बाळा! बघ बरं ${e} कुठे चमकतोय?`
          : 'जवळ आलास बाळा! नीट बघ बरं!',
        'हा बघ इथे! चमकणाऱ्या चित्राला हात लाव बाळा!',
        e
          ? `ही-ही! सोप्पं आहे बाळा — ${e} कडे बोट दाखवूया!`
          : 'ही-ही! या चमकणाऱ्या जागेवर ठेव बाळा!',
      ][idx];

    case 'minglish':
      if (isTrace) {
        return [
          'Are gammat! Glowing dot varun bot firav baala!',
          'Haluhalu baala! Golden line follow karuya!',
          'Ha bagh ithe! Ya dot pasun start karuya baala!',
          'Mast try baala! Ajun thoda pudhe jauya!',
        ][idx];
      }
      return [
        t && e
          ? `Are gammat! Te tar ${t} aahe — aapn ${e} shodhuya?`
          : `Are gammat! Aapn ${e || t} shodhuya baala?`,
        e
          ? `Javal aalas baala! Bagh bara ${e} kuthe chamaktoy?`
          : 'Javal aalas baala! Neet bagh bara!',
        'Ha bagh ithe! Glowing card la tap kar baala!',
        e
          ? `Hehe! Ekdam soppa baala — ${e} tap karuya!`
          : 'Hehe! Ya glowing spot var thev baala!',
      ][idx];

    case 'hi-IN':
      if (isTrace) {
        return [
          'अरे वाह! चमकते बिंदु पर उंगली घुमाओ मुन्ना!',
          'धीरे-धीरे प्यारे! सुनहरी रेखा पर चलें!',
          'यह देखो यहां! इस बिंदु से शुरू करें प्यारे!',
          'बहुत बढ़िया कोशिश प्यारे! थोड़ा और आगे बढ़ें!',
        ][idx];
      }
      return [
        t && e
          ? `अरे मज़ा! वह तो ${t} है — आओ ${e} ढूंढें?`
          : `अरे मज़ा! आओ ${e || t} ढूंढें प्यारे?`,
        e
          ? `बिल्कुल पास हो प्यारे! देखो ${e} कहां चमक रहा है?`
          : 'बिल्कुल पास हो प्यारे! ध्यान से देखो!',
        'यह देखो यहां! चमकते चित्र को छुओ मुन्ना!',
        e
          ? `ही-ही! कितना आसान है — ${e} को पकड़ें?`
          : 'ही-ही! इस चमकती जगह पर रखें प्यारे!',
      ][idx];

    case 'hinglish':
      if (isTrace) {
        return [
          'Arre wah! Glowing dot par finger ghumao champ!',
          'Dheere dheere champ! Golden line follow karein!',
          'Yeh dekho yahan! Is teal dot se start karein!',
          'Super try champ! Thoda aur aage chalo!',
        ][idx];
      }
      return [
        t && e
          ? `Arre maza! Woh toh ${t} hai — aao ${e} dhoondhein?`
          : `Arre maza! Aao ${e || t} dhoondhein champ?`,
        e
          ? `Bilkul paas ho! Dekho ${e} kahan shine kar raha hai?`
          : 'Bilkul paas ho champ! Dhyan se dekho!',
        'Yeh dekho yahan! Glowing picture ko tap karo champ!',
        e
          ? `Hehe! Kitna easy hai — ${e} pakdein?`
          : 'Hehe! Is glowing spot par rakho champ!',
      ][idx];

    case 'ta-IN':
      if (isTrace) {
        return [
          'அடடே கண்ணா! மின்னும் புள்ளி மேல் விரல் நகர்த்து!',
          'மெதுவாக செல்லம்! பொன் கோட்டில் வரையலாம்!',
          'இதோ இங்கே பார்! இங்கிருந்து தொடங்கலாம் கண்ணா!',
          'அருமையான முயற்சி கண்ணா! இன்னும் கொஞ்சம் வரையலாம்!',
        ][idx];
      }
      return [
        t && e
          ? `அடடே செல்லம்! அது ${t} — நாம் ${e} தேடுவோமா?`
          : `அடடே செல்லம்! நாம் ${e || t} தேடுவோமா?`,
        e
          ? `மிக அருகில் கண்ணா! ${e} எங்கே மின்னுகிறது பார்?`
          : 'மிக அருகில் கண்ணா! நன்றாகப் பார்!',
        'இதோ இங்கே கண்ணா! மின்னும் படத்தைத் தொடு செல்லம்!',
        e
          ? `ஹிஹி! எளிதுதான் செல்லம் — ${e} தொடுவோமா?`
          : 'ஹிஹி! இந்த மின்னும் இடத்தில் வை செல்லம்!',
      ][idx];

    case 'tanglish':
      if (isTrace) {
        return [
          'Adada kanna! Glowing dot mela finger move pannu!',
          'Medhuva chellam! Golden line follow pannalam!',
          'Idho inga paaru! Inga irundhu start pannalam kanna!',
          'Semma try kanna! Innum konjam draw pannalam!',
        ][idx];
      }
      return [
        t && e
          ? `Adada chellam! Adhu ${t} — naam ${e} theduvoma?`
          : `Adada chellam! Naam ${e || t} theduvoma?`,
        e
          ? `Romba close kanna! ${e} enga shine aagudhu paaru?`
          : 'Romba close kanna! Nalla paaru!',
        'Idho inga paaru! Glowing card tap pannu kanna!',
        e
          ? `Hehe! Romba easy chellam — ${e} touch pannuvoma?`
          : 'Hehe! Indha glowing spot-la vai chellam!',
      ][idx];

    case 'te-IN':
      if (isTrace) {
        return [
          'అరె చిన్నా! మెరిసే చుక్క మీద వేలు తిప్పు బంగారం!',
          'మెల్లగా బంగారం! బంగారు గీత వెంట వెళ్దాం!',
          'ఇదిగో ఇక్కడ చూడు! ఇక్కడి నుండి మొదలెడదాం చిన్నా!',
          'మంచి ప్రయత్నం బంగారం! ఇంకొంచెం ముందుకు వెళ్దాం!',
        ][idx];
      }
      return [
        t && e
          ? `అరె భలే! అది ${t} కదా — మనం ${e} వెతుకుదామా?`
          : `అరె భలే! మనం ${e || t} వెతుకుదామా బంగారం?`,
        e
          ? `చాలా దగ్గరగా ఉన్నావు బంగారం! ${e} ఎక్కడ మెరుస్తోంది చూడు?`
          : 'చాలా దగ్గరగా ఉన్నావు బంగారం! బాగా చూడు!',
        'ఇదిగో ఇక్కడ బంగారం! మెరిసే బొమ్మను తాకు చిన్నా!',
        e
          ? `హిహి! చాలా సులభం చిన్నా — ${e} పట్టుకుందామా?`
          : 'హిహి! ఈ మెరిసే చోట పెట్టు చిన్నా!',
      ][idx];

    case 'tinglish':
      if (isTrace) {
        return [
          'Are chinna! Glowing dot meeda finger tippu bangaram!',
          'Mellaga bangaram! Golden line follow avudam!',
          'Idigo ikkada choodu! Ikkada nundi start cheddam!',
          'Super try bangaram! Inkonchem munduku veldam!',
        ][idx];
      }
      return [
        t && e
          ? `Are bhale! Adi ${t} kada — manam ${e} vethukudama?`
          : `Are bhale! Manam ${e || t} vethukudama bangaram?`,
        e
          ? `Chaala close bangaram! ${e} ekkada shine avutondo choodu?`
          : 'Chaala close bangaram! Baga choodu!',
        'Idigo ikkada bangaram! Glowing card tap cheyyi chinna!',
        e
          ? `Hehe! Chaala easy chinna — ${e} pattukundama?`
          : 'Hehe! Ee glowing spot lo pettu chinna!',
      ][idx];

    case 'en-IN':
    default:
      if (isTrace) {
        return [
          'Hehe, nice try! Glide your finger right on the glowing dot!',
          'Slow and steady, little star! Follow the golden line!',
          'Look right here! Start at the bright teal dot!',
          'Lovely stroke! Keep sliding along the sparkles!',
        ][idx];
      }
      return [
        t && e
          ? `Hehe, good peek! That is ${t} — can we spot ${e}?`
          : `Hehe, good peek! Can we spot ${e || t}?`,
        e
          ? `So close, little star! Look where ${e} is glowing!`
          : 'So close, little star! Look closely!',
        'Right over here! Tap the bright glowing picture, sweetie!',
        e
          ? `Ooh, almost! Let us catch ${e} together!`
          : 'Ooh, almost! Drop it right on the glowing spot!',
      ][idx];
  }
}

export function buildPlayfulCelebration(
  languageTag: LanguageTag,
  childName: string,
  sceneIdx: number,
): string {
  const safeName = cleanChildFirstName(childName);
  const idx = Math.abs(sceneIdx || 0) % 4;
  // For pure Indic scripts, only interpolate childName when it contains no cross-script characters
  const hasLatin = /[A-Za-z]/.test(safeName);

  switch (languageTag) {
    case 'mr-IN': {
      const n = !hasLatin && safeName ? safeName : 'बाळा';
      return [
        `अरे वा ${n}! एकदम मस्त!`,
        'य्ये! शाब्बास बाळा!',
        `किती छान केलंस ${n}! टाळी दे!`,
        'धमाल! सगळं बरोबर बाळा!',
      ][idx];
    }
    case 'minglish': {
      const n = safeName || 'baala';
      return [
        `Are waa ${n}! Ekdam mast!`,
        'Yay! Chhan kelas baala!',
        `Kiti bhari ${n}! High-five de!`,
        'Dhamaal! Sagla barobar baala!',
      ][idx];
    }
    case 'hi-IN': {
      const n = !hasLatin && safeName ? safeName : 'मुन्ना';
      return [
        `अरे वाह ${n}! कमाल किया!`,
        'य्ये! शाबाश मेरे प्यारे!',
        `कितना सुंदर किया ${n}! ताली दो!`,
        'बल्ले बल्ले! सब बिल्कुल सही!',
      ][idx];
    }
    case 'hinglish': {
      const n = safeName || 'champ';
      return [
        `Arre wah ${n}! Ekdum kamaal!`,
        'Yay! Shabash mere champ!',
        `Kitna pyara kiya ${n}! High-five do!`,
        'Maza aa gaya! Sab bilkul sahi!',
      ][idx];
    }
    case 'ta-IN': {
      const n = !hasLatin && safeName ? safeName : 'கண்ணா';
      return [
        `வாவ் ${n}! மிக அருமை கண்ணா!`,
        'யே! சூப்பர் செல்லம்!',
        `எவ்வளவு அழகு ${n}! கை தட்டு!`,
        'கலக்கல் கண்ணா! எல்லாம் சரி!',
      ][idx];
    }
    case 'tanglish': {
      const n = safeName || 'kanna';
      return [
        `Wow ${n}! Semma super kanna!`,
        'Yay! Kalakkal chellam!',
        `Romba azhaga Panna ${n}! High-five kodu!`,
        'Jolly! Ellam correct kanna!',
      ][idx];
    }
    case 'te-IN': {
      const n = !hasLatin && safeName ? safeName : 'బంగారం';
      return [
        `వావ్ ${n}! భలే చేశావు బంగారం!`,
        'య్యే! శభాష్ చిన్నా!',
        `ఎంత బాగా చేశావు ${n}! చప్పట్లు కొట్టు!`,
        'సూపర్ బంగారం! అన్నీ సరైనవే!',
      ][idx];
    }
    case 'tinglish': {
      const n = safeName || 'bangaram';
      return [
        `Wow ${n}! Bhale chesavu bangaram!`,
        'Yay! Super chinna!',
        `Entha baga chesavu ${n}! High-five ivvu!`,
        'Keka bangaram! Anni right!',
      ][idx];
    }
    case 'en-IN':
    default: {
      const n = !/[\u0900-\u0D7F]/.test(safeName) && safeName ? safeName : 'sweetie';
      return [
        `Woohoo ${n}! You nailed it!`,
        'Yay! Wonderful job, little star!',
        `So clever, ${n}! High-five!`,
        'Hooray! Every single one is right!',
      ][idx];
    }
  }
}

export function buildMamaGiggleLine(languageTag: LanguageTag): string {
  switch (languageTag) {
    case 'mr-IN':
      return 'ही-ही! चल खेळूया बाळा!';
    case 'minglish':
      return 'Hehe! Gudgulya zhalya baala!';
    case 'hi-IN':
      return 'ही-ही! गुदगुदी हुई मुन्ना!';
    case 'hinglish':
      return 'Hehe! Gudgudi hui champ!';
    case 'ta-IN':
      return 'ஹிஹி! கூசுகிறது கண்ணா!';
    case 'tanglish':
      return 'Hehe! Kichukichu kanna!';
    case 'te-IN':
      return 'హిహి! కితకితలు బంగారం!';
    case 'tinglish':
      return 'Hehe! Kitakitalu bangaram!';
    case 'en-IN':
    default:
      return 'Hehe! You tickled Mama!';
  }
}
