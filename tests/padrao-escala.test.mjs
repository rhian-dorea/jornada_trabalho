import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizarDias, validarPadrao, descreverPadrao, diasTrabalho, ciclosFuturos, projetarPadrao, prepararPublicacao,
  PADRAO_REGRAS } from '../js/padrao-escala.js';
import { dateKey, isWork } from '../js/scheduler.js?v=ciclo-sem-fds-3';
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

test('migração 023: limite de 5 dias e mesma permissão de lançar escala', () => {
  const sql = readFileSync(new URL('../sql/023_padrao_escala.sql', import.meta.url), 'utf8');
  assert.match(sql, /length\(replace\(dias, '0', ''\)\) between 1 and 5/);
  assert.match(sql, /pode_gerir_funcionario\(v_func\.equipe, v_func\.gestor_id\)/);
  assert.match(sql, /using \(exists\(select 1 from public\.funcionarios f where f\.id = funcionario_id\s+and public\.pode_ver_funcionario/);
});
