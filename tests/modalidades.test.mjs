import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDsrPolicy, activeCycleTarget } from '../js/schedule-policy.js?v=ciclo-mes';
import { buildPeriodDays, generateSchedule, validateSchedule, isWork, faltaDomingoDsr, ciclosDaGrade } from '../js/scheduler.js?v=ciclo-mes';
import { conferirCobertura, verificarViabilidade } from '../js/cobertura.js?v=ciclo-mes';
import { gerarAutomatica, gerarPorGrupo, atribuirLinhas, linhasAutomaticas, desviosDoDesenho } from '../js/modalidades-escala.js?v=ciclo-mes';
import { filtrarFuncionarios } from '../js/filtros-funcionarios.js?v=modalidades';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
// Estes testes usam o ciclo de 16 a 15 (dia_inicio_ciclo = 16, ainda configurável); o mês do calendário, que é o padrão, está em ciclo-mes.test.mjs.
const withPolicy = (policy, fn) => () => { setDsrPolicy({ metaDez: 'off', cycleStartDay: 16, ...policy }); try { fn(); } finally { setDsrPolicy({}); } };
// Ciclo de 16/01 a 15/02/2027: 31 dias, 5 sábados e 5 domingos (17, 24, 31/01, 7 e 14/02): 10 DSR com 2 folgas por
// semana e 9 (dias × 2 ÷ 7) no regime compensatório. Dados fictícios.
const start = new Date(2027, 0, 16), end = new Date(2027, 1, 15);
// Ciclo de 16/02 a 15/03/2027 (ter a seg): 4 + 4 = 8 nas duas regras, e nenhum fim de semana numa semana de borda.
const FEV = { start: new Date(2027, 1, 16), end: new Date(2027, 2, 15) };
const team = (n, women = 0) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, nome: 'Pessoa ' + i, sexo: i < women ? 'F' : 'M' }));
const ativa = g => g.lista[g.ativa].result;
const check = (g, ops = g.ops) => validateSchedule({ ...ativa(g), ops, cycleTarget: g.target });
const dsr = r => r.codes.map(row => r.days.filter((d, i) => d.inPeriod && row[i] === 'F').length);
const dsrSemanas = r => r.codes.map(row => Array.from({ length: r.days.length / 7 }, (_, w) => row.slice(w * 7, w * 7 + 7).filter(c => c === 'F').length));
// Cada pessoa fecha o ciclo com o alvo da regra: 2 folgas por semana → sábados + domingos do ciclo; regime
// compensatório → dias × 2 ÷ 7, para cima.
const dsrOk = (g, r = ativa(g)) => dsr(r).every(n => n === g.target);
const domingosDsr = r => r.codes.map(row => r.days.filter((d, i) => d.inPeriod && d.dow === 6 && row[i] === 'F').length);
const maiorSequencia = r => Math.max(...r.codes.map(row => { let run = 0, max = 0; for (const c of row) { run = isWork(c) ? run + 1 : 0; max = Math.max(max, run); } return max; }));
// Trabalhando em cada dia da semana (só semanas inteiras do ciclo).
const inteira = (r, i) => r.days.slice(i - i % 7, i - i % 7 + 7).every(d => d.inPeriod);
const porDia = (r, dow) => r.days.flatMap((d, i) => d.dow === dow && inteira(r, i) ? [r.codes.reduce((s, row) => s + (isWork(row[i]) ? 1 : 0), 0)] : []);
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

