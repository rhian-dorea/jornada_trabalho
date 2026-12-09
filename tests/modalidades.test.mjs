import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDsrPolicy, activeCycleTarget } from '../js/schedule-policy.js?v=analise-ciclo';
import { buildPeriodDays, generateSchedule, validateSchedule, isWork, faltaDomingoDsr, ciclosDaGrade } from '../js/scheduler.js?v=modalidades';
import { conferirCobertura, verificarViabilidade } from '../js/cobertura.js?v=modalidades';
import { gerarAutomatica, gerarPorGrupo, atribuirLinhas, desviosDoDesenho } from '../js/modalidades-escala.js?v=modalidades';
import { filtrarFuncionarios } from '../js/filtros-funcionarios.js?v=modalidades';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const withPolicy = (policy, fn) => () => { setDsrPolicy({ metaDez: 'off', ...policy }); try { fn(); } finally { setDsrPolicy({}); } };
// Ciclo de 16/01 a 15/02/2027: 31 dias, 9 DSR, 5 domingos (17, 24, 31/01, 7 e 14/02). Dados fictícios.
const start = new Date(2027, 0, 16), end = new Date(2027, 1, 15);
const team = (n, women = 0) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, nome: 'Pessoa ' + i, sexo: i < women ? 'F' : 'M' }));
const ativa = g => g.lista[g.ativa].result;
const check = (g, ops = g.ops) => validateSchedule({ ...ativa(g), ops, cycleTarget: g.target });
const dsr = r => r.codes.map(row => r.days.filter((d, i) => d.inPeriod && row[i] === 'F').length);
const domingosDsr = r => r.codes.map(row => r.days.filter((d, i) => d.inPeriod && d.dow === 6 && row[i] === 'F').length);
const maiorSequencia = r => Math.max(...r.codes.map(row => { let run = 0, max = 0; for (const c of row) { run = isWork(c) ? run + 1 : 0; max = Math.max(max, run); } return max; }));
// Trabalhando em cada dia da semana (só semanas inteiras do ciclo).
const porDia = (r, dow) => r.days.flatMap((d, i) => d.inPeriod && d.dow === dow && i >= 7 ? [r.codes.reduce((s, row) => s + (isWork(row[i]) ? 1 : 0), 0)] : []);
const DESENHO = { nome: 'Revezamento', pessoas: 3, semanas: 1, dias: ['1111100', '0111110', '1101111'] };
const grupo = (employees, extra = {}) => gerarPorGrupo({ employees, padrao: DESENHO, start, end, ...extra });

test('regra do domingo na conferência: ciclo sem DSR em domingo é erro; feriado não conta; férias em todos os domingos não cobra', withPolicy({ regime: 'semanal' }, () => {
  const days = buildPeriodDays(start, end), [ciclo] = ciclosDaGrade(days);
  assert.equal(ciclo.domingos.length, 5);
  const linha = c => days.map((d, i) => c(d, i));
  // 2 DSR por semana na quarta e na quinta: nunca no domingo.
  const semDomingo = linha(d => d.dow === 2 || d.dow === 3 ? 'F' : 'T');
  assert.equal(faltaDomingoDsr(semDomingo, ciclo.domingos), true);
  const v = validateSchedule({ employees: team(1), days, codes: [semDomingo] });
  assert.ok(v.issues[0].some(x => x.rule === 'domingo-dsr' && x.level === 'erro'));
  assert.equal(v.publishable, false);
  // Um DSR no domingo (dentro dos 2 da semana) resolve, sem folga a mais.
  const comDomingo = linha((d, i) => d.dow === 3 || d.dow === 6 && i === ciclo.domingos[2] || d.dow === 2 && Math.floor(i / 7) !== Math.floor(ciclo.domingos[2] / 7) ? 'F' : 'T');
  assert.equal(faltaDomingoDsr(comDomingo, ciclo.domingos), false);
  assert.equal(validateSchedule({ employees: team(1), days, codes: [comDomingo] }).issues[0].some(x => x.rule === 'domingo-dsr'), false);
  // Feriado num domingo não conta como DSR; férias (ou feriado) em todos os domingos: não há como cumprir, não cobra.
  assert.equal(faltaDomingoDsr(linha((d, i) => i === ciclo.domingos[0] ? 'H' : d.dow === 2 ? 'F' : 'T'), ciclo.domingos), true);
  assert.equal(faltaDomingoDsr(linha(d => d.dow === 6 ? 'V' : 'T'), ciclo.domingos), false);
}));

