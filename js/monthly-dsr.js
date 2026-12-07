import { weekDates, uses5x2, weekRequirement, cycleRequirement, enforcedPeriods, periodRanges, periodRule } from './schedule-policy.js?v=analise-ciclo';
import { isDsrDate } from './dsr-date.js?v=20261205-1';
import { holidayOf } from './holidays.js?v=20261205-1';

const fmt = d => `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getFullYear()).slice(-2)}`;
const PORTARIA_SEMANA = 'Portaria MTE 2.041/2026, art. 4º, § 1º';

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
 * DSR de um período qualquer (mês do calendário ou ciclo de 16 a 15).
 * Bloqueia: 2 DSR por semana (sem ACT/CCT) e metas por período que caibam inteiras no intervalo.
 * O total do período é informativo.
 */
export function periodDsr(employee, start, end, statusAt, restrictionsAt, { cycleTarget = null } = {}) {
  let granted = 0, available = 0;
  for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const status = statusAt(employee.id, d);
    if (holidayOf(employee, d) || status === 'T' || status === 'H') continue;
    available++;
    if (isDsrDate(employee, d, statusAt, restrictionsAt)) granted++;
  }
  let required = 0, periodMissing = 0;
  for (const range of periodRanges(start, end, 'enforced')) {
    required += range.required;
    periodMissing += Math.max(0, range.required - countRange(employee, range.from, range.to, statusAt, restrictionsAt));
  }
  const weeks = weekStarts(start, end).map(monday => weeklyDsr(employee, monday, statusAt, restrictionsAt)).filter(week => week.required);
  const weeklyMissing = weeks.reduce((sum, week) => sum + week.missing, 0);
  const goal = periodRanges(start, end, 'goal').map(range => {
    const rests = countRange(employee, range.from, range.to, statusAt, restrictionsAt);
    return { ...range, start: range.from.getDate(), end: range.to.getDate(), granted: rests, missing: Math.max(0, range.required - rests) };
  });
  let missing = periodMissing + weeklyMissing;
  let label = weeks.length && required ? `2/semana + ${required} (meta)` : weeks.length ? '2/semana' : String(required);
  if (cycleTarget) {
    // DSR exato no ciclo: o mínimo é o alvo (ex.: 9). A semana que termina depois do ciclo não entra
    // inteira, porque suas folgas podem cair no ciclo seguinte (ex.: 16 e 17/01).
    const inside = weeks.filter(week => week.end <= end).reduce((sum, week) => sum + week.missing, 0);
    missing = Math.max(cycleTarget - granted, periodMissing + inside, 0);
    required = cycleTarget;
    label = `${cycleTarget} no ciclo`;
  }
  return { required, granted, missing, available, compliant: missing === 0, weeks, weeklyMissing, periodMissing,
    goal, goalMissing: goal.reduce((sum, period) => sum + period.missing, 0), rule: periodRule(start), label };
}

export const monthlyDsr = (employee, date, statusAt, restrictionsAt) =>
  periodDsr(employee, new Date(date.getFullYear(), date.getMonth(), 1), new Date(date.getFullYear(), date.getMonth() + 1, 0), statusAt, restrictionsAt);

export function validateMonthlyDsrWork(employee, date, isWorking, statusAt = () => '') {
  const rule = periodRule(date);
  if (!rule) return '';
  const year = date.getFullYear(), month = date.getMonth();
  const { start, end, required } = enforcedPeriods(date).find(period => date.getDate() <= period.end);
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

// Sem ACT/CCT: 2 DSR em cada semana de segunda a domingo, a partir de 16/12/2026.
export function validateWeeklyDsrWork(employee, date, isWorking, statusAt = () => '') {
  const week = weekRequirement(date);
  if (!week.required || date < week.start) return '';
  const same = d => +d === +new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const unavailable = week.dates.filter(d => same(d) || holidayOf(employee, d) || isWorking(employee.id, d) || statusAt(employee.id, d) === 'H').length;
  const left = week.dates.length - unavailable;
  return left < week.required
    ? `Bloqueado: a semana de ${fmt(week.start)} a ${fmt(week.end)} precisa de ${week.required} DSR (${PORTARIA_SEMANA}). Este lançamento deixaria ${left} dia${left === 1 ? '' : 's'} para DSR.` : '';
}

// Regime por ciclo (migração 024): o ciclo precisa de ⌈dias × 2 ÷ 7⌉ DSR em quaisquer dias dele.
export function validateCycleDsrWork(employee, date, isWorking, statusAt = () => '') {
  const cycle = cycleRequirement(date);
  if (!cycle.required) return '';
  const same = d => +d === +new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const unavailable = cycle.dates.filter(d => same(d) || holidayOf(employee, d) || isWorking(employee.id, d) || statusAt(employee.id, d) === 'H').length;
  const left = cycle.dates.length - unavailable;
  return left < cycle.required
    ? `Bloqueado: o ciclo de ${fmt(cycle.start)} a ${fmt(cycle.end)} precisa de ${cycle.required} DSR (dias do ciclo × 2 ÷ 7, em qualquer dia). Este lançamento deixaria ${left} dia${left === 1 ? '' : 's'} para DSR.` : '';
}

// Regime por ciclo: quando só restam os dias livres exigidos no ciclo, eles viram descanso obrigatório.
export function cycleRestRestrictions(employee, date, statusAt) {
  const cycle = cycleRequirement(date);
  if (!cycle.required || holidayOf(employee, date) || statusAt(employee.id, date)) return [];
  const free = cycle.dates.filter(d => !holidayOf(employee, d) && !['T', 'H'].includes(statusAt(employee.id, d)));
  return free.length <= cycle.required ? [{
    kind: 'ciclo', short: cycle.required + ' DSR no ciclo',
    message: `Bloqueado: o ciclo de ${fmt(cycle.start)} a ${fmt(cycle.end)} precisa de ${cycle.required} DSR; restam ${free.length} dia${free.length === 1 ? '' : 's'} livre${free.length === 1 ? '' : 's'}.`
  }] : [];
}

export function weeklyDsr(employee, date, statusAt, restrictionsAt) {
  const week = weekRequirement(date), dates = week.required ? week.dates : weekDates(date);
  const granted = dates.filter(d => isDsrDate(employee, d, statusAt, restrictionsAt)).length;
  return { required: week.required, granted, missing: Math.max(0, week.required - granted), start: week.start, end: week.end };
}

// Quando só restam os dias livres exigidos na semana, eles viram descanso obrigatório.
export function weeklyRestRestrictions(employee, date, statusAt) {
  const week = weekRequirement(date);
  if (!week.required || date < week.start || holidayOf(employee, date) || statusAt(employee.id, date)) return [];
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
