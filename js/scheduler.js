// Gerador automático de escala (porta do planejador "Escala 5x2 — Planejamento").
// Módulo puro: não acessa banco nem DOM. Códigos por dia:
//   'T' trabalho · 'HT' trabalho em feriado · 'F' folga/DSR · 'H' feriado não trabalhado · 'V' férias (migração 026).
// Férias vêm sempre de fixed(id, key) = 'V': não viram trabalho nem DSR, não são publicadas, a semana com férias
// não tem mínimo de 2 DSR e, no ciclo, a contagem de DSR recomeça na volta das férias.
import { holidayFor } from './holidays.js?v=20261205-1';
import { dsrDepoisDasFerias } from './ferias.js?v=ferias';
import { CHANGE_DATE, dsrPeriods, periodRanges, getDsrPolicy, weeklyHourLimit, cycleFor, cycleDsrTarget } from './schedule-policy.js?v=ciclo-14';

export const MODELS = Object.freeze([
  { value: '1111100', label: 'Seg–Sex (folga sáb + dom)' },
  { value: '1111110', label: 'Seg–Sáb, folga rotativa no meio da semana' },
  { value: '1111111', label: 'Seg–Dom, operação contínua com revezamento' }
]);
export const SITUACAO = Object.freeze({ T: 'trabalho', HT: 'trabalho', F: 'folga', H: 'feriado' });
export const isWork = code => code === 'T' || code === 'HT';
// Férias (V): no ciclo com férias o mínimo de DSR conta só os dias depois da volta (ferias.js).
// vacationTarget(alvo, [um booleano por dia do ciclo: true = férias], fimDeSemana?): com férias no ciclo, só contam os
// dias depois da volta. Regime compensatório: ⌈dias × 2 ÷ 7⌉ (dsrDepoisDasFerias). 2 folgas por semana
// (fimDeSemana = [um booleano por dia do ciclo: true = sábado ou domingo]): os sábados e domingos depois da volta.
export function vacationTarget(alvo, ferias, fimDeSemana = null) {
  if (!fimDeSemana) return dsrDepoisDasFerias(alvo, ferias);
  const ultimo = ferias.lastIndexOf(true);
  return !alvo || ultimo < 0 ? alvo : fimDeSemana.slice(ultimo + 1).filter(Boolean).length;
}
// Dias do ciclo em que vale a nova regra (o alvo do ciclo conta só eles): todos, salvo em dezembro/2026 no mês do
// calendário, quando 1 a 15/12 ainda seguem a regra antiga.
export const naRegra = d => d.inPeriod && d.date >= CHANGE_DATE;
// Alvo de uma pessoa na grade (dias com inPeriod = ciclo), com as férias dela e a regra de DSR da política.
export const targetOfRow = (alvo, days, row, policy = getDsrPolicy()) => vacationTarget(alvo,
  days.flatMap((d, i) => naRegra(d) ? [row[i] === 'V'] : []),
  policy.regime === 'semanal' ? days.flatMap(d => naRegra(d) ? [d.dow >= 5] : []) : null);

const pad = n => String(n).padStart(2, '0');
export const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dm = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;

// Índice 0 = segunda ... 6 = domingo.
export function parseOps(value) {
  const list = typeof value === 'string' ? [...value].map(c => c === '1' ? 1 : 0) : (value || []).map(v => v ? 1 : 0);
  return Array.from({ length: 7 }, (_, i) => list[i] ? 1 : 0);
}

// Semanas completas (segunda a domingo) que cobrem o período [start, end] (ex.: o mês do ciclo).
// inPeriod marca os dias do período; os demais são só referência (não são publicados).
export function buildPeriodDays(start, end) {
  const first = new Date(start.getFullYear(), start.getMonth(), start.getDate()), last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  const gridStart = addDays(first, -((first.getDay() + 6) % 7)), gridEnd = addDays(last, 6 - ((last.getDay() + 6) % 7));
  const days = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1))
    days.push({ date: d, key: dateKey(d), dow: (d.getDay() + 6) % 7, inPeriod: d >= first && d <= last, holiday: holidayFor(d) });
  return days;
}
// Mês do calendário (month 0-based).
export const buildMonthDays = (year, month) => buildPeriodDays(new Date(year, month, 1), new Date(year, month + 1, 0));
// Período pedido: { start, end } ou, por compatibilidade, { year, month } (mês do calendário).
const rangeOf = o => o.start && o.end ? { start: o.start, end: o.end } : { start: new Date(o.year, o.month, 1), end: new Date(o.year, o.month + 1, 0) };
const periodOf = days => { const inside = days.filter(d => d.inPeriod); return { start: inside[0].date, end: inside.at(-1).date }; };

function combos(list, size) {
  if (size <= 0) return [[]];
  if (size === 1) return list.map(x => [x]);
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) out.push([list[i], list[j]]);
  return out;
}

