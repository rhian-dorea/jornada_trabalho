import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizarDias, validarPadrao, descreverPadrao, diasTrabalho, ciclosFuturos, projetarPadrao, prepararPublicacao,
  contarMudancas, itensParaLimpar, validarPeriodoLimpeza, PADRAO_REGRAS, normalizarModeloCiclo, diaEquivalente, validarModeloCiclo,
  descreverModeloCiclo, modeloDeLancamentos } from '../js/padrao-escala.js?v=ciclo-mes';
import { dateKey, isWork } from '../js/scheduler.js?v=ciclo-mes';
import { setDsrPolicy, DEFAULT_POLICY, cycleFor } from '../js/schedule-policy.js?v=ciclo-14';
import { setCompanyHolidays } from '../js/holidays.js?v=20261205-1';
// Estes testes usam o ciclo de 16 a 15 (dia_inicio_ciclo = 16, ainda configurável); o mês do calendário, que é o padrão, está em ciclo-mes.test.mjs.
const P16 = { ...DEFAULT_POLICY, cycleStartDay: 16 };

const d = s => new Date(`${s}T12:00:00`);
const ana = { id: 'a', name: 'Ana', sexo: 'F' }, bruno = { id: 'b', name: 'Bruno', sexo: 'M' };
const records = map => (id, key) => map[`${id}|${key}`] || '';
const codeOn = (p, id, key) => p.codes[p.employees.findIndex(e => e.id === id)][p.days.findIndex(x => x.key === key)];
const fillOn = (p, id, key) => p.fill[p.employees.findIndex(e => e.id === id)][p.days.findIndex(x => x.key === key)];

test('padrão: normaliza, valida (exatamente 5 dias de trabalho = 2 DSR por semana) e descreve', () => {
  setDsrPolicy(P16);
  assert.equal(normalizarDias([1, 1, 1, 1, 1, 0, 0]), '1111100');
  assert.equal(normalizarDias([true, false, true, false, true, false, false]), '1010100');
  assert.equal(normalizarDias('11111'), null);
  assert.equal(diasTrabalho('0111110'), 5);
  assert.deepEqual(validarPadrao('1111100').erros, []);
  assert.match(validarPadrao('1111110').erros[0], /No máximo 5 dias/);
  assert.match(validarPadrao('0000000').erros[0], /Marque 5 dias de trabalho: a escala 5×2 tem exatamente 2 DSR em cada semana \(com 0 dias, ficariam 7 DSR\)/);
  assert.match(validarPadrao('1111000').erros[0], /ficariam 3 DSR/);   // 3 folgas na semana: não pode
  assert.equal(descreverPadrao('1111100'), 'Seg–Sex');
  assert.equal(descreverPadrao('0111110'), 'Ter–Sáb');
  assert.equal(descreverPadrao('1010100'), 'Seg, Qua, Sex');
  assert.equal(PADRAO_REGRAS.ciclosAFrente, 3);
});

test('3 ciclos depois do atual (16 a 15; o primeiro da nova escala começa em 14/12)', () => {
  setDsrPolicy(P16);
  const list = ciclosFuturos(d('2026-12-07')).map(c => [dateKey(c.start), dateKey(c.end)]);
  assert.deepEqual(list, [['2026-12-14', '2027-01-15'], ['2027-01-16', '2027-02-15'], ['2027-02-16', '2027-03-15']]);
  // No domingo 13/12 o ciclo atual ainda é o anterior (16/11 a 13/12): o primeiro a preencher começa em 14/12.
  assert.deepEqual(dateKey(ciclosFuturos(d('2026-12-13'))[0].start), '2026-12-14');
  // No próprio dia 14 o ciclo atual já é o novo: preenche os 3 seguintes a ele.
  assert.deepEqual(dateKey(ciclosFuturos(d('2026-12-14'))[0].start), '2027-01-16');
});

