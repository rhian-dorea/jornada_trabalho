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
  assert.match(app, /class="cyc-key"><i><\/i> Dias do ciclo/);
  assert.match(app, /class="out-key"><i><\/i> Fora do ciclo/);
  assert.match(app, /an=cycleAnalysis\(e,cycle\)/);
  assert.match(css, /\.cycle-sheet thead tr\.day-row th\.day-col \{ top: calc\(var\(--sticky-top, 0px\) \+ var\(--sheet-week, 24px\)\);[^}]*box-shadow: inset 0 -3px 0 var\(--cyc-a\); \}/);
  assert.match(css, /\.cycle-sheet thead tr\.day-row th\.day-col\.out-cycle \{ opacity: 1; background-image: repeating-linear-gradient/);
  assert.match(css, /\.cycle-sheet \.out-cycle \{ opacity: \.5; \}/);
});

test('Tabela empresarial: faixa "Semana N" de segunda a domingo em cima das datas, presa ao rolar', () => {
  assert.match(app, /const weeks=\[\];for\(let i=0;i<days\.length;i\+=7\)weeks\.push\(days\.slice\(i,i\+7\)\);/);
  assert.match(app, /<tr class="wk-row"><th class="nm" scope="col" rowspan="2">Colaborador/);
  assert.match(app, /'">Semana '\+\(i\+1\)\+'<small>'/);
  assert.match(app, /<\/th><\/tr><tr class="day-row">'/);
  assert.match(css, /\.cycle-sheet thead tr\.wk-row th\.wk-band \{[^}]*background: var\(--sh-band\);/);
  assert.match(css, /\.cycle-sheet \.wk-start \{ border-left: 2px solid var\(--sh-sep\); \}/);
  assert.equal(css.match(/--sh-band: #/g).length, 2);   // claro e escuro
});

test('Tabela: semanas, datas e "Trabalhando" congelados abaixo do menu ao rolar a página', () => {
  // A caixa da tabela não rola sozinha no computador (overflow: clip), então o cabeçalho prende na página. Sem limite
  // de altura: com overflow: clip, o max-height da regra geral cortava as linhas de baixo (diretoria, muitas pessoas).
  assert.match(css, /\.cycle-sheet-wrap \{ min-height: 320px; max-height: none; overflow: clip; \}/);
  assert.match(css, /\.cycle-sheet \{ --sticky-top: var\(--nav-h, 0px\); \}/);
  assert.match(css, /\.cycle-sheet thead tr\.wk-row th \{ top: var\(--sticky-top, 0px\);/);
  assert.match(css, /\.cycle-sheet tbody th \{ top: auto; \}/);
  // Celular: a tabela rola para o lado dentro da caixa; o cabeçalho prende no topo dela.
  assert.match(css, /\.cycle-sheet-wrap \{ max-height: calc\(100vh - 150px\); overflow: auto; \}\r?\n  \.cycle-sheet \{ --sticky-top: 0px; \}/);
  assert.match(app, /sheet\.style\.setProperty\('--nav-h',\(\$\('\.main-nav'\)\?\.offsetHeight\|\|0\)\+'px'\)/);
});
