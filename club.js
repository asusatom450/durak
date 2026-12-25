'use strict';
// Клуб: общий для всех игр профиль игрока.
// Фишки 🪙, ежедневные задания, серия входов, недельный зачёт, коллекция украшений, приглашения друзей,
// уведомления от бота и статистика для владельца.
// Хранение: профиль клуба в коллекции club (документ на игрока), неделя в weeks, статистика по дням в stats.
// Индексы в Firestore создавать не нужно.
const db = require('./db');

// ---------- время клуба: Москва ----------
const TZ = 3 * 3600e3;
const dayOf = (t = Date.now()) => new Date(t + TZ).toISOString().slice(0, 10);
const dayMs = d => Date.parse(d + 'T00:00:00Z') - TZ;   // начало дня по Москве
const dayAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function weekOf(t = Date.now()) {   // неделя по ISO 8601: с понедельника, номер по четвергу
  const d = new Date(Date.parse(dayOf(t) + 'T00:00:00Z')), wd = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - wd + 3);
  const y = d.getUTCFullYear();
  return y + '-W' + String(1 + Math.floor((d - Date.UTC(y, 0, 1)) / 6048e5)).padStart(2, '0');
}
function weekEnd(t = Date.now()) { const d = dayOf(t), wd = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; return dayMs(dayAdd(d, 7 - wd)); }
const hourMsk = (t = Date.now()) => new Date(t + TZ).getUTCHours();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const plural = (n, a, b, c) => { const k = Math.abs(n) % 100, j = k % 10; return k > 10 && k < 20 ? c : j === 1 ? a : j >= 2 && j <= 4 ? b : c; };

// ---------- экономика: всё, что легко подкрутить ----------
const START_CHIPS = 50;                          // каждому новичку
const STREAK = [10, 15, 20, 25, 30, 40, 80];     // награда за 1–7-й день серии входов, дальше по кругу
const QUEST_BONUS = 60;                          // за все три задания дня
const PTS = { win: 3, draw: 2, loss: 1 };        // очки недели за партию
const WEEK_PRIZE = [300, 200, 150], WEEK_TOP10 = 50;
const REF_BONUS = 100, REF_WELCOME = 50;         // пригласившему, когда друг сыграл первую партию; другу сразу
const CALLS_DAY = 15, CALLS_IN = 5;              // приглашений в комнату через бота: отправить и получить за день

// ---------- коллекция украшений ----------
// price: покупка за фишки; rank: рейтинг в своей игре; streak: серия входов; refs: приглашённые друзья; champ: тройка недели
const CAT = [
  { id: 'back_red', kind: 'back', game: 'durak', n: 'Классика', free: true },
  { id: 'back_navy', kind: 'back', game: 'durak', n: 'Морская', price: 150 },
  { id: 'back_emerald', kind: 'back', game: 'durak', n: 'Изумруд', price: 200 },
  { id: 'back_noir', kind: 'back', game: 'durak', n: 'Нуар', price: 350 },
  { id: 'back_royal', kind: 'back', game: 'durak', n: 'Королевская', rank: 400 },
  { id: 'board_ice', kind: 'board', game: 'chess', n: 'Лёд', free: true },
  { id: 'board_walnut', kind: 'board', game: 'chess', n: 'Орех', price: 150 },
  { id: 'board_malachite', kind: 'board', game: 'chess', n: 'Малахит', price: 250 },
  { id: 'board_night', kind: 'board', game: 'chess', n: 'Полночь', price: 350 },
  { id: 'board_tourney', kind: 'board', game: 'chess', n: 'Турнирная', rank: 400 },
  { id: 'cloth_blue', kind: 'cloth', game: 'billiards', n: 'Синее', free: true },
  { id: 'cloth_green', kind: 'cloth', game: 'billiards', n: 'Классика', price: 150 },
  { id: 'cloth_wine', kind: 'cloth', game: 'billiards', n: 'Бордо', price: 250 },
  { id: 'cloth_graphite', kind: 'cloth', game: 'billiards', n: 'Графит', price: 350 },
  { id: 'cloth_violet', kind: 'cloth', game: 'billiards', n: 'Фиалка', rank: 400 },
  { id: 'ball_6', kind: 'ball', game: 'bowling', n: 'Галактика', price: 300 },
  { id: 'ball_7', kind: 'ball', game: 'bowling', n: 'Золото', price: 450 },
  { id: 'ball_8', kind: 'ball', game: 'bowling', n: 'Ледник', rank: 400 },
  { id: 'tile_day', kind: 'tile', game: 'eye', n: 'Солнце', free: true },
  { id: 'tile_mint', kind: 'tile', game: 'eye', n: 'Мята', price: 150 },
  { id: 'tile_night', kind: 'tile', game: 'eye', n: 'Ночь', price: 250 },
  { id: 'tile_candy', kind: 'tile', game: 'eye', n: 'Карамель', price: 350 },
  { id: 'tile_gold', kind: 'tile', game: 'eye', n: 'Золото', rank: 400 },
  // расширенные коллекции: рубашки, доски, сукно, шары, карточки (по две легенды в каждой)
  { id: 'back_sakura', kind: 'back', game: 'durak', n: 'Сакура', price: 250 },
  { id: 'back_ocean', kind: 'back', game: 'durak', n: 'Океан', price: 250 },
  { id: 'back_cat', kind: 'back', game: 'durak', n: 'Котики', price: 300 },
  { id: 'back_sunset', kind: 'back', game: 'durak', n: 'Закат', price: 300 },
  { id: 'back_ice', kind: 'back', game: 'durak', n: 'Лёд', price: 350 },
  { id: 'back_carbon', kind: 'back', game: 'durak', n: 'Карбон', price: 400 },
  { id: 'back_cyber', kind: 'back', game: 'durak', n: 'Киберпанк', price: 400 },
  { id: 'back_pirate', kind: 'back', game: 'durak', n: 'Пиратская', price: 450 },
  { id: 'back_space', kind: 'back', game: 'durak', n: 'Космос', price: 450 },
  { id: 'back_lava', kind: 'back', game: 'durak', n: 'Лава', price: 500 },
  { id: 'back_dragon', kind: 'back', game: 'durak', n: 'Дракон', price: 2000, leg: true },
  { id: 'back_diamond', kind: 'back', game: 'durak', n: 'Бриллиант', price: 2500, leg: true },
  { id: 'board_coral', kind: 'board', game: 'chess', n: 'Коралл', price: 200 },
  { id: 'board_mint', kind: 'board', game: 'chess', n: 'Мята', price: 200 },
  { id: 'board_lavender', kind: 'board', game: 'chess', n: 'Лаванда', price: 200 },
  { id: 'board_ocean', kind: 'board', game: 'chess', n: 'Океан', price: 250 },
  { id: 'board_sand', kind: 'board', game: 'chess', n: 'Пустыня', price: 250 },
  { id: 'board_cherry', kind: 'board', game: 'chess', n: 'Вишня', price: 300 },
  { id: 'board_marble', kind: 'board', game: 'chess', n: 'Мрамор', price: 350 },
  { id: 'board_neon', kind: 'board', game: 'chess', n: 'Неон', price: 450 },
  { id: 'board_gold', kind: 'board', game: 'chess', n: 'Золото', price: 2000, leg: true },
  { id: 'board_obsidian', kind: 'board', game: 'chess', n: 'Обсидиан', price: 2000, leg: true },
  { id: 'cloth_olive', kind: 'cloth', game: 'billiards', n: 'Олива', price: 200 },
  { id: 'cloth_red', kind: 'cloth', game: 'billiards', n: 'Алое', price: 200 },
  { id: 'cloth_orange', kind: 'cloth', game: 'billiards', n: 'Апельсин', price: 250 },
  { id: 'cloth_teal', kind: 'cloth', game: 'billiards', n: 'Бирюза', price: 250 },
  { id: 'cloth_pink', kind: 'cloth', game: 'billiards', n: 'Розовое', price: 300 },
  { id: 'cloth_ice', kind: 'cloth', game: 'billiards', n: 'Лёд', price: 350 },
  { id: 'cloth_black', kind: 'cloth', game: 'billiards', n: 'Чёрное', price: 400 },
  { id: 'cloth_gold', kind: 'cloth', game: 'billiards', n: 'Золотое', price: 2000, leg: true },
  { id: 'cloth_neon', kind: 'cloth', game: 'billiards', n: 'Неон', price: 2000, leg: true },
  // «Зоркий глаз»: наборы символов на карточках (видит только сам игрок)
  { id: 'sym_mix', kind: 'sym', game: 'eye', n: 'Ассорти', free: true },
  { id: 'sym_animals', kind: 'sym', game: 'eye', n: 'Звери', price: 250 },
  { id: 'sym_food', kind: 'sym', game: 'eye', n: 'Еда', price: 250 },
  { id: 'sym_smiles', kind: 'sym', game: 'eye', n: 'Смайлы', price: 300 },
  { id: 'sym_space', kind: 'sym', game: 'eye', n: 'Природа и космос', price: 350 },
  { id: 'sym_sport', kind: 'sym', game: 'eye', n: 'Спорт и хобби', price: 350 },
  // мафия: эффект выбывания, его видят все за столом
  { id: 'mfx_none', kind: 'mfx', game: 'mafia', n: 'Обычное', free: true },
  { id: 'mfx_chalk', kind: 'mfx', game: 'mafia', n: 'Силуэт мелом', price: 200 },
  { id: 'mfx_hat', kind: 'mfx', game: 'mafia', n: 'Улетающая шляпа', price: 250 },
  { id: 'mfx_rose', kind: 'mfx', game: 'mafia', n: 'Роза', price: 250 },
  { id: 'mfx_stamp', kind: 'mfx', game: 'mafia', n: 'Штамп', price: 300 },
  { id: 'mfx_ghost', kind: 'mfx', game: 'mafia', n: 'Призрак', price: 350 },
  { id: 'mfx_glass', kind: 'mfx', game: 'mafia', n: 'Разбитое стекло', price: 400 },
  { id: 'mfx_bats', kind: 'mfx', game: 'mafia', n: 'Летучие мыши', price: 450 },
  { id: 'mfx_ufo', kind: 'mfx', game: 'mafia', n: 'Похищение', price: 2000, leg: true },
  { id: 'mfx_phoenix', kind: 'mfx', game: 'mafia', n: 'Феникс', price: 2500, leg: true },
  // кии для бильярда: свой кий видит игрок, когда бьёт
  { id: 'cue_classic', kind: 'cue', game: 'billiards', n: 'Классический', free: true },
  { id: 'cue_maple', kind: 'cue', game: 'billiards', n: 'Клён', price: 150 },
  { id: 'cue_bamboo', kind: 'cue', game: 'billiards', n: 'Бамбук', price: 250 },
  { id: 'cue_ebony', kind: 'cue', game: 'billiards', n: 'Эбеновый', price: 300 },
  { id: 'cue_candy', kind: 'cue', game: 'billiards', n: 'Леденец', price: 350 },
  { id: 'cue_carbon', kind: 'cue', game: 'billiards', n: 'Карбон', price: 450 },
  { id: 'cue_ice', kind: 'cue', game: 'billiards', n: 'Лёд', price: 500 },
  { id: 'cue_fire', kind: 'cue', game: 'billiards', n: 'Пламя', price: 600 },
  { id: 'cue_neon', kind: 'cue', game: 'billiards', n: 'Неон', price: 700 },
  { id: 'cue_gold', kind: 'cue', game: 'billiards', n: 'Золотой', price: 900 },
  { id: 'cue_snake', kind: 'cue', game: 'billiards', n: 'Змея', price: 2000, leg: true },
  { id: 'cue_dragon', kind: 'cue', game: 'billiards', n: 'Дракон', price: 2500, leg: true },
  { id: 'cue_laser', kind: 'cue', game: 'billiards', n: 'Лазер', price: 2500, leg: true },
  { id: 'cue_scepter', kind: 'cue', game: 'billiards', n: 'Скипетр', price: 2000, leg: true },
  { id: 'ball_9', kind: 'ball', game: 'bowling', n: 'Арбуз', price: 300 },
  { id: 'ball_10', kind: 'ball', game: 'bowling', n: 'Сакура', price: 300 },
  { id: 'ball_11', kind: 'ball', game: 'bowling', n: 'Неон', price: 400 },
  { id: 'ball_12', kind: 'ball', game: 'bowling', n: 'Токсик', price: 450 },
  { id: 'ball_13', kind: 'ball', game: 'bowling', n: 'Магма', price: 450 },
  { id: 'ball_14', kind: 'ball', game: 'bowling', n: 'Хром', price: 500 },
  { id: 'ball_15', kind: 'ball', game: 'bowling', n: 'Радуга', price: 600 },
  { id: 'ball_16', kind: 'ball', game: 'bowling', n: 'Чёрная дыра', price: 2500, leg: true },
  { id: 'ball_17', kind: 'ball', game: 'bowling', n: 'Бриллиант', price: 2000, leg: true },
  { id: 'ball_18', kind: 'ball', game: 'bowling', n: 'Тыква', price: 400 },
  { id: 'ball_19', kind: 'ball', game: 'bowling', n: 'Каравай', price: 400 },
  { id: 'ball_20', kind: 'ball', game: 'bowling', n: 'Ядро', price: 500 },
  { id: 'ball_21', kind: 'ball', game: 'bowling', n: 'Луна', price: 500 },
  { id: 'ball_22', kind: 'ball', game: 'bowling', n: 'Планета', price: 600 },
  { id: 'ball_23', kind: 'ball', game: 'bowling', n: 'Футбольный', price: 450 },
  { id: 'ball_24', kind: 'ball', game: 'bowling', n: 'Баскетбольный', price: 450 },
  { id: 'ball_25', kind: 'ball', game: 'bowling', n: 'Пончик', price: 450 },
  { id: 'ball_26', kind: 'ball', game: 'bowling', n: 'Снежок', price: 350 },
  { id: 'ball_27', kind: 'ball', game: 'bowling', n: 'Глаз', price: 600 },
  { id: 'ball_28', kind: 'ball', game: 'bowling', n: 'Диско', price: 2000, leg: true },
  { id: 'tile_lemon', kind: 'tile', game: 'eye', n: 'Лимон', price: 200 },
  { id: 'tile_forest', kind: 'tile', game: 'eye', n: 'Лес', price: 200 },
  { id: 'tile_ocean', kind: 'tile', game: 'eye', n: 'Океан', price: 200 },
  { id: 'tile_sunset', kind: 'tile', game: 'eye', n: 'Закат', price: 250 },
  { id: 'tile_lavender', kind: 'tile', game: 'eye', n: 'Лаванда', price: 250 },
  { id: 'tile_space', kind: 'tile', game: 'eye', n: 'Космос', price: 400 },
  { id: 'tile_neon', kind: 'tile', game: 'eye', n: 'Неон', price: 450 },
  { id: 'tile_rainbow', kind: 'tile', game: 'eye', n: 'Радуга', price: 2000, leg: true },
  { id: 'tile_diamond', kind: 'tile', game: 'eye', n: 'Бриллиант', price: 2500, leg: true },
  { id: 'frame_gold', kind: 'frame', n: 'Золотая', price: 250 },
  { id: 'frame_neon', kind: 'frame', n: 'Неон', price: 300 },
  { id: 'frame_fire', kind: 'frame', n: 'Пламя', price: 600 },
  { id: 'frame_streak', kind: 'frame', n: 'Неделя подряд', streak: 7 },
  { id: 'frame_friend', kind: 'frame', n: 'Душа компании', refs: 3 },
  { id: 'frame_champ', kind: 'frame', n: 'Чемпион недели', champ: true },
  // тематические рамки: кольцо и значок-эмодзи, видны всем за столом и в рейтингах
  { id: 'frame_cat', kind: 'frame', n: 'Котик', price: 200, th: 'animals' },
  { id: 'frame_dog', kind: 'frame', n: 'Пёсель', price: 200, th: 'animals' },
  { id: 'frame_fox', kind: 'frame', n: 'Лис', price: 250, th: 'animals' },
  { id: 'frame_owl', kind: 'frame', n: 'Сова', price: 250, th: 'animals' },
  { id: 'frame_panda', kind: 'frame', n: 'Панда', price: 300, th: 'animals' },
  { id: 'frame_shark', kind: 'frame', n: 'Акула', price: 300, th: 'animals' },
  { id: 'frame_tiger', kind: 'frame', n: 'Тигр', price: 350, th: 'animals' },
  { id: 'frame_unicorn', kind: 'frame', n: 'Единорог', price: 500, th: 'animals' },
  { id: 'frame_moon', kind: 'frame', n: 'Луна', price: 250, th: 'space' },
  { id: 'frame_saturn', kind: 'frame', n: 'Сатурн', price: 300, th: 'space' },
  { id: 'frame_rocket', kind: 'frame', n: 'Ракета', price: 400, th: 'space' },
  { id: 'frame_ufo', kind: 'frame', n: 'НЛО', price: 450, th: 'space' },
  { id: 'frame_galaxy', kind: 'frame', n: 'Галактика', price: 600, th: 'space' },
  { id: 'frame_blackhole', kind: 'frame', n: 'Чёрная дыра', price: 2500, th: 'space', leg: true },
  { id: 'frame_vibe', kind: 'frame', n: 'Вайб', price: 300, th: 'trend' },
  { id: 'frame_y2k', kind: 'frame', n: 'Y2K', price: 350, th: 'trend' },
  { id: 'frame_retro', kind: 'frame', n: 'Ретровейв', price: 350, th: 'trend' },
  { id: 'frame_gamer', kind: 'frame', n: 'Геймер', price: 400, th: 'trend' },
  { id: 'frame_cyber', kind: 'frame', n: 'Киберпанк', price: 450, th: 'trend' },
  { id: 'frame_holo', kind: 'frame', n: 'Голограмма', price: 600, th: 'trend' },
  { id: 'frame_kek', kind: 'frame', n: 'Кек', price: 200, th: 'meme' },
  { id: 'frame_cringe', kind: 'frame', n: 'Кринж', price: 200, th: 'meme' },
  { id: 'frame_skull', kind: 'frame', n: 'Я умер', price: 250, th: 'meme' },
  { id: 'frame_chill', kind: 'frame', n: 'Чилл', price: 250, th: 'meme' },
  { id: 'frame_based', kind: 'frame', n: 'База', price: 300, th: 'meme' },
  { id: 'frame_clown', kind: 'frame', n: 'Клоун', price: 300, th: 'meme' },
  { id: 'frame_sigma', kind: 'frame', n: 'Сигма', price: 350, th: 'meme' },
  { id: 'frame_forest', kind: 'frame', n: 'Лес', price: 200, th: 'nature' },
  { id: 'frame_sunflower', kind: 'frame', n: 'Подсолнух', price: 200, th: 'nature' },
  { id: 'frame_cactus', kind: 'frame', n: 'Кактус', price: 200, th: 'nature' },
  { id: 'frame_sakura', kind: 'frame', n: 'Сакура', price: 250, th: 'nature' },
  { id: 'frame_ocean', kind: 'frame', n: 'Океан', price: 250, th: 'nature' },
  { id: 'frame_autumn', kind: 'frame', n: 'Осень', price: 250, th: 'nature' },
  { id: 'frame_aurora', kind: 'frame', n: 'Северное сияние', price: 500, th: 'nature' },
  { id: 'frame_chem', kind: 'frame', n: 'Химик', price: 450, th: 'series' },
  { id: 'frame_crystal', kind: 'frame', n: 'Голубой кристалл', price: 600, th: 'series' },
  { id: 'frame_north', kind: 'frame', n: 'Северная стража', price: 500, th: 'series' },
  { id: 'frame_kingdom', kind: 'frame', n: 'Семь королевств', price: 600, th: 'series' },
  { id: 'frame_dragon', kind: 'frame', n: 'Драконье пламя', price: 700, th: 'series' },
  { id: 'frame_survivor', kind: 'frame', n: 'Выживший', price: 450, th: 'series' },
  { id: 'frame_zombie', kind: 'frame', n: 'Зомби-апокалипсис', price: 500, th: 'series' },
  // автомобили и легендарные рамки (самые дорогие, значок летает вокруг аватарки)
  { id: 'frame_musclecar', kind: 'frame', n: 'Маслкар', price: 400, th: 'cars' },
  { id: 'frame_drift', kind: 'frame', n: 'Дрифт', price: 500, th: 'cars' },
  { id: 'frame_sportcar', kind: 'frame', n: 'Спорткар', price: 600, th: 'cars' },
  { id: 'frame_nightrace', kind: 'frame', n: 'Ночной гонщик', price: 800, th: 'cars' },
  { id: 'frame_supercar', kind: 'frame', n: 'Суперкар', price: 1000, th: 'cars' },
  { id: 'frame_electro', kind: 'frame', n: 'Электро-гиперкар', price: 1200, th: 'cars' },
  { id: 'frame_racer', kind: 'frame', n: 'Болид', price: 1500, th: 'cars' },
  { id: 'frame_lion', kind: 'frame', n: 'Лев', price: 2000, th: 'animals', leg: true },
  { id: 'frame_ai', kind: 'frame', n: 'Нейросеть', price: 2000, th: 'trend', leg: true },
  { id: 'frame_memelord', kind: 'frame', n: 'Мем-лорд', price: 1500, th: 'meme', leg: true },
  { id: 'frame_volcano', kind: 'frame', n: 'Вулкан', price: 2000, th: 'nature', leg: true },
  { id: 'frame_icedragon', kind: 'frame', n: 'Ледяной дракон', price: 2500, th: 'series', leg: true },
  { id: 'frame_hypercar', kind: 'frame', n: 'Гиперкар', price: 3000, th: 'cars', leg: true },
  // рамка месяца: купить нельзя, её получает каждый, у кого в этом месяце есть VIP; остаётся навсегда
  { id: 'frame_v2612', kind: 'frame', n: 'Новогодняя ночь', th: 'vip', vm: '2026-12' },
  { id: 'frame_v2701', kind: 'frame', n: 'Снежный узор', th: 'vip', vm: '2027-01' },
  { id: 'frame_v2702', kind: 'frame', n: 'Валентинка', th: 'vip', vm: '2027-02' },
  { id: 'frame_v2703', kind: 'frame', n: 'Первые тюльпаны', th: 'vip', vm: '2027-03' },
  { id: 'frame_v2704', kind: 'frame', n: 'Космонавт', th: 'vip', vm: '2027-04' },
  { id: 'frame_v2705', kind: 'frame', n: 'Майская гроза', th: 'vip', vm: '2027-05' },
  { id: 'frame_v2706', kind: 'frame', n: 'Клубничное лето', th: 'vip', vm: '2027-06' },
  { id: 'frame_v2707', kind: 'frame', n: 'Морской бриз', th: 'vip', vm: '2027-07' },
  { id: 'frame_v2708', kind: 'frame', n: 'Звездопад', th: 'vip', vm: '2027-08' },
  { id: 'frame_v2709', kind: 'frame', n: 'Золотой сентябрь', th: 'vip', vm: '2027-09' },
  { id: 'frame_v2710', kind: 'frame', n: 'Тыквенная ночь', th: 'vip', vm: '2027-10' },
  { id: 'frame_v2711', kind: 'frame', n: 'Северный олень', th: 'vip', vm: '2027-11' }
];
const KIND_N = { back: 'рубашка', board: 'доска', cloth: 'сукно', ball: 'шар', tile: 'карточки', frame: 'рамка', cue: 'кий', fleet: 'флот', sym: 'символы', mfx: 'выбывание' };
const DEF = { back: 'back_red', board: 'board_ice', cloth: 'cloth_blue', ball: '', tile: 'tile_day', frame: '', fleet: '', cue: 'cue_classic', sym: 'sym_mix', mfx: 'mfx_none' };
const item = id => CAT.find(x => x.id === id);
// «цена» предмета для сравнения: купленные по цене, открытые за рейтинг — по нужному рейтингу
const worth = id => { if (id === CUSTOM) return CB_WORTH; if (cuKind(id)) return CU_WORTH; const it = item(id); return it ? (it.price || it.rank || it.w || 0) : 0; };
const has = (c, id) => { if (id === CUSTOM) return cbOn(c); const k = cuKind(id); if (k) return cuOn(c, k); const it = item(id); return !!it && (!!it.free || c.own.includes(id)); };

