// Login da diretoria (034): só a página Escalas, só consulta e extração, sem o filtro de DSR.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('site: diretoria só vê Escalas, extrai planilhas e não vê o filtro de DSR nem os botões de alterar', () => {
  const app = read('js/app.js');
  assert.match(app, /const isDiretoria=\(\)=>role==='diretoria';/);
  // Só a página Escalas.
  assert.match(app, /if\(isDiretoria\(\)\)page='schedule';/);
  assert.match(app, /\$\('#bEmployees'\)\.hidden=\$\('#bHours'\)\.hidden=isDiretoria\(\);showPage\(page\);/);
  assert.match(app, /\$\('#bEmployees'\)\.hidden=\$\('#bHours'\)\.hidden=isDiretoria\(\);if\(isDiretoria\(\)&&page!=='schedule'\)showPage\('schedule'\);/);
  // Sem filtro de DSR.
  assert.match(app, /\$\('#dsrFilter'\)\.hidden=isDiretoria\(\);if\(isDiretoria\(\)\)\{dsrFilter='all';return\}/);
  // Extrai e filtra por gestores; não lança, não gera, não fixa dias, não cadastra.
  assert.match(app, /const canExtract=\(\)=>\['administrador','gestor','gerente','diretoria','geral'\]\.includes\(role\);/);
  assert.match(app, /const canFilterManagers=\(\)=>\(role==='gerente'\|\|role==='diretoria'\|\|role==='geral'\)&&Boolean\(S\.managers\);/);
  for (const fn of ['canLaunch', 'canGenerate']) {
    const list = app.match(new RegExp(`const ${fn}=\\(\\)=>(\\[[^\\]]*\\])\\.includes\\(role\\)`))[1];
    assert.ok(!list.includes('diretoria'), fn);
  }
  assert.match(app, /const canManageEmployees=\(\)=>role==='geral';/);
  assert.match(read('js/escala-fixa.js'), /export const canFixDays = role => \['geral', 'administrador', 'gestor'\]\.includes\(role\);/);
});

test('banco (034): perfil diretoria lê como o gerente; rollback, script de login, verificação e documentação', () => {
  const sql = read('sql/034_login_diretoria.sql'), rb = read('sql/034_rollback.sql');
  assert.match(sql, /check \(perfil in \('administrador','gestor','visualizacao','funcionario','geral','gerente','diretoria'\)\)/);
  assert.match(sql, /when 'gerente' then true\r?\n\s+when 'diretoria' then true/);
  assert.equal((sql.match(/p\.perfil in \('geral','gestor','gerente','diretoria'\)/g) || []).length, 2);
  assert.match(rb, /Há login com perfil diretoria\. Troque o perfil desses logins antes de desfazer a 034\./);
  assert.match(rb, /check \(perfil in \('administrador','gestor','visualizacao','funcionario','geral','gerente'\)\)/);
  assert.doesNotMatch(rb.slice(rb.indexOf('alter table')), /'diretoria'/);
  const adm = read('sql/admin/criar_login_diretoria.sql');
  // Sem a 034, o script para com um aviso claro (antes dava erro de restrição de perfis).
  assert.match(adm, /Rode antes a migração sql\/034_login_diretoria\.sql \(ela cria o perfil diretoria\)\./);
  assert.match(adm, /ATENÇÃO \(repositório público\)/);
  assert.match(adm, /select id, nome, 'diretoria', true from alvo\r?\non conflict \(id\) do update set perfil = 'diretoria', ativo = true;/);
  assert.match(adm, /lower\(btrim\('pessoa@empresa\.com\.br'\)\)/);
  const t = read('tests/login_diretoria.sql');
  for (const m of ['Falha: diretoria lançou escala', 'Falha: diretoria publicou escala', 'Falha: diretoria cadastrou funcionário', 'Falha: diretoria gravou direto em jornadas'])
    assert.ok(t.includes(m), m);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /as "034_login_diretoria";/);
  assert.match(read('docs/LOGINS_E_GRUPOS.md'), /## Login da diretoria/);
  assert.match(read('docs/CONFIGURACAO_SUPABASE.md'), /## Migração 034 — login da diretoria/);
});
