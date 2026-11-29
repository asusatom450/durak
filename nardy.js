// Длинные нарды: правила и компьютер-соперник.
// Доска — 24 пункта с абсолютными номерами 0..23: b[a] > 0 — белые шашки, b[a] < 0 — чёрные.
// Оба цвета идут в одну сторону, у каждого свой путь 0..23: белые a = p, чёрные a = (p + 12) % 24.
// Голова — p = 0 (там в начале все 15 шашек), дом — p = 18..23, дальше шашки выбрасываются с доски.
'use strict';
const other = c => (c === 'w' ? 'b' : 'w');
const abs = (c, p) => (c === 'w' ? p : (p + 12) % 24);
const sgn = c => (c === 'w' ? 1 : -1);
const cnt = (b, c, a) => Math.max(0, b[a] * sgn(c));

function start() { const b = Array(24).fill(0); b[0] = 15; b[12] = -15; return { b, off: { w: 0, b: 0 } }; }
function mine(S, c) { const r = []; for (let p = 0; p < 24; p++) if (cnt(S.b, c, abs(c, p))) r.push(p); return r; }
function allHome(S, c) { for (let p = 0; p < 18; p++) if (cnt(S.b, c, abs(c, p))) return false; return true; }
function pip(S, c) { let s = 0; for (let p = 0; p < 24; p++) s += cnt(S.b, c, abs(c, p)) * (24 - p); return s; }

// Заграждение из 6 занятых пунктов подряд можно ставить, только если впереди него уже есть шашка соперника.
// Для соперника пункт p нашего пути — это его пункт (p + 12) % 24.
function primeOk(S, c) {
  const o = other(c); let run = 0;
  for (let p = 0; p < 24; p++) {
    run = cnt(S.b, c, abs(c, p)) ? run + 1 : 0;
    if (run < 6) continue;
    const q0 = (p - 5 + 12) % 24, q1 = (p + 12) % 24;
    if (q0 > q1) continue;   // заграждение разрезано финишем соперника: его оно не запирает
    let ahead = false;
    for (let q = q1 + 1; q < 24 && !ahead; q++) if (cnt(S.b, o, abs(o, q))) ahead = true;
    if (!ahead) return false;
  }
  return true;
}
function doStep(S, c, p, q) {
  const b = S.b.slice(), off = { w: S.off.w, b: S.off.b };
  b[abs(c, p)] -= sgn(c);
  if (q >= 24) off[c]++; else b[abs(c, q)] += sgn(c);
  return { b, off };
}
// Ход одной шашкой с пункта p на кость d; null — так нельзя
function canStep(S, T, p, d) {
  const c = T.c;
  if (!cnt(S.b, c, abs(c, p))) return null;
  if (p === 0 && T.head >= T.headMax) return null;   // с головы — одна шашка за ход
  const q = p + d;
  if (q < 24) {
    if (cnt(S.b, other(c), abs(c, q))) return null;   // на занятый соперником пункт ставить нельзя
    const N = doStep(S, c, p, q);
    return primeOk(N, c) ? N : null;
  }
  if (!allHome(S, c)) return null;   // выбрасывать можно, когда все 15 шашек дома
  if (q > 24) for (let r = 18; r < p; r++) if (cnt(S.b, c, abs(c, r))) return null;   // с перебором — только с самого дальнего пункта
  return doStep(S, c, p, 24);
}
// Начало хода: дубль играется четыре раза. Первый ход дублем 6, 4 или 3 позволяет снять с головы две шашки.
function turnOf(c, d1, d2, first) {
  return { c, dice: d1 === d2 ? [d1, d1, d1, d1] : [d1, d2], head: 0, headMax: first && d1 === d2 && (d1 === 3 || d1 === 4 || d1 === 6) ? 2 : 1 };
}
function after(S, T, p, d) {
  const N = canStep(S, T, p, d); if (!N) return null;
  const dice = T.dice.slice(); dice.splice(dice.indexOf(d), 1);
  return { S: N, T: { c: T.c, dice, head: T.head + (p === 0 ? 1 : 0), headMax: T.headMax } };
}
function rawSteps(S, T) {
  const out = [];
  for (const d of new Set(T.dice)) for (const p of mine(S, T.c)) { const r = after(S, T, p, d); if (r) out.push({ p, d, r }); }
  return out;
}
const keyOf = (S, T) => S.b.join() + '|' + S.off.w + ',' + S.off.b + '|' + T.dice.join() + '|' + T.head;
function maxUse(S, T, memo) {
  if (!T.dice.length) return 0;
  const k = keyOf(S, T); if (memo.has(k)) return memo.get(k);
  let best = 0;
  for (const s of rawSteps(S, T)) { best = Math.max(best, 1 + maxUse(s.r.S, s.r.T, memo)); if (best === T.dice.length) break; }
  memo.set(k, best); return best;
}
// Шаги, которые можно сделать сейчас: кости нужно сыграть по максимуму;
// если из двух разных костей сыграть можно только одну — играется большая.
function choices(S, T, memo = new Map()) {
  const raw = rawSteps(S, T); if (!raw.length) return [];
  const need = maxUse(S, T, memo);
  let ok = raw.filter(s => 1 + maxUse(s.r.S, s.r.T, memo) === need);
  if (need === 1 && T.dice.length === 2 && T.dice[0] !== T.dice[1]) {
    const big = Math.max(T.dice[0], T.dice[1]); if (ok.some(s => s.d === big)) ok = ok.filter(s => s.d === big);
  }
  return ok;
}
const steps = (S, T) => choices(S, T).map(s => ({ p: s.p, d: s.d, q: Math.min(24, s.p + s.d) }));