// ---------- своя рубашка за звёзды: надпись, эмблема-эмодзи, цвета и узор ----------
const CUSTOM = 'back_custom';
const CB_PRICE = Math.max(1, +process.env.BACK_STARS || 150), CB_DAYS = 30, CB_EDIT = 0;   // цена, срок; менять можно без ограничений
const CB_WORTH = 100000;   // для колоды: своя рубашка дороже любой купленной за фишки
const CB_N = { bg: 12, ac: 8, pt: 4, ae: 5, ab: 4, ar: 4, ax: 4 }, CB_TEXT = 12;   // ae/ab/ar/ax: анимация эмблемы, фона, рамки, надписи
// ---------- VIP за звёзды: все платные возможности сразу (комнаты со звездой, своя рубашка, значок 👑, награда дня ×2) ----------
const VIP_PRICE = Math.max(1, +process.env.VIP_STARS || 200), VIP_DAYS = 30;
const vipOn = c => !!(c && (c.vip || 0) > Date.now());
// рамка месяца
const monthFrame = () => { const m = dayOf().slice(0, 7); return CAT.find(x => x.vm === m) || null; };
function monthGive(c) {
  if (!fullVip(c)) return; const it = monthFrame();   // пробный VIP рамку месяца не даёт
  if (it && !c.own.includes(it.id)) { c.own.push(it.id); c.mnew = it.id; save(c); }
}
// каталог для игрока: из рамок месяца и вещей сезона видны только свои и нынешние
const catFor = c => { const m = monthFrame(), s = seasonId(); return CAT.filter(x => (!x.vm || x === m) && (!x.sm || x.sm === s) || c.own.includes(x.id)); };
async function monthSeen(uid) { const c = await get(uid); if (c && c.mnew) { c.mnew = ''; save(c); } return { ok: true }; }
// ---------- сезон: 30 ступеней за месяц, две дорожки наград (обычная и VIP) ----------
// Первый сезон начался в конце декабря 2026 года и идёт до конца января. Дальше каждый месяц свой сезон.
const seasonId = (t = Date.now()) => { const m = dayOf(t).slice(0, 7); return m < '2027-01' ? '2027-01' : m; };
const seasonEnd = id => { const [y, m] = id.split('-').map(Number); return dayMs(m === 12 ? (y + 1) + '-01-01' : y + '-' + String(m + 1).padStart(2, '0') + '-01'); };
const seasonKey = id => id.slice(2, 4) + id.slice(5);   // '2027-01' → '2701', так кончаются номера вещей сезона
// n: сезон, f / vf: рамки, b / vb: рубашки, t: титул (vf, vb и t — дорожка VIP)
const SEASONS = {
  '2027-01': { n: 'Зимняя сказка', f: 'Снеговик', vf: 'Полярный волк', b: 'Метель', vb: 'Полярная ночь', t: 'Повелитель зимы' },
  '2027-02': { n: 'Ледовая арена', f: 'Коньки', vf: 'Хоккей', b: 'Первый лёд', vb: 'Финал кубка', t: 'Звезда льда' },
  '2027-03': { n: 'Весенний ветер', f: 'Воздушный змей', vf: 'Бабочка', b: 'Весеннее небо', vb: 'Крылья весны', t: 'Вестник весны' },
  '2027-04': { n: 'Звонкая капель', f: 'Зонтик', vf: 'Царь-лягушка', b: 'Тёплый дождь', vb: 'Лесной пруд', t: 'Повелитель дождя' },
  '2027-05': { n: 'Майский сад', f: 'Пчела', vf: 'Павлин', b: 'Медовая', vb: 'Перо павлина', t: 'Хранитель сада' },
  '2027-06': { n: 'Сладкое лето', f: 'Арбуз', vf: 'Фламинго', b: 'Арбузная долька', vb: 'Розовый закат', t: 'Дитя лета' },
  '2027-07': { n: 'Тропики', f: 'Кокос', vf: 'Попугай', b: 'Пальмовый берег', vb: 'Джунгли', t: 'Покоритель островов' },
  '2027-08': { n: 'Большое путешествие', f: 'Воздушный шар', vf: 'Караван', b: 'Над облаками', vb: 'Тысяча барханов', t: 'Вечный странник' },
  '2027-09': { n: 'Школа чемпионов', f: 'Рюкзак', vf: 'Орёл', b: 'Школьная доска', vb: 'Высокий полёт', t: 'Отличник клуба' },
  '2027-10': { n: 'Тёмный лес', f: 'Мухомор', vf: 'Летучая мышь', b: 'Грибная поляна', vb: 'Час полуночи', t: 'Хозяин леса' },
  '2027-11': { n: 'Морская экспедиция', f: 'Компас', vf: 'Синий кит', b: 'Карта штурмана', vb: 'Глубина', t: 'Капитан экспедиции' },
  '2027-12': { n: 'Праздничный декабрь', f: 'Подарок', vf: 'Лебедь', b: 'Подарочная', vb: 'Лебединое озеро', t: 'Волшебник декабря' }
};
const S_TTL = {};   // титулы сезонов: номер → текст
for (const [id, s] of Object.entries(SEASONS)) {
  const k = seasonKey(id), o = { th: 'season', sm: id };
  CAT.push({ id: 'back_s' + k, kind: 'back', game: 'durak', n: s.b, ...o, lv: 10, w: 700 }, { id: 'back_sv' + k, kind: 'back', game: 'durak', n: s.vb, ...o, lv: 20, sv: 1, w: 1600 },
    { id: 'frame_s' + k, kind: 'frame', n: s.f, ...o, lv: 30 }, { id: 'frame_sv' + k, kind: 'frame', n: s.vf, ...o, lv: 30, sv: 1, leg: true });
  S_TTL['ttl_s' + k] = s.t;
}
const SS_N = 30, SS_XP = 100, SS_CAP = 300;   // ступеней, очков на ступень, сколько очков в день дают партии
const SS_PTS = { win: 40, draw: 30, loss: 20 }, SS_QUEST = 30, SS_BONUS = 40, SS_DAY = 10;
const SS_SHORT = +process.env.SS_SHORT_MS || 45e3;   // партия короче: сдана сразу, не считается ни для сезона, ни для пробного VIP
const ssLv = xp => Math.min(SS_N, Math.floor((xp || 0) / SS_XP));
// награда ступени: { ch } фишки или { it } вещь; v — дорожка VIP
function ssReward(id, lv, v) {
  const s = SEASONS[id], slot = v ? { 5: 'ttl_s', 20: 'back_sv', 30: 'frame_sv' }[lv] : { 10: 'back_s', 30: 'frame_s' }[lv];
  if (s && slot) return { it: slot + seasonKey(id) };
  return { ch: v ? ({ 1: 100, 10: 150, 15: 200, 25: 250 }[lv] || 30) : lv === 20 ? 150 : lv % 5 === 0 ? 100 : lv < 10 ? 20 : lv < 20 ? 30 : 40 };
}
const itemName = id => S_TTL[id] || (item(id) || {}).n || '';
function ssNew(id) { return { id, xp: 0, d: '', dx: 0, f: 0, v: 0 }; }   // f, v: до какой ступени награды уже забраны
function ssTake(c, s, vip) {   // отдать все награды, до которых дошли
  const lv = ssLv(s.xp), got = { ch: 0, it: [] };
  const lane = (k, v) => { for (let l = s[k] + 1; l <= lv; l++) { const r = ssReward(s.id, l, v); if (r.ch) got.ch += r.ch; else if (!c.own.includes(r.it)) { c.own.push(r.it); got.it.push(r.it); } } s[k] = Math.max(s[k], lv); };
  lane('f', false); if (vip) lane('v', true);
  c.chips += got.ch; return got;
}
function ssRoll(c) {   // начался новый сезон: незабранные награды прошлого выдаём сами
  const id = seasonId(); if (c.ssn && c.ssn.id === id) return c.ssn;
  const o = c.ssn;
  if (o && ssLv(o.xp)) {
    const got = ssTake(c, o, fullVip(c, seasonEnd(o.id) - 1));
    c.sres = { n: (SEASONS[o.id] || {}).n || 'Сезон', lv: ssLv(o.xp), ch: got.ch, it: got.it };
  }
  c.ssn = ssNew(id); save(c); return c.ssn;
}
function ssAdd(c, n, out, match) {   // match: очки за партию, их в день не больше SS_CAP
  const s = ssRoll(c), was = ssLv(s.xp);
  if (match) { const d = dayOf(); if (s.d !== d) { s.d = d; s.dx = 0; } n = Math.max(0, Math.min(n, SS_CAP - s.dx)); s.dx += n; }
  n = Math.min(n, SS_N * SS_XP - s.xp); if (n <= 0) return 0;
  s.xp += n; const lv = ssLv(s.xp); save(c);
  if (lv > was && out) out.push({ t: lv >= SS_N ? '🏅 Сезон пройден до конца! Заберите награды' : `🏅 Сезон: ступень ${lv}. Заберите награду`, ss: 1 });
  return n;
}
async function seasonClaim(uid) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  const s = ssRoll(c), got = ssTake(c, s, fullVip(c)); if (!got.ch && !got.it.length) return { err: 'Пока забирать нечего' };
  save(c); stat('ssclaim'); return { ok: true, got };
}
async function seasonSeen(uid) { const c = await get(uid); if (c && c.sres) { c.sres = null; save(c); } return { ok: true }; }
const ssTable = (id = seasonId()) => [...Array(SS_N)].map((_, i) => [ssReward(id, i + 1, false), ssReward(id, i + 1, true)]);
function ssView(c) {
  const s = ssRoll(c), lv = ssLv(s.xp), S = SEASONS[s.id] || {};
  return { id: s.id, n: S.n || 'Сезон', end: seasonEnd(s.id), xp: s.xp, lv, f: s.f, v: s.v, per: SS_XP, max: SS_N, left: SS_CAP - (s.d === dayOf() ? s.dx : 0), cap: SS_CAP, can: lv - s.f + (fullVip(c) ? lv - s.v : 0), t: S.t || '' };
}

// ---------- пробный VIP: 3 дня, один раз, после десятой партии ----------
// Всё как у VIP, кроме того, что остаётся навсегда: рамки месяца и дорожки VIP в сезоне.
const TR_DAYS = 3, TR_GAMES = 10;
const fullVip = (c, t = Date.now()) => !!c && (c.vip || 0) > t && (c.vip || 0) > (c.vtr || 0);
const trOn = c => vipOn(c) && !fullVip(c);
const trHad = c => !!(c.vtr || c.vip || c.vipBought || c.vgot || CAT.some(x => x.vm && c.own.includes(x.id)));   // VIP уже был: купленный, подаренный или пробный
const trCan = c => !trHad(c) && (c.tg == null ? c.gp : c.tg) >= TR_GAMES;
async function trialStart(uid) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (c.vtr) return { err: 'Пробный VIP даётся один раз' };
  if (!trCan(c)) return { err: trHad(c) ? 'Пробный VIP только для тех, у кого VIP ещё не было' : `Пробный VIP откроется после ${TR_GAMES} партий` };
  const until = Date.now() + TR_DAYS * 864e5;
  c.vtr = until; c.vip = until;   // сразу, до ответа базы: второе нажатие уже не пройдёт
  try { await db.dset('club', uid, c); } catch (e) { c.vtr = 0; c.vip = 0; console.error('trial:', e.message); return { err: 'Сервер занят, попробуйте через минуту' }; }
  if (c.cb && c.cb.t != null && c.eq.back === DEF.back) c.eq.back = CUSTOM;
  save(c); stat('trial'); await vipList(uid, until, true, 0, true);
  return { ok: true, until };
}
async function trialSeen(uid) { const c = await get(uid); if (c && !c.trs) { c.trs = 1; save(c); } return { ok: true }; }

// ---------- титул под именем (VIP) ----------
const TITLES = [['t_owl', 'Ночная сова'], ['t_legend', 'Легенда клуба'], ['t_dark', 'Тёмная лошадка'], ['t_nerve', 'Железные нервы'], ['t_luck', 'Сама удача'], ['t_storm', 'Гроза стола'], ['t_bluff', 'Мастер блефа'], ['t_style', 'Играю красиво'], ['t_calm', 'Само спокойствие'], ['t_rematch', 'Жду реванша'], ['t_party', 'Душа компании'],
  ['t_durak', 'Козырной туз'], ['t_chess', 'Гроза шахмат'], ['t_mafia', 'Босс мафии'], ['t_bill', 'Король лузы'], ['t_bowl', 'Мастер страйка'], ['t_eye', 'Орлиный глаз'], ['t_rain', 'Повелитель радуги'], ['t_check', 'Хозяин дамок'], ['t_sea', 'Морской волк'], ['t_nardy', 'Любимец кубиков'], ['t_croc', 'Зубастый крокодил']];
const ttlMine = c => [...TITLES, ...Object.entries(S_TTL).filter(([k]) => c.own.includes(k)).reverse()];
const ttlOf = c => { if (!c || !c.ttl || !vipOn(c)) return ''; const x = ttlMine(c).find(t => t[0] === c.ttl); return x ? x[1] : ''; };
async function setTitle(uid, id) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (!vipOn(c)) return { err: 'Титул доступен с VIP' };
  if (id && !ttlMine(c).some(t => t[0] === id)) return { err: Object.hasOwn(S_TTL, id) ? 'Этот титул открывается в сезоне' : 'Такого титула нет' };
  c.ttl = id || ''; save(c); return { ok: true };
}

// ---------- рассылка от владельца: кому можно писать ----------
async function bcList() {   // только те, кто открыл чат с ботом, не отключал сообщения и не заблокирован
  const M = new Map((await db.dall('club', ['uid', 'mute', 'pm', 'ban'])).filter(x => x.uid).map(x => [x.uid, x]));
  for (const [uid, e] of C) M.set(uid, e.c);
  return [...M.values()].filter(x => /^tg\d+$/.test(x.uid) && !x.mute && x.pm !== false && !isBanned(x)).map(x => x.uid.slice(2));
}
const bcSkip = num => { const c = cached('tg' + num); return !!c && (c.mute || c.pm === false); };   // отключил, пока шла рассылка

