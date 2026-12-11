import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { monthlyDsr, validateMonthlyDsrWork, validateWeeklyDsrWork, weeklyDsr, weeklyRestRestrictions } from '../js/monthly-dsr.js?v=ciclo-mes';
import { setDsrPolicy, getDsrPolicy } from '../js/schedule-policy.js?v=ciclo-mes';
import { holidayFor, holidayOf, setCompanyHolidays } from '../js/holidays.js?v=20261205-1';
import { validateWork, workWarnings } from '../js/rules.js';

const date = (y, m, d) => new Date(y, m - 1, d);
const k = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const person = { id: 'p', name: 'Pessoa', sex: 'M' };
const reader = map => (_id, d) => map.get(k(d)) || '';
const working = map => (_id, d) => map.get(k(d)) === 'T';
const withPolicy = (value, fn) => () => { setDsrPolicy(value); try { fn(); } finally { setDsrPolicy(); } };

// Seg–sex de 14/12/2026 a 03/01/2027: sáb/dom de folga, Natal e 1º/1 como feriado.
function segSex() {
  const map = new Map();
  for (let d = date(2026, 12, 14); d <= date(2027, 1, 3); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
    map.set(k(d), holidayFor(d) ? 'H' : [0, 6].includes(d.getDay()) ? 'F' : 'T');
  return map;
}

test('padrão sem ACT/CCT: regime semanal, meta de dezembro em aviso e ciclo de 16 a 15', () => {
  assert.deepEqual(getDsrPolicy(), { regime: 'semanal', metaDez: 'aviso', comercio: false, jornadaMin: 480, cycleStartDay: 16 });
});

test('caso 1: cinco folgas em 16–20/12 não liberam a semana do Natal sem DSR', () => {
  const map = new Map([[14, 'T'], [15, 'T'], [16, 'F'], [17, 'F'], [18, 'F'], [19, 'F'], [20, 'F'], [21, 'T'], [22, 'T'], [23, 'T'], [24, 'T']]
    .map(([d, s]) => [k(date(2026, 12, d)), s]));
  const message = validateWeeklyDsrWork(person, date(2026, 12, 26), working(map), reader(map));
  assert.match(message, /semana de 21\/12\/26 a 27\/12\/26 precisa de 2 DSR/);
  assert.match(message, /art\. 4º, § 1º/);
  // A meta mensal sozinha (regime antigo) aceitava este lançamento.
  setDsrPolicy({ regime: 'compensatorio' });
  try { assert.equal(validateMonthlyDsrWork(person, date(2026, 12, 26), working(map), reader(map)), ''); }
  finally { setDsrPolicy(); }
});

test('caso 2: seg–sex com 4 DSR em 14–31/12 é legal; a meta da empresa (módulo, sem uso no site) só avisa', () => {
  const map = segSex();
  map.delete(k(date(2026, 12, 31)));
  assert.equal(validateWeeklyDsrWork(person, date(2026, 12, 31), working(map), reader(map)), '');
  assert.equal(validateMonthlyDsrWork(person, date(2026, 12, 31), working(map), reader(map)), '');
  map.set(k(date(2026, 12, 31)), 'T');
  const result = monthlyDsr(person, date(2026, 12, 1), reader(map), () => []);
  assert.equal(result.compliant, true);
  assert.equal(result.label, '2/semana');
  // Meta proporcional da transição: de 14 a 31/12 (18 dias × 2 ÷ 7 → 6).
  assert.deepEqual(result.goal.filter(g => g.start === 14).map(g => [g.start, g.end, g.granted, g.required]), [[14, 31, 4, 6]]);
});

test('meta da empresa obrigatória bloqueia o seg–sex com mensagem de política interna', withPolicy({ metaDez: 'obrigatoria' }, () => {
  const map = segSex();
  map.delete(k(date(2026, 12, 31)));
  const message = validateMonthlyDsrWork(person, date(2026, 12, 31), working(map), reader(map));
  assert.match(message, /meta da empresa \(política interna, não exigida pela Portaria\)/);
  assert.match(message, /6 DSR entre os dias 14 e 31/);
  assert.equal(validateWeeklyDsrWork(person, date(2026, 12, 31), working(map), reader(map)), '');
}));

test('compensatório (ACT/CCT): semana com um DSR é aceita, a meta mensal continua', withPolicy({ regime: 'compensatorio' }, () => {
  const map = new Map([4, 5, 6, 7, 8].map(d => [k(date(2027, 1, d)), 'T']));
  assert.equal(validateWeeklyDsrWork(person, date(2027, 1, 9), working(map), reader(map)), '');
  assert.equal(weeklyDsr(person, date(2027, 1, 9), reader(map), () => []).required, 0);
}));

test('sem ACT: sexto dia na semana é bloqueado e os dias restantes viram descanso obrigatório', () => {
  const map = new Map([4, 5, 6, 7, 8].map(d => [k(date(2027, 1, d)), 'T']));
  assert.match(validateWeeklyDsrWork(person, date(2027, 1, 9), working(map), reader(map)), /2 DSR/);
  for (const day of [9, 10]) assert.deepEqual(weeklyRestRestrictions(person, date(2027, 1, day), reader(map)).map(r => r.kind), ['semana']);
  map.set(k(date(2027, 1, 9)), 'F');
  assert.equal(weeklyDsr(person, date(2027, 1, 10), reader(map), (e, d) => weeklyRestRestrictions(e, d, reader(map))).granted, 2);
  // Com quatro trabalhos ainda há escolha: nenhum dia isolado é obrigatório.
  map.delete(k(date(2027, 1, 8))); map.delete(k(date(2027, 1, 9)));
  assert.deepEqual(weeklyRestRestrictions(person, date(2027, 1, 9), reader(map)), []);
});

test('a escala 5×2 começa na segunda 14/12: a semana de 14 a 20/12 conta inteira (2 DSR)', () => {
  const map = new Map([14, 15, 16, 17, 18].map(d => [k(date(2026, 12, d)), 'T']));
  assert.equal(validateWeeklyDsrWork(person, date(2026, 12, 14), working(map), reader(map)), '');
  assert.match(validateWeeklyDsrWork(person, date(2026, 12, 19), working(map), reader(map)), /14\/12\/26 a 20\/12\/26/);
  assert.equal(weeklyDsr(person, date(2026, 12, 15), reader(map), () => []).start.getDate(), 14);
  // A semana anterior (07 a 13/12) ainda é da regra antiga (6×1): sem mínimo semanal.
  assert.equal(weeklyDsr(person, date(2026, 12, 10), reader(map), () => []).required, 0);
});

test('feriados da empresa (estaduais e municipais) entram no calendário e não contam como DSR', () => {
  assert.equal(holidayFor(date(2027, 7, 2)), null);
  setCompanyHolidays([{ data: '2027-07-02', nome: 'Feriado estadual' }, { data: 'inválida', nome: 'x' }]);
  try {
    assert.equal(holidayFor(date(2027, 7, 2)).abrangencia, 'Empresa');
    const map = new Map([[k(date(2027, 7, 2)), 'F']]);
    assert.equal(weeklyDsr(person, date(2027, 7, 2), reader(map), () => []).granted, 0);
  } finally { setCompanyHolidays([]); }
  assert.equal(holidayFor(date(2027, 7, 2)), null);
});

test('homem: aviso (sem bloqueio) no 4º domingo seguido; comércio avisa no 3º', () => {
  const sundays = new Set(['2026-12-20', '2026-12-27', '2027-01-03']);
  const isW = (_id, d) => sundays.has(k(d));
  assert.deepEqual(workWarnings(person, date(2027, 1, 10), isW).map(w => w.kind), ['domingo-aviso']);
  assert.equal(validateWork(person, date(2027, 1, 10), isW), '');
  assert.deepEqual(workWarnings(person, date(2027, 1, 3), (_id, d) => ['2026-12-20', '2026-12-27'].includes(k(d))), []);
  setDsrPolicy({ comercio: true });
  try { assert.match(workWarnings(person, date(2027, 1, 3), (_id, d) => ['2026-12-20', '2026-12-27'].includes(k(d)))[0].message, /a cada 3 semanas/); }
  finally { setDsrPolicy(); }
  // Antes de 16/12 não há aviso para homens; mulheres continuam bloqueadas.
  const novembro = (_id, d) => d.getDay() === 0 && d >= date(2026, 11, 1) && d <= date(2026, 11, 29);
  assert.deepEqual(workWarnings(person, date(2026, 11, 29), novembro), []);
  assert.match(validateWork({ ...person, sex: 'F' }, date(2027, 1, 10), isW), /domingos/);
});

test('módulos com estado são importados sempre pelo mesmo endereço', () => {
  // Endereços diferentes criam instâncias diferentes: regime, feriados ou cliente Supabase duplicados.
  const seen = { holidays: new Set(), 'schedule-policy': new Set(), data: new Set() };
  for (const file of readdirSync(new URL('../js/', import.meta.url))) {
    const source = readFileSync(new URL(`../js/${file}`, import.meta.url), 'utf8');
    for (const [, name, query] of source.matchAll(/from '\.\/(holidays|schedule-policy|data)\.js(\?v=[^']*)?'/g))
      seen[name].add(query || '');
  }
  assert.deepEqual([...seen.holidays], ['?v=20261205-1']);
  assert.deepEqual([...seen['schedule-policy']], ['?v=ciclo-mes']);
  assert.equal(seen.data.size, 1, `data.js importado de formas diferentes: ${[...seen.data]}`);
});

test('feriado municipal vale só para quem trabalha no município', () => {
  setCompanyHolidays([{ data: '2027-04-06', nome: 'Feriado da Cidade B', municipio: 'Cidade B' }, { data: '2027-07-02', nome: 'Feriado estadual' }]);
  try {
    const cidadeB = { id: 'f', name: 'Cidade B', sex: 'M', municipio: 'CIDADE B' }, cidadeE = { id: 'i', name: 'Cidade E', sex: 'M', municipio: 'CIDADE E' };
    const day = date(2027, 4, 6);
    assert.equal(holidayFor(day), null);
    assert.equal(holidayOf(cidadeB, day).abrangencia, 'Municipal');
    assert.equal(holidayOf(cidadeE, day), null);
    assert.ok(holidayOf(cidadeE, date(2027, 7, 2)) && holidayOf(cidadeB, date(2027, 7, 2)));
    // Folga no feriado municipal não conta como DSR para quem é de lá; para os outros conta.
    const map = new Map([[k(day), 'F']]);
    assert.equal(weeklyDsr(cidadeB, day, reader(map), () => []).granted, 0);
    assert.equal(weeklyDsr(cidadeE, day, reader(map), () => []).granted, 1);
    // Semana com feriado municipal: quem é de Cidade B tem um dia livre a menos para DSR.
    // Semana de 05 a 11/04/2027: trabalho seg, qua, qui e sex; o sábado deixaria Cidade B com 1 dia livre (o feriado não conta).
    const work = new Map([5, 7, 8, 9].map(d => [k(date(2027, 4, d)), 'T']));
    assert.match(validateWeeklyDsrWork(cidadeB, date(2027, 4, 10), working(work), reader(work)), /2 DSR/);
    assert.equal(validateWeeklyDsrWork(cidadeE, date(2027, 4, 10), working(work), reader(work)), '');
  } finally { setCompanyHolidays([]); }
});

test('análise do ciclo: 2 folgas por semana não tem alvo; o regime compensatório (módulo, sem uso no site) pede 10 em 14/12–15/01 (o ciclo começa em 13/12), e sem alvo antes da 5×2', async () => {
  const { periodDsr } = await import('../js/monthly-dsr.js?v=ciclo-mes');
  const { activeCycleTarget, cycleFor, policyDoRegime } = await import('../js/schedule-policy.js?v=ciclo-mes');
  // Ciclo de 16 a 15 (dia_inicio_ciclo = 16); o mês do calendário está em ciclo-mes.test.mjs.
  const { start, end } = cycleFor(date(2026, 12, 20), 16);
  assert.equal(activeCycleTarget(start, end), null);                     // 2 folgas por semana: sem fórmula no ciclo
  const compensatorio = policyDoRegime('compensatorio'), target = activeCycleTarget(start, end, compensatorio);
  assert.deepEqual([start.getDate(), end.getDate()], [13, 15]);          // primeiro ciclo: 13/12/2026 a 15/01/2027
  assert.equal(target, 10);                                              // conta de 14/12: 33 dias × 2 ÷ 7 = 9,43 → 10
  assert.equal(activeCycleTarget(...Object.values(cycleFor(date(2026, 11, 20), 16)), compensatorio), null);
  // Ciclo vazio: faltam 10.
  const empty = periodDsr(person, start, end, () => '', () => [], { cycleTarget: target });
  assert.deepEqual([empty.required, empty.missing, empty.label, empty.compliant], [10, 10, '10 no ciclo', false]);
  // Seg–Sex legal (8 DSR no ciclo): faltam 2 para o mínimo do regime compensatório.
  const map = new Map();
  for (let d = date(2026, 12, 14); d <= date(2027, 1, 17); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
    map.set(k(d), holidayFor(d) ? 'H' : [0, 6].includes(d.getDay()) ? 'F' : 'T');
  const segSexCycle = periodDsr(person, start, end, reader(map), () => [], { cycleTarget: target });
  assert.deepEqual([segSexCycle.granted, segSexCycle.missing], [8, 2]);
  // Com 10 no ciclo (folgas a mais em 29 e 30/12), fica em dia mesmo com as folgas de 16 e 17/01 fora do ciclo.
  map.set(k(date(2026, 12, 29)), 'F'); map.set(k(date(2026, 12, 30)), 'F');
  const ten = periodDsr(person, start, end, reader(map), () => [], { cycleTarget: target });
  assert.deepEqual([ten.granted, ten.missing, ten.compliant], [10, 0, true]);
  // Sem o alvo (2 folgas por semana), vale a regra semanal: 10 no ciclo vazio (5 semanas tocam o ciclo).
  assert.equal(periodDsr(person, start, end, () => '', () => []).missing, 10);
});
