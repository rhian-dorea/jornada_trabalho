import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('login geral altera escalas no site como o administrador (022)', () => {
  const app = read('js/app.js'), generator = read('js/generator-page.js');
  assert.match(app, /const canLaunch=\(\)=>\['gestor','administrador','geral'\]\.includes\(role\)/);
  assert.match(app, /const fixesHistory=\(\)=>role==='administrador'\|\|role==='geral'/);
  assert.match(app, /async function setSt\(id,ds,v\)\{\s*if\(!canLaunch\(\)\)return;/);
  assert.match(app, /can=canLaunch\(\)&&\(e\.ativo\|\|c&&fixesHistory\(\)\)/);
  assert.match(generator, /const canEdit = \(\) => \['gestor', 'administrador', 'geral'\]\.includes\(ctx\.state\(\)\.role\)/);
  // Gerente e funcionário continuam sem alterar escalas.
  assert.doesNotMatch(app, /canLaunch=.*'gerente'/);
  assert.doesNotMatch(app, /canLaunch=.*'funcionario'/);
});

test('migração 022 libera o geral no banco sem mexer nos outros perfis', () => {
  const sql = read('sql/022_geral_altera_escalas.sql');
  assert.match(sql, /when 'gestor' then p_gestor is not null and p_gestor = public\.meu_gestor\(\)/);
  assert.match(sql, /when 'administrador' then public\.pode_ver_equipe\(p_equipe\)/);
  assert.match(sql, /when 'geral' then true/);
  assert.match(sql, /not in \('administrador','gestor','geral'\)/);
  assert.match(sql, /not in \('administrador','geral'\) or not v_exists/);
  const rollback = read('sql/022_rollback.sql');
  assert.doesNotMatch(rollback, /when 'geral'/);
});
