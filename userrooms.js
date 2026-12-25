// Свои комнаты игроков: название, пароль (по желанию), общий список.
// Хранятся в базе (коллекция rooms), поэтому переживают перезапуск сервера. Сам стол создаётся заново, когда кто-то заходит.
// Комната удаляется, если в ней сутки никто не играл. У каждого игрока одна комната на игру.
const crypto = require('crypto'), db = require('./db');
const TTL = +process.env.UR_TTL_MS || 24 * 3600e3;   // сколько живёт комната без игры
const NAME_MIN = 3, NAME_MAX = 24, PW_MIN = 3, PW_MAX = 32, LIST_MAX = 50;
// платная комната: 30 дней за звёзды Telegram, свободное название (эмодзи, любые знаки), золотая карточка вверху списка, рейтинг комнаты
const PRICE = Math.max(1, Math.round(+process.env.ROOM_STARS || 100)), PAID_DAYS = 30, PAID_NAME_MAX = 32;
// звезда у комнаты: купленная (paid) или от VIP владельца (vip) — что дольше
const starAt = r => Math.max(r.paid || 0, r.vip || 0);
const isPaid = r => !!r && starAt(r) > Date.now();
const TRY_MAX = 5, TRY_WIN = 15 * 60e3;              // неверных паролей подряд и окно блокировки

const S = new Map();      // код → запись комнаты
const OK = new Map();     // код → Set(uid), кто уже вводил верный пароль (живёт до перезапуска)
const TRIES = new Map();  // uid:код → { n, t }
let ready = null;

function load() {
  if (!ready) ready = db.dfind('rooms', 'kind', 'ur', 5000)
    .then(L => { for (const r of L) if (r && r.code) S.set(r.code, r); console.log('Своих комнат загружено:', S.size); })
    .catch(e => { console.error('rooms load:', e.message); ready = null; throw e; });
  return ready;
}
const save = r => db.dset('rooms', r.code, r).catch(e => console.error('rooms save:', e.message));