// эффект победы: его видит весь стол, когда выигрывает игрок с VIP
const VFX = ['salute', 'gold', 'comet', 'bolt', 'confetti', 'petals', 'off'];
const vfxOf = c => { if (!vipOn(c)) return ''; const v = c.vfx || 'salute'; return v === 'off' ? '' : v; };
async function setVfx(uid, v) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (!vipOn(c)) return { err: 'Эффект победы доступен с VIP' };
  if (!VFX.includes(v)) return { err: 'Такого эффекта нет' };
  c.vfx = v; save(c); return { ok: true };
}
// защита серии: с VIP один пропущенный день не сжигает серию, не чаще раза в неделю
const FRZ_GAP = 7;
const frzFree = (c, d = dayOf()) => vipOn(c) && (!c.frz || c.frz <= dayAdd(d, -FRZ_GAP));
const frzSaves = (c, d) => c.last === dayAdd(d, -2) && c.streak > 1 && frzFree(c, d);
const streakLive = (c, d = dayOf()) => c.last === d || c.last === dayAdd(d, -1) || frzSaves(c, d) ? c.streak : 0;
const cbOn = c => !!(c && c.cb && c.cb.t != null && (c.cb.until > Date.now() || vipOn(c)));
const cbOf = c => cbOn(c) ? { t: c.cb.t, e: c.cb.e, bg: c.cb.bg, ac: c.cb.ac, pt: c.cb.pt, ae: c.cb.ae | 0, ab: c.cb.ab | 0, ar: c.cb.ar | 0, ax: c.cb.ax | 0 } : null;   // что видят другие за столом
function cbCheck(d, free) {   // проверка рисунка: всё, что придёт от игрока, только из разрешённого
  d = d || {};
  const t = String(d.t || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if ([...t].length > CB_TEXT) return { err: `Надпись слишком длинная: не больше ${CB_TEXT} символов` };
  if (/\p{C}/u.test(t.replace(/\u200d/g, ''))) return { err: 'В надписи есть невидимые служебные символы' };
  if (t && require('./userrooms').badName(t, free)) return { err: 'Такую надпись нельзя использовать, придумайте другую' };
  const e = String(d.e || '').normalize('NFC').trim();
  if (e) {
    const parts = [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(e)];
    if (parts.length !== 1 || e.length > 16 || !/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(e)) return { err: 'Эмблема: выберите один эмодзи' };
  }
  if (!t && !e) return { err: 'Добавьте надпись или эмблему' };
  const n = (k) => { const v = Math.floor(+d[k]); return v >= 0 && v < CB_N[k] ? v : 0; };
  return { ok: true, d: { t, e, bg: n('bg'), ac: n('ac'), pt: n('pt'), ae: n('ae'), ab: n('ab'), ar: n('ar'), ax: n('ax') } };
}
// поменять рисунок: сколько угодно, пока рубашка оплачена
async function cbSet(uid, d, adm) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (!cbOn(c) && !vipOn(c)) return { err: 'Своя рубашка не оплачена' };
  const v = cbCheck(d, vipOn(c)); if (!v.ok) return v;
  if (!c.cb) c.cb = { until: 0 };
  Object.assign(c.cb, v.d, { at: Date.now() }); c.cbp = null; c.eq.back = CUSTOM; save(c); stat('cb_edit');
  return { ok: true };
}
// счёт на оплату звёздами
async function cbInvoice(uid, d) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (!cbOn(c)) { const v = cbCheck(d, vipOn(c)); if (!v.ok) return v; c.cbp = v.d; await db.dset('club', uid, c); }   // новая покупка: рисунок из конструктора; продление рисунок не меняет
  return { ok: true, payload: `cb:${uid}`, price: CB_PRICE, days: CB_DAYS, renew: cbOn(c) };
}
async function cbPre(payload, uid, amount, currency) {
  const [, who] = String(payload || '').split(':');
  if (who !== uid) return { err: 'Оплатить может только сам игрок' };
  if (currency !== 'XTR' || amount !== CB_PRICE) return { err: 'Цена изменилась, откройте оплату ещё раз' };
  const c = await get(uid).catch(() => null); if (!c) return { err: 'Сервер занят, попробуйте через минуту' };
  if (!c.cbp && !(c.cb && c.cb.t != null)) return { err: 'Сначала соберите рубашку' };
  return { ok: true };
}
// оплата прошла: +30 дней от сегодня или от конца текущего срока; один платёж засчитывается один раз
const CB_DONE = new Map();
async function cbPaid(payload, uid, pay, free) {
  const id = String(pay.telegram_payment_charge_id || '');
  const old = id && (CB_DONE.get(id) || await db.dget('payments', id));
  if (old && old.applied) return { ok: true, dup: true, until: old.until };
  const c = await get(uid); if (!c) throw new Error('нет профиля ' + uid);
  const now = Date.now(), base = c.cb || {}, fresh = !cbOn(c) && c.cbp, design = fresh ? c.cbp : base;
  const until = Math.max(now, base.until || 0) + (free || CB_DAYS) * 864e5;
  const next = { t: design.t || '', e: design.e || '', bg: design.bg || 0, ac: design.ac || 0, pt: design.pt || 0, ae: design.ae | 0, ab: design.ab | 0, ar: design.ar | 0, ax: design.ax | 0, until, at: fresh ? now : (base.at || 0), bought: !free || !!base.bought };
  await db.dset('club', uid, { ...c, cb: next, cbp: null, eq: { ...c.eq, back: CUSTOM } });   // сначала в базу: если не записалось, ничего не меняем
  Object.assign(c, { cb: next, cbp: null }); c.eq.back = CUSTOM; save(c);
  if (id) { const rec = { id, kind: 'cb', uid, amount: pay.total_amount, at: now, until, refunded: false, applied: true }; await db.dset('payments', id, rec); CB_DONE.set(id, rec); }
  if (O.push) O.push(uid, { ev: 'club', me: view(c), toasts: [{ t: `🎴 Своя рубашка до ${new Date(until).toLocaleDateString('ru', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}`, chips: 0 }] });
  return { ok: true, until };
}
// VIP: счёт, проверка перед оплатой, зачисление (один платёж — один раз), возврат
async function vipInvoice(uid) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  return { ok: true, payload: `vip:${uid}`, price: VIP_PRICE, days: VIP_DAYS, renew: vipOn(c) };
}
async function vipPre(payload, uid, amount, currency) {
  const [, who] = String(payload || '').split(':');
  if (who !== uid) return { err: 'Оплатить может только сам игрок' };
  if (currency !== 'XTR' || amount !== VIP_PRICE) return { err: 'Цена изменилась, откройте оплату ещё раз' };
  const c = await get(uid).catch(() => null); if (!c) return { err: 'Сервер занят, попробуйте через минуту' };
  return { ok: true };
}
const VIP_DONE = new Map();
async function vipPaid(payload, uid, pay, free) {
  const id = String(pay.telegram_payment_charge_id || '');
  const old = id && (VIP_DONE.get(id) || await db.dget('payments', id));
  if (old && old.applied) return { ok: true, dup: true, until: old.until };
  const c = await get(uid); if (!c) throw new Error('нет профиля ' + uid);
  const now = Date.now(), until = Math.max(now, c.vip || 0) + (free || VIP_DAYS) * 864e5;
  await db.dset('club', uid, { ...c, vip: until, vipBought: c.vipBought || !free, vgot: true });   // сначала в базу: если не записалось, ничего не меняем
  c.vip = until; c.vipBought = c.vipBought || !free; c.vgot = true;
  if (c.cb && c.cb.t != null && c.eq.back === DEF.back) c.eq.back = CUSTOM;   // рисунок уже есть: рубашка снова на картах
  save(c);
  if (id) { const rec = { id, kind: 'vip', uid, amount: pay.total_amount, at: now, until, refunded: false, applied: true }; await db.dset('payments', id, rec); VIP_DONE.set(id, rec); }
  await vipList(uid, until, !free);
  stat(free ? 'vip_gift' : 'vip_buy');
  if (O.push) O.push(uid, { ev: 'club', me: view(c), toasts: [{ t: `👑 VIP до ${new Date(until).toLocaleDateString('ru', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}`, chips: 0 }] });
  return { ok: true, until };
}
async function vipRefund(uid) {
  const c = await get(uid); if (!c) return 0;
  c.vip = Math.max(0, (c.vip || 0) - VIP_DAYS * 864e5); if (!fullVip(c)) {   // вернули все дни: рамка этого месяца и дорожка VIP в сезоне уходят вместе с ними
    if (c.vip <= Date.now()) c.vip = 0;
    const it = monthFrame(), s = ssRoll(c);
    for (let l = 1; l <= s.v; l++) { const r = ssReward(s.id, l, true); if (r.ch) c.chips = Math.max(0, c.chips - r.ch); else { c.own = c.own.filter(x => x !== r.it); if (c.ttl === r.it) c.ttl = ''; for (const k of ['back', 'frame']) if (c.eq[k] === r.it) c.eq[k] = DEF[k]; } }
    s.v = 0;
    if (it) { c.own = c.own.filter(x => x !== it.id); if (c.eq.frame === it.id) c.eq.frame = DEF.frame; if (c.mnew === it.id) c.mnew = ''; }
  }
  save(c); await vipList(uid, c.vip, false);
  return c.vip;
}
// админ: выдать VIP на days дней (прибавляется к сроку) или снять (days = 0)
async function vipGive(uid, days) {
  const c = await get(uid); if (!c) return { err: 'Игрок не найден: он ещё ни разу не открывал игру' };
  if (days > 0) { const r = await vipPaid('', uid, {}, days); return { ok: true, name: c.name, until: r.until }; }
  c.vip = 0; c.vgot = true; save(c); await vipList(uid, 0, false); stat('vip_take');
  if (O.push) O.push(uid, { ev: 'club', me: view(c) });
  return { ok: true, name: c.name, until: 0 };
}
async function vipUntil(uid) { const c = await get(uid); return (c && c.vip) || 0; }
// кто с VIP: для напоминаний «за 3 дня» и «сегодня последний день» (только купленный VIP, не подарок админа)
async function vipList(uid, until, bought, n = 0, tr = false) {
  let L;
  try { L = (await db.dget('meta', 'vips')) || { u: {} }; }
  catch (e) {   // база не ответила: пустой список не записываем, иначе сотрём остальных
    console.error('vips:', e.message);
    if (n < 20) { const t = setTimeout(() => vipList(uid, (cached(uid) || { vip: until }).vip, bought, n + 1, tr), +process.env.LOAD_RETRY_MS || 30e3); if (t.unref) t.unref(); }
    return;
  }
  if (until > Date.now() && (bought || L.u[uid])) L.u[uid] = { until, b: true, warn: 0, ended: 0, ...(tr ? { tr: 1 } : {}) };
  else delete L.u[uid];   // подарок админа не напоминаем; после возврата всех дней напоминать не о чем
  await db.dset('meta', 'vips', L).catch(e => console.error('vips:', e.message));
}
async function vipSweep(notify) {
  const L = await db.dget('meta', 'vips').catch(() => null); if (!L || !L.u) return;
  const now = Date.now(); let ch = false;
  for (const [uid, v] of Object.entries(L.u)) {
    if (v.tr) {   // пробный VIP: одно напоминание за день до конца, если человек не отключил сообщения
      if (v.until <= now) { delete L.u[uid]; ch = true; }
      else if (v.until - now < 864e5 && !v.warn) { v.warn = v.until; ch = true; const c = await get(uid).catch(() => null); if (c && !c.mute && c.pm !== false && trOn(c)) await notify(uid, 'trial', v.until).catch(() => {}); }
      continue;
    }
    if (v.until > now && v.until - now < 3 * 864e5 && v.warn !== v.until) { v.warn = v.until; ch = true; await notify(uid, 'soon', v.until).catch(() => {}); }
    else if (v.until <= now) { if (v.ended !== v.until) await notify(uid, 'ended', v.until).catch(() => {}); delete L.u[uid]; ch = true; }
  }
  if (ch) await db.dset('meta', 'vips', L).catch(e => console.error('vips:', e.message));
}
// ---------- своя рамка и своё сукно за звёзды: так же, как своя рубашка (входят в VIP) ----------
// рамка: палитра колец c, анимация an (по кругу / вращение / перелив / пульс / без движения), эмодзи e
// сукно: цвет c (из 12 обычных сукон), эмблема e и надпись t в центре стола
const CU = {
  frame: { id: 'frame_custom', n: 'Своя рамка', na: 'Своя рамка не оплачена', price: Math.max(1, +process.env.FRAME_STARS || 150), N: { c: 12, an: 5 }, text: false },
  cloth: { id: 'cloth_custom', n: 'Своё сукно', na: 'Своё сукно не оплачено', price: Math.max(1, +process.env.CLOTH_STARS || 150), N: { c: 12, ae: 5, ab: 4, ar: 4, ax: 4 }, text: true },
  board: { id: 'board_custom', n: 'Своя доска', na: 'Своя доска не оплачена', price: Math.max(1, +process.env.BOARD_STARS || 150), N: { c: 12, ae: 5, ab: 4, ax: 4 }, text: true },   // шахматы, шашки, нарды
  ball: { id: 'ball_custom', n: 'Свой шар', na: 'Свой шар не оплачен', price: Math.max(1, +process.env.BALL_STARS || 150), N: { c: 12, pt: 2, ab: 4 }, text: false },   // боулинг: только вид, вес шара не меняется
  fleet: { id: 'fleet_custom', n: 'Свой флот', na: 'Свой флот не оплачен', price: Math.max(1, +process.env.FLEET_STARS || 150), N: { c: 12, ae: 5 }, text: false },   // морской бой
  cue: { id: 'cue_custom', n: 'Свой кий', na: 'Свой кий не оплачен', price: Math.max(1, +process.env.CUE_STARS || 150), N: { c: 12, pt: 3, ab: 4 }, text: false },   // бильярд: только вид
  tile: { id: 'tile_custom', n: 'Свои карточки', na: 'Свои карточки не оплачены', price: Math.max(1, +process.env.TILE_STARS || 150), N: { c: 12, ae: 5, ab: 4, ar: 4 }, text: false },   // зоркий глаз
};
const CU_DAYS = 30, CU_WORTH = 100000, CU_IC = { frame: '💍', cloth: '🎱', board: '♟️', ball: '🎳', fleet: '⚓', tile: '👁', cue: '🎯' };
// что из своих вещей видят соперники за столом: шар в боулинге и флот в морском бое
const cuTable = c => { const o = {}; if (c && c.eq) { if (c.eq.ball === CU.ball.id) o.ball = cuOf(c, 'ball'); if (c.eq.fleet === CU.fleet.id) o.fleet = cuOf(c, 'fleet'); if (c.eq.cue === CU.cue.id) o.cue = cuOf(c, 'cue'); } return o.ball || o.fleet || o.cue ? o : null; };
const cuKind = id => Object.keys(CU).find(k => CU[k].id === id) || null;
const cuRec = (c, k) => (c && c.cu && c.cu[k]) || null;
const cuOn = (c, k) => { const r = cuRec(c, k); return !!(r && r.saved && ((r.until || 0) > Date.now() || vipOn(c))); };
function cuPub(r, k) { const o = { e: r.e || '' }; for (const f in CU[k].N) o[f] = r[f] | 0; if (CU[k].text) o.t = r.t || ''; return o; }
const cuOf = (c, k) => cuOn(c, k) ? cuPub(cuRec(c, k), k) : null;   // что видят другие
function cuCheck(k, d, free) {
  d = d || {}; const K = CU[k]; if (!K) return { err: 'Нет такого предмета' };
  let t = '';
  if (K.text) {
    t = String(d.t || '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if ([...t].length > CB_TEXT) return { err: `Надпись слишком длинная: не больше ${CB_TEXT} символов` };
    if (/\p{C}/u.test(t.replace(/\u200d/g, ''))) return { err: 'В надписи есть невидимые служебные символы' };
    if (t && require('./userrooms').badName(t, free)) return { err: 'Такую надпись нельзя использовать, придумайте другую' };
  }
  const e = String(d.e || '').normalize('NFC').trim();
  if (e) {
    const parts = [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(e)];
    if (parts.length !== 1 || e.length > 16 || !/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(e)) return { err: 'Эмблема: выберите один эмодзи' };
  }
  const out = { e };
  for (const f in K.N) { const v = Math.floor(+d[f]); out[f] = v >= 0 && v < K.N[f] ? v : 0; }
  if (K.text) out.t = t;
  return { ok: true, d: out };
}
async function cuSet(uid, k, d) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (!Object.hasOwn(CU, k)) return { err: 'Нет такого предмета' };
  const r = cuRec(c, k);
  if (!cuOn(c, k) && !vipOn(c)) return { err: CU[k].na };
  const v = cuCheck(k, d, vipOn(c)); if (!v.ok) return v;
  c.cu = c.cu || {}; c.cu[k] = Object.assign(r || { until: 0 }, v.d, { saved: true, at: Date.now() });
  if (c.cup) delete c.cup[k];
  c.eq[k] = CU[k].id; save(c); stat('cu_edit');
  return { ok: true };
}
async function cuInvoice(uid, k, d) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (!Object.hasOwn(CU, k)) return { err: 'Нет такого предмета' };
  if (!cuOn(c, k)) { const v = cuCheck(k, d, vipOn(c)); if (!v.ok) return v; c.cup = { ...(c.cup || {}), [k]: v.d }; await db.dset('club', uid, c); }
  return { ok: true, payload: `cu:${k}:${uid}`, price: CU[k].price, days: CU_DAYS, renew: cuOn(c, k), n: CU[k].n };
}
async function cuPre(payload, uid, amount, currency) {
  const [, k, who] = String(payload || '').split(':');
  if (!Object.hasOwn(CU, k)) return { err: 'Нет такого предмета' };
  if (who !== uid) return { err: 'Оплатить может только сам игрок' };
  if (currency !== 'XTR' || amount !== CU[k].price) return { err: 'Цена изменилась, откройте оплату ещё раз' };
  const c = await get(uid).catch(() => null); if (!c) return { err: 'Сервер занят, попробуйте через минуту' };
  if (!(c.cup && c.cup[k]) && !(cuRec(c, k) && cuRec(c, k).saved)) return { err: 'Сначала соберите рисунок' };
  return { ok: true };
}
const CU_DONE = new Map();
async function cuPaid(payload, uid, pay, free) {
  const [, k] = String(payload || '').split(':'); if (!CU[k]) throw new Error('нет предмета ' + payload);
  const id = String(pay.telegram_payment_charge_id || '');
  const old = id && (CU_DONE.get(id) || await db.dget('payments', id));
  if (old && old.applied) return { ok: true, dup: true, until: old.until, k };
  const c = await get(uid); if (!c) throw new Error('нет профиля ' + uid);
  const now = Date.now(), base = cuRec(c, k) || {}, fresh = !cuOn(c, k) && c.cup && c.cup[k], design = fresh ? c.cup[k] : base;
  const until = Math.max(now, base.until || 0) + (free || CU_DAYS) * 864e5;
  const next = { ...cuPub(design, k), until, saved: true, at: fresh ? now : (base.at || now), bought: !free || !!base.bought };
  const cu = { ...(c.cu || {}), [k]: next }, cup = { ...(c.cup || {}) }; delete cup[k];
  await db.dset('club', uid, { ...c, cu, cup, eq: { ...c.eq, [k]: CU[k].id } });   // сначала в базу: если не записалось, ничего не меняем
  Object.assign(c, { cu, cup }); c.eq[k] = CU[k].id; save(c);
  if (id) { const rec = { id, kind: 'cu', ck: k, uid, amount: pay.total_amount, at: now, until, refunded: false, applied: true }; await db.dset('payments', id, rec); CU_DONE.set(id, rec); }
  if (O.push) O.push(uid, { ev: 'club', me: view(c), toasts: [{ t: `${CU_IC[k]} ${CU[k].n} до ${new Date(until).toLocaleDateString('ru', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}`, chips: 0 }] });
  return { ok: true, until, k };
}
async function cuRefund(uid, k) {
  const c = await get(uid); const r = cuRec(c, k); if (!r) return;
  r.until = Math.max(0, (r.until || 0) - CU_DAYS * 864e5); if (r.until <= Date.now()) r.until = 0;
  if (!cuOn(c, k) && c.eq[k] === CU[k].id) c.eq[k] = DEF[k];
  save(c);
}
async function cbRefund(uid) {   // звёзды вернули: снимаем оплаченные дни
  const c = await get(uid); if (!c || !c.cb) return;
  c.cb.until = Math.max(0, (c.cb.until || 0) - CB_DAYS * 864e5); if (c.cb.until <= Date.now()) { c.cb.until = 0; if (c.eq.back === CUSTOM) c.eq.back = DEF.back; }
  save(c);
}

