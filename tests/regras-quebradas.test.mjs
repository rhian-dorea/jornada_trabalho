// Tabela "Regras quebradas" da página de escalas: quem quebra regra no ciclo exibido. Dados fictícios.
// Ciclo de teste de 01 a 31/03/2027 (passado direto à conferência): começa numa segunda, domingos 07, 14, 21 e 28, sem feriado nacional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDsrPolicy, getDsrPolicy, policyDoRegime, activeCycleTarget } from '../js/schedule-policy.js?v=ciclo-mes';
import { periodDsr } from '../js/monthly-dsr.js?v=ciclo-mes';
import { setCompanyHolidays } from '../js/holidays.js?v=20261205-1';
import { regrasQuebradas } from '../js/regras-quebradas.js?v=regras-quebradas';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const date = (y, m, d) => new Date(y, m - 1, d);
const dm = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
const marco = { start: date(2027, 3, 1), end: date(2027, 3, 31) };
const ana = { id: 'a', name: 'Ana Teste', sex: 'F' }, beto = { id: 'b', name: 'Beto Teste', sex: 'M' };

// Escala de uma pessoa: code(d) → 'T' | 'F' | 'H' | 'V' | ''.
function conferir(employee, code, cycle = marco) {
  const statusAt = (id, d) => (id === employee.id ? code(d) : '');
  const isWorking = (id, d) => statusAt(id, d) === 'T';
  const restrictionsAt = () => [];
  const policy = getDsrPolicy();
  const cycleTarget = policy.regime === 'ciclo' ? activeCycleTarget(cycle.start, cycle.end, policy) : null;
  const dsr = periodDsr(employee, cycle.start, cycle.end, statusAt, restrictionsAt, { cycleTarget });
  return regrasQuebradas(employee, cycle, { statusAt, isWorking, restrictionsAt, dsr });
}
const fimDeSemana = d => (d.getDay() === 0 || d.getDay() === 6 ? 'F' : 'T');
const comPolitica = (value, fn) => () => { setDsrPolicy({ metaDez: 'off', ...value }); setCompanyHolidays([]); try { fn(); } finally { setDsrPolicy({}); } };

test('escala certa (sábado e domingo de DSR): nenhuma regra quebrada', comPolitica({}, () => {
  assert.deepEqual(conferir(ana, fimDeSemana), []);
  assert.deepEqual(conferir(beto, fimDeSemana), []);
}));

test('mulher em 2 domingos seguidos: erro com o segundo domingo', comPolitica({}, () => {
  // Trabalha nos domingos 14 e 21; folga na terça dessas semanas para manter 2 DSR por semana.
  const code = d => {
    const dia = d.getDate(), mes = d.getMonth() + 1;
    if (mes === 3 && (dia === 14 || dia === 21)) return 'T';
    if (mes === 3 && (dia === 9 || dia === 16)) return 'F';
    return fimDeSemana(d);
  };
  const r = conferir(ana, code);
  assert.equal(r.length, 1);
  assert.equal(r[0].nivel, 'erro');
  assert.match(r[0].regra, /Mulher trabalhando 2 domingos seguidos \(CLT, art\. 386\)/);
  assert.deepEqual(r[0].datas.map(dm), ['21/03']);
  // Homem com a mesma escala: nada (homem pode trabalhar domingos seguidos).
  assert.deepEqual(conferir(beto, code), []);
}));

