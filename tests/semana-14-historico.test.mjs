// Semana de 14/12/2026 no Gerar escala: os dias trabalhados antes do ciclo (escala 6×1 até 13/12) podem obrigar o DSR
// logo na 1ª semana. O site explica quem e por quê, e no Padrão de grupo o DSR obrigatório cai perto das folgas do desenho.
// Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setDsrPolicy, cycleFor } from '../js/schedule-policy.js?v=ciclo-14';
import { gerarAutomatica, gerarPorGrupo } from '../js/modalidades-escala.js?v=semana-14';
import { validateSchedule } from '../js/scheduler.js?v=semana-14';
import { setCompanyHolidays } from '../js/holidays.js?v=20261205-1';

const date = (y, m, d) => new Date(y, m - 1, d);
const team = (n, women) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, nome: 'Pessoa ' + i, sexo: i < women ? 'F' : 'M', ativo: true }));
// 6×1 de 01 a 13/12: e0 folga no domingo, e1 na segunda, e2 na terça...
const hist = (id, d) => d >= date(2026, 12, 14) ? '' : d.getDay() === (+id.slice(1) % 7) ? 'F' : 'T';
const ativa = g => g.lista[g.ativa].result;
const semana1 = (r, pi) => r.codes[pi].slice(0, 7).join('');
const comPolitica = fn => () => { setDsrPolicy({}); setCompanyHolidays([]); try { fn(); } finally { setDsrPolicy({}); } };

test('semana de 14/12: aviso com quem tem DSR obrigatório pelos dias trabalhados antes do ciclo', comPolitica(() => {
  const g = gerarAutomatica({ employees: team(6, 2), ...cycleFor(date(2026, 12, 20)), ops: '1111111', cobertura: { modo: 'off' }, history: hist, from: '2026-12-14' });
  const info = g.feas.conflitos.filter(x => x.tipo === 'historico');
  assert.equal(info.length, 1);
  assert.equal(info[0].categoria, 'info');
  assert.match(info[0].texto, /^Semana de 14\/12: 5 pessoas têm DSR obrigatório/);
  assert.match(info[0].texto, /Pessoa 1 \(trabalhou de 08\/12 a 13\/12, DSR até 14\/12; trabalhou no domingo 13\/12, DSR no domingo 20\/12\)/);
  assert.match(info[0].texto, /Pessoa 2 \(trabalhou de 09\/12 a 13\/12, DSR até 15\/12\)/);
  assert.ok(!/Pessoa 0/.test(info[0].texto));
  assert.equal(validateSchedule({ ...ativa(g), ops: '1111111', cycleTarget: g.target }).errors, 0);
  // Sem nada lançado antes: sem aviso.
  const limpo = gerarAutomatica({ employees: team(6, 2), ...cycleFor(date(2026, 12, 20)), ops: '1111111', cobertura: { modo: 'off' }, from: '2026-12-14' });
  assert.equal(limpo.feas.conflitos.filter(x => x.tipo === 'historico').length, 0);
}));

test('padrão de grupo: o DSR obrigatório da 1ª semana fica perto das folgas do desenho; sem histórico, segue o desenho', comPolitica(() => {
  const padrao = { pessoas: 2, semanas: 1, dias: ['1111100', '1100111'] }, base = { employees: team(6, 2), padrao, ...cycleFor(date(2026, 12, 20)), from: '2026-12-14' };
  const g = gerarPorGrupo({ ...base, history: hist }), r = ativa(g);
  assert.equal(validateSchedule({ ...r, ops: '1111111', cycleTarget: g.target }).errors, 0);
  // Pessoa 4 (folga na quinta 10/12, trabalhou 11 a 13/12): o DSR obrigatório (até 17/12) não vai para segunda 14/12.
  assert.equal(semana1(r, 4)[0], 'T');
  assert.equal([...semana1(r, 4)].filter(c => c === 'F').length, 2);
  // Sem histórico, a 1ª semana segue o desenho (sábado e domingo para a linha 1).
  const limpo = ativa(gerarPorGrupo(base));
  for (const pi of [0, 2, 4]) assert.equal(semana1(limpo, pi), 'TTTTTFF');
}));
