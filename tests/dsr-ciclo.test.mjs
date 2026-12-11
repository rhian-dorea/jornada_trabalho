import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDsrPolicy, getDsrPolicy, normalizePolicy, activeCycleTarget, cycleRequirement, weekRequirement } from '../js/schedule-policy.js?v=ciclo-mes';
import { setCompanyHolidays } from '../js/holidays.js?v=20261205-1';
import { validateCycleDsrWork, validateWeeklyDsrWork, cycleRestRestrictions } from '../js/monthly-dsr.js?v=ciclo-mes';
import { buildPeriodDays, buildSchedule, fitCycleTarget, validateSchedule, isWork } from '../js/scheduler.js?v=ciclo-mes';
import { projetarPadrao, prepararPublicacao, validarModeloCiclo } from '../js/padrao-escala.js?v=ciclo-mes';

// Regime por ciclo (migração 024): sem mínimo por semana; o ciclo precisa de ⌈dias × 2 ÷ 7⌉ DSR em qualquer dia.
const CICLO = { regime: 'ciclo' };
const d = (y, m, day) => new Date(y, m - 1, day);
const key = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
// Estes testes usam o ciclo de 16 a 15 (dia_inicio_ciclo = 16, ainda configurável); o mês do calendário, que é o padrão, está em ciclo-mes.test.mjs.
const withPolicy = (value, fn) => () => { setDsrPolicy({ cycleStartDay: 16, ...value }); setCompanyHolidays([]); try { return fn(); } finally { setDsrPolicy({ cycleStartDay: 16 }); } };
setDsrPolicy({ cycleStartDay: 16 });   // testes fora do withPolicy também usam o ciclo de 16 a 15
const ana = { id: 'a', name: 'Ana', nome: 'Ana', sexo: 'F', sex: 'F' };
const team = n => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, nome: `Pessoa ${i}`, sexo: i % 3 === 0 ? 'F' : 'M' }));

test('política: regime "ciclo" aceito, alvo do ciclo sempre ativo e sem exigência por semana', withPolicy(CICLO, () => {
  assert.equal(normalizePolicy({ regime: 'ciclo' }).regime, 'ciclo');
  assert.equal(normalizePolicy({ regime: 'outro' }).regime, 'semanal');
  setDsrPolicy({ cycleStartDay: 16, regime: 'ciclo', cycleDsr: 'livre' });
  assert.equal(activeCycleTarget(d(2027, 1, 16), d(2027, 2, 15)), 9);          // 31 dias → 9, mesmo com dsr_ciclo livre
  assert.equal(weekRequirement(d(2027, 1, 20)).required, 0);
  const c = cycleRequirement(d(2027, 2, 3));
  assert.deepEqual([key(c.start), key(c.end), c.required, c.dates.length], ['2027-01-16', '2027-02-15', 9, 31]);
  assert.equal(cycleRequirement(d(2027, 2, 20)).required, 8);                   // 16/02 a 15/03: 28 dias → 8
  assert.equal(cycleRequirement(d(2026, 12, 1)).required, 0);                   // antes de 16/12/2026
  setDsrPolicy({ cycleStartDay: 16 });
  assert.equal(cycleRequirement(d(2027, 2, 3)).required, 0);                    // regra semanal: sem mínimo do ciclo
}));

test('Escalas: com 10 DSR dá para tirar uma folga; com 9 não (em qualquer semana)', withPolicy(CICLO, () => {
  // Ciclo 16/01 a 15/02/2027 (31 dias → mínimo 9). Ana tem 10 folgas: os sábados e domingos do ciclo.
  const folgas = new Set(['2027-01-16', '2027-01-17', '2027-01-23', '2027-01-24', '2027-01-30', '2027-01-31', '2027-02-06', '2027-02-07', '2027-02-13', '2027-02-14']);
  const status = (_id, date) => folgas.has(key(date)) ? 'F' : 'T';
  const working = (id, date) => status(id, date) === 'T';
  // Trabalhar no sábado 23/01 deixa a semana com 1 folga: antes bloqueava; agora o ciclo fica com 9 → permitido.
  assert.equal(validateWeeklyDsrWork(ana, d(2027, 1, 23), working, status), '');
  assert.equal(validateCycleDsrWork(ana, d(2027, 1, 23), working, status), '');
  folgas.delete('2027-01-23');
  // Com 9 DSR, tirar mais uma folga (dom 24/01) deixaria 8: bloqueado com a mensagem do ciclo.
  assert.match(validateCycleDsrWork(ana, d(2027, 1, 24), working, status), /ciclo de 16\/01\/27 a 15\/02\/27 precisa de 9 DSR.*deixaria 8 dias/);
  // E as 9 folgas que restam viram descanso obrigatório (não há dia livre sobrando).
  const empty = (_id, date) => folgas.has(key(date)) ? '' : 'T';
  assert.equal(cycleRestRestrictions(ana, d(2027, 1, 24), empty)[0].kind, 'ciclo');
}));