test('gerador: 2 folgas em cada semana ou o DSR do regime compensatório no ciclo, 1 DSR em domingo e nunca 7 dias seguidos (todas as modalidades)', () => {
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
      assert.equal(g.target, regime === 'ciclo' ? 9 : 10);   // fórmula no regime compensatório; 5 sábados + 5 domingos
      assert.ok(dsrOk(g), `${regime}/${g.modalidade}: DSR ${dsr(r)} · semanas ${dsrSemanas(r).join(' | ')}`);
      if (regime === 'semanal') assert.ok(dsrSemanas(r).every(p => p.every(n => n >= 2)), `${g.modalidade}: semanas ${dsrSemanas(r).join(' | ')}`);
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
  // 2 folgas por semana: 5 sábados + 5 domingos = 10 DSR; 8 pessoas × 21 dias de trabalho = 168; máximo de 4 por dia
  // = 124 no ciclo.
  const ruim = gerarAutomatica({ employees: team(8), start, end, ops: '1111111', cobertura: { modo: 'maximo', dias: [4, 4, 4, 4, 4, 4, 4] } });
  const c = ruim.feas.conflitos.find(x => x.tipo === 'sobra');
  assert.equal(ruim.feas.ok, false);
  assert.equal(c.categoria, 'regra');
  assert.match(c.texto, /168 dias de trabalho.*máximo permite 124: sobram 44/);
  assert.match(c.possivel, /168/);
  assert.equal(check(ruim).errors, 0);                  // as regras continuam cumpridas
  // Semanas que cruzam o ciclo (16/01, 17/01 e 15/02): com 2 DSR nas 4 semanas inteiras, cada pessoa tem 2 DSR do ciclo
  // para esses dias (16 no total); máximo de 4 no sábado e no domingo e 7 na segunda pede 9 folgas neles: cabe.
  const borda = gerarAutomatica({ employees: team(8, 2), start, end, ops: '1111111', cobertura: { modo: 'maximo', dias: [7, 7, 7, 7, 7, 4, 4] } });
  assert.ok(!borda.feas.conflitos.some(x => x.categoria === 'regra'), JSON.stringify(borda.feas.conflitos));
  const cb = conferirCobertura(ativa(borda), borda.required, 'maximo');
  assert.equal(cb.sobra.length, 0, cb.dias.filter(x => x.status !== 'ok').map(x => x.key + ':' + x.trabalhando).join(' '));
  assert.ok(dsrOk(borda));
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
  assert.deepEqual(g.atribuicao.map(({ linha, semana, desloc }) => ({ linha, semana, desloc })),
    [{ linha: 0, semana: 0, desloc: 0 }, { linha: 1, semana: 0, desloc: 0 }, { linha: 2, semana: 0, desloc: 0 }, { linha: 0, semana: 0, desloc: 0 }]);
  assert.deepEqual(atribuirLinhas(DESENHO, escolhidos, { e8: 2 }).map(a => a.linha), [0, 1, 2, 2]);
  // A maior parte dos dias segue o desenho; os desvios são poucos e listados.
  const dias = r.days.filter(d => d.inPeriod).length * 4, desvios = g.desvios[0].flat().length;
  assert.ok(desvios < dias * 0.2, `${desvios} de ${dias}`);
  assert.deepEqual(desviosDoDesenho(r, g.desenho), g.desvios[0]);
  // Desenho que já cumpre as regras (Seg–Sex no Seg–Sex): segue à risca, sem desvio.
  const segSex = gerarPorGrupo({ employees: team(2), padrao: { pessoas: 2, semanas: 1, dias: ['1111100', '1111100'] }, start: new Date(2027, 2, 16), end: new Date(2027, 3, 15) });
  assert.equal(check(segSex).errors, 0);
}));

// Dias do ciclo em que 2 ou mais funcionários da mesma linha estão de folga.
const folgasJuntas = (g, r = ativa(g)) => {
  const grupos = new Map();
  g.atribuicao.forEach((a, pi) => grupos.set(a.linha, [...(grupos.get(a.linha) || []), pi]));
  return [...grupos.values()].reduce((n, pis) => n + r.days.filter((d, i) => d.inPeriod && pis.filter(pi => r.codes[pi][i] === 'F').length > 1).length, 0);
};

