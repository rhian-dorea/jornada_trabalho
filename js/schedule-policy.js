// Importe este módulo sempre como './schedule-policy.js?v=ciclo-mes': o regime ativo é estado do módulo.
// Início da escala 5×2 na empresa: segunda-feira 14/12/2026 (a semana de 14 a 20/12 já tem 2 folgas). A Portaria MTE
// 2.041/2026 vale de 16/12/2026; a empresa começa na segunda da mesma semana.
export const CHANGE_DATE = new Date(2026, 11, 14);
// Primeiro ciclo da nova escala: domingo 13/12/2026 a 15/01/2027 (decisão da empresa). As regras novas continuam
// contando da segunda 14/12 (CHANGE_DATE); o domingo 13/12 fecha a semana de 07 a 13/12, ainda da regra antiga.
export const PRIMEIRO_CICLO = new Date(2026, 11, 13);
export const STAGE_40H = new Date(2027, 11, 16);
export const uses5x2 = date => date >= CHANGE_DATE;

// Sem ACT/CCT: 'semanal' (Portaria MTE 2.041/2026, art. 4º, § 1º).
// 'compensatorio' só com convenção ou acordo coletivo (art. 4º, §§ 3º e 4º).
// 'ciclo' (migração 024; na tela "Regime compensatório"): sem mínimo por semana; cada ciclo precisa de
// ⌈dias × 2 ÷ 7⌉ DSR em quaisquer dias dele (31 dias → 9). Continua proibido trabalhar 7 dias seguidos.
// A fórmula arredondada só existe nesse regime: no 'semanal' valem só as 2 DSR de cada semana.
// metaDez: meta interna 1+1+5 de dezembro/2026 — 'obrigatoria', 'aviso' ou 'off'.
// cycleStartDay: dia em que começa o ciclo da escala (16 → ciclo de 16 a 15 do mês seguinte, o padrão; 1 → mês do calendário).
export const DEFAULT_POLICY = Object.freeze({ regime: 'semanal', metaDez: 'aviso', comercio: false, jornadaMin: 480, cycleStartDay: 16 });

export function normalizePolicy(value = {}) {
  const minutes = Number(value.jornadaMin), cycle = Number(value.cycleStartDay);
  return {
    regime: ['compensatorio', 'ciclo'].includes(value.regime) ? value.regime : 'semanal',
    metaDez: ['obrigatoria', 'aviso', 'off'].includes(value.metaDez) ? value.metaDez : DEFAULT_POLICY.metaDez,
    comercio: value.comercio === true || value.comercio === 'true',
    jornadaMin: Number.isInteger(minutes) && minutes >= 240 && minutes <= 600 ? minutes : DEFAULT_POLICY.jornadaMin,
    cycleStartDay: Number.isInteger(cycle) && cycle >= 1 && cycle <= 28 ? cycle : DEFAULT_POLICY.cycleStartDay
  };
}

let policy = { ...DEFAULT_POLICY };
export const getDsrPolicy = () => policy;
export function setDsrPolicy(value = {}) { policy = normalizePolicy(value); return policy; }

// Regime de DSR escolhido em "Gerar escala" para cada funcionário e ciclo (migração 027, tabela
// public.regime_dsr_funcionario): 'semanal' = 2 folgas em cada semana; 'compensatorio' = ⌈dias do ciclo × 2 ÷ 7⌉
// no ciclo, sem mínimo por semana (internamente, o regime 'ciclo'). Sem registro, vale o regime de config_escala.
export const REGIMES_DSR = Object.freeze({
  semanal: '2 folgas por semana',
  compensatorio: 'Regime compensatório'
});
const regimeInterno = escolha => escolha === 'compensatorio' ? 'ciclo' : 'semanal';
/** Escolha da tela ('semanal' | 'compensatorio') que corresponde ao regime de uma política. */
export const escolhaDoRegime = (current = policy) => ['ciclo', 'compensatorio'].includes(current.regime) ? 'compensatorio' : 'semanal';
/** Política da geração: a configuração da empresa com o regime escolhido na tela. */
export const policyDoRegime = (escolha, base = policy) => ({ ...base, regime: regimeInterno(escolha) });

const keyOfDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let regimes = new Map();
/** rows: [{ funcionario_id, ciclo_inicio: 'AAAA-MM-DD', regime: 'semanal'|'compensatorio' }]. */
export function setRegimesFuncionarios(rows = []) {
  regimes = new Map();
  for (const r of rows) if (r?.funcionario_id && r.ciclo_inicio && REGIMES_DSR[r.regime]) regimes.set(`${r.funcionario_id}|${String(r.ciclo_inicio).slice(0, 10)}`, r.regime);
  return regimes.size;
}
/** Regime gravado para o funcionário no ciclo que contém a data ('semanal' | 'compensatorio' | null). */
export const regimeGravado = (id, date, current = policy) => regimes.get(`${id}|${keyOfDate(cycleFor(date, current.cycleStartDay).start)}`) || null;
/** Política que vale para o funcionário na data: o regime gravado no ciclo dele ou, sem registro, o da empresa. */
export function policyFor(id, date, current = policy) {
  const r = id && date ? regimeGravado(id, date, current) : null;
  return r ? policyDoRegime(r, current) : current;
}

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
    { start: 8, end: start - 1, required: 1 },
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

// Semana de segunda a domingo (Portaria art. 12, § 4º), a partir da semana de 14 a 20/12/2026 (inteira).
// Sem exigência no regime compensatório.
export function weekRequirement(date, current = policy) {
  const all = weekDates(date), end = all[6];
  if (current.regime !== 'semanal' || end < CHANGE_DATE) return { start: all[0], end, required: 0, dates: all };
  const dates = all.filter(d => d >= CHANGE_DATE);
  return { start: dates[0], end, required: 2, dates };
}