// ---------- задания дня: три разные игры, у каждого игрока свой набор ----------
const QP = {
  durak: [{ k: 'play', t: 'Сыграйте 2 партии в дурака', need: 2, r: 25 }, { k: 'win', t: 'Не останьтесь дураком 2 раза', need: 2, r: 40 }],
  chess: [{ k: 'play', t: 'Сыграйте партию в шахматы', need: 1, r: 25 }, { k: 'win', t: 'Выиграйте партию в шахматы', need: 1, r: 45 }],
  mafia: [{ k: 'play', t: 'Сыграйте 2 партии в мафию', need: 2, r: 30 }, { k: 'win', t: 'Победите в мафии', need: 1, r: 40 }],
  billiards: [{ k: 'pot', t: 'Забейте 6 своих шаров в бильярде', need: 6, r: 30 }, { k: 'win', t: 'Выиграйте партию в бильярд', need: 1, r: 45 }],
  nardy: [{ k: 'play', t: 'Сыграйте партию в нарды', need: 1, r: 25 }, { k: 'win', t: 'Выиграйте партию в нарды', need: 1, r: 45 }],
  croc: [{ k: 'play', t: 'Сыграйте в «Крокодил»', need: 1, r: 25 }, { k: 'guess', t: 'Угадайте 5 слов в «Крокодиле»', need: 5, r: 35 }, { k: 'win', t: 'Победите в «Крокодиле»', need: 1, r: 40 }],
  checkers: [{ k: 'play', t: 'Сыграйте партию в шашки', need: 1, r: 25 }, { k: 'win', t: 'Выиграйте партию в шашки', need: 1, r: 45 }],
  sea: [{ k: 'play', t: 'Сыграйте партию в морской бой', need: 1, r: 25 }, { k: 'win', t: 'Победите в морском бою', need: 1, r: 40 }],
  rainbow: [{ k: 'play', t: 'Сыграйте 2 партии в «Радугу»', need: 2, r: 25 }, { k: 'win', t: 'Победите в «Радуге»', need: 1, r: 40 }, { k: 'wild', t: 'Сыграйте 3 «радужные» карты', need: 3, r: 30 }],
  eye: [{ k: 'play', t: 'Сыграйте 2 партии в «Зоркий глаз»', need: 2, r: 25 }, { k: 'win', t: 'Победите в «Зорком глазе»', need: 1, r: 40 }, { k: 'catch', t: 'Заберите 25 карточек в «Зорком глазе»', need: 25, r: 30 }],
  bowling: [{ k: 'strike', t: 'Выбейте 3 страйка', need: 3, r: 30 }, { k: 'score', t: 'Наберите 120 очков в боулинге', need: 120, r: 40, max: true }, { k: 'play', t: 'Сыграйте партию в боулинг', need: 1, r: 25 }]
};
function hash(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function dailyQuests(uid, day) {
  const R = rng(hash(uid + '|' + day)), games = Object.keys(QP);
  for (let i = games.length - 1; i > 0; i--) { const j = R() * (i + 1) | 0; [games[i], games[j]] = [games[j], games[i]]; }
  return games.slice(0, 3).map(g => { const q = QP[g][R() * QP[g].length | 0]; return { id: g + ':' + q.k, g, k: q.k, t: q.t, need: q.need, r: q.r, max: !!q.max, n: 0, done: false }; });
}

// ---------- профиль клуба ----------
let O = { tg: null, push: () => {}, appUrl: '', link: () => '' };   // задаёт server.js через init()
const fresh = (uid, info) => ({
  uid, name: info.name || 'Игрок', photo: info.photo || '', chips: START_CHIPS, streak: 0, best: 0, last: '', seen: '',
  q: null, own: [], eq: { ...DEF }, gp: 0, at: Date.now(), ref: '', refOk: false, refs: 0, crowns: 0, champ: null, wres: null,
  recent: [], calls: null, inc: null, pm: true, mute: false, push: '', rk: 0,
  lg: 0, ach: {}, achd: [], show: [], nopic: false, chats: [], gs: [], fr: [], frq: [], trophies: 0, ls: 0, dly: null, ares: null, dres: null
});
const C = new Map(), loading = new Map(), dirty = new Set(), active = new Map();
let flushT = null;
const BOOT = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);   // этот запуск сервера: по нему видно взносы, оставшиеся от прошлого
function adopt(raw) {   // документ из базы → профиль в памяти (новые поля получают значения по умолчанию)
  const c = { ...fresh(raw.uid, {}), ...raw }; c.eq = { ...DEF, ...(raw.eq || {}) }; c.own = raw.own || []; c.recent = raw.recent || []; c.ach = raw.ach || {}; c.achd = raw.achd || []; c.show = raw.show || []; c.chats = raw.chats || []; c.fr = raw.fr || []; c.frq = raw.frq || []; c.gs = raw.gs || [];
  C.set(c.uid, { c, t: Date.now() });
  if (c.dh && c.dh.b !== BOOT) { c.chips += c.dh.f; delete c.dh; save(c); }   // дуэль оборвалась вместе с сервером: взнос возвращаем
  return c;
}
// info ({ name, photo }) передают при входе игрока: тогда профиль создаётся, если его ещё нет
async function get(uid, info) {
  if (!uid) return null;
  let e = C.get(uid);
  if (!e) {
    if (!loading.has(uid)) loading.set(uid, db.dget('club', uid).finally(() => loading.delete(uid)));
    const d = await loading.get(uid);
    e = C.get(uid);   // пока ждали базу, профиль мог появиться
    if (!e) {
      if (!d && !info) return null;
      if (d) adopt(d);
      else { C.set(uid, { c: fresh(uid, info), t: 0 }); stat('new'); save(C.get(uid).c); }
      e = C.get(uid);
    }
  }
  e.t = Date.now();
  const c = e.c;
  if (info) {
    if (info.name && c.name !== info.name) { c.name = info.name; save(c); }
    if (info.photo != null && c.photo !== info.photo) { c.photo = info.photo; save(c); }
  }
  return c;
}
const cached = uid => (C.get(uid) || {}).c || null;
function save(c) { dirty.add(c.uid); if (!flushT) flushT = setTimeout(flush, 1500); }
async function flush() {
  clearTimeout(flushT); flushT = null;
  const ids = [...dirty]; dirty.clear();
  await Promise.all(ids.map(uid => { const e = C.get(uid); return e && db.dset('club', uid, e.c).catch(err => { console.error('club save:', err.message); dirty.add(uid); }); }));
}
function unlock(c, id) { if (has(c, id)) return false; c.own.push(id); save(c); return true; }
function roll(c) {   // новый день: новые задания
  const d = dayOf(); monthGive(c); ssRoll(c); if (c.tg == null) c.tg = c.gp || 0;   // tg: партии, которые идут в счёт пробного VIP
  if (c.eq && c.eq.back === CUSTOM && !cbOn(c)) { c.eq.back = DEF.back; save(c); }   // срок своей рубашки кончился
  for (const k in CU) if (c.eq && c.eq[k] === CU[k].id && !cuOn(c, k)) { c.eq[k] = DEF[k]; save(c); }   // своя рамка / сукно: срок кончился
  if (!c.q || c.q.day !== d) { c.q = { day: d, list: dailyQuests(c.uid, d), bonus: false }; save(c); }
}
function view(c) {
  roll(c);
  const d = dayOf();
  return {
    uid: c.uid, name: c.name, chips: c.chips, streak: streakLive(c, d), best: c.best, today: d, dayEnd: dayMs(dayAdd(d, 1)),
    q: c.q, qb: QUEST_BONUS, own: CAT.filter(x => has(c, x.id)).map(x => x.id), eq: c.eq, refs: c.refs, refR: REF_BONUS, crowns: c.crowns, champ: c.champ, wres: c.wres,
    mute: c.mute, recent: c.recent.slice(0, 10), streakR: STREAK, supNext: c.sup ? c.sup + SUP_GAP : 0, vip: c.vip || 0, lw: c.lw || '', vipP: VIP_PRICE, vipD: VIP_DAYS,
    cu: Object.fromEntries(Object.keys(CU).map(k => { const r = cuRec(c, k), p = c.cup && c.cup[k]; return [k, r && r.saved ? { ...cuPub(r, k), saved: true, until: r.until || 0 } : p ? { ...p, saved: false, until: 0 } : null]; })), cuP: Object.fromEntries(Object.keys(CU).map(k => [k, CU[k].price])), cuD: CU_DAYS,
    cb: c.cb && c.cb.t != null ? { saved: true, t: c.cb.t, e: c.cb.e, bg: c.cb.bg, ac: c.cb.ac, pt: c.cb.pt, ae: c.cb.ae | 0, ab: c.cb.ab | 0, ar: c.cb.ar | 0, ax: c.cb.ax | 0, until: c.cb.until || 0, next: (c.cb.at || 0) + CB_EDIT } : (c.cbp ? { ...c.cbp, until: 0, next: 0 } : null), cbP: CB_PRICE, cbD: CB_DAYS,
    vfx: c.vfx || 'salute', mnew: c.mnew || '', mf: (monthFrame() || {}).id || '', frz: frzFree(c, d) ? '' : c.frz ? dayAdd(c.frz, FRZ_GAP) : '',
    ssn: ssView(c), sres: c.sres || null, tr: trOn(c), tro: trCan(c) ? (c.trs ? 2 : 1) : 0, trL: trHad(c) ? -1 : Math.max(0, TR_GAMES - (c.tg || 0)), trD: TR_DAYS, ttl: vipOn(c) ? c.ttl || '' : '', ttls: ttlMine(c),
    gnew: c.gnew || [], gf: Object.fromEntries((c.gifts || []).map(g => [g.id, g.n])),
    wn: wnView(c), dl: dlView(c),
    lg: c.lg || 0, ach: c.ach || {}, achd: c.achd || [], show: c.show || [], pic: !c.nopic, chn: (c.chats || []).length, frn: (c.fr || []).length, frq: (c.frq || []).length, trophies: c.trophies || 0, ares: c.ares || null, dres: c.dres || null
  };
}
// Вход в клуб (экран игры открылся): серия входов, награда дня, приглашение
async function visit(uid, info, ref) {
  const c = await get(uid, info); roll(c);
  const d = dayOf(); let daily = null;
  active.set(uid, Date.now());
  if (c.refs) { const o = []; achSet(c, 'refs_10', c.refs, 'max', o); achSet(c, 'refs_25', c.refs, 'max', o); if (o.length) O.push(uid, { ev: 'club', toasts: o, me: view(c) }); }
  let memOut = null;
  // новичок: ещё ни разу не открывал клуб и не играл. В первый день вместо «Награды дня» он видит приветствие, а памятную медаль получает после первой партии
  const first = !c.last && !c.gp && !(await db.played(uid)); if (first) { c.nw = d; save(c); }
  if (Date.now() < MEM_FOUNDER_END && !(c.nw === d && !c.gp)) { const o = []; achSet(c, 'mem_founder', 1, 'add', o); if (o.length) memOut = o; }
  if (c.seen !== d) { c.seen = d; stat('dau'); save(c); }
  if (c.last !== d) {
    const saved = frzSaves(c, d); if (saved) { c.frz = d; stat('frz'); }
    c.streak = saved || c.last === dayAdd(d, -1) ? c.streak + 1 : 1; c.last = d; c.best = Math.max(c.best, c.streak);
    const r = STREAK[(c.streak - 1) % 7] * (vipOn(c) ? 2 : 1); c.chips += r; daily = { day: c.streak, r, vip: vipOn(c), saved };
    if (c.streak >= 7) unlock(c, 'frame_streak');
    const out = []; ssAdd(c, SS_DAY); achSet(c, 'streak_30', c.streak, 'max', out); if (out.length) daily.ach = out;
    save(c);
  }
  c.ls = Date.now();
  // приглашение засчитывается, только если человек новый: профиль клуба только что создан и раньше он не играл
  if (ref && /^tg\d+$/.test(ref) && ref !== uid && !c.ref && c.gp === 0 && Date.now() - c.at < 30 * 60e3) {
    const inv = await get(ref);
    if (inv && !(await db.played(uid))) { c.ref = ref; c.chips += REF_WELCOME; save(c); daily = { ...(daily || {}), welcome: REF_WELCOME, by: inv.name }; stat('refnew'); }
  }
  if (memOut) { if (daily) daily.ach = [...(daily.ach || []), ...memOut]; else daily = { ach: memOut, only: true }; }
  if (first) daily = { ...(daily || {}), first: true, gift: START_CHIPS + ((daily && daily.r) || 0) + ((daily && daily.welcome) || 0), med: Date.now() < MEM_FOUNDER_END ? ACH.find(a => a.id === 'mem_founder').r : 0 };
  if (!c.rk) await rankScan(c);   // один раз: украшения за ранг тем, кто заслужил их до появления клуба
  return { c, daily };
}
async function rankScan(c) {
  c.rk = 1;
  for (const it of CAT.filter(x => x.rank && !has(c, x.id))) {
    try { const u = await db.peekRating(c.uid, it.game); if (u && u.rating >= it.rank) unlock(c, it.id); } catch {}
  }
  save(c);
}
async function buy(uid, id) {
  const c = await get(uid), it = item(id);
  if (!c || !it) return { err: 'Такого предмета нет' };
  if (has(c, id)) return { err: 'Уже в вашей коллекции' };
  if (!it.price) return { err: 'Этот предмет нельзя купить, его можно только заслужить' };
  if (c.chips < it.price) return { err: `Не хватает фишек: нужно ${it.price} 🪙` };
  c.chips -= it.price; c.own.push(id); c.eq[it.kind] = id; save(c); stat('buy');
  return { ok: true };
}
// ---------- подарки друзьям: предмет из коллекции за фишки или VIP за звёзды ----------
const GIFT_OUT = 5, GIFT_IN = 10;   // сколько подарков в день можно подарить и получить
async function giftPair(uid, to) {
  const c = await get(uid), f = to !== uid ? await get(to) : null;
  if (!c || !f) return { err: 'Игрок не найден' };
  if (!(c.fr || []).includes(to) || !(f.fr || []).includes(uid)) return { err: 'Подарки можно дарить только друзьям' };
  if (isBanned(f)) return { err: 'Этому игроку сейчас нельзя подарить подарок' };
  return { c, f };
}
// что уже есть у друга: такие вещи в окне подарка не предлагаем
async function giftInfo(uid, to) {
  const p = await giftPair(uid, to); if (p.err) return p;
  return { ok: true, n: p.f.name, own: CAT.filter(x => x.price && has(p.f, x.id)).map(x => x.id), vipP: VIP_PRICE, vipD: VIP_DAYS, vip: vipOn(p.f) };
}
function giftPut(c, f, id) {   // запись у получателя: от кого, и отметка «ещё не видел»
  const g = { u: c.uid, n: c.name, id, t: Date.now() };
  f.gifts = [g, ...(f.gifts || [])].slice(0, 60); f.gnew = [g, ...(f.gnew || [])].slice(0, 10); save(f);
  if (O.push) O.push(f.uid, { ev: 'club', me: view(f) });
}
async function gift(uid, to, id) {
  const p = await giftPair(uid, to); if (p.err) return p;
  const { c, f } = p, it = item(id), d = dayOf();
  if (!it || !it.price) return { err: 'Этот предмет подарить нельзя' };
  if (has(f, id)) return { err: 'У друга это уже есть, выберите другое' };
  if (c.chips < it.price) return { err: `Не хватает фишек: нужно ${it.price} 🪙` };
  if (!c.gout || c.gout.d !== d) c.gout = { d, n: 0 };
  if (!f.gin || f.gin.d !== d) f.gin = { d, n: 0 };
  if (c.gout.n >= GIFT_OUT) return { err: 'На сегодня подарков достаточно, продолжите завтра' };
  if (f.gin.n >= GIFT_IN) return { err: 'Этому игроку сегодня уже подарили много подарков' };
  c.chips -= it.price; c.gout.n++; f.gin.n++; f.own.push(id); save(c); giftPut(c, f, id); stat('gift');
  if (!f.mute) sendPM(f, `🎁 <b>${esc(c.name)}</b> дарит вам подарок: ${KIND_N[it.kind]} <b>«${esc(it.n)}»</b>!\nПодарок уже в вашей коллекции.`, kbOpen()).catch(() => {});
  return { ok: true, n: f.name };
}
async function giftSeen(uid) { const c = await get(uid); if (c && c.gnew && c.gnew.length) { c.gnew = []; save(c); } return { ok: true }; }
// VIP другу: платит uid, срок получает to; в записи платежа есть оба (для возврата)
async function vipgInvoice(uid, to) { const p = await giftPair(uid, to); return p.err ? p : { ok: true, payload: `vipg:${uid}:${to}`, price: VIP_PRICE, days: VIP_DAYS, n: p.f.name }; }
async function vipgPre(payload, uid, amount, currency) {
  const [, who, to] = String(payload || '').split(':');
  if (who !== uid) return { err: 'Оплатить может только тот, кто дарит' };
  if (currency !== 'XTR' || amount !== VIP_PRICE) return { err: 'Цена изменилась, откройте оплату ещё раз' };
  const f = await get(to).catch(() => null); return f ? { ok: true } : { err: 'Сервер занят, попробуйте через минуту' };
}
async function vipgPaid(payload, uid, pay, free) {
  const id = String(pay.telegram_payment_charge_id || ''), to = String(payload || '').split(':')[2];
  const old = id && (VIP_DONE.get(id) || await db.dget('payments', id));
  if (old && old.applied) return { ok: true, dup: true, until: old.until, to };
  const c = await get(uid), f = await get(to); if (!c || !f) throw new Error('нет профиля для подарка ' + uid + ' → ' + to);
  const r = await vipPaid('', to, {}, free);
  if (id) { const rec = { id, kind: 'vipg', uid, to, amount: pay.total_amount, at: Date.now(), until: r.until, refunded: false, applied: true }; await db.dset('payments', id, rec); VIP_DONE.set(id, rec); }
  giftPut(c, f, 'vip'); stat('gift');
  if (!f.mute) sendPM(f, `🎁 <b>${esc(c.name)}</b> дарит вам <b>👑 VIP</b> на ${free || VIP_DAYS} дней!`, kbOpen()).catch(() => {});
  return { ok: true, until: r.until, to, n: f.name };
}
async function equip(uid, id, kind) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (!id) { if (!Object.hasOwn(DEF, kind)) return { err: 'Нечего снимать' }; c.eq[kind] = DEF[kind]; save(c); return { ok: true }; }
  if (id === CUSTOM) { if (!cbOn(c)) return { err: 'Своя рубашка не оплачена' }; c.eq.back = CUSTOM; save(c); return { ok: true }; }
  { const k = cuKind(id); if (k) { if (!cuOn(c, k)) return { err: CU[k].na }; c.eq[k] = id; save(c); return { ok: true }; } }
  const it = item(id); if (!it || !has(c, id)) return { err: 'Сначала получите этот предмет' };
  c.eq[it.kind] = id; save(c); return { ok: true };
}
// владелец клуба начисляет или забирает фишки (через сервер, чтобы правка не потерялась)
// блокировка игрока администрацией за нарушение правил клуба
const isBanned = c => !!(c && c.ban && (!c.ban.until || c.ban.until > Date.now()));   // until 0 — навсегда
async function ban(uid, why, ms) {
  const c = await get(uid); if (!c) return { err: 'Игрок не найден: он ещё ни разу не открывал игру' };
  c.ban = { at: Date.now(), until: ms > 0 ? Date.now() + ms : 0, why: String(why || '').slice(0, 200) }; save(c); stat('ban');
  return { ok: true, name: c.name, until: c.ban.until };
}
async function unban(uid) {
  const c = await get(uid); if (!c) return { err: 'Игрок не найден' };
  if (!isBanned(c)) return { err: 'Этот игрок не заблокирован' };
  c.ban = null; save(c); return { ok: true, name: c.name };
}
// админ: поиск игроков по части имени или номеру. Список имён читаем из базы не чаще раза в 5 минут (чтения Firestore ограничены)
let FL = null, FLt = 0;
async function allPlayers() {   // все игроки: база плюс свежие данные из памяти
  if (!FL || Date.now() - FLt > 3e5) { FL = await db.dall('club', ['uid', 'name', 'chips', 'vip', 'vtr', 'ban', 'ls', 'at']); FLt = Date.now(); }
  const M = new Map(FL.filter(x => x.uid).map(x => [x.uid, x]));
  for (const [uid, e] of C) M.set(uid, e.c);   // кто заходил недавно: свежие данные из памяти
  return [...M.values()].filter(x => /^tg\d+$/.test(x.uid));
}
const plRow = x => ({ id: x.uid.slice(2), name: x.name, chips: x.chips || 0, vip: vipOn(x) ? x.vip : 0, tr: trOn(x), ban: isBanned(x), banTo: (x.ban && x.ban.until) || 0, banAt: (x.ban && x.ban.at) || 0, ls: x.ls || 0, at: x.at || 0 });
const players = async () => (await allPlayers()).map(plRow);   // для списков в /admin
async function findPlayers(q) {
  const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim(), k = norm(q).replace(/^@/, '');
  const num = k.replace(/^tg/, ''), byNum = /^\d{3,15}$/.test(num);
  const L = (await allPlayers()).filter(x => norm(x.name).includes(k) || (byNum && x.uid === 'tg' + num));
  const rank = x => (x.uid === 'tg' + num ? 0 : norm(x.name) === k ? 1 : norm(x.name).startsWith(k) ? 2 : 3);
  L.sort((a, b) => rank(a) - rank(b) || (b.chips || 0) - (a.chips || 0));
  return { total: L.length, list: L.slice(0, 10).map(plRow) };
}
async function giveChips(uid, n) {
  const c = await get(uid); if (!c) return { err: 'Игрок не найден: он ещё ни разу не открывал игру' };
  const before = c.chips; c.chips = Math.max(0, c.chips + n); save(c); stat('admchips', c.chips - before);
  const d = c.chips - before;
  O.push(uid, { ev: 'club', toasts: [{ t: d >= 0 ? '🎁 Подарок от клуба' : `Списано ${-d} 🪙`, chips: d > 0 ? d : 0 }], me: view(c) });
  return { ok: true, name: c.name, chips: c.chips, d };
}
// ---------- поддержка: одно сообщение в сутки, после ответа владельца можно сразу ----------
const SUP_GAP = 864e5;
async function supLeft(uid) { const c = await get(uid); if (!c) return 0; return Math.max(0, (c.sup || 0) + SUP_GAP - Date.now()); }
async function supMark(uid) { const c = await get(uid); if (c) { c.sup = Date.now(); save(c); } }
async function supReset(uid) { const c = await get(uid); if (c && c.sup) { c.sup = 0; save(c); } }
// цвет фигур в шахматах и шашках: VIP выбирает, выбор запоминается
const PCOL_N = 9;
async function setPcol(uid, k) { const c = await get(uid); if (!c) return; c.pcol = k; save(c); }
// «последнее слово» в мафии: только для VIP, до 60 знаков, без ссылок
const LW_MAX = 60;
function lwOf(c) { return c && vipOn(c) && c.lw ? c.lw : ''; }
async function setLw(uid, text) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  if (!vipOn(c)) return { err: 'Последнее слово доступно с VIP' };
  const t = String(text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if ([...t].length > LW_MAX) return { err: `Не больше ${LW_MAX} знаков` };
  if (/\p{C}/u.test(t.replace(/\u200d/g, ''))) return { err: 'В тексте есть невидимые служебные символы' };
  if (t && require('./userrooms').badName(t, true)) return { err: 'Такую фразу нельзя использовать, придумайте другую' };
  c.lw = t; save(c); return { ok: true };
}
async function setMute(uid, on) { const c = await get(uid); if (!c) return { err: 'Профиль не найден' }; c.mute = !!on; save(c); return { ok: true }; }
// личный чат с ботом открыт (человек нажал /start) или закрыт (бот заблокирован)
async function markPM(uid, ok, info) { const c = await get(uid, info); if (c && c.pm !== ok) { c.pm = ok; save(c); } }

