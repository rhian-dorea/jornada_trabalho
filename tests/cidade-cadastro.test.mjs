// Cidade (município) no cadastro do funcionário: campo na tela Funcionários e migração 033. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const html = read('index.html'), app = read('js/app.js');

test('Funcionários: campo Cidade no formulário, com sugestões das cidades já cadastradas', () => {
  assert.match(html, /<label for="fCity">Cidade \(opcional\)<\/label><input id="fCity" maxlength="80" list="fCityList"[^>]*><datalist id="fCityList"><\/datalist>/);
  assert.match(html, /app\.js\?v=cidade/);
  // Editar preenche a cidade; limpar o formulário apaga.
  assert.match(app, /\$\('#fCity'\)\.value=e\.municipio\|\|'';fillCityList\(\);/);
  assert.match(app, /function resetForm\(\)\{editId=null;for\(const id of \['fN','fM','fCity',/);
  assert.match(app, /function fillCityList\(\)\{\$\('#fCityList'\)\.replaceChildren\(/);
  // A busca da lista também procura pela cidade.
  assert.match(app, /\[e\.name,e\.role,e\.equipe,e\.matricula,e\.municipio,e\.gestor\]/);
});

test('Funcionários: a cidade só vai ao banco quando muda; banco sem a 033 pede a migração', () => {
  assert.match(app, /if\(cidade\.length>80\)\{toast\('A cidade deve ter até 80 caracteres\.'\);return\}/);
  assert.match(app, /if\(cidade!==\(editId\?\(S\.emps\.find\(e=>e\.id===editId\)\?\.municipio\|\|''\)\.trim\(\):''\)\)payload\.p_municipio=cidade;/);
  assert.match(app, /error\.code==='PGRST202'&&\/salvar_funcionario\/\.test\(error\.message\|\|''\)\)return 'Para salvar a cidade, rode a migração sql\/033_municipio_no_cadastro\.sql/);
});

test('migração 033: salvar_funcionario com p_municipio opcional (sem ele, mantém a cidade) e rollback', () => {
  const sql = read('sql/033_municipio_no_cadastro.sql'), rb = read('sql/033_rollback.sql');
  assert.match(sql, /Aplique a migração 025 \(sql\/025_gestores_compartilhados\.sql\) antes da 033/);
  assert.match(sql, /drop function if exists public\.salvar_funcionario\(uuid,text,text,text,text,text,boolean,timestamptz\);/);
  assert.match(sql, /p_versao timestamptz default null,p_municipio text default null/);
  assert.match(sql, /municipio=case when v_define_municipio then v_municipio else municipio end/);
  assert.match(sql, /when 'gestor' then public\.acessa_gestor\(f\.gestor_id\)/);
  assert.match(sql, /revoke execute on function public\.salvar_funcionario\(uuid,text,text,text,text,text,boolean,timestamptz,text\) from public, anon;/);
  assert.match(sql, /grant execute on function public\.salvar_funcionario\(uuid,text,text,text,text,text,boolean,timestamptz,text\) to authenticated;/);
  assert.match(rb, /drop function if exists public\.salvar_funcionario\(uuid,text,text,text,text,text,boolean,timestamptz,text\);/);
  assert.doesNotMatch(rb.slice(rb.indexOf('create or replace')), /municipio/);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /as "033_municipio_no_cadastro"/);
});
