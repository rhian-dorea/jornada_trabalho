import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDsrPolicy, activeCycleTarget } from '../js/schedule-policy.js?v=regime-dsr';
import { buildPeriodDays, buildSchedule, fitCycleTarget, validateSchedule, isWork } from '../js/scheduler.js?v=regime-dsr';
import { normalizarCobertura, aplicarDiasUteis, coberturaPorDia, verificarViabilidade, conferirCobertura, conferirPreferencias,
  resumoFolgas, lerCoberturas, salvarCobertura, excluirCobertura } from '../js/cobertura.js?v=regime-dsr';
import { otimizarEscala } from '../js/otimizador-escala.js?v=regime-dsr';
import { gerarAutomatica } from '../js/modalidades-escala.js?v=regime-dsr';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const withPolicy = (policy, fn) => () => { setDsrPolicy({ metaDez: 'off', ...policy }); try { fn(); } finally { setDsrPolicy({}); } };
// Ciclo de 16/01 a 15/02/2027 (31 dias, alvo de 9 DSR), operação contínua.
const start = new Date(2027, 0, 16), end = new Date(2027, 1, 15), OPS = '1111111';
// Ciclo 16/02–15/03/2027 (ter a seg): 4 sábados + 4 domingos = 8, e nenhum fim de semana fica numa semana de borda.
// Os testes de preferência usam este ciclo; o de 16/01 (que começa num sábado) concentra folgas na borda.
const FEV = { start: new Date(2027, 1, 16), end: new Date(2027, 2, 15) };
const team = (n, women = 0) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, nome: 'Pessoa ' + i, sexo: i < women ? 'F' : 'M' }));
const memoria = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

// Gera como a tela (modalidade Escala automática): gerador → alvo do ciclo → otimização, com várias tentativas.
// base: só o gerador e o DSR do ciclo (para conferir que a otimização não muda o DSR de ninguém).
function gerar(employees, cobertura, prefs = {}, { ops = OPS, fixed = () => null, seed = 0, start = new Date(2027, 0, 16), end = new Date(2027, 1, 15) } = {}) {
  const g = gerarAutomatica({ employees, start, end, ops, cobertura, prefs, fixed, seed });
  const { days, target, required, feas } = g, result = g.lista[g.ativa].result;
  const base = fitCycleTarget(buildSchedule({ employees, start, end, ops, required, consecutivas: prefs.consecutivas, fixed, seed }), target, { fixed });
  return { days, target, required, base, result, feas, cov: conferirCobertura(result, required, normalizarCobertura(cobertura).modo),
    check: validateSchedule({ ...result, ops, cycleTarget: target }) };
}
const dsrPorPessoa = r => r.codes.map(row => r.days.filter((d, i) => d.inPeriod && row[i] === 'F').length);
const dsrPorSemana = r => r.codes.map(row => Array.from({ length: r.days.length / 7 }, (_, w) => row.slice(w * 7, w * 7 + 7).filter(c => c === 'F').length));

test('padrão de cobertura: forma única, dias úteis de uma vez e pedido por dia da grade', () => {
  assert.deepEqual(normalizarCobertura({ modo: 'x', dias: [3, '2', -1, 9.7, 'a'] }), { nome: '', modo: 'off', dias: [3, 2, 0, 9, 0, 0, 0] });
  const c = aplicarDiasUteis({ modo: 'minimo', dias: [0, 0, 0, 0, 0, 2, 1] }, 3);
  assert.deepEqual(c.dias, [3, 3, 3, 3, 3, 2, 1]);
  const days = buildPeriodDays(start, end);
  assert.equal(coberturaPorDia({ modo: 'off', dias: c.dias }, days), null);
  const req = coberturaPorDia(c, days, { ops: '1111110', from: '2027-01-20' });
  const at = key => req[days.findIndex(d => d.key === key)];
  assert.equal(at('2027-01-15'), null);   // fora do período
  assert.equal(at('2027-01-19'), null);   // antes de "Publicar a partir de"
  assert.equal(at('2027-01-20'), 3);      // quarta
  assert.equal(at('2027-01-23'), 2);      // sábado
  assert.equal(at('2027-01-24'), null);   // domingo sem operação
});

