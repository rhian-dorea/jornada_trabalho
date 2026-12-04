import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSchedule, buildSchedule, applyPeriodGoal, validateSchedule, toJourneyItems, chunkByEmployee, compareSchedules, isWork, buildMonthDays } from '../js/scheduler.js';
import { setDsrPolicy, periodRanges, cycleFor, CHANGE_DATE } from '../js/schedule-policy.js?v=20261205-1';

const team = (n, women = 0) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, nome: `Pessoa ${i}`, sexo: i < women ? 'F' : 'M' }));
const withPolicy = (value, fn) => () => { setDsrPolicy(value); try { fn(); } finally { setDsrPolicy(); } };
const errors = v => v.issues.flat().filter(x => x.level === 'erro');
const inRange = (days, i, from, to) => days[i].inPeriod && days[i].date.getDate() >= from && days[i].date.getDate() <= to;

function assertWeekly(result) {
  const { days, codes } = result;
  for (let w = 0; w < days.length / 7; w++) {
    if (days[w * 7 + 6].date < CHANGE_DATE) continue;
    codes.forEach(row => {
      const dsr = row.slice(w * 7, w * 7 + 7).filter((c, i) => c === 'F' && days[w * 7 + i].date >= CHANGE_DATE).length;
      assert.ok(dsr >= 2, `semana ${days[w * 7].key} com ${dsr} DSR`);
    });
  }
  codes.forEach(row => { let run = 0; row.forEach(c => { run = isWork(c) ? run + 1 : 0; assert.ok(run <= 6); }); });
}

test('Seg–Sáb rotativa, 45 pessoas e mínimo 5: 2 DSR por semana, sem alertas', () => {
  const employees = team(45, 10);
  const result = buildSchedule({ employees, year: 2026, month: 11, ops: '1111110', minPerDay: 5 });
  const check = validateSchedule({ ...result, ops: '1111110', minPerDay: 5 });
  assert.deepEqual(errors(check), []);
  assert.equal(check.lowDays.some(Boolean), false);
  assertWeekly(result);
  // Folga rotativa equilibrada: nenhum dia útil novo fica com mais de um terço da equipe de folga.
  result.days.forEach((d, i) => { if (d.date >= CHANGE_DATE && d.dow < 6 && !d.holiday) assert.ok(45 - check.coverage[i] <= 15, d.key); });
  // Antes de 16/12 vale a regra antiga: domingo de folga e seis dias de trabalho.
  assert.ok(result.codes.every(row => row[6] === 'F' && row.slice(0, 6).every(isWork)));
});

test('Natal e 1º/1 aparecem como feriado e nunca como DSR', () => {
  const result = buildSchedule({ employees: team(6), year: 2026, month: 11, ops: '1111111' });
  const natal = result.days.findIndex(d => d.key === '2026-12-25'), anoNovo = result.days.findIndex(d => d.key === '2027-01-01');
  assert.ok(result.codes.every(row => row[natal] === 'H' && row[anoNovo] === 'H'));
  assertWeekly(result);
});

test('operação contínua: mulher nunca em 2 domingos seguidos; homem folga um domingo a cada 4 semanas', () => {
  const employees = team(20, 10);
  for (const [year, month] of [[2027, 0], [2027, 1], [2027, 2]]) {
    const result = buildSchedule({ employees, year, month, ops: '1111111', minPerDay: 8 });
    const check = validateSchedule({ ...result, ops: '1111111', minPerDay: 8 });
    assert.deepEqual(check.issues.flat(), [], `${year}-${month + 1}`);
    assertWeekly(result);
  }
});