test('Seg–Sex: trabalha nos dias marcados, feriado vira feriado e só preenche dias vazios', () => {
  setDsrPolicy(P16); setCompanyHolidays([]);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  const registro = records({ 'b|2026-12-16': 'F', 'b|2026-12-21': 'F' });
  const p = projetarPadrao({ employees: [bruno], padroes: new Map([['b', '1111100']]), start: first.start, end: last.end, registro });
  assert.equal(codeOn(p, 'b', '2026-12-17'), 'T');            // quinta
  // Semana 14–20/12: a quarta 16 já lançada como DSR + sábado e domingo do padrão = 3; no máximo 2, o sábado trabalha.
  assert.equal(codeOn(p, 'b', '2026-12-19'), 'T');
  assert.equal(codeOn(p, 'b', '2026-12-20'), 'F');            // o domingo continua DSR
  assert.equal(codeOn(p, 'b', '2026-12-26'), 'T');            // idem na semana 21–27/12 (segunda 21 já lançada como DSR)
  assert.equal(codeOn(p, 'b', '2027-01-02'), 'F');            // semana sem DSR lançado: sábado e domingo do padrão
  assert.equal(codeOn(p, 'b', '2026-12-25'), 'H');            // Natal (sexta) → feriado não trabalhado
  assert.equal(codeOn(p, 'b', '2026-12-16'), 'F');            // lançamento existente é mantido
  assert.equal(fillOn(p, 'b', '2026-12-16'), false);
  assert.equal(fillOn(p, 'b', '2026-12-17'), true);
  assert.equal(fillOn(p, 'b', '2026-12-14'), true);           // 14/12: primeiro dia do período (início do ciclo)
  assert.equal(codeOn(p, 'b', '2026-12-14'), 'T');            // segunda
  assert.ok(!fillOn(p, 'b', '2026-12-13'));                   // domingo 13/12: ciclo anterior, fora do período
  const out = prepararPublicacao(p, { registro });
  assert.equal(out.bloqueados.length, 0);
  assert.ok(out.itens.every(x => x.data >= '2026-12-14' && x.data <= '2027-03-15'));
  assert.ok(!out.itens.some(x => x.data === '2026-12-16' || x.data === '2026-12-21'));
  assert.equal(out.itens.find(x => x.data === '2026-12-25').situacao, 'feriado');
  assert.equal(out.itens.find(x => x.data === '2026-12-17').situacao, 'trabalho');
  assert.equal(out.itens.length, 92 - 2);                     // 14/12 a 15/03 = 92 dias, menos os 2 já lançados
});

test('domingo: mulher alterna, homem folga um domingo a cada 4', () => {
  setDsrPolicy(P16); setCompanyHolidays([]);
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
  setDsrPolicy(P16);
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
  setDsrPolicy(P16); setCompanyHolidays([]);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  // Bruno já tem trabalho lançado no sábado e no domingo: a semana fica sem nenhum DSR.
  const registro = records({ 'b|2027-01-02': 'T', 'b|2027-01-03': 'T' });
  const p = projetarPadrao({ employees: [ana, bruno], padroes: new Map([['a', '1111100'], ['b', '1111100']]), start: first.start, end: last.end, registro });
  const out = prepararPublicacao(p, { registro });
  assert.deepEqual(out.bloqueados.map(x => x.funcionario.id), ['b']);
  assert.ok(out.itens.length > 0 && out.itens.every(x => x.funcionario_id === 'a'));
});

test('quem não tem padrão fica de fora', () => {
  setDsrPolicy(P16);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  const p = projetarPadrao({ employees: [ana, bruno], padroes: new Map([['a', '1111100']]), start: first.start, end: last.end });
  assert.deepEqual(p.employees.map(e => e.id), ['a']);
});