// ---------- название ----------
// латинские буквы, похожие на русские, заменяем, чтобы «xуй» не прошло фильтр
const LOOK = { a: 'а', e: 'е', o: 'о', p: 'р', c: 'с', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', h: 'н', b: 'в', u: 'и', '3': 'з', '0': 'о', 'ё': 'е' };
const WORD_START = ['хуе', 'хуя', 'хуи', 'бля', 'еба', 'ебл', 'ебу', 'ебн', 'еби', 'заеб', 'выеб', 'проеб', 'наеб', 'доеб', 'уеб', 'съеб', 'отъеб', 'поеб', 'сука', 'суки', 'сучк', 'сучар', 'мраз', 'охуе', 'охуи', 'ахуе', 'нихуя', 'похуи', 'шалав', 'долбо', 'пидр', 'дебил', 'даун'];
const ANYWHERE = ['хуй', 'пизд', 'пидор', 'пидар', 'гандон', 'залуп', 'шлюх', 'мудак', 'мудил', 'дроч', 'ебат', 'ебан', 'ебал', 'порн', 'казино', 'ставк', 'fuck', 'shit', 'bitch', 'porn', 'casino', 'xxx'];
// запрещено всем, в том числе VIP: нацизм, экстремизм, оскорбления по национальности
const HARD_ANY = ['нацист', 'нацизм', 'гитлер', 'hitler', 'nazi', 'свастик', 'swastik', 'фашист', 'фашизм', 'зигхайл', 'siegheil', 'хайльгитлер', 'игил', 'isis', 'теракт', 'терракт', 'шахид', 'джихад', 'черножоп', 'узкоглаз', 'жидовск', 'жидяр', 'хохляц', 'хохлятск', 'москальск', 'кацапск', 'nigg', 'пиндос'];
const HARD_WORD = ['хач', 'хачи', 'хача', 'хачей', 'хачик', 'хачики', 'жид', 'жиды', 'жида', 'жидов', 'жидам', 'хохол', 'хохла', 'хохлы', 'хохлов', 'хохлам', 'чурка', 'чурки', 'чурок', 'чуркам', 'негр', 'негры', 'негра', 'негров', 'москаль', 'москали', 'москалей', 'кацап', 'кацапы', 'кацапов', 'русня', 'рашка', 'чучмек', 'чучмеки'];
// обычные слова, внутри которых случайно оказались буквы из списков выше: «спорный», «дебаты», «страхуй», «доставка»
const SAFE = [/(?:с|у|(?<!о)то|^о)порн/g, /дебат/g, /учебат/g, /хлеба/g, /колеба/g, /гребат/g, /гребал/g, /скреба/g, /тереба/g, /стеба/g, /(?:страх|псих|штрих)уй/g, /(?:дв|в|с)игил/g, /[cс]risis/g,
  /^ебурт/g, /^блях/g, /^бляшк/g, /^даун(?:шифт|хил|таун|грейд|лоад)/g, /^x{2,}l$/g, /^х{2,}l$/g, /shitake/g, /(?:д?о|по|под|за|при|вы|пере|об|рас|в|у|от|на|со|пред)ставк/g];
const unsafe = w => SAFE.reduce((x, r) => x.replace(r, ' '), w);
const bads = (w, L) => { if (!L.some(b => w.includes(b))) return false; const u = unsafe(w); return L.some(b => u.includes(b)); };
const badStart = w => WORD_START.some(b => w.startsWith(b)) && WORD_START.some(b => unsafe(w).startsWith(b));
// короткие корни, которые легко получаются на стыке двух обычных слов («шах иди»): в склеенном названии их не ищем
const JOIN_ANY = HARD_ANY.filter(b => !['шахид', 'игил', 'isis', 'теракт'].includes(b));
const normName = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const nameKey = s => normName(s).toLowerCase().replace(/ё/g, 'е');
function badName(name, free, chat) {   // free (VIP): мат можно, но не ссылки, нацизм и оскорбления по национальности
  const low = name.toLowerCase().replace(/ё/g, 'е');
  if (/(https?:|www\.|t\.me|\.(ru|com|me|org|net|io|su|рф|gg|xyz)\b)/i.test(low)) return true;   // ссылки и реклама
  if (/(^|\D)14\s*[\/\\.\-]?\s*88(\D|$)/.test(low) || low.includes('卐') || low.includes('卍')) return true;
  const raw = low.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // «х у й» и «х.у.й»: идущие подряд одиночные буквы склеиваем в одно слово
  const words = []; let single = false;
  for (const w of raw) { if (w.length === 1 && single) words[words.length - 1] += w; else words.push(w); single = w.length === 1; }
  const conv = words.map(w => [...w].map(ch => LOOK[ch] || ch).join(''));
  const all = words.concat(conv), joined = chat ? [] : [words.join(''), conv.join('')];   // в чате слова не склеиваем: «шах иди» — не «шахид»
  if (all.some(w => HARD_WORD.includes(w)) || all.some(w => bads(w, HARD_ANY)) || joined.some(w => bads(w, JOIN_ANY))) return true;
  if (free) return false;
  return all.some(w => bads(w, chat ? MASK_ANY : ANYWHERE)) || conv.some(badStart);
}
// сообщение в чате за столом: ссылки, нацизм и рознь не пропускаем никому; мат без VIP заменяем звёздочками
const MASK_ANY = ANYWHERE.filter(b => !['казино', 'ставк', 'casino'].includes(b));
const LINK_CHAT = /(https?:|www\.|t\.me|@[a-z0-9_]{4,}|\.(ru|com|me|org|net|io|su|рф|gg|xyz)\b)/i;
function chatFilter(text, free) {
  const t = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return { text: '' };
  if (LINK_CHAT.test(t.toLowerCase())) return { err: 'Ссылки и реклама в чате запрещены' };
  if (badName(t, true, true)) return { err: 'Сообщение не отправлено: оно нарушает правила клуба' };
  if (free) return { text: t };
  const out = t.replace(/[\p{L}\p{N}]+/gu, w => {
    const low = w.toLowerCase().replace(/ё/g, 'е'), conv = [...low].map(ch => LOOK[ch] || ch).join('');
    const bad = bads(low, MASK_ANY) || bads(conv, MASK_ANY) || badStart(conv);
    return bad ? [...w][0] + '*'.repeat(Math.max(1, [...w].length - 1)) : w;
  });
  if (badName(out, false, true)) return { err: 'Сообщение не отправлено: без грубостей, пожалуйста' };   // «х у й» буквами через пробел
  return { text: out };
}
function checkName(name, paid, free) {
  if (paid) {   // у платной комнаты любые знаки и эмодзи, но без служебных символов
    const len = [...name].length;
    if (!len) return 'Введите название';
    if (len > PAID_NAME_MAX) return `Название слишком длинное: не больше ${PAID_NAME_MAX} символов`;
    if (/\p{C}/u.test(name.replace(/\u200d/g, ''))) return 'В названии есть невидимые служебные символы';
    if (!/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name)) return 'В названии должны быть буквы, цифры или эмодзи';
    return badName(name, free) ? 'Такое название нельзя использовать, придумайте другое' : null;
  }
  if (name.length < NAME_MIN) return `Название слишком короткое: нужно хотя бы ${NAME_MIN} символа`;
  if (name.length > NAME_MAX) return `Название слишком длинное: не больше ${NAME_MAX} символов`;
  if (!/^[\p{L}\p{N} _\-.,!?#№()'"«»:+&]+$/u.test(name)) return 'В названии можно использовать буквы, цифры, пробелы и простые знаки. Эмодзи и любые символы доступны в комнате со звездой ⭐';
  if (!/[\p{L}\p{N}]/u.test(name)) return 'В названии должны быть буквы или цифры';
  if (badName(name)) return 'Такое название нельзя использовать, придумайте другое';
  return null;
}

// ---------- пароль ----------
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
function pwOk(r, pw) {
  if (!r.pw) return true;
  const h = hashPw(pw, r.pw.s);
  return h.length === r.pw.h.length && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(r.pw.h));
}

// ---------- действия ----------
function newCode(taken) {
  for (;;) { const c = 'R' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 5); if (!S.has(c) && !taken(c)) return c; }
}
const mineIn = (uid, g) => [...S.values()].find(r => r.owner === uid && r.game === g) || null;

