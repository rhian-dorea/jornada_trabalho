// Migração 032: o banco conta as 2 folgas da semana de 14 a 20/12/2026 inteira, como o site (antes, só de 16/12).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('032: semana inteira de segunda a domingo a partir de 14/12; o resto da função igual à 028', () => {
  const sql = read('sql/032_semana_desde_14_12.sql'), rb = read('sql/032_rollback.sql'), base = read('sql/028_ciclo_mes_calendario.sql');
  assert.match(sql, /if v_semana >= date '2026-12-14' then\r?\n\s+v_inicio := v_semana;/);
  assert.doesNotMatch(sql, /greatest\(v_semana, date '2026-12-16'\)/);
  assert.match(sql, /if v_janela \+ 6 >= date '2026-12-14' and/);
  assert.match(sql, /revoke execute on function public\.validar_dsr_mensal_trigger\(\) from public, anon, authenticated;/);
  // O rollback volta exatamente a função da 028.
  const fn = s => s.replace(/\r\n/g, '\n').match(/create or replace function public\.validar_dsr_mensal_trigger\(\)[\s\S]*?end \$\$;/)[0];
  assert.equal(fn(rb), fn(base));
  // Fora as duas datas e o comentário, a 032 é a função da 028.
  const semDatas = s => fn(s).replace(/  -- A\. Regra[\s\S]*?v_fim := v_semana \+ 6;/, '').replace(/2026-12-1[46]/g, 'D');
  assert.equal(semDatas(sql), semDatas(base));
  const t = read('tests/semana_desde_14_12.sql');
  assert.match(t, /Falha: folga em 14\/12 não contou na semana de 14 a 20\/12/);
  assert.match(t, /semana de 14\/12\/26 a 20\/12\/26 precisa de 2 DSR/);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /as "032_semana_desde_14_12"[,;]/);
  assert.match(read('docs/CONFIGURACAO_SUPABASE.md'), /## Migração 032 — semana de 14 a 20\/12 inteira no banco/);
  assert.match(read('js/app.js'), /aplique sql\/032_semana_desde_14_12\.sql no Supabase \(SQL Editor\) e publique de novo/);
});
