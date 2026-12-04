// Importe este módulo sempre como './schedule-policy.js?v=20261205-1': o regime ativo é estado do módulo.
export const CHANGE_DATE = new Date(2026, 11, 16);
export const STAGE_40H = new Date(2027, 11, 16);
export const uses5x2 = date => date >= CHANGE_DATE;

// Sem ACT/CCT: 'semanal' (Portaria MTE 2.041/2026, art. 4º, § 1º).
// 'compensatorio' só com convenção ou acordo coletivo (art. 4º, §§ 3º e 4º).
// metaDez: meta interna 1+1+5 de dezembro/2026 — 'obrigatoria', 'aviso' ou 'off'.
export const DEFAULT_POLICY = Object.freeze({ regime: 'semanal', metaDez: 'aviso', comercio: false, jornadaMin: 480 });

export function normalizePolicy(value = {}) {
  const minutes = Number(value.jornadaMin);
  return {
    regime: value.regime === 'compensatorio' ? 'compensatorio' : 'semanal',
    metaDez: ['obrigatoria', 'aviso', 'off'].includes(value.metaDez) ? value.metaDez : DEFAULT_POLICY.metaDez,
    comercio: value.comercio === true || value.comercio === 'true',
    jornadaMin: Number.isInteger(minutes) && minutes >= 240 && minutes <= 600 ? minutes : DEFAULT_POLICY.jornadaMin
  };
}

let policy = { ...DEFAULT_POLICY };
export const getDsrPolicy = () => policy;
export function setDsrPolicy(value = {}) { policy = normalizePolicy(value); return policy; }

const isDecember2026 = date => date.getFullYear() === 2026 && date.getMonth() === 11;

export function dsrPeriods(date) {
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  const end = last.getDate();
  if (last < CHANGE_DATE) return [{ start: 1, end, required: 4 }];
  const transition = date.getFullYear() === CHANGE_DATE.getFullYear() && date.getMonth() === CHANGE_DATE.getMonth();
  const start = transition ? CHANGE_DATE.getDate() : 1;
  const proportional = { start, end, required: Math.ceil((end - start + 1) * 2 / 7) };
  return transition ? [
    { start: 1, end: 7, required: 1 },
    { start: 8, end: 14, required: 1 },
    { start: 15, end: 15, required: 0 },
    proportional
  ] : [proportional];
}

export const requiredMonthlyDsr = date => dsrPeriods(date).reduce((sum, period) => sum + period.required, 0);

// Qual meta por período bloqueia lançamentos neste mês (null = só a regra semanal).
export function periodRule(date, current = policy) {
  if (current.regime === 'compensatorio') return 'compensatorio';
  if (new Date(date.getFullYear(), date.getMonth() + 1, 0) < new Date(2026, 11, 1)) return 'historico';
  if (isDecember2026(date) && current.metaDez === 'obrigatoria') return 'meta';
  return null;
}
export const enforcedPeriods = (date, current = policy) => periodRule(date, current) ? dsrPeriods(date) : [];
// Meta da empresa apenas informativa (aviso) quando não bloqueia.
export const goalPeriods = (date, current = policy) =>
  isDecember2026(date) && current.regime === 'semanal' && current.metaDez === 'aviso'
    ? dsrPeriods(date).filter(period => period.required) : [];
// Períodos da meta da empresa para a comparação "Só a lei" × "Meta da empresa".
export const companyGoalPeriods = date => isDecember2026(date) ? dsrPeriods(date).filter(period => period.required) : [];

export function weekDates(date) {
  const start = new Date(date.getFullYear(),date.getMonth(),date.getDate()-(date.getDay()+6)%7);
  return Array.from({length:7},(_,i)=>new Date(start.getFullYear(),start.getMonth(),start.getDate()+i));
}

// Semana de segunda a domingo (Portaria art. 12, § 4º). Na semana de 14 a 20/12/2026
// contam apenas os dias a partir de 16/12. Sem exigência no regime compensatório.
export function weekRequirement(date, current = policy) {
  const all = weekDates(date), end = all[6];
  if (current.regime !== 'semanal' || end < CHANGE_DATE) return { start: all[0], end, required: 0, dates: all };
  const dates = all.filter(d => d >= CHANGE_DATE);
  return { start: dates[0], end, required: 2, dates };
}

export const weeklyHourLimit = date => date < CHANGE_DATE ? 44 : date < STAGE_40H ? 42 : 40;
