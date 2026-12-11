import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cycleScheduleSheet, dsrSummarySheets, employeesSheet, cycleDays, cycleLabel, safeFileName, wrappedLines } from '../js/extracoes.js';

const date = (y, m, d) => new Date(y, m - 1, d);
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const cycle = { start: date(2026, 12, 16), end: date(2027, 1, 15) };
const ana = { id: 'a', name: 'Ana Souza', sex: 'F', matricula: '0123', role: 'Despachante', equipe: 'SETOR A', municipio: 'CIDADE E', gestor: 'GESTOR 1', ativo: true };
const beto = { id: 'b', name: 'Beto Lima', sex: 'M', matricula: '', role: 'Analista', equipe: 'SETOR A', municipio: '', gestor: '', ativo: false };
const headersOf = sheet => sheet.columns.map(c => c.header);
const assertShape = sheet => {
  assert.equal(new Set(headersOf(sheet)).size, sheet.columns.length, `${sheet.name}: cabeçalhos repetidos quebram a tabela do Excel`);
  for (const row of sheet.rows) assert.equal(row.length, sheet.columns.length, `${sheet.name}: linha com número de colunas diferente`);
  assert.ok(sheet.name.length <= 31, 'nome de aba do Excel tem até 31 caracteres');
};

test('ciclo de 16/12/2026 a 15/01/2027 tem 31 dias', () => {
  const days = cycleDays(cycle);
  assert.equal(days.length, 31);
  assert.equal(key(days[0]), '2026-12-16');
  assert.equal(key(days.at(-1)), '2027-01-15');
  assert.equal(cycleLabel(cycle), '16/12/2026 a 15/01/2027');
});

test('escala do ciclo: matrícula, funcionário, sexo, setor, gestor, ciclo, dias com código ou motivo do descanso e DSR do ciclo', () => {
  const codes = new Map([['a|2026-12-16', 'T'], ['a|2026-12-17', 'F'], ['a|2026-12-25', 'FE'], ['b|2026-12-20', '7º dia seguido'], ['b|2026-12-27', '2 domingos seguidos']]);
  const sheet = cycleScheduleSheet({
    cycle, employees: [ana, beto],
    codeAt: (e, d) => codes.get(`${e.id}|${key(d)}`) || '',
    dsrOf: e => e.id === 'a' ? { granted: 9, label: '9 no ciclo', missing: 0 } : { granted: 7, label: '9 no ciclo', missing: 2 }
  });
  assertShape(sheet);
  const h = headersOf(sheet);
  const first = 6;                          // primeira coluna de dia
  assert.deepEqual(h.slice(0, first), ['Matrícula', 'Funcionário', 'Sexo', 'Setor', 'Gestor', 'Ciclo']);
  assert.equal(h[first], 'Q 16/12');        // 16/12/2026 é quarta-cidadeB
  assert.equal(h[first + 30], 'S 15/01');   // 15/01/2027 é sexta-cidadeB
  assert.deepEqual(h.slice(-3), ['DSR ciclo', 'Mínimo DSR', 'Faltam']);
  const [a, b] = sheet.rows;
  assert.deepEqual(a.slice(0, first), ['0123', 'Ana Souza', 'F', 'SETOR A', 'GESTOR 1', '16/12/2026 a 15/01/2027']);
  assert.deepEqual(a.slice(first, first + 2), ['T', 'F']);
  assert.equal(a[first + 9], 'FE');
  assert.deepEqual(a.slice(-3), [9, '9 no ciclo', 0]);
  assert.deepEqual(b.slice(3, 5), ['SETOR A', '']);
  // Descanso obrigatório sai escrito, sem o símbolo ⛔.
  assert.equal(b[first + 4], '7º dia seguido');
  assert.equal(b[first + 11], '2 domingos seguidos');
  assert.ok(sheet.rows.flat().every(v => v !== '⛔'));
  assert.deepEqual(b.slice(-3), [7, '9 no ciclo', 2]);
  // Colunas de dia quebram o texto do motivo e pintam de vermelho o que não é T, F ou FE.
  const day = sheet.columns[first];
  assert.ok(day.wrap && day.otherTone && !day.tones['⛔']);
});

test('altura da linha acompanha o motivo escrito na célula do dia', () => {
  assert.equal(wrappedLines('T', 11), 1);
  assert.equal(wrappedLines('2 domingos seguidos', 11), 3);
  assert.equal(wrappedLines('7º dia seguido · 2 DSR na semana (5×2)', 11), 5);
});