// ---------- задания и конец партии ----------
function progress(c, g, add, out) {
  let ch = false;
  for (const q of c.q.list) {
    if (q.done || q.g !== g || !add[q.k]) continue;
    q.n = q.max ? Math.max(q.n, add[q.k]) : q.n + add[q.k]; ch = true;
    if (q.n >= q.need) { q.n = q.need; q.done = true; c.chips += q.r; stat('quest'); out.push({ t: '✅ Задание выполнено: ' + q.t, chips: q.r }); achTier(c, 'quests', 1, 'add', out); ssAdd(c, SS_QUEST, out); }
  }
  if (ch && !c.q.bonus && c.q.list.every(q => q.done)) { c.q.bonus = true; c.chips += QUEST_BONUS; out.push({ t: '🎁 Все задания дня выполнены', chips: QUEST_BONUS }); ssAdd(c, SS_BONUS, out); }
  return ch;
}
// событие посреди партии: страйк, забитый шар
async function ev(uid, g, add) {
  const c = cached(uid) || await get(uid); if (!c) return;
  roll(c); const out = [];
  if (progress(c, g, add, out)) { save(c); if (out.length) O.push(uid, { ev: 'club', toasts: out, me: view(c) }); }
}
// партия закончилась. r: { res: 'win' | 'loss' | 'draw', extra: { score }, rating, ms: сколько шла }, others: люди за столом [{ uid, name }]
// ---------- победная серия: победы подряд над живыми соперниками ----------
// Партии с компьютером серию не меняют, ничья тоже. С одним и тем же соперником в день засчитывается не больше WN_SAME побед,
// каждая награда выдаётся раз в день: иначе двое друзей могли бы набивать фишки по очереди.
const WN_STEP = [[3, 30], [5, 60], [10, 150]], WN_SAME = 3;
function wnDay(c) {
  const w = c.wn = c.wn || { n: 0, b: 0, d: '', o: {}, p: [] }, d = dayOf();
  if (w.d !== d) { w.d = d; w.o = {}; w.p = []; }
  return w;
}
function wnGame(c, res, peers, real, out) {
  if (!peers.length || res === 'draw') return;
  const w = wnDay(c);
  if (res !== 'win') { if (w.n >= 2) out.push({ t: `⚡ Победная серия прервалась: было ${w.n} подряд` }); w.n = 0; return; }
  if (!real || peers.every(o => (w.o[o.uid] || 0) >= WN_SAME)) return;
  for (const o of peers) w.o[o.uid] = (w.o[o.uid] || 0) + 1;
  w.n++; w.b = Math.max(w.b, w.n);
  const hit = WN_STEP.find(([n]) => n === w.n), pay = hit && !w.p.includes(hit[0]);
  if (pay) { w.p.push(hit[0]); c.chips += hit[1]; stat('wnpay'); stat('wnsum', hit[1]); out.push({ t: `⚡ Победная серия: ${w.n} подряд!`, chips: hit[1] }); return; }
  const nx = WN_STEP.find(([n]) => n > w.n && !w.p.includes(n));
  if (w.n >= 2) out.push({ t: `⚡ Победная серия: ${w.n} подряд` + (nx ? `. До награды ещё ${nx[0] - w.n}` : '') });
}
// ушёл из партии с живыми соперниками: это поражение, серия прерывается
async function wnLeft(uid) {
  const c = cached(uid) || await get(uid); if (!c || !c.wn || !c.wn.n) return;
  const out = []; wnGame(c, 'loss', [{ uid: '' }], true, out); save(c);
  O.push(uid, { ev: 'club', toasts: out, me: view(c) });
}
const wnView = c => { const w = wnDay(c); return { n: w.n, b: w.b, p: w.p, st: WN_STEP, same: WN_SAME }; };
// ---------- дуэли: все вносят поровну, победитель забирает всё ----------
// Сумму выбирает игрок. Она списывается сразу, как он бросил вызов, и до конца партии лежит в c.dh (q: вызов ещё никто не принял).
// Вызов сняли или никто не принял: фишки возвращаются (dlBack). Если сервер перезапустился посреди дуэли,
// при следующей загрузке профиля взнос возвращается (см. adopt).
const DL_FEE = [50, 100, 500, 1000], DL_DAY = +process.env.DL_DAY || 5, DL_PAIR = +process.env.DL_PAIR || 2, DL_GP = process.env.DL_GP != null ? +process.env.DL_GP : 10;
const DL_MED = 2;   // столько побед в день над одним и тем же соперником идёт в медали (у VIP сами партии не ограничены)
function dlDay(c) {
  const x = c.dl = c.dl || { d: '', n: 0, o: {}, w: 0, g: 0 }, d = dayOf();
  if (x.d !== d) { x.d = d; x.n = 0; x.o = {}; }
  return x;
}
// можно ли сыграть дуэль: '' — да, иначе объяснение для игрока
function dlCan(c, fee) {
  const x = dlDay(c);
  if (!Number.isSafeInteger(fee) || fee < 1) return 'Введите целое число фишек, не меньше 1';
  const vip = vipOn(c);   // с VIP нет ни ожидания, ни лимитов
  if (!vip && (c.gp || 0) < DL_GP) return `Игра на фишки откроется после ${DL_GP} партий, а с VIP сразу. У вас ${c.gp || 0}`;
  if (c.dh) return 'У вас уже идёт партия на фишки';
  if (!vip && x.n >= DL_DAY) return `На сегодня игры на фишки закончились: в день можно сыграть ${DL_DAY}, а с VIP сколько угодно. Новые появятся завтра`;
  if (c.chips < fee) return `Не хватает фишек: взнос ${fee}, у вас ${c.chips}`;
  return '';
}
// у каждого свой лимит на одного соперника: у VIP его нет, у игрока без VIP остаётся
const dlFree = (c, o) => vipOn(c) || (dlDay(c).o[o.uid] || 0) < DL_PAIR;
const dlPair = (a, b) => a.uid !== b.uid && dlFree(a, b) && dlFree(b, a);
// вызов брошен (или принят): фишки списываются сразу. '' — готово, иначе объяснение для игрока
function dlHold(c, fee, id) {
  const no = dlCan(c, fee); if (no) return no;
  c.chips -= fee; c.dh = { b: BOOT, id, f: fee, q: 1 }; save(c);
  O.push(c.uid, { ev: 'club', toasts: [], me: view(c) });
  return '';
}
// вызов снят или его никто не принял: фишки возвращаются
async function dlBack(uid, id) {
  const c = cached(uid) || await get(uid); if (!c || !c.dh || c.dh.id !== id || !c.dh.q) return;
  const f = c.dh.f; delete c.dh; c.chips += f; save(c);
  O.push(uid, { ev: 'club', toasts: [{ t: '⚔️ Взнос вернулся', chips: f }], me: view(c) });
}
// взносы уже списаны (L: [{ c — профиль, i — номер вызова }], за столом от 2 до 6 человек): дуэль начинается сразу у всех или ни у кого
function dlStart(L, id, g) {
  const C = L.map(x => x.c); if (C.length < 2 || C.some(c => !c)) return false;
  if (L.some(({ c, i }) => !c.dh || !c.dh.q || c.dh.id !== i || c.dh.f !== C[0].dh.f)) return false;
  if (C.some((c, i) => C.some((o, j) => j > i && !dlPair(c, o)))) return false;
  for (const c of C) {
    const x = dlDay(c), f = c.dh.f; x.n++; for (const o of C) if (o !== c) x.o[o.uid] = (x.o[o.uid] || 0) + 1;
    c.dh = { b: BOOT, id, f, n: C.length, g: g || '', m: C.some(o => o !== c && x.o[o.uid] <= DL_MED) ? 1 : 0 }; save(c);
    O.push(c.uid, { ev: 'club', toasts: [{ t: `⚔️ Партия началась! Победитель заберёт ${f * C.length}` }], me: view(c) });
  }
  stat('duel'); return true;
}
// res: win | loss | draw | void (партия не состоялась). keep: попытка этого дня не тратится
async function dlEnd(uid, id, res, keep) {
  const c = cached(uid) || await get(uid); if (!c || !c.dh || c.dh.id !== id) return;
  const h = c.dh, f = h.f, bank = f * (h.n || 2), x = dlDay(c), out = []; delete c.dh;
  if (res === 'win') c.chips += bank; else if (res !== 'loss') c.chips += f;
  if (res === 'void') { if (keep && x.n > 0) x.n--; } else { x.g++; if (res === 'win') x.w++; }
  out.push(...(res === 'win' ? [{ t: '⚔️ Победа, банк ваш', chips: bank }] : res === 'loss' ? [] : [{ t: '⚔️ Взнос вернулся', chips: f }]));
  dlMedal(c, h, res, out); save(c);
  O.push(uid, { ev: 'club', toasts: out, me: view(c) });
}
// медали за игру на фишки. c.ds — побед подряд, c.dg — в каких играх уже выигрывал
function dlMedal(c, h, res, out) {
  if (res === 'loss') { c.ds = 0; return; }
  if (res !== 'win' || !h.m) return;
  c.ds = (c.ds || 0) + 1; c.dg = c.dg || []; if (h.g && !c.dg.includes(h.g)) c.dg.push(h.g);
  achTier(c, 'bank', 1, 'add', out); achSet(c, 'bank_row', c.ds, 'max', out); achSet(c, 'bank_all', c.dg.length, 'max', out);
  if (h.g === 'durak' && h.n >= 4) achSet(c, 'bank_table', 1, 'add', out);
  if (h.f === 1) achSet(c, 'sec_coin', 1, 'add', out);
}
const dlView = c => { const x = dlDay(c); return { fee: DL_FEE, un: vipOn(c), left: vipOn(c) ? 99 : Math.max(0, DL_DAY - x.n), day: DL_DAY, pair: DL_PAIR, gp: vipOn(c) ? 0 : DL_GP, my: c.gp || 0, w: x.w, g: x.g, on: !!c.dh }; };

async function game(uid, g, r, others) {
  const c = cached(uid) || await get(uid); if (!c) return;
  roll(c); c.gp++; c.gl = g; stat('pg');   // gl: последняя игра, её предлагает бот по /start
  const out = [], pts = PTS[r.res] || 1;
  progress(c, g, { play: 1, win: r.res === 'win' ? 1 : 0, ...(r.extra || {}) }, out);
  addWeek(c, pts);
  const real = r.ms == null || r.ms >= SS_SHORT;   // сданная сразу партия не идёт ни в сезон, ни в счёт пробного VIP
  if (real) c.tg = (c.tg || 0) + 1;
  const sx = real ? ssAdd(c, SS_PTS[r.res] || SS_PTS.loss, out, true) : 0;
  const win = r.res === 'win', x = r.extra || {};
  wnGame(c, r.res, (others || []).filter(o => o.uid && o.uid !== uid), real, out);
  achGrow(c, 'games', c.gp, 1, out);
  c.gw = c.gw || {}; if (r.wins != null) c.gw[g] = Math.max(c.gw[g] || 0, r.wins);   // победы по играм из рейтинга: так ступени учитывают и старые победы
  if (win) { achSet(c, 'first_win', 1, 'add', out); achGrow(c, 'wins', Object.values(c.gw).reduce((s, v) => s + v, 0), 1, out); if (TIERS[g]) achGrow(c, g, r.wins, 1, out); }
  else if (TIERS[g] && r.wins) achGrow(c, g, r.wins, 0, out);
  // секретные
  c.lst = r.res === 'loss' ? (c.lst || 0) + 1 : 0; achSet(c, 'sec_never', c.lst, 'max', out);
  if (r.res === 'draw') achSet(c, 'sec_draw', 1, 'add', out);
  const now = Date.now(), msk = new Date(now + TZ), hh = msk.getUTCHours(), mm = msk.getUTCMinutes();
  if (hh === 0 && mm < 15) achSet(c, 'sec_midnight', 1, 'add', out);
  if (hh === 5) achSet(c, 'sec_dawn', 1, 'add', out);
  const td = dayOf(); c.gd = c.gd && c.gd.d === td ? c.gd : { d: td, n: 0 }; c.gd.n++; achSet(c, 'sec_marathon', c.gd.n, 'max', out);
  if (now < MEM_FOUNDER_END) { const o = []; achSet(c, 'mem_founder', 1, 'add', o); for (const x of o) out.push({ ...x, t: '🏛 Вы среди первых игроков клуба! Медаль «Основатель клуба»' }); }   // новичку — после первой партии
  // памятная: Новый год
  if (now >= MEM_NY_FROM && now < MEM_NY_TO) achSet(c, 'mem_ny2027', 1, 'add', out);
  if (!c.gs.includes(g)) c.gs.push(g); achSet(c, 'all_games', c.gs.length, 'max', out);
  if (win && x.mate && x.mate <= 10) achSet(c, 'chess_fast', 1, 'add', out);
  if (win && x.role === 'sheriff') achSet(c, 'mafia_sheriff', 1, 'add', out);
  if (x.score >= 200) achSet(c, 'bowling_200', 1, 'add', out);
  if (x.fast && x.fast < 1000) achSet(c, 'eye_flash', 1, 'add', out);
  if (x.catches) achSet(c, 'rainbow_catch', x.catches, 'add', out);
  const ap = arenaGame(c, g, r.res, (others || []).length); if (ap) out.push({ t: `🏟 +${ap} ${plural(ap, 'очко', 'очка', 'очков')} в турнире выходных` });
  c.ls = Date.now();
  if (c.ref && !c.refOk) { c.refOk = true; rewardRef(c).catch(e => console.error('ref:', e.message)); }
  for (const o of others || []) if (o.uid && o.uid !== uid) c.recent = [{ u: o.uid, n: o.name, g, t: Date.now() }, ...c.recent.filter(x => x.u !== o.uid)].slice(0, 12);
  if (r.rating != null) for (const it of CAT) if (it.rank && it.game === g && r.rating >= it.rank && unlock(c, it.id)) out.push({ t: `🎁 За ранг открыт предмет: ${KIND_N[it.kind]} «${it.n}»` });
  if (c.chips === 777) achSet(c, 'sec_777', 1, 'add', out);
  save(c);
  O.push(uid, { ev: 'club', toasts: out, me: view(c), wk: pts, sx });
}
async function rewardRef(c) {
  const inv = await get(c.ref); if (!inv) return;
  inv.chips += REF_BONUS; inv.refs++; stat('ref');
  const out = [{ t: `🤝 Первая партия по вашему приглашению: ${c.name}`, chips: REF_BONUS }], fr = inv.refs >= 3 && unlock(inv, 'frame_friend');
  if (fr) out.push({ t: '🎁 Открыта рамка «Душа компании»' });
  achSet(inv, 'refs_10', inv.refs, 'max', out); achSet(inv, 'refs_25', inv.refs, 'max', out);   // лестница приглашений: медали за 10 и 25
  save(inv);
  O.push(inv.uid, { ev: 'club', toasts: out, me: view(inv) });
  if (!inv.mute) await sendPM(inv, `🤝 <b>${esc(c.name)}</b> сыграл(а) первую партию по вашему приглашению.\nНа ваш счёт: <b>+${REF_BONUS} 🪙</b>${fr ? '\n🎁 Три друга в клубе: открыта рамка «Душа компании».' : ''}`, kbOpen());
}

// ---------- неделя ----------
let WK = { id: weekOf(), pts: {}, done: false }, wkDirty = false;
let ready = true;   // false: база при запуске ещё не ответила. Пока так, неделю, турнир и задачу дня не записываем, чтобы не стереть сохранённое
function weekCheck() {
  if (!ready) return;
  const id = weekOf(); if (WK.id === id) return;
  const old = WK; WK = { id, pts: {}, done: false }; wkDirty = true;
  finalize(old).catch(e => console.error('week:', e.message)).then(() => chatsFinalize(old.id)).catch(e => console.error('chats week:', e.message));
}
function addWeek(c, n) {
  weekCheck();
  const e = WK.pts[c.uid] = WK.pts[c.uid] || { n: c.name, p: 0 };
  e.p += n; e.n = c.name; wkDirty = true;
  lgJoin(c);
  if ((c.chats || []).length) chatAdd(c, n).catch(err => console.error('chat add:', err.message));
}