test('Padrão de grupo, "não folgar no mesmo dia": quem segue a mesma linha folga em dias diferentes, com as regras cumpridas', withPolicy({ regime: 'semanal' }, () => {
  const emps = team(6, 2);
  // 6 funcionários em 3 linhas de 1 semana: sem a opção, os 2 de cada linha folgam juntos.
  const sem = grupo(emps, FEV), com = grupo(emps, { ...FEV, separar: true });
  assert.ok(sem.atribuicao.every(a => a.desloc === 0));
  assert.ok(folgasJuntas(sem) >= 20, String(folgasJuntas(sem)));
  // Com a opção, o 2º de cada linha recebe a linha deslocada (Sáb+Dom → Qui+Sex; Seg+Dom → Sex+Sáb; Qua → Ter).
  assert.deepEqual(com.atribuicao.map(a => [a.linha, a.desloc, a.coincidem]), [[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 2, 0], [1, 2, 0], [2, 1, 0]]);
  assert.equal(com.separar, true);
  assert.deepEqual(com.mesmaLinha, [[0, 3], [1, 4], [2, 5]]);
  for (const v of com.lista) {
    assert.equal(validateSchedule({ ...v.result, ops: com.ops, cycleTarget: com.target }).errors, 0);
    assert.ok(folgasJuntas(com, v.result) <= 2, String(folgasJuntas(com, v.result)));   // só o que a regra obrigar
  }
  assert.ok(dsrOk(com));
  assert.ok(domingosDsr(ativa(com)).every(n => n >= 1));
  assert.ok(!com.feas.conflitos.some(c => c.tipo === 'separar'));
  // Desenho com várias semanas: o deslocamento por semana inteira (mantém o dia da semana) vem primeiro.
  const duas = { pessoas: 2, semanas: 2, dias: ['11111001111111', '11111111111100'] };
  assert.deepEqual(atribuirLinhas(duas, team(2), { e0: 0, e1: 0 }, { separar: true }).map(a => a.desloc), [0, 7]);
}));

test('Padrão de grupo, "não folgar no mesmo dia": linha sem dias para todos avisa como preferência e ainda gera dentro das regras', withPolicy({ regime: 'semanal' }, () => {
  // 4 funcionários na mesma linha com Sáb+Dom de folga: 8 folgas por semana em 7 dias.
  const emps = team(4), linhas = Object.fromEntries(emps.map(e => [e.id, 0]));
  const g = grupo(emps, { separar: true, linhas });
  assert.deepEqual(g.atribuicao.map(a => a.desloc), [0, 2, 4, 5]);   // Sáb+Dom, Qui+Sex, Ter+Qua, Seg+Ter
  assert.deepEqual(g.atribuicao.map(a => a.coincidem), [0, 0, 0, 1]);
  const c = g.feas.conflitos.find(x => x.tipo === 'separar');
  assert.equal(c.categoria, 'preferencia');
  assert.deepEqual(c.funcionarios, ['Pessoa 0', 'Pessoa 1', 'Pessoa 2', 'Pessoa 3']);
  assert.match(c.possivel, /até 3 funcionário/);
  assert.equal(check(g).errors, 0);
  // Sem a opção, nada muda no comportamento antigo.
  assert.ok(!grupo(emps, { linhas }).feas.conflitos.some(x => x.tipo === 'separar'));
}));

// Menor número de pessoas trabalhando num dia do ciclo com pedido.
const faltas = g => conferirCobertura(ativa(g), g.required, 'minimo').falta.length;
const menorDia = g => { const r = ativa(g); return Math.min(...r.days.flatMap((d, i) => d.inPeriod && !d.holiday ? [r.codes.reduce((s, row) => s + (isWork(row[i]) ? 1 : 0), 0)] : [])); };