test('padrões de cobertura salvos no navegador: nome obrigatório, mesmo nome substitui, excluir', () => {
  const s = memoria();
  assert.throws(() => salvarCobertura({ modo: 'minimo', dias: [1] }, s), /nome/);
  salvarCobertura({ nome: 'Plantão', modo: 'exato', dias: [3, 3, 3, 3, 3, 2, 1] }, s);
  salvarCobertura({ nome: 'plantão', modo: 'minimo', dias: [4, 4, 4, 4, 4, 2, 1] }, s);
  salvarCobertura({ nome: 'Atendimento', modo: 'minimo', dias: [2] }, s);
  assert.deepEqual(lerCoberturas(s).map(p => [p.nome, p.modo, p.dias[0]]), [['Atendimento', 'minimo', 2], ['plantão', 'minimo', 4]]);
  excluirCobertura('Atendimento', s);
  assert.deepEqual(lerCoberturas(s).map(p => p.nome), ['plantão']);
});

test('quantidade mínima viável: todos os dias atendidos, sem erro de regra e o DSR de cada pessoa não muda', withPolicy({ regime: 'semanal' }, () => {
  const g = gerar(team(8, 3), { modo: 'minimo', dias: [5, 5, 5, 5, 5, 3, 2] }, {}, FEV);
  assert.equal(g.feas.ok, true);
  // Só a explicação da sobra acima do mínimo (cada pessoa trabalha todos os dias fora do DSR).
  assert.deepEqual(g.feas.conflitos.map(c => c.tipo + ':' + c.categoria), ['excesso:info']);
  assert.equal(g.cov.falta.length, 0);
  assert.equal(g.cov.atendidos, g.cov.total);
  assert.equal(g.check.errors, 0);
  assert.equal(g.target, 8);                                            // 4 sábados + 4 domingos
  assert.deepEqual(dsrPorPessoa(g.result), dsrPorPessoa(g.base));        // 8 para todos, antes e depois
  assert.deepEqual(dsrPorSemana(g.result), dsrPorSemana(g.base));        // regime semanal: troca só dentro da semana
  assert.ok(g.result.otimizacao.custoFinal <= g.result.otimizacao.custoInicial);
}));

test('regime por ciclo: a otimização pode trocar entre semanas, mas o ciclo continua com o DSR exato', withPolicy({ regime: 'ciclo' }, () => {
  const g = gerar(team(10, 5), { modo: 'minimo', dias: [6, 6, 6, 6, 6, 4, 3] });
  assert.equal(g.check.errors, 0);
  assert.equal(g.cov.falta.length, 0);
  assert.ok(dsrPorPessoa(g.result).every(n => n === g.target));
}));

test('quantidade exata viável: ciclo de 28 dias, 7 pessoas com 8 DSR = 140 dias de trabalho = 5 por dia', withPolicy({ regime: 'ciclo' }, () => {
  // 7 homens: cada um trabalha no máximo 3 dos 4 domingos (1 DSR em domingo) → 21 ≥ 20 pedidos.
  const g = gerar(team(7), { modo: 'exato', dias: [5, 5, 5, 5, 5, 5, 5] }, {}, { start: new Date(2027, 1, 16), end: new Date(2027, 2, 15) });
  assert.equal(g.feas.ok, true, JSON.stringify(g.feas.conflitos));
  assert.equal(g.feas.capacidade, 140);
  assert.equal(g.check.errors, 0);
  assert.equal(g.cov.sobra.length + g.cov.falta.length, 0, g.cov.dias.filter(x => x.status !== 'ok').map(x => x.key + ':' + x.trabalhando).join(' '));
}));

