import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('migração 025: gestor vê e altera também a equipe do gestor compartilhado', () => {
  const sql = read('sql/025_gestores_compartilhados.sql');
  assert.match(sql, /create table public\.gestores_compartilhados/);
  assert.match(sql, /id uuid primary key default gen_random_uuid\(\)/);          // a auditoria exige id
  assert.match(sql, /unique \(gestor_id, ve_gestor_id\)/);
  assert.match(sql, /revoke all on public\.gestores_compartilhados from public, anon, authenticated/);
  // Ver, gerir e editar cadastro passam pela mesma função; só gestor ativo compartilhado conta.
  assert.match(sql, /create function public\.acessa_gestor\(p_gestor uuid\)/);
  assert.match(sql, /join public\.gestores g on g\.id = c\.ve_gestor_id and g\.ativo/);
  assert.equal((sql.match(/when 'gestor' then public\.acessa_gestor\(p_gestor\)/g) || []).length, 2);
  assert.match(sql, /\$q\$when 'gestor' then f\.gestor_id = v_gestor\$q\$/);
  assert.match(sql, /\$q\$when 'gestor' then public\.acessa_gestor\(f\.gestor_id\)\$q\$/);
  // Os outros perfis não mudam (mesmo texto da 022).
  assert.match(sql, /when 'administrador' then public\.pode_ver_equipe\(p_equipe\)\s+when 'geral' then true\s+else false/);
  const rollback = read('sql/025_rollback.sql');
  assert.match(rollback, /drop table public\.gestores_compartilhados/);
  assert.doesNotMatch(rollback.replace(/\$q\$when 'gestor' then public\.acessa_gestor\(f\.gestor_id\)\$q\$/, ''), /acessa_gestor\(p_gestor\)|acessa_gestor\(f/);
  const admin = read('sql/admin/compartilhar_gestores.sql');
  assert.match(admin, /select a\.id, b\.id from grupo a cross join grupo b where a\.id <> b\.id/);
  assert.match(admin, /on conflict \(gestor_id, ve_gestor_id\) do nothing/);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /"025_gestores_compartilhados"/);
});
