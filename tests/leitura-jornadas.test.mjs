// Migração 029: leitura dos lançamentos (jornadas) com a permissão conferida uma vez por consulta.
// O comportamento no banco está em tests/leitura_rapida_jornadas.sql (PostgreSQL de teste).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('migração 029: lista de funcionários visíveis por consulta, mesma regra, rollback e aviso de tempo esgotado no site', () => {
  const sql = read('sql/029_leitura_rapida_jornadas.sql'), rb = read('sql/029_rollback.sql');
  assert.match(sql, /raise exception 'Aplique a 025 antes da 029'/);
  assert.match(sql, /create or replace function public\.funcionarios_visiveis\(\) returns setof uuid\r?\nlanguage sql stable security definer set search_path=''/);
  // Mesma regra da tabela funcionarios, conferida por par (setor, gestor), com a barreira que agrupa antes de conferir.
  assert.match(sql, /from \(select distinct f\.equipe, f\.gestor_id from public\.funcionarios f offset 0\) k\r?\n\s+where public\.pode_ver_funcionario\(k\.equipe, k\.gestor_id\)/);
  assert.match(sql, /p\.equipe is not distinct from f\.equipe and p\.gestor_id is not distinct from f\.gestor_id/);
  assert.match(sql, /revoke execute on function public\.funcionarios_visiveis\(\) from public, anon;/);
  assert.match(sql, /using \(funcionario_id in \(select public\.funcionarios_visiveis\(\)\)\)/);
  assert.match(rb, /using \(exists\(select 1 from public\.funcionarios f where f\.id = funcionario_id\r?\n\s+and public\.pode_ver_funcionario\(f\.equipe, f\.gestor_id\)\)\)/);
  assert.match(rb, /drop function public\.funcionarios_visiveis\(\);/);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /"029_leitura_rapida_jornadas"/);
  assert.match(read('docs/CONFIGURACAO_SUPABASE.md'), /## Migração 029 — leitura mais rápida dos lançamentos/);
  // Site: mensagem clara quando o banco cancela a consulta por tempo.
  const app = read('js/app.js');
  assert.match(app, /error\.code==='57014'\|\|\/statement timeout\/i\.test/);
  assert.match(app, /aplique sql\/029_leitura_rapida_jornadas\.sql no Supabase/);
});
