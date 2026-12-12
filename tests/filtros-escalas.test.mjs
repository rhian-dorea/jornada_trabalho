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
  assert.match(app, /const filteredEmps=\(\)=>facetPool\('d'\);/);
  assert.match(app, /const pool=facetPool\('n'\)/);
  assert.match(app, /\$\('#clearFilters'\)\.onclick=\(\)=>\{nameFilter\.clear\(\);roleFilter\.clear\(\);cityFilter\.clear\(\);/);
  assert.match(app, /parts\.push\('Cidades: '/);
});

test('Escalas: funcionário desativado some de tudo (mesmo com lançamentos) e só volta ao ser reativado', () => {
  // A base da página (filtros, calendário, tabela, semana, dia, análise, férias e extrações) só tem ativos.
  assert.match(app, /const ativos=\(\)=>S\.emps\.filter\(e=>e\.ativo\);/);
  assert.match(app, /m:e=>!canFilterManagers\(\)\|\|!managerFilter\.size\|\|managerFilter\.has\(e\.gestor_id\|\|''\),/);
  assert.match(app, /const facetPool=skip=>ativos\(\)\.filter\(/);
  assert.match(app, /const visibleOn=\(\)=>viewEmps\(\);/);
  // Nenhuma lista da escala traz de volta quem está desativado por ter lançamento no período.
  assert.doesNotMatch(app, /e\.ativo\|\|(st\(|dates\.|days\.|Array\.|nameFilter)/);
  // Seleção de funcionário desativado sai do filtro; a tela Funcionários continua com o filtro "Desativados" para reativar.
  assert.match(app, /if\(id!==NONE&&!S\.byId\?\.get\(id\)\?\.ativo\)nameFilter\.delete\(id\)/);
  assert.match(html, /<option value="active">Ativos<\/option><option value="all">Todos<\/option><option value="inactive">Desativados<\/option>/);
  assert.match(app, /<strong>Nenhum funcionário ativo<\/strong>/);
});

test('Escalas: filtro de DSR define o ciclo que usa no título (sem ReferenceError ao abrir a escala)', () => {
  const body = app.slice(app.indexOf('function renderDsrFilter(){'), app.indexOf('$(\'#dsrFilter\').addEventListener'));
  assert.match(body, /const cycle=extractCycle\(\)/);
  assert.match(body, /select\.title='Situação do DSR em '\+cycleName\(cycle\)/);
});
