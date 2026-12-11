// Janela do dia (todos os funcionários): marcar vários e lançar Trabalho, DSR ou Limpar de uma vez.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('lançar em lote: caixas por pessoa, marcar todos e Trabalho/DSR/Limpar para os marcados', () => {
  const app = read('js/app.js'), html = read('index.html');
  assert.ok(html.includes('<div class="day-batch" id="dBatch" hidden><label class="db-all"><input type="checkbox" id="dPickAll"> Marcar todos os mostrados</label>'));
  for (const [v, label] of [['T', 'Trabalho para os marcados'], ['F', 'DSR para os marcados'], ['', 'Limpar os marcados']])
    assert.ok(html.includes(`data-batch="${v}" disabled>${label}</button>`), label);
  // Só para quem lança (gestor, administrador, geral) e na janela com todos do dia (não na de um funcionário).
  assert.match(app, /const batchMode=\(\)=>canLaunch\(\)&&!\$\('#dB'\)\.dataset\.employee;/);
  assert.match(app, /\$\('#dBatch'\)\.hidden=!batchMode\(\);/);
  // As mesmas regras do lançamento um a um; quem não pode fica de fora, com o motivo.
  assert.match(app, /if\(vacationOn\(e\.id,date\)\)return 'está de férias';/);
  assert.match(app, /if\(v==='T'\)return c==='T'\?'igual':check\(e,date\)\|\|'';/);
  assert.match(app, /return holidayOf\(e,date\)\?'':validateWeeklyDsrMax\(e,date,st\)\|\|'';/);
  // Um lote só no banco; se o banco recusar, grava um por um para salvar o que for possível.
  assert.match(app, /try\{await saveScheduleBatch\(items,true\);ok=items\.length\}/);
  assert.match(app, /for\(const it of items\)\{try\{await saveScheduleBatch\(\[it\],true\);ok\+\+\}catch\(error\)\{failed\.push/);
  assert.match(app, /situacao:v===''\?null:v==='T'\?'trabalho':holidayOf\(e,date\)\?'feriado':'folga'/);
  assert.match(app, /if\(newDay\)\{\$\('#dSearch'\)\.value='';\$\('#dFilter'\)\.value='all';dayPick\.clear\(\);/);
});
