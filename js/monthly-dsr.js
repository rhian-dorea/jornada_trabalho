import { weekDates, uses5x2, weekRequirement, cycleRequirement, enforcedPeriods, periodRanges, periodRule, policyFor, inicioDaRegra } from './schedule-policy.js?v=ciclo-mes';
import { isDsrDate } from './dsr-date.js?v=20261205-1';
import { holidayOf } from './holidays.js?v=20261205-1';
import { dsrDepoisDasFerias } from './ferias.js?v=ferias';

const fmt = d => `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getFullYear()).slice(-2)}`;
const PORTARIA_SEMANA = 'Portaria MTE 2.041/2026, art. 4º, § 1º';
// Férias (status 'V', migração 026): o dia de férias não é trabalho nem DSR. A semana com férias não tem mínimo
// de 2 DSR e, no ciclo com férias, a contagem recomeça na volta: ⌈(dias da volta até o fim do ciclo) × 2 ÷ 7⌉.
const VAC = 'V';
const vacDays = (employee, dates, statusAt) => dates.filter(d => statusAt(employee.id, d) === VAC).length;
const cycleRequired = (cycle, employee, statusAt) => dsrDepoisDasFerias(cycle.required, cycle.dates.map(d => statusAt(employee.id, d) === VAC));
// Regime de cada funcionário (migração 027): o escolhido em "Gerar escala" para o ciclo da data ou, sem registro,
// o da empresa. Toda regra abaixo usa a política do funcionário na data conferida.
const pol = (employee, date) => policyFor(employee?.id, date);

// Segundas-feiras das semanas que tocam o período.
function weekStarts(start, end) {
  const starts = [];
  for (let d = weekDates(start)[0]; d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) starts.push(d);
  return starts;
}

function countRange(employee, from, to, statusAt, restrictionsAt) {
  let rests = 0;
  for (let d = from; d <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
    if (isDsrDate(employee, d, statusAt, restrictionsAt)) rests++;
  return rests;
}

/**
 * DSR de um período qualquer (ciclo da escala: mês do calendário ou, se configurado, de 16 a 15).
 * Bloqueia: 2 DSR por semana (sem ACT/CCT) e metas por período que caibam inteiras no intervalo.
 * O total do período é informativo.
 */
export function periodDsr(employee, start, end, statusAt, restrictionsAt, { cycleTarget = null } = {}) {
  const p = pol(employee, start);
  // grantedRegra: DSR nos dias do ciclo em que vale a nova regra (em dezembro/2026, de 16 a 31), comparados ao alvo do ciclo.
  const desde = inicioDaRegra(start);
  let granted = 0, available = 0, grantedRegra = 0;
  for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const status = statusAt(employee.id, d);
    if (holidayOf(employee, d) || status === 'T' || status === 'H' || status === VAC) continue;
    available++;
    if (isDsrDate(employee, d, statusAt, restrictionsAt)) { granted++; if (d >= desde) grantedRegra++; }
  }
  let required = 0, periodMissing = 0;
  for (const range of periodRanges(start, end, 'enforced', p)) {
    required += range.required;
    periodMissing += Math.max(0, range.required - countRange(employee, range.from, range.to, statusAt, restrictionsAt));
  }
  // As semanas que cruzam o início ou o fim do período seguem a regra do próprio período.
  const weeks = weekStarts(start, end).map(monday => weeklyDsr(employee, monday, statusAt, restrictionsAt, p)).filter(week => week.required);
  const weeklyMissing = weeks.reduce((sum, week) => sum + week.missing, 0);
  const goal = periodRanges(start, end, 'goal', p).map(range => {
    const rests = countRange(employee, range.from, range.to, statusAt, restrictionsAt);
    return { ...range, start: range.from.getDate(), end: range.to.getDate(), granted: rests, missing: Math.max(0, range.required - rests) };
  });
  let missing = periodMissing + weeklyMissing;
  let label = weeks.length && required ? `2/semana + ${required} (meta)` : weeks.length ? '2/semana' : String(required);
  if (cycleTarget) {
    // Regime compensatório: o mínimo é o alvo do ciclo (ex.: 9). A semana que termina depois do ciclo não entra
    // inteira, porque suas folgas podem cair no ciclo seguinte (ex.: 02 e 03/01/2027).
    const inside = weeks.filter(week => week.end <= end).reduce((sum, week) => sum + week.missing, 0);
    missing = Math.max(cycleTarget - grantedRegra, periodMissing + inside, 0);
    required = cycleTarget;
    label = `${cycleTarget} no ciclo`;
  }
  return { required, granted, missing, available, compliant: missing === 0, weeks, weeklyMissing, periodMissing,
    goal, goalMissing: goal.reduce((sum, period) => sum + period.missing, 0), rule: periodRule(start, p), label };
}

