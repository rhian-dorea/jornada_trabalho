// Filtros da página Escalas como no Excel: cada filtro mostra só as opções que existem com os outros filtros e
// "Selecionar todos" marca ou desmarca todas. Testa as funções de marcar copiadas do app (sem DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const pick = re => { const m = app.match(re); assert.ok(m, String(re)); return m[0]; };
const NONE = '\u0000nenhum';
// As funções reais do app, avaliadas aqui.
const toggleOption = new Function('NONE', pick(/function toggleOption\(set,value,checked,shown\)\{[\s\S]*?\n\}/) + '; return toggleOption;')(NONE);
const toggleAll = new Function('NONE', pick(/const toggleAll=\(set,checked\)=>\{[^\n]*\};/).replace('const toggleAll=', 'return ') )(NONE);

test('desmarcar uma opção partindo de "todos" deixa as outras mostradas marcadas', () => {
  const set = new Set();
  toggleOption(set, 'B', false, ['A', 'B', 'C']);
  assert.deepEqual([...set].sort(), ['A', 'C']);
  // Marcar de novo a que faltava volta a "todos" (sem filtro).
  toggleOption(set, 'B', true, ['A', 'B', 'C']);
  assert.equal(set.size, 0);
});

test('Selecionar todos: marcado = todos; desmarcado = nenhum; depois marca só os escolhidos', () => {
  const set = new Set(['A']);
  toggleAll(set, false);
  assert.deepEqual([...set], [NONE]);
  toggleOption(set, 'C', true, ['A', 'B', 'C']);
  assert.deepEqual([...set], ['C']);
  toggleOption(set, 'C', false, ['A', 'B', 'C']);
  assert.deepEqual([...set], [NONE]);
  toggleAll(set, true);
  assert.equal(set.size, 0);
});

test('cada filtro monta as opções com os outros filtros aplicados (gestor, função, cidade, funcionário, busca, DSR)', () => {
  for (const k of ['m', 'r', 'c', 'n', 'q', 'd']) assert.match(app, new RegExp(`\\n  ${k}:e=>`), k);
  assert.match(app, /const facetPool=skip=>ativos\(\)\.filter\(e=>Object\.entries\(FACETS\)\.every\(\(\[k,ok\]\)=>k===skip\|\|skip&&FACET_SETS\[k\]\?\.\(\)\.has\(NONE\)\|\|ok\(e\)\)\);/);
  assert.match(app, /const pool=facetPool\('m'\),counts=new Map\(\);/);
  assert.match(app, /const f=SCOPE_FILTERS\[kind\],set=f\.set\(\),base=facetPool\(f\.facet\),counts=new Map\(\);/);
  assert.match(app, /const pool=facetPool\('n'\)\.sort/);
  assert.match(app, /const filteredEmps=\(\)=>facetPool\('d'\);/);
  assert.match(app, /const viewEmps=\(\)=>facetPool\(null\);/);
  // O primeiro item de cada lista é "Selecionar todos".
  assert.match(app, /> Selecionar todos <small>/);
  assert.doesNotMatch(app, /data-mf="\*"'\+\(managerFilter\.size\?'':' checked'\)\+'> Todos/);
});
