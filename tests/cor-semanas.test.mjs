// Semanas alternadas nas tabelas (Tabela da página de escalas e prévia do Gerar escala).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('tabelas: semana sim, semana não com um tom a mais e linha na segunda-feira', () => {
  const app = read('js/app.js'), page = read('js/generator-page.js'), css = read('css/style.css'), html = read('index.html');
  // Tabela: semana contada de segunda a domingo; a 1ª semana da tabela fica sem tom.
  assert.match(app, /const semanaDe=d=>Math\.floor\(\(Date\.UTC\(d\.getFullYear\(\),d\.getMonth\(\),d\.getDate\(\)\)\/864e5\+3\)\/7\),sem0=semanaDe\(days\[0\]\);/);
  assert.match(app, /const wkCss=d=>\(\(semanaDe\(d\)-sem0\)%2\?' wk-b':''\)\+\(d\.getDay\(\)===1&&\+d!==\+days\[0\]\?' wk-start':''\);/);
  assert.match(app, /\+\(\+d===\+cycle\.end\?' cyc-last':''\)\+wkCss\(d\);/);
  // 1970-01-05 (segunda) começa uma semana nova; 1970-01-04 (domingo) ainda é da anterior.
  const semanaDe = d => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5 + 3) / 7);
  assert.equal(semanaDe(new Date(2026, 11, 13)) + 1, semanaDe(new Date(2026, 11, 14)));      // dom 13/12 → seg 14/12
  assert.equal(semanaDe(new Date(2026, 11, 14)), semanaDe(new Date(2026, 11, 20)));          // seg a dom, mesma semana
  // Prévia do Gerar escala: cabeçalho, linhas de contagem e células dos funcionários.
  assert.match(page, /const semanaCss = i => \(\(Math\.floor\(i \/ 7\) - Math\.floor\(primeiro \/ 7\)\) % 2 \? ' wk-b' : ''\) \+ \(days\[i\]\.dow === 0 && i > primeiro \? ' wk-start' : ''\);/);
  assert.equal(page.match(/semanaCss\(i\)/g).length, 4);
  // CSS: véu de cor por cima da cor do dia (claro e escuro) e linha na segunda.
  assert.equal(css.match(/--wk-tint: rgba\(/g).length, 2);
  assert.match(css, /\.cycle-sheet th\.day-col\.wk-b, \.cycle-sheet td\.c\.wk-b \{ background-image: linear-gradient\(var\(--wk-tint\), var\(--wk-tint\)\); \}/);
  assert.match(css, /\.gen-grid th\.wk-b, \.gen-grid td\.wk-b, \.gen-grid thead tr\.cov td\.wk-b \{ background-image/);
  assert.match(css, /\.gen-grid th\.wk-start, \.gen-grid td\.wk-start \{ border-left: 2px solid var\(--wk-line\); \}/);
  // O aviso de 6 dias (imagem de fundo) vem depois e fica por cima do tom da semana.
  assert.ok(css.indexOf('.gen-grid td.v-seis {') > css.indexOf('.gen-grid th.wk-b'));
  assert.match(html, /style\.css\?v=[\w-]+/);
});