export const monthlyDsr = (employee, date, statusAt, restrictionsAt) =>
  periodDsr(employee, new Date(date.getFullYear(), date.getMonth(), 1), new Date(date.getFullYear(), date.getMonth() + 1, 0), statusAt, restrictionsAt);

export function validateMonthlyDsrWork(employee, date, isWorking, statusAt = () => '') {
  const p = pol(employee, date), rule = periodRule(date, p);
  if (!rule) return '';
  const year = date.getFullYear(), month = date.getMonth();
  const { start, end, required } = enforcedPeriods(date, p).find(period => date.getDate() <= period.end);
  const days = end - start + 1;
  let worked = 0;
  for (let day = start; day <= end; day++) {
    const current = new Date(year, month, day);
    if (holidayOf(employee, current) || isWorking(employee.id, current) || statusAt(employee.id, current) === 'H') worked++;
  }
  const proposed = worked + (holidayOf(employee, date) || isWorking(employee.id, date) || statusAt(employee.id, date) === 'H' ? 0 : 1);
  if (days - proposed >= required) return '';
  const left = `Este lançamento deixaria ${days - proposed} dias disponíveis para DSR.`;
  if (rule === 'compensatorio') return `Bloqueado: o regime compensatório (ACT/CCT) exige que ${employee.name} tenha ${required} DSR entre os dias ${start} e ${end}. ${left}`;
  if (rule === 'meta') return `Bloqueado pela meta da empresa (política interna, não exigida pela Portaria): ${employee.name} precisa de ${required} DSR entre os dias ${start} e ${end}. ${left}`;
  return `Bloqueado: ${employee.name} precisa de ${required} DSR entre os dias ${start} e ${end}. ${left}`;
}

// Sem ACT/CCT: 2 DSR em cada semana de segunda a domingo, a partir de 14/12/2026.
export function validateWeeklyDsrWork(employee, date, isWorking, statusAt = () => '') {
  const week = weekRequirement(date, pol(employee, date));
  if (!week.required || date < week.start || vacDays(employee, week.dates, statusAt)) return '';
  const same = d => +d === +new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const unavailable = week.dates.filter(d => same(d) || holidayOf(employee, d) || isWorking(employee.id, d) || statusAt(employee.id, d) === 'H').length;
  const left = week.dates.length - unavailable;
  return left < week.required
    ? `Bloqueado: a semana de ${fmt(week.start)} a ${fmt(week.end)} precisa de ${week.required} DSR (${PORTARIA_SEMANA}). Este lançamento deixaria ${left} dia${left === 1 ? '' : 's'} para DSR.` : '';
}

// Máximo de 2 DSR em cada semana de segunda a domingo (regra da empresa: 2 folgas por semana, nem mais nem menos),
// a partir de 14/12/2026. Confere o DSR que se quer lançar em `date`: bloqueia se a semana já tem 2 DSR lançados.
// Feriado e férias não contam como DSR.
export const MAX_DSR_SEMANA = 2;
export function validateWeeklyDsrMax(employee, date, statusAt = () => '') {
  const week = weekRequirement(date, pol(employee, date));
  if (!week.required || date < week.start) return '';
  const same = d => +d === +new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dsr = week.dates.filter(d => !same(d) && statusAt(employee.id, d) === 'F').length;
  return dsr >= MAX_DSR_SEMANA
    ? `Bloqueado: a semana de ${fmt(week.start)} a ${fmt(week.end)} já tem ${dsr} DSR. O máximo é ${MAX_DSR_SEMANA} em cada semana de segunda a domingo (escala 5×2). Para mudar o dia do DSR, limpe ou troque antes um dos DSR dessa semana.` : '';
}

