import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('login geral altera escalas no site como o administrador (022)', () => {
  const app = read('js/app.js'), generator = read('js/generator-page.js');
  assert.match(app, /const canLaunch=\(\)=>\['gestor','administrador','geral'\]\.includes\(role\)/);
  assert.match(app, /const fixesHistory=\(\)=>role==='administrador'\|\|role==='geral'/);
  assert.match(app, /async function setSt\(id,ds,v\)\{\s*if\(!canLaunch\(\)\)return;/);
  assert.match(app, /can=canLaunch\(\)&&c!=='V'&&\(e\.ativo\|\|c&&fixesHistory\(\)\)/);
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

test('dias fixos (página Escalas): sobrescreve com confirmação e só para quem lança escala', () => {
  const app = read('js/app.js'), fixed = read('js/escala-fixa.js'), html = read('index.html');
  assert.match(fixed, /export const canFixDays = role => \['geral', 'administrador', 'gestor'\]\.includes\(role\)/);
  assert.match(fixed, /projetarPadrao\(\{[^}]*sobrescrever: true \}\)/);
  assert.match(fixed, /saveScheduleBatch\(chunks\[i\], true\)/);
  assert.match(fixed, /if \(!confirm\(/);
  assert.match(app, /\$\('#bFixed'\)\.hidden=\$\('#bClear'\)\.hidden=!canFixDays\(role\)\|\|!S\.schedule\?\.installed/);
  assert.match(html, /id="bFixed"[^>]* hidden/);
  assert.match(html, /id="bClear"[^>]* hidden/);
  // Limpar: só remove (situação vazia), com confirmação, sobrescrevendo.
  assert.match(fixed, /async function applyClear\(\)[\s\S]*if \(!confirm\('Apagar '[\s\S]*saveScheduleBatch\(chunks\[i\], true\)/);
});

test('página Escalas: clique na célula troca T → D → vazio sem abrir janela e avisa quando não dá', () => {
  const app = read('js/app.js'), html = read('index.html');
  assert.match(app, /const CELL_CYCLE=\['T','F',''\]/);
  // Quem lança escala troca direto na célula; os demais continuam só consultando o dia.
  assert.match(app, /if\(c\)\{if\(canLaunch\(\)\)cycleCell\(c\.dataset\.e,c\.dataset\.d\);else openDay\(c\.dataset\.d,c\.dataset\.e\)\}/);
  // As mesmas regras da janela valem no clique: férias, descanso obrigatório, DSR e trabalho bloqueado.
  assert.match(app, /function launchBlock\(e,date,v\)\{/);
  assert.match(app, /async function cycleCell\(id,ds\)\{[\s\S]*launchBlock\(e,date,v\)[\s\S]*skipped\.push\('Não dá para lançar '/);
  assert.match(app, /const date=fromKey\(ds\),blocked=launchBlock\(e,date,v\);\s*if\(blocked\)\{toast\(blocked\);return\}/);
  // Sem confirm() no clique; desativado só corrige lançamento existente (administrador e geral).
  assert.doesNotMatch(app.match(/async function cycleCell[\s\S]*?\n\}/)[0], /confirm\(/);
  assert.match(app, /if\(!e\.ativo&&!\(current&&fixesHistory\(\)\)\)/);
  assert.match(html, /id="cycleHint" hidden>Clique na célula para trocar: T → D → vazio</);
});
