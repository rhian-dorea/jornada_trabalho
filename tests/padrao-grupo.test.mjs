import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { novoPadrao, normalizarPadrao, redimensionar, alternarDia, escalonar, analisarPadrao, validarEscolha, ajustesDoPadrao,
  lerPadroes, salvarPadrao, excluirPadrao, GRUPO_LIMITES } from '../js/padrao-grupo.js?v=padrao-grupo';
import { buildPeriodDays, generateSchedule } from '../js/scheduler.js?v=regime-dsr';

const memoria = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const ana = { id: 'a', nome: 'Ana', sexo: 'F' }, bruno = { id: 'b', nome: 'Bruno', sexo: 'M' }, caio = { id: 'c', nome: 'Caio', sexo: 'M' };

test('padrão novo: 2 a 10 pessoas, 1 a 4 semanas, todos de segunda a sexta', () => {
  const p = novoPadrao(3, 2);
  assert.equal(p.pessoas, 3); assert.equal(p.semanas, 2);
  assert.deepEqual(p.dias, ['11111001111100', '11111001111100', '11111001111100']);
  assert.equal(novoPadrao(1, 9).pessoas, GRUPO_LIMITES.minPessoas);
  assert.equal(novoPadrao(99, 9).semanas, GRUPO_LIMITES.maxSemanas);
  assert.equal(novoPadrao(99).pessoas, GRUPO_LIMITES.maxPessoas);
});

test('mudar pessoas e semanas mantém o que já foi desenhado', () => {
  let p = alternarDia(novoPadrao(2, 1), 1, 6);           // Pessoa 2 trabalha domingo
  assert.equal(p.dias[1], '1111101');
  p = redimensionar(p, { pessoas: 3, semanas: 2 });
  assert.deepEqual(p.dias, ['11111001111100', '11111011111101', '11111001111100']);
  p = redimensionar(p, { pessoas: 2, semanas: 1 });
  assert.deepEqual(p.dias, ['1111100', '1111101']);
  assert.deepEqual(normalizarPadrao({ pessoas: 2, semanas: 1, dias: ['abc', '1x0'] }).dias, ['1111100', '1011111']);
});

test('escalonar desloca as folgas de cada pessoa e cobre a semana inteira', () => {
  const p = escalonar(novoPadrao(2, 1));
  assert.equal(p.dias[0], '1111100');
  assert.equal(p.dias[1], '1100111');                     // folga quarta e quinta, trabalha o fim de semana
  const a = analisarPadrao(p);
  assert.deepEqual(a.cobertura, [2, 2, 1, 1, 2, 1, 1]);
  assert.deepEqual(a.zeros, []);
  assert.deepEqual(a.erros, []);
  assert.deepEqual(a.domingos, [false, true]);            // 1 semana: trabalha todo domingo
});

test('conferência: 7 dias seguidos (também na virada do padrão), semana sem 2 folgas e dia sem ninguém', () => {
  let p = novoPadrao(2, 2);
  p = alternarDia(p, 0, 5); p = alternarDia(p, 0, 6);     // Pessoa 1 trabalha sáb e dom da semana 1: 12 seguidos
  const a = analisarPadrao(p);
  assert.match(a.erros.join(), /Pessoa 1: 12 dias seguidos/);
  assert.match(a.avisos.join(), /Pessoa 1, semana 1: 0 folgas/);
  assert.match(a.avisos.join(), /Dia sem ninguém do grupo trabalhando: Sáb \(sem\. 2\), Dom \(sem\. 2\)/);
  assert.deepEqual(analisarPadrao(novoPadrao(2), { semanal: false }).avisos, ['Dia sem ninguém do grupo trabalhando: Sáb, Dom.']);
  // Domingos alternados em 2 semanas não são "domingos seguidos".
  let alt = novoPadrao(2, 2); alt = alternarDia(alt, 0, 6);
  assert.deepEqual(analisarPadrao(alt).domingos, [false, false]);
});

