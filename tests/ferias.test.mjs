import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diasDeFerias, voltaMinima, ultimoDia, validarFerias, indexarFerias, feriasNoDia, semDiasDeFerias, descreverFerias,
  definirFerias, deFerias, voltaPadrao, dsrDepoisDasFerias, FERIAS_MIN_DIAS, FERIAS_PADRAO_DIAS } from '../js/ferias.js?v=ferias';
import { setDsrPolicy } from '../js/schedule-policy.js?v=ciclo-mes';
import { setCompanyHolidays } from '../js/holidays.js?v=20261205-1';
import { validateWeeklyDsrWork, validateCycleDsrWork, weeklyDsr, weeklyRestRestrictions } from '../js/monthly-dsr.js?v=ciclo-mes';
import { buildSchedule, fitCycleTarget, validateSchedule, toJourneyItems, vacationTarget, isWork } from '../js/scheduler.js?v=ciclo-mes';
import { LABELS } from '../js/xlsx-export.js';
import { columnNames } from '../js/extracoes.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const d = (y, m, day) => new Date(y, m - 1, day);
const key = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
// Estes testes usam o ciclo de 16 a 15 (dia_inicio_ciclo = 16, ainda configurável); o mês do calendário, que é o padrão, está em ciclo-mes.test.mjs.
const withPolicy = (value, fn) => () => { setDsrPolicy({ cycleStartDay: 16, ...value }); setCompanyHolidays([]); try { return fn(); } finally { setDsrPolicy(); } };
const ana = { id: 'a', name: 'Ana', nome: 'Ana', sexo: 'F', sex: 'F' };

test('férias: padrão de 30 dias, mínimo de 20, dias do início até a véspera da volta e sem cruzar outras férias', () => {
  assert.equal(FERIAS_MIN_DIAS, 20);
  assert.equal(FERIAS_PADRAO_DIAS, 30);
  assert.equal(voltaPadrao('2027-01-04'), '2027-02-03');
  assert.equal(diasDeFerias('2027-01-04', voltaPadrao('2027-01-04')), 30);
  assert.equal(diasDeFerias('2027-01-04', '2027-01-24'), 20);
  assert.equal(voltaMinima('2027-01-04'), '2027-01-24');
  assert.equal(ultimoDia('2027-03-01'), '2027-02-28');
  assert.deepEqual(validarFerias('2027-01-04', '2027-01-24'), []);
  assert.match(validarFerias('2027-01-04', '2027-01-20').join(), /16 dias: o mínimo é 20 dias \(volta a partir de 24\/01\/2027\)/);
  assert.match(validarFerias('2027-01-04', '2027-01-04').join(), /volta precisa ser depois/);
  assert.deepEqual(validarFerias('2027-01-04', '2027-04-04'), []);                               // sem máximo
  assert.match(validarFerias('', '2027-01-24').join(), /Informe/);
  const existentes = [{ id: 'x', inicio: '2027-01-20', retorno: '2027-02-09' }];
  assert.match(validarFerias('2027-01-04', '2027-01-24', existentes).join(), /Já existem férias de 20\/01\/2027 a 08\/02\/2027/);
  assert.deepEqual(validarFerias('2027-01-04', '2027-01-24', existentes, 'x'), []);           // editando a própria
  assert.deepEqual(validarFerias('2026-12-31', '2027-01-20', existentes), []);                 // volta no dia em que as outras começam
  assert.equal(descreverFerias({ inicio: '2027-01-04', retorno: '2027-01-24' }), 'Férias de 04/01/2027 a 23/01/2027 · volta 24/01/2027 (20 dias)');
});

test('férias: quem está de férias no dia e publicação em lote sem Trabalho/DSR nesses dias', () => {
  const index = indexarFerias([{ id: 'v1', funcionario_id: 'a', inicio: '2027-01-04', retorno: '2027-01-24' }, { funcionario_id: 'b' }]);
  assert.equal(feriasNoDia(index, 'a', '2027-01-03'), null);
  assert.equal(feriasNoDia(index, 'a', '2027-01-04').id, 'v1');
  assert.equal(feriasNoDia(index, 'a', d(2027, 1, 23)).id, 'v1');
  assert.equal(feriasNoDia(index, 'a', '2027-01-24'), null);                                 // dia da volta já é trabalho
  assert.equal(feriasNoDia(index, 'b', '2027-01-10'), null);
  const { itens, ignorados } = semDiasDeFerias([
    { funcionario_id: 'a', data: '2027-01-10', situacao: 'trabalho' },
    { funcionario_id: 'a', data: '2027-01-11', situacao: 'folga' },
    { funcionario_id: 'a', data: '2027-01-12', situacao: null },
    { funcionario_id: 'a', data: '2027-01-24', situacao: 'trabalho' },
    { funcionario_id: 'b', data: '2027-01-10', situacao: 'trabalho' }], index);
  assert.deepEqual(ignorados.map(x => x.data), ['2027-01-10', '2027-01-11']);
  assert.equal(itens.length, 3);
  definirFerias([{ id: 'v1', funcionario_id: 'a', inicio: '2027-01-04', retorno: '2027-01-24' }]);
  assert.equal(deFerias('a', '2027-01-05'), true);
  assert.equal(deFerias('a', '2027-01-25'), false);
  definirFerias([]);
});

