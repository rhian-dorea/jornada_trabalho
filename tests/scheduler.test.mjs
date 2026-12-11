import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSchedule, buildSchedule, applyPeriodGoal, fitCycleTarget, validateSchedule, toJourneyItems, chunkByEmployee, compareSchedules, isWork, buildMonthDays, buildPeriodDays } from '../js/scheduler.js';
import { setDsrPolicy, periodRanges, cycleFor, cycleDsrTarget, generationTarget, CHANGE_DATE } from '../js/schedule-policy.js?v=ciclo-mes';

const team = (n, women = 0) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, nome: `Pessoa ${i}`, sexo: i < women ? 'F' : 'M' }));
// Estes testes usam o ciclo de 16 a 15 (dia_inicio_ciclo = 16, ainda configurável); o mês do calendário, que é o padrão, está em ciclo-mes.test.mjs.
const withPolicy = (value, fn) => () => { setDsrPolicy({ cycleStartDay: 16, ...value }); try { fn(); } finally { setDsrPolicy({ cycleStartDay: 16 }); } };
setDsrPolicy({ cycleStartDay: 16 });   // testes fora do withPolicy também usam o ciclo de 16 a 15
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
    // 6 dias seguidos atravessando a semana é permitido na 5×2 (só aviso).
    assert.deepEqual(check.issues.flat().filter(x => x.rule !== 'seis-seguidos'), [], `${year}-${month + 1}`);
    assertWeekly(result);
  }
});