test('gerador: todo funcionário fecha o ciclo com o DSR exato, 1 DSR em domingo e nunca 7 dias seguidos (todas as modalidades)', () => {
  for (const regime of ['semanal', 'ciclo']) withPolicy({ regime }, () => {
    const cenarios = [
      gerarAutomatica({ employees: team(9, 3), start, end, ops: '1111111', cobertura: { modo: 'minimo', dias: [6, 6, 6, 6, 6, 4, 6] } }),
      gerarAutomatica({ employees: team(6, 2), start, end, ops: '1111110', cobertura: { modo: 'off' } }),
      gerarAutomatica({ employees: team(8), start, end, ops: '1111111', cobertura: { modo: 'maximo', dias: [7, 7, 7, 7, 7, 6, 6] } }),
      grupo(team(7, 3)),
      // Desenho sem nenhum domingo de folga: a regra obriga a mudar o desenho.
      gerarPorGrupo({ employees: team(4, 1), padrao: { pessoas: 2, semanas: 1, dias: ['1100111', '0011111'] }, start, end })
    ];
    for (const g of cenarios) {
      const r = ativa(g), v = check(g);
      assert.equal(v.errors, 0, `${regime}/${g.modalidade}: ${v.issues.flat().filter(x => x.level === 'erro').map(x => x.text).join('; ')}`);
      assert.ok(dsr(r).every(n => n === g.target), `${regime}/${g.modalidade}: DSR ${dsr(r)}`);
      assert.ok(domingosDsr(r).every(n => n >= 1), `${regime}/${g.modalidade}: domingos ${domingosDsr(r)}`);
      assert.ok(maiorSequencia(r) <= 6);
    }
  })();
});

test('o gerador sozinho (sem otimização) já garante o domingo: folga no último domingo livre de quem não teve', withPolicy({ regime: 'semanal' }, () => {
  // 3 homens no Seg–Dom sem padrão: o revezamento comum deixaria alguém sem domingo no ciclo.
  const r = generateSchedule({ employees: team(12), start, end, ops: '1111111' });
  assert.ok(domingosDsr(r).every(n => n >= 1), String(domingosDsr(r)));
}));

test('quantidade mínima: o domingo com pedido 1 fica com 1 (a sobra vai para os dias de maior pedido)', withPolicy({ regime: 'semanal' }, () => {
  for (const [n, dias] of [[6, [3, 3, 3, 3, 3, 2, 1]], [8, [4, 4, 4, 4, 4, 2, 1]]]) {
    const g = gerarAutomatica({ employees: team(n, 2), start, end, ops: '1111111', cobertura: { modo: 'minimo', dias } });
    const r = ativa(g), cov = conferirCobertura(r, g.required, 'minimo');
    assert.equal(cov.falta.length, 0);
    assert.deepEqual([...new Set(porDia(r, 6))], [1], `domingos: ${porDia(r, 6)}`);
    assert.deepEqual([...new Set(porDia(r, 5))], [2], `sábados: ${porDia(r, 5)}`);
    // A sobra fica nos dias úteis (maior pedido) e a viabilidade explica.
    assert.ok(porDia(r, 0).every(w => w > dias[0]));
    assert.ok(g.feas.conflitos.some(c => c.tipo === 'excesso' && c.categoria === 'info'));
    assert.equal(check(g).errors, 0);
  }
}));

test('quantidade máxima: nunca passa do máximo; quando a equipe precisa trabalhar mais, é inviável e explica', withPolicy({ regime: 'semanal' }, () => {
  const ok = gerarAutomatica({ employees: team(8, 2), start, end, ops: '1111111', cobertura: { modo: 'maximo', dias: [7, 7, 7, 7, 7, 5, 5] } });
  const cov = conferirCobertura(ativa(ok), ok.required, 'maximo');
  assert.equal(ok.feas.ok, true);
  assert.equal(cov.sobra.length, 0);
  assert.ok(cov.dias.every(x => x.trabalhando <= x.pedido));
  assert.equal(check(ok).errors, 0);
  // 8 pessoas × 22 dias de trabalho = 176; máximo de 4 por dia = 124 no ciclo.
  const ruim = gerarAutomatica({ employees: team(8), start, end, ops: '1111111', cobertura: { modo: 'maximo', dias: [4, 4, 4, 4, 4, 4, 4] } });
  const c = ruim.feas.conflitos.find(x => x.tipo === 'sobra');
  assert.equal(ruim.feas.ok, false);
  assert.equal(c.categoria, 'regra');
  assert.match(c.texto, /176 dias de trabalho.*máximo permite 124: sobram 52/);
  assert.match(c.possivel, /176/);
  assert.equal(check(ruim).errors, 0);                  // as regras continuam cumpridas
  // Semanas que cruzam o ciclo: com 2 DSR nas 4 semanas inteiras, cada pessoa tem só 1 DSR do ciclo para 16/01, 17/01
  // e 15/02 (8 no total); máximo de 4 no sábado e no domingo e 7 na segunda pede 9 folgas nesses dias.
  const borda = gerarAutomatica({ employees: team(8, 2), start, end, ops: '1111111', cobertura: { modo: 'maximo', dias: [7, 7, 7, 7, 7, 4, 4] } });
  const b = borda.feas.conflitos.find(x => x.tipo === 'borda');
  assert.equal(b.categoria, 'regra');
  assert.deepEqual(b.dias, ['16/01 (Sáb)', '17/01 (Dom)', '15/02 (Seg)']);
  assert.match(b.texto, /1 DSR do ciclo para esses dias \(8 folgas no total\).*pelo menos 9 folgas/);
  assert.equal(check(borda).errors, 0);
}));