test('regime compensatório, quantidade exata impossível por 1 dia de trabalho: 31 dias, 7 pessoas com 9 DSR = 154 e o padrão pede 155', withPolicy({ regime: 'ciclo' }, () => {
  const g = gerar(team(7), { modo: 'exato', dias: [5, 5, 5, 5, 5, 5, 5] });
  assert.equal(g.feas.ok, false);
  assert.match(g.feas.conflitos.find(c => c.tipo === 'capacidade').texto, /154 dias de trabalho.*pede 155: faltam 1\./);
  assert.equal(g.check.errors, 0);
  assert.ok(g.cov.falta.length >= 1);
}));

test('impossível (dia a dia e no total): informa os dias, os conflitos e sugestões, e não quebra regra obrigatória', withPolicy({ regime: 'semanal' }, () => {
  const g = gerar(team(5), { modo: 'minimo', dias: [6, 6, 6, 6, 6, 6, 6] });
  assert.equal(g.feas.ok, false);
  const tipos = new Set(g.feas.conflitos.map(c => c.tipo));
  for (const t of ['dia', 'capacidade', 'semana']) assert.ok(tipos.has(t), t);
  assert.equal(g.feas.dias.length, 31);
  assert.ok(g.feas.conflitos.every(c => c.sugestao));
  assert.match(g.feas.conflitos.find(c => c.tipo === 'capacidade').texto, /faltam \d+/);
  assert.equal(g.check.errors, 0);                   // a escala continua dentro das regras
  assert.equal(g.cov.falta.length, 31);              // e mostra que não atende o padrão
}));

test('capacidade curta (6 pessoas, 5 todo dia, 5 sábados + 5 domingos = 10 DSR no ciclo): faltam dias de trabalho; a prévia marca os dias abaixo do pedido', withPolicy({ regime: 'semanal' }, () => {
  const g = gerar(team(6), { modo: 'minimo', dias: [5, 5, 5, 5, 5, 5, 5] });
  const cap = g.feas.conflitos.find(c => c.tipo === 'capacidade');
  assert.ok(cap);
  assert.match(cap.texto, /126 dias de trabalho.*pede 155: faltam 29/);
  assert.match(cap.sugestao, /funcionário/);
  assert.ok(g.cov.falta.length > 0);
  assert.equal(g.check.errors, 0);
}));

test('quantidade exata com gente a mais: avisa a sobra e não inventa folga além do DSR', withPolicy({ regime: 'semanal' }, () => {
  const g = gerar(team(8, 2), { modo: 'exato', dias: [3, 3, 3, 3, 3, 2, 1] });
  const sobra = g.feas.conflitos.find(c => c.tipo === 'sobra');
  assert.ok(sobra);
  assert.match(sobra.sugestao, /Quantidade mínima/);
  assert.ok(g.cov.sobra.length > 0);
  assert.ok(dsrPorPessoa(g.result).every(n => n === g.target));
}));

test('domingos: mulher nunca em 2 domingos seguidos; pedido acima do possível vira conflito', withPolicy({ regime: 'semanal' }, () => {
  const ok = gerar(team(8, 6), { modo: 'minimo', dias: [4, 4, 4, 4, 4, 3, 3] });
  assert.equal(ok.check.issues.flat().filter(x => x.rule === 'domingo-mulher').length, 0);
  assert.equal(ok.check.errors, 0);
  const ruim = gerar(team(5, 4), { modo: 'minimo', dias: [2, 2, 2, 2, 2, 2, 4] });
  assert.ok(ruim.feas.conflitos.some(c => c.tipo === 'domingo' && /mulher não trabalha 2 domingos seguidos/.test(c.texto)));
  assert.equal(ruim.check.errors, 0);
}));

test('dia fora da operação e feriado com folga geral: conflito e explicação', withPolicy({ regime: 'semanal' }, () => {
  const g = gerar(team(6), { modo: 'minimo', dias: [4, 4, 4, 4, 4, 2, 1] }, {}, { ops: '1111110' });
  const c = g.feas.conflitos.find(x => x.tipo === 'operacao');
  assert.match(c.texto, /1 pessoa no domingo/);
  assert.match(c.sugestao, /Dias de operação/);
  const days = buildPeriodDays(new Date(2026, 11, 16), new Date(2027, 0, 15));
  const f = verificarViabilidade({ employees: team(6), days, cobertura: { modo: 'minimo', dias: [2, 2, 2, 2, 2, 2, 2] }, ops: OPS });
  assert.ok(f.conflitos.some(x => x.tipo === 'feriado' && x.nivel === 'info' && /25\/12 \(Natal\)/.test(x.texto)));
}));