test('DSR com férias: as férias não contam e a contagem recomeça na volta, ⌈(dias da volta ao fim do ciclo) × 2 ÷ 7⌉', withPolicy({ regime: 'ciclo' }, () => {
  const ciclo = (inicio, fim) => Array.from({ length: 31 }, (_, i) => i >= inicio && i < fim);   // 31 dias, true = férias
  assert.equal(dsrDepoisDasFerias(9, ciclo(0, 0)), 9);              // sem férias: alvo normal
  assert.equal(dsrDepoisDasFerias(9, ciclo(0, 20)), 4);             // volta no 21º dia: 11 dias → ⌈22 ÷ 7⌉ = 4
  assert.equal(dsrDepoisDasFerias(9, ciclo(10, 31)), 0);            // sai de férias no meio e não volta no ciclo: 0
  assert.equal(dsrDepoisDasFerias(9, ciclo(5, 25)), 2);             // volta no 26º dia: 6 dias → ⌈12 ÷ 7⌉ = 2
  assert.equal(dsrDepoisDasFerias(0, ciclo(0, 20)), 0);             // regime sem alvo do ciclo
  // Gerar escala: o regime compensatório usa a mesma conta; com 2 folgas por semana contam os sábados e domingos depois da volta.
  assert.equal(vacationTarget(9, ciclo(0, 20)), dsrDepoisDasFerias(9, ciclo(0, 20)));
  const fds = Array.from({ length: 31 }, (_, i) => [3, 4].includes(i % 7));   // ciclo 16/12/2026 (qua): sáb e dom em 3, 4, 10, 11...
  assert.equal(vacationTarget(8, ciclo(0, 0), fds), 8);              // sem férias: alvo normal
  assert.equal(vacationTarget(8, ciclo(0, 20), fds), 2);             // volta no 21º dia (05/01): sáb 09 e dom 10/01
  assert.equal(vacationTarget(8, ciclo(10, 31), fds), 0);            // não volta no ciclo
  // Ciclo 16/01 a 15/02/2027. Férias até 04/02 (volta 05/02): 05/02 a 15/02 = 11 dias → 4 DSR.
  const vac = date => key(date) < '2027-02-05';
  const folgas = new Set(['2027-02-06', '2027-02-07', '2027-02-13', '2027-02-14']);
  const status = (_id, date) => vac(date) ? 'V' : folgas.has(key(date)) ? 'F' : 'T';
  const working = (id, date) => status(id, date) === 'T';
  assert.match(validateCycleDsrWork(ana, d(2027, 2, 13), working, status), /precisa de 4 DSR.*deixaria 3 dias/);
  folgas.add('2027-02-09');
  assert.equal(validateCycleDsrWork(ana, d(2027, 2, 13), working, status), '');
}));

test('DSR com férias na regra semanal: a semana com férias não exige 2 DSR', withPolicy(undefined, () => {
  const vac = date => key(date) >= '2027-01-27' && key(date) < '2027-02-16';
  const status = (_id, date) => vac(date) ? 'V' : 'T';
  const working = (id, date) => status(id, date) === 'T';
  assert.equal(validateWeeklyDsrWork(ana, d(2027, 1, 25), working, status), '');
  assert.equal(weeklyDsr(ana, d(2027, 1, 25), status, () => []).required, 0);
  assert.deepEqual(weeklyRestRestrictions(ana, d(2027, 1, 25), (_id, date) => vac(date) ? 'V' : ''), []);
  // Semana sem férias continua exigindo 2 DSR.
  assert.notEqual(validateWeeklyDsrWork(ana, d(2027, 1, 18), working, (_id, date) => key(date) === '2027-01-18' ? '' : 'T'), '');
}));