test('escolha dos funcionários: quantidade do padrão, sem repetir e sem mulher em domingos seguidos', () => {
  const p = escalonar(novoPadrao(2, 1)), emps = [ana, bruno, caio];
  assert.match(validarEscolha(p, ['b'], emps).join(), /Pessoa 2/);
  assert.match(validarEscolha(p, ['b', 'b'], emps).join(), /repetido/);
  assert.match(validarEscolha(p, ['b', 'a'], emps).join(), /Ana \(Pessoa 2\): mulher não pode trabalhar em 2 domingos seguidos/);
  assert.deepEqual(validarEscolha(p, ['a', 'b'], emps), []);
});

test('ajustes: semana 1 do padrão na primeira semana da grade, só do "publicar a partir de" em diante', () => {
  const days = buildPeriodDays(new Date(2026, 11, 16), new Date(2027, 0, 15));   // grade começa na segunda 14/12
  let p = novoPadrao(2, 2); p = alternarDia(p, 1, 0);                             // Pessoa 2 folga na segunda da semana 1
  const adj = ajustesDoPadrao(p, ['a', 'b'], days, { from: '2026-12-21' });
  assert.equal(adj.has('a|2026-12-18'), false);                                   // antes do "publicar a partir de"
  assert.equal(adj.get('b|2026-12-21'), 'T');                                     // 21/12 = segunda da semana 2
  assert.equal(adj.get('b|2026-12-28'), 'F');                                     // 28/12 = semana 1 de novo
  assert.equal(adj.get('a|2026-12-26'), 'F');
  assert.equal(adj.has('a|2027-01-16'), false);                                   // fora do ciclo
  const inicio2 = ajustesDoPadrao(p, ['a', 'b'], days, { from: '2026-12-21', inicio: 1 });
  assert.equal(inicio2.get('b|2026-12-21'), 'F');                                 // começa pela semana 2 do padrão
  // O gerador respeita os ajustes como dias fixos.
  const r = generateSchedule({ employees: [{ id: 'a', sexo: 'M' }, { id: 'b', sexo: 'M' }], start: new Date(2026, 11, 16), end: new Date(2027, 0, 15), fixed: (id, key) => adj.get(id + '|' + key) || null });
  const at = (id, key) => r.codes[id === 'a' ? 0 : 1][r.days.findIndex(d => d.key === key)];
  assert.equal(at('b', '2026-12-28'), 'F');
  assert.equal(at('a', '2026-12-30'), 'T');
});

test('padrões salvos no navegador: salva, substitui pelo nome e exclui', () => {
  const s = memoria();
  assert.deepEqual(lerPadroes(s), []);
  assert.throws(() => salvarPadrao(novoPadrao(2), s), /nome/);
  salvarPadrao({ ...novoPadrao(2), nome: 'Plantão' }, s);
  salvarPadrao({ ...novoPadrao(3, 2), nome: 'plantão' }, s);                     // mesmo nome: substitui
  salvarPadrao({ ...novoPadrao(4), nome: 'Atendimento' }, s);
  assert.deepEqual(lerPadroes(s).map(p => [p.nome, p.pessoas, p.semanas]), [['Atendimento', 4, 1], ['plantão', 3, 2]]);
  excluirPadrao('Atendimento', s);
  assert.deepEqual(lerPadroes(s).map(p => p.nome), ['plantão']);
  s.setItem('jornada.padroesGrupo', '{quebrado');
  assert.deepEqual(lerPadroes(s), []);
});

test('Gerar escala: Padrão de grupo é uma modalidade própria (aba), não mais uma janela que vira ajuste manual', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['gTabGroup', 'gPanelGroup', 'grPeople', 'grWeeks', 'grStart', 'grGrid', 'grPick', 'grSaved', 'gpGenerate', 'gpPublish', 'gpGrid']) assert.match(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(html, /id="(ovGroup|gGroup|grApply)"/);
});

test('Padrão de grupo: desenho com várias semanas rola dentro do quadro, sem alargar a página', () => {
  const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  // Item de grade com min-width automático cresce com a tabela e empurra o site inteiro.
  assert.match(css, /#generatorPage > \*, \.gen-mode > \.gen-panel, \.gen-step-wide \{ min-width: 0; \}/);
  assert.match(css, /\.group-grid \{ overflow-x: auto;/);
  // A regra geral das tabelas (colunas de 122px) não vale no editor do desenho.
  assert.match(css, /\.group-grid th, \.group-grid td \{ position: static; min-width: 0;/);
});