test('quantidade exata: a regra do domingo pode tornar o pedido impossível; a viabilidade diz regras, pessoas, dias, pedido e possível', withPolicy({ regime: 'ciclo' }, () => {
  // Ciclo de 28 dias (4 domingos): 2 mulheres cobrem no máximo 2 domingos cada; 5 homens, 3 cada (1 DSR em domingo) = 19 < 20.
  const g = gerarAutomatica({ employees: team(7, 2), start: new Date(2027, 1, 16), end: new Date(2027, 2, 15), ops: '1111111', cobertura: { modo: 'exato', dias: [5, 5, 5, 5, 5, 5, 5] } });
  const c = g.feas.conflitos.find(x => x.tipo === 'domingo');
  assert.equal(g.feas.ok, false);
  assert.equal(c.categoria, 'regra');
  assert.deepEqual(c.regras, ['1 DSR em domingo por ciclo', 'mulher sem 2 domingos seguidos (CLT, art. 386)']);
  assert.deepEqual(c.funcionarios, ['Pessoa 0', 'Pessoa 1']);
  assert.deepEqual(c.dias, ['21/02', '28/02', '07/03', '14/03']);
  assert.match(c.pedido, /exatamente 5 por domingo \(20 no ciclo\)/);
  assert.match(c.possivel, /19 no ciclo/);
  assert.match(c.sugestao, /Reduza a cobertura do domingo para 4/);
  assert.equal(check(g).errors, 0);
}));

test('inviabilidade só com conflito real: configuração viável não acusa regra; pedido em dia sem operação é "configuração"', withPolicy({ regime: 'semanal' }, () => {
  const ok = gerarAutomatica({ employees: team(10, 4), start, end, ops: '1111111', cobertura: { modo: 'minimo', dias: [5, 5, 5, 5, 5, 3, 1] } });
  assert.equal(ok.feas.ok, true);
  assert.deepEqual(ok.feas.conflitos.filter(x => x.categoria !== 'info'), []);
  const semDomingo = gerarAutomatica({ employees: team(10, 4), start, end, ops: '1111110', cobertura: { modo: 'minimo', dias: [5, 5, 5, 5, 5, 3, 1] } });
  assert.deepEqual(semDomingo.feas.conflitos.filter(x => x.nivel !== 'info').map(x => x.tipo + ':' + x.categoria), ['operacao:configuracao']);
  // Sem padrão de cobertura, nada a acusar.
  assert.equal(gerarAutomatica({ employees: team(5), start, end, cobertura: { modo: 'off' } }).feas.conflitos.length, 0);
}));

test('Padrão de grupo: só os funcionários escolhidos, desenho seguido quando as regras deixam, desvios informados', withPolicy({ regime: 'semanal' }, () => {
  const todos = team(9, 3), escolhidos = [todos[1], todos[4], todos[7], todos[8]];
  const g = grupo(escolhidos), r = ativa(g);
  assert.deepEqual(r.employees.map(e => e.id), ['e1', 'e4', 'e7', 'e8']);        // nenhum outro entra
  assert.equal(r.codes.length, 4);
  assert.equal(check(g).errors, 0);
  // Atribuição automática: linha k mod 3; quem repete a linha começa uma semana depois.
  assert.deepEqual(g.atribuicao, [{ linha: 0, semana: 0 }, { linha: 1, semana: 0 }, { linha: 2, semana: 0 }, { linha: 0, semana: 0 }]);
  assert.deepEqual(atribuirLinhas(DESENHO, escolhidos, { e8: 2 }).map(a => a.linha), [0, 1, 2, 2]);
  // A maior parte dos dias segue o desenho; os desvios são poucos e listados.
  const dias = r.days.filter(d => d.inPeriod).length * 4, desvios = g.desvios[0].flat().length;
  assert.ok(desvios < dias * 0.2, `${desvios} de ${dias}`);
  assert.deepEqual(desviosDoDesenho(r, g.desenho), g.desvios[0]);
  // Desenho que já cumpre as regras (Seg–Sex no Seg–Sex): segue à risca, sem desvio.
  const segSex = gerarPorGrupo({ employees: team(2), padrao: { pessoas: 2, semanas: 1, dias: ['1111100', '1111100'] }, start: new Date(2027, 2, 16), end: new Date(2027, 3, 15) });
  assert.equal(check(segSex).errors, 0);
}));

