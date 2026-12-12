// Visão Tabela: sem a coluna Jornada e com a linha "Trabalhando" (quantos dos funcionários mostrados, com os filtros,
// têm Trabalho lançado em cada dia), presa abaixo das datas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('tabela: sem coluna Jornada e com a linha Trabalhando por dia, contando só os funcionários filtrados', () => {
  const app = read('js/app.js'), css = read('css/style.css');
  assert.doesNotMatch(app, /function journeyCell/);
  assert.doesNotMatch(app, /class="jr-col" title="Jornada diária/);
  assert.match(app, /<th scope="col" class="sx-col" rowspan="2">Sexo<\/th>'/);
  // tEmps = viewEmps(): os mesmos funcionários das linhas da tabela (filtros aplicados).
  assert.match(app, /const tEmps=viewEmps\(\);/);
  assert.match(app, /<tr class="count-row"><th scope="row" class="nm"[^>]*>Trabalhando<\/th><td class="sx-col"><\/td>'/);
  assert.match(app, /days\.map\(d=>\{const n=tEmps\.filter\(e=>W\(e\.id,d\)\)\.length,/);
  assert.match(app, /colspan="'\+\(days\.length\+3\)\+'"/);
  assert.match(app, /sheet\.style\.setProperty\('--sheet-head',band\.offsetHeight\+head\.offsetHeight\+'px'\)/);
  assert.match(css, /\.cycle-sheet thead tr\.count-row > \* \{ position: sticky; top: calc\(var\(--sticky-top, 0px\) \+ var\(--sheet-head, 40px\)\);/);
});
