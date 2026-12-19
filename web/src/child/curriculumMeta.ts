import type { LanguageTag, ModuleId } from '../types/contracts';

export interface LanguageMeta {
  tag: LanguageTag;
  pillLabel: string;
  englishName: string;
  bcp47: string;
  greetingPrefix: string;
  shabashLine: string;
  pillBg: string;
  pillText: string;
  pillBorder: string;
}

export const LANGUAGE_META: Record<LanguageTag, LanguageMeta> = {
  hinglish: {
    tag: 'hinglish',
    pillLabel: 'Hinglish',
    englishName: 'Hindi + English',
    bcp47: 'en-IN',
    greetingPrefix: 'Namaste',
    shabashLine: 'Chalo kal phir milte hain!',
    pillBg: '#FFF3E0',
    pillText: '#BF360C',
    pillBorder: '#FFCC80',
  },
  'mr-IN': {
    tag: 'mr-IN',
    pillLabel: 'मराठी',
    englishName: 'Marathi',
    bcp47: 'mr-IN',
    greetingPrefix: 'नमस्कार',
    shabashLine: 'उद्या पुन्हा आनंदाने खेळूया!',
    pillBg: '#FCE4EC',
    pillText: '#880E4F',
    pillBorder: '#F48FB1',
  },
  'hi-IN': {
    tag: 'hi-IN',
    pillLabel: 'हिन्दी',
    englishName: 'Hindi',
    bcp47: 'hi-IN',
    greetingPrefix: 'नमस्ते',
    shabashLine: 'कल फिर मुस्कराते हुए मिलेंगे!',
    pillBg: '#FFF8E1',
    pillText: '#E65100',
    pillBorder: '#FFE082',
  },
  'ta-IN': {
    tag: 'ta-IN',
    pillLabel: 'தமிழ்',
    englishName: 'Tamil',
    bcp47: 'ta-IN',
    greetingPrefix: 'வணக்கம்',
    shabashLine: 'நாளை மீண்டும் மகிழ்ச்சியாகச் சந்திப்போம்!',
    pillBg: '#E8F5E9',
    pillText: '#1B5E20',
    pillBorder: '#A5D6A7',
  },
  'te-IN': {
    tag: 'te-IN',
    pillLabel: 'తెలుగు',
    englishName: 'Telugu',
    bcp47: 'te-IN',
    greetingPrefix: 'నమస్కారం',
    shabashLine: 'రేపు మళ్ళీ సంతోషంగా కలుద్దాం!',
    pillBg: '#E3F2FD',
    pillText: '#0D47A1',
    pillBorder: '#90CAF9',
  },
  tinglish: {
    tag: 'tinglish',
    pillLabel: 'Tinglish',
    englishName: 'Telugu + English',
    bcp47: 'en-IN',
    greetingPrefix: 'Namaskaram',
    shabashLine: 'Repu malli kaluddam!',
    pillBg: '#E0F7FA',
    pillText: '#006064',
    pillBorder: '#80DEEA',
  },
  tanglish: {
    tag: 'tanglish',
    pillLabel: 'Tanglish',
    englishName: 'Tamil + English',
    bcp47: 'en-IN',
    greetingPrefix: 'Vanakkam',
    shabashLine: 'Naalai meendum sandhippom!',
    pillBg: '#F3E5F5',
    pillText: '#4A148C',
    pillBorder: '#CE93D8',
  },
  minglish: {
    tag: 'minglish',
    pillLabel: 'Minglish',
    englishName: 'Marathi + English',
    bcp47: 'en-IN',
    greetingPrefix: 'Namaskar',
    shabashLine: 'Udya punha bhetuya!',
    pillBg: '#FBE9E7',
    pillText: '#BF360C',
    pillBorder: '#FFAB91',
  },
  'en-IN': {
    tag: 'en-IN',
    pillLabel: 'English',
    englishName: 'Indian English',
    bcp47: 'en-IN',
    greetingPrefix: 'Hello',
    shabashLine: 'Rest well and have fun offline!',
    pillBg: '#E8EAF6',
    pillText: '#1A237E',
    pillBorder: '#9FA8DA',
  },
};

export interface ModuleBadgeMeta {
  id: ModuleId;
  shortTitle: string;
  hindiHint: string;
  emoji: string;
  bgColor: string;
  ringColor: string;
  textColor: string;
  spritePath: string;
}

