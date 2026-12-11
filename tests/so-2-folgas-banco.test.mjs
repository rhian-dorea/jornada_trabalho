// Migração 030: o banco cobra só 2 folgas por semana (sem o mínimo do ciclo do regime compensatório).
// O comportamento no banco está em tests/so_2_folgas_semana.sql (PostgreSQL de teste).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('migração 030: regime_dsr_em sempre semanal, config_escala sem compensatório, rollback, verificação e aviso do site', () => {
  const sql = read('sql/030_so_2_folgas_por_semana.sql'), rb = read('sql/030_rollback.sql');
  assert.match(sql, /create or replace function public\.regime_dsr_em\(p_funcionario uuid, p_data date\) returns text\r?\n\s+language sql stable security definer set search_path = '' as \$b\$ select 'semanal'::text \$b\$/);
  assert.match(sql, /revoke execute on function public\.regime_dsr_em\(uuid, date\) from public, anon, authenticated/);
  assert.match(sql, /set regras = regras \|\| '\{"regime_dsr":"semanal","meta_dez_2026":"off"\}'::jsonb\r?\n\s+where id = 1;/);
  assert.doesNotMatch(sql, /delete from|truncate|drop /i);   // não apaga dados
  // Rollback: volta a ler o registro do funcionário (027) e a config_escala.
  assert.match(rb, /from public\.regime_dsr_funcionario r\r?\n\s+where r\.funcionario_id = p_funcionario and r\.ciclo_inicio = public\.inicio_ciclo_dsr\(p_data\)\),\r?\n\s+public\.config_escala_valor\('regime_dsr'\), 'semanal'\)/);
  // Teste no banco: reproduz o erro do ciclo de 16/12/2026 a 15/01/2027 (8 dias livres, 9 pedidos no compensatório).
  const t = read('tests/so_2_folgas_semana.sql');
  assert.match(t, /values \('9600000f-0000-4000-8000-000000000001', date '2026-12-16', 'compensatorio'\)/);
  assert.match(t, /Falha: semanas com 2 DSR bloqueadas/);
  assert.match(t, /if sqlerrm not like '%precisa de 2 DSR%' then raise; end if;/);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /as "030_so_2_folgas_por_semana"[,;]/);
  assert.match(read('docs/CONFIGURACAO_SUPABASE.md'), /## Migração 030 — banco só com 2 folgas por semana/);
  assert.match(read('js/generator-page.js'), /rode no Supabase sql\/030_so_2_folgas_por_semana\.sql/);
});