// opt.admin: владелец клуба создаёт сколько угодно комнат; opt.days: сразу со звездой на столько дней (без оплаты)
async function create(owner, g, name0, pw0, taken, opt = {}) {
  await load();
  const name = normName(name0), pw = String(pw0 || ''), days = opt.admin ? Math.max(0, Math.min(3650, Math.round(+opt.days || 0))) : 0;
  const had = !opt.admin && mineIn(owner.uid, g);
  if (had) return { err: `У вас уже есть комната в этой игре: «${had.name}». Удалите её, чтобы создать новую` };
  const vip = (+opt.vip || 0) > Date.now() ? +opt.vip : 0;   // у владельца VIP: комната сразу со звездой и свободным названием
  const e = checkName(name, days > 0 || !!vip, !!vip); if (e) return { err: e };
  if (pw && (pw.length < PW_MIN || pw.length > PW_MAX)) return { err: `Пароль: от ${PW_MIN} до ${PW_MAX} символов, или оставьте поле пустым` };
  const nk = nameKey(name);
  if ([...S.values()].some(r => r.game === g && r.nk === nk)) return { err: 'Комната с таким названием уже есть, придумайте другое' };
  const now = Date.now(), salt = pw ? crypto.randomBytes(12).toString('hex') : '';
  const r = { kind: 'ur', code: newCode(taken), game: g, name, nk, owner: owner.uid, oname: String(owner.name || 'Игрок').slice(0, 24), pw: pw ? { s: salt, h: hashPw(pw, salt) } : null, at: now, last: now };
  if (days) { r.paid = now + days * 864e5; r.gift = true; }
  if (vip) r.vip = vip;
  S.set(r.code, r); OK.set(r.code, new Set([owner.uid])); await save(r);
  return { ok: true, room: pub(r, owner.uid, () => 0) };
}
async function remove(code, uid, admin) {
  await load();
  const r = S.get(code); if (!r) return { err: 'Комната не найдена' };
  if (!admin && r.owner !== uid) return { err: 'Удалить комнату может только её создатель' };
  S.delete(code); OK.delete(code);
  await db.ddel('rooms', code).catch(e => console.error('rooms del:', e.message));
  return { ok: true, name: r.name, game: r.game };
}
// что видит игрок в списке; live(code) → { n: игроков за столом, on: идёт партия }
// live(code, uid) → { n: людей за столом, on: идёт партия, over: смотрят итог, sz: занято мест, max, here: я за этим столом, seats }
function pub(r, uid, live, best) {
  const L = live(r.code, uid) || {}, k = kingOf(r);
  if (best === undefined) best = roomOfWeek(r.game);
  const p = isPaid(r);
  return { code: r.code, g: r.game, name: r.name, oname: r.oname, ic: r.ic || '', col: r.col || '', wg: wkGames(r), best: best === r, king: k ? { n: k.n, w: k.w, me: k.uid === uid } : null, sz: L.sz || 0, max: L.max || 0, over: !!L.over, here: !!L.here, wait: !!L.n && !L.on && !L.over && L.sz < L.max,
    seats: r.pw && r.owner !== uid ? [] : L.seats || [],   // кто сидит за паролем, посторонним не показываем
    tr: L.n ? !!L.tr : !!r.tr, pair: L.n ? !!L.pair : !!r.pair, sn: L.sn || 0, stk: L.stk || 0,
    lock: !!r.pw, n: L.n || 0, on: !!L.on, mine: r.owner === uid, ends: p ? starAt(r) : r.last + TTL, paid: p, vip: (r.vip || 0) > Date.now(), bought: p && !!r.bought, top: p && r.top ? Object.keys(r.top).length : 0 };
}
// список комнат игры: сначала те, где сейчас кто-то есть; пустые чужие не показываем, их находят поиском по названию
// adm: владелец клуба видит все комнаты игры, в том числе пустые, чтобы управлять ими
async function list(g, uid, q, live, adm) {
  await load();
  const k = nameKey(q || '');
  const best = roomOfWeek(g);
  let L = [...S.values()].filter(r => r.game === g).map(r => pub(r, uid, live, best));
  L = k ? L.filter(x => nameKey(x.name).includes(k)) : adm ? L : L.filter(x => x.n > 0 || x.mine || x.paid);
  L.sort((a, b) => b.mine - a.mine || b.paid - a.paid || b.n - a.n || b.wg - a.wg || a.name.localeCompare(b.name, 'ru'));
  return { list: L.slice(0, LIST_MAX), mine: mineIn(uid, g) ? pub(mineIn(uid, g), uid, live) : null, ttl: TTL, price: PRICE, days: PAID_DAYS };
}
// столы других игр, где сейчас кто-то есть: сначала те, где ждут игроков
async function others(g, uid, live) {
  await load();
  const best = {};   // лучшую комнату каждой игры ищем один раз на список
  return [...S.values()].filter(r => r.game !== g).map(r => pub(r, uid, live, r.game in best ? best[r.game] : (best[r.game] = roomOfWeek(r.game)))).filter(x => x.n > 0)
    .sort((a, b) => (b.wait && !b.lock) - (a.wait && !a.lock) || b.wait - a.wait || b.paid - a.paid || b.n - a.n || b.wg - a.wg || a.name.localeCompare(b.name, 'ru')).slice(0, 8);
}
// «Сесть к игрокам»: открытая комната, где ждут; сначала та, где до полного стола не хватает меньше всего
async function seat(g, uid, live) {
  await load();
  const L = [...S.values()].filter(r => r.game === g && !r.pw).map(r => pub(r, uid, live)).filter(x => x.wait && !x.here);
  L.sort((a, b) => (a.max - a.sz) - (b.max - b.sz) || b.n - a.n || Math.random() - .5);
  return L.length ? { room: { code: L[0].code, name: L[0].name } } : { none: true };
}
const get = code => S.get(code) || null;
// вход за стол: { ok } или { need, bad, err } — нужен пароль, пароль неверный или слишком много попыток
function enter(code, uid, pw) {
  const r = S.get(code); if (!r) return { ok: true };
  const ok = OK.get(code) || new Set(); OK.set(code, ok);
  if (!r.pw || r.owner === uid || ok.has(uid)) return { ok: true };
  if (pw == null || pw === '') return { need: true };
  const key = uid + ':' + code, t = TRIES.get(key), now = Date.now();
  if (t && t.n >= TRY_MAX && now - t.t < TRY_WIN) return { need: true, err: `Слишком много неверных попыток. Попробуйте через ${Math.ceil((TRY_WIN - (now - t.t)) / 60e3)} мин.` };
  if (!pwOk(r, pw)) { const n = t && now - t.t < TRY_WIN ? t.n + 1 : 1; TRIES.set(key, { n, t: now }); return { need: true, bad: true }; }
  TRIES.delete(key); ok.add(uid); return { ok: true };
}
// в комнате играют: продлеваем жизнь (в базу пишем не чаще раза в 10 минут)
function touch(code) {
  const r = S.get(code); if (!r) return;
  const now = Date.now(), old = r.last; r.last = now;
  if (now - old > 10 * 60e3) save(r);
}
// раз в 10 минут: удалить комнаты, где сутки никто не играл (если за столом кто-то сидит, только продлить)
async function sweep(busy, notify) {
  try { await load(); } catch { return; }
  const now = Date.now();
  for (const r of [...S.values()]) {
    if (notify && r.bought && r.paid && (r.vip || 0) < r.paid) {   // звезду продлевает VIP владельца — о покупке комнаты не напоминаем
      if (r.paid > now && r.paid - now < 3 * 864e5 && r.warn !== r.paid) { r.warn = r.paid; save(r); notify(r, 'soon'); }
      else if (r.paid <= now && r.ended !== r.paid) { r.ended = r.paid; r.last = Math.max(r.last, now); save(r); notify(r, 'ended'); }   // ещё сутки на продление
    }
    if (busy(r.code)) { touch(r.code); continue; }
    if (isPaid(r)) continue;
    if (now - Math.max(r.last, starAt(r)) > TTL) await remove(r.code, '', true);   // после конца звезды ещё сутки на продление
  }
  for (const [k, t] of TRIES) if (now - t.t > TRY_WIN) TRIES.delete(k);
}
// для админа: найти по коду или названию (в любой игре)
function find(q) { const k = nameKey(q), c = String(q || '').trim().toUpperCase(); return S.get(c) || [...S.values()].find(r => r.nk === k) || null; }
const count = () => S.size, all = () => [...S.values()];
// владелец клуба выдаёт звезду на days дней (продлевает от текущего срока) или снимает её (days = 0)
// VIP владельца: звезда на всех его комнатах до конца VIP (новые комнаты получают её при создании)
async function setVip(uid, until) {
  await load();
  for (const r of S.values()) if (r.owner === uid && (r.vip || 0) !== until) { r.vip = until; if (until <= Date.now()) r.last = Math.max(r.last, Date.now()); await save(r); }
}
async function grant(code, days) {
  await load();
  const r = S.get(code); if (!r) return { err: 'Комната не найдена' };
  days = Math.max(0, Math.min(3650, Math.round(+days || 0)));
  if (days) { r.paid = Math.max(Date.now(), r.paid || 0) + days * 864e5; r.gift = true; } else { r.paid = 0; r.last = Date.now(); }
  await save(r); return { ok: true, until: r.paid || 0, name: r.name };
}