test('conferência: semana com 6 dias é permitida; ciclo abaixo de 9 DSR é erro', withPolicy(CICLO, () => {
  const days = buildPeriodDays(d(2027, 1, 16), d(2027, 2, 15));
  const inCycle = i => days[i].inPeriod;
  // 9 folgas no ciclo, com semanas de 6 dias (uma folga por semana em algumas).
  const offs = new Set(['2027-01-16', '2027-01-17', '2027-01-24', '2027-01-31', '2027-02-06', '2027-02-07', '2027-02-10', '2027-02-14', '2027-02-15']);
  const row = days.map((x, i) => !inCycle(i) ? (x.dow >= 5 ? 'F' : 'T') : offs.has(x.key) ? 'F' : 'T');
  const v = validateSchedule({ employees: [{ id: 'c', nome: 'Caio', sexo: 'M' }], days, codes: [row] });
  const errs = v.issues[0].filter(x => x.level === 'erro');
  assert.deepEqual(errs, [], JSON.stringify(errs));
  assert.ok(v.issues[0].some(x => x.rule === 'horas' && x.level === 'aviso'));      // 6 dias × 8h = 48h: só aviso
  assert.equal(v.dsrCount[0], 9);
  // Tirando mais uma folga: 8 no ciclo → erro.
  const less = [...row]; less[days.findIndex(x => x.key === '2027-01-24')] = 'T';
  const w = validateSchedule({ employees: [{ id: 'c', nome: 'Caio', sexo: 'M' }], days, codes: [less] });
  assert.ok(w.issues[0].some(x => x.level === 'erro' && x.rule === 'ciclo-dsr' && /com 8 DSR \(mínimo 9/.test(x.text)));
  // Na regra semanal, a mesma escala de 9 DSR tem semanas com 1 DSR: erro.
  setDsrPolicy({ cycleStartDay: 16 });
  assert.ok(validateSchedule({ employees: [{ id: 'c', nome: 'Caio', sexo: 'M' }], days, codes: [row] }).issues[0].some(x => x.level === 'erro' && /DSR \(mínimo 2/.test(x.text)));
}));

test('Gerar escala: fecha o ciclo 16/01 a 15/02 com 9 DSR por pessoa, sem 7 dias seguidos', withPolicy(CICLO, () => {
  const start = d(2027, 1, 16), end = d(2027, 2, 15);
  for (const ops of ['1111111', '1111110']) {
    const result = fitCycleTarget(buildSchedule({ employees: team(9), start, end, ops }), 9);
    const v = validateSchedule({ ...result, ops, cycleTarget: 9 });
    assert.deepEqual(v.dsrCount, Array(9).fill(9), ops);
    assert.deepEqual(v.issues.flat().filter(x => x.level === 'erro'), [], ops);
    result.codes.forEach(r => { let run = 0; r.forEach(c => { run = isWork(c) ? run + 1 : 0; assert.ok(run <= 6); }); });
  }
}));

test('Padrão / Dias fixos: projeção garante o mínimo do ciclo; modelo do ciclo aceita semana de 6 dias', withPolicy(CICLO, () => {
  const bruno = { id: 'b', name: 'Bruno', sexo: 'M' };
  // Modelo do ciclo 16/01 a 15/02/2027: só domingo de folga (6 dias por semana) → 5 folgas, abaixo do mínimo 9.
  const modelo = { dias: Array.from({ length: 31 }, (_, i) => d(2027, 1, 16 + i).getDay() === 0 ? '0' : '1').join(''), inicio: '2027-01-16' };
  assert.deepEqual(validarModeloCiclo(modelo, d(2027, 1, 16), d(2027, 2, 15)).erros, []);
  assert.match(validarModeloCiclo(modelo, d(2027, 1, 16), d(2027, 2, 15), undefined, normalizePolicy({ cycleStartDay: 16 })).erros[0], /no máximo 5/);
  const p = projetarPadrao({ employees: [bruno], padroes: new Map([['b', modelo]]),
    start: d(2027, 1, 16), end: d(2027, 2, 15), sobrescrever: true });
  const out = prepararPublicacao(p);
  assert.equal(out.bloqueados.length, 0, JSON.stringify(out.bloqueados));
  const folgas = out.itens.filter(x => x.situacao === 'folga').length;
  assert.ok(folgas >= 9, 'folgas no ciclo: ' + folgas);
  assert.equal(getDsrPolicy().regime, 'ciclo');
}));

test('migração 024: regime por ciclo no banco, mantém o bloqueio de 7 dias seguidos e liga o regime', () => {
  const sql = readFileSync(new URL('../sql/024_dsr_ciclo.sql', import.meta.url), 'utf8');
  assert.match(sql, /in \('semanal','compensatorio','ciclo'\)/);
  assert.match(sql, /if v_regime = 'ciclo' then/);
  assert.match(sql, /v_minimo := ceil\(\(v_fim - v_inicio \+ 1\) \* 2 \/ 7\.0\)::integer/);
  assert.match(sql, /sete dias consecutivos não são permitidos/);
  assert.match(sql, /regras \|\| '\{"regime_dsr":"ciclo"\}'::jsonb/);
  const rollback = readFileSync(new URL('../sql/024_rollback.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(rollback, /v_regime = 'ciclo'/);
  assert.match(rollback, /"regime_dsr":"semanal"/);
});
