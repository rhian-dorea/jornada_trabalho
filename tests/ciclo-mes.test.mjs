// Ciclo da escala no mês do calendário (dia_inicio_ciclo = 1): do dia 1º ao último dia do mês. O ciclo da empresa voltou a
// ser do dia 16 ao dia 15 (o padrão e o que o site usa); aqui o mês do calendário continua testado como opção.
// Dezembro/2026 é o mês da transição: de 1 a 13/12 vale a regra antiga (6×1) e as regras do ciclo contam da segunda
// 14/12 em diante (2 sábados + 2 domingos = 4 na regra de 2 folgas por semana; 18 dias × 2 ÷ 7 = 6 no regime
// compensatório, que fica só no módulo: o site usa só 2 folgas por semana).
// Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDsrPolicy, getDsrPolicy, cycleFor, cycleStartingIn, generationTarget, activeCycleTarget, cycleRequirement, policyDoRegime,
  inicioDaRegra } from '../js/schedule-policy.js?v=ciclo-14';
import { buildPeriodDays, ciclosDaGrade, validateSchedule } from '../js/scheduler.js?v=ciclo-mes';
import { validateCycleDsrWork, periodDsr } from '../js/monthly-dsr.js?v=ciclo-mes';
import { gerarAutomatica } from '../js/modalidades-escala.js?v=ciclo-mes';
import { setCompanyHolidays } from '../js/holidays.js?v=20261205-1';
import { scheduleConfigFrom } from '../js/settings.js?v=regra-semanal';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const date = (y, m, d) => new Date(y, m - 1, d);
const k = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const team = (n, women = 0) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, nome: 'Pessoa ' + i, sexo: i < women ? 'F' : 'M' }));
const ativa = g => g.lista[g.ativa].result;
const at = (r, key) => r.days.findIndex(d => d.key === key);
// DSR nos dias da nova regra (de 14/12/2026 em diante) e DSR por semana de segunda a domingo.
const dsrRegra = r => r.codes.map(row => r.days.filter((d, i) => d.inPeriod && d.date >= date(2026, 12, 14) && row[i] === 'F').length);
const semanas = r => r.codes.map(row => Array.from({ length: r.days.length / 7 }, (_, w) => row.slice(w * 7, w * 7 + 7).filter(c => c === 'F').length));
const comPolitica = (value, fn) => () => { setDsrPolicy({ metaDez: 'off', cycleStartDay: 1, ...value }); setCompanyHolidays([]); try { fn(); } finally { setDsrPolicy({}); } };
const compensatorio = policyDoRegime('compensatorio', { ...getDsrPolicy(), cycleStartDay: 1 });