// ---------- вид комнаты и король недели ----------
const ICONS = ['🃏', '👑', '🎯', '🎲', '🎱', '🎳', '⚓', '🔥', '⚡', '🌙', '🌈', '🍀', '🚀', '🎸', '🏆', '💎', '🦊', '🐯', '🐻', '🐺', '🦁', '🐉', '🍕'];
const COLS = ['green', 'blue', 'violet', 'red', 'orange', 'teal', 'pink', 'gray'];
async function look(uid, code, ic, col) {
  await load();
  const r = S.get(code); if (!r) return { err: 'Комната не найдена' };
  if (r.owner !== uid) return { err: 'Менять вид комнаты может только её создатель' };
  if ((ic && !ICONS.includes(ic)) || (col && !COLS.includes(col))) return { err: 'Такого значка или цвета нет' };
  r.ic = ic || ''; r.col = col || ''; await save(r); return { ok: true };
}
// режим дурака запоминается в комнате, если его выбрал создатель: при следующем входе стол уже настроен
function setMode(code, uid, tr, pair) {
  const r = S.get(code); if (!r || r.owner !== uid || r.game !== 'durak' || (!!r.tr === tr && !!r.pair === pair)) return;
  r.tr = tr; r.pair = pair; save(r);
}
let weekId = () => '';
const setWeek = f => { weekId = f; };
// больше всех побед за неделю; при равенстве — кто набрал их раньше
function kingOf(r) {
  if (!r.wk || r.wk.id !== weekId()) return null;
  let k = null;
  for (const [uid, e] of Object.entries(r.wk.t)) if (e.w > 0 && (!k || e.w > k.w || (e.w === k.w && e.at < k.at))) k = { uid, ...e };
  return k;
}