test('Gerar escala: dia de férias fica F (código V), não vira lançamento e reduz o DSR do ciclo', withPolicy({ regime: 'ciclo' }, () => {
  const start = d(2027, 1, 16), end = d(2027, 2, 15);
  const vac = k => k < '2027-01-26';                                   // volta 26/01: 26/01 a 15/02 = 21 dias → 6 DSR
  const employees = [{ id: 'a', nome: 'Ana', sexo: 'F' }, { id: 'b', nome: 'Bruno', sexo: 'M' }];
  const fixed = (id, k) => id === 'a' && vac(k) ? 'V' : null;
  const result = fitCycleTarget(buildSchedule({ employees, start, end, ops: '1111111', fixed }), 9, { fixed });
  const v = validateSchedule({ ...result, ops: '1111111', cycleTarget: 9 });
  result.days.forEach((day, i) => { if (day.inPeriod && vac(day.key)) assert.equal(result.codes[0][i], 'V', day.key); });
  assert.deepEqual(v.issues.flat().filter(x => x.level === 'erro'), []);
  const depois = result.days.flatMap((day, i) => day.inPeriod && day.key >= '2027-01-26' && result.codes[0][i] === 'F' ? [day.key] : []);
  assert.ok(depois.length >= 6, String(depois.length));
  assert.equal(v.dsrCount[1], 9);
  result.codes.forEach(r => { let run = 0; r.forEach(c => { run = isWork(c) ? run + 1 : 0; assert.ok(run <= 6); }); });
  const items = toJourneyItems(result);
  assert.equal(items.some(x => x.funcionario_id === 'a' && vac(x.data)), false);
  assert.ok(items.every(x => ['trabalho', 'folga', 'feriado'].includes(x.situacao)));
}));

test('letras: D = DSR e F = Férias no site e nas planilhas', () => {
  assert.deepEqual([LABELS.T, LABELS.F, LABELS.V], ['T', 'D', 'F']);
  const app = read('js/app.js'), gen = read('js/generator-page.js'), ex = read('js/extracoes.js');
  assert.match(app, /SHEET_CODE=\{t:'T',exception:'T',bad:'T',f:'D',v:'F',h:'FE'/);
  assert.match(gen, /CELL = \{ T: 'T', HT: 'T◆', F: 'D', H: '◆', V: 'F' \}|CELL=\{T:'T',HT:'T◆',F:'D',H:'◆',V:'F'\}/);
  assert.match(ex, /D: \['DCFCE7', '166534'\], F: \['EDE9FE', '5B21B6'\]/);
  const html = read('index.html');
  for (const id of ['ovVacation', 'bVacation', 'vaEmp', 'vaStart', 'vaBack', 'vaSave', 'vaList']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(read('css/style.css'), /--vb: #ede9fe;/);
});

test('Excel: colunas da tabela sempre com nome e sem repetir', () => {
  assert.deepEqual(columnNames([{ header: 'Matrícula' }, { header: '' }, { header: 'DSR' }, { header: 'dsr' }, { header: 'Seg\n16/12' }, {}]),
    ['Matrícula', 'Coluna 2', 'DSR', 'dsr (2)', 'Seg 16/12', 'Coluna 6']);
  assert.match(read('js/extracoes.js'), /names\.forEach\(\(name, i\) => \{ ws\.getCell\(headerRow, i \+ 1\)\.value = name; \}\)/);
});

test('migração 026: tabela de férias, bloqueio no banco e RPCs com a mesma permissão da escala', () => {
  const sql = read('sql/026_ferias.sql'), rb = read('sql/026_rollback.sql');
  assert.match(sql, /create table public\.ferias/);
  assert.match(sql, /check \(retorno - inicio >= 20\)/);
  assert.doesNotMatch(sql, /máximo|> 60/);
  assert.match(sql, /before insert or update on public\.jornadas/);
  assert.match(sql, /new\.situacao in \('trabalho', 'folga'\)/);
  assert.match(sql, /public\.pode_gerir_funcionario\(v_func\.equipe, v_func\.gestor_id\)/);
  assert.match(sql, /delete from public\.jornadas j where j\.funcionario_id = p_funcionario/);
  assert.match(sql, /grant execute on function public\.salvar_ferias\(uuid, date, date\), public\.remover_ferias\(uuid\) to authenticated/);
  assert.match(sql, /set search_path = ''/);
  assert.match(rb, /drop table if exists public\.ferias/);
});
