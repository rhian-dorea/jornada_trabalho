// No máximo 2 DSR em cada semana de segunda a domingo (a partir de 14/12/2026): 2 folgas por semana, nem mais nem
// menos. Site (lançamento manual, regras quebradas), Gerar escala, padrões e banco (migração 031).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDsrPolicy, DEFAULT_POLICY, cycleFor } from '../js/schedule-policy.js?v=ciclo-14';
import { setCompanyHolidays } from '../js/holidays.js?v=20261205-1';
import { validateWeeklyDsrMax, periodDsr } from '../js/monthly-dsr.js?v=maximo-2';
import { regrasQuebradas } from '../js/regras-quebradas.js?v=maximo-2';
import { generateSchedule, validateSchedule, buildPeriodDays } from '../js/scheduler.js?v=maximo-2';
import { validarPadrao, validarModeloCiclo, ciclosFuturos } from '../js/padrao-escala.js?v=maximo-2';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const pessoa = { id: 'p1', name: 'Pessoa Teste', sexo: 'M' };
const politica = () => { setDsrPolicy({ ...DEFAULT_POLICY, metaDez: 'off' }); setCompanyHolidays([]); };

test('lançamento manual: o 3º DSR da semana é bloqueado; antes de 14/12 e feriado não contam', () => {
  politica();
  const lanc = { '2027-01-09': 'F', '2027-01-10': 'F' };
  const st = (id, d) => lanc[key(d)] || '';
  assert.match(validateWeeklyDsrMax(pessoa, new Date(2027, 0, 6), st),
    /^Bloqueado: a semana de 04\/01\/27 a 10\/01\/27 já tem 2 DSR\. O máximo é 2 em cada semana de segunda a domingo \(escala 5×2\)\. Para mudar o dia do DSR, limpe ou troque antes um dos DSR dessa semana\.$/);
  assert.equal(validateWeeklyDsrMax(pessoa, new Date(2027, 0, 10), st), '');          // o próprio dia não conta
  assert.equal(validateWeeklyDsrMax(pessoa, new Date(2027, 0, 13), st), '');          // outra semana
  const feriado = (id, d) => ({ '2027-01-09': 'F', '2027-01-10': 'H' })[key(d)] || '';
  assert.equal(validateWeeklyDsrMax(pessoa, new Date(2027, 0, 6), feriado), '');      // feriado não é DSR
  const antiga = (id, d) => ({ '2026-12-05': 'F', '2026-12-06': 'F' })[key(d)] || '';
  assert.equal(validateWeeklyDsrMax(pessoa, new Date(2026, 11, 2), antiga), '');      // regra antiga (6×1)
  const app = read('js/app.js');
  assert.match(app, /if\(v==='F'&&!holidayOf\(e,date\)&&st\(id,date\)!=='F'\)\{\r?\n\s+const message=validateWeeklyDsrMax\(e,date,st\);if\(message\)\{toast\(message\);return\}/);
});

test('regras quebradas: semana com 3 DSR lançados aparece como erro', () => {
  politica();
  const cycle = cycleFor(new Date(2027, 0, 20));
  const lanc = {};
  for (let d = new Date(cycle.start); d <= cycle.end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
    lanc[key(d)] = d.getDay() === 0 || d.getDay() === 6 ? 'F' : 'T';
  lanc['2027-01-20'] = 'F';   // quarta: 3º DSR da semana 18–24/01
  const statusAt = (id, d) => lanc[key(d)] || '', isWorking = (id, d) => statusAt(id, d) === 'T', restrictionsAt = () => [];
  const dsr = periodDsr(pessoa, cycle.start, cycle.end, statusAt, restrictionsAt);
  const erros = regrasQuebradas(pessoa, cycle, { statusAt, isWorking, restrictionsAt, dsr }).filter(r => /máximo 2/.test(r.regra));
  assert.equal(erros.length, 1);
  assert.equal(erros[0].regra, 'Semana de 18/01 a 24/01 com 3 DSR (máximo 2 em cada semana de segunda a domingo)');
  assert.equal(erros[0].datas.length, 3);
  assert.equal(erros[0].sugestao, 'Troque 1 desses DSR por trabalho.');
});

test('Gerar escala: nunca mais de 2 DSR por semana, mesmo com 3 dias sem operação; a conferência aponta a 3ª', () => {
  politica();
  const { start, end } = cycleFor(new Date(2027, 0, 20));
  const emps = Array.from({ length: 6 }, (_, i) => ({ id: 'e' + i, sexo: i < 2 ? 'F' : 'M' }));
  const r = generateSchedule({ employees: emps, start, end, ops: '1110100' });   // quinta, sábado e domingo parados
  for (let i = 0; i < r.days.length; i += 7) for (const row of r.codes) assert.ok(row.slice(i, i + 7).filter(c => c === 'F').length <= 2);
  const days = buildPeriodDays(new Date(2027, 0, 4), new Date(2027, 0, 10));
  const v = validateSchedule({ employees: [pessoa], days, codes: [['T', 'T', 'F', 'T', 'T', 'F', 'F']] });
  assert.deepEqual(v.issues[0].filter(x => x.level === 'erro').map(x => x.text), ['semana de 04/01 a 10/01: 3 DSR (máximo 2 em cada semana de segunda a domingo)']);
  assert.deepEqual(v.flags[0], ['', '', 'erro', '', '', 'erro', 'erro']);
});

test('padrões: semana com 5 dias de trabalho (2 DSR); modelo do ciclo sem semana com 3 DSR', () => {
  politica();
  assert.deepEqual(validarPadrao('0111110').erros, []);
  assert.match(validarPadrao('1111000').erros[0], /^Marque 5 dias de trabalho: a escala 5×2 tem exatamente 2 DSR em cada semana \(com 4 dias, ficariam 3 DSR\)\.$/);
  const c = ciclosFuturos(new Date(2027, 0, 20), 1)[0];
  const n = Math.round((c.end - c.start) / 864e5) + 1;
  const modelo = extra => ({ inicio: key(c.start), dias: Array.from({ length: n }, (_, i) => { const x = new Date(c.start.getFullYear(), c.start.getMonth(), c.start.getDate() + i); return x.getDay() === 0 || x.getDay() === 6 || key(x) === extra ? '0' : '1'; }).join('') });
  assert.deepEqual(validarModeloCiclo(modelo(''), c.start, c.end).erros, []);
  const segunda = new Date(c.start); while (segunda.getDay() !== 1 || segunda < c.start) segunda.setDate(segunda.getDate() + 1);
  const quarta = new Date(segunda.getFullYear(), segunda.getMonth(), segunda.getDate() + 2);
  assert.ok(validarModeloCiclo(modelo(key(quarta)), c.start, c.end).erros.some(e => /: 3 DSR; no máximo 2 em cada semana de segunda a domingo/.test(e)));
});

test('banco (031): gatilho adiado que recusa o 3º DSR da semana; rollback, verificação e documentação', () => {
  const sql = read('sql/031_maximo_2_dsr_semana.sql'), rb = read('sql/031_rollback.sql');
  assert.match(sql, /if new\.situacao <> 'folga' then return null; end if;/);
  assert.match(sql, /if v_semana < date '2026-12-14' then return null; end if;/);
  assert.match(sql, /situacao = 'folga' and data between v_semana and v_semana \+ 6;/);
  assert.match(sql, /if v_folgas > 2 then/);
  assert.match(sql, /create constraint trigger validar_maximo_dsr_semana\r?\n\s+after insert or update of situacao, data, funcionario_id on public\.jornadas\r?\n\s+deferrable initially deferred/);
  assert.match(sql, /revoke execute on function public\.validar_maximo_dsr_semana\(\) from public, anon, authenticated;/);
  assert.match(rb, /drop trigger if exists validar_maximo_dsr_semana on public\.jornadas;/);
  assert.match(rb, /drop function if exists public\.validar_maximo_dsr_semana\(\);/);
  const t = read('tests/maximo_2_dsr_semana.sql');
  assert.match(t, /Falha: 3º DSR na semana aceito/);
  assert.match(t, /Falha: troca do dia do DSR deixou % DSR/);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /as "031_maximo_2_dsr_semana"[,;]/);
  assert.match(read('docs/CONFIGURACAO_SUPABASE.md'), /## Migração 031 — no máximo 2 DSR por semana/);
});
