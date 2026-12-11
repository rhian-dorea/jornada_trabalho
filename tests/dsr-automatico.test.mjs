// Tabela: o dia sem lançamento em que a regra obriga o descanso aparece como D (DSR automático), não mais com ⛔.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('descanso obrigatório sem lançamento: D automático na tela, na legenda e na planilha', () => {
  const app = read('js/app.js'), html = read('index.html'), css = read('css/style.css');
  assert.match(app, /if\(blocked\.length\)return\{c:'f auto',t:'D · DSR automático',detail:'Descanso obrigatório: '\+blocked\.map\(r=>r\.short\)\.join\(' · '\)\+' · ainda sem lançamento'\};/);
  assert.match(app, /const SHEET_CODE=\{t:'T',exception:'T',bad:'T',f:'D',v:'F',h:'FE',z:''\};/);
  assert.match(app, /const extractCode=\(e,d\)=>SHEET_CODE\[info\(e,d\)\.c\.split\(' '\)\[0\]\]\?\?'';/);
  assert.match(app, /<b class="auto">D<\/b> DSR automático/);
  assert.doesNotMatch(app, /<b class="x">⛔<\/b> Descanso obrigatório/);
  assert.ok(html.includes('<span class="lg-off lg-auto">D · DSR automático</span>'));
  assert.ok(!html.includes('lg-blocked'));
  assert.match(css, /td\.f\.auto \{ outline: 1\.5px dashed var\(--d-tx\); outline-offset: -3px; \}/);
});
