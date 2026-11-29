'use strict';
// Шашки по русским правилам: правила ходов, конец партии и компьютерный соперник.
// Доска 8×8, клетка = r*8 + c, играют тёмные клетки ((r + c) нечётно). Белые внизу (ряды 5–7) и ходят вверх.
// Фигуры: 'w' белая шашка, 'W' белая дамка, 'b' чёрная шашка, 'B' чёрная дамка, '' пусто.
// Правила: бить обязательно; простая бьёт вперёд и назад; дамка «дальнобойная»; серию взятий нужно пройти до конца;
// если простая во время боя дошла до последнего ряда, она становится дамкой и продолжает бить уже как дамка;
// сбитые шашки снимаются после хода, поэтому через одну шашку дважды прыгать нельзя («турецкий удар»).
const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const on = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const colorOf = p => (p ? p.toLowerCase() : '');
const isKing = p => p === 'W' || p === 'B';
const other = c => (c === 'w' ? 'b' : 'w');
const lastRow = c => (c === 'w' ? 0 : 7);
function start() {
  const b = Array(64).fill('');
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) { if (r < 3) b[r * 8 + c] = 'b'; else if (r > 4) b[r * 8 + c] = 'w'; }
  return b;
}
// все взятия с клетки sq (полные серии): [{ path: [клетки], caps: [клетки], king: стала дамкой }]
function captures(b, sq, col) {
  const out = [], from = sq;
  function dfs(pos, king, caps, path) {
    let found = false;
    const r0 = pos >> 3, c0 = pos & 7;
    for (const [dr, dc] of DIRS) {
      if (!king) {
        const r1 = r0 + dr, c1 = c0 + dc, r2 = r1 + dr, c2 = c1 + dc;
        if (!on(r2, c2)) continue;
        const mid = r1 * 8 + c1, land = r2 * 8 + c2, p = b[mid];
        if (!p || colorOf(p) === col || caps.includes(mid)) continue;
        if (b[land] && land !== from) continue;
        found = true;
        const k2 = r2 === lastRow(col);
        dfs(land, k2, [...caps, mid], [...path, land]);
      } else {
        let r = r0 + dr, c = c0 + dc;
        while (on(r, c) && (!b[r * 8 + c] || r * 8 + c === from)) { r += dr; c += dc; }
        if (!on(r, c)) continue;
        const mid = r * 8 + c, p = b[mid];
        if (colorOf(p) === col || caps.includes(mid)) continue;
        const lands = [];
        let rr = r + dr, cc = c + dc;
        while (on(rr, cc) && (!b[rr * 8 + cc] || rr * 8 + cc === from)) { lands.push(rr * 8 + cc); rr += dr; cc += dc; }
        if (!lands.length) continue;
        found = true;
        // если с какой-то клетки за сбитой шашкой бой продолжается, вставать можно только туда
        const cont = lands.filter(l => canCapFrom(b, l, col, true, [...caps, mid], from));
        for (const l of cont.length ? cont : lands) dfs(l, true, [...caps, mid], [...path, l]);
      }
    }
    if (!found && caps.length) out.push({ path, caps, king });
  }
  dfs(sq, isKing(b[sq]), [], [sq]);
  return out;
}
// может ли фигура с клетки pos бить дальше (для правила выбора клетки после боя дамкой)
function canCapFrom(b, pos, col, king, caps, from) {
  const r0 = pos >> 3, c0 = pos & 7;
  for (const [dr, dc] of DIRS) {
    if (!king) {
      const r1 = r0 + dr, c1 = c0 + dc, r2 = r1 + dr, c2 = c1 + dc;
      if (!on(r2, c2)) continue;
      const mid = r1 * 8 + c1, land = r2 * 8 + c2, p = b[mid];
      if (p && colorOf(p) !== col && !caps.includes(mid) && (!b[land] || land === from)) return true;
    } else {
      let r = r0 + dr, c = c0 + dc;
      while (on(r, c) && (!b[r * 8 + c] || r * 8 + c === from)) { r += dr; c += dc; }
      if (!on(r, c)) continue;
      const mid = r * 8 + c, p = b[mid];
      if (colorOf(p) === col || caps.includes(mid)) continue;
      const r2 = r + dr, c2 = c + dc;
      if (on(r2, c2) && (!b[r2 * 8 + c2] || r2 * 8 + c2 === from)) return true;
    }
  }
  return false;
}
// все разрешённые ходы стороны col: если есть взятие, только взятия
function moves(b, col) {
  const caps = [], quiet = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq]; if (colorOf(p) !== col) continue;
    for (const m of captures(b, sq, col)) caps.push(m);
    if (caps.length) continue;
    const r0 = sq >> 3, c0 = sq & 7;
    if (isKing(p)) {
      for (const [dr, dc] of DIRS) { let r = r0 + dr, c = c0 + dc; while (on(r, c) && !b[r * 8 + c]) { quiet.push({ path: [sq, r * 8 + c], caps: [], king: true }); r += dr; c += dc; } }
    } else {
      const dr = col === 'w' ? -1 : 1;
      for (const dc of [-1, 1]) { const r = r0 + dr, c = c0 + dc; if (on(r, c) && !b[r * 8 + c]) quiet.push({ path: [sq, r * 8 + c], caps: [], king: r === lastRow(col) }); }
    }
  }
  return caps.length ? caps : quiet;
}
function apply(b, m) {
  const n = b.slice(), from = m.path[0], to = m.path[m.path.length - 1], p = n[from], col = colorOf(p);
  n[from] = ''; for (const s of m.caps) n[s] = '';
  n[to] = m.king || isKing(p) ? col.toUpperCase() : p;
  return n;
}
const key = (b, col) => col + b.map(p => p || '.').join('');
// ---------- компьютер: перебор с отсечениями ----------
const PST = [0, 0, 1, 2, 3, 4, 6, 9];   // продвижение простой к дамке
function evaluate(b, col) {
  let s = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq]; if (!p) continue;
    const pc = colorOf(p), r = sq >> 3, c = sq & 7, adv = pc === 'w' ? 7 - r : r;
    let v = isKing(p) ? 320 : 100 + PST[adv] * 3 + (c > 1 && c < 6 ? 4 : 0) + ((pc === 'w' && r === 7) || (pc === 'b' && r === 0) ? 6 : 0);
    s += pc === col ? v : -v;
  }
  return s;
}
function search(b, col, depth, alpha, beta, me, deadline) {
  const ms = moves(b, col);
  if (!ms.length) return col === me ? -100000 - depth : 100000 + depth;
  if (depth <= 0 || Date.now() > deadline) return evaluate(b, me);
  if (col === me) {
    let best = -Infinity;
    for (const m of ms) { const v = search(apply(b, m), other(col), depth - (m.caps.length ? 0.5 : 1), alpha, beta, me, deadline); if (v > best) best = v; if (best > alpha) alpha = best; if (alpha >= beta) break; }
    return best;
  }
  let best = Infinity;
  for (const m of ms) { const v = search(apply(b, m), other(col), depth - (m.caps.length ? 0.5 : 1), alpha, beta, me, deadline); if (v < best) best = v; if (best < beta) beta = best; if (alpha >= beta) break; }
  return best;
}
// level: глубина перебора (компьютер клуба «любитель»: 4 полухода), с небольшой случайностью
function botMove(b, col, level = 4) {
  const ms = moves(b, col); if (!ms.length) return null;
  if (ms.length === 1) return ms[0];
  const deadline = Date.now() + 700;
  let best = null, bv = -Infinity;
  for (const m of ms) {
    const v = search(apply(b, m), other(col), level - 1, -Infinity, Infinity, col, deadline) + Math.random() * 12;
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}
module.exports = { start, moves, apply, captures, key, botMove, evaluate, colorOf, isKing, other, lastRow };
