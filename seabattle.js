'use strict';
// Морской бой: поле 10×10, флот 4 + 3 + 3 + 2 + 2 + 2 + 1 + 1 + 1 + 1, корабли не касаются даже углами.
// Клетка = r*10 + c. Попал или потопил: стреляешь ещё; мимо: ход соперника. Вокруг потопленного корабля клетки
// отмечаются сами. Кто первым потопил весь флот, тот победил. Здесь же расстановка и компьютерный соперник.
const N = 10, FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
const around = i => { const r = (i / N) | 0, c = i % N, out = []; for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if ((dr || dc) && rr >= 0 && rr < N && cc >= 0 && cc < N) out.push(rr * N + cc); } return out; };
// случайная расстановка: корабли не пересекаются и не касаются
function place(rnd = Math.random) {
  for (let tries = 0; tries < 200; tries++) {
    const busy = new Uint8Array(N * N), ships = []; let ok = true;
    for (const len of FLEET) {
      let put = false;
      for (let k = 0; k < 300 && !put; k++) {
        const hor = rnd() < .5, r = (rnd() * (hor ? N : N - len + 1)) | 0, c = (rnd() * (hor ? N - len + 1 : N)) | 0, cells = [];
        for (let j = 0; j < len; j++) cells.push(hor ? r * N + c + j : (r + j) * N + c);
        if (cells.some(x => busy[x])) continue;
        cells.forEach(x => { busy[x] = 2; around(x).forEach(y => { if (!busy[y]) busy[y] = 1; }); });
        ships.push({ cells, hits: [] }); put = true;
      }
      if (!put) { ok = false; break; }
    }
    if (ok) return ships;
  }
  throw new Error('не удалось расставить флот');
}
// проверка присланной расстановки: состав флота, прямые корабли, нет касаний
function valid(ships) {
  if (!Array.isArray(ships) || ships.length !== FLEET.length) return false;
  const lens = ships.map(s => (s && Array.isArray(s.cells) ? s.cells.length : 0)).sort((a, b) => b - a);
  if (lens.join() !== FLEET.join()) return false;
  const own = new Map();
  for (let k = 0; k < ships.length; k++) {
    const cs = ships[k].cells.slice().sort((a, b) => a - b);
    if (!cs.every(x => Number.isInteger(x) && x >= 0 && x < N * N)) return false;
    const rows = new Set(cs.map(x => (x / N) | 0)), cols = new Set(cs.map(x => x % N));
    if (rows.size > 1 && cols.size > 1) return false;
    for (let j = 1; j < cs.length; j++) if (cs[j] - cs[j - 1] !== (rows.size === 1 ? 1 : N)) return false;
    for (const x of cs) { if (own.has(x)) return false; own.set(x, k); }
  }
  for (const [x, k] of own) for (const y of around(x)) if (own.has(y) && own.get(y) !== k) return false;
  return true;
}
// выстрел по полю: shots — 0 неизвестно, 1 мимо, 2 попал, 3 потоплен
function fire(ships, shots, cell) {
  if (shots[cell]) return { res: 'again' };
  const sh = ships.find(s => s.cells.includes(cell));
  if (!sh) { shots[cell] = 1; return { res: 'miss' }; }
  sh.hits.push(cell); shots[cell] = 2;
  if (sh.hits.length < sh.cells.length) return { res: 'hit' };
  sh.cells.forEach(x => { shots[x] = 3; around(x).forEach(y => { if (!shots[y]) shots[y] = 1; }); });
  return { res: 'sunk', ship: sh.cells.slice(), all: ships.every(s => s.hits.length === s.cells.length) };
}
// компьютер: ищет по шахматной сетке, после попадания добивает вдоль линии.
// sloppy — доля «небрежных» выстрелов наугад, чтобы компьютер играл как живой любитель, а не идеально
function botShot(shots, rnd = Math.random, sloppy = 0) {
  const hits = []; for (let i = 0; i < N * N; i++) if (shots[i] === 2) hits.push(i);
  const free = i => i >= 0 && i < N * N && !shots[i];
  if (hits.length && rnd() >= sloppy * .6) {   // иногда отвлекается от раненого корабля, как живой игрок
    const cand = [];
    if (hits.length >= 2) {
      const hor = ((hits[0] / N) | 0) === ((hits[1] / N) | 0), s = hits.slice().sort((a, b) => a - b), a = s[0], b = s[s.length - 1];
      if (hor) { if (a % N > 0 && free(a - 1)) cand.push(a - 1); if (b % N < N - 1 && free(b + 1)) cand.push(b + 1); }
      else { if (free(a - N)) cand.push(a - N); if (free(b + N)) cand.push(b + N); }
    }
    if (!cand.length) for (const h of hits) for (const [d, okEdge] of [[-1, h % N > 0], [1, h % N < N - 1], [-N, true], [N, true]]) if (okEdge && free(h + d)) cand.push(h + d);
    if (cand.length) return cand[(rnd() * cand.length) | 0];
  }
  const loose = rnd() < sloppy;
  let pool = []; for (let i = 0; i < N * N; i++) if (!shots[i] && (loose || ((((i / N) | 0) + (i % N)) % 2 === 0))) pool.push(i);
  if (!pool.length) for (let i = 0; i < N * N; i++) if (!shots[i]) pool.push(i);
  return pool[(rnd() * pool.length) | 0];
}
module.exports = { N, FLEET, place, valid, fire, botShot, around };
