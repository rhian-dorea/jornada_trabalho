// Filtro da página de escalas: quem tem semana (segunda a domingo) com DSR diferente de 2, menos de 2 ou mais de 2;
// e o primeiro ciclo da nova escala, de 14/12/2026 a 15/01/2027.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cycleFor, PRIMEIRO_CICLO, CHANGE_DATE } from '../js/schedule-policy.js?v=ciclo-14';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('primeiro ciclo: segunda 14/12/2026 a 15/01/2027; o anterior termina no domingo 13/12', () => {
  assert.equal(+PRIMEIRO_CICLO, +CHANGE_DATE);
  const k = d => d.toISOString().slice(0, 10);
  const c = cycleFor(new Date(2026, 11, 14, 12), 16);
  assert.deepEqual([c.start.getDate(), c.start.getMonth(), c.end.getDate(), c.end.getMonth()], [14, 11, 15, 0]);
  const antes = cycleFor(new Date(2026, 11, 13, 12), 16);
  assert.deepEqual([antes.start.getDate(), antes.start.getMonth(), antes.end.getDate(), antes.end.getMonth()], [16, 10, 13, 11]);
  assert.ok(k(c.start) > k(antes.end));
});

test('filtro de semana: opções no seletor de DSR, contagem dos D da Tabela, destaque na Tabela', () => {
  const html = read('index.html'), app = read('js/app.js'), css = read('css/style.css');
  for (const [value, label] of [['week-ne', 'Semana sem 2 DSR (menos ou mais)'], ['week-lt', 'Semana com menos de 2 DSR'], ['week-gt', 'Semana com mais de 2 DSR']])
    assert.ok(html.includes(`<option value="${value}" data-label="${label}">${label}</option>`), value);
  assert.match(app, /const WEEK_FILTERS=\{'week-ne':n=>n!==2,'week-lt':n=>n<2,'week-gt':n=>n>2\};/);
  assert.match(app, /dsr\.weeks\.filter\(w=>!w\.vacation\)/);
  assert.match(app, /if\(SHEET_CODE\[info\(e,d\)\.c\.split\(' '\)\[0\]\]==='D'\)n\+\+/);   // D lançado ou automático
  assert.match(app, /d:e=>dsrFilter==='all'\|\|\(WEEK_FILTERS\[dsrFilter\]\?weekDsr\(e\)\.some\(w=>WEEK_FILTERS\[dsrFilter\]\(w\.n\)\):dsrMissing\(e\)===\(dsrFilter==='pending'\)\)/);
  assert.match(app, /\(off\?' wk-off':''\)/);
  assert.match(app, /com '\+off\.n\+' DSR \(a regra é 2\)/);
  assert.match(css, /\.cycle-sheet td\.c\.wk-off \{ box-shadow: inset 0 0 0 2px var\(--dg\); \}/);
});

test('erro do banco com a conta do compensatório: o site manda aplicar a 030', () => {
  const app = read('js/app.js');
  assert.match(app, /if\(error\.code==='23514'&&\/regime compensatório\/\.test\(error\.message\|\|''\)\)return error\.message\+' Essa conta não vale mais \(a regra é 2 folgas por semana\), mas o banco ainda a usa: aplique sql\/030_so_2_folgas_por_semana\.sql no Supabase/);
  assert.ok(app.indexOf('regime compensatório/.test') < app.indexOf("if(error.code==='23514')return error.message;"));
});