test('férias reduzem quem pode trabalhar no dia e entram na viabilidade', withPolicy({ regime: 'semanal' }, () => {
  const days = buildPeriodDays(start, end);
  const fixed = (id, key) => (id === 'e0' || id === 'e1') && key >= '2027-02-01' && key < '2027-02-08' ? 'V' : null;
  const f = verificarViabilidade({ employees: team(5), days, cobertura: { modo: 'minimo', dias: [4, 4, 4, 4, 4, 4, 4] }, ops: OPS, fixed, target: activeCycleTarget(start, end) });
  const fev = f.dias.filter(x => x.key >= '2027-02-01' && x.key < '2027-02-08');
  assert.equal(fev.length, 7);
  assert.ok(fev.every(x => x.disponivel === 3 && x.ferias === 2));
  assert.match(f.conflitos.find(x => x.tipo === 'dia').texto, /\(2 de férias\)/);
}));

test('folgas seguidas proibidas: nenhum DSR emendado em dia com operação; Seg–Sex avisa que sábado e domingo são forçados', withPolicy({ regime: 'semanal' }, () => {
  const prefs = { consecutivas: 'proibir' };
  const g = gerar(team(6, 2), { modo: 'minimo', dias: [4, 4, 4, 4, 4, 3, 2] }, prefs, FEV);
  assert.deepEqual(conferirPreferencias(g.result, prefs).flat(), []);
  assert.equal(g.check.errors, 0);
  const segSex = verificarViabilidade({ employees: team(6), days: g.days, cobertura: { modo: 'off' }, ops: '1111100', consecutivas: 'proibir', maxSeguidas: 1 });
  assert.equal(segSex.ok, false);
  assert.ok(segSex.conflitos.filter(c => c.tipo === 'seguidas').length === 2);
}));

test('limite de folgas seguidas e prioridade de fim de semana', withPolicy({ regime: 'semanal' }, () => {
  const com = gerar(team(8, 3), { modo: 'minimo', dias: [5, 5, 5, 5, 5, 3, 2] }, { consecutivas: 'indiferente', maxSeguidas: 1 }, FEV);
  assert.deepEqual(conferirPreferencias(com.result, { maxSeguidas: 1 }).flat(), []);
  const fds = r => resumoFolgas(r).reduce((n, x) => n + x.sabados + x.domingos, 0);
  // Sem padrão de cobertura e sem espalhar as folgas: a preferência vem depois do equilíbrio na ordem de prioridade.
  const sem = gerar(team(8, 3), { modo: 'off' }, { equilibrarDias: false }, FEV);
  const prio = gerar(team(8, 3), { modo: 'off' }, { prioridade: 'fimdesemana', equilibrarDias: false }, FEV);
  assert.ok(fds(prio.result) > fds(sem.result), `${fds(prio.result)} > ${fds(sem.result)}`);
  assert.equal(prio.check.errors, 0);
}));

test('equilíbrio: sábados e domingos de folga ficam mais próximos entre as pessoas com a opção ligada', withPolicy({ regime: 'semanal' }, () => {
  const cob = { modo: 'minimo', dias: [7, 7, 7, 7, 7, 5, 4] };
  const spread = g => { const r = resumoFolgas(g.result); return ['sabados', 'domingos'].map(k => Math.max(...r.map(x => x[k])) - Math.min(...r.map(x => x[k]))); };
  const com = gerar(team(12, 4), cob, {}, FEV), sem = gerar(team(12, 4), cob, { equilibrarFds: false }, FEV);
  const [s1, d1] = spread(com), [s2, d2] = spread(sem);
  assert.ok(s1 + d1 < s2 + d2 && s1 <= 2 && d1 <= 3, `${s1}/${d1} × ${s2}/${d2}`);
  assert.equal(com.check.errors, 0);
  assert.equal(com.cov.falta.length, 0);
}));

