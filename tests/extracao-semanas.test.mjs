// Extração da escala do ciclo com as mesmas datas da Tabela da tela: semanas completas de segunda a domingo.
// Os dias fora do ciclo saem em cinza e não entram no DSR do ciclo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cycleScheduleSheet, cycleWeekDays } from '../js/extracoes.js';

const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ana = { id: 'a', matricula: '0001', name: 'Ana Teste', sex: 'F', equipe: 'SETOR A', gestor: 'GESTOR 1' };

test('semanas completas: 16/12 a 15/01 → 14/12 a 17/01; 16/01 a 15/02 → 11/01 a 21/02', () => {
  const dez = cycleWeekDays({ start: new Date(2026, 11, 16), end: new Date(2027, 0, 15) });
  assert.equal(dez.length, 35);
  assert.deepEqual([key(dez[0]), key(dez.at(-1))], ['2026-12-14', '2027-01-17']);
  const jan = cycleWeekDays({ start: new Date(2027, 0, 16), end: new Date(2027, 1, 15) });
  assert.equal(jan.length, 42);
  assert.deepEqual([key(jan[0]), key(jan.at(-1))], ['2027-01-11', '2027-02-21']);
  // Ciclo que já começa na segunda e termina no domingo não ganha dias a mais.
  assert.equal(cycleWeekDays({ start: new Date(2027, 0, 4), end: new Date(2027, 0, 17) }).length, 14);
});

test('escala do ciclo com fullWeeks: colunas de segunda a domingo; fora do ciclo marcadas (cinza)', () => {
  const cycle = { start: new Date(2027, 0, 16), end: new Date(2027, 1, 15) };
  const sheet = cycleScheduleSheet({ cycle, employees: [ana], codeAt: (e, d) => key(d) === '2027-01-11' ? 'T' : '', dsrOf: () => ({ granted: 9, label: '9 no ciclo', missing: 0 }), fullWeeks: true });
  const days = sheet.columns.filter(c => /^[A-Z] \d\d\/\d\d$/.test(c.header));
  assert.equal(days.length, 42);
  assert.equal(days[0].header, 'S 11/01');
  assert.equal(days.at(-1).header, 'D 21/02');
  assert.deepEqual(days.filter(c => c.muted).map(c => c.header), ['S 11/01', 'T 12/01', 'Q 13/01', 'Q 14/01', 'S 15/01', 'T 16/02', 'Q 17/02', 'Q 18/02', 'S 19/02', 'S 20/02', 'D 21/02']);
  assert.equal(sheet.rows[0][sheet.columns.indexOf(days[0])], 'T');
  // Sem a opção, continua só o ciclo.
  const only = cycleScheduleSheet({ cycle, employees: [ana], codeAt: () => '', dsrOf: () => ({ granted: 0, label: '', missing: 0 }) });
  assert.equal(only.columns.filter(c => /^[A-Z] \d\d\/\d\d$/.test(c.header)).length, 31);
});

test('app: extração da escala usa fullWeeks e explica as colunas em cinza; Excel pinta o cabeçalho de fora do ciclo', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const ex = readFileSync(new URL('../js/extracoes.js', import.meta.url), 'utf8');
  assert.match(app, /hoursOf:hoursColumnsNow,fullWeeks:true\}\)/);
  assert.match(app, /Colunas em cinza = fora do ciclo, só completam a semana e não entram no DSR do ciclo\./);
  assert.match(ex, /if \(c\.muted\) \{ const cell = ws\.getCell\(headerRow, i \+ 1\); cell\.fill = fill\(MUTED_HEAD\[0\]\);/);
  assert.match(ex, /else if \(c\.muted\) \{ cell\.fill = fill\(MUTED\[0\]\);/);
});
