// Semana da empresa: de segunda a domingo, em todas as contagens (regra de 2 folgas por semana, Portaria MTE
// 2.041/2026, art. 4º, § 1º) e em todas as grades.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weekDates, weekRequirement } from '../js/schedule-policy.js?v=ciclo-mes';
import { buildPeriodDays } from '../js/scheduler.js?v=visao-mensal';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dm = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

test('semana de segunda a domingo: regra de DSR, gerador e grades', () => {
  // Domingo 20/12/2026 fecha a semana de 14 a 20/12; segunda 21/12 abre a seguinte.
  assert.deepEqual(weekDates(new Date(2026, 11, 20)).map(dm), ['14/12', '15/12', '16/12', '17/12', '18/12', '19/12', '20/12']);
  assert.deepEqual(weekDates(new Date(2026, 11, 21)).map(dm)[0], '21/12');
  const w = weekRequirement(new Date(2026, 11, 13));
  assert.equal(dm(w.start), '07/12');   // domingo 13/12 é o fim da semana de 07 a 13/12 (regra antiga)
  assert.equal(w.required, 0);
  assert.equal(weekRequirement(new Date(2026, 11, 20)).required, 2);
  // Gerador: a grade começa na segunda e cada bloco de 7 dias vai de segunda (dow 0) a domingo (dow 6).
  const days = buildPeriodDays(new Date(2026, 11, 13), new Date(2027, 0, 15));
  assert.equal(days[0].date.getDay(), 1);
  assert.ok(days.every((d, i) => d.dow === i % 7));
  // Dias fixos → ciclo inteiro: cada linha da grade vai de segunda a domingo e avisa a semana sem 2 DSR.
  const fixa = read('js/escala-fixa.js');
  assert.match(fixa, /const monday = d => new Date\(d\.getFullYear\(\), d\.getMonth\(\), d\.getDate\(\) - \(d\.getDay\(\) \+ 6\) % 7\);/);
  assert.match(fixa, /const COLS = \[0, 1, 2, 3, 4, 5, 6\];/);
  assert.match(fixa, /for \(let w = monday\(c\.start\); w <= c\.end; w = addDays\(w, 7\)\) weeks\.push\(w\);/);
  assert.match(fixa, /const faltaFolga = inside\.length === 7 && w >= CHANGE_DATE && inside\.length - n < 2;/);
  assert.doesNotMatch(fixa, /domingo a sábado|d\.getDate\(\) - d\.getDay\(\)/);
  assert.match(read('js/app.js'), /escala-fixa\.js\?v=semana-segunda/);
  // Calendário mensal começa na segunda; Tabela marca a semana nova na segunda.
  const app = read('js/app.js');
  assert.match(app, /\[1,2,3,4,5,6,0\]\.map\(i=>'<div class="h">'\+WD\[i\]/);
  assert.match(app, /d\.getDay\(\)===1&&\+d!==\+days\[0\]\?' wk-start'/);
});
