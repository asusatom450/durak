// Свои комнаты игроков: название, пароль (по желанию), общий список.
// Хранятся в базе (коллекция rooms), поэтому переживают перезапуск сервера. Сам стол создаётся заново, когда кто-то заходит.
// Комната удаляется, если в ней сутки никто не играл. У каждого игрока одна комната на игру.
const crypto = require('crypto'), db = require('./db');
const TTL = +process.env.UR_TTL_MS || 24 * 3600e3;   // сколько живёт комната без игры
const NAME_MIN = 3, NAME_MAX = 24, PW_MIN = 3, PW_MAX = 32, LIST_MAX = 50;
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
const WORD_START = ['хуе', 'хуя', 'хуи', 'бля', 'еба', 'ебл', 'ебу', 'ебн', 'еби', 'заеб', 'выеб', 'проеб', 'наеб', 'доеб', 'уеб', 'съеб', 'отъеб', 'поеб', 'сука', 'суки', 'сучк', 'сучар', 'мраз', 'шалав', 'долбо', 'пидр', 'дебил', 'даун'];
const ANYWHERE = ['хуй', 'пизд', 'пидор', 'пидар', 'гандон', 'залуп', 'шлюх', 'мудак', 'мудил', 'дроч', 'ебат', 'ебан', 'ебал', 'нацист', 'гитлер', 'порн', 'казино', 'ставк', 'fuck', 'shit', 'bitch', 'nigg', 'hitler', 'porn', 'casino', 'xxx'];
const normName = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const nameKey = s => normName(s).toLowerCase().replace(/ё/g, 'е');
function badName(name) {
  const low = name.toLowerCase();
  if (/(https?:|www\.|t\.me|\.(ru|com|me|org|net|io|su|рф|gg|xyz)\b)/i.test(low)) return true;   // ссылки и реклама
  const raw = low.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // «х у й» и «х.у.й»: идущие подряд одиночные буквы склеиваем в одно слово
  const words = []; let single = false;
  for (const w of raw) { if (w.length === 1 && single) words[words.length - 1] += w; else words.push(w); single = w.length === 1; }
  const conv = words.map(w => [...w].map(ch => LOOK[ch] || ch).join(''));
  return words.concat(conv).some(w => ANYWHERE.some(b => w.includes(b)))
    || conv.some(w => WORD_START.some(b => w.startsWith(b)));
}
function checkName(name) {
  if (name.length < NAME_MIN) return `Название слишком короткое: нужно хотя бы ${NAME_MIN} символа`;
  if (name.length > NAME_MAX) return `Название слишком длинное: не больше ${NAME_MAX} символов`;
  if (!/^[\p{L}\p{N} _\-.,!?#№()'"«»:+&]+$/u.test(name)) return 'В названии можно использовать буквы, цифры, пробелы и простые знаки';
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

async function create(owner, g, name0, pw0, taken) {
  await load();
  const name = normName(name0), pw = String(pw0 || '');
  const had = mineIn(owner.uid, g);
  if (had) return { err: `У вас уже есть комната в этой игре: «${had.name}». Удалите её, чтобы создать новую` };
  const e = checkName(name); if (e) return { err: e };
  if (pw && (pw.length < PW_MIN || pw.length > PW_MAX)) return { err: `Пароль: от ${PW_MIN} до ${PW_MAX} символов, или оставьте поле пустым` };
  const nk = nameKey(name);
  if ([...S.values()].some(r => r.game === g && r.nk === nk)) return { err: 'Комната с таким названием уже есть, придумайте другое' };
  const now = Date.now(), salt = pw ? crypto.randomBytes(12).toString('hex') : '';
  const r = { kind: 'ur', code: newCode(taken), game: g, name, nk, owner: owner.uid, oname: String(owner.name || 'Игрок').slice(0, 24), pw: pw ? { s: salt, h: hashPw(pw, salt) } : null, at: now, last: now };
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
function pub(r, uid, live) {
  const L = live(r.code) || {};
  return { code: r.code, name: r.name, oname: r.oname, lock: !!r.pw, n: L.n || 0, on: !!L.on, mine: r.owner === uid, ends: r.last + TTL };
}
// список комнат игры: сначала те, где сейчас кто-то есть; пустые чужие не показываем, их находят поиском по названию
async function list(g, uid, q, live) {
  await load();
  const k = nameKey(q || '');
  let L = [...S.values()].filter(r => r.game === g).map(r => pub(r, uid, live));
  L = k ? L.filter(x => nameKey(x.name).includes(k)) : L.filter(x => x.n > 0 || x.mine);
  L.sort((a, b) => b.mine - a.mine || b.n - a.n || a.name.localeCompare(b.name, 'ru'));
  return { list: L.slice(0, LIST_MAX), mine: mineIn(uid, g) ? pub(mineIn(uid, g), uid, live) : null, ttl: TTL };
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
async function sweep(busy) {
  try { await load(); } catch { return; }
  const now = Date.now();
  for (const r of [...S.values()]) {
    if (busy(r.code)) { touch(r.code); continue; }
    if (now - r.last > TTL) await remove(r.code, '', true);
  }
  for (const [k, t] of TRIES) if (now - t.t > TRY_WIN) TRIES.delete(k);
}
// для админа: найти по коду или названию (в любой игре)
function find(q) { const k = nameKey(q), c = String(q || '').trim().toUpperCase(); return S.get(c) || [...S.values()].find(r => r.nk === k) || null; }
const count = () => S.size;

module.exports = { load, create, remove, list, get, enter, touch, sweep, find, count, checkName, TTL };