// ---------- комната недели ----------
// Партия идёт в счёт, если её доиграли хотя бы двое людей и она не закончилась сразу.
// Одна и та же компания даёт не больше WK_CAP партий в день, чтобы счёт нельзя было накрутить вдвоём.
const WK_CAP = 5, WK_MIN = 3, WK_SHORT = +process.env.UR_SHORT_MS || 40000;
let dayId = () => new Date().toISOString().slice(0, 10);
const setDay = f => { dayId = f; };
const wkGames = r => (r.wk && r.wk.id === weekId() && r.wk.g) || 0;
// самая активная комната игры: без пароля и хотя бы WK_MIN партий; при равенстве та, что набрала раньше
function roomOfWeek(g) {
  let b = null, bn = 0;
  for (const r of S.values()) { if (r.game !== g || r.pw) continue; const n = wkGames(r); if (n >= WK_MIN && (n > bn || (n === bn && r.wk.ga < b.wk.ga))) { b = r; bn = n; } }
  return b;
}
function countWeek(r, uids, ms) {
  if (uids.length < 2 || !(ms >= WK_SHORT)) return false;
  const d = dayId(), k = crypto.createHash('sha1').update([...uids].sort().join()).digest('hex').slice(0, 12);
  if (!r.wk.c || r.wk.c.d !== d) r.wk.c = { d, m: {} };
  if ((r.wk.c.m[k] || 0) >= WK_CAP) return false;
  r.wk.c.m[k] = (r.wk.c.m[k] || 0) + 1; r.wk.g = (r.wk.g || 0) + 1; r.wk.ga = Date.now();
  return true;
}