test('Padrão de grupo com mínimo de pessoas por dia: nenhum dia abaixo do mínimo, regras cumpridas, desenho muda só o necessário', () => {
  const emps = team(6, 2);
  for (const regime of ['semanal', 'ciclo']) withPolicy({ regime }, () => {
    // Sem mínimo, o desenho deixa dias com 1 pessoa ou ninguém (as duas linhas de folga no domingo coincidem).
    const sem = grupo(emps, FEV);
    assert.equal(sem.required, null);
    assert.ok(menorDia(sem) <= 1, `${regime}: ${menorDia(sem)}`);
    for (const min of [3, 4]) {
      const g = grupo(emps, { ...FEV, minimo: Array(7).fill(min) });
      assert.equal(g.cobertura.modo, 'minimo');
      assert.equal(faltas(g), 0, `${regime} mínimo ${min}`);
      assert.ok(menorDia(g) >= min);
      assert.equal(check(g).errors, 0);
      assert.ok(dsrOk(g));
      assert.ok(domingosDsr(ativa(g)).every(n => n >= 1));
      assert.ok(!g.feas.conflitos.some(c => c.categoria === 'regra' || c.tipo === 'excesso'));
      // Com a opção de separar, o mínimo continua garantido.
      assert.equal(faltas(grupo(emps, { ...FEV, minimo: Array(7).fill(min), separar: true })), 0, `${regime} mínimo ${min} separando`);
    }
    // Mínimo 0 em todos os dias = sem mínimo (comportamento antigo).
    assert.deepEqual(ativa(grupo(emps, { ...FEV, minimo: [0, 0, 0, 0, 0, 0, 0] })).codes, ativa(sem).codes);
  })();
});

test('Padrão de grupo com mínimo impossível: a viabilidade explica e a escala gerada ainda cumpre as regras', withPolicy({ regime: 'ciclo' }, () => {
  // 6 pessoas com 9 DSR em 31 dias trabalham 132 pessoas-dia; mínimo 5 em todo dia pede 155.
  const g = grupo(team(6, 2), { minimo: Array(7).fill(5) });
  const cap = g.feas.conflitos.find(c => c.tipo === 'capacidade');
  assert.equal(cap.categoria, 'regra');
  assert.ok(faltas(g) > 0);
  assert.equal(check(g).errors, 0);
}));

// Por equipe: 3 equipes com os dias de trabalho de cada uma; cada funcionário escolhido numa equipe.
const EQUIPES = { pessoas: 3, semanas: 1, dias: ['1111100', '0011111', '1110011'] };

test('Padrão de grupo por equipe: todos da equipe seguem os mesmos dias, cada um na equipe escolhida, regras e mínimo cumpridos', () => {
  const emps = team(9, 3);
  // Equipe 1: e0, e1, e2 · Equipe 2: e3, e4, e5 · Equipe 3: e6, e7, e8 (escolha manual, fora da ordem automática).
  const linhas = { e0: 0, e1: 0, e2: 0, e3: 1, e4: 1, e5: 1, e6: 2, e7: 2, e8: 2 };
  for (const regime of ['semanal', 'ciclo']) withPolicy({ regime }, () => {
    const g = grupo(emps, { padrao: EQUIPES, porEquipe: true, linhas, separar: true, minimo: Array(7).fill(3) });
    assert.equal(g.porEquipe, true);
    assert.equal(g.separar, false);                                    // separar não vale por equipe
    assert.deepEqual(g.atribuicao.map(a => [a.linha, a.desloc]), emps.map((_, i) => [Math.floor(i / 3), 0]));
    assert.deepEqual(g.mesmaLinha, []);
    // O desenho de cada um é o da própria equipe (mesmo dia da semana, sem deslocamento).
    const r = ativa(g);
    for (const [pi] of emps.entries()) for (const [i, d] of r.days.entries()) {
      const want = g.desenho(pi, i);
      if (want) assert.equal(want, EQUIPES.dias[Math.floor(pi / 3)][(i + 0) % 7] === '1' ? 'T' : 'F');
    }
    // Quase todos os dias seguem a equipe; o resto é o que as regras e o mínimo exigem.
    const dias = r.days.filter(d => d.inPeriod).length * emps.length, desvios = g.desvios[g.ativa].flat().length;
    assert.ok(desvios < dias * 0.25, `${regime}: ${desvios} de ${dias}`);
    // A equipe folga junta: mesmo quando uma regra muda o dia de alguém (domingos da mulher, 9º DSR), os outros da
    // equipe acompanham. Dias com a equipe dividida (uns de folga, outros trabalhando): quase nenhum.
    const divididos = [0, 1, 2].reduce((n, t) => n + r.days.filter((d, i) => d.inPeriod && (f => f > 0 && f < 3)([0, 1, 2].filter(j => r.codes[t * 3 + j][i] === 'F').length)).length, 0);
    assert.ok(divididos <= 4, `${regime}: ${divididos} dias com equipe dividida`);
    assert.deepEqual(g.equipes, [[0, 1, 2], [3, 4, 5], [6, 7, 8]]);
    assert.equal(check(g).errors, 0);
    assert.equal(faltas(g), 0, regime);
    assert.ok(dsrOk(g, r));
    assert.ok(domingosDsr(r).every(n => n >= 1));
  })();
  // Sem escolha manual: divididos na ordem (1º na Equipe 1, 2º na Equipe 2...), sem deslocamento.
  assert.deepEqual(atribuirLinhas(EQUIPES, emps, {}, { porEquipe: true }).map(a => [a.linha, a.desloc]), emps.map((_, i) => [i % 3, 0]));
});

