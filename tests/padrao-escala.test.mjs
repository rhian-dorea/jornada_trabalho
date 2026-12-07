import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizarDias, validarPadrao, descreverPadrao, diasTrabalho, ciclosFuturos, projetarPadrao, prepararPublicacao,
  contarMudancas, itensParaLimpar, validarPeriodoLimpeza, PADRAO_REGRAS, normalizarRodizio, semanaDoRodizio, validarRodizio,
  descreverRodizio, rodizioDeLancamentos } from '../js/padrao-escala.js';
import { dateKey, isWork } from '../js/scheduler.js?v=aviso-6-seguidos';
import { setDsrPolicy, DEFAULT_POLICY } from '../js/schedule-policy.js?v=analise-ciclo';
import { setCompanyHolidays } from '../js/holidays.js?v=20261205-1';

const d = s => new Date(`${s}T12:00:00`);
const ana = { id: 'a', name: 'Ana', sexo: 'F' }, bruno = { id: 'b', name: 'Bruno', sexo: 'M' };
const records = map => (id, key) => map[`${id}|${key}`] || '';
const codeOn = (p, id, key) => p.codes[p.employees.findIndex(e => e.id === id)][p.days.findIndex(x => x.key === key)];
const fillOn = (p, id, key) => p.fill[p.employees.findIndex(e => e.id === id)][p.days.findIndex(x => x.key === key)];

test('padrão: normaliza, valida (1 a 5 dias) e descreve', () => {
  setDsrPolicy(DEFAULT_POLICY);
  assert.equal(normalizarDias([1, 1, 1, 1, 1, 0, 0]), '1111100');
  assert.equal(normalizarDias([true, false, true, false, true, false, false]), '1010100');
  assert.equal(normalizarDias('11111'), null);
  assert.equal(diasTrabalho('0111110'), 5);
  assert.deepEqual(validarPadrao('1111100').erros, []);
  assert.match(validarPadrao('1111110').erros[0], /No máximo 5 dias/);
  assert.match(validarPadrao('0000000').erros[0], /ao menos 1 dia/);
  assert.equal(descreverPadrao('1111100'), 'Seg–Sex');
  assert.equal(descreverPadrao('0111110'), 'Ter–Sáb');
  assert.equal(descreverPadrao('1010100'), 'Seg, Qua, Sex');
  assert.equal(PADRAO_REGRAS.ciclosAFrente, 3);
});

test('3 ciclos depois do atual (16 a 15)', () => {
  setDsrPolicy(DEFAULT_POLICY);
  const list = ciclosFuturos(d('2026-12-07')).map(c => [dateKey(c.start), dateKey(c.end)]);
  assert.deepEqual(list, [['2026-12-16', '2027-01-15'], ['2027-01-16', '2027-02-15'], ['2027-02-16', '2027-03-15']]);
  // No próprio dia 16 o ciclo atual já é o novo: preenche os 3 seguintes a ele.
  assert.deepEqual(dateKey(ciclosFuturos(d('2026-12-16'))[0].start), '2027-01-16');
});

test('Seg–Sex: trabalha nos dias marcados, feriado vira feriado e só preenche dias vazios', () => {
  setDsrPolicy(DEFAULT_POLICY); setCompanyHolidays([]);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  const registro = records({ 'b|2026-12-16': 'F', 'b|2026-12-21': 'F' });
  const p = projetarPadrao({ employees: [bruno], padroes: new Map([['b', '1111100']]), start: first.start, end: last.end, registro });
  assert.equal(codeOn(p, 'b', '2026-12-17'), 'T');            // quinta
  assert.equal(codeOn(p, 'b', '2026-12-19'), 'F');            // sábado
  assert.equal(codeOn(p, 'b', '2026-12-25'), 'H');            // Natal (sexta) → feriado não trabalhado
  assert.equal(codeOn(p, 'b', '2026-12-16'), 'F');            // lançamento existente é mantido
  assert.equal(fillOn(p, 'b', '2026-12-16'), false);
  assert.equal(fillOn(p, 'b', '2026-12-17'), true);
  assert.equal(fillOn(p, 'b', '2026-12-14'), false);          // antes do período: não publica
  const out = prepararPublicacao(p, { registro });
  assert.equal(out.bloqueados.length, 0);
  assert.ok(out.itens.every(x => x.data >= '2026-12-16' && x.data <= '2027-03-15'));
  assert.ok(!out.itens.some(x => x.data === '2026-12-16' || x.data === '2026-12-21'));
  assert.equal(out.itens.find(x => x.data === '2026-12-25').situacao, 'feriado');
  assert.equal(out.itens.find(x => x.data === '2026-12-17').situacao, 'trabalho');
  assert.equal(out.itens.length, 90 - 2);                     // 16/12 a 15/03 = 90 dias, menos os 2 já lançados
});