test('Seg–Sex em dez/26: 4 DSR em 16–31 + Natal; a versão "meta da empresa" acrescenta uma folga em 28–31', () => {
  const employees = team(12);
  const law = buildSchedule({ employees, year: 2026, month: 11, ops: '1111100' });
  law.codes.forEach(row => assert.equal(law.days.filter((d, i) => inRange(law.days, i, 16, 31) && row[i] === 'F').length, 4));
  const check = validateSchedule({ ...law, ops: '1111100' });
  assert.deepEqual(errors(check), []);
  assert.ok(check.issues.every(list => list.some(x => x.level === 'aviso' && /meta da empresa: 5 DSR de 16\/12 a 31\/12 \(tem 4\)/.test(x.text))));
  const goal = applyPeriodGoal(law, periodRanges(law.start, law.end, 'company'));
  assert.equal(goal.added, employees.length);
  goal.codes.forEach((row, pi) => row.forEach((c, i) => {
    if (c !== law.codes[pi][i]) { assert.equal(c, 'F'); assert.ok(inRange(goal.days, i, 28, 31)); }
  }));
  const diff = compareSchedules(law, goal);
  assert.equal(diff.extraFolgas, employees.length);
  assert.ok(diff.days.every(d => d.date.getDate() >= 28 && d.other < d.base));
  // A folga extra é distribuída: nenhum dia de 28 a 31 recebe todas.
  assert.ok(diff.days.length >= 3);
  assert.deepEqual(errors(validateSchedule({ ...goal, ops: '1111100' })), []);
});