test('Padrão de grupo por equipe: textos e avisos falam de equipe', withPolicy({ regime: 'semanal' }, () => {
  const g = grupo(team(2), { padrao: { pessoas: 3, semanas: 1, dias: ['1111111', '1111100', '1111100'] }, porEquipe: true });
  const textos = g.feas.conflitos.map(c => c.texto).join(' | ');
  assert.match(textos, /Desenho: Equipe 1: sem nenhuma folga/);
  assert.match(textos, /O desenho tem 3 equipes e foram escolhidos 2 funcionário\(s\): as equipes 3 ficam sem ninguém/);
  assert.doesNotMatch(textos, /Pessoa \d/);
}));

test('tela do Padrão de grupo: modo "Por equipe" (quantas equipes, quem é de cada uma, dias da equipe)', () => {
  const html = read('index.html'), page = read('js/generator-page.js');
  assert.match(html, /<input type="radio" name="gpModo" value="linha" checked>/);
  assert.match(html, /<input type="radio" name="gpModo" value="equipe">/);
  for (const id of ['grTitle', 'grHint', 'grPeopleLabel', 'grGridHint', 'gpStep3Title', 'grAutoHint', 'gpSepararBox']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(page, /porEquipe: GP\.porEquipe/);
  assert.match(page, /grPeopleLabel: 'Equipes'/);
  assert.match(page, /gpStep3Title: 'Quem é de cada equipe'/);
  assert.match(page, /Pessoas trabalhando/);
  assert.match(page, /\$\('#gpSepararBox'\)\.hidden = GP\.porEquipe/);
});

test('tela do Padrão de grupo: mínimo por dia (padrão 1) lido só pela modalidade', () => {
  const html = read('index.html'), page = read('js/generator-page.js');
  assert.match(html, /id="gpMinAll"/);
  assert.match(html, /id="gpMinDays"/);
  assert.match(html, /regras obrigatórias → mínimo de pessoas por dia → dias já lançados e ajustes → desenho/);
  assert.match(page, /minimo: \[1, 1, 1, 1, 1, 1, 1\]/);
  assert.match(page, /minimo: \[\.\.\.GP\.minimo\]/);
});

test('tela do Padrão de grupo: opção "não deixar folgas no mesmo dia" lida só pela modalidade', () => {
  const html = read('index.html'), page = read('js/generator-page.js');
  assert.match(html, /<input type="checkbox" id="gpSeparar"[^>]*> Não deixar folgas no mesmo dia para quem segue a mesma linha/);
  assert.match(page, /separar: \$\('#gpSeparar'\)\.checked/);
  assert.match(page, /atribuirLinhas\(p, team, GP\.linhas, \{ separar: \$\('#gpSeparar'\)\.checked, porEquipe: eq \}\)/);
  assert.match(page, /\$\('#gpSeparar'\)\.addEventListener\('change', \(\) => renderGroup\(\)\)/);
});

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
  assert.match(page, /executar: \(base, conf\) => gerarPorGrupo\(\{ \.\.\.base, padrao: conf\.padrao, inicio: conf\.inicio, linhas: conf\.linhas, separar: conf\.separar, porEquipe: conf\.porEquipe, minimo: conf\.minimo, prefs: conf\.prefs \}\)/);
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

test('Padrão de grupo por equipe: sem escolha manual, todos do mesmo setor/equipe do cadastro ficam na mesma equipe e folgam juntos', withPolicy({ regime: 'semanal' }, () => {
  // Setores fictícios; a lista vem em ordem de nome, com os setores misturados.
  const setores = ['SETOR B', 'SETOR A', 'SETOR B', 'SETOR A', 'SETOR B', 'SETOR A', 'SETOR B', 'SETOR A'];
  const emps = team(8, 2).map((e, i) => ({ ...e, equipe: setores[i] }));
  // Setores em ordem alfabética: SETOR A → Equipe 1, SETOR B → Equipe 2 (antes: 1º na Equipe 1, 2º na Equipe 2...).
  assert.deepEqual(linhasAutomaticas(EQUIPES, emps, { porEquipe: true }), setores.map(s => s === 'SETOR A' ? 0 : 1));
  assert.deepEqual(atribuirLinhas(EQUIPES, emps, {}, { porEquipe: true }).map(a => [a.linha, a.desloc]), setores.map(s => [s === 'SETOR A' ? 0 : 1, 0]));
  // Por pessoa continua na ordem; escolha manual continua valendo; sem setor no cadastro, na ordem.
  assert.deepEqual(linhasAutomaticas(EQUIPES, emps), emps.map((_, i) => i % 3));
  assert.deepEqual(atribuirLinhas(EQUIPES, emps, { e0: 2 }, { porEquipe: true })[0].linha, 2);
  assert.deepEqual(linhasAutomaticas(EQUIPES, team(4), { porEquipe: true }), [0, 1, 2, 0]);
  // Mais setores que equipes: os setores dão a volta, e cada setor continua inteiro numa equipe.
  const quatro = team(8).map((e, i) => ({ ...e, equipe: 'S' + (i % 4) }));
  assert.deepEqual(linhasAutomaticas(EQUIPES, quatro, { porEquipe: true }), quatro.map((_, i) => i % 4 % 3));

  // Um setor só, num desenho de 2 equipes (o padrão da tela): todos na Equipe 1, com as mesmas folgas em todos os dias.
  const unico = team(6, 2).map(e => ({ ...e, equipe: 'SETOR A' }));
  const g = grupo(unico, { padrao: { pessoas: 2, semanas: 1, dias: ['1111100', '0011111'] }, porEquipe: true }), r = ativa(g);
  assert.ok(g.atribuicao.every(a => a.linha === 0));
  const divididos = r.days.filter((d, i) => d.inPeriod && new Set(r.codes.map(row => row[i])).size > 1).map(d => d.key);
  assert.deepEqual(divididos, []);
  assert.equal(check(g).errors, 0);
  assert.ok(dsrOk(g, r));
  // A tela mostra a equipe automática pela mesma regra.
  const page = read('js/generator-page.js');
  assert.match(page, /const auto = linhasAutomaticas\(p, team, \{ porEquipe: eq \}\);/);
  assert.match(page, /const linhaAuto = auto\[k\], escolhida = GP\.linhas\[e\.id\];/);
  assert.match(page, /todos do mesmo setor\/equipe do cadastro ficam na mesma equipe e folgam juntos/);
}));