test('ciclo padrão: do dia 16 ao dia 15; com dia_inicio_ciclo = 1, o mês do calendário, do dia 1º ao último dia', () => {
  setDsrPolicy({});
  assert.equal(getDsrPolicy().cycleStartDay, 16);
  setDsrPolicy({ cycleStartDay: 1 });
  assert.equal(getDsrPolicy().cycleStartDay, 1);
  const c = d => { const x = cycleFor(d); return [k(x.start), k(x.end)]; };
  assert.deepEqual(c(date(2026, 12, 20)), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(c(date(2027, 1, 1)), ['2027-01-01', '2027-01-31']);
  assert.deepEqual(c(date(2027, 2, 15)), ['2027-02-01', '2027-02-28']);
  assert.deepEqual(c(date(2028, 2, 29)), ['2028-02-01', '2028-02-29']);
  assert.deepEqual([k(cycleStartingIn(date(2027, 3, 31)).start), k(cycleStartingIn(date(2027, 3, 31)).end)], ['2027-03-01', '2027-03-31']);
  // Ciclo de 16 a 15 (o do site): o primeiro da nova escala vai da segunda 14/12 a 15/01; o anterior, de 16/11 a 13/12.
  assert.deepEqual([k(cycleFor(date(2026, 12, 20), 16).start), k(cycleFor(date(2026, 12, 20), 16).end)], ['2026-12-14', '2027-01-15']);
  assert.deepEqual([k(cycleFor(date(2026, 12, 13), 16).start), k(cycleFor(date(2026, 12, 13), 16).end)], ['2026-11-16', '2026-12-13']);
  assert.deepEqual([k(cycleFor(date(2026, 12, 14), 16).start), k(cycleFor(date(2026, 12, 14), 16).end)], ['2026-12-14', '2027-01-15']);
  // As regras novas contam da segunda 14/12, o mesmo dia em que o ciclo começa.
  assert.equal(+inicioDaRegra(cycleFor(date(2026, 12, 20), 16).start), +date(2026, 12, 14));
});

test('alvo do mês: sábados + domingos (2 folgas por semana) ou dias × 2 ÷ 7 (compensatório); dezembro/2026 conta de 14/12', () => {
  setDsrPolicy({ cycleStartDay: 1 });
  const semanal = getDsrPolicy(), alvo = (y, m, p) => { const c = cycleFor(date(y, m, 10)); return generationTarget(c.start, c.end, p); };
  // Dezembro/2026: de 14 a 31 há 2 sábados (19, 26) e 2 domingos (20, 27) → 4; 18 dias × 2 ÷ 7 = 5,14 → 6.
  assert.deepEqual([alvo(2026, 12, semanal), alvo(2026, 12, compensatorio)], [4, 6]);
  assert.equal(+inicioDaRegra(date(2026, 12, 1)), +date(2026, 12, 14));
  assert.deepEqual([alvo(2027, 1, semanal), alvo(2027, 1, compensatorio)], [10, 9]);   // 5 sáb + 5 dom; 31 dias
  assert.deepEqual([alvo(2027, 2, semanal), alvo(2027, 2, compensatorio)], [8, 8]);    // 4 + 4; 28 dias
  assert.deepEqual([alvo(2027, 8, semanal), alvo(2027, 8, compensatorio)], [9, 9]);    // 4 sáb + 5 dom; 31 dias
  assert.deepEqual([alvo(2026, 11, semanal), alvo(2026, 11, compensatorio)], [null, null]);   // antes da 5×2
  // Mínimo legal do ciclo (calendário e banco): só no regime compensatório.
  const dez = cycleFor(date(2026, 12, 10));
  assert.deepEqual([activeCycleTarget(dez.start, dez.end), activeCycleTarget(dez.start, dez.end, compensatorio)], [null, 6]);
  const req = cycleRequirement(date(2026, 12, 10), compensatorio);
  assert.deepEqual([k(req.start), k(req.end), req.dates.length, req.required], ['2026-12-14', '2026-12-31', 18, 6]);
});

test('dezembro/2026: as regras do ciclo (DSR do ciclo e 1 DSR em domingo) contam de 14/12; antes, a regra antiga', () => {
  setDsrPolicy({ cycleStartDay: 1 });
  const c = cycleFor(date(2026, 12, 10)), days = buildPeriodDays(c.start, c.end), ciclos = ciclosDaGrade(days);
  assert.equal(ciclos.length, 1);
  assert.deepEqual([k(ciclos[0].start), k(ciclos[0].end)], ['2026-12-14', '2026-12-31']);
  assert.deepEqual(ciclos[0].domingos.map(i => days[i].key), ['2026-12-20', '2026-12-27']);
  // Regime compensatório: trabalhar em 10/12 (regra antiga) não esbarra no mínimo do ciclo, que vale de 14/12.
  const pessoa = { id: 'p', sexo: 'M' };
  const cheio = (_id, d) => d >= date(2026, 12, 14) && d <= date(2026, 12, 27) ? 'T' : '';
  assert.equal(validateCycleDsrWork(pessoa, date(2026, 12, 10), () => false, cheio), '');
  // Calendário: as folgas de 1 a 13/12 não contam para o mínimo de 6 do ciclo.
  const map = new Map([[6, 'F'], [13, 'F'], [17, 'F'], [20, 'F'], [24, 'F'], [27, 'F']].map(([d, s]) => [k(date(2026, 12, d)), s]));
  const an = periodDsr(pessoa, c.start, c.end, (_id, d) => map.get(k(d)) || '', () => [], { cycleTarget: 6 });
  assert.equal(an.missing, 2);
});

test('gerar dezembro/2026: 4 folgas de 14 a 31/12 (2 folgas por semana) ou 6 (compensatório), sem mexer em 1 a 13/12', () => {
  for (const [regime, alvo] of [['semanal', 4], ['ciclo', 6]]) comPolitica({ regime }, () => {
    const employees = team(8, 3), ops = '1111110';
    const g = gerarAutomatica({ employees, ...cycleFor(date(2026, 12, 20)), ops, cobertura: { modo: 'off' }, from: '2026-12-14' });
    const r = ativa(g);
    assert.equal(g.target, alvo);
    assert.ok(dsrRegra(r).every(n => n === alvo), `${regime}: ${dsrRegra(r)}`);
    assert.equal(validateSchedule({ ...r, ops, cycleTarget: g.target }).errors, 0);
    // 1 DSR em domingo de 14/12 em diante (20 ou 27/12).
    for (const row of r.codes) assert.ok(['2026-12-20', '2026-12-27'].some(key => row[at(r, key)] === 'F'), regime);
    if (regime === 'semanal') {
      // A semana de 28/12 a 03/01 tem o sábado e o domingo em janeiro: as 2 folgas dela ficam no ciclo de janeiro.
      for (const row of r.codes) assert.deepEqual(['28', '29', '30', '31'].map(d => row[at(r, `2026-12-${d}`)]), ['T', 'T', 'T', 'T']);
      assert.ok(semanas(r).every(p => p.slice(2, 4).every(n => n >= 2)));   // semanas de 14 e 21/12
    }
  })();
});

test('gerar janeiro/2027 depois de dezembro publicado: 10 folgas (5 sábados + 5 domingos), as da semana 28/12–03/01 em 02 e 03/01', comPolitica({ regime: 'semanal' }, () => {
  const employees = team(8, 3), ops = '1111110', cobertura = { modo: 'off' };
  const dez = ativa(gerarAutomatica({ employees, ...cycleFor(date(2026, 12, 20)), ops, cobertura }));
  const pub = new Map();
  dez.days.forEach((d, i) => { if (d.inPeriod) employees.forEach((e, pi) => pub.set(`${e.id}|${d.key}`, dez.codes[pi][i])); });
  const g = gerarAutomatica({ employees, ...cycleFor(date(2027, 1, 20)), ops, cobertura, fixed: (id, key) => pub.get(`${id}|${key}`) || null });
  const r = ativa(g);
  assert.equal(g.target, 10);
  assert.ok(dsrRegra(r).every(n => n === 10), String(dsrRegra(r)));
  for (const row of r.codes) assert.deepEqual([row[at(r, '2027-01-02')], row[at(r, '2027-01-03')]], ['F', 'F']);   // 01/01 é feriado
  assert.ok(semanas(r).every(p => p.every(n => n >= 2)), semanas(r).join(' | '));
  assert.equal(validateSchedule({ ...r, ops, cycleTarget: g.target }).errors, 0);
}));

test('tela e banco: o mês na lista de ciclos, a dica de dezembro e a migração 028', () => {
  const page = read('js/generator-page.js'), sql = read('sql/028_ciclo_mes_calendario.sql'), rollback = read('sql/028_rollback.sql');
  assert.match(page, /\$\{MESES\[start\.getMonth\(\)\]\} de \$\{start\.getFullYear\(\)\}/);
  assert.match(page, /transição: 5×2 a partir de \$\{fmtDate\(CHANGE_DATE\)\.slice\(0, 5\)\}/);
  assert.match(page, /vale a regra antiga \(6×1\); de \$\{fmtDate\(s\)\}/);
  assert.match(sql, /"dia_inicio_ciclo":1/);
  assert.match(sql, /greatest\(v_inicio, date '2026-12-16'\)/);
  assert.match(sql, /p_ciclo < public\.inicio_ciclo_dsr\(date '2026-12-16'\)/);
  assert.match(rollback, /"dia_inicio_ciclo":16/);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /028_ciclo_mes_calendario/);
});