test('dias fixados (ajuste manual, folga preservada, férias) não mudam na otimização', withPolicy({ regime: 'semanal' }, () => {
  const manual = new Map([['e0|2027-01-20', 'F'], ['e1|2027-01-21', 'T'], ['e2|2027-01-27', 'V']]);
  const fixed = (id, key) => manual.get(`${id}|${key}`) || null;
  const g = gerar(team(6), { modo: 'minimo', dias: [4, 4, 4, 4, 4, 3, 2] }, {}, { fixed });
  const at = (id, key) => g.result.codes[+id.slice(1)][g.days.findIndex(d => d.key === key)];
  assert.equal(at('e0', '2027-01-20'), 'F');
  assert.equal(at('e1', '2027-01-21'), 'T');
  assert.equal(at('e2', '2027-01-27'), 'V');
}));

test('"Gerar outra opção": outra semente dá outra distribuição, com as mesmas regras e o mesmo pedido', withPolicy({ regime: 'semanal' }, () => {
  const a = gerar(team(8, 3), { modo: 'minimo', dias: [5, 5, 5, 5, 5, 3, 2] }, {}, FEV);
  const b = gerar(team(8, 3), { modo: 'minimo', dias: [5, 5, 5, 5, 5, 3, 2] }, {}, { ...FEV, seed: 1 });
  const again = gerar(team(8, 3), { modo: 'minimo', dias: [5, 5, 5, 5, 5, 3, 2] }, {}, FEV);
  assert.notDeepEqual(b.result.codes, a.result.codes);
  assert.deepEqual(again.result.codes, a.result.codes);                  // mesma semente, mesma escala
  for (const g of [a, b]) { assert.equal(g.check.errors, 0); assert.equal(g.cov.falta.length, 0); }
}));

test('sem padrão de cobertura: a otimização não piora as regras e mantém o DSR', withPolicy({ regime: 'semanal' }, () => {
  const g = gerar(team(10, 4), { modo: 'off' });
  assert.equal(g.required, null);
  assert.equal(g.cov, null);
  assert.equal(g.check.errors, 0);
  assert.deepEqual(dsrPorPessoa(g.result), dsrPorPessoa(g.base));
  assert.deepEqual(dsrPorSemana(g.result), dsrPorSemana(g.base));
  const v0 = validateSchedule({ ...g.base, ops: OPS, cycleTarget: g.target });
  assert.ok(g.check.issues.flat().length <= v0.issues.flat().length);
}));

test('tela Gerar escala: seções, viabilidade antes da prévia, otimização e confirmação com as não conformidades', () => {
  const html = read('index.html'), page = read('js/generator-page.js');
  for (const id of ['gCovMode', 'gCovWeek', 'gCovDays', 'gCovSaved', 'gCovName', 'gCovSave', 'gCovDelete', 'gConsec', 'gMaxRun', 'gPrio',
    'gBalDays', 'gBalWeekend', 'gAlternate', 'gPreserve', 'gAgain', 'gFeas']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.doesNotMatch(html, /id="gMin"|id="gTogether"/);
  assert.match(html, />Confirmar e publicar</);
  // Viabilidade e otimização ficam no fluxo da modalidade (modalidades-escala.js); a tela só mostra.
  const mod = read('js/modalidades-escala.js');
  assert.match(mod, /const feas = verificarViabilidade\(\{ employees, days, cobertura: cob/);
  assert.match(mod, /tune\(fit\(buildSchedule\(opts\)\)\)/);
  assert.match(page, /const res = cfg\.executar\(/);
  assert.match(page, /Atenção: \$\{nc\.cobertura\} dia\(s\) fora do padrão de cobertura pedido/);
  // A seleção individual continua opcional: a equipe vem dos filtros da modalidade.
  assert.match(page, /const employees = cfg\.participantes\(\);/);
  assert.match(page, /preservar && \(r === 'F' \|\| r === 'H'\)/);
});