export const ALL_MODULE_META: readonly ModuleBadgeMeta[] = [
  {
    id: 'phonics_echo',
    shortTitle: 'Phonics Echo',
    hindiHint: 'Boli & Sound',
    emoji: '🗣️',
    bgColor: '#FFEBEE',
    ringColor: '#EF5350',
    textColor: '#B71C1C',
    spritePath: '/catalog/evergreen_v1/sprites/tabla.svg',
  },
  {
    id: 'number_grab',
    shortTitle: 'Number Grab',
    hindiHint: 'Ginti 1-2-3',
    emoji: '🔢',
    bgColor: '#FFF8E1',
    ringColor: '#FFA726',
    textColor: '#E65100',
    spritePath: '/catalog/evergreen_v1/sprites/mango.svg',
  },
  {
    id: 'sort_classify',
    shortTitle: 'Sort Basket',
    hindiHint: 'Chhanto & Rakho',
    emoji: '🧺',
    bgColor: '#E8F5E9',
    ringColor: '#66BB6A',
    textColor: '#1B5E20',
    spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg',
  },
  {
    id: 'cause_effect',
    shortTitle: 'Wonder Lab',
    hindiHint: 'Karke Dekho',
    emoji: '✨',
    bgColor: '#E0F7FA',
    ringColor: '#26C6DA',
    textColor: '#006064',
    spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg',
  },
  {
    id: 'story_sequence',
    shortTitle: 'Story Steps',
    hindiHint: 'Kahani Kram',
    emoji: '📖',
    bgColor: '#F3E5F5',
    ringColor: '#AB47BC',
    textColor: '#4A148C',
    spritePath: '/catalog/evergreen_v1/sprites/train.svg',
  },
  {
    id: 'pattern_mat',
    shortTitle: 'Pattern Mat',
    hindiHint: 'Rangoli Kram',
    emoji: '🌸',
    bgColor: '#FCE4EC',
    ringColor: '#EC407A',
    textColor: '#880E4F',
    spritePath: '/catalog/evergreen_v1/sprites/lotus.svg',
  },
  {
    id: 'habits_emotion',
    shortTitle: 'Kind Habits',
    hindiHint: 'Pyari Aadat',
    emoji: '💛',
    bgColor: '#FFFDE7',
    ringColor: '#FBC02D',
    textColor: '#F57F17',
    spritePath: '/catalog/evergreen_v1/sprites/star.svg',
  },
  {
    id: 'book_scavenger',
    shortTitle: 'Picture Hunt',
    hindiHint: 'Chitra Khoj',
    emoji: '🔍',
    bgColor: '#E3F2FD',
    ringColor: '#42A5F5',
    textColor: '#0D47A1',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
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
  title: string;
  localSubtitle: string;
  description: string;
  spritePath: string;
  accentBg: string;
  accentBorder: string;
  accentColor: string;
  startDay: number;
  endDay: number;
  storyBeats: [string, string, string];
  causeEffectPair: [string, string];
  phonicsLetter: string;
  phonicsWord: string;
}

export const INDIAN_WEEKLY_THEMES: readonly IndianWeeklyTheme[] = [
  {
    weekNumber: 1,
    themeId: 'mandi_fruits',
    title: 'Mandi Fruits',
    localSubtitle: 'ताज़े फल • Fresh Morning Mandi',
    description: 'Sweet Alphonso mangoes, bananas, chikoos, and guavas from our lane.',
    spritePath: '/catalog/evergreen_v1/sprites/mango.svg',
    accentBg: '#FFF8E1',
    accentBorder: '#FFB300',
    accentColor: '#E65100',
    startDay: 1,
    endDay: 7,
    storyBeats: ['Wash the fruit', 'Peel carefully', 'Share a sweet slice'],
    causeEffectPair: ['Wash a dusty mango', 'It shines clean and ready to eat!'],
    phonicsLetter: 'M',
    phonicsWord: 'mango',
  },
  {
    weekNumber: 2,
    themeId: 'monsoon_puddles',
    title: 'Monsoon & Puddles',
    localSubtitle: 'रिमझिम बारिश • Paper Boats',
    description: 'Raindrops, paper boats, and gentle puddle ripples.',
    spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg',
    accentBg: '#E3F2FD',
    accentBorder: '#42A5F5',
    accentColor: '#0D47A1',
    startDay: 8,
    endDay: 14,
    storyBeats: ['Clouds gather', 'Rain taps tap-tap', 'Rainbow smiles out'],
    causeEffectPair: ['Drop a paper boat in water', 'It floats gently across the puddle!'],
    phonicsLetter: 'R',
    phonicsWord: 'rain',
  },
  {
    weekNumber: 3,
    themeId: 'trains_autos',
    title: 'Trains & Autos',
    localSubtitle: 'रेल और ऑटो • Happy Journeys',
    description: 'Cheerful rides on local trains and yellow-green auto rickshaws.',
    spritePath: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#66BB6A',
    accentColor: '#1B5E20',
    startDay: 15,
    endDay: 21,
    storyBeats: ['Wave at the auto', 'Hear the horn beep', 'Arrive smiling home'],
    causeEffectPair: ['Press the bicycle bell', 'It rings trin-trin to say hello!'],
    phonicsLetter: 'T',
    phonicsWord: 'train',
  },
  {
    weekNumber: 4,
    themeId: 'kitchen_spices',
    title: 'Kitchen & Spices',
    localSubtitle: 'रसोई की खुशबू • Warm Dal & Masala',
    description: 'Warm aromas of turmeric, cardamom, and brass spice dabbas.',
    spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg',
    accentBg: '#FFF3E0',
    accentBorder: '#FFA726',
    accentColor: '#BF360C',
    startDay: 22,
    endDay: 28,
    storyBeats: ['Rinse the bowl', 'Stir gently', 'Serve warm dal'],
    causeEffectPair: ['Stir warm milk with a spoon', 'The bubbles swirl in a circle!'],
    phonicsLetter: 'K',
    phonicsWord: 'kitchen',
  },
  {
    weekNumber: 5,
    themeId: 'rangoli_shapes',
    title: 'Rangoli & Shapes',
    localSubtitle: 'रंगोली आकार • Doorstep Patterns',
    description: 'Bright doorstep patterns made with circles, petals, and dots.',
    spritePath: '/catalog/evergreen_v1/sprites/lotus.svg',
    accentBg: '#FCE4EC',
    accentBorder: '#EC407A',
    accentColor: '#880E4F',
    startDay: 29,
    endDay: 35,
    storyBeats: ['Draw soft dots', 'Join the lines', 'Fill bright petals'],
    causeEffectPair: ['Connect four neat dots', 'A bright square magically appears!'],
    phonicsLetter: 'D',
    phonicsWord: 'dot',
  },
  {
    weekNumber: 6,
    themeId: 'jungle_farm_animals',
    title: 'Jungle & Farm Animals',
    localSubtitle: 'पशु मित्र • Gentle Friends',
    description: 'Friendly cows, green parrots, elephants, and hopping frogs.',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#43A047',
    accentColor: '#1B5E20',
    startDay: 36,
    endDay: 42,
    storyBeats: ['Wake up early', 'Listen to birds', 'Drink cool water'],
    causeEffectPair: ['Clap softly near a frog toy', 'It hops forward once!'],
    phonicsLetter: 'P',
    phonicsWord: 'parrot',
  },
  {
    weekNumber: 7,
    themeId: 'festivals_of_light',
    title: 'Festivals of Light',
    localSubtitle: 'दीप उत्सव • Diyas & Lanterns',
    description: 'Glowing clay diyas, paper lanterns, and joyful family warmth.',
    spritePath: '/catalog/evergreen_v1/sprites/star.svg',
    accentBg: '#FFFDE7',
    accentBorder: '#FBC02D',
    accentColor: '#E65100',
    startDay: 43,
    endDay: 49,
    storyBeats: ['Wipe the doorway', 'Place paper lanterns', 'Smile together'],
    causeEffectPair: ['Open a folded paper lantern', 'It blooms into a bright star!'],
    phonicsLetter: 'L',
    phonicsWord: 'lantern',
  },
  {
    weekNumber: 8,
    themeId: 'night_sky_moon',
    title: 'Night Sky & Moon',
    localSubtitle: 'चंदा और तारे • Chanda Mama',
    description: 'Twinkling stars, soft crescent moons, and calm bedtime skies.',
    spritePath: '/catalog/evergreen_v1/sprites/star.svg',
    accentBg: '#E8EAF6',
    accentBorder: '#7986CB',
    accentColor: '#1A237E',
    startDay: 50,
    endDay: 56,
    storyBeats: ['Sun says bye', 'Stars peek out', 'Moon sings softly'],
    causeEffectPair: ['Dim the bedroom lamp', 'Little star stickers glow gently!'],
    phonicsLetter: 'S',
    phonicsWord: 'star',
  },
  {
    weekNumber: 9,
    themeId: 'rivers_boats',
    title: 'Rivers & Boats',
    localSubtitle: 'नदी और नाव • Rippling Streams',
    description: 'Rippling streams, wooden rowboats, and gliding ducks.',
    spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg',
    accentBg: '#E0F7FA',
    accentBorder: '#26C6DA',
    accentColor: '#006064',
    startDay: 57,
    endDay: 63,
    storyBeats: ['Step by the bank', 'Float a leaf boat', 'Watch gentle ripples'],
    causeEffectPair: ['Drop a tiny pebble in water', 'Round ripples spread outward!'],
    phonicsLetter: 'B',
    phonicsWord: 'boat',
  },
  {
    weekNumber: 10,
    themeId: 'musical_instruments',
    title: 'Musical Instruments',
    localSubtitle: 'तबला और बांसुरी • Dha-Dhin Beats',
    description: 'Happy rhythms with tabla, bansuri flute, ghungroo, and claps.',
    spritePath: '/catalog/evergreen_v1/sprites/tabla.svg',
    accentBg: '#FFF3E0',
    accentBorder: '#FB8C00',
    accentColor: '#BF360C',
    startDay: 64,
    endDay: 70,
    storyBeats: ['Listen closely', 'Tap one-two', 'Hum a soft tune'],
    causeEffectPair: ['Tap the tabla gently', 'It sings a warm dha-dhin beat!'],
    phonicsLetter: 'G',
    phonicsWord: 'ghungroo',
  },
  {
    weekNumber: 11,
    themeId: 'community_helpers',
    title: 'Community Helpers',
    localSubtitle: 'हमारे मददगार • Kind Neighbors',
    description: 'Kind postal carriers, bakers, teachers, and doctors around us.',
    spritePath: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#66BB6A',
    accentColor: '#1B5E20',
    startDay: 71,
    endDay: 77,
    storyBeats: ['Spot a helper', 'Wave hello', 'Say thank you'],
    causeEffectPair: ['Say thank you with a smile', 'Everyone feels bright and happy!'],
    phonicsLetter: 'H',
    phonicsWord: 'helper',
  },
  {
    weekNumber: 12,
    themeId: 'garden_seeds',
    title: 'Garden & Seeds',
    localSubtitle: 'बीज और पौधे • Little Sprouts',
    description: 'Tiny seeds waking up into leafy green sprouts in warm sunlight.',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    accentBg: '#F1F8E9',
    accentBorder: '#7CB342',
    accentColor: '#33691E',
    startDay: 78,
    endDay: 84,
    storyBeats: ['Plant one seed', 'Give little water', 'Greet a green sprout'],
    causeEffectPair: ['Water a thirsty sprout', 'Its tiny leaves stand tall!'],
    phonicsLetter: 'N',
    phonicsWord: 'neem',
  },
  {
    weekNumber: 13,
    themeId: 'healthy_habits',
    title: 'Healthy Habits',
    localSubtitle: 'स्वस्थ आदतें • Fresh & Strong',
    description: 'Brushing, stretching, sipping clean water, and joyful rest.',
    spritePath: '/catalog/evergreen_v1/sprites/ball.svg',
    accentBg: '#E3F2FD',
    accentBorder: '#29B6F6',
    accentColor: '#01579B',
    startDay: 85,
    endDay: 91,
    storyBeats: ['Soap your hands', 'Scrub twenty counts', 'Dry with a towel'],
    causeEffectPair: ['Drink cool clean water', 'Your body feels fresh and lively!'],
    phonicsLetter: 'W',
    phonicsWord: 'water',
  },
  {
    weekNumber: 14,
    themeId: 'colors_of_india',
    title: 'Colors of India',
    localSubtitle: 'भारत के रंग • Marigold & Peacock',
    description: 'Saffron marigolds, indigo ink, lotus pink, and peacock green.',
    spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg',
    accentBg: '#FCE4EC',
    accentBorder: '#F06292',
    accentColor: '#880E4F',
    startDay: 92,
    endDay: 98,
    storyBeats: ['Pick two colors', 'Clap for each', 'Paint a happy sky'],
    causeEffectPair: ['Mix blue and yellow paint', 'Fresh leafy green wakes up!'],
    phonicsLetter: 'C',
    phonicsWord: 'color',
  },
  {
    weekNumber: 15,
    themeId: 'counting_coins_beads',
    title: 'Counting Coins & Beads',
    localSubtitle: 'मोती और गिनती • Bead Strings',
    description: 'Wooden beads, colorful buttons, and neat counting rows.',
    spritePath: '/catalog/evergreen_v1/sprites/ball.svg',
    accentBg: '#FFF8E1',
    accentBorder: '#FFCA28',
    accentColor: '#E65100',
    startDay: 99,
    endDay: 105,
    storyBeats: ['Line up beads', 'Count one by one', 'Clap at the end'],
    causeEffectPair: ['Add one bead to the string', 'The necklace grows longer!'],
    phonicsLetter: 'J',
    phonicsWord: 'jar',
  },
  {
    weekNumber: 16,
    themeId: 'weather_seasons',
    title: 'Weather Seasons',
    localSubtitle: 'मौसम की सैर • Sun, Breeze & Clouds',
    description: 'Sunny mornings, cool breezes, cozy shawls, and monsoon clouds.',
    spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg',
    accentBg: '#E0F7FA',
    accentBorder: '#4DD0E1',
    accentColor: '#006064',
    startDay: 106,
    endDay: 112,
    storyBeats: ['Peek outside', 'Feel the breeze', 'Pick the right hat'],
    causeEffectPair: ['A breeze blows past a pinwheel', 'It spins round and round!'],
    phonicsLetter: 'V',
    phonicsWord: 'wind',
  },
  {
    weekNumber: 17,
    themeId: 'birds_trees',
    title: 'Birds & Trees',
    localSubtitle: 'पेड़ और चिड़िया • Banyan Shade',
    description: 'Banyan shade, chirping sparrows, cozy nests, and soft feathers.',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#66BB6A',
    accentColor: '#1B5E20',
    startDay: 113,
    endDay: 119,
    storyBeats: ['Hear a chirp', 'Spot a nest', 'Keep quiet and watch'],
    causeEffectPair: ['Leave a small bowl of water', 'Little birds hop by to sip!'],
    phonicsLetter: 'F',
    phonicsWord: 'feather',
  },
  {
    weekNumber: 18,
    themeId: 'toy_workshop',
    title: 'Toy Workshop',
    localSubtitle: 'खिलौना घर • Lattoo & Blocks',
    description: 'Wooden spinning tops, stacking blocks, cloth dolls, and trains.',
    spritePath: '/catalog/evergreen_v1/sprites/train.svg',
    accentBg: '#F3E5F5',
    accentBorder: '#BA68C8',
    accentColor: '#4A148C',
    startDay: 120,
    endDay: 126,
    storyBeats: ['Stack three blocks', 'Add a gentle roof', 'Cheer your tower'],
    causeEffectPair: ['Give a wooden top a spin', 'It dances on one tiny point!'],
    phonicsLetter: 'A',
    phonicsWord: 'auto',
  },
  {
    weekNumber: 19,
    themeId: 'family_sharing',
    title: 'Family & Sharing',
    localSubtitle: 'परिवार और प्यार • Caring Turns',
    description: 'Grandparents stories, sibling giggles, and gentle sharing.',
    spritePath: '/catalog/evergreen_v1/sprites/lotus.svg',
    accentBg: '#FCE4EC',
    accentBorder: '#EC407A',
    accentColor: '#880E4F',
    startDay: 127,
    endDay: 133,
    storyBeats: ['Sit on the mat', 'Take a kind turn', 'Smile and clap'],
    causeEffectPair: ['Pass a toy to a friend', 'Both friends smile wider!'],
    phonicsLetter: 'E',
    phonicsWord: 'echo',
  },
  {
    weekNumber: 20,
    themeId: 'shapes_around_home',
    title: 'Shapes Around Home',
    localSubtitle: 'घर के आकार • Round Rotis & Windows',
    description: 'Round rotis, square windows, woven mats, and party cone caps.',
    spritePath: '/catalog/evergreen_v1/sprites/ball.svg',
    accentBg: '#FFF3E0',
    accentBorder: '#FFA726',
    accentColor: '#E65100',
    startDay: 134,
    endDay: 140,
    storyBeats: ['Trace a circle', 'Spot a window', 'Find a triangle roof'],
    causeEffectPair: ['Fold a square napkin corner to corner', 'It becomes a neat triangle!'],
    phonicsLetter: 'O',
    phonicsWord: 'orange',
  },
  {
    weekNumber: 21,
    themeId: 'water_float_sink',
    title: 'Water Float & Sink',
    localSubtitle: 'तैरे या डूबे • Bucket Science',
    description: 'Playful bucket experiments with leaves, spoons, caps, and pebbles.',
    spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg',
    accentBg: '#E3F2FD',
    accentBorder: '#42A5F5',
    accentColor: '#0D47A1',
    startDay: 141,
    endDay: 147,
    storyBeats: ['Guess first', 'Test gently', 'Tell what happened'],
    causeEffectPair: ['Press a dry sponge in water', 'It drinks up drops and grows heavy!'],
    phonicsLetter: 'I',
    phonicsWord: 'ink',
  },
  {
    weekNumber: 22,
    themeId: 'shadows_light',
    title: 'Shadows & Light',
    localSubtitle: 'धूप और परछाई • Hand Puppets',
    description: 'Dancing hand shadows, sunlit windows, and afternoon shapes.',
    spritePath: '/catalog/evergreen_v1/sprites/star.svg',
    accentBg: '#FFFDE7',
    accentBorder: '#FDD835',
    accentColor: '#F57F17',
    startDay: 148,
    endDay: 154,
    storyBeats: ['Raise a hand', 'See its shadow', 'Wave bunny ears'],
    causeEffectPair: ['Move your hand closer to the lamp', 'Your shadow grows giant!'],
    phonicsLetter: 'U',
    phonicsWord: 'umbrella',
  },
  {
    weekNumber: 23,
    themeId: 'market_basket',
    title: 'Market Basket',
    localSubtitle: 'बाज़ार की टोकरी • Cloth Thaila',
    description: 'Packing a cloth thaila with okra, tomatoes, apples, and carrots.',
    spritePath: '/catalog/evergreen_v1/sprites/mango.svg',
    accentBg: '#F1F8E9',
    accentBorder: '#8BC34A',
    accentColor: '#33691E',
    startDay: 155,
    endDay: 161,
    storyBeats: ['Bring cloth bag', 'Pick bright veggies', 'Count them home'],
    causeEffectPair: ['Pack heavy potatoes at the bottom', 'Soft tomatoes stay safe on top!'],
    phonicsLetter: 'Y',
    phonicsWord: 'yam',
  },
  {
    weekNumber: 24,
    themeId: 'morning_bedtime_routines',
    title: 'Morning & Bedtime Routines',
    localSubtitle: 'सुबह से शाम • Peaceful Rhythms',
    description: 'Steady daily rhythms from sunrise stretches to sleepy lullabies.',
    spritePath: '/catalog/evergreen_v1/sprites/lotus.svg',
    accentBg: '#EDE7F6',
    accentBorder: '#9575CD',
    accentColor: '#311B92',
    startDay: 162,
    endDay: 168,
    storyBeats: ['Stretch up tall', 'Learn and play', 'Rest peacefully'],
    causeEffectPair: ['Hear the gentle lullaby chime', 'Time to wrap up with a big smile!'],
    phonicsLetter: 'Z',
    phonicsWord: 'zip',
  },
  {
    weekNumber: 25,
    themeId: 'storytelling_puppets',
    title: 'Storytelling Puppets',
    localSubtitle: 'कठपुतली कहानी • Puppet Stage',
    description: 'Friendly paper puppets, playful voices, and cheerful bows.',
    spritePath: '/catalog/evergreen_v1/sprites/tabla.svg',
    accentBg: '#FFF3E0',
    accentBorder: '#FF8A65',
    accentColor: '#BF360C',
    startDay: 169,
    endDay: 175,
    storyBeats: ['Greet the puppet', 'Make one silly sound', 'Take a bow'],
    causeEffectPair: ['Wiggle two fingers gently', 'Your puppet nods hello!'],
    phonicsLetter: 'Q',
    phonicsWord: 'quiet',
  },
  {
    weekNumber: 26,
    themeId: 'earth_nature_care',
    title: 'Earth & Nature Care',
    localSubtitle: 'धरती की देखभाल • Green Earth',
    description: 'Saving clean water drops, feeding plants, and caring for our lane.',
    spritePath: '/catalog/evergreen_v1/sprites/sprout.svg',
    accentBg: '#E8F5E9',
    accentBorder: '#4CAF50',
    accentColor: '#1B5E20',
    startDay: 176,
    endDay: 180,
    storyBeats: ['Turn off the tap', 'Toss peels in soil', 'Thank the green tree'],
    causeEffectPair: ['Close a dripping tap', 'Every clean drop stays saved!'],
    phonicsLetter: 'X',
    phonicsWord: 'extra',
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

const OBJECT_EMOJI_MAP: Record<string, { emoji: string; hindiLabel: string; spritePath?: string }> = {
  mango: { emoji: '🥭', hindiLabel: 'आम • Aam', spritePath: '/catalog/evergreen_v1/sprites/mango.svg' },
  mangoes: { emoji: '🥭', hindiLabel: 'आम • Aam', spritePath: '/catalog/evergreen_v1/sprites/mango.svg' },
  banana: { emoji: '🍌', hindiLabel: 'केला • Kela' },
  chikoo: { emoji: '🤎', hindiLabel: 'चीकू • Chikoo' },
  guava: { emoji: '🍐', hindiLabel: 'अमरूद • Amrood' },
  papaya: { emoji: '🧡', hindiLabel: 'पपीता • Papita' },
  grapes: { emoji: '🍇', hindiLabel: 'अंगूर • Angoor' },
  apple: { emoji: '🍎', hindiLabel: 'सेब • Seb' },
  orange: { emoji: '🍊', hindiLabel: 'संतरा • Santra' },
  tomato: { emoji: '🍅', hindiLabel: 'टमाटर • Tamatar' },
  tomatoes: { emoji: '🍅', hindiLabel: 'टमाटर • Tamatar' },
  potato: { emoji: '🥔', hindiLabel: 'आलू • Aloo' },
  carrot: { emoji: '🥕', hindiLabel: 'गाजर • Gajar' },
  umbrella: { emoji: '☂️', hindiLabel: 'छाता • Chhata' },
  raindrop: { emoji: '💧', hindiLabel: 'बूंद • Boond' },
  raindrops: { emoji: '💧', hindiLabel: 'बूंदें • Boondein' },
  puddle: { emoji: '🌊', hindiLabel: 'पानी • Paani' },
  paper_boat: { emoji: '⛵', hindiLabel: 'कागज़ नाव • Naav' },
  boat: { emoji: '🚣', hindiLabel: 'नाव • Naav' },
  gumboot: { emoji: '🥾', hindiLabel: 'बूट • Boot' },
  cloud: { emoji: '☁️', hindiLabel: 'बादल • Baadal' },
  clouds: { emoji: '☁️', hindiLabel: 'बादल • Baadal' },
  rainbow: { emoji: '🌈', hindiLabel: 'इंद्रधनुष • Rainbow', spritePath: '/catalog/evergreen_v1/sprites/rainbow.svg' },
  auto: { emoji: '🛺', hindiLabel: 'ऑटो • Auto', spritePath: '/catalog/evergreen_v1/sprites/auto_rickshaw.svg' },
  train: { emoji: '🚂', hindiLabel: 'रेलगाड़ी • Train', spritePath: '/catalog/evergreen_v1/sprites/train.svg' },
  tricycle: { emoji: '🚲', hindiLabel: 'तिकोनी साइकिल • Tricycle' },
  bus: { emoji: '🚌', hindiLabel: 'बस • Bus' },
  wheel: { emoji: '🛞', hindiLabel: 'पहिया • Pahiya' },
  wheels: { emoji: '🛞', hindiLabel: 'पहिए • Pahiye' },
  ticket: { emoji: '🎟️', hindiLabel: 'टिकट • Ticket' },
  bell: { emoji: '🔔', hindiLabel: 'घंटी • Ghanti' },
  whistle: { emoji: '🪈', hindiLabel: 'सीटी • Seeti' },
  spoon: { emoji: '🥄', hindiLabel: 'चम्मच • Chammach' },
  spoons: { emoji: '🥄', hindiLabel: 'चम्मच • Chammach' },
  bowl: { emoji: '🥣', hindiLabel: 'कटोरी • Katori' },
  pot: { emoji: '🏺', hindiLabel: 'मटका • Matka', spritePath: '/catalog/evergreen_v1/sprites/clay_pot.svg' },
  turmeric: { emoji: '🟡', hindiLabel: 'हल्दी • Haldi' },
  cardamom: { emoji: '🌿', hindiLabel: 'इलायची • Elaichi' },
  cup: { emoji: '☕', hindiLabel: 'कप • Cup' },
  cups: { emoji: '🥤', hindiLabel: 'कप • Cups' },
  plate: { emoji: '🍽️', hindiLabel: 'थाली • Thaali' },
  dot: { emoji: '🟣', hindiLabel: 'बिंदु • Bindu' },
  circle: { emoji: '🟠', hindiLabel: 'गोला • Gola' },
  petal: { emoji: '🌸', hindiLabel: 'पंखुड़ी • Pankhudi' },
  petals: { emoji: '🌸', hindiLabel: 'पंखुड़ियां • Petals' },
  lotus: { emoji: '🪷', hindiLabel: 'कमल • Kamal', spritePath: '/catalog/evergreen_v1/sprites/lotus.svg' },
  triangle: { emoji: '🔺', hindiLabel: 'तिकोन • Tikon' },
  square: { emoji: '🟦', hindiLabel: 'चौकोर • Chaukor' },
  star: { emoji: '⭐', hindiLabel: 'तारा • Taara', spritePath: '/catalog/evergreen_v1/sprites/star.svg' },
  stars: { emoji: '🌟', hindiLabel: 'तारे • Taare', spritePath: '/catalog/evergreen_v1/sprites/star.svg' },
  cow: { emoji: '🐄', hindiLabel: 'गाय • Gaay' },
  elephant: { emoji: '🐘', hindiLabel: 'हाथी • Haathi' },
  parrot: { emoji: '🦜', hindiLabel: 'तोता • Tota' },
  goat: { emoji: '🐐', hindiLabel: 'बकरी • Bakri' },
  frog: { emoji: '🐸', hindiLabel: 'मेंढक • Mendhak' },
  cat: { emoji: '🐱', hindiLabel: 'बिल्ली • Billi' },
  diya: { emoji: '🪔', hindiLabel: 'दीया • Diya' },
  diyas: { emoji: '🪔', hindiLabel: 'दीये • Diye' },
  lantern: { emoji: '🏮', hindiLabel: 'कंदील • Kandeel' },
  garland: { emoji: '🌼', hindiLabel: 'माला • Maala' },
  moon: { emoji: '🌙', hindiLabel: 'चंदा • Chanda' },
  sun: { emoji: '☀️', hindiLabel: 'सूरज • Sooraj' },
  kite: { emoji: '🪁', hindiLabel: 'पतंग • Patang' },
  tabla: { emoji: '🥁', hindiLabel: 'तबला • Tabla', spritePath: '/catalog/evergreen_v1/sprites/tabla.svg' },
  drum: { emoji: '🥁', hindiLabel: 'ढोल • Dhol' },
  flute: { emoji: '🪈', hindiLabel: 'बांसुरी • Bansuri' },
  beats: { emoji: '🎵', hindiLabel: 'ताल • Taal' },
  seed: { emoji: '🌰', hindiLabel: 'बीज • Beej' },
  seeds: { emoji: '🌰', hindiLabel: 'बीज • Beej' },
  sprout: { emoji: '🌱', hindiLabel: 'अंकुर • Ankur', spritePath: '/catalog/evergreen_v1/sprites/sprout.svg' },
  leaf: { emoji: '🍃', hindiLabel: 'पत्ता • Patta' },
  leaves: { emoji: '🍃', hindiLabel: 'पत्ते • Patte' },
  flower: { emoji: '🌺', hindiLabel: 'फूल • Phool' },
  tree: { emoji: '🌳', hindiLabel: 'पेड़ • Ped' },
  ball: { emoji: '⚽', hindiLabel: 'गेंद • Gend', spritePath: '/catalog/evergreen_v1/sprites/ball.svg' },
  block: { emoji: '🧱', hindiLabel: 'ब्लॉक • Block' },
  blocks: { emoji: '🧱', hindiLabel: 'ब्लॉक • Blocks' },
  top: { emoji: '🪀', hindiLabel: 'लट्टू • Lattoo' },
  doll: { emoji: '🪆', hindiLabel: 'गुड़िया • Gudiya' },
  book: { emoji: '📘', hindiLabel: 'किताब • Kitaab' },
  story_book: { emoji: '📖', hindiLabel: 'कहानी • Kahani' },
  brush: { emoji: '🪥', hindiLabel: 'ब्रश • Brush' },
  pillow: { emoji: '🛌', hindiLabel: 'तकिया • Takiya' },
  blanket: { emoji: '🧣', hindiLabel: 'कंबल • Kambal' },
  roti: { emoji: '🫓', hindiLabel: 'रोटी • Roti' },
  window: { emoji: '🪟', hindiLabel: 'खिड़की • Khidki' },
  door: { emoji: '🚪', hindiLabel: 'दरवाज़ा • Darwaza' },
  pebble: { emoji: '🪨', hindiLabel: 'कंकड़ • Kankad' },
  pebbles: { emoji: '🪨', hindiLabel: 'कंकड़ • Kankad' },
  stone: { emoji: '🪨', hindiLabel: 'पत्थर • Patthar' },
  coin: { emoji: '🪙', hindiLabel: 'सिक्का • Sikka' },
  sparrow: { emoji: '🐦', hindiLabel: 'गौरैया • Gauraiya' },
  crow: { emoji: '🐦‍⬛', hindiLabel: 'कौआ • Kauwa' },
  feather: { emoji: '🪶', hindiLabel: 'पंख • Pankh' },
  feathers: { emoji: '🪶', hindiLabel: 'पंख • Pankh' },
  nest: { emoji: '🪺', hindiLabel: 'घोंसला • Ghonsla' },
  marigold: { emoji: '🌼', hindiLabel: 'गेंदा • Genda' },
  peacock: { emoji: '🦚', hindiLabel: 'मोर • Mor' },
  bangle: { emoji: '⭕', hindiLabel: 'चूड़ी • Choodi' },
  bangles: { emoji: '⭕', hindiLabel: 'चूड़ियां • Choodiyan' },
  basket: { emoji: '🧺', hindiLabel: 'टोकरी • Tokri' },
  cloth_bag: { emoji: '👜', hindiLabel: 'थैला • Thaila' },
  earth: { emoji: '🌍', hindiLabel: 'धरती • Dharti' },
  drop: { emoji: '💧', hindiLabel: 'बूंद • Boond' },
};

const BUCKET_BILINGUAL_MAP: Record<string, { label: string; subLabel: string; emoji: string }> = {
  yellow: { label: 'Yellow', subLabel: 'पीला • Peela', emoji: '💛' },
  green: { label: 'Green', subLabel: 'हरा • Hara', emoji: '💚' },
  dry: { label: 'Stays Dry', subLabel: 'सूखा • Sookha', emoji: '☀️' },
  wet: { label: 'Splashes Wet', subLabel: 'गीला • Geela', emoji: '💧' },
  three_wheels: { label: '3 Wheels', subLabel: 'तीन पहिए • Teen', emoji: '🛺' },
  many_wheels: { label: 'Many Wheels', subLabel: 'कई पहिए • Kai', emoji: '🚂' },
  big: { label: 'Big', subLabel: 'बड़ा • Bada', emoji: '🏺' },
  small: { label: 'Small', subLabel: 'छोटा • Chhota', emoji: '🥄' },
  round: { label: 'Round', subLabel: 'गोल • Gol', emoji: '🟠' },
  corners: { label: 'Has Corners', subLabel: 'कोने • Kone', emoji: '🔺' },
  farm: { label: 'Home & Farm', subLabel: 'खेत • Khet', emoji: '🐄' },
  jungle: { label: 'Forest & Sky', subLabel: 'जंगल • Jungle', emoji: '🐘' },
  glows: { label: 'Glows Bright', subLabel: 'चमके • Chamke', emoji: '🪔' },
  hangs: { label: 'Hangs Up', subLabel: 'लटके • Latke', emoji: '🏮' },
  day: { label: 'Sunny Day', subLabel: 'दिन • Din', emoji: '☀️' },
  night: { label: 'Starry Night', subLabel: 'रात • Raat', emoji: '🌙' },
  floats: { label: 'Floats on Top', subLabel: 'तैरे • Taire', emoji: '⛵' },
  sinks: { label: 'Goes Down', subLabel: 'डूबे • Doobe', emoji: '🪨' },
  tap: { label: 'Tap & Beat', subLabel: 'थाप • Thaap', emoji: '🥁' },
  blow: { label: 'Blow Gently', subLabel: 'फूंक • Phoonk', emoji: '🪈' },
  school: { label: 'Classroom', subLabel: 'स्कूल • School', emoji: '📘' },
  street: { label: 'Neighborhood', subLabel: 'गली • Gali', emoji: '🛺' },
  above_soil: { label: 'Above Soil', subLabel: 'ऊपर • Oopar', emoji: '🌿' },
  in_soil: { label: 'Under Soil', subLabel: 'मिट्टी में • Mitti', emoji: '🌰' },
  morning: { label: 'Morning', subLabel: 'सुबह • Subah', emoji: '🌅' },
  bedtime: { label: 'Bedtime', subLabel: 'रात • Raat', emoji: '🌙' },
  warm: { label: 'Warm Colors', subLabel: 'गर्म रंग • Garm', emoji: '🌼' },
  cool: { label: 'Cool Colors', subLabel: 'ठंडे रंग • Thande', emoji: '🦚' },
  red_beads: { label: 'Red Group', subLabel: 'लाल • Laal', emoji: '🔴' },
  blue_beads: { label: 'Blue Group', subLabel: 'नीला • Neela', emoji: '🔵' },
  sunny: { label: 'Sunny Day', subLabel: 'धूप • Dhoop', emoji: '☀️' },
  chilly: { label: 'Cozy Cool', subLabel: 'ठंडक • Thandak', emoji: '🧣' },
  flies: { label: 'Flies High', subLabel: 'उड़े • Ude', emoji: '🐦' },
  stands: { label: 'Stands Steady', subLabel: 'स्थिर • Sthir', emoji: '🌳' },
  rolls: { label: 'Rolls Round', subLabel: 'लुढ़के • Ludhke', emoji: '⚽' },
  stacks: { label: 'Stacks Tall', subLabel: 'जमे • Jame', emoji: '🧱' },
  share_two: { label: 'Take Turns', subLabel: 'बारी-बारी • Turns', emoji: '🤝' },
  together: { label: 'All Together', subLabel: 'एक साथ • Saath', emoji: '🪷' },
  circle_like: { label: 'Circle Shape', subLabel: 'गोल • Gol', emoji: '🫓' },
  box_like: { label: 'Box Shape', subLabel: 'चौकोर • Box', emoji: '🪟' },
  stays_top: { label: 'Stays on Top', subLabel: 'ऊपर रहे • Top', emoji: '🍃' },
  goes_down: { label: 'Sinks Down', subLabel: 'नीचे जाए • Down', emoji: '🥄' },
  bright: { label: 'Bright Light', subLabel: 'उजाला • Ujala', emoji: '💡' },
  shaded: { label: 'Cool Shade', subLabel: 'छाया • Chhaya', emoji: '🌳' },
  fruits: { label: 'Sweet Fruits', subLabel: 'फल • Phal', emoji: '🥭' },
  veggies: { label: 'Fresh Veggies', subLabel: 'सब्ज़ी • Sabzi', emoji: '🍅' },
  wake_up: { label: 'Wake Up', subLabel: 'जागो • Jaago', emoji: '☀️' },
  sleep_time: { label: 'Sleep Time', subLabel: 'सो जाओ • Nindiya', emoji: '🌙' },
  loud_voice: { label: 'Big Cheer', subLabel: 'ज़ोर से • Loud', emoji: '🦁' },
  soft_voice: { label: 'Soft Whisper', subLabel: 'धीरे से • Soft', emoji: '🐭' },
  reuse: { label: 'Reuse Again', subLabel: 'फिर काम • Reuse', emoji: '👜' },
  compost: { label: 'Feed Soil', subLabel: 'खाद • Mitti', emoji: '🍃' },
};

export interface VisualItemDescriptor {
  id: string;
  label: string;
  bilingualHint: string;
  emoji: string;
  spritePath?: string;
  countBadge?: number;
}

export function describeItemVisual(rawId: string, themeId?: string | null): VisualItemDescriptor {
  const theme = themeId ? THEME_BY_ID[themeId] : undefined;

  if (rawId === 'step_1' && theme) {
    return { id: rawId, label: theme.storyBeats[0], bilingualHint: '1 • Pehle / First', emoji: '1️⃣', spritePath: theme.spritePath };
  }
  if (rawId === 'step_2' && theme) {
    return { id: rawId, label: theme.storyBeats[1], bilingualHint: '2 • Phir / Next', emoji: '2️⃣' };
  }
  if (rawId === 'step_3' && theme) {
    return { id: rawId, label: theme.storyBeats[2], bilingualHint: '3 • Aakhir / Last', emoji: '3️⃣' };
  }
  if (rawId === 'cause_action' && theme) {
    return {
      id: rawId,
      label: theme.causeEffectPair[0],
      bilingualHint: 'Karke Dekho • Action',
      emoji: '✨',
      spritePath: theme.spritePath,
    };
  }
  if (rawId === 'distractor_cloud') {
    return {
      id: rawId,
      label: 'Wait & Watch Quietly',
      bilingualHint: 'Ruko • Pause',
      emoji: '☁️',
    };
  }
  if (rawId === 'clue_try_again') {
    return {
      id: rawId,
      label: 'Look Again Slowly',
      bilingualHint: 'Phir Dekho',
      emoji: '👀',
    };
  }
  if (rawId === 'repeat_with_mama') {
    return {
      id: rawId,
      label: 'Say Together with Mama',
      bilingualHint: 'मामा के साथ बोलो • Speak Together',
      emoji: '🗣️',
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

  const entry = OBJECT_EMOJI_MAP[cleaned] || OBJECT_EMOJI_MAP[rawId];
  const humanLabel = cleaned
    .split('_')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');

  if (entry) {
    return {
      id: rawId,
      label: countBadge ? `${humanLabel} #${countBadge}` : humanLabel,
      bilingualHint: entry.hindiLabel,
      emoji: entry.emoji,
      spritePath: entry.spritePath,
      countBadge,
    };
  }

  return {
    id: rawId,
    label: countBadge ? `${humanLabel} #${countBadge}` : humanLabel,
    bilingualHint: theme ? theme.title : 'Tap & Explore',
    emoji: '🌟',
    spritePath: theme?.spritePath,
    countBadge,
  };
}

export function describeBucketVisual(bucketId: string): {
  id: string;
  label: string;
  subLabel: string;
  emoji: string;
} {
  const known = BUCKET_BILINGUAL_MAP[bucketId];
  if (known) {
    return { id: bucketId, ...known };
  }
  const clean = bucketId
    .split('_')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
  return {
    id: bucketId,
    label: clean,
    subLabel: 'इस टोकरी में • Basket',
    emoji: '🧺',
  };
}