test('domingo: mulher alterna, homem folga um domingo a cada 4', () => {
  setDsrPolicy(DEFAULT_POLICY); setCompanyHolidays([]);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  const padroes = new Map([['a', '0011111'], ['b', '0011111']]); // Qua–Dom
  const p = projetarPadrao({ employees: [ana, bruno], padroes, start: first.start, end: last.end });
  const sundays = p.days.filter(x => x.dow === 6 && x.inPeriod).map(x => x.key);
  const worked = id => sundays.map(k => isWork(codeOn(p, id, k)));
  for (let i = 1; i < sundays.length; i++) assert.ok(!(worked('a')[i] && worked('a')[i - 1]), 'Ana em 2 domingos seguidos: ' + sundays[i]);
  let run = 0;
  for (const w of worked('b')) { run = w ? run + 1 : 0; assert.ok(run < 4, 'Bruno com 4 domingos seguidos'); }
  const out = prepararPublicacao(p);
  assert.equal(out.bloqueados.length, 0, JSON.stringify(out.bloqueados));
});

test('feriado no dia de folga: a semana ganha outra folga para manter 2 DSR', () => {
  setDsrPolicy(DEFAULT_POLICY);
  setCompanyHolidays([{ data: '2027-01-23', nome: 'Feriado de teste' }]); // sábado
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  const p = projetarPadrao({ employees: [bruno], padroes: new Map([['b', '1111100']]), start: first.start, end: last.end });
  const week = ['2027-01-18', '2027-01-19', '2027-01-20', '2027-01-21', '2027-01-22', '2027-01-23', '2027-01-24'];
  const codes = week.map(k => codeOn(p, 'b', k));
  assert.equal(codes[5], 'H');
  assert.equal(codes.filter(c => c === 'F').length, 2);
  assert.equal(codes[4], 'F');                                // sexta, vizinha das folgas
  assert.equal(p.ajustes[0].semanas, 1);
  assert.equal(prepararPublicacao(p).bloqueados.length, 0);
  setCompanyHolidays([]);
});

test('lançamento existente que quebra a regra bloqueia só aquela pessoa', () => {
  setDsrPolicy(DEFAULT_POLICY); setCompanyHolidays([]);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  // Bruno já tem trabalho lançado no sábado e no domingo: a semana fica sem nenhum DSR.
  const registro = records({ 'b|2027-01-02': 'T', 'b|2027-01-03': 'T' });
  const p = projetarPadrao({ employees: [ana, bruno], padroes: new Map([['a', '1111100'], ['b', '1111100']]), start: first.start, end: last.end, registro });
  const out = prepararPublicacao(p, { registro });
  assert.deepEqual(out.bloqueados.map(x => x.funcionario.id), ['b']);
  assert.ok(out.itens.length > 0 && out.itens.every(x => x.funcionario_id === 'a'));
});

test('quem não tem padrão fica de fora', () => {
  setDsrPolicy(DEFAULT_POLICY);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  const p = projetarPadrao({ employees: [ana, bruno], padroes: new Map([['a', '1111100']]), start: first.start, end: last.end });
  assert.deepEqual(p.employees.map(e => e.id), ['a']);
});