test('meta obrigatória: a escala gerada já sai com 5 DSR em 16–31 e sem erros', withPolicy({ metaDez: 'obrigatoria' }, () => {
  const result = buildSchedule({ employees: team(8), year: 2026, month: 11, ops: '1111100' });
  result.codes.forEach(row => assert.ok(result.days.filter((d, i) => inRange(result.days, i, 16, 31) && row[i] === 'F').length >= 5));
  assert.deepEqual(errors(validateSchedule({ ...result, ops: '1111100' })), []);
  // A versão "só a lei" é apontada como erro pela meta obrigatória.
  const law = generateSchedule({ employees: team(8), year: 2026, month: 11, ops: '1111100' });
  assert.ok(errors(validateSchedule({ ...law, ops: '1111100' })).every(x => /meta da empresa \(política interna/.test(x.text)));
}));

test('caso 1 (5 folgas em 16–20 e Natal trabalhado) é erro na conferência', () => {
  const employees = team(1), days = buildMonthDays(2026, 11);
  const codes = [days.map(d => d.holiday ? 'H' : d.date >= new Date(2026, 11, 16) && d.date <= new Date(2026, 11, 20) ? 'F'
    : d.date < CHANGE_DATE && d.dow === 6 ? 'F' : 'T')];
  const list = errors(validateSchedule({ employees, days, codes }));
  assert.ok(list.some(x => /semana de 21\/12 a 27\/12: 0 DSR/.test(x.text) && /art\. 4º/.test(x.text)));
});

test('regime compensatório (ACT/CCT): janeiro/2027 sai com pelo menos 9 DSR', withPolicy({ regime: 'compensatorio' }, () => {
  const result = buildSchedule({ employees: team(5), year: 2027, month: 0, ops: '1111110' });
  result.codes.forEach(row => assert.ok(result.days.filter((d, i) => d.inPeriod && row[i] === 'F').length >= 9));
  assert.deepEqual(errors(validateSchedule({ ...result, ops: '1111110' })), []);
}));

test('ajuste manual é respeitado e a semana continua com 2 DSR', () => {
  const employees = team(3), fixedKey = '2027-01-13';
  const fixed = (id, key) => id === 'e0' && key === fixedKey ? 'F' : null;
  const result = buildSchedule({ employees, year: 2027, month: 0, ops: '1111110', fixed });
  const i = result.days.findIndex(d => d.key === fixedKey);
  assert.equal(result.codes[0][i], 'F');
  assert.equal(result.codes[0].slice(i - 2, i + 5).filter(c => c === 'F').length, 2);
  assertWeekly(result);
});

test('histórico anterior evita 7 dias seguidos e 2 domingos seguidos na virada do mês', () => {
  const employees = [{ id: 'ana', nome: 'Ana', sexo: 'F' }];
  // Ana trabalhou de 27/12 (domingo) a 03/01? A grade de janeiro começa em 28/12: história até 27/12.
  const history = (_id, d) => d.getDate() >= 22 && d.getMonth() === 11 ? 'T' : '';
  const result = buildSchedule({ employees, year: 2027, month: 0, ops: '1111111', history });
  const check = validateSchedule({ ...result, ops: '1111111', history });
  assert.deepEqual(check.issues.flat(), []);
  assert.equal(result.codes[0][6], 'F'); // domingo 03/01 obrigatório após domingo 27/12 trabalhado
});

test('itens para o banco: só dias do mês, com situação do banco', () => {
  const result = buildSchedule({ employees: team(2), year: 2026, month: 11, ops: '1111110' });
  const items = toJourneyItems(result);
  assert.equal(items.length, 2 * 31);
  assert.ok(items.every(x => ['trabalho', 'folga', 'feriado'].includes(x.situacao) && x.data.startsWith('2026-12')));
  assert.equal(items.find(x => x.data === '2026-12-25').situacao, 'feriado');
});

test('jornada de 8h24 não gera aviso; 6 dias na semana estouram 42h; acima de 8h24 avisa', withPolicy({ regime: 'compensatorio', jornadaMin: 504 }, () => {
  const employees = team(1), days = buildMonthDays(2027, 0);
  const codes = [days.map(d => d.holiday ? 'H' : d.dow === 6 ? 'F' : 'T')];
  const check = validateSchedule({ employees, days, codes });
  assert.equal(check.general.some(x => /Jornada acima/.test(x.text)), false);
  assert.ok(errors(check).some(x => /50,4h \(limite 42h\)/.test(x.text)));
  // 5 dias de 8h24 cabem em 42h, sem erro de horas.
  const five = validateSchedule({ employees, days, codes: [days.map(d => d.holiday ? 'H' : d.dow >= 5 ? 'F' : 'T')] });
  assert.equal(errors(five).some(x => /limite 42h/.test(x.text)), false);
  setDsrPolicy({ regime: 'compensatorio', jornadaMin: 510 });
  assert.ok(validateSchedule({ employees, days, codes }).general.some(x => /acima de 8h24/.test(x.text)));
}));

test('publicação começa na data escolhida e é dividida por pessoa', () => {
  const result = buildSchedule({ employees: team(90), year: 2026, month: 11, ops: '1111110' });
  const items = toJourneyItems(result, { from: '2026-12-05' });
  assert.equal(items.length, 90 * 27);
  assert.ok(items.every(x => x.data >= '2026-12-05'));
  const chunks = chunkByEmployee(items, 40);
  assert.deepEqual(chunks.map(c => new Set(c.map(x => x.funcionario_id)).size), [40, 40, 10]);
  assert.equal(chunks.flat().length, items.length);
  assert.ok(chunks.every(c => c.length <= 5000));
});

test('dias anteriores com lançamento gravado são mantidos na geração', () => {
  const employees = team(2), saved = { e0: { '2026-12-01': 'F', '2026-12-02': 'F' } };
  const fixed = (id, key) => key < '2026-12-05' ? saved[id]?.[key] || null : null;
  const result = buildSchedule({ employees, year: 2026, month: 11, ops: '1111110', fixed });
  const i1 = result.days.findIndex(d => d.key === '2026-12-01'), i2 = i1 + 1;
  assert.equal(result.codes[0][i1], 'F'); assert.equal(result.codes[0][i2], 'F');
  assert.deepEqual(errors(validateSchedule({ ...result, ops: '1111110' })), []);
});

test('Seg–Sex com folga manual na quarta: sábado e domingo continuam de folga', () => {
  const fixed = (id, key) => key === '2027-01-13' ? 'F' : null;
  const result = buildSchedule({ employees: team(1), year: 2027, month: 0, ops: '1111100', fixed });
  const i = result.days.findIndex(d => d.key === '2027-01-13');
  assert.deepEqual(result.codes[0].slice(i - 2, i + 5), ['T', 'T', 'F', 'T', 'T', 'F', 'F']);
});

test('ciclo de 16 a 15: 16/12/2026 a 15/01/2027, com a semana 11–17/01 dividida entre ciclos', () => {
  const { start, end } = cycleFor(new Date(2026, 11, 20));
  assert.deepEqual([start.getDate(), start.getMonth(), end.getDate(), end.getMonth(), end.getFullYear()], [16, 11, 15, 0, 2027]);
  assert.equal(cycleFor(new Date(2027, 0, 15)).start.getMonth(), 11);
  assert.equal(cycleFor(new Date(2027, 0, 16)).start.getMonth(), 0);
  assert.deepEqual(Object.values(cycleFor(new Date(2027, 1, 20), 1)).map(d => d.getDate()), [1, 28]);
  const employees = team(12, 3);
  const law = buildSchedule({ employees, start, end, ops: '1111100' });
  assert.equal(law.days.filter(d => d.inPeriod).length, 31);
  assert.equal(law.days[0].key, '2026-12-14');
  assert.equal(law.days.at(-1).key, '2027-01-17');
  // Seg–Sex no ciclo: 8 DSR (19, 20, 26, 27/12 e 2, 3, 9, 10/01), com Natal e 1º/1 como feriado.
  const check = validateSchedule({ ...law, ops: '1111100' });
  assert.ok(check.dsrCount.every(n => n === 8));
  assert.deepEqual(errors(check), []);
  // A meta da empresa de dezembro (5 em 16–31/12) cabe inteira no ciclo e continua como aviso.
  assert.ok(check.issues.every(list => list.some(x => /meta da empresa: 5 DSR de 16\/12 a 31\/12/.test(x.text))));
  // Publica só os dias do ciclo.
  const items = toJourneyItems(law);
  assert.equal(items.length, 12 * 31);
  assert.ok(items.every(x => x.data >= '2026-12-16' && x.data <= '2027-01-15'));
});

test('ciclo seguinte respeita a semana dividida já publicada (11–15/01) e fecha 2 DSR em 16–17/01', () => {
  const employees = [{ id: 'ana', nome: 'Ana', sexo: 'F' }];
  const saved = { '2027-01-11': 'T', '2027-01-12': 'T', '2027-01-13': 'T', '2027-01-14': 'T', '2027-01-15': 'T' };
  const { start, end } = cycleFor(new Date(2027, 0, 20));
  const fixed = (id, key) => key < '2027-01-16' ? saved[key] || null : null;
  const result = buildSchedule({ employees, start, end, ops: '1111111', fixed, history: (_id, d) => saved[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`] || '' });
  const i16 = result.days.findIndex(d => d.key === '2027-01-16');
  assert.deepEqual(result.codes[0].slice(i16, i16 + 2), ['F', 'F']);
  assert.deepEqual(errors(validateSchedule({ ...result, ops: '1111111' })), []);
});

test('regime compensatório com ciclo: meta do mês que não cabe inteira no ciclo não é cobrada pela metade', withPolicy({ regime: 'compensatorio' }, () => {
  const { start, end } = cycleFor(new Date(2027, 0, 20));
  assert.deepEqual(periodRanges(start, end, 'enforced'), []);
  assert.equal(periodRanges(new Date(2027, 0, 1), new Date(2027, 0, 31), 'enforced')[0].required, 9);
}));

test('gerador: feriado municipal vira feriado só para quem é do município', async () => {
  const { setCompanyHolidays } = await import('../js/holidays.js?v=20261205-1');
  setCompanyHolidays([{ data: '2027-04-06', nome: 'Feriado de Feira', municipio: 'FEIRA DE SANTANA' }]);
  try {
    const employees = [{ id: 'f', nome: 'Feira', sexo: 'M', municipio: 'Feira de Santana' }, { id: 'i', nome: 'Itabuna', sexo: 'M', municipio: 'ITABUNA' }];
    const result = buildSchedule({ employees, year: 2027, month: 3, ops: '1111100' });
    const i = result.days.findIndex(d => d.key === '2027-04-06');
    assert.equal(result.codes[0][i], 'H');
    assert.equal(result.codes[1][i], 'T');
    const items = toJourneyItems(result).filter(x => x.data === '2027-04-06');
    assert.deepEqual(items.map(x => x.situacao), ['feriado', 'trabalho']);
    assert.deepEqual(errors(validateSchedule({ ...result, ops: '1111100' })), []);
  } finally { setCompanyHolidays([]); }
});