test('modalidades independentes: a configuração de uma não muda a outra', withPolicy({ regime: 'semanal' }, () => {
  const emps = team(6, 2);
  // O grupo ignora qualquer padrão de cobertura que venha junto; a automática ignora qualquer desenho.
  const g1 = grupo(emps), g2 = grupo(emps, { cobertura: { modo: 'exato', dias: [6, 6, 6, 6, 6, 6, 6] }, ops: '1000000' });
  assert.deepEqual(ativa(g2).codes, ativa(g1).codes);
  assert.equal(g1.required, null);
  assert.ok(g2.feas.conflitos.every(c => c.categoria === 'info'));
  const cob = { modo: 'minimo', dias: [3, 3, 3, 3, 3, 2, 1] };
  const a1 = gerarAutomatica({ employees: emps, start, end, ops: '1111111', cobertura: cob });
  const a2 = gerarAutomatica({ employees: emps, start, end, ops: '1111111', cobertura: cob, padrao: DESENHO, linhas: { e0: 1 }, inicio: 0 });
  assert.deepEqual(ativa(a2).codes, ativa(a1).codes);
  // A tela lê só os campos da própria modalidade em cada botão.
  const page = read('js/generator-page.js');
  const bloco = nome => page.slice(page.indexOf(`const ${nome} = () => ({`), page.indexOf('});', page.indexOf(`const ${nome} = () => ({`)));
  assert.doesNotMatch(bloco('lerConfigGrupo'), /#g[A-Z]|A\.ops|readCoverage/);
  assert.doesNotMatch(bloco('lerConfigAutomatica'), /#gp|GP\./);
  assert.match(page, /executar: \(base, conf\) => gerarAutomatica\(\{ \.\.\.base, ops: conf\.ops, cobertura: conf\.cobertura, prefs: conf\.prefs \}\)/);
  assert.match(page, /executar: \(base, conf\) => gerarPorGrupo\(\{ \.\.\.base, padrao: conf\.padrao, inicio: conf\.inicio, linhas: conf\.linhas, prefs: conf\.prefs \}\)/);
  // Cada modalidade liga o próprio botão Gerar, a própria prévia e os próprios ajustes manuais.
  assert.match(page, /el\('Generate'\)\.onclick = \(\) => \{ M\.seed = 0; generate\(\); \}/);
  assert.match(page, /const M = \{ man: new Map\(\)/);
  assert.doesNotMatch(page, /G\.man|ajustesDoPadrao/);
}));

test('filtros combinados: elegíveis pelos filtros, selecionados pelo Funcionário; a geração usa só os selecionados', () => {
  const emps = [
    { id: 'a', nome: 'Ana', cargo: 'Analista', equipe: 'SETOR A', municipio: 'CIDADE 1', gestor: 'G1' },
    { id: 'b', nome: 'Beto', cargo: 'Analista', equipe: 'SETOR B', municipio: 'CIDADE 1', gestor: 'G1' },
    { id: 'c', nome: 'Caio', cargo: 'Técnico', equipe: 'SETOR A', municipio: 'CIDADE 1', gestor: 'G2' },
    { id: 'd', nome: 'Dani', cargo: 'Analista', equipe: 'SETOR A', municipio: 'CIDADE 2', gestor: 'G2' }
  ];
  const ids = l => l.map(e => e.id).join('');
  const filtros = { role: ['Analista'], city: ['CIDADE 1'], employee: [] };
  assert.equal(ids(filtrarFuncionarios(emps, filtros)), 'ab');                      // cidade E função
  assert.equal(ids(filtrarFuncionarios(emps, { ...filtros, employee: ['b', 'd'] }, 'employee')), 'ab');   // elegíveis
  assert.equal(ids(filtrarFuncionarios(emps, { ...filtros, employee: ['b', 'd'] })), 'b');               // selecionados (d fica fora)
  assert.equal(ids(filtrarFuncionarios(emps, { sector: ['SETOR A'], manager: ['G2'] })), 'cd');
  const html = read('index.html'), page = read('js/generator-page.js'), filtrosJs = read('js/filtros-funcionarios.js');
  assert.match(page, /\$\{elegiveis\} elegíve\$\{elegiveis === 1 \? 'l' : 'is'\} · \$\{sel\.length\} selecionado/);
  assert.match(page, /não entram: não passam nos filtros de função, setor, cidade ou gestor/);
  assert.match(filtrosJs, /data-ms="all">Marcar todos</);
  assert.doesNotMatch(filtrosJs, /search\.hidden =/);                                   // busca sempre visível
  assert.match(html, /Setor \/ equipe/);
});
