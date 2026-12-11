import { normalizePolicy } from './schedule-policy.js?v=ciclo-mes';

// Linha de public.config_escala (migração 017). Sem a tabela, vale o padrão legal sem ACT/CCT.
// O ciclo da escala é sempre do dia 16 ao dia 15 do mês seguinte (decisão da empresa): a chave dia_inicio_ciclo do
// banco não é lida pelo site (com a migração 028 aplicada ela vale 1 no banco; sql/028_rollback.sql a volta para 16).
export const CICLO_DO_SITE = 16;
// Regra de DSR do site: sempre 2 folgas em cada semana de segunda a domingo (Portaria MTE 2.041/2026, art. 4º, § 1º).
// A empresa não usa o regime compensatório (dias × 2 ÷ 7) nem a meta de dezembro/2026 (1+1+5): regime_dsr e
// meta_dez_2026 do banco não são lidos pelo site (só servem para avisar quando o banco está diferente).
export const REGIME_DO_SITE = 'semanal';
export function scheduleConfigFrom(row) {
  const rules = row?.regras || {};
  return {
    installed: Boolean(row),
    policy: normalizePolicy({ regime: REGIME_DO_SITE, metaDez: 'off', comercio: rules.comercio, jornadaMin: rules.jornada_min, cycleStartDay: CICLO_DO_SITE }),
    feriados: Array.isArray(row?.feriados) ? row.feriados : [],
    // Ciclo gravado no banco (dia_inicio_ciclo), só para avisar quando difere do site (ex.: 1 com a migração 028).
    cicloDoBanco: Number.isInteger(Number(rules.dia_inicio_ciclo)) && rules.dia_inicio_ciclo !== null ? Number(rules.dia_inicio_ciclo) : null,
    // Regra e meta gravadas no banco: o banco confere os lançamentos por elas (ex.: regime compensatório ou meta obrigatória).
    regimeDoBanco: rules.regime_dsr ?? null, metaDoBanco: rules.meta_dez_2026 ?? null
  };
}

export const defaults = Object.freeze({
  nome: 'Controle de Escalas', logo_url: '', cor_primaria: '#173b69', tema: 'light',
  regras: { dias: 6, domingos: 1, dias_lideranca: 7, domingos_lideranca: 2 },
  cobertura: { geral: [1,1,1,1,1,1,1], equipes: {} }, feriados: []
});

export function normalizeSettings(value = {}) {
  const rules = value.regras || {};
  return {
    ...defaults, ...value,
    regras: Object.fromEntries(Object.entries(defaults.regras).map(([key, fallback]) => {
      const number = Number(rules[key]);
      return [key, Number.isInteger(number) && number >= 0 && number <= 24 ? number : fallback];
    })),
    cobertura: { ...defaults.cobertura, ...(value.cobertura || {}), equipes: value.cobertura?.equipes || {} },
    feriados: Array.isArray(value.feriados) ? value.feriados : []
  };
}

export function coverageGap(date, employees, isWorking, settings, team = '') {
  const active = employees.filter(e => e.ativo && (!team || e.equipe === team));
  const count = active.filter(e => isWorking(e.id, date)).length;
  const byTeam = settings.cobertura.equipes?.[team];
  const minimum = Number((team && byTeam || settings.cobertura.geral)[date.getDay()]) || 0;
  const baseMissing = Math.max(0, minimum - count);
  if (team) return { count, minimum, missing: baseMissing };
  const teamMissing = Object.entries(settings.cobertura.equipes || {}).reduce((sum, [name, values]) => {
    const actual = active.filter(e => e.equipe === name && isWorking(e.id, date)).length;
    return sum + Math.max(0, (Number(values[date.getDay()]) || 0) - actual);
  }, 0);
  return { count, minimum, missing: Math.max(baseMissing, teamMissing) };
}