test('site sempre no ciclo de 16 a 15 e só com 2 folgas por semana, mesmo com o banco em outra configuração; Gerar escala avisa', () => {
  const com028 = scheduleConfigFrom({ regras: { regime_dsr: 'semanal', meta_dez_2026: 'aviso', dia_inicio_ciclo: 1 }, feriados: [] });
  assert.equal(com028.policy.cycleStartDay, 16);
  assert.equal(com028.cicloDoBanco, 1);
  // Regime compensatório ou meta de dezembro no banco: o site continua com 2 folgas por semana e sem a meta.
  const outra = scheduleConfigFrom({ regras: { regime_dsr: 'ciclo', meta_dez_2026: 'obrigatoria' } });
  assert.deepEqual([outra.policy.regime, outra.policy.metaDez, outra.regimeDoBanco, outra.metaDoBanco], ['semanal', 'off', 'ciclo', 'obrigatoria']);
  assert.deepEqual([com028.policy.regime, com028.policy.metaDez], ['semanal', 'off']);
  assert.equal(scheduleConfigFrom({ regras: { dia_inicio_ciclo: 16 } }).cicloDoBanco, 16);
  assert.equal(scheduleConfigFrom(null).policy.cycleStartDay, 16);
  assert.equal(scheduleConfigFrom(null).cicloDoBanco, null);
  const app = read('js/app.js'), page = read('js/generator-page.js');
  assert.match(read('js/settings.js'), /export const CICLO_DO_SITE = 16;/);
  assert.match(page, /installed\(\) && cicloDoBanco\(\) && cicloDoBanco\(\) !== CICLO_DO_SITE \?/);
  assert.match(page, /rode sql\/028_rollback\.sql no Supabase para voltar ao ciclo de 16 a 15/);
  assert.match(read('js/settings.js'), /export const REGIME_DO_SITE = 'semanal';/);
  assert.match(page, /\(regimeDoBanco\(\) && regimeDoBanco\(\) !== REGIME_DO_SITE\) \|\| metaDoBanco\(\) === 'obrigatoria'/);
  assert.match(page, /Banco com outra regra de DSR na configuração: rode no Supabase sql\/030_so_2_folgas_por_semana\.sql/);
  assert.doesNotMatch(page, /Meta dez\/26/);
  // Com dia_inicio_ciclo = 1 (opção), o nome do ciclo é o mês, sem legenda nem etiquetas de início e fim de ciclo.
  assert.match(app, /const cycleName=c=>c\.start\.getDate\(\)===1\?MN\[c\.start\.getMonth\(\)\]\+' '\+c\.start\.getFullYear\(\)/);
  assert.match(app, /let h=mesCiclo\?'':'<div class="cycle-legend"/);
  assert.match(app, /\(mesCiclo\?'':\+d===\+cyc\.start\?'<span class="cyc-label">Início de ciclo/);
  assert.match(app, /\$\('#exLabel'\)\.textContent=cycleName\(extractCycle\(\)\)/);
  // Banco ainda com a 028: publicar com a regra da empresa segue; outra regra pede o rollback.
  assert.match(page, /error\?\.code === '22023' && \/Ciclo inválido\//);
  assert.match(page, /desfaça a migração 028 no Supabase: rode sql\/028_rollback\.sql/);
  assert.match(read('index.html'), /app\.js\?v=[\w-]+/);
  assert.match(read('index.html'), /<label for="gCycle" id="gCycleLabel">Ciclo \(dia 16 ao dia 15\)<\/label>/);
});