test('dias fixos (sobrescrever): troca os lançamentos do período, mantém os de fora e conta as mudanças', () => {
  setDsrPolicy(P16); setCompanyHolidays([]);
  const [first, , last] = ciclosFuturos(d('2026-12-07'));
  // Bruno tinha Seg–Sex lançado na semana de 04 a 10/01 e DSR em 17/03 (quarta, depois do período).
  const registro = records({ 'b|2027-01-04': 'T', 'b|2027-01-05': 'T', 'b|2027-01-06': 'T', 'b|2027-01-07': 'T', 'b|2027-01-08': 'T',
    'b|2027-01-09': 'F', 'b|2027-01-10': 'F', 'b|2027-03-17': 'F' });
  const padroes = new Map([['b', '0011111']]); // passa a trabalhar Qua–Dom
  const kept = projetarPadrao({ employees: [bruno], padroes, start: first.start, end: last.end, registro });
  assert.equal(codeOn(kept, 'b', '2027-01-04'), 'T');                       // sem sobrescrever: mantém
  const p = projetarPadrao({ employees: [bruno], padroes, start: first.start, end: last.end, registro, sobrescrever: true });
  assert.equal(codeOn(p, 'b', '2027-01-04'), 'F');                          // segunda vira folga
  assert.equal(codeOn(p, 'b', '2027-01-09'), 'T');                          // sábado vira trabalho
  assert.equal(fillOn(p, 'b', '2027-01-04'), true);
  assert.equal(codeOn(p, 'b', '2027-03-17'), 'F');                          // fora do período: continua como está (o padrão daria trabalho)
  assert.equal(fillOn(p, 'b', '2027-03-17'), false);
  const out = prepararPublicacao(p, { registro });
  assert.equal(out.bloqueados.length, 0, JSON.stringify(out.bloqueados));
  assert.equal(out.itens.length, 92);                                       // todos os dias do período (14/12 a 15/03)
  const m = contarMudancas(out.itens, registro);
  assert.equal(m.novos + m.alterados + m.iguais, 92);
  assert.equal(m.novos, 85);
  // Na semana 04–10/01: segunda vira DSR e sábado vira trabalho; o domingo 10/01 continua DSR (domingo de folga no
  // ciclo) e por isso a terça trabalha (no máximo 2 DSR na semana).
  assert.ok(m.alterados >= 2 && m.iguais >= 1, JSON.stringify(m));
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

test('ciclo inteiro: o modelo tem só os dias do ciclo (o primeiro, 14/12 a 15/01; depois 16 a 15) e se repete pelo dia equivalente', () => {
  setDsrPolicy(P16); setCompanyHolidays([]);
  const ciclos = ciclosFuturos(d('2026-12-07'), 6);
  assert.equal(ciclos.length, 6);
  assert.deepEqual([dateKey(ciclos[5].start), dateKey(ciclos[5].end)], ['2027-05-16', '2027-06-15']);
  // Modelo no ciclo 14/12/2026 a 15/01/2027 (33 dias, começa numa segunda): Seg–Sex, mas a sexta 08/01 é folga e o
  // sábado 09/01 é trabalho (a semana continua com 2 DSR).
  const c1 = ciclos[0], dias = Array.from({ length: 33 }, (_, i) => { const x = new Date(2026, 11, 14 + i); return i !== 26 && (x.getDay() === 0 || x.getDay() === 6 || i === 25) ? '0' : '1'; }).join('');
  const modelo = { dias, inicio: '2026-12-14' };
  assert.deepEqual(normalizarModeloCiclo(modelo), modelo);
  assert.equal(normalizarModeloCiclo({ ...modelo, inicio: '2026-12-13' }), null);       // precisa ser o 1º dia do ciclo
  assert.equal(normalizarModeloCiclo({ ...modelo, dias: dias.slice(1) }), null);         // um caractere por dia do ciclo
  // Dia equivalente: mesmo dia da semana, na mesma altura do ciclo, sempre dentro do ciclo do modelo.
  const eq = s => dateKey(diaEquivalente(d(s), cycleFor(d(s), 16), c1));
  assert.equal(eq('2027-01-16'), '2026-12-19');   // sáb 16/01 → primeiro sábado do ciclo de 14/12 (seg)
  for (const s of ['2027-01-16', '2027-02-15', '2027-03-15', '2027-06-15', '2027-02-28']) {
    const t = diaEquivalente(d(s), cycleFor(d(s), 16), c1);
    assert.equal(t.getDay(), d(s).getDay(), s);
    assert.ok(t >= c1.start && t <= c1.end, s);
  }
  const p = projetarPadrao({ employees: [bruno], padroes: new Map([['b', modelo]]), start: c1.start, end: ciclos[5].end, sobrescrever: true });
  assert.equal(codeOn(p, 'b', '2026-12-19'), 'F');   // sábado
  assert.equal(codeOn(p, 'b', '2027-01-07'), 'T');
  assert.equal(codeOn(p, 'b', '2027-01-08'), 'F');   // a folga marcada no modelo
  // Nos ciclos seguintes: sábado e domingo continuam folga; dias úteis trabalham (salvo o equivalente da sexta 08/01).
  for (const k of ['2027-01-16', '2027-01-17', '2027-05-16', '2027-06-13']) assert.equal(codeOn(p, 'b', k), 'F', k);
  for (const k of ['2027-01-18', '2027-03-16', '2027-06-14', '2027-06-12']) assert.equal(codeOn(p, 'b', k), 'T', k);   // 12/06 = sábado 09/01
  assert.ok(p.days.filter(x => x.inPeriod).every(x => x.date >= c1.start && x.date <= ciclos[5].end));
  const out = prepararPublicacao(p);
  assert.equal(out.bloqueados.length, 0, JSON.stringify(out.bloqueados));
  assert.equal(out.itens.length, p.days.filter(x => x.inPeriod).length);
  assert.match(descreverModeloCiclo(modelo), /^Modelo do ciclo: 25 dias de trabalho e 8 de folga$/);
});

test('ciclo inteiro: conferência do modelo nos dias gravados (7 seguidos, 6 avisa, 5 por semana na regra semanal)', () => {
  setDsrPolicy(P16); setCompanyHolidays([]);
  const c = ciclosFuturos(d('2026-12-07'), 1)[0], de = (fn) => ({ dias: Array.from({ length: 33 }, (_, i) => fn(new Date(2026, 11, 14 + i), i) ? '1' : '0').join(''), inicio: '2026-12-14' });
  const segSex = de(x => x.getDay() >= 1 && x.getDay() <= 5);
  assert.deepEqual(validarModeloCiclo(segSex, c.start, c.end), { erros: [], avisos: [] });
  assert.match(validarModeloCiclo(de(() => false), c.start, c.end).erros[0], /ao menos 1 dia/);
  assert.match(validarModeloCiclo({ dias: '1', inicio: '2026-12-14' }, c.start, c.end).erros[0], /Marque os dias/);
  // Seg 21/12 a dom 27/12 todos trabalhando: 7 seguidos (erro) e semana com 7 dias.
  const sete = de((x, i) => i >= 7 && i <= 13 || (x.getDay() >= 1 && x.getDay() <= 5));
  const v7 = validarModeloCiclo(sete, c.start, c.end);
  assert.match(v7.erros[0], /7 dias seguidos de trabalho \(21\/12\/26 a 27\/12\/26\)/);
  assert.ok(v7.erros.some(e => /Semana de 21\/12\/26 a 27\/12\/26: 7 dias de trabalho; no máximo 5/.test(e)));
  // Seg a sáb (6 dias) numa semana: aviso de 6 seguidos; erro de semana só na regra semanal.
  const seis = de((x, i) => i >= 7 && i <= 12 || (x.getDay() >= 1 && x.getDay() <= 5));
  const v6 = validarModeloCiclo(seis, c.start, c.end);
  assert.match(v6.avisos[0], /6 dias seguidos/);
  assert.match(v6.erros[0], /no máximo 5/);
  assert.deepEqual(validarModeloCiclo(seis, c.start, c.end, undefined, { ...P16, regime: 'ciclo' }).erros, []);
});

test('ciclo inteiro: copiar os lançamentos de um ciclo vira o modelo (dia equivalente; trabalho = 1)', () => {
  const rec = { '2026-12-16': 'T', '2026-12-17': 'F', '2026-12-25': 'H', '2026-12-26': 'T', '2027-01-15': 'T', '2026-12-15': 'T' };
  const origem = { start: d('2026-12-16'), end: d('2027-01-15') };
  // Mesmo ciclo: cópia dia a dia (o 15/12, fora do ciclo, não entra).
  const m = modeloDeLancamentos({ registro: (_id, k) => rec[k] || '', id: 'b', origem, modeloCiclo: origem });
  assert.equal(m.inicio, '2026-12-16');
  assert.equal(m.dias.length, 31);
  assert.equal(m.dias.indexOf('1'), 0);
  assert.equal(m.dias[9], '0');                          // feriado 25/12 conta como folga
  assert.equal(m.dias[10], '1');                         // sáb 26/12
  assert.equal(m.dias.at(-1), '1');                      // 15/01
  // Para outro ciclo (16/01 a 15/02/2027): sáb 23/01 ← sáb 26/12 (mesma altura do ciclo); sáb 16/01 ← sáb 19/12.
  const alvo = { start: d('2027-01-16'), end: d('2027-02-15') };
  const m2 = modeloDeLancamentos({ registro: (_id, k) => rec[k] || '', id: 'b', origem, modeloCiclo: alvo });
  assert.equal(m2.inicio, '2027-01-16');
  assert.equal(m2.dias.length, 31);
  assert.equal(m2.dias[7], '1');
  assert.equal(m2.dias[0], '0');
});
