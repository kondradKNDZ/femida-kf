// Схожі імена: одна людина, записана по-різному («Mimi Diamond» і «Mimi Diamond/Anton», «Петро Новак» і «Петро Новак »,
// «Олена Коваль» і «Олена Ковал»). Це підказка для перевірки, тож поріг обережний: краще пропустити, ніж засипати хибними парами.

/** Слова імені малими літерами, без знаків і апострофів. */
const words = (s) => String(s ?? '').toLowerCase().replace(/[’'ʼ`]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Відстань Левенштейна з межею: більше за max — повертає max + 1. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Чи схожі два імена на одну людину. */
function similar(a, b) {
  const [x, y] = [words(a), words(b)];
  if (!x.length || !y.length) return false;
  const [jx, jy] = [x.join(' '), y.join(' ')];
  if (jx === jy) return true;
  // Одне ім’я — початок іншого, і в коротшому щонайменше два слова: «Mimi Diamond» і «Mimi Diamond Anton»
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 2 && short.every((w, i) => long[i] === w)) return true;
  // Ті самі слова в іншому порядку: «Новак Петро» і «Петро Новак»
  if (x.length === y.length && x.length >= 2 && [...x].sort().join(' ') === [...y].sort().join(' ')) return true;
  // Описка: одна-дві літери на довге ім’я
  const max = Math.min(jx.length, jy.length) >= 14 ? 2 : Math.min(jx.length, jy.length) >= 8 ? 1 : 0;
  return max > 0 && distance(jx, jy, max) <= max;
}

/**
 * Пари схожих записів: list — [{ name, passport, … }]. Записи з різними вказаними паспортами — різні люди,
 * з однаковим паспортом — одна людина, навіть коли імена зовсім різні.
 */
function pairs(list) {
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const [a, b] = [list[i], list[j]];
      const [pa, pb] = [String(a.passport ?? '').trim(), String(b.passport ?? '').trim()];
      if (pa && pb) { if (pa === pb) out.push([a, b, 'passport']); continue; }
      if (similar(a.name, b.name)) out.push([a, b, 'name']);
    }
  }
  return out;
}

module.exports = { similar, pairs, words, distance };