// ---------- рейтинг чата: очки недели участников группы; итоги бот публикует в группе, когда начинается новая неделя ----------
// Участником становится тот, кто открыл игру кнопкой из группы или позвал игру командой в группе. Очки те же, что в лиге недели.
const CH = new Map(), chDirty = new Set(); let chT = null;
const CHAT_MAX = 10;   // в скольких чатах один игрок набирает очки
async function chatGet(id) {
  id = String(id);
  if (CH.has(id)) return CH.get(id);
  const raw = await db.dget('chats', id);
  if (CH.has(id)) return CH.get(id);
  const d = raw || { id, title: '', wid: WK.id, pts: {}, dead: false, at: Date.now() };
  CH.set(id, d); if (!raw) chatSave(d); return d;
}
function chatSave(d) { chDirty.add(d.id); if (!chT) chT = setTimeout(chatFlush, 3000); }
async function chatFlush() {
  clearTimeout(chT); chT = null;
  const ids = [...chDirty]; chDirty.clear();
  await Promise.all(ids.map(id => db.dset('chats', id, CH.get(id)).catch(e => { console.error('chat save:', e.message); chDirty.add(id); })));
}
async function chatJoin(uid, chatId, title) {
  const c = await get(uid); if (!c) return false;   // профиля ещё нет: войдёт в рейтинг, когда откроет игру кнопкой из чата
  chatId = String(chatId);
  const d = await chatGet(chatId);
  if (title && d.title !== String(title).slice(0, 64)) { d.title = String(title).slice(0, 64); chatSave(d); }
  if (d.dead) { d.dead = false; chatSave(d); }
  if ((c.chats || [])[0] !== chatId) { c.chats = [chatId, ...(c.chats || []).filter(x => x !== chatId)].slice(0, CHAT_MAX); save(c); }
  return true;
}
const chatHas = (uid, chatId) => { const c = cached(uid); return !!(c && (c.chats || []).includes(String(chatId))); };
async function chatAdd(c, n) {
  for (const id of c.chats || []) {
    try {
      const d = await chatGet(id); if (d.dead) continue;
      if (d.wid !== WK.id) await chatClose(d);
      const e = d.pts[c.uid] = d.pts[c.uid] || { n: c.name, p: 0, g: 0 };
      e.p += n; e.g = (e.g || 0) + 1; e.n = c.name; chatSave(d);
    } catch (e) { console.error('chat add:', e.message); }
  }
}
const chatRows = d => Object.entries(d.pts || {}).filter(([, e]) => e.p > 0).sort((a, b) => b[1].p - a[1].p);
// неделя чата закончилась: публикуем итоги (если играли хотя бы двое) и обнуляем
async function chatClose(d) {
  const rows = chatRows(d), old = d.wid;
  d.wid = WK.id; d.pts = {}; chatSave(d);
  if (rows.length < 2 || d.dead || !O.tg) return;
  const games = rows.reduce((s, [, e]) => s + (e.g || 0), 0);
  const text = `🏆 <b>Итоги недели в чате${d.title ? ' «' + esc(d.title) + '»' : ''}</b>\n\n` +
    rows.slice(0, 10).map(([, e], i) => `${['🥇', '🥈', '🥉'][i] || (i + 1) + '.'} ${esc(e.n)}: ${e.p} ${plural(e.p, 'очко', 'очка', 'очков')}`).join('\n') +
    `\n\n👑 Лучший игрок чата на этой неделе: <b>${esc(rows[0][1].n)}</b>. Всего партий: ${games}.\nНовая неделя началась, очки обнулились.\nВыбрать игру: /play · рейтинг чата: /top`;
  const r = await O.tg('sendMessage', { chat_id: d.id, parse_mode: 'HTML', text });
  if (r && !r.ok && /kicked|not a member|chat not found|forbidden|deactivated/i.test(r.description || '')) { d.dead = true; chatSave(d); }
  stat('chat_week'); console.log(`Итоги недели ${old} в чате ${d.id}: игроков ${rows.length}`);
}
// новая неделя: итоги во всех чатах прошлой недели
async function chatsFinalize(wid) {
  await chatFlush();
  const L = await db.dfind('chats', 'wid', wid, 5000);
  for (const raw of L) {
    if (!CH.has(raw.id)) CH.set(raw.id, raw);
    const d = CH.get(raw.id); if (d.wid === wid) { await chatClose(d); await sleep(60); }
  }
  await chatFlush();
}
async function chatTop(chatId, uid) {
  const d = await chatGet(chatId); if (d.wid !== WK.id) await chatClose(d);
  await warm(chatRows(d).slice(0, 20).map(([u]) => u));
  return { id: d.id, title: d.title, ends: weekEnd(), rows: chatRows(d).slice(0, 20).map(([u, e]) => ({ n: e.n, p: e.p, g: e.g || 0, me: u === uid, md: showcase(cached(u)), vip: vipOn(cached(u)), fr: (cached(u) || { eq: {} }).eq.frame || '', fd: cuOf(cached(u), 'frame'), ph: picOf(cached(u)) })) };
}
// текст для команды /top в группе
async function chatTopText(chatId) {
  const t = await chatTop(chatId, '');
  const left = Math.max(0, t.ends - Date.now()), dd = Math.floor(left / 864e5), hh = Math.floor(left % 864e5 / 36e5);
  return `🏆 <b>Рейтинг чата за неделю</b>${t.title ? ' · ' + esc(t.title) : ''}\n\n` +
    (t.rows.length ? t.rows.slice(0, 15).map((r, i) => `${['🥇', '🥈', '🥉'][i] || (i + 1) + '.'} ${esc(r.n)}: ${r.p} ${plural(r.p, 'очко', 'очка', 'очков')} · ${r.g} ${plural(r.g, 'партия', 'партии', 'партий')}`).join('\n') : 'На этой неделе здесь ещё никто не набрал очков.') +
    `\n\nДо итогов: ${dd ? dd + ' дн. ' : ''}${hh} ч. Очки идут за партии в любых играх клуба: победа даёт больше всего.\nЧтобы попасть в рейтинг, откройте игру кнопкой из этого чата: /play`;
}
async function chatsOf(uid) {
  const c = await get(uid); if (!c) return [];
  const out = [];
  for (const id of c.chats || []) { try { const d = await chatGet(id); if (!d.dead) out.push(await chatTop(id, uid)); } catch {} }
  return out;
}
async function chatDead(chatId, dead) { const d = await chatGet(chatId); if (d.dead !== dead) { d.dead = dead; chatSave(d); } }
const weekView = lgView;
// фото, рамка и медали берутся из профиля. Кто давно не заходил, того в памяти нет: перед показом таблицы подгружаем (не дольше 1,5 с)
const warm = L => { const n = [...new Set(L)].filter(u => u && !cached(u)); return n.length ? Promise.race([Promise.all(n.map(u => get(u).catch(() => null))), sleep(1500)]) : null; };
async function weekFull(uid) {
  weekCheck(); const e = WK.pts[uid];
  await warm([...(e && e.lg != null ? lgGroup(WK, e) : []), ...Object.entries(WK.pts).filter(([, x]) => x.p > 0).sort((a, b) => b[1].p - a[1].p).slice(0, 10).map(([u]) => u)]);
  return lgView(uid);
}
// итоги недели по группам лиг: призы тройке и десятке, пятёрка поднимается, пятёрка опускается, первый в группе получает корону
async function finalize(W) {
  if (!W || W.done) return;
  W.done = true; await db.dset('weeks', W.id, W);   // сначала отметка, чтобы награды не выдались дважды
  if (!W.groups) { W.groups = { 0: [Object.keys(W.pts)] }; Object.values(W.pts).forEach(e => { e.lg = 0; e.gr = 0; }); }   // неделя до появления лиг
  let total = 0;
  for (const [t, gs] of Object.entries(W.groups)) for (const grp of gs) {
    const tier = +t, l = grp.filter(u => W.pts[u] && W.pts[u].p > 0).sort((x, y) => W.pts[y].p - W.pts[x].p), n = l.length, m = lgMult(tier);
    if (!n) continue; total += n;
    const head = l.slice(0, 3).map((u, i) => `${['🥇', '🥈', '🥉'][i]} ${esc(W.pts[u].n)}: ${W.pts[u].p}`).join('\n');
    for (let i = 0; i < n; i++) {
      const uid = l[i], e = W.pts[uid]; let c = null;
      try { c = await get(uid); } catch {}
      if (!c) continue;
      const prize = i < 3 ? Math.round(LG_PRIZE[i] * m) : i < 10 ? Math.round(LG_TOP10 * m) : 0, out = [];
      const move = i < LG_UP && tier < LEAGUES.length - 1 ? 1 : tier > 0 && n >= 10 && i >= n - LG_DOWN ? -1 : 0;
      c.lg = tier + move; c.chips += prize;
      if (move > 0 && c.lg === LEAGUES.length - 1) achSet(c, 'league_top', 1, 'add', out);
      if (i === 0) { c.crowns++; c.champ = { wk: W.id, place: 1, lg: tier }; unlock(c, 'frame_champ'); }
      c.wres = { wk: W.id, place: i + 1, of: n, p: e.p, prize, lg: tier, to: c.lg, move };
      save(c);
      const L = LEAGUES[tier], N = LEAGUES[c.lg];
      const text = `🏆 <b>Итоги недели · ${L.i} ${L.n} лига</b>\n\nВы на <b>${i + 1} месте</b> из ${n} в своей группе: ${e.p} ${plural(e.p, 'очко', 'очка', 'очков')}.` +
        (prize ? `\nНаграда <b>+${prize} 🪙</b> уже на вашем счёте.` : '') +
        (move > 0 ? `\n⬆️ Вы поднимаетесь в ${N.i} ${N.n} лигу!` : move < 0 ? `\n⬇️ На этой неделе вы в ${N.i} ${N.n} лиге. Отыграйтесь!` : `\nВы остаётесь в ${L.i} ${L.n} лиге.`) +
        (i === 0 ? '\n👑 Первое место в группе: значок «Чемпион недели» и рамка с короной ваши.' : '') +
        `\n\n${head}\n\nНовая неделя началась, очки обнулились. Удачи!`;
      if (await notifyAuto(c, text)) await sleep(50);
    }
  }
  console.log(`Неделя ${W.id}: итоги лиг подведены, участников ${total}`);
}

// =====================================================================================
// ДОСТИЖЕНИЯ: медали за долгие цели, за каждую фишки
// =====================================================================================
// памятные медали: время по Москве
const MEM_FOUNDER_END = Date.UTC(2027, 1, 1) - TZ, MEM_NY_FROM = Date.UTC(2026, 11, 25) - TZ, MEM_NY_TO = Date.UTC(2027, 0, 8) - TZ;
const ACH = [
  { id: 'first_win', i: '🎉', n: 'Первая победа', d: 'Победите в любой игре', need: 1, r: 20 },
  { id: 'wins_10', i: '🏅', n: 'Победитель', d: '10 побед в любых играх', need: 10, r: 50 },
  { id: 'wins_100', i: '🏆', n: 'Легенда клуба', d: '100 побед в любых играх', need: 100, r: 300 },
  { id: 'games_50', i: '🎲', n: 'Завсегдатай', d: 'Сыграйте 50 партий', need: 50, r: 100 },
  { id: 'all_games', i: '🌍', n: 'Мастер на все руки', d: 'Сыграйте во все 11 игр клуба', need: 11, r: 150 },
  { id: 'durak_10', i: '🃏', n: 'Не дурак', d: '10 побед в дураке', need: 10, r: 60 },
  { id: 'chess_10', i: '♛', n: 'Гроссмейстер клуба', d: '10 побед в шахматах', need: 10, r: 60 },
  { id: 'chess_fast', i: '♞', n: 'Блиц-мат', d: 'Поставьте мат за 10 ходов или быстрее', need: 1, r: 80 },
  { id: 'mafia_10', i: '🔪', n: 'Крёстный отец', d: '10 побед в мафии', need: 10, r: 60 },
  { id: 'mafia_sheriff', i: '🕵️', n: 'Комиссар', d: 'Победите, играя комиссаром', need: 1, r: 50 },
  { id: 'billiards_10', i: '🎱', n: 'Король стола', d: '10 побед в бильярде', need: 10, r: 60 },
  { id: 'bowling_turkey', i: '🦃', n: 'Индейка', d: 'Три страйка подряд в боулинге', need: 1, r: 60 },
  { id: 'bowling_200', i: '🎳', n: 'Двести', d: 'Наберите 200 очков в боулинге', need: 1, r: 100 },
  { id: 'eye_10', i: '👀', n: 'Орлиный глаз', d: '10 побед в «Зорком глазе»', need: 10, r: 60 },
  { id: 'eye_flash', i: '⚡', n: 'Молния', d: 'Найдите пару быстрее чем за секунду', need: 1, r: 50 },
  { id: 'rainbow_10', i: '🌈', n: 'Радужный', d: '10 побед в «Радуге»', need: 10, r: 60 },
  { id: 'checkers_10', i: '⚫', n: 'Мастер шашек', d: '10 побед в шашках', need: 10, r: 60 },
  { id: 'sea_10', i: '⚓', n: 'Адмирал', d: '10 побед в морском бою', need: 10, r: 60 },
  { id: 'nardy_10', i: '🎲', n: 'Султан нард', d: '10 побед в нардах', need: 10, r: 60 },
  { id: 'croc_10', i: '🐊', n: 'Художник', d: '10 побед в «Крокодиле»', need: 10, r: 60 },
  { id: 'rainbow_catch', i: '🫵', n: 'Поймал!', d: 'Поймайте 5 забывчивых в «Радуге»', need: 5, r: 50 },
  { id: 'streak_30', i: '📅', n: 'Месяц подряд', d: 'Заходите в клуб 30 дней подряд', need: 30, r: 300 },
  { id: 'quests_30', i: '📋', n: 'Исполнитель', d: 'Выполните 30 заданий дня', need: 30, r: 150 },
  { id: 'friends_3', i: '🤝', n: 'Компанейский', d: 'Добавьте трёх друзей', need: 3, r: 50 },
  { id: 'daily_10', i: '🧩', n: 'Решатель', d: 'Пройдите 10 задач дня', need: 10, r: 100 },
  { id: 'arena_top', i: '🏟', n: 'Призёр турнира', d: 'Войдите в тройку турнира выходных', need: 1, r: 150 },
  { id: 'league_top', i: '💎', n: 'Алмазная лига', d: 'Поднимитесь в Алмазную лигу', need: 1, r: 200 },
  { id: 'refs_10', i: '📣', n: 'Вербовщик', d: 'Пригласите 10 друзей, которые сыграют партию', need: 10, r: 300 },
  { id: 'refs_25', i: '🌟', n: 'Звезда клуба', d: 'Пригласите 25 друзей, которые сыграют партию', need: 25, r: 1000 },
  // ---------- ступени: серебро, золото, алмаз поверх старых медалей (старые остаются бронзой) ----------
  { id: 'bowling_10', i: '🎳', n: 'Мастер дорожки', d: '10 побед в боулинге', need: 10, r: 60 },
  { id: 'durak_50', i: '🃏', n: 'Не дурак', d: '50 побед в дураке', need: 50, r: 200 },
  { id: 'durak_200', i: '🃏', n: 'Не дурак', d: '200 побед в дураке', need: 200, r: 600 },
  { id: 'durak_1000', i: '🃏', n: 'Не дурак', d: '1000 побед в дураке', need: 1000, r: 2000 },
  { id: 'chess_50', i: '♛', n: 'Гроссмейстер клуба', d: '50 побед в шахматах', need: 50, r: 200 },
  { id: 'chess_200', i: '♛', n: 'Гроссмейстер клуба', d: '200 побед в шахматах', need: 200, r: 600 },
  { id: 'chess_1000', i: '♛', n: 'Гроссмейстер клуба', d: '1000 побед в шахматах', need: 1000, r: 2000 },
  { id: 'mafia_50', i: '🔪', n: 'Крёстный отец', d: '50 побед в мафии', need: 50, r: 200 },
  { id: 'mafia_200', i: '🔪', n: 'Крёстный отец', d: '200 побед в мафии', need: 200, r: 600 },
  { id: 'mafia_1000', i: '🔪', n: 'Крёстный отец', d: '1000 побед в мафии', need: 1000, r: 2000 },
  { id: 'billiards_50', i: '🎱', n: 'Король стола', d: '50 побед в бильярде', need: 50, r: 200 },
  { id: 'billiards_200', i: '🎱', n: 'Король стола', d: '200 побед в бильярде', need: 200, r: 600 },
  { id: 'billiards_1000', i: '🎱', n: 'Король стола', d: '1000 побед в бильярде', need: 1000, r: 2000 },
  { id: 'bowling_50', i: '🎳', n: 'Мастер дорожки', d: '50 побед в боулинге', need: 50, r: 200 },
  { id: 'bowling_w200', i: '🎳', n: 'Мастер дорожки', d: '200 побед в боулинге', need: 200, r: 600 },
  { id: 'bowling_1000', i: '🎳', n: 'Мастер дорожки', d: '1000 побед в боулинге', need: 1000, r: 2000 },
  { id: 'eye_50', i: '👀', n: 'Орлиный глаз', d: '50 побед в «Зорком глазе»', need: 50, r: 200 },
  { id: 'eye_200', i: '👀', n: 'Орлиный глаз', d: '200 побед в «Зорком глазе»', need: 200, r: 600 },
  { id: 'eye_1000', i: '👀', n: 'Орлиный глаз', d: '1000 побед в «Зорком глазе»', need: 1000, r: 2000 },
  { id: 'rainbow_50', i: '🌈', n: 'Радужный', d: '50 побед в «Радуге»', need: 50, r: 200 },
  { id: 'rainbow_200', i: '🌈', n: 'Радужный', d: '200 побед в «Радуге»', need: 200, r: 600 },
  { id: 'rainbow_1000', i: '🌈', n: 'Радужный', d: '1000 побед в «Радуге»', need: 1000, r: 2000 },
  { id: 'checkers_50', i: '⚫', n: 'Мастер шашек', d: '50 побед в шашках', need: 50, r: 200 },
  { id: 'checkers_200', i: '⚫', n: 'Мастер шашек', d: '200 побед в шашках', need: 200, r: 600 },
  { id: 'checkers_1000', i: '⚫', n: 'Мастер шашек', d: '1000 побед в шашках', need: 1000, r: 2000 },
  { id: 'sea_50', i: '⚓', n: 'Адмирал', d: '50 побед в морском бою', need: 50, r: 200 },
  { id: 'sea_200', i: '⚓', n: 'Адмирал', d: '200 побед в морском бою', need: 200, r: 600 },
  { id: 'sea_1000', i: '⚓', n: 'Адмирал', d: '1000 побед в морском бою', need: 1000, r: 2000 },
  { id: 'nardy_50', i: '🎲', n: 'Султан нард', d: '50 побед в нардах', need: 50, r: 200 },
  { id: 'nardy_200', i: '🎲', n: 'Султан нард', d: '200 побед в нардах', need: 200, r: 600 },
  { id: 'nardy_1000', i: '🎲', n: 'Султан нард', d: '1000 побед в нардах', need: 1000, r: 2000 },
  { id: 'croc_50', i: '🐊', n: 'Художник', d: '50 побед в «Крокодиле»', need: 50, r: 200 },
  { id: 'croc_200', i: '🐊', n: 'Художник', d: '200 побед в «Крокодиле»', need: 200, r: 600 },
  { id: 'croc_1000', i: '🐊', n: 'Художник', d: '1000 побед в «Крокодиле»', need: 1000, r: 2000 },
  { id: 'wins_500', i: '🏆', n: 'Чемпион клуба', d: '500 побед в любых играх', need: 500, r: 1000 },
  { id: 'wins_2000', i: '🏆', n: 'Бессмертный', d: '2000 побед в любых играх', need: 2000, r: 3000 },
  { id: 'games_250', i: '🎲', n: 'Старожил', d: 'Сыграйте 250 партий', need: 250, r: 300 },
  { id: 'games_1000', i: '🎲', n: 'Ветеран', d: 'Сыграйте 1000 партий', need: 1000, r: 1000 },
  { id: 'games_5000', i: '🎲', n: 'Живая легенда', d: 'Сыграйте 5000 партий', need: 5000, r: 3000 },
  { id: 'quests_100', i: '📋', n: 'Исполнитель', d: 'Выполните 100 заданий дня', need: 100, r: 300 },
  { id: 'quests_300', i: '📋', n: 'Исполнитель', d: 'Выполните 300 заданий дня', need: 300, r: 800 },
  { id: 'quests_1000', i: '📋', n: 'Исполнитель', d: 'Выполните 1000 заданий дня', need: 1000, r: 2000 },
  { id: 'daily_50', i: '🧩', n: 'Решатель', d: 'Пройдите 50 задач дня', need: 50, r: 300 },
  { id: 'daily_150', i: '🧩', n: 'Решатель', d: 'Пройдите 150 задач дня', need: 150, r: 800 },
  { id: 'daily_365', i: '🧩', n: 'Решатель', d: 'Пройдите 365 задач дня', need: 365, r: 2000 },
  // ---------- игра на фишки: считаются победы над живыми соперниками, с одним и тем же не больше DL_MED в день ----------
  { id: 'bank_5', i: '🏦', n: 'Хозяин банка', d: 'Выиграйте 5 партий на фишки', need: 5, r: 50 },
  { id: 'bank_25', i: '🏦', n: 'Хозяин банка', d: 'Выиграйте 25 партий на фишки', need: 25, r: 150 },
  { id: 'bank_100', i: '🏦', n: 'Хозяин банка', d: 'Выиграйте 100 партий на фишки', need: 100, r: 400 },
  { id: 'bank_500', i: '🏦', n: 'Хозяин банка', d: 'Выиграйте 500 партий на фишки', need: 500, r: 1500 },
  { id: 'bank_table', i: '💰', n: 'Большой стол', d: 'Возьмите банк в дураке, когда за столом 4 игрока или больше', need: 1, r: 100 },
  { id: 'bank_row', i: '🔥', n: 'Три банка подряд', d: 'Выиграйте три партии на фишки подряд', need: 3, r: 100 },
  { id: 'bank_all', i: '⚔️', n: 'Принимаю любой вызов', d: 'Выиграйте на фишки в дураке, шахматах, шашках, бильярде и морском бое', need: 5, r: 200 },
  // ---------- секретные: условие видно только после получения ----------
  { id: 'sec_never', i: '✊', n: 'Не сдаюсь', d: 'Проиграйте 10 партий подряд и не бросайте играть', need: 10, r: 200, secret: true },
  { id: 'sec_draw', i: '🤝', n: 'Мирный договор', d: 'Сыграйте вничью', need: 1, r: 100, secret: true },
  { id: 'sec_midnight', i: '🌙', n: 'Полуночник', d: 'Закончите партию с 00:00 до 00:15 по Москве', need: 1, r: 150, secret: true },
  { id: 'sec_dawn', i: '🌅', n: 'Ранняя пташка', d: 'Сыграйте партию с 5 до 6 утра по Москве', need: 1, r: 150, secret: true },
  { id: 'sec_marathon', i: '🏃', n: 'Марафонец', d: 'Сыграйте 30 партий за один день', need: 30, r: 300, secret: true },
  { id: 'sec_777', i: '🎰', n: 'Джекпот', d: 'Закончите партию, когда у вас ровно 777 фишек', need: 1, r: 77, secret: true },
  { id: 'sec_coin', i: '🪙', n: 'С одной фишки', d: 'Выиграйте партию со взносом в одну фишку', need: 1, r: 100, secret: true },
  // ---------- памятные: получить можно только в своё время, потом никогда ----------
  { id: 'mem_founder', i: '🏛', n: 'Основатель клуба', d: 'Были в клубе до 1 февраля 2027 года', need: 1, r: 300, mem: true, from: 0, to: MEM_FOUNDER_END },
  { id: 'mem_ny2027', i: '🎄', n: 'Новый год 2027', d: 'Сыграйте партию с 25 декабря по 7 января', need: 1, r: 300, mem: true, from: MEM_NY_FROM, to: MEM_NY_TO }
];
// ступени: бронза (старая медаль) → серебро → золото → алмаз
const TIERS = { wins: ['wins_10', 'wins_100', 'wins_500', 'wins_2000'], games: ['games_50', 'games_250', 'games_1000', 'games_5000'], quests: ['quests_30', 'quests_100', 'quests_300', 'quests_1000'], daily: ['daily_10', 'daily_50', 'daily_150', 'daily_365'], bank: ['bank_5', 'bank_25', 'bank_100', 'bank_500'] };
for (const g of ['durak','chess','mafia','billiards','bowling','eye','rainbow','checkers','sea','nardy','croc']) TIERS[g] = [g + '_10', g + '_50', g + '_200', g + '_1000'];
TIERS.bowling[2] = 'bowling_w200';   // bowling_200 — старая медаль «Двести» (200 очков), её не трогаем
for (const [grp, ids] of Object.entries(TIERS)) ids.forEach((id, k) => { const a = ACH.find(x => x.id === id); if (a) { a.grp = grp; a.tier = k + 1; } });
const TIER_N = ['', 'Бронза', 'Серебро', 'Золото', 'Алмаз'];
const achTier = (c, grp, v, mode, out) => { for (const id of TIERS[grp]) achSet(c, id, v, mode, out); };
// прогресс ступени: не меньше, чем было, плюс 1 за эту победу; v — настоящий счёт, если он известен
const achGrow = (c, grp, v, add, out) => { for (const id of TIERS[grp]) achSet(c, id, Math.max(v || 0, ((c.ach || {})[id] || 0) + add), 'max', out); };
// ---------- редкость: у скольких игроков есть медаль ----------
let ACNT = {}, PLN = 0, acAt = 0;
async function achCountLoad() {
  try {
    ACNT = (await db.dget('meta', 'achcnt')) || {};
    if (!ACNT._v) {   // один раз пересчитываем медали, полученные до появления счётчика
      const all = await db.dall('club', ['achd']), n = { _v: 1 };
      for (const c of all) for (const id of c.achd || []) n[id] = (n[id] || 0) + 1;
      await db.dset('meta', 'achcnt', n); ACNT = n;
    }
    PLN = (await db.dcount('club', 'gp')) || PLN; acAt = Date.now();
  } catch (e) { console.error('ach count:', e.message); }
}
// доля игроков с медалью, в процентах (игроки — кто сыграл хотя бы одну партию)
function achPct() { const t = Math.max(PLN, 1), o = {}; for (const a of ACH) o[a.id] = Math.min(100, Math.round((ACNT[a.id] || 0) / t * 1000) / 10); return o; }
// список медалей для игрока: секретные без условия, пока не получены
function achList(c) { const d = new Set((c && c.achd) || []); return ACH.map(a => a.secret && !d.has(a.id) ? { id: a.id, i: '❓', n: 'Секретная медаль', d: 'Условие откроется, когда вы её получите', need: 1, r: a.r, secret: true } : a); }
// mode: 'add' прибавить, 'max' — прогресс равен значению (серия, число друзей)
function achSet(c, id, v, mode, out) {
  const a = ACH.find(x => x.id === id); if (!a || !v) return;
  c.ach = c.ach || {}; c.achd = c.achd || [];
  if (c.achd.includes(id)) return;
  const cur = c.ach[id] || 0, n = Math.min(a.need, mode === 'max' ? Math.max(cur, v) : cur + v);
  if (n === cur) return;
  c.ach[id] = n; save(c);
  if (n >= a.need) {
    c.achd.push(id); c.chips += a.r; stat('ach');
    ACNT[id] = (ACNT[id] || 0) + 1; Promise.resolve(db.dinc('meta', 'achcnt', { [id]: 1 })).catch(e => console.error('ach count:', e.message));
    const t = a.secret ? `🤫 Секретная медаль «${a.n}»` : a.mem ? `🏛 Памятная медаль «${a.n}»` : a.tier > 1 ? `🏅 «${a.n}»: ${TIER_N[a.tier].toLowerCase()}` : `🏅 Достижение «${a.n}»`;
    if (out) out.push({ t, chips: a.r, ach: id });
  }
}
// ---------- витрина: до 3 медалей, которые видят другие игроки ----------
const SHOW_MAX = 3;
// фото из Telegram в общих рейтингах: показывается всем, пока игрок сам не скрыл его (nopic). Старое поле pic больше не читается
const picOf = c => (c && !c.nopic && c.photo) || '';
async function picSet(uid, on) { const c = await get(uid); if (!c) return { err: 'Профиль не найден' }; c.nopic = !on; save(c); return { ok: true }; }
async function showSet(uid, ids) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  const L = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
  if (L.length > SHOW_MAX) return { err: `На витрине помещается ${SHOW_MAX} медали` };
  if (L.some(id => !(c.achd || []).includes(id))) return { err: 'Сначала получите эту медаль' };
  c.show = L; save(c); return { ok: true };
}
// что показать о игроке другим: медали с витрины [значок, название], кубки турниров, короны чемпиона недели
function showcase(c) {
  if (!c) return null;
  const s = (c.show || []).map(id => ACH.find(a => a.id === id)).filter(Boolean).map(a => [a.i, a.tier ? `${a.n} · ${TIER_N[a.tier]}` : a.n, a.tier || 0]);
  const t = c.trophies || 0, k = c.crowns || 0;
  return s.length || t || k ? { s, t, k } : null;
}
// событие из игры (три страйка подряд): сразу показать в приложении
async function achEv(uid, id, v = 1) {
  const c = cached(uid) || await get(uid); if (!c) return;
  const out = []; achSet(c, id, v, 'add', out);
  if (out.length) O.push(uid, { ev: 'club', toasts: out, me: view(c) });
}