test('Seg–Sex em dez/26: 4 DSR em 14–31 + Natal; a versão "meta da empresa" (módulo, sem uso no site) acrescenta duas folgas em 28–31 e passa de 2 DSR na semana', () => {
  const employees = team(12);
  const law = buildSchedule({ employees, year: 2026, month: 11, ops: '1111100' });
  law.codes.forEach(row => assert.equal(law.days.filter((d, i) => inRange(law.days, i, 16, 31) && row[i] === 'F').length, 4));
  const check = validateSchedule({ ...law, ops: '1111100' });
  assert.deepEqual(errors(check), []);
  assert.ok(check.issues.every(list => list.some(x => x.level === 'aviso' && /meta da empresa: 6 DSR de 14\/12 a 31\/12 \(tem 4\)/.test(x.text))));
  const goal = applyPeriodGoal(law, periodRanges(law.start, law.end, 'company'));
  assert.equal(goal.added, 2 * employees.length);
  goal.codes.forEach((row, pi) => row.forEach((c, i) => {
    if (c !== law.codes[pi][i]) { assert.equal(c, 'F'); assert.ok(inRange(goal.days, i, 28, 31)); }
  }));
  const diff = compareSchedules(law, goal);
  assert.equal(diff.extraFolgas, 2 * employees.length);
  assert.ok(diff.days.every(d => d.date.getDate() >= 28 && d.other < d.base));
  // A folga extra é distribuída: nenhum dia de 28 a 31 recebe todas.
  assert.ok(diff.days.length >= 3);
  // A meta pede 6 DSR em 14–31/12: a semana 28/12–03/01 fica com mais de 2, o que a regra da empresa não permite.
  const metaErros = errors(validateSchedule({ ...goal, ops: '1111100' }));
  assert.ok(metaErros.length && metaErros.every(x => /semana de 28\/12 a 03\/01: \d DSR \(máximo 2/.test(x.text)));
});

test('meta obrigatória (sem uso no site): a escala gerada sai com 5 DSR em 16–31, o que passa de 2 DSR numa semana', withPolicy({ metaDez: 'obrigatoria' }, () => {
  const result = buildSchedule({ employees: team(8), year: 2026, month: 11, ops: '1111100' });
  result.codes.forEach(row => assert.ok(result.days.filter((d, i) => inRange(result.days, i, 16, 31) && row[i] === 'F').length >= 5));
  const metaErros = errors(validateSchedule({ ...result, ops: '1111100' }));
  assert.ok(metaErros.length && metaErros.every(x => /DSR \(máximo 2 em cada semana/.test(x.text)));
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

test('regime compensatório (ACT/CCT): janeiro/2027 sai com pelo menos 9 DSR', withPolicy({ regime: 'compensatorio', jornadaMin: 420 }, () => {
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
  assert.deepEqual(check.issues.flat().filter(x => x.rule !== 'seis-seguidos'), []);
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
  setDsrPolicy({ cycleStartDay: 16, regime: 'compensatorio', jornadaMin: 510 });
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

test('Seg–Sex com folga manual na quarta: a semana fica com 2 DSR (a quarta e um dia do fim de semana sem operação)', () => {
  const fixed = (id, key) => key === '2027-01-13' ? 'F' : null;
  const result = buildSchedule({ employees: team(1), year: 2027, month: 0, ops: '1111100', fixed });
  const i = result.days.findIndex(d => d.key === '2027-01-13');
  const semana = result.codes[0].slice(i - 2, i + 5);
  assert.deepEqual(semana.slice(0, 5), ['T', 'T', 'F', 'T', 'T']);
  assert.equal(semana.slice(5).filter(c => c === 'F').length, 1);   // sábado ou domingo: no máximo 2 DSR na semana
  assert.deepEqual(errors(validateSchedule({ ...result, ops: '1111100' })).filter(x => /máximo 2/.test(x.text)), []);
});

test('primeiro ciclo da escala 5×2: 13/12/2026 a 15/01/2027 (depois 16 a 15), com a semana 11–17/01 dividida entre ciclos', () => {
  const { start, end } = cycleFor(new Date(2026, 11, 20));
  assert.deepEqual([start.getDate(), start.getMonth(), end.getDate(), end.getMonth(), end.getFullYear()], [13, 11, 15, 0, 2027]);
  assert.deepEqual(Object.values(cycleFor(new Date(2026, 11, 12))).map(d => d.getDate()), [16, 12]);   // ciclo anterior: 16/11 a 12/12
  assert.equal(cycleFor(new Date(2027, 0, 15)).start.getMonth(), 11);
  assert.equal(cycleFor(new Date(2027, 0, 16)).start.getMonth(), 0);
  assert.deepEqual(Object.values(cycleFor(new Date(2027, 1, 20), 1)).map(d => d.getDate()), [1, 28]);
  const employees = team(12, 3);
  const law = buildSchedule({ employees, start, end, ops: '1111100' });
  assert.equal(law.days.filter(d => d.inPeriod).length, 34);
  assert.equal(law.days[0].key, '2026-12-07');
  assert.equal(law.days.at(-1).key, '2027-01-17');
  // Seg–Sex no ciclo: 8 DSR da regra nova (19, 20, 26, 27/12 e 2, 3, 9, 10/01), com Natal e 1º/1 como feriado; o domingo
  // 13/12, da regra antiga, é a 9ª folga do ciclo.
  const check = validateSchedule({ ...law, ops: '1111100' });
  assert.ok(check.dsrRegra.every(n => n === 8));
  assert.ok(check.dsrCount.every(n => n === 9));
  assert.deepEqual(errors(check), []);
  // A meta da empresa de dezembro (6 em 14–31/12, módulo sem uso no site) cabe inteira no ciclo e continua como aviso.
  assert.ok(check.issues.every(list => list.some(x => /meta da empresa: 6 DSR de 14\/12 a 31\/12/.test(x.text))));
  // Publica só os dias do ciclo.
  const items = toJourneyItems(law);
  assert.equal(items.length, 12 * 34);
  assert.ok(items.every(x => x.data >= '2026-12-13' && x.data <= '2027-01-15'));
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

test('regime compensatório com ciclo: meta do mês que não cabe inteira no ciclo não é cobrada pela metade', withPolicy({ regime: 'compensatorio', jornadaMin: 420 }, () => {
  const { start, end } = cycleFor(new Date(2027, 0, 20));
  assert.deepEqual(periodRanges(start, end, 'enforced'), []);
  assert.equal(periodRanges(new Date(2027, 0, 1), new Date(2027, 0, 31), 'enforced')[0].required, 9);
}));

test('gerador: feriado municipal vira feriado só para quem é do município', async () => {
  const { setCompanyHolidays } = await import('../js/holidays.js?v=20261205-1');
  setCompanyHolidays([{ data: '2027-04-06', nome: 'Feriado da Cidade B', municipio: 'CIDADE B' }]);
  try {
    const employees = [{ id: 'f', nome: 'Cidade B', sexo: 'M', municipio: 'Cidade B' }, { id: 'i', nome: 'Cidade E', sexo: 'M', municipio: 'CIDADE E' }];
    const result = buildSchedule({ employees, year: 2027, month: 3, ops: '1111100' });
    const i = result.days.findIndex(d => d.key === '2027-04-06');
    assert.equal(result.codes[0][i], 'H');
    assert.equal(result.codes[1][i], 'T');
    const items = toJourneyItems(result).filter(x => x.data === '2027-04-06');
    assert.deepEqual(items.map(x => x.situacao), ['feriado', 'trabalho']);
    assert.deepEqual(errors(validateSchedule({ ...result, ops: '1111100' })), []);
  } finally { setCompanyHolidays([]); }
});

test('2 folgas por semana: 13/12–15/01 fecha com 8 (4 sábados + 4 domingos de 14/12 em diante) para todos, nos três modelos, sem quebrar 2 por semana', () => {
  const { start, end } = cycleFor(new Date(2026, 11, 20)), target = generationTarget(start, end);
  assert.equal(target, 8);
  for (const [ops, n, women, min] of [['1111111', 20, 10, 6], ['1111110', 45, 10, 5], ['1111100', 12, 3, 0]]) {
    const result = fitCycleTarget(buildSchedule({ employees: team(n, women), start, end, ops, minPerDay: min }), target);
    const check = validateSchedule({ ...result, ops, minPerDay: min, cycleTarget: target });
    assert.ok(check.dsrRegra.every(c => c === 8), `${ops}: ${check.dsrRegra}`);   // o domingo 13/12 é da regra antiga
    assert.deepEqual(errors(check), [], ops);
    assert.deepEqual(check.issues.flat().filter(x => /o alvo é/.test(x.text)), [], ops);
    assertWeekly(result);
    if (ops === '1111100') result.codes.forEach(row => result.days.forEach((d, i) => { if (d.dow >= 5 && !d.holiday) assert.equal(row[i], 'F'); }));
  }
});

test('2 folgas por semana: a semana 11–17/01 tem o sábado e o domingo no ciclo seguinte, então as 2 folgas dela vão para 16 e 17/01', () => {
  const { start, end } = cycleFor(new Date(2026, 11, 20));
  const base = buildSchedule({ employees: team(20, 10), start, end, ops: '1111111' });
  const fitted = fitCycleTarget(base, generationTarget(start, end));
  const i16 = base.days.findIndex(d => d.key === '2027-01-16'), i11 = base.days.findIndex(d => d.key === '2027-01-11');
  assert.deepEqual(fitted.unmet, []);
  base.codes.forEach((row, pi) => {
    const weekBefore = row.slice(i11, i11 + 7).filter(c => c === 'F').length, weekAfter = fitted.codes[pi].slice(i11, i11 + 7).filter(c => c === 'F').length;
    assert.equal(weekAfter, weekBefore);   // a semana não perde folga: só muda de lado
    assert.deepEqual(fitted.codes[pi].slice(i11, i16), ['T', 'T', 'T', 'T', 'T']);
    assert.deepEqual(fitted.codes[pi].slice(i16, i16 + 2), ['F', 'F']);
  });
  assertWeekly(fitted);
});

test('2 folgas por semana com a meta de dezembro (módulo, sem uso no site): 6 em 14–31/12 e 8 no ciclo', () => {
  const { start, end } = cycleFor(new Date(2026, 11, 20));
  const law = fitCycleTarget(generateSchedule({ employees: team(10, 4), start, end, ops: '1111111' }), 8);
  const goals = periodRanges(start, end, 'company').filter(r => r.from.getMonth() === 11 && r.from.getDate() === 14);
  const meta = fitCycleTarget(applyPeriodGoal(law, goals), 8, { protect: goals });
  meta.codes.forEach(row => {
    // Com 6 em 14–31/12, a geração pode precisar de uma folga a mais que os 8 sábados e domingos do ciclo.
    assert.ok([8, 9].includes(meta.days.filter((d, i) => d.inPeriod && row[i] === 'F').length));
    assert.ok(meta.days.filter((d, i) => d.inPeriod && d.date.getMonth() === 11 && row[i] === 'F').length >= 6);
  });
  // A meta passa de 2 DSR na semana 28/12–03/01: erro na conferência (por isso o site não usa a meta).
  const metaErros = errors(validateSchedule({ ...meta, ops: '1111111', cycleTarget: 8 }));
  assert.ok(metaErros.every(x => /DSR \(máximo 2 em cada semana/.test(x.text)));
});

test('ciclo de 28 dias (16/02–15/03/2027) fecha com 8 nas duas regras; folga fixada que impede o alvo vira aviso', () => {
  const { start, end } = cycleFor(new Date(2027, 1, 20));
  assert.equal(cycleDsrTarget(start, end), 8);
  assert.equal(generationTarget(start, end), 8);   // 4 sábados + 4 domingos
  const result = fitCycleTarget(buildSchedule({ employees: team(6), start, end, ops: '1111111' }), 8);
  assert.ok(validateSchedule({ ...result, ops: '1111111', cycleTarget: 8 }).dsrCount.every(c => c === 8));
  // Dez folgas fixadas dentro do ciclo: não há como chegar a 8 sem desfazer o ajuste manual.
  const extra = new Set(['2027-02-17', '2027-02-18', '2027-02-19', '2027-02-22', '2027-02-23', '2027-02-24', '2027-02-25', '2027-02-26', '2027-03-01', '2027-03-02']);
  const fixed = (id, key) => id === 'e0' && extra.has(key) ? 'F' : null;
  const forced = fitCycleTarget(buildSchedule({ employees: team(2), start, end, ops: '1111111', fixed }), 8, { fixed });
  const check = validateSchedule({ ...forced, ops: '1111111', cycleTarget: 8 });
  assert.ok(forced.unmet.includes('e0'));
  assert.ok(check.issues[0].some(x => x.level === 'aviso' && /o alvo é 8 \(1 por sábado e domingo do ciclo: 4 \+ 4\)/.test(x.text)));
});

test('Seg–Sex com 2 folgas por semana: as folgas são exatamente os sábados e domingos do ciclo (8 em 14/12–15/01; 10 em 16/01–15/02)', () => {
  const employees = [{ id: 'adm', nome: 'ADM', sexo: 'M' }];
  for (const [c, alvo] of [[cycleFor(new Date(2026, 11, 20)), 8], [cycleFor(new Date(2027, 0, 20)), 10]]) {
    assert.equal(generationTarget(c.start, c.end), alvo);
    const r = fitCycleTarget(buildSchedule({ employees, ...c, ops: '1111100' }), alvo);
    const check = validateSchedule({ ...r, ops: '1111100', cycleTarget: alvo });
    assert.equal(check.dsrRegra[0], alvo);
    r.days.forEach((d, i) => { if (d.inPeriod && !d.holiday) assert.equal(r.codes[0][i], d.dow >= 5 ? 'F' : 'T', d.key); });
    assert.deepEqual(check.issues[0].filter(x => !/meta da empresa: 6 DSR de 14\/12/.test(x.text)), []);   // a meta de dezembro só avisa
    assert.deepEqual(check.general.filter(x => x.level === 'info'), []);
  }
});

test('regime compensatório não põe ninguém para trabalhar em dia sem operação (Seg–Sex no ciclo 16/01–15/02 tem 10 sáb+dom)', withPolicy({ regime: 'ciclo' }, () => {
  const employees = [{ id: 'adm', nome: 'ADM', sexo: 'M' }];
  // Ciclo 1: 8 sáb+dom → ganha 1 folga em dia útil para fechar 9.
  const c1 = cycleFor(new Date(2026, 11, 20));
  const r1 = fitCycleTarget(buildSchedule({ employees, ...c1, ops: '1111100' }), 9);
  assert.equal(r1.days.filter((d, i) => d.inPeriod && d.date >= CHANGE_DATE && r1.codes[0][i] === 'F').length, 9);
  // Ciclo 2: 10 sáb+dom → continua 10 (sábado/domingo nunca vira trabalho) e a conferência explica.
  const c2 = cycleFor(new Date(2027, 0, 20));
  const r2 = fitCycleTarget(buildSchedule({ employees, ...c2, ops: '1111100' }), 9);
  r2.days.forEach((d, i) => { if (d.inPeriod && d.dow >= 5 && !d.holiday) assert.equal(r2.codes[0][i], 'F', d.key); });
  const check = validateSchedule({ ...r2, ops: '1111100', cycleTarget: 9 });
  assert.equal(check.dsrCount[0], 10);
  assert.deepEqual(errors(check), []);
  // Não é problema: a pessoa fica "ok" (sem aviso) e a conferência mostra só uma nota informativa.
  assert.deepEqual(check.issues[0], []);
  assert.ok(check.general.some(x => x.level === 'info' && /ficaram com 10 DSR no ciclo\. A fórmula deu 31 dias × 2 ÷ 7 = 8,86 → 9, mas está OK: a operação não funciona aos sábados e domingos/.test(x.text)));
}));

test('conferência: 7 dias seguidos e mulher em 2 domingos seguidos são erro; semana com 6 dias de trabalho fica marcada', withPolicy({ regime: 'compensatorio', jornadaMin: 420 }, () => {
  // Semanas de 04/01 a 17/01/2027 (segunda a domingo). Regime compensatório: 6 dias na semana não é erro de DSR.
  const days = buildPeriodDays(new Date(2027, 0, 4), new Date(2027, 0, 17));
  const row = s => [...s].map(c => c === 'T' ? 'T' : 'F');
  const ana = { id: 'a', nome: 'Ana', sexo: 'F' }, bia = { id: 'b', nome: 'Bia', sexo: 'F' }, caio = { id: 'c', nome: 'Caio', sexo: 'M' };
  const codes = [
    row('TTTTTFF' + 'TTTTTFF'),   // Ana: tudo certo
    row('FTTTTTT' + 'TFFTTTF'),   // Bia: 7 dias seguidos de trabalho (05 a 11/01)
    row('TTTTTTF' + 'FFTTTTT')    // Caio: 6 dias na 1ª semana; domingo 17/01 trabalhado
  ];
  const v = validateSchedule({ employees: [ana, bia, caio], days, codes });
  assert.deepEqual(v.issues[0], []);
  assert.ok(v.issues[1].some(x => x.level === 'erro' && x.rule === 'seguidos' && /7 dias seguidos/.test(x.text)));
  assert.equal(v.flags[1][7], 'erro');                                    // 7º dia seguido (segunda 11/01) em vermelho
  // Semana com 6 dias: aviso (não bloqueia) e marcação 'seis' nos dias trabalhados.
  const six = v.issues[2].filter(x => x.rule === 'seis-dias');
  assert.equal(six.length, 1); assert.equal(six[0].level, 'aviso'); assert.match(six[0].text, /04\/01 a 10\/01: 6 dias de trabalho/);
  assert.deepEqual(v.flags[2].slice(0, 7), ['seis', 'seis', 'seis', 'seis', 'seis', 'seis', '']);
  assert.equal(errors({ issues: [v.issues[2]] }).length, 0);
  // Mulher em 2 domingos seguidos.
  const w = validateSchedule({ employees: [bia], days, codes: [row('TTTTFFT' + 'TTTFFTT')] });
  assert.ok(w.issues[0].some(x => x.level === 'erro' && x.rule === 'domingo-mulher'));
  assert.equal(w.flags[0][13], 'erro');
}));

test('regime semanal: semana com 6 dias de trabalho já é erro (DSR e horas) e não repete o aviso; na 6×1 fica o aviso', () => {
  setDsrPolicy({ cycleStartDay: 16 });
  const days = buildPeriodDays(new Date(2027, 0, 4), new Date(2027, 0, 10));
  const v = validateSchedule({ employees: [{ id: 'c', nome: 'Caio', sexo: 'M' }], days, codes: [['T', 'T', 'T', 'T', 'T', 'T', 'F']] });
  assert.ok(v.issues[0].some(x => x.level === 'erro' && /1 DSR/.test(x.text)));
  assert.ok(!v.issues[0].some(x => x.rule === 'seis-dias'));
  assert.equal(v.flags[0][0], 'erro');
  // 6×1 (antes de 16/12/2026): 6 dias de trabalho é permitido, mas fica marcado para avisar.
  const old = buildPeriodDays(new Date(2026, 10, 30), new Date(2026, 11, 6));
  const o = validateSchedule({ employees: [{ id: 'c', nome: 'Caio', sexo: 'M' }], days: old, codes: [['T', 'T', 'T', 'T', 'T', 'T', 'F']] });
  assert.deepEqual(o.issues[0].map(x => x.level + ':' + x.rule), ['aviso:seis-dias']);
  assert.equal(o.flags[0][0], 'seis');
});

test('6 dias seguidos de trabalho atravessando a semana: aviso e marcação; dentro da mesma semana, vale o da semana', () => {
  setDsrPolicy({ cycleStartDay: 16 });
  // 04/01 a 17/01/2027. Quinta 07 a terça 12: 6 dias seguidos, com 2 folgas em cada semana.
  const days = buildPeriodDays(new Date(2027, 0, 4), new Date(2027, 0, 17));
  const row = s => [...s].map(c => c === 'T' ? 'T' : 'F');
  const v = validateSchedule({ employees: [{ id: 'c', nome: 'Caio', sexo: 'M' }], days, codes: [row('TFFTTTT' + 'TTFFTTT')] });
  const six = v.issues[0].filter(x => x.rule === 'seis-seguidos');
  assert.equal(six.length, 1); assert.equal(six[0].level, 'aviso'); assert.match(six[0].text, /07\/01 a 12\/01/);
  assert.deepEqual(v.flags[0].slice(3, 9), ['seis', 'seis', 'seis', 'seis', 'seis', 'seis']);
  assert.equal(v.flags[0][2], ''); assert.equal(v.flags[0][12], '');
  assert.equal(errors(v).length, 0);
  // 5 seguidos: nada. Histórico conta: 1 dia trabalhado antes da grade + 5 no início = 6.
  assert.deepEqual(validateSchedule({ employees: [{ id: 'c', sexo: 'M' }], days, codes: [row('FFTTTTT' + 'FFTTTTT').map((c, i) => i === 13 ? 'F' : c)] }).issues[0].filter(x => x.rule === 'seis-seguidos'), []);
  const hist = (_id, d) => d.getMonth() === 0 && d.getDate() === 3 ? 'T' : '';
  const h = validateSchedule({ employees: [{ id: 'c', sexo: 'M' }], days, codes: [row('TTTTTFF' + 'FTTTTTF')], history: hist });
  assert.match(h.issues[0].find(x => x.rule === 'seis-seguidos').text, /03\/01 a 08\/01/);
});