// Все различные итоги хода (для компьютера)
function turns(S, T, lim = 3000) {
  const memo = new Map(), res = new Map(), seen = new Set();
  const go = (S1, T1, path) => {
    if (res.size >= lim) return;
    const ch = choices(S1, T1, memo);
    if (!ch.length) { const k = S1.b.join() + '|' + S1.off[T.c]; if (!res.has(k)) res.set(k, { S: S1, path }); return; }
    for (const s of ch) {
      const k = keyOf(s.r.S, s.r.T); if (seen.has(k)) continue; seen.add(k);
      go(s.r.S, s.r.T, path.concat([{ p: s.p, d: s.d }]));
    }
  };
  go(S, T, []);
  return [...res.values()];
}
// Оценка позиции для цвета c: гонка (разница пипсов) плюс заграждения на пути соперника
function evaluate(S, c) {
  const o = other(c);
  if (S.off[c] === 15) return 1e6;
  let v = pip(S, o) - pip(S, c);
  let run = 0, pts = 0, stack = 0, blk = 0;
  const oppBehind = q => { let n = 0; for (let r = 0; r < q; r++) n += cnt(S.b, o, abs(o, r)); return n; };
  const flush = endP => { if (run >= 2) { const q = (endP + 12) % 24; blk += run * run * (0.3 + oppBehind(q) / 15); } run = 0; };
  for (let p = 0; p < 24; p++) {
    const n = cnt(S.b, c, abs(c, p));
    if (n) { run++; pts++; if (p > 0 && n > 3) stack += n - 3; } else flush(p - 1);
  }
  flush(23);
  const race = allHome(S, c) && allHome(S, o);   // оба дома: контакта нет, важна только гонка
  if (!race) v += blk * 1.4 + pts * 1.1 - stack * 1.2 - Math.max(0, cnt(S.b, c, abs(c, 0)) - 12) * 2;
  v += S.off[c] * 2;
  return v;
}
// Компьютер: лучший итог хода по оценке; level 0 — почти наугад
function botTurn(S, T, level = 2, rnd = Math.random) {
  const all = turns(S, T); if (!all.length) return [];
  if (level <= 0) return all[rnd() * all.length | 0].path;
  let best = null, bv = -Infinity;
  for (const t of all) { const v = evaluate(t.S, T.c) + rnd() * (level >= 2 ? 1.5 : 6); if (v > bv) { bv = v; best = t; } }
  return best.path;
}
module.exports = { start, other, abs, cnt, mine, allHome, pip, primeOk, canStep, turnOf, after, steps, turns, evaluate, botTurn };
