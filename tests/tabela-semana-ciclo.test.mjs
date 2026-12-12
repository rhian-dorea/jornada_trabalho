// Visão Tabela: mostra as semanas completas (segunda a domingo) que o ciclo toca, porque a regra de 2 DSR conta por
// semana. Os dias do ciclo (ex.: 16 a 15) têm cor nas datas; as contas continuam só no ciclo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');

test('Tabela vai da segunda antes do início ao domingo depois do fim do ciclo', () => {
  assert.match(app, /const cycle=cycleStartingIn\(D\),s0=add\(cycle\.start,-mondayOffset\(cycle\.start\)\),last=add\(cycle\.end,6-mondayOffset\(cycle\.end\)\);/);
  // Ex.: ciclo 16/12/2026 (quarta) a 15/01/2027 (sexta) → 14/12 (segunda) a 17/01 (domingo).
  const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const mondayOffset = d => (d.getDay() + 6) % 7;
  const start = new Date(2026, 11, 16), end = new Date(2027, 0, 15);
  assert.deepEqual([add(start, -mondayOffset(start)), add(end, 6 - mondayOffset(end))].map(d => d.toDateString()),
    [new Date(2026, 11, 14).toDateString(), new Date(2027, 0, 17).toDateString()]);
});

test('dias do ciclo com cor nas datas; os de fora esmaecidos; DSR da linha só no ciclo', () => {
  assert.match(app, /const colCss=d=>\(inCycle\(d\)\?' in-cycle':' out-cycle'\)/);
  assert.match(app, /class="cyc-key"><i><\/i> dias do ciclo/);
  assert.match(app, /an=cycleAnalysis\(e,cycle\)/);
  assert.match(css, /\.cycle-sheet th\.day-col\.in-cycle, \[data-theme="dark"\] \.cycle-sheet th\.day-col\.in-cycle \{ background-color: var\(--cyc-bg\); box-shadow: inset 0 -4px 0 var\(--cyc-a\);/);
  assert.match(css, /\.cycle-sheet \.out-cycle \{ opacity: \.55; \}/);
});