test('resumo de DSR: uma linha por pessoa e abas com as datas de DSR e os feriados', () => {
  const entries = [{
    employee: ana, summary: { worked: 20, notWorked: 11, holidayOff: 2 },
    dsr: { granted: 9, label: '9 no ciclo', missing: 0, compliant: true, goalMissing: 1 },
    dsrDates: [date(2026, 12, 19), date(2026, 12, 20)],
    holidays: [{ date: date(2026, 12, 25), holiday: { nome: 'Natal' }, status: 'H', reasons: [{ short: '2 DSR na semana (5×2)' }] }]
  }];
  const [summary, dates, holidays] = dsrSummarySheets({ cycle, entries, motiveAt: (_e, d) => d.getDate() === 20 ? '7º dia seguido' : '' });
  [summary, dates, holidays].forEach(assertShape);
  assert.deepEqual(summary.rows[0], ['0123', 'Ana Souza', 'F', 'Despachante', 'SETOR A', 'CIDADE E', 'GESTOR 1', '16/12/2026 a 15/01/2027', 20, 11, 9, '9 no ciclo', 0, 2, 'Em dia', 1]);
  assert.equal(dates.rows.length, 2);
  assert.equal(dates.rows[0][4], 'DSR marcado');
  assert.equal(dates.rows[1][4], '7º dia seguido');
  // Datas vão como data do Excel (meia-noite UTC) para o fuso não trocar o dia.
  assert.equal(dates.rows[0][2].toISOString(), '2026-12-19T00:00:00.000Z');
  assert.deepEqual(holidays.rows[0].slice(3), ['Natal', 'Não trabalhou', '2 DSR na semana (5×2)']);
});

test('lista de funcionários com situação e sem campos vazios como undefined', () => {
  const sheet = employeesSheet([ana, beto]);
  assertShape(sheet);
  assert.deepEqual(sheet.rows[1], ['', 'Beto Lima', 'M', 'Analista', 'SETOR A', '', '', 'Desativado']);
});

test('colunas de jornada nas três extrações, depois do gestor', () => {
  const hours = { jornada: '08:00 → 08:24', almoco: '02:00', entrada: '08:00', inicioAlmoco: '12:00', fimAlmoco: '14:00', saida: '18:00 → 18:24', vigencia: 'Padrão → desde 04/01/2027' };
  const hoursOf = () => hours;
  const expected = ['Jornada', 'Almoço', 'Entrada', 'Início almoço', 'Término almoço', 'Saída', 'Vigência da jornada'];
  const values = Object.values(hours);
  const schedule = cycleScheduleSheet({ cycle, employees: [ana], codeAt: () => 'T', dsrOf: () => ({ granted: 9, label: '9 no ciclo', missing: 0 }), hoursOf });
  assertShape(schedule);
  assert.deepEqual(headersOf(schedule).slice(5, 13), [...expected, 'Ciclo']);
  assert.deepEqual(schedule.rows[0].slice(5, 12), values);
  assert.equal(headersOf(schedule)[13], 'Q 16/12');
  const [summary] = dsrSummarySheets({ cycle, motiveAt: () => '', hoursOf, entries: [{ employee: ana, summary: { worked: 1, notWorked: 0, holidayOff: 0 },
    dsr: { granted: 9, label: '9 no ciclo', missing: 0, compliant: true, goalMissing: 0 }, dsrDates: [], holidays: [] }] });
  assertShape(summary);
  assert.deepEqual(headersOf(summary).slice(7, 15), [...expected, 'Ciclo']);
  assert.deepEqual(summary.rows[0].slice(7, 14), values);
  const list = employeesSheet([ana, beto], hoursOf);
  assertShape(list);
  assert.deepEqual(headersOf(list).slice(7), [...expected, 'Situação']);
  assert.deepEqual(list.rows[1].slice(7), [...values, 'Desativado']);
});

test('nome do arquivo sem acentos nem caracteres inválidos', () => {
  assert.equal(safeFileName('resumo_dsr_2026-12-16_a_2027-01-15'), 'resumo_dsr_2026-12-16_a_2027-01-15');
  assert.equal(safeFileName('Funcionários / Março: ação'), 'Funcionarios_Marco_acao');
});

test('ExcelJS carregado com versão fixa e SRI; extrações só para perfis com acesso de gestão ou consulta ampla', () => {
  const source = readFileSync(new URL('../js/extracoes.js', import.meta.url), 'utf8');
  assert.match(source, /exceljs@4\.4\.0\/dist\/exceljs\.min\.js/);
  assert.match(source, /integrity: 'sha384-[A-Za-z0-9+/=]{64}'/);
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /const canExtract=\(\)=>\['administrador','gestor','gerente','diretoria','geral'\]\.includes\(role\)/);
});