// =====================================================================================
// ЛИГИ НЕДЕЛИ: группы до 25 игроков одной лиги. Пятёрка лучших поднимается, пятёрка худших опускается.
// =====================================================================================
const LEAGUES = [{ n: 'Бронзовая', i: '🥉' }, { n: 'Серебряная', i: '🥈' }, { n: 'Золотая', i: '🥇' }, { n: 'Сапфировая', i: '🔷' }, { n: 'Рубиновая', i: '♦️' }, { n: 'Алмазная', i: '💎' }];
const LG_SIZE = 25, LG_UP = 5, LG_DOWN = 5, LG_PRIZE = [200, 120, 80], LG_TOP10 = 30;
const lgMult = t => 1 + t * .25;   // в лиге выше и призы выше
function lgJoin(c) {   // первые очки недели: место в группе своей лиги
  WK.groups = WK.groups || {};
  const e = WK.pts[c.uid]; if (e.lg != null) return;
  const t = Math.max(0, Math.min(LEAGUES.length - 1, c.lg || 0)), gs = WK.groups[t] = WK.groups[t] || [];
  let gi = gs.findIndex(g => g.length < LG_SIZE); if (gi < 0) { gs.push([]); gi = gs.length - 1; }
  gs[gi].push(c.uid); e.lg = t; e.gr = gi;
}
function lgGroup(W, e) { return ((W.groups || {})[e.lg] || [])[e.gr] || []; }
function lgView(uid) {
  weekCheck();
  const e = WK.pts[uid], c = cached(uid), tier = e && e.lg != null ? e.lg : (c ? c.lg || 0 : 0);
  const row = u => { const x = WK.pts[u] || { n: '?', p: 0 }; return { n: x.n, p: x.p, me: u === uid, fr: (cached(u) || { eq: {} }).eq.frame || '', fd: cuOf(cached(u), 'frame'), md: showcase(cached(u)), vip: vipOn(cached(u)), ph: picOf(cached(u)) }; };
  const grp = e && e.lg != null ? lgGroup(WK, e).slice().sort((a, b) => (WK.pts[b] || {}).p - (WK.pts[a] || {}).p) : [];
  const all = Object.entries(WK.pts).filter(([, x]) => x.p > 0).sort((a, b) => b[1].p - a[1].p);
  const m = lgMult(tier);
  return {
    id: WK.id, ends: weekEnd(), pts: PTS, tier, league: LEAGUES[tier], next: LEAGUES[tier + 1] || null, prev: LEAGUES[tier - 1] || null,
    group: grp.map(row), place: grp.indexOf(uid) + 1 || null, of: grp.length,
    up: tier < LEAGUES.length - 1 ? LG_UP : 0, down: tier > 0 && grp.length >= 10 ? LG_DOWN : 0,
    prize: LG_PRIZE.map(p => Math.round(p * m)), top10: Math.round(LG_TOP10 * m),
    global: all.slice(0, 10).map(([u]) => row(u)), gplace: all.findIndex(([u]) => u === uid) + 1 || null, gof: all.length,
    me: e ? { p: e.p } : null
  };
}

// =====================================================================================
// ДРУЗЬЯ: заявка тому, с кем уже играли; видно, кто где, и можно сесть за его стол
// =====================================================================================
const FR_MAX = 100, FR_DAY = 20, FR_NO = 7 * 864e5;   // FR_NO: сколько ждать после отказа
async function friendAdd(uid, to) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  c.fr = c.fr || []; c.frq = c.frq || [];
  if (to === uid) return { err: 'Это вы' };
  if (c.fr.includes(to)) return { ok: true, already: true };
  if (c.frq.some(x => x.u === to)) return friendAnswer(uid, to, true);   // он уже звал вас: просто дружим
  if (!c.recent.some(r => r.u === to)) return { err: 'Добавить можно тех, с кем вы уже играли' };
  const f = await get(to); if (!f) return { err: 'Игрок не найден' };
  f.frq = f.frq || []; f.fr = f.fr || [];
  if (f.frq.some(x => x.u === uid)) return { ok: true, sent: true };   // заявка уже ждёт ответа: второй раз не беспокоим
  if (((f.frno || {})[uid] || 0) > Date.now() - FR_NO) return { err: 'Этот игрок пока не принял заявку. Повторить можно через неделю' };
  const d = dayOf(); if (!c.frd || c.frd.d !== d) c.frd = { d, n: 0 };
  if (c.frd.n >= FR_DAY) return { err: 'На сегодня заявок достаточно' };
  if (c.frno) delete c.frno[to];
  if (f.fr.length >= FR_MAX || c.fr.length >= FR_MAX) return { err: 'Список друзей заполнен' };
  f.frq.unshift({ u: uid, n: c.name, t: Date.now() }); f.frq = f.frq.slice(0, 30);
  c.frd.n++; save(c); save(f); stat('frreq');
  O.push(to, { ev: 'club', toasts: [{ t: `👥 ${c.name} хочет добавить вас в друзья` }], me: view(f) });
  if (!f.mute) sendPM(f, `👥 <b>${esc(c.name)}</b> хочет добавить вас в друзья в Kwazar Games. Принять заявку можно в разделе «Друзья».`, kbOpen()).catch(() => {});
  return { ok: true, sent: true };
}
async function friendAnswer(uid, from, ok) {
  const c = await get(uid); if (!c) return { err: 'Профиль не найден' };
  c.frq = c.frq || []; c.fr = c.fr || [];
  const k = c.frq.findIndex(x => x.u === from); if (k < 0) return { err: 'Заявка не найдена' };
  if (!ok) {
    const old = Date.now() - FR_NO; c.frno = Object.fromEntries(Object.entries(c.frno || {}).filter(([, t]) => t > old).slice(-49)); c.frno[from] = Date.now();
    c.frq.splice(k, 1); save(c); return { ok: true };
  }
  const f = await get(from); if (!f) { c.frq.splice(k, 1); save(c); return { err: 'Игрок не найден' }; }
  f.fr = f.fr || [];
  if (!c.fr.includes(from) && (c.fr.length >= FR_MAX || f.fr.length >= FR_MAX)) return { err: 'Список друзей заполнен' };
  const k2 = c.frq.findIndex(x => x.u === from); if (k2 >= 0) c.frq.splice(k2, 1);
  if (!c.fr.includes(from)) c.fr.push(from);
  if (!f.fr.includes(uid)) f.fr.push(uid);
  const out1 = [], out2 = [];
  achSet(c, 'friends_3', c.fr.length, 'max', out1); achSet(f, 'friends_3', f.fr.length, 'max', out2);
  save(c); save(f); stat('friend');
  O.push(from, { ev: 'club', toasts: [{ t: `👥 ${c.name} теперь ваш друг` }, ...out2], me: view(f) });
  return { ok: true, toasts: out1 };
}
async function friendDel(uid, f) {
  const c = await get(uid), x = await get(f); if (!c) return { err: 'Профиль не найден' };
  c.fr = (c.fr || []).filter(u => u !== f); save(c);
  if (x) { x.fr = (x.fr || []).filter(u => u !== uid); save(x); }
  return { ok: true };
}
async function friendsView(uid) {
  const c = await get(uid); if (!c) return { list: [], req: [] };
  const now = Date.now(), list = [];
  for (const f of c.fr || []) {
    let x = null; try { x = await get(f); } catch {}
    if (!x) continue;
    const pr = O.presence ? O.presence(f) : null, act = active.get(f);
    list.push({ u: f, n: x.name, fr: x.eq.frame || '', fd: cuOf(x, 'frame'), md: showcase(x), vip: vipOn(x), ph: x.photo || '', at: pr, club: !pr && act && now - act < 5 * 60e3, ls: Math.max(x.ls || 0, act || 0) });
  }
  list.sort((a, b) => (!!b.at - !!a.at) || (!!b.club - !!a.club) || b.ls - a.ls);
  return { list, req: (c.frq || []).slice(0, 30), recent: c.recent.filter(r => !(c.fr || []).includes(r.u)).slice(0, 10) };
}

// =====================================================================================
// ТУРНИР ВЫХОДНЫХ (арена): суббота 19:00–20:00 по Москве, игра меняется каждую неделю.
// Любая доигранная партия этой игры в это время приносит очки: победа над людьми 3, над ботами 2, ничья 1,
// и +1 за каждую победу подряд после первой. Записаться можно заранее, тогда бот напомнит за полчаса.
// =====================================================================================
const AR_GAMES = ['durak', 'rainbow', 'chess', 'eye', 'checkers', 'sea', 'nardy'], AR_HOUR = 19, AR_LEN = 60 * 60e3, AR_PRIZE = [500, 300, 200], AR_TOP10 = 100;
const AR_GN = { durak: 'Дурак', rainbow: 'Радуга', chess: 'Шахматы', eye: 'Зоркий глаз', checkers: 'Шашки', sea: 'Морской бой', nardy: 'Нарды' };
function arenaOf(t = Date.now()) {
  const id = weekOf(t), n = +id.slice(-2), mon = weekEnd(t) - 7 * 864e5, start = mon + 5 * 864e5 + AR_HOUR * 3600e3;
  return { id, g: AR_GAMES[n % AR_GAMES.length], start, end: start + AR_LEN };
}
let AR = { ...arenaOf(), reg: {}, pts: {}, done: false, remind: false }, arDirty = false;
function arenaCheck() {
  if (!ready) return;
  const a = arenaOf(); if (AR.id === a.id) return;
  const old = AR; AR = { ...a, reg: {}, pts: {}, done: false, remind: false }; arDirty = true;
  arenaFinish(old).catch(e => console.error('arena:', e.message));
}
function arenaLive(t = Date.now()) { arenaCheck(); return t >= AR.start && t < AR.end; }
async function arenaReg(uid) {
  const c = await get(uid); if (!c) return { err: 'Турнир доступен игрокам из Telegram' };
  arenaCheck(); if (Date.now() >= AR.end) return { err: 'Турнир этой недели уже прошёл' };
  AR.reg[uid] = { n: c.name, t: Date.now() }; arDirty = true; stat('arreg');
  return { ok: true };
}
function arenaGame(c, g, res, people) {
  if (!arenaLive() || AR.g !== g) return 0;
  const e = AR.pts[c.uid] = AR.pts[c.uid] || { n: c.name, p: 0, gp: 0, w: 0, st: 0 };
  AR.reg[c.uid] = AR.reg[c.uid] || { n: c.name, t: Date.now() };
  let p = 0;
  if (res === 'win') { p = people > 1 ? 3 : 2; if (e.st > 0) p += 1; e.st++; e.w++; } else { if (res === 'draw') p = 1; e.st = 0; }
  e.p += p; e.gp++; e.n = c.name; arDirty = true;
  return p;
}
function arenaView(uid) {
  arenaCheck();
  const now = Date.now(), l = Object.entries(AR.pts).sort((a, b) => b[1].p - a[1].p || b[1].w - a[1].w), i = l.findIndex(([u]) => u === uid);
  return {
    id: AR.id, g: AR.g, gn: AR_GN[AR.g], start: AR.start, end: AR.end, now, state: now < AR.start ? 'soon' : now < AR.end ? 'live' : 'over',
    reg: !!AR.reg[uid], regs: Object.keys(AR.reg).length, prize: AR_PRIZE, top10: AR_TOP10,
    top: l.slice(0, 20).map(([u, e]) => ({ n: e.n, p: e.p, w: e.w, gp: e.gp, st: e.st, me: u === uid, fr: (cached(u) || { eq: {} }).eq.frame || '', fd: cuOf(cached(u), 'frame'), md: showcase(cached(u)), vip: vipOn(cached(u)) })),
    me: i >= 0 ? { place: i + 1, ...AR.pts[uid] } : null, of: l.length
  };
}
async function arenaFinish(A) {
  if (!A || A.done) return;
  A.done = true; await db.dset('arena', A.id, A);
  const l = Object.entries(A.pts).filter(([, e]) => e.gp > 0).sort((a, b) => b[1].p - a[1].p || b[1].w - a[1].w);
  if (!l.length) return;
  console.log(`Турнир ${A.id}: итоги, участников ${l.length}`);
  const medal = ['🥇', '🥈', '🥉'], head = l.slice(0, 3).map(([, e], i) => `${medal[i]} ${esc(e.n)}: ${e.p}`).join('\n');
  for (let i = 0; i < l.length; i++) {
    const [uid, e] = l[i]; let c = null; try { c = await get(uid); } catch {}
    if (!c) continue;
    const prize = i < 3 ? AR_PRIZE[i] : i < 10 ? AR_TOP10 : 0, out = [];
    c.chips += prize; if (i < 3) { c.trophies = (c.trophies || 0) + 1; achSet(c, 'arena_top', 1, 'add', out); }
    c.ares = { id: A.id, g: A.g, place: i + 1, of: l.length, p: e.p, prize }; save(c);
    if (!c.mute) { await sendPM(c, `🏟 <b>Турнир выходных: ${AR_GN[A.g]}</b>\n\nВы на <b>${i + 1} месте</b> из ${l.length}: ${e.p} ${plural(e.p, 'очко', 'очка', 'очков')}, побед ${e.w}.` + (prize ? `\nНаграда <b>+${prize} 🪙</b> на вашем счёте.` : '') + (i < 3 ? '\n🏆 Кубок турнира в вашем профиле.' : '') + `\n\n${head}\n\nСледующий турнир в субботу в ${AR_HOUR}:00 по Москве.`, kbOpen()); await sleep(50); }
  }
}
async function arenaJob() {
  arenaCheck();
  const now = Date.now();
  if (!AR.remind && now >= AR.start - 35 * 60e3 && now < AR.start) {   // напоминание записавшимся за полчаса
    AR.remind = true; arDirty = true;
    for (const uid of Object.keys(AR.reg)) {
      const c = await get(uid).catch(() => null); if (!c || c.mute) continue;
      if (await sendPM(c, `🏟 <b>Турнир выходных через 30 минут!</b>\nИгра: ${AR_GN[AR.g]}. С ${AR_HOUR}:00 до ${AR_HOUR + 1}:00 по Москве каждая победа приносит очки, тройка получает кубок и до ${AR_PRIZE[0]} 🪙.`, kbOpen())) await sleep(50);
    }
  }
  if (!AR.done && now >= AR.end + 60e3) { const A = AR; await arenaFinish(A); arDirty = true; }
}