test('dias fixos (sobrescrever): troca os lançamentos do período, mantém os de fora e conta as mudanças', () => {
  setDsrPolicy(DEFAULT_POLICY); setCompanyHolidays([]);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  // Bruno tinha Seg–Sex lançado na semana de 04 a 10/01 e trabalho em 14 e 15/12 (ciclo atual, fora do período).
  const registro = records({ 'b|2027-01-04': 'T', 'b|2027-01-05': 'T', 'b|2027-01-06': 'T', 'b|2027-01-07': 'T', 'b|2027-01-08': 'T',
    'b|2027-01-09': 'F', 'b|2027-01-10': 'F', 'b|2026-12-14': 'T', 'b|2026-12-15': 'T' });
  const padroes = new Map([['b', '0011111']]); // passa a trabalhar Qua–Dom
  const kept = projetarPadrao({ employees: [bruno], padroes, start: first.start, end: last.end, registro });
  assert.equal(codeOn(kept, 'b', '2027-01-04'), 'T');                       // sem sobrescrever: mantém
  const p = projetarPadrao({ employees: [bruno], padroes, start: first.start, end: last.end, registro, sobrescrever: true });
  assert.equal(codeOn(p, 'b', '2027-01-04'), 'F');                          // segunda vira folga
  assert.equal(codeOn(p, 'b', '2027-01-09'), 'T');                          // sábado vira trabalho
  assert.equal(fillOn(p, 'b', '2027-01-04'), true);
  assert.equal(codeOn(p, 'b', '2026-12-14'), 'T');                          // fora do período: continua como está
  assert.equal(fillOn(p, 'b', '2026-12-14'), false);
  const out = prepararPublicacao(p, { registro });
  assert.equal(out.bloqueados.length, 0, JSON.stringify(out.bloqueados));
  assert.equal(out.itens.length, 90);                                       // todos os dias do período
  const m = contarMudancas(out.itens, registro);
  assert.equal(m.novos + m.alterados + m.iguais, 90);
  assert.equal(m.novos, 83);
  assert.ok(m.alterados >= 3 && m.iguais >= 1, JSON.stringify(m));
});

test('limpar escala: remove só os lançamentos dos selecionados no período; nunca dias passados', () => {
  const rows = [
    { funcionario_id: 'a', data: '2026-12-06', situacao: 'trabalho' },
    { funcionario_id: 'a', data: '2026-12-07', situacao: 'folga' },
    { funcionario_id: 'a', data: '2027-01-10', situacao: 'feriado' },
    { funcionario_id: 'b', data: '2026-12-20', situacao: 'trabalho' },
    { funcionario_id: 'c', data: '2026-12-20', situacao: 'trabalho' }];
  assert.deepEqual(itensParaLimpar(rows, ['a', 'b'], '2026-12-07', '2026-12-31'), [
    { funcionario_id: 'a', data: '2026-12-07', situacao: '' }, { funcionario_id: 'b', data: '2026-12-20', situacao: '' }]);
  const hoje = '2026-12-07';
  assert.equal(validarPeriodoLimpeza('2026-12-07', '2027-03-15', hoje), '');
  assert.match(validarPeriodoLimpeza('2026-12-06', '2026-12-31', hoje), /antes de hoje/);
  assert.match(validarPeriodoLimpeza('2026-12-20', '2026-12-10', hoje), /antes do início/);
  assert.match(validarPeriodoLimpeza('2026-12-07', '2028-01-01', hoje), /366 dias/);
  assert.match(validarPeriodoLimpeza('', '2026-12-31', hoje), /Informe/);
});