test('sem DSR em domingo no ciclo: erro com os domingos trabalhados; homem com 4 domingos seguidos: aviso', comPolitica({}, () => {
  // Trabalha todos os domingos; DSR no sábado e na quarta (2 por semana). Antes de março, folgava no domingo.
  const code = d => d.getMonth() + 1 !== 3 ? fimDeSemana(d) : d.getDay() === 6 || d.getDay() === 3 ? 'F' : 'T';
  const r = conferir(beto, code);
  const semDomingo = r.find(x => /Nenhum DSR em domingo no ciclo/.test(x.regra));
  assert.ok(semDomingo, 'erro do domingo');
  assert.equal(semDomingo.nivel, 'erro');
  assert.deepEqual(semDomingo.datas.map(dm), ['07/03', '14/03', '21/03', '28/03']);
  const aviso = r.find(x => x.nivel === 'aviso');
  assert.match(aviso.regra, /4 ou mais domingos seguidos trabalhados \(Portaria MTE 2\.041\/2026, art\. 5º/);
  assert.deepEqual(aviso.datas.map(dm), ['28/03']);
  // Erros vêm antes dos avisos.
  assert.equal(r.at(-1).nivel, 'aviso');
  // Mulher com a mesma escala: também 2 domingos seguidos.
  assert.ok(conferir(ana, code).some(x => /Mulher trabalhando 2 domingos seguidos/.test(x.regra)));
}));

test('domingo ainda sem lançamento ou de férias: não cobra o DSR em domingo', comPolitica({}, () => {
  const trabalha = d => d.getMonth() + 1 !== 3 ? fimDeSemana(d) : d.getDay() === 6 || d.getDay() === 3 ? 'F' : 'T';
  // O domingo 28 ainda está vazio: pode virar o DSR.
  assert.ok(!conferir(beto, d => (d.getMonth() + 1 === 3 && d.getDate() === 28 ? '' : trabalha(d))).some(x => /domingo no ciclo/.test(x.regra)));
  // De férias em todos os domingos: não há domingo possível.
  assert.ok(!conferir(beto, d => (d.getMonth() + 1 === 3 && d.getDay() === 0 ? 'V' : trabalha(d))).some(x => /domingo no ciclo/.test(x.regra)));
}));

test('7 dias seguidos de trabalho e semana com menos de 2 DSR: erros', comPolitica({}, () => {
  // Semana de 15 a 21/03 inteira trabalhada (sábado 13 e domingo 14 de DSR antes).
  const code = d => (d.getMonth() + 1 === 3 && d.getDate() >= 15 && d.getDate() <= 21 ? 'T' : fimDeSemana(d));
  const r = conferir(beto, code);
  const seguidos = r.find(x => /7 ou mais dias seguidos/.test(x.regra));
  // A sequência segue de segunda 22 a sexta 26 (12 dias seguidos): do 7º dia em diante.
  assert.deepEqual(seguidos.datas.map(dm), ['21/03', '22/03', '23/03', '24/03', '25/03', '26/03']);
  const semana = r.find(x => /^Semana de 15\/03 a 21\/03 com 0 DSR \(mínimo 2/.test(x.regra));
  assert.ok(semana, 'semana sem DSR');
  assert.equal(semana.sugestao, 'Lance 2 DSR nessa semana.');
}));

test('semana ainda sem lançamento completo: não conta como DSR faltando', comPolitica({}, () => {
  // Semana de 22 a 28/03 só com segunda a quarta lançadas.
  const code = d => (d.getMonth() + 1 === 3 && d.getDate() >= 25 && d.getDate() <= 28 ? '' : fimDeSemana(d));
  assert.deepEqual(conferir(beto, code), []);
}));

test('regime compensatório: DSR do ciclo abaixo do mínimo (31 × 2 ÷ 7 → 9) é erro; sem mínimo por semana', comPolitica(
  policyDoRegime('compensatorio', { ...getDsrPolicy(), cycleStartDay: 1 }), () => {
  // 8 DSR no mês (os sábados e domingos), com uma semana sem DSR nenhum: só falta 1 no mês.
  const oito = d => (d.getMonth() + 1 === 3 && d.getDate() >= 15 && d.getDate() <= 19 ? 'T' : fimDeSemana(d));
  const r = conferir(beto, d => (d.getMonth() + 1 === 3 && (d.getDate() === 20 || d.getDate() === 21) ? 'T' : d.getMonth() + 1 === 3 && d.getDate() === 31 ? 'F' : oito(d)));
  const mes = r.find(x => /Faltam \d+ DSR no ciclo \(regime compensatório: mínimo de 9\)/.test(x.regra));
  assert.ok(mes, JSON.stringify(r.map(x => x.regra)));
  assert.ok(!r.some(x => /^Semana de/.test(x.regra)), 'sem mínimo por semana');
  // 9 DSR: certo.
  assert.ok(!conferir(beto, d => (d.getMonth() + 1 === 3 && d.getDate() === 31 ? 'F' : fimDeSemana(d))).some(x => /DSR no ciclo/.test(x.regra)));
}));

test('página de escalas: aviso e tabela "Regras quebradas" embaixo da escala', () => {
  const html = read('index.html'), app = read('js/app.js'), css = read('css/style.css');
  // Logo depois da escala (#view): o aviso (#alerts), a tabela e a análise individual (#monthSummary); nada no topo.
  assert.match(html, /<div id="view"><\/div>\s*<section class="alerts" id="alerts"[^>]*><\/section>\s*<section id="ruleBreaks" class="month-summary rule-breaks"[^>]*><\/section>\s*<section id="monthSummary"/);
  assert.ok(html.indexOf('id="alerts"') > html.indexOf('id="view"'), 'aviso embaixo da escala');
  assert.match(css, /\.schedule-panel \.alerts:not\(:empty\) \+ \.rule-breaks \{ margin-top: 10px; \}/);
  assert.match(html, /app\.js\?v=[\w-]+/);
  assert.match(html, /style\.css\?v=[\w-]+/);
  assert.match(app, /import \{ regrasQuebradas \} from '\.\/regras-quebradas\.js\?v=regras-quebradas';/);
  assert.match(app, /function renderRuleBreaks\(\)\{/);
  assert.match(app, /<h3>Regras quebradas · '\+esc\(period\)\+'<\/h3>/);
  assert.match(app, /<th scope="col">Funcionário<\/th><th scope="col">Situação<\/th><th scope="col">Regra quebrada<\/th><th scope="col">Datas<\/th><th scope="col">Como corrigir<\/th>/);
  // Clicar na data abre o dia do funcionário.
  assert.match(app, /\$\('#ruleBreaks'\)\.addEventListener\('click',ev=>\{const b=ev\.target\.closest\('\[data-rb-d\]'\);if\(b\)openDay\(b\.dataset\.rbD,b\.dataset\.rbE\)\}\);/);
  // O aviso aponta para a tabela logo abaixo dele.
  assert.match(app, /<strong>Regras quebradas em '\+esc\(rb\.period\)\+'<\/strong>/);
  assert.match(app, /<a href="#ruleBreaks">ver os detalhes na tabela abaixo<\/a>/);
  assert.match(css, /\.rb-tag\.rb-erro \{ background: var\(--dgb\); color: var\(--dg\); \}/);
});
