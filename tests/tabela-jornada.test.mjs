// Página de escalas: embaixo da escala, a tabela "Dias e jornada de horário" (no lugar da Análise individual), com os
// dias de trabalho, DSR, feriado (e férias, se houver) e a jornada de horário: carga, entrada, almoço e saída.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('resumo do período: dias (as mesmas letras da Tabela) e jornada de horário por funcionário', () => {
  const app = read('js/app.js'), html = read('index.html'), css = read('css/style.css');
  assert.match(html, /<section id="monthSummary" class="month-summary" aria-label="Dias e jornada de horário por funcionário"><\/section>/);
  assert.doesNotMatch(app, /Análise individual<\/span>/);
  assert.doesNotMatch(app, /Consultar datas de /);
  assert.match(app, /<span class="eyebrow">Resumo do período<\/span><h3>Dias e jornada de horário · /);
  // Contagem pelas mesmas letras da Tabela, nos dias do período exibido.
  assert.match(app, /const n=\{T:0,D:0,FE:0,F:0\};\r?\n\s+for\(const d of dates\)\{const code=SHEET_CODE\[info\(e,d\)\.c\.split\(' '\)\[0\]\];if\(code in n\)n\[code\]\+\+\}/);
  // Só a jornada atual (a última cadastrada), sem a anterior nem a vigência.
  assert.match(app, /const spans=hoursNow\(e\);/);
  assert.match(app, /const hoursNow=e=>\[horarioAtual\(S\.hours,e\.id\)\];/);
  assert.ok(!app.includes('<th scope="col">Vigência</th>'));
  for (const col of ['Funcionário', 'Dias de<br>trabalho', 'DSR', 'Feriado', 'Jornada', 'Entrada', 'Almoço', 'Saída'])
    assert.ok(app.includes(`<th scope="col">${col}</th>`), col);
  assert.match(app, /\(ferias\?'<th scope="col">Férias<\/th>':''\)/);
  assert.match(app, /const almoco=c=>c\.inicioAlmoco==='—'\?'—':c\.inicioAlmoco\+'–'\+c\.fimAlmoco;/);
  assert.match(css, /\.journey-summary-table td\.js-hours\.over \{ color: var\(--dg\); \}/);
});