test('migração 023: limite de 5 dias e mesma permissão de lançar escala', () => {
  const sql = readFileSync(new URL('../sql/023_padrao_escala.sql', import.meta.url), 'utf8');
  assert.match(sql, /length\(replace\(dias, '0', ''\)\) between 1 and 5/);
  assert.match(sql, /pode_gerir_funcionario\(v_func\.equipe, v_func\.gestor_id\)/);
  assert.match(sql, /using \(exists\(select 1 from public\.funcionarios f where f\.id = funcionario_id\s+and public\.pode_ver_funcionario/);
});

test('ciclo inteiro: rodízio de semanas se repete nos ciclos seguintes, mantendo o dia da semana', () => {
  setDsrPolicy(DEFAULT_POLICY); setCompanyHolidays([]);
  const ciclos = ciclosFuturos(d('2026-12-07'), 6);
  assert.equal(ciclos.length, 6);
  assert.deepEqual([dateKey(ciclos[5].start), dateKey(ciclos[5].end)], ['2027-05-16', '2027-06-15']);
  // Semana 1 começa na segunda 14/12/2026. S1 Seg–Sex, S2 Ter–Sáb, S3 Qua–Sáb.
  const rodizio = { semanas: ['1111100', '0111110', '0011110'], inicio: '2026-12-14' };
  assert.deepEqual(normalizarRodizio(rodizio), rodizio);
  assert.equal(normalizarRodizio({ ...rodizio, inicio: '2026-12-15' }), null);          // precisa ser segunda
  assert.equal(normalizarRodizio({ semanas: [], inicio: '2026-12-14' }), null);
  assert.equal(semanaDoRodizio(rodizio, d('2026-12-20')), 0);
  assert.equal(semanaDoRodizio(rodizio, d('2026-12-21')), 1);
  assert.equal(semanaDoRodizio(rodizio, d('2027-01-04')), 0);                         // volta para a semana 1
  assert.equal(semanaDoRodizio(rodizio, d('2027-06-14')), (26 % 3));
  const p = projetarPadrao({ employees: [bruno], padroes: new Map([['b', rodizio]]), start: ciclos[0].start, end: ciclos[5].end, sobrescrever: true });
  assert.equal(codeOn(p, 'b', '2026-12-19'), 'F');   // S1 sábado folga
  assert.equal(codeOn(p, 'b', '2026-12-26'), 'T');   // S2 sábado trabalha
  assert.equal(codeOn(p, 'b', '2026-12-28'), 'F');   // S3 segunda folga
  assert.equal(codeOn(p, 'b', '2027-01-04'), 'T');   // S1 de novo
  // 6 ciclos à frente: 07/06/2027 está 25 semanas depois de 14/12 → S2 (Ter–Sáb): segunda folga, terça trabalha.
  assert.equal(semanaDoRodizio(rodizio, d('2027-06-07')), 1);
  assert.equal(codeOn(p, 'b', '2027-06-07'), 'F');
  assert.equal(codeOn(p, 'b', '2027-06-08'), 'T');
  const out = prepararPublicacao(p);
  assert.equal(out.bloqueados.length, 0, JSON.stringify(out.bloqueados));
  assert.equal(out.itens.length, p.days.filter(x => x.inPeriod).length);
  assert.match(descreverRodizio(rodizio.semanas), /^Rodízio de 3 semanas: S1 Seg–Sex · S2 Ter–Sáb · S3 Qua–Sáb$/);
});

test('ciclo inteiro: conferência do rodízio (5 dias por semana, 7 seguidos na virada, 6 seguidos só avisa)', () => {
  assert.deepEqual(validarRodizio(['1111100', '0111110']).erros, []);
  assert.match(validarRodizio(['1111110']).erros[0], /Semana 1: no máximo 5/);
  assert.match(validarRodizio(['0000000', '0000000']).erros[0], /ao menos 1 dia/);
  // Qua–Dom seguido de Seg–Sex: 10 dias seguidos (5 + 5) → erro.
  assert.match(validarRodizio(['0011111', '1111100']).erros[0], /10 dias seguidos/);
  // Da última semana para a primeira (o rodízio recomeça): S2 Qua–Dom + S1 Seg–Ter = 7 seguidos.
  assert.match(validarRodizio(['1100000', '0011111']).erros[0], /7 dias seguidos/);
  // Exatamente 6 seguidos: aviso.
  assert.deepEqual(validarRodizio(['0001111', '1100000']).erros, []);
  assert.match(validarRodizio(['0001111', '1100000']).avisos[0], /6 dias seguidos/);
});

test('ciclo inteiro: copiar os lançamentos de um ciclo vira o rodízio (trabalho = 1)', () => {
  const rec = { '2026-12-14': 'T', '2026-12-15': 'T', '2026-12-16': 'F', '2026-12-25': 'H', '2026-12-26': 'T' };
  const semanas = rodizioDeLancamentos({ registro: (_id, k) => rec[k] || '', id: 'b', start: d('2026-12-16'), end: d('2027-01-15') });
  assert.equal(semanas.length, 5);                     // 14/12 a 17/01: 5 semanas
  assert.equal(semanas[0], '1100000');
  assert.equal(semanas[1], '0000010');                 // feriado 25/12 conta como folga
  assert.deepEqual(semanas.slice(2), ['0000000', '0000000', '0000000']);
});