// =====================================================================================
// ЗАДАЧА ДНЯ: одна на весь клуб, одна попытка. По кругу: «Зоркий глаз», шахматы, боулинг, бильярд.
// =====================================================================================
const DAILY_T = ['eye', 'chess', 'bowling', 'billiards'], DAILY_R = 30, DAILY_PRIZE = [100, 60, 40];
const DAILY_TX = {
  eye: { t: 'Спринт: 15 пар на время', d: 'Найдите 15 пар как можно быстрее. Каждая ошибка добавляет 2 секунды.' },
  chess: { t: 'Мат в 2 хода', d: 'Найдите ход, после которого мат неизбежен, и поставьте мат вторым ходом. На решение 3 минуты.' },
  bowling: { t: '3 фрейма на максимум', d: 'Сыграйте три фрейма и наберите как можно больше очков.' },
  billiards: { t: '5 ударов', d: 'На столе 6 шаров. Забейте как можно больше за 5 ударов.' }
};
function dailyOf(d = dayOf()) {   // DAILY_TYPE задаёт вид задачи вручную (для проверки)
  const n = Math.floor(Date.parse(d + 'T00:00:00Z') / 864e5), type = DAILY_T.includes(process.env.DAILY_TYPE) ? process.env.DAILY_TYPE : DAILY_T[n % DAILY_T.length];
  return { day: d, n, type, seed: hash('daily|' + d), ...DAILY_TX[type] };
}
let DY = { ...dailyOf(), res: {}, done: false }, dyDirty = false;
function dailyCheck() {
  if (!ready) return;
  const d = dailyOf(); if (DY.day === d.day) return;
  const old = DY; DY = { ...d, res: {}, done: false }; dyDirty = true;
  dailyFinish(old).catch(e => console.error('daily:', e.message));
}
const dySort = () => Object.entries(DY.res).sort((a, b) => b[1].s - a[1].s || a[1].t - b[1].t);
async function dailyDoneBy(uid) { dailyCheck(); const c = await get(uid); return !!(DY.res[uid] || (c && c.dly && c.dly.day === DY.day)); }
// результат попытки: s — чем больше, тем лучше; m — подробности для показа
async function dailyResult(uid, s, m) {
  dailyCheck(); const c = await get(uid); if (!c) return null;
  if (DY.res[uid]) { const l = dySort(); return { place: l.findIndex(([u]) => u === uid) + 1, of: l.length, m: DY.res[uid].m, again: true }; }
  DY.res[uid] = { n: c.name, s, m, t: Date.now() }; dyDirty = true;
  const out = []; c.dly = { day: DY.day, s, m }; c.chips += DAILY_R; achTier(c, 'daily', 1, 'add', out); save(c); stat('daily');
  const l = dySort(), place = l.findIndex(([u]) => u === uid) + 1;
  O.push(uid, { ev: 'club', toasts: [{ t: '🧩 Задача дня пройдена', chips: DAILY_R }, ...out], me: view(c) });
  return { place, of: l.length, m };
}
function dailyView(uid) {
  dailyCheck();
  const l = dySort(), i = l.findIndex(([u]) => u === uid), c = cached(uid);
  return { day: DY.day, type: DY.type, t: DY.t, d: DY.d, ends: dayMs(dayAdd(DY.day, 1)), prize: DY_PRIZE_VIEW, reward: DAILY_R,
    done: i >= 0 ? { place: i + 1, ...DY.res[uid] } : (c && c.dly && c.dly.day === DY.day ? c.dly : null),
    top: l.slice(0, 10).map(([u, e]) => ({ n: e.n, m: e.m, me: u === uid })), of: l.length };
}
const DY_PRIZE_VIEW = DAILY_PRIZE;
async function dailyFinish(D) {
  if (!D || D.done) return;
  D.done = true; await db.dset('daily', D.day, D);
  const l = Object.entries(D.res).sort((a, b) => b[1].s - a[1].s || a[1].t - b[1].t).slice(0, 3);
  for (let i = 0; i < l.length; i++) { const c = await get(l[i][0]).catch(() => null); if (!c) continue; c.chips += DAILY_PRIZE[i]; c.dres = { day: D.day, place: i + 1, prize: DAILY_PRIZE[i] }; save(c); }
}

// ---------- сообщения от бота ----------
const kbOpen = () => ({ inline_keyboard: [...(O.appUrl ? [[{ text: '🎮 Открыть клуб', web_app: { url: O.appUrl } }]] : []), [{ text: '🔕 Не присылать', callback_data: 'mute' }]] });
async function sendPM(c, text, kb) {
  if (!O.tg || !/^tg\d+$/.test(c.uid) || c.pm === false) return false;
  const r = await O.tg('sendMessage', { chat_id: c.uid.slice(2), parse_mode: 'HTML', text, reply_markup: kb, disable_web_page_preview: true });
  if (r && r.ok) return true;
  if (r && (r.error_code === 403 || r.error_code === 400)) { c.pm = false; save(c); }   // бот заблокирован или чат не начат
  return false;
}
// автоматические сообщения: не чаще одного в день и только тем, кто их не отключил
async function notifyAuto(c, text) {
  const d = dayOf(); if (c.mute || c.push === d) return false;
  const ok = await sendPM(c, text, kbOpen());
  if (ok) { c.push = d; save(c); stat('push'); }
  return ok;
}
// позвать в комнату того, с кем уже играли
const GV = { durak: 'в дурака', chess: 'в шахматы', mafia: 'в мафию', billiards: 'в бильярд', bowling: 'в боулинг', eye: 'в «Зоркий глаз»', rainbow: 'в «Радугу»', checkers: 'в шашки', sea: 'в морской бой', nardy: 'в нарды', croc: 'в «Крокодил»' };
async function call(uid, to, x) {
  const c = await get(uid); if (!c) return { err: 'Звать друзей могут игроки из Telegram' };
  if (!c.recent.some(r => r.u === to) && !(c.fr || []).includes(to)) return { err: 'Позвать можно друзей и тех, с кем вы уже играли' };
  const d = dayOf(); if (!c.calls || c.calls.d !== d) c.calls = { d, n: 0, t: 0 };
  if (!x.rematch && Date.now() - c.calls.t < 20000) return { err: 'Подождите немного перед следующим приглашением' };   // реванш зовёт всех соперников сразу
  if (c.calls.n >= CALLS_DAY) return { err: 'На сегодня приглашений достаточно' };
  const f = await get(to); if (!f) return { err: 'Игрок не найден' };
  if (f.mute) return { err: 'Этот игрок отключил приглашения' };
  if (!f.inc || f.inc.d !== d) f.inc = { d, n: 0 };
  if (f.inc.n >= CALLS_IN) return { err: 'Этого игрока сегодня уже звали много раз' };
  c.calls.n++; c.calls.t = Date.now(); save(c);
  const ok = await sendPM(f, x.rematch ? `🔁 <b>${esc(c.name)}</b> вызывает вас на реванш ${GV[x.game] || ''}!\nСтол уже ждёт, примете вызов?` : `🎲 <b>${esc(c.name)}</b> зовёт вас сыграть ${GV[x.game] || ''}.\nКомната <b>${esc(x.room)}</b>, за столом уже ждут.`,
    { inline_keyboard: [[{ text: x.rematch ? '⚔️ Принять вызов' : '▶️ Сесть за стол', url: O.link(x.game, x.room) }], [{ text: '🔕 Не присылать', callback_data: 'mute' }]] });
  if (!ok) return { err: 'Не получилось: игрок не открывал чат с ботом' };
  f.inc.n++; save(f); stat('call');
  return { ok: true };
}
// вечером напоминаем тем, у кого сгорает серия входов
let jobs = {};
async function streakJob() {
  const d = dayOf(), h = hourMsk();
  if (h < 18 || h >= 22 || jobs.streak === d) return;
  jobs.streak = d; await db.dset('meta', 'jobs', jobs);
  const y = dayAdd(d, -1), y2 = dayAdd(d, -2), list = await db.dfind('club', 'last', y, 2000);
  list.push(...(await db.dfind('club', 'last', y2, 2000)).filter(vipOn));   // с VIP серия ещё жива, но только до конца сегодняшнего дня
  let n = 0;
  for (const raw of list) {
    if ((raw.streak || 0) < 2 || raw.mute) continue;
    const c = cached(raw.uid) || adopt(raw);
    const late = c.last === y2 && frzSaves(c, d); if (c.last !== y && !late) continue;
    const next = STREAK[c.streak % 7] * (vipOn(c) ? 2 : 1), spare = !late && frzFree(c, d);
    if (await notifyAuto(c, `🔥 Серия входов: <b>${c.streak} ${plural(c.streak, 'день', 'дня', 'дней')} подряд</b>.\n${late ? 'Вчера её сберегла защита VIP, но сегодня последний день: загляните в клуб, иначе серия сгорит.' : spare ? 'Загляните в клуб сегодня, чтобы не тратить защиту серии.' : 'Загляните в клуб сегодня, иначе серия сгорит.'} Награда за ${c.streak + 1}-й день: <b>+${next} 🪙</b>`)) { n++; await sleep(50); }
  }
  if (n) console.log('Напоминаний о серии отправлено:', n);
}

// ---------- статистика для владельца ----------
let ST = { d: dayOf(), f: {} };
function stat(k, n = 1) { const d = dayOf(); if (ST.d !== d) { flushStats(); ST = { d, f: {} }; } ST.f[k] = (ST.f[k] || 0) + n; }
function flushStats() {
  const s = ST; if (!Object.keys(s.f).length) return Promise.resolve();
  ST = { d: s.d, f: {} };
  return Promise.resolve(db.dinc('stats', s.d, s.f)).catch(e => console.error('stats:', e.message));
}
const GI = { durak: '🃏', chess: '♞', mafia: '🔪', billiards: '🎱', bowling: '🎳', eye: '👀', rainbow: '🌈', checkers: '⚫', sea: '🚢', nardy: '🎲', croc: '🐊' };
async function statsText(onl) {
  await flushStats();
  const d = dayOf(), days = [...Array(7)].map((_, i) => dayAdd(d, -i));
  const S = await Promise.all(days.map(x => db.dget('stats', x).catch(() => null)));
  const games = s => db.GAMES.reduce((a, g) => a + ((s && s['g_' + g]) || 0), 0);
  const line = s => s ? `игроков <b>${s.dau || 0}</b>, новых <b>${s.new || 0}</b>, партий <b>${games(s)}</b>` : 'нет данных';
  const per = s => db.GAMES.map(g => `${GI[g]} ${(s && s['g_' + g]) || 0}`).join(' · ');
  const sum = k => S.reduce((a, s) => a + ((s && s[k]) || 0), 0), t = S[0] || {};
  const total = await db.dcount('club').catch(() => null);
  return `📊 <b>Статистика клуба</b>\n\n` +
    `🟢 Сейчас: в клубе <b>${onl.all}</b>, за столами ${onl.play}, ищут соперника ${onl.queue}, комнат ${onl.rooms}\n` +
    (onl.all ? db.GAMES.filter(g => onl.g[g]).map(g => `${GI[g]} ${onl.g[g]}`).join(' · ') + '\n' : '') +
    `\n<b>Сегодня</b>: ${line(S[0])}\n${per(S[0])}\n` +
    `⚡ быстрых игр ${t.quick || 0} (с компьютером ${t.quickbot || 0}) · ✅ заданий ${t.quest || 0} · 📤 поделились ${t.share || 0}\n` +
    `🤝 пришли по приглашению ${t.refnew || 0} · 🎲 позвали в комнату ${t.call || 0} · 🛍 покупок ${t.buy || 0}\n` +
    `🧩 задачу дня прошли ${t.daily || 0} (начали ${t.dailytry || 0}) · 🏟 записались на турнир ${t.arreg || 0} · 👥 новых дружб ${t.friend || 0} · 🏅 медалей ${t.ach || 0}\n` +
    `👑 включили пробный VIP ${t.trial || 0} · 🎖 забирали награды сезона ${t.ssclaim || 0}\n` +
    `⚔️ партий на фишки ${t.duel || 0} · ⚡ наград за победную серию ${t.wnpay || 0} (${t.wnsum || 0} 🪙)\n` +
    `⭐ оплат ${t.stars || 0} на ${t.stars_sum || 0} звёзд\n` +
    `\n<b>Вчера</b>: ${line(S[1])}\n${per(S[1])}\n` +
    `\n<b>7 дней</b>: входов ${sum('dau')} (сумма по дням), новых ${sum('new')}, партий ${S.reduce((a, s) => a + games(s), 0)}, оплат ${sum('stars')} на ${sum('stars_sum')} ⭐\n` +
    (total != null ? `\nВсего профилей в клубе: <b>${total}</b>` : '');
}
// сколько людей в клубе прямо сейчас (открыли приложение за последние 5 минут)
function activeNow() { const t = Date.now() - 5 * 60e3; for (const [u, x] of active) if (x < t) active.delete(u); return [...active.keys()]; }
const touch = uid => { if (!uid) return; active.set(uid, Date.now()); const c = cached(uid); if (c) c.ls = Date.now(); };

// ---------- запуск и фоновые задачи ----------
// сохранённое состояние клуба. Сначала читаем всё, потом складываем с тем, что успели сыграть; база не ответила — пробуем ещё раз
async function loadState() {
  let D;
  try {
    const wp = weekOf(Date.now() - 7 * 864e5);
    D = await Promise.all([db.dget('meta', 'jobs'), db.dget('weeks', WK.id), db.dget('weeks', wp), db.dget('arena', AR.id), db.dget('arena', wp), db.dget('daily', DY.day), db.dget('daily', dayAdd(DY.day, -1))]);
  } catch (e) {
    console.error('club init:', e.message, '— пробуем ещё раз');
    const t = setTimeout(loadState, +process.env.LOAD_RETRY_MS || 10e3); if (t.unref) t.unref();
    return;
  }
  const [jb, cur, prev, ar, arp, dy, dyp] = D;
  jobs = jb || {};
  if (cur) { cur.pts = cur.pts || {}; for (const [u, e] of Object.entries(WK.pts)) { const x = cur.pts[u] = cur.pts[u] || { n: e.n, p: 0 }; x.p += e.p; wkDirty = true; } WK = cur; }
  if (ar) {
    ar.pts = ar.pts || {}; ar.reg = ar.reg || {};
    for (const [u, e] of Object.entries(AR.pts)) { const x = ar.pts[u]; if (!x) ar.pts[u] = e; else { x.p += e.p; x.gp += e.gp; x.w += e.w; x.st = e.st; } arDirty = true; }
    Object.assign(ar.reg, AR.reg); AR = ar;
  }
  if (dy) { dy.res = { ...DY.res, ...(dy.res || {}) }; DY = { ...DY, ...dy }; }
  ready = true;
  if (prev && !prev.done && prev.id !== WK.id) finalize(prev).catch(e => console.error('week:', e.message));
  chatsFinalize(weekOf(Date.now() - 7 * 864e5)).catch(e => console.error('chats week:', e.message));   // итоги в чатах, если сервер спал в понедельник
  if (arp && !arp.done && arp.id !== AR.id) arenaFinish(arp).catch(e => console.error('arena:', e.message));
  if (dyp && !dyp.done) dailyFinish(dyp).catch(e => console.error('daily:', e.message));
  if (!WK.groups) { WK.groups = {}; wkDirty = true; }
  for (const u of Object.keys(WK.pts)) if (WK.pts[u].lg == null) { const c = await get(u).catch(() => null); if (c && WK.pts[u]) { lgJoin(c); wkDirty = true; } }   // кто ещё без группы лиги
}
async function init(opts) {
  O = { ...O, ...opts };
  ready = false; achCountLoad();
  await loadState();
  setInterval(() => {
    try { weekCheck(); } catch (e) { console.error('week:', e.message); }
    if (ready && wkDirty) { wkDirty = false; db.dset('weeks', WK.id, WK).catch(e => { wkDirty = true; console.error('week save:', e.message); }); }
    try { dailyCheck(); } catch (e) { console.error('daily:', e.message); }
    if (ready) arenaJob().catch(e => console.error('arena job:', e.message));
    if (ready && arDirty) { arDirty = false; db.dset('arena', AR.id, AR).catch(e => { arDirty = true; console.error('arena save:', e.message); }); }
    if (ready && dyDirty) { dyDirty = false; db.dset('daily', DY.day, DY).catch(e => { dyDirty = true; console.error('daily save:', e.message); }); }
    if (Date.now() - acAt > 3600e3) { acAt = Date.now(); db.dcount('club', 'gp').then(n => { if (n) PLN = n; }).catch(() => {}); }
    flushStats();
    if (ready) streakJob().catch(e => console.error('streak job:', e.message));
    const old = Date.now() - 3600e3;   // профили, которые давно не нужны, выгружаем из памяти
    for (const [uid, e] of C) if (e.t < old && !dirty.has(uid)) C.delete(uid);
  }, 60e3).unref();
}
// перед остановкой сервера (Render усыпляет его) сохраняем всё несохранённое
async function flushAll() { await Promise.all([flush(), chatFlush(), ready && wkDirty ? db.dset('weeks', WK.id, WK).catch(() => {}) : null, ready && arDirty ? db.dset('arena', AR.id, AR).catch(() => {}) : null, ready && dyDirty ? db.dset('daily', DY.day, DY).catch(() => {}) : null, flushStats()]); }

module.exports = {
  wnLeft, DL_FEE, dlCan, dlPair, dlHold, dlBack, dlStart, dlEnd, dlView,
  seasonId, seasonEnd, seasonClaim, seasonSeen, ssTable, ssView, itemName, SEASONS, trialStart, trialSeen, trOn, trCan, fullVip, TR_DAYS, TR_GAMES, setTitle, ttlOf, TITLES, bcList, bcSkip,
  monthFrame, monthSeen, catFor, VFX, vfxOf, setVfx, frzFree,
  gift, giftInfo, giftSeen, vipgInvoice, vipgPre, vipgPaid,
  weekOf,
  CU, CU_DAYS, CU_IC, cuTable, cuKind, cuOn, cuOf, cuSet, cuInvoice, cuPre, cuPaid, cuRefund,
  VIP_PRICE, VIP_DAYS, vipOn, vipInvoice, vipPre, vipPaid, vipRefund, vipGive, vipUntil, vipSweep,
  supLeft, supMark, supReset,
  chatJoin, chatHas, chatTopText, chatsOf, chatDead,
  CUSTOM, cbOn, cbOf, cbSet, cbInvoice, cbPre, cbPaid, cbRefund, CB_PRICE, CB_DAYS,
  init, get, cached, visit, view, buy, equip, setMute, setPcol, PCOL_N, setLw, lwOf, ban, unban, isBanned, markPM, ev, game, call, DL_PAIR, weekView, weekFull, statsText, stat, activeNow, touch, flushAll, has,
  giveChips, players, findPlayers, worth, ACH, TIERS, TIER_N, achPct, achList, LEAGUES, achEv, showSet, showcase, picSet, picOf, friendAdd, friendAnswer, friendDel, friendsView, arenaReg, arenaView, arenaLive, dailyOf, dailyView, dailyResult, dailyDoneBy, AR_GN,
  get DY() { return DY; },
  CAT, DEF, dayOf, weekOf, _t: { finalize, streakJob, dailyQuests, weekEnd, get WK() { return WK; }, set WK(v) { WK = v; }, jobs: () => jobs, arenaFinish, arenaJob, get AR() { return AR; }, set AR(v) { AR = v; }, dailyFinish, get DYv() { return DY; }, set DYv(v) { DY = v; } }
};
