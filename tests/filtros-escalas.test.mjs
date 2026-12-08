import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');

test('Escalas: barra com período e ações em cima e filtros embaixo, incluindo função e cidade', () => {
  const bar = html.slice(html.indexOf('<div class="period-bar">'), html.indexOf('<div class="period-bar">') + 20000);
  const top = bar.slice(0, bar.indexOf('<div class="schedule-filters"')), filters = bar.slice(bar.indexOf('<div class="schedule-filters"'));
  for (const id of ['pv', 'nx', 'td', 'bFixed', 'bClear', 'extractMenu']) assert.match(top, new RegExp(`id="${id}"`), id + ' na linha de cima');
  for (const id of ['empFilterText', 'empFilter', 'roleFilter', 'cityFilter', 'managerFilter', 'dsrFilter', 'clearFilters']) assert.match(filters, new RegExp(`id="${id}"`), id + ' na linha dos filtros');
});

test('Escalas: função e cidade (município do cadastro) entram no filtro, na lista de funcionários e no Limpar filtros', () => {
  assert.match(app, /roleFilter\.has\(e\.role\|\|''\)/);
  assert.match(app, /cityFilter\.has\(e\.municipio\|\|''\)/);
  assert.match(app, /const filteredEmps=\(\)=>\{\r?\n  let list=byScope\(\);/);
  assert.match(app, /const pool=byScope\(\)/);
  assert.match(app, /\$\('#clearFilters'\)\.onclick=\(\)=>\{nameFilter\.clear\(\);roleFilter\.clear\(\);cityFilter\.clear\(\);/);
  assert.match(app, /parts\.push\('Cidades: '/);
});