export const weeklyHourLimit = date => date < CHANGE_DATE ? 44 : date < STAGE_40H ? 42 : 40;

// Ciclo da escala que contém a data: de startDay até a véspera de startDay no mês seguinte.
// Ciclo de 16 a 15: o primeiro ciclo da nova escala vai do domingo 13/12/2026 a 15/01/2027 (as regras novas contam de
// 14/12); o ciclo anterior termina em 12/12/2026. Os demais seguem do dia 16 ao dia 15.
export function cycleFor(date, startDay = policy.cycleStartDay) {
  const y = date.getFullYear(), m = date.getMonth();
  const startMonth = date.getDate() >= startDay ? m : m - 1;
  let start = new Date(y, startMonth, startDay), end = new Date(y, startMonth + 1, startDay - 1);
  if (startDay === 16 && start.getFullYear() === 2026 && (start.getMonth() === 10 || start.getMonth() === 11)) {
    if (start.getMonth() === 11 || date >= PRIMEIRO_CICLO) { start = new Date(PRIMEIRO_CICLO); end = new Date(2027, 0, 15); }
    else end = new Date(2026, 11, 12);
  }
  return { start, end };
}
// Ciclo que começa no mês da data (usado pelo calendário mensal).
export const cycleStartingIn = (date, startDay = policy.cycleStartDay) => cycleFor(new Date(date.getFullYear(), date.getMonth(), startDay), startDay);

/**
 * Metas por período (definidas por mês do calendário) convertidas em datas absolutas,
 * mantendo só as que cabem inteiras em [start, end]. kind: 'enforced' (bloqueiam),
 * 'goal' (meta da empresa só como aviso) ou 'company' (meta da empresa, para comparação).
 */
export function periodRanges(start, end, kind = 'enforced', current = policy) {
  const pick = { enforced: enforcedPeriods, goal: goalPeriods, company: date => companyGoalPeriods(date) }[kind];
  const out = [];
  for (let month = new Date(start.getFullYear(), start.getMonth(), 1); month <= end; month = new Date(month.getFullYear(), month.getMonth() + 1, 1)) {
    for (const period of pick(month, current)) {
      if (!period.required) continue;
      const from = new Date(month.getFullYear(), month.getMonth(), period.start), to = new Date(month.getFullYear(), month.getMonth(), period.end);
      if (from >= start && to <= end) out.push({ from, to, required: period.required, rule: kind === 'enforced' ? periodRule(month, current) : 'meta' });
    }
  }
  return out;
}

// Regime compensatório: DSR do ciclo pela fórmula da Portaria (art. 4º, § 4º) aplicada aos dias do ciclo:
// ⌈dias × 2 ÷ 7⌉ (31 dias → 9; 28 → 8).
export const cycleDsrTarget = (start, end) =>
  Math.ceil((Math.round((end - start) / 86400000) + 1) * 2 / 7);
// 2 folgas por semana: 1 folga para cada sábado e cada domingo do ciclo (4 sábados + 4 domingos = 8; 5 + 4 = 9).
// Cada fim de semana fica num ciclo só, então cada semana de segunda a domingo continua com as suas 2 folgas: na semana
// que cruza a virada do ciclo, as folgas ficam no ciclo em que caem o sábado e o domingo dela.
export function weekendDays(start, end) {
  let sabados = 0, domingos = 0;
  for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    if (d.getDay() === 6) sabados++;
    else if (d.getDay() === 0) domingos++;
  }
  return { sabados, domingos };
}
export const weekendDsrTarget = (start, end) => { const { sabados, domingos } = weekendDays(start, end); return sabados + domingos; };
// Primeiro dia do ciclo em que vale a nova regra: no ciclo de transição (dezembro/2026 no mês do calendário) as regras
// do ciclo contam só de 16/12 em diante (1 a 15/12 seguem a regra antiga).
export const inicioDaRegra = start => start < CHANGE_DATE ? CHANGE_DATE : start;
// Mínimo legal do ciclo (calendário e banco): só no regime compensatório (interno 'ciclo'), nos dias do ciclo a partir
// de 16/12/2026. Na regra de 2 folgas por semana a lei pede 2 em cada semana, e o total do ciclo não bloqueia.
export const activeCycleTarget = (start, end, current = policy) =>
  current.regime === 'ciclo' && end >= CHANGE_DATE ? cycleDsrTarget(inicioDaRegra(start), end) : null;
// Alvo do Gerar escala: cada pessoa fecha o ciclo com exatamente esse número de DSR nos dias da nova escala.
// Regime compensatório: ⌈dias × 2 ÷ 7⌉. 2 folgas por semana: sábados + domingos do ciclo.
// Dezembro/2026 (transição): conta de 16 a 31/12 (16 dias → 5; 2 sábados + 2 domingos → 4).
export const generationTarget = (start, end, current = policy) => end < CHANGE_DATE ? null
  : current.regime === 'ciclo' ? cycleDsrTarget(inicioDaRegra(start), end)
  : current.regime === 'semanal' ? weekendDsrTarget(inicioDaRegra(start), end) : null;

// Regime por ciclo: mínimo de DSR do ciclo que contém a data (0 fora do regime ou antes de 16/12/2026). dates: os dias
// do ciclo em que vale a nova regra (em dezembro/2026, de 16 a 31).
export function cycleRequirement(date, current = policy) {
  const { start, end } = cycleFor(date, current.cycleStartDay);
  const dates = [];
  for (let d = inicioDaRegra(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) dates.push(d);
  const required = current.regime === 'ciclo' && end >= CHANGE_DATE ? cycleDsrTarget(inicioDaRegra(start), end) : 0;
  return { start: dates[0] || start, end, required, dates };
}