// Sorteio reproduzível (mulberry32): a mesma semente gera a mesma escala; "Gerar outra opção" muda a semente.
export function seededRandom(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffled(list, seed) {
  const out = list.slice(), rnd = seededRandom(seed);
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

// Ciclos inteiros dentro da grade com dias a partir de 14/12/2026 (regras por ciclo): [{ start, end, idx, domingos }].
// No ciclo de transição (dezembro/2026 no mês do calendário), start é 14/12: as regras do ciclo contam a partir dele.
export function ciclosDaGrade(days, policy = getDsrPolicy()) {
  const out = [];
  if (!days.length) return out;
  for (let c = cycleFor(days[0].date, policy.cycleStartDay); c.start <= days.at(-1).date; c = cycleFor(addDays(c.end, 1), policy.cycleStartDay)) {
    if (c.end < CHANGE_DATE || c.start < days[0].date || c.end > days.at(-1).date) continue;
    const start = c.start < CHANGE_DATE ? CHANGE_DATE : c.start;
    const idx = days.map((d, i) => i).filter(i => days[i].date >= start && days[i].date <= c.end);
    out.push({ start, end: c.end, idx, domingos: idx.filter(i => days[i].dow === 6) });
  }
  return out;
}
/**
 * Regra do domingo (obrigatória a partir de 14/12/2026): cada pessoa tem pelo menos 1 DSR num domingo em cada
 * ciclo (mês). É um dos DSR do ciclo, não uma folga a mais. Feriado não conta como DSR. Quem não tem domingo
 * possível (todos de férias ou feriado) não é cobrado. row: códigos da pessoa; domingos: índices dos domingos.
 */
export const faltaDomingoDsr = (row, domingos) =>
  domingos.length > 0 && !domingos.some(i => row[i] === 'F') && domingos.some(i => row[i] !== 'V' && row[i] !== 'H');

// Estado anterior à grade: dias seguidos de trabalho e domingos seguidos trabalhados.
export function seed(id, start, history) {
  let run = 0, sundays = 0;
  while (run < 7 && history(id, addDays(start, -(run + 1))) === 'T') run++;
  while (sundays < 8 && history(id, addDays(start, -1 - 7 * sundays)) === 'T') sundays++;
  return { run, sundays };
}

/**
 * Gera a escala de um mês.
 * employees: [{id, sexo|sex}] · ops: '1111110' ou array · fixed(id, key) → 'T'|'F'|'H'|null
 * history(id, date) → 'T'|'F'|'H'|'' para datas anteriores à grade.
 * required: pessoas pedidas em cada dia da grade (padrão de cobertura, cobertura.js) ou null.
 * consecutivas: 'juntas' (preferir as 2 folgas juntas), 'indiferente' ou 'proibir' (evitar DSR em dias seguidos).
 * seed: muda a ordem das pessoas e o desempate (0 = escala de sempre; "Gerar outra opção" usa 1, 2, 3...).
 * desenho(pi, i) → 'T'|'F'|null: dia desenhado no Padrão de grupo (preferência forte; as regras vêm antes).
 * Regra do domingo: a pessoa que chega ao último domingo livre do ciclo sem DSR em domingo folga nele.
 */
export function generateSchedule(options) {
  const { employees, ops = '1111110', preferTogether = true, holidayOff = true, minPerDay = 0, required = null,
    consecutivas = preferTogether ? 'juntas' : 'indiferente', seed: semente = 0, desenho = null,
    fixed = () => null, history = () => '', policy = getDsrPolicy() } = options;
  const { start, end } = rangeOf(options);
  const days = buildPeriodDays(start, end), op = parseOps(ops), sundayLimit = policy.comercio ? 3 : 4;
  const codes = employees.map(() => []);
  const state = employees.map(e => {
    const s = seed(e.id, days[0].date, history);
    return { run: s.run, gap: s.sundays, lastW: s.sundays > 0 };
  });
  // Regra do domingo: domingos com DSR no período e o último domingo em que cada pessoa ainda pode folgar.
  // No ciclo de transição (dezembro/2026), só os domingos a partir de 14/12.
  const regraDomingo = days.some(naRegra);
  const domingosDsr = employees.map(() => 0);
  const ultimoDomingo = employees.map(e => days.reduce((k, d, i) => naRegra(d) && d.dow === 6 && !fixed(e.id, d.key) && !holidayFor(d.date, e.municipio) ? i : k, -1));
  for (let w = 0; w < days.length / 7; w++) {
    const wk = days.slice(w * 7, w * 7 + 7);
    const allOld = wk.every(d => d.date < CHANGE_DATE), allNew = wk.every(d => d.date >= CHANGE_DATE);
    // Feriados por pessoa: nacionais, da empresa e os do município dela.
    const hol = employees.map(e => wk.map(d => holidayFor(d.date, e.municipio)));
    const fixH = hol.map(row => row.map(h => Boolean(h) && holidayOff));
    const fx = employees.map(e => wk.map(d => fixed(e.id, d.key) || null));
    const restFixed = (pi, i) => fx[pi][i] === 'F' || fx[pi][i] === 'H' || fx[pi][i] === 'V' || (fx[pi][i] === null && fixH[pi][i]);
    // Carga = pessoas sem trabalhar no dia; começa pelas folgas já fixadas.
    const load = wk.map((_, i) => employees.filter((_, pi) => restFixed(pi, i)).length);
    const order = semente ? shuffled(employees.map((_, pi) => pi), semente + w) : employees.map((_, pi) => pi);
    order.forEach(pi => {
      const e = employees[pi], s = state[pi], fem = (e.sexo ?? e.sex) === 'F';
      // Folga no dia anterior à semana (para não emendar DSR quando as folgas seguidas não são permitidas).
      const prevOff = (w ? codes[pi][w * 7 - 1] : history(e.id, addDays(wk[0].date, -1))) === 'F';
      const nonOp = wk.filter((d, i) => !op[i] && !fixH[pi][i]).length;
      // Semana com férias: sem mínimo de DSR (os dias livres dela continuam com a distribuição normal de trabalho).
      const R = fx[pi].includes('V') ? 0 : allOld ? Math.min(2, Math.max(1, nonOp)) : 2;
      const free = i => fx[pi][i] === null && !hol[pi][i];
      const counts = i => wk[i].date >= CHANGE_DATE || allOld;
      const cand = wk.map((d, i) => i).filter(i => free(i) && (allOld || allNew || wk[i].date >= CHANGE_DATE));
      const fixedOff = wk.map((d, i) => i).filter(i => fx[pi][i] === 'F' && !hol[pi][i] && counts(i)).length;
      const need = Math.max(0, R - fixedOff);
      let list = combos(cand, Math.min(need, cand.length));
      if (!allOld && !allNew) {
        const nw = cand.filter(i => wk[i].date >= CHANGE_DATE);
        const od = wk.map((d, i) => i).filter(i => free(i) && wk[i].date < CHANGE_DATE);
        list = combos(nw, Math.min(need, nw.length));
        for (const extra of od) for (const q of combos(nw, Math.min(need, nw.length))) list.push([extra, ...q]);
      }
      const ultimaChance = regraDomingo && domingosDsr[pi] === 0 && ultimoDomingo[pi] === w * 7 + 6;
      const forceSun = !restFixed(pi, 6) && cand.includes(6) && (ultimaChance || (fem ? s.lastW : s.gap >= sundayLimit - 1));
      let best = null, bestScore = Infinity, fallback = null, fallbackScore = Infinity;
      // Sem combinação com no máximo 6 dias seguidos (ex.: semana da regra antiga, com 1 DSR, em que a mulher precisa
      // folgar no domingo depois de trabalhar no anterior): tenta com uma folga a mais na semana (nunca quebra regra).
      const avaliar = c => {
        if (forceSun && !c.includes(6)) return;
        let run = s.run, longest = 0;
        for (let i = 0; i < 7; i++) {
          if (c.includes(i) || restFixed(pi, i)) run = 0; else longest = Math.max(longest, ++run);
        }
        let score = 0;
        for (const i of c) {
          score += op[i] ? load[i] * 10 : -1000;
          if (minPerDay > 0 && op[i] && employees.length - (load[i] + 1) < minPerDay) score += 300;
          score += ((i + pi + w * 3 + semente) % 7) * 0.1;
          // Padrão de cobertura: folga no dia em que sobra mais gente além do pedido; abaixo do pedido pesa muito.
          const r = required?.[w * 7 + i];
          if (r != null && op[i]) { const after = employees.length - load[i] - 1; score += r * 10 + (after < r ? 300 * (r - after) : 0); }
        }
        if (consecutivas === 'proibir') { if (c.some((x, k) => k && x - c[k - 1] === 1) || (c.includes(0) && prevOff)) score += 500; }
        else if (c.length === 2 && consecutivas === 'juntas' && c[1] - c[0] !== 1) score += 15;
        if (c.length > need) score += 40;
        // Padrão de grupo: segue o desenho (folga onde ele tem folga), salvo quando uma regra obriga outra coisa.
        if (desenho) for (let i = 0; i < 7; i++) { const want = desenho(pi, w * 7 + i); if (want && (want === 'F') !== c.includes(i)) score += 400; }
        // Folga fora do desenho (ex.: DSR obrigatório na 1ª semana por causa dos dias trabalhados antes do ciclo): no
        // dia mais perto de uma folga do desenho, para mudar o mínimo da semana.
        if (desenho) {
          const folgas = [0, 1, 2, 3, 4, 5, 6].filter(i => desenho(pi, w * 7 + i) === 'F');
          if (folgas.length) for (const i of c) if (desenho(pi, w * 7 + i) === 'T') score += 12 * Math.min(...folgas.map(j => Math.abs(j - i)));
        }
        if (!fem && c.includes(6) && op[6]) score -= s.gap * 4;
        if (longest <= 6) { if (score < bestScore) { bestScore = score; best = c; } }
        else if (longest * 100 + score < fallbackScore) { fallbackScore = longest * 100 + score; fallback = c; }
      };
      list.forEach(avaliar);
      // Só na regra antiga: na nova, a semana tem no máximo 2 DSR.
      if (!best && allOld && need < cand.length) combos(cand, need + 1).forEach(avaliar);
      // Dia sem operação vira folga, salvo ajuste manual. Na nova regra (a partir de 14/12/2026), sem passar de 2 DSR
      // na semana: com 3 ou mais dias sem operação, os que passarem de 2 ficam de trabalho.
      const chosen = [...(best || fallback || [])];
      let dsrNovos = fixedOff + chosen.filter(i => counts(i)).length;
      for (const i of cand.filter(i => !op[i] && !chosen.includes(i))) {
        if (!allOld && counts(i)) { if (dsrNovos >= 2) continue; dsrNovos++; }
        chosen.push(i);
      }
      chosen.forEach(i => load[i]++);
      let run = s.run;
      for (let i = 0; i < 7; i++) {
        const holiday = Boolean(hol[pi][i]), f = fx[pi][i];
        const code = f === 'V' ? 'V' : f === 'T' ? (holiday ? 'HT' : 'T') : f === 'F' ? (holiday ? 'H' : 'F') : f === 'H' ? 'H'
          : fixH[pi][i] ? 'H' : chosen.includes(i) ? 'F' : holiday ? 'HT' : 'T';
        codes[pi].push(code);
        run = isWork(code) ? run + 1 : 0;
      }
      s.run = run;
      const sunday = codes[pi][codes[pi].length - 1];
      if (isWork(sunday)) { s.gap++; s.lastW = true; } else { s.gap = 0; s.lastW = false; }
      if (sunday === 'F' && naRegra(wk[6])) domingosDsr[pi]++;
    });
  }
  return { employees, days, codes, ops: op, holidayOff, minPerDay, start, end, seed: semente };
}

// Acrescenta folgas até cumprir metas por período (ex.: meta da empresa 5 DSR de 16 a 31/12),
// preferindo a última semana e o dia com menos gente de folga. Folga a mais nunca quebra regra.
// ranges: [{from, to, required}] em datas absolutas (periodRanges).
export function applyPeriodGoal(result, ranges, fixed = () => null) {
  const { days, employees } = result, codes = result.codes.map(row => [...row]);
  const load = days.map((_, i) => codes.filter(row => !isWork(row[i])).length);
  let added = 0;
  employees.forEach((e, pi) => {
    for (const period of ranges) {
      const idx = days.map((d, i) => i).filter(i => days[i].inPeriod && days[i].date >= period.from && days[i].date <= period.to);
      let count = idx.filter(i => codes[pi][i] === 'F').length;
      while (count < period.required) {
        const options = idx.filter(i => codes[pi][i] === 'T' && fixed(e.id, days[i].key) !== 'T');
        if (!options.length) break;
        const pick = options.reduce((a, b) => (load[b] * 10 - Math.floor(b / 7) * 100) < (load[a] * 10 - Math.floor(a / 7) * 100) ? b : a);
        codes[pi][pick] = 'F'; load[pick]++; count++; added++;
      }
    }
  });
  return { ...result, codes, added };
}

/**
 * Ajusta cada pessoa para fechar o ciclo com exatamente `target` DSR (alvo do Gerar escala: sábados + domingos do ciclo
 * na regra de 2 folgas por semana; ⌈dias × 2 ÷ 7⌉ no regime compensatório).
 * Regra semanal: nunca tira DSR de uma semana (2 por semana): só MOVE folgas entre a parte de dentro e a de
 * fora do ciclo nas semanas que atravessam a borda (ex.: 28/12–03/01 → as folgas de 28 a 31/12 vão para 02 e 03/01).
 * Regime por ciclo (empresa): sem mínimo por semana, a folga a mais pode sair de qualquer semana.
 * Se faltar DSR e não houver o que mover, acrescenta uma folga numa semana que ainda não tem 2 (regra semanal).
 * Não mexe em dias fixados, feriados, dias anteriores a 14/12/2026 nem faz trabalhar em dia sem operação;
 * nunca cria mais de 6 dias seguidos e não tira folga de domingo.
 * protect: metas por período que não podem cair abaixo do mínimo (ex.: 5 DSR de 16 a 31/12).
 */
export function fitCycleTarget(result, baseTarget, { fixed = () => null, history = () => '', protect = [], policy = getDsrPolicy() } = {}) {
  const { days, employees } = result, codes = result.codes.map(row => [...row]), op = parseOps(result.ops || '1111111');
  const weeks = Array.from({ length: days.length / 7 }, (_, w) => Array.from({ length: 7 }, (_, i) => w * 7 + i));
  const boundary = weeks.filter(ix => ix.some(i => days[i].inPeriod) && ix.some(i => !days[i].inPeriod));
  const unmet = [];
  let moved = 0, added = 0;
  // Pessoas sem trabalhar em cada dia: a folga acrescentada vai para o dia menos carregado.
  const load = days.map((_, i) => codes.filter(row => !isWork(row[i])).length);
  employees.forEach((e, pi) => {
    const row = codes[pi], startRun = seed(e.id, days[0].date, history).run;
    const target = targetOfRow(baseTarget, days, row, policy);
    const free = i => !fixed(e.id, days[i].key) && !holidayFor(days[i].date, e.municipio) && days[i].date >= CHANGE_DATE;
    const count = () => days.reduce((n, d, i) => n + (naRegra(d) && row[i] === 'F' ? 1 : 0), 0);
    const runOk = () => { let r = startRun; for (const c of row) { r = isWork(c) ? r + 1 : 0; if (r > 6) return false; } return true; };
    const trySwap = (fromList, toList) => {
      for (const a of fromList) for (const b of toList) {
        row[a] = 'T'; row[b] = 'F';
        if (runOk()) return true;
        row[a] = 'F'; row[b] = 'T';
      }
      return false;
    };
    const inRange = (r, i) => days[i].date >= r.from && days[i].date <= r.to;
    const keepsGoals = i => protect.every(r => !inRange(r, i) ||
      days.filter((d, j) => d.inPeriod && inRange(r, j) && row[j] === 'F').length - 1 >= r.required);
    // Sobrou DSR no ciclo: (1) leva a folga para o lado de fora da semana de borda;
    // (2) senão, tira a folga a mais de uma semana que tem 3 ou mais (ela continua com 2).
    while (count() > target) {
      let ok = boundary.some(ix => trySwap(
        // Só folga de dia COM operação pode virar trabalho: sábado/domingo sem operação continuam folga.
        ix.filter(i => days[i].inPeriod && row[i] === 'F' && free(i) && op[days[i].dow] && days[i].dow !== 6 && keepsGoals(i)).reverse(),
        ix.filter(i => !days[i].inPeriod && row[i] === 'T' && free(i))));
      if (!ok) {
        // Regime por ciclo: não há mínimo por semana, então a folga a mais pode sair de qualquer semana.
        const perWeek = policy.regime === 'ciclo' ? 0 : 2;
        const surplus = weeks.filter(ix => ix.filter(i => row[i] === 'F').length > perWeek).flatMap(ix =>
          ix.filter(i => days[i].inPeriod && row[i] === 'F' && free(i) && days[i].dow !== 6 && op[days[i].dow] && keepsGoals(i)));
        for (const i of surplus.reverse()) { row[i] = 'T'; if (runOk()) { ok = true; load[i]--; break; } row[i] = 'F'; }
      }
      // (3) A folga só sai do ciclo se a semana vizinha também folgar mais perto da borda (senão ficariam 7 dias seguidos
      // de trabalho): muda o dia de uma folga dessa semana, que continua com o mesmo número de folgas, e leva a folga
      // da semana de borda para fora. Ex.: folgas em 06 e 07/01 → 07 e 10/01, e a de 12/01 vai para 16/01.
      if (!ok) ok = boundary.some(ix => {
        const w = Math.floor(ix[0] / 7);
        const from = ix.filter(i => days[i].inPeriod && row[i] === 'F' && free(i) && op[days[i].dow] && days[i].dow !== 6 && keepsGoals(i));
        const to = ix.filter(i => !days[i].inPeriod && row[i] === 'T' && free(i));
        if (!from.length || !to.length) return false;
        for (const nb of [weeks[w - 1], weeks[w + 1]]) {
          if (!nb || !nb.every(i => days[i].inPeriod)) continue;
          const sai = nb.filter(i => row[i] === 'F' && free(i) && op[days[i].dow] && days[i].dow !== 6 && keepsGoals(i));
          const entra = nb.filter(i => row[i] === 'T' && free(i));
          for (const p of sai) for (const q of entra) {
            row[p] = 'T'; row[q] = 'F';
            if (trySwap(from, to)) return true;
            row[p] = 'F'; row[q] = 'T';
          }
        }
        return false;
      });
      if (!ok) break;
      moved++;
    }
    // Faltou DSR no ciclo: traz uma folga de fora (dia com operação) ou acrescenta uma folga a mais.
    while (count() < target) {
      let ok = boundary.some(ix => trySwap(
        ix.filter(i => !days[i].inPeriod && row[i] === 'F' && free(i) && op[days[i].dow] && days[i].dow !== 6),
        ix.filter(i => days[i].inPeriod && row[i] === 'T' && free(i))));
      if (ok) { moved++; continue; }
      // 2 folgas por semana: a folga a mais só entra em semana que ainda não tem 2.
      const semanaCheia = i => policy.regime === 'semanal' && weeks[Math.floor(i / 7)].filter(j => row[j] === 'F').length >= 2;
      const options = days.map((d, i) => i).filter(i => days[i].inPeriod && row[i] === 'T' && free(i) && !semanaCheia(i));
      if (!options.length) break;
      const extra = options.reduce((a, b) => load[b] < load[a] || (load[b] === load[a] && b > a) ? b : a);
      row[extra] = 'F'; load[extra]++; added++;
    }
    if (count() !== target) unmet.push(e.id);
  });
  return { ...result, codes, cycleTarget: baseTarget, moved, addedForTarget: added, unmet };
}

// Escala final do mês: regra semanal + metas que bloqueiam (regime compensatório ou meta obrigatória).
export function buildSchedule(options) {
  const base = generateSchedule(options), policy = options.policy || getDsrPolicy();
  const enforced = periodRanges(base.start, base.end, 'enforced', policy);
  return enforced.length ? applyPeriodGoal(base, enforced, options.fixed) : { ...base, added: 0 };
}

/**
 * Confere a escala. Retorna problemas por pessoa ('erro' impede publicar; 'aviso' não),
 * marcação por célula, cobertura diária e contagem de DSR no mês.
 */
export function validateSchedule({ employees, days, codes, ops = '1111111', holidayOff = true, minPerDay = 0,
  history = () => '', policy = getDsrPolicy(), cycleTarget = null }) {
  const op = parseOps(ops), sundayLimit = policy.comercio ? 3 : 4, { start, end } = periodOf(days);
  const issues = employees.map(() => []), flags = codes.map(row => row.map(() => ''));
  // Marcação da célula: erro > aviso > seis (semana com 6 dias de trabalho, só para avisar).
  const RANK = { '': 0, seis: 1, aviso: 2, erro: 3 };
  const mark = (pi, i, level) => { if (RANK[level] > RANK[flags[pi][i]]) flags[pi][i] = level; };
  const enforced = periodRanges(start, end, 'enforced', policy), goals = periodRanges(start, end, 'goal', policy);
  employees.forEach((e, pi) => {
    const row = codes[pi], fem = (e.sexo ?? e.sex) === 'F', s = seed(e.id, days[0].date, history), add = (level, text, rule = '') => issues[pi].push({ level, text, rule });
    let run = s.run;
    row.forEach((code, i) => {
      if (!isWork(code)) { run = 0; return; }
      run++;
      if (run > 6) { mark(pi, i, 'erro'); if (run === 7) add('erro', `7 dias seguidos de trabalho até ${dm(days[i].date)} (máximo 6)`, 'seguidos'); }
    });
    // Exatamente 6 dias seguidos de trabalho (por exemplo, quinta a terça, atravessando a semana): aviso, não bloqueia.
    // Conta os dias trabalhados antes da grade. Se os 6 dias caem na mesma semana, o aviso (ou erro) da semana já cobre.
    let streak = s.run;
    const closeStreak = last => {
      if (streak !== 6) return;
      const first = last - 5, from = Math.max(0, first);
      if (!days.slice(from, last + 1).some(d => d.inPeriod)) return;
      for (let k = from; k <= last; k++) mark(pi, k, 'seis');
      if (first >= 0 && Math.floor(first / 7) === Math.floor(last / 7)) return;
      add('aviso', `6 dias seguidos de trabalho (${dm(addDays(days[0].date, first))} a ${dm(days[last].date)})`, 'seis-seguidos');
    };
    row.forEach((code, i) => { if (isWork(code)) streak++; else { if (i > 0) closeStreak(i - 1); streak = 0; } });
    closeStreak(row.length - 1);
    for (let w = 0; w < days.length / 7; w++) {
      const wk = days.slice(w * 7, w * 7 + 7), cs = row.slice(w * 7, w * 7 + 7), label = `semana de ${dm(wk[0].date)} a ${dm(wk[6].date)}`;
      let weekError = false;
      if (wk[6].date < CHANGE_DATE) {
        if (!cs.some(c => c === 'F' || c === 'H')) { weekError = true; add('erro', `${label}: sem repouso`); cs.forEach((c, i) => mark(pi, w * 7 + i, 'erro')); }
      } else {
        const range = wk.map((d, i) => i).filter(i => wk[i].date >= CHANGE_DATE);
        const dsr = range.filter(i => cs[i] === 'F').length;
        if (policy.regime === 'semanal' && dsr < 2 && !cs.includes('V')) {
          weekError = true;
          add('erro', `${label}: ${dsr} DSR (mínimo 2 — Portaria MTE 2.041/2026, art. 4º, § 1º)`);
          range.forEach(i => { if (isWork(cs[i])) mark(pi, w * 7 + i, 'erro'); });
        }
        // 2 folgas por semana, nem mais: a 3ª DSR da semana também é erro.
        if (policy.regime === 'semanal' && dsr > 2) {
          weekError = true;
          add('erro', `${label}: ${dsr} DSR (máximo 2 em cada semana de segunda a domingo)`, 'dsr-maximo');
          range.forEach(i => { if (cs[i] === 'F') mark(pi, w * 7 + i, 'erro'); });
        }
        if (range.length === 7) {
          const hours = cs.filter(isWork).length * policy.jornadaMin / 60, limit = weeklyHourLimit(wk[6].date);
          // Regime por ciclo (empresa): a semana pode ter 6 dias de trabalho; as horas acima do limite viram aviso.
          if (hours > limit + 0.01) {
            if (policy.regime === 'ciclo') add('aviso', `${label}: ${hours.toFixed(1).replace('.', ',')}h (limite ${limit}h na semana)`, 'horas');
            else { weekError = true; add('erro', `${label}: ${hours.toFixed(1).replace('.', ',')}h (limite ${limit}h)`); }
          }
        }
      }
      // Semana (segunda a domingo) com 6 dias de trabalho: marcação para avisar (inclusive na 6×1, antes de 14/12/2026).
      // Se a semana já tem erro (DSR ou horas), o erro basta e o aviso não se repete.
      if (cs.filter(isWork).length === 6) {
        cs.forEach((c, i) => { if (isWork(c)) mark(pi, w * 7 + i, 'seis'); });
        if (!weekError) add('aviso', `${label}: 6 dias de trabalho (só 1 dia sem trabalho)`, 'seis-dias');
      }
    }
    for (const c of ciclosDaGrade(days, policy)) {
      // Regime por ciclo: cada ciclo inteiro dentro da grade precisa de ⌈dias × 2 ÷ 7⌉ DSR, em qualquer dia dele.
      if (policy.regime === 'ciclo') {
        const required = vacationTarget(cycleDsrTarget(c.start, c.end), c.idx.map(i => row[i] === 'V'));
        const got = c.idx.filter(i => row[i] === 'F').length;
        if (got < required) add('erro', `ciclo de ${dm(c.start)} a ${dm(c.end)} com ${got} DSR (mínimo ${required}: dias do ciclo × 2 ÷ 7)`, 'ciclo-dsr');
      }
      // Pelo menos 1 DSR num domingo em cada ciclo (vale em todos os regimes).
      if (faltaDomingoDsr(row, c.domingos)) {
        add('erro', `ciclo de ${dm(c.start)} a ${dm(c.end)} sem nenhum DSR em domingo (mínimo 1 por ciclo; feriado não conta)`, 'domingo-dsr');
        c.domingos.forEach(i => { if (isWork(row[i])) mark(pi, i, 'erro'); });
      }
    }
    let sundays = s.sundays;
    days.forEach((d, i) => {
      if (d.dow !== 6) return;
      sundays = isWork(row[i]) ? sundays + 1 : 0;
      if (fem && sundays >= 2) { mark(pi, i, 'erro'); add('erro', `mulher em 2 domingos seguidos (${dm(d.date)}) — CLT art. 386`, 'domingo-mulher'); }
      if (!fem && d.date >= CHANGE_DATE && sundays === sundayLimit) {
        mark(pi, i, 'aviso'); add('aviso', `${sundayLimit} domingos seguidos sem folga (até ${dm(d.date)}) — Portaria art. 5º`);
      }
    });
    const countIn = period => days.filter((d, i) => d.inPeriod && d.date >= period.from && d.date <= period.to && row[i] === 'F').length;
    for (const period of enforced) {
      const got = countIn(period);
      if (got >= period.required) continue;
      const where = `${period.required} DSR de ${dm(period.from)} a ${dm(period.to)} (tem ${got})`;
      add('erro', period.rule === 'meta' ? `meta da empresa (política interna, não exigida pela Portaria): ${where}`
        : period.rule === 'compensatorio' ? `regime compensatório (ACT/CCT): ${where}` : `meta do mês: ${where}`);
    }
    for (const period of goals) {
      const got = countIn(period);
      if (got < period.required) add('aviso', `meta da empresa: ${period.required} DSR de ${dm(period.from)} a ${dm(period.to)} (tem ${got})`);
    }
  });
  const coverage = days.map((d, i) => codes.reduce((sum, row) => sum + (isWork(row[i]) ? 1 : 0), 0));
  const lowDays = days.map((d, i) => minPerDay > 0 && d.inPeriod && op[d.dow] === 1 && !(d.holiday && holidayOff) && coverage[i] < minPerDay);
  // Total de DSR no período (ciclo): informativo; o que bloqueia é a regra semanal.
  const dsrCount = codes.map(row => days.filter((d, i) => d.inPeriod && row[i] === 'F').length);
  // Alvo do ciclo (Gerar escala): aviso só para quem ficou fora do alvo por ajuste manual. Quem passa do alvo
  // apenas porque os dias sem operação do ciclo (ex.: 5 domingos e 5 segundas no Ter–Sáb) já somam mais
  // não tem problema nenhum: fica "ok" e a conferência mostra uma nota informativa.
  // O alvo conta só os dias da nova regra (em dezembro/2026, de 16 a 31).
  const offDays = days.filter(d => naRegra(d) && !op[d.dow] && !d.holiday).length;
  let aboveByOffDays = 0;
  const semanal = policy.regime === 'semanal';
  const sabados = days.filter(d => naRegra(d) && d.dow === 5).length, domingos = days.filter(d => naRegra(d) && d.dow === 6).length;
  const regraAlvo = semanal ? `1 por sábado e domingo do ciclo: ${sabados} + ${domingos}` : 'fórmula dias × 2 ÷ 7';
  const dsrRegra = codes.map(row => days.filter((d, i) => naRegra(d) && row[i] === 'F').length);
  if (cycleTarget) dsrRegra.forEach((n, pi) => {
    const vac = days.some((d, i) => naRegra(d) && codes[pi][i] === 'V'), target = targetOfRow(cycleTarget, days, codes[pi], policy);
    if (n === target || (vac && n > target)) return;   // com férias, DSR a mais antes das férias não é aviso
    if (n < target && policy.regime === 'ciclo') return;   // já é erro do ciclo
    if (n > target && offDays >= n) { aboveByOffDays++; return; }
    issues[pi].push({ level: 'aviso', text: `ciclo com ${n} DSR; o alvo é ${target} (${vac ? (semanal ? 'sábados e domingos' : 'dias') + ' depois da volta das férias' : regraAlvo})` });
  });
  const general = [];
  if (aboveByOffDays) {
    // Ex.: "ficaram com 10 DSR; a fórmula deu 31 dias × 2 ÷ 7 = 8,86 → 9, mas está OK porque a operação não funciona aos sábados e domingos".
    const names = ['segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados', 'domingos'].filter((_, i) => !op[i]);
    const stopped = names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0];
    const cycleDays = days.filter(naRegra).length, formula = (cycleDays * 2 / 7).toFixed(2).replace('.', ',');
    const conta = semanal ? `A regra de 2 folgas por semana deu ${sabados} sábados + ${domingos} domingos = ${cycleTarget}` : `A fórmula deu ${cycleDays} dias × 2 ÷ 7 = ${formula} → ${cycleTarget}`;
    general.push({ level: 'info', text: `${aboveByOffDays} pessoa(s) ficaram com ${offDays} DSR no ciclo. ${conta}, mas está OK: a operação não funciona aos ${stopped}, e esses ${offDays} dias do ciclo já são folga. Nenhum deles vira trabalho.` });
  }
  // Até 8h24 (42h em 5 dias) é a jornada adotada com base na liminar do STF: informada no topo, não é problema da escala.
  if (policy.jornadaMin > 504) general.push({ level: 'aviso', text: `Jornada acima de 8h24 por dia (${Math.floor(policy.jornadaMin / 60)}h${pad(policy.jornadaMin % 60)}): 5 dias passam de 42h por semana. Revise a jornada em config_escala.` });
  if (lowDays.some(Boolean)) general.push({ level: 'aviso', text: `${lowDays.filter(Boolean).length} dia(s) abaixo do mínimo de ${minPerDay} pessoas.` });
  const errors = issues.reduce((sum, list) => sum + list.filter(x => x.level === 'erro').length, 0);
  return { issues, flags, coverage, lowDays, dsrCount, dsrRegra, general, errors, publishable: errors === 0 };
}

// Lançamentos do período para public.salvar_escala_lote (dias fora do período são só referência).
// from ('AAAA-MM-DD'): dias anteriores não são publicados, para não reescrever o que já passou.
export function toJourneyItems({ employees, days, codes }, { from = '' } = {}) {
  const items = [];
  employees.forEach((e, pi) => days.forEach((d, i) => {
    if (d.inPeriod && d.key >= from && codes[pi][i] !== 'V') items.push({ funcionario_id: e.id, data: d.key, situacao: SITUACAO[codes[pi][i]] });
  }));
  return items;
}

// Lotes por pessoa: cada regra depende só dos lançamentos da própria pessoa, então dividir é seguro
// e mantém cada chamada bem abaixo do tempo limite da API.
export function chunkByEmployee(items, perChunk = 40) {
  const groups = new Map();
  for (const item of items) (groups.get(item.funcionario_id) || groups.set(item.funcionario_id, []).get(item.funcionario_id)).push(item);
  const people = [...groups.values()], chunks = [];
  for (let i = 0; i < people.length; i += perChunk) chunks.push(people.slice(i, i + perChunk).flat());
  return chunks;
}

// Diferença entre duas versões (ex.: "Só a lei" × "Meta da empresa").
export function compareSchedules(base, other) {
  const days = base.days.map((d, i) => ({
    key: d.key, date: d.date, inPeriod: d.inPeriod,
    base: base.codes.reduce((s, row) => s + (isWork(row[i]) ? 1 : 0), 0),
    other: other.codes.reduce((s, row) => s + (isWork(row[i]) ? 1 : 0), 0)
  })).filter(d => d.inPeriod && d.base !== d.other);
  const extra = other.codes.reduce((sum, row, pi) => sum + row.filter((c, i) => c === 'F' && base.codes[pi][i] !== 'F').length, 0);
  return { extraFolgas: extra, days };
}

export { dsrPeriods };