// Regime compensatório (interno 'ciclo', migrações 024 e 027): o ciclo precisa de ⌈dias × 2 ÷ 7⌉ DSR em quaisquer dias dele.
export function validateCycleDsrWork(employee, date, isWorking, statusAt = () => '') {
  const cycle = cycleRequirement(date, pol(employee, date));
  if (!cycle.required || date < cycle.start) return '';
  const same = d => +d === +new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const required = cycleRequired(cycle, employee, statusAt);
  const unavailable = cycle.dates.filter(d => same(d) || holidayOf(employee, d) || isWorking(employee.id, d) || ['H', VAC].includes(statusAt(employee.id, d))).length;
  const left = cycle.dates.length - unavailable;
  return left < required
    ? `Bloqueado: no regime compensatório, o ciclo de ${fmt(cycle.start)} a ${fmt(cycle.end)} precisa de ${required} DSR (dias do ciclo × 2 ÷ 7, arredondado para cima, em qualquer dia). Este lançamento deixaria ${left} dia${left === 1 ? '' : 's'} para DSR.` : '';
}

// Regime compensatório: quando só restam os dias livres exigidos no ciclo, eles viram descanso obrigatório.
export function cycleRestRestrictions(employee, date, statusAt) {
  const cycle = cycleRequirement(date, pol(employee, date));
  if (!cycle.required || date < cycle.start || holidayOf(employee, date) || statusAt(employee.id, date)) return [];
  const required = cycleRequired(cycle, employee, statusAt);
  const free = cycle.dates.filter(d => !holidayOf(employee, d) && !['T', 'H', VAC].includes(statusAt(employee.id, d)));
  return free.length <= required ? [{
    kind: 'ciclo', short: required + ' DSR no ciclo',
    message: `Bloqueado: o ciclo de ${fmt(cycle.start)} a ${fmt(cycle.end)} precisa de ${required} DSR; restam ${free.length} dia${free.length === 1 ? '' : 's'} livre${free.length === 1 ? '' : 's'}.`
  }] : [];
}

export function weeklyDsr(employee, date, statusAt, restrictionsAt, p = pol(employee, date)) {
  const week = weekRequirement(date, p), dates = week.required ? week.dates : weekDates(date);
  const granted = dates.filter(d => isDsrDate(employee, d, statusAt, restrictionsAt)).length;
  if (week.required && vacDays(employee, week.dates, statusAt)) return { required: 0, granted, missing: 0, start: week.start, end: week.end, vacation: true };
  return { required: week.required, granted, missing: Math.max(0, week.required - granted), start: week.start, end: week.end };
}

// Quando só restam os dias livres exigidos na semana, eles viram descanso obrigatório.
export function weeklyRestRestrictions(employee, date, statusAt) {
  const week = weekRequirement(date, pol(employee, date));
  if (!week.required || date < week.start || holidayOf(employee, date) || statusAt(employee.id, date) || vacDays(employee, week.dates, statusAt)) return [];
  const free = week.dates.filter(d => !holidayOf(employee, d) && !['T', 'H'].includes(statusAt(employee.id, d)));
  return free.length <= week.required ? [{
    kind: 'semana', short: '2 DSR na semana (5×2)',
    message: `Bloqueado: a semana de ${fmt(week.start)} a ${fmt(week.end)} precisa de ${week.required} DSR (${PORTARIA_SEMANA}); restam ${free.length} dia${free.length === 1 ? '' : 's'} livre${free.length === 1 ? '' : 's'}.`
  }] : [];
}

export function validate5x2Work(employee, date, statusAt, proposedStatus='T') {
  const same=d=>d.getFullYear()===date.getFullYear()&&d.getMonth()===date.getMonth()&&d.getDate()===date.getDate();
  const status=d=>same(d)?proposedStatus:statusAt(employee.id,d);
  if(proposedStatus==='T'){
    // Também protege edições anteriores à transição que afetem um ciclo posterior.
    for(let offset=-6;offset<=0;offset++){
      const window=Array.from({length:7},(_,i)=>new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset+i));
      if (uses5x2(window[6]) && window.every(d => status(d) === 'T')) {
        const format = d => d.toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit', year:'2-digit' });
        return `Bloqueado: com este lançamento, ${employee.name} trabalharia sete dias consecutivos, de ${format(window[0])} a ${format(window[6])}.`;
      }
    }
  }
  return '';
}