// ---------- платная комната ----------
// переименовать может только владелец оплаченной комнаты
async function rename(uid, code, name0, free) {
  await load();
  const r = S.get(code); if (!r) return { err: 'Комната не найдена' };
  if (r.owner !== uid) return { err: 'Переименовать комнату может только её создатель' };
  if (!isPaid(r)) return { err: 'Менять название можно в комнате со звездой ⭐' };
  const name = normName(name0), e = checkName(name, true, !!free); if (e) return { err: e };
  const nk = nameKey(name);
  if ([...S.values()].some(x => x !== r && x.game === r.game && x.nk === nk)) return { err: 'Комната с таким названием уже есть, придумайте другое' };
  r.name = name; r.nk = nk; await save(r); return { ok: true };
}
// счёт на оплату: payload «ur:код:uid» сверяется при подтверждении
function invoice(uid, code) {
  const r = S.get(code); if (!r) return { err: 'Комната не найдена' };
  if (r.owner !== uid) return { err: 'Оплатить может только создатель комнаты' };
  r.last = Date.now(); save(r);   // пока человек оплачивает, бесплатная комната не удалится по сроку
  return { ok: true, payload: `ur:${code}:${uid}`, price: PRICE, days: PAID_DAYS, name: r.name, renew: isPaid(r) };
}
// Telegram спрашивает перед списанием: комната на месте, платит владелец, сумма верная
async function preCheck(payload, uid, amount, currency) {
  try { await load(); } catch { return { err: 'Сервер занят, попробуйте через минуту' }; }
  const [kind, code, who] = String(payload || '').split(':');
  const r = S.get(code);
  if (kind !== 'ur' || !r) return { err: 'Комната не найдена: возможно, её уже удалили' };
  if (who !== uid || r.owner !== uid) return { err: 'Оплатить может только создатель комнаты' };
  if (currency !== 'XTR' || amount !== PRICE) return { err: 'Цена изменилась, откройте оплату ещё раз' };
  return { ok: true };
}
// оплата прошла: продлеваем на 30 дней от сегодня или от конца текущей оплаты, платёж записываем (для возврата)
const DONE = new Map();   // платежи, уже применённые с момента запуска
async function paidOk(payload, uid, pay) {
  await load();
  const id = String(pay.telegram_payment_charge_id || '');
  const old = DONE.get(id) || await db.dget('payments', id);
  if (old && old.applied) { const r0 = S.get(old.code); return old.until ? { ok: true, dup: true, name: old.name, until: old.until, game: r0 && r0.game } : { err: 'room gone', dup: true, rec: old }; }
  const [, code] = String(payload || '').split(':'), r = S.get(code), now = Date.now();
  const rec = { id, kind: 'ur', uid, code, amount: pay.total_amount, at: now, refunded: false, applied: true };
  if (r) {
    const until = Math.max(now, r.paid || 0) + PAID_DAYS * 864e5;
    await db.dset('rooms', r.code, { ...r, paid: until, last: now, bought: true });   // сначала в базу: если не записалось, комната в памяти не меняется
    Object.assign(r, { paid: until, last: now, bought: true }); rec.until = until; rec.name = r.name;
  }
  await db.dset('payments', id, rec);
  DONE.set(id, rec);
  return r ? { ok: true, name: r.name, until: r.paid, game: r.game } : { err: 'room gone', rec };
}
// возврат звёзд: снимаем оплаченные дни
async function refunded(charge) {
  const p = await db.dget('payments', charge); if (!p) return null;
  p.refunded = true; await db.dset('payments', charge, p);
  const r = S.get(p.code); if (r && r.paid) { r.paid = Math.max(Date.now(), r.paid - PAID_DAYS * 864e5); if (r.paid <= Date.now()) r.paid = 0; await save(r); }
  return p;
}
// партия за столом комнаты: победы недели (король) и общий рейтинг (только у оплаченной)
// real: за столом было хотя бы двое людей — победы над одними ботами короля не делают; ms: сколько длилась партия
// Возвращает { king: новый король, если сменился; best: комната только что стала комнатой недели }
function record(code, list, real, ms) {
  const r = S.get(code); if (!r) return {};
  let king = null, best = false;
  if (real) {
    const was = kingOf(r), id = weekId(), now = Date.now();
    if (!r.wk || r.wk.id !== id) r.wk = { id, t: {} };
    for (const x of list) if (x.res === 'win') { const e = r.wk.t[x.uid] = r.wk.t[x.uid] || { n: x.name, w: 0, at: 0 }; e.n = x.name; e.w++; e.at = now; }
    const ks = Object.keys(r.wk.t); if (ks.length > 60) ks.sort((a, b) => r.wk.t[a].w - r.wk.t[b].w).slice(0, ks.length - 60).forEach(k => delete r.wk.t[k]);
    const k = kingOf(r); if (k && (!was || was.uid !== k.uid)) king = k;
    const b0 = roomOfWeek(r.game); if (countWeek(r, list.map(x => x.uid), ms)) best = b0 !== r && roomOfWeek(r.game) === r;
  }
  if (isPaid(r)) recTop(r, list);
  if (real || isPaid(r)) save(r);
  return { king, best };
}
function recTop(r, list) {
  r.top = r.top || {};
  for (const x of list) { const e = r.top[x.uid] = r.top[x.uid] || { n: x.name, w: 0, g: 0 }; e.n = x.name; e.g++; if (x.res === 'win') e.w++; }
  const keys = Object.keys(r.top); if (keys.length > 200) keys.sort((a, b) => r.top[a].g - r.top[b].g).slice(0, keys.length - 200).forEach(k => delete r.top[k]);
}
function topOf(code, uid) {
  const r = S.get(code); if (!r) return { err: 'Комната не найдена' };
  const rows = Object.entries(r.top || {}).map(([u, e]) => ({ n: e.n, w: e.w, g: e.g, me: u === uid })).sort((a, b) => b.w - a.w || b.g - a.g).slice(0, 30);
  const k = kingOf(r);
  return { name: r.name, paid: isPaid(r), rows, king: k ? { n: k.n, w: k.w, me: k.uid === uid } : null };
}

module.exports = { all, setMode, setDay, others, seat, look, setWeek, ICONS, COLS, badName, chatFilter, grant, setVip, starAt, load, create, remove, list, get, enter, touch, sweep, find, count, checkName, TTL, PRICE, PAID_DAYS, isPaid, rename, invoice, preCheck, paidOk, refunded, record, topOf };
