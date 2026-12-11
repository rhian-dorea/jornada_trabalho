// Regra de DSR escolhida em "Gerar escala" (Escala automática e Padrão de grupo):
//  * 2 folgas por semana: 2 em cada semana, fechando o ciclo com 1 folga por sábado e por domingo dele (4 + 4 = 8);
//  * regime compensatório: dias do ciclo × 2 ÷ 7, arredondado para cima, sem mínimo por semana.
// A regra fica gravada por funcionário e ciclo (migração 027) e o calendário confere cada um pela sua. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDsrPolicy, getDsrPolicy, activeCycleTarget, generationTarget, weekendDays, cycleFor, REGIMES_DSR, escolhaDoRegime, policyDoRegime,
  setRegimesFuncionarios, regimeGravado, policyFor } from '../js/schedule-policy.js?v=ciclo-mes';
import { validateWeeklyDsrWork, validateCycleDsrWork, weeklyRestRestrictions, periodDsr } from '../js/monthly-dsr.js?v=ciclo-mes';
import { validateSchedule } from '../js/scheduler.js?v=ciclo-mes';
import { gerarAutomatica, gerarPorGrupo } from '../js/modalidades-escala.js?v=ciclo-mes';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const date = (y, m, d) => new Date(y, m - 1, d);
const k = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const reader = map => (_id, d) => map.get(k(d)) || '';
const working = map => (_id, d) => map.get(k(d)) === 'T';
// Estes testes usam o ciclo de 16 a 15 (dia_inicio_ciclo = 16, ainda configurável); o mês do calendário, que é o padrão, está em ciclo-mes.test.mjs.
const comRegimes = (rows, fn) => () => { setDsrPolicy({ metaDez: 'off', cycleStartDay: 16 }); setRegimesFuncionarios(rows); try { fn(); } finally { setRegimesFuncionarios([]); setDsrPolicy({ cycleStartDay: 16 }); } };
setDsrPolicy({ cycleStartDay: 16 });   // testes fora do withPolicy também usam o ciclo de 16 a 15
// Ciclo de 16/01 a 15/02/2027: 31 dias → 31 × 2 ÷ 7 = 8,86 → 9 no regime compensatório.
const start = date(2027, 1, 16), end = date(2027, 2, 15);
const team = (n, women = 0) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, nome: 'Pessoa ' + i, sexo: i < women ? 'F' : 'M' }));
const ativa = g => g.lista[g.ativa].result;
// DSR nos dias da regra nova (de 14/12/2026; o domingo 13/12, no primeiro ciclo, ainda é da regra antiga).
const dsr = r => r.codes.map(row => r.days.filter((d, i) => d.inPeriod && d.date >= new Date(2026, 11, 14) && row[i] === 'F').length);
const semanas = r => r.codes.map(row => Array.from({ length: r.days.length / 7 }, (_, w) => row.slice(w * 7, w * 7 + 7).filter(c => c === 'F').length));

test('a fórmula só existe no regime compensatório; 2 folgas por semana conta os sábados e domingos do ciclo', () => {
  assert.deepEqual(REGIMES_DSR, { semanal: '2 folgas por semana', compensatorio: 'Regime compensatório' });
  // 2 folgas por semana: 1 folga por sábado e por domingo do ciclo (alvo do Gerar escala; não é mínimo legal do ciclo).
  const sem = policyDoRegime('semanal');
  assert.equal(activeCycleTarget(start, end, sem), null);
  assert.deepEqual(weekendDays(start, end), { sabados: 5, domingos: 5 });
  assert.equal(generationTarget(start, end, sem), 10);                                          // 16/01–15/02/2027: 5 + 5
  assert.equal(generationTarget(date(2026, 12, 14), date(2027, 1, 15), sem), 8);                 // 1º ciclo (14/12–15/01): 4 sábados + 4 domingos
  assert.equal(generationTarget(date(2027, 2, 16), date(2027, 3, 15), sem), 8);                  // 28 dias: 4 + 4
  assert.deepEqual(weekendDays(date(2027, 5, 16), date(2027, 6, 15)), { sabados: 4, domingos: 5 });
  assert.equal(generationTarget(date(2027, 5, 16), date(2027, 6, 15), sem), 9);                  // 4 sábados + 5 domingos
  assert.equal(generationTarget(date(2026, 11, 16), date(2026, 12, 13), sem), null);             // ciclo antes de 14/12/2026
  // Regime compensatório: a fórmula, que é também o mínimo do ciclo no calendário e no banco.
  assert.equal(generationTarget(start, end, policyDoRegime('compensatorio')), 9);
  assert.equal(activeCycleTarget(start, end, policyDoRegime('compensatorio')), 9);              // 8,86 → 9
  assert.equal(activeCycleTarget(date(2027, 2, 16), date(2027, 3, 15), policyDoRegime('compensatorio')), 8);   // 28 dias → 8
  assert.equal(activeCycleTarget(date(2027, 3, 16), date(2027, 4, 15), policyDoRegime('compensatorio')), 9);   // 31 dias → 9
  assert.equal(activeCycleTarget(date(2027, 4, 16), date(2027, 5, 15), policyDoRegime('compensatorio')), 9);   // 30 dias → 8,57 → 9
  // A configuração antiga "dsr_ciclo" não liga mais a fórmula no regime semanal.
  setDsrPolicy({ cycleStartDay: 16, regime: 'semanal', cycleDsr: 'exato' });
  try { assert.equal(activeCycleTarget(start, end), null); assert.equal(generationTarget(start, end), 10); assert.equal('cycleDsr' in getDsrPolicy(), false); }
  finally { setDsrPolicy({ cycleStartDay: 16 }); }
  // Escolha inicial da tela pela configuração da empresa.
  assert.equal(escolhaDoRegime({ regime: 'semanal' }), 'semanal');
  assert.equal(escolhaDoRegime({ regime: 'ciclo' }), 'compensatorio');
  assert.equal(escolhaDoRegime({ regime: 'compensatorio' }), 'compensatorio');
  assert.equal(policyDoRegime('compensatorio', { regime: 'semanal', jornadaMin: 504 }).jornadaMin, 504);
});

test('regime gravado por funcionário e ciclo; sem registro vale o da empresa', comRegimes([
  { funcionario_id: 'a', ciclo_inicio: '2027-01-16', regime: 'compensatorio' },
  { funcionario_id: 'b', ciclo_inicio: '2027-01-16', regime: 'semanal' },
  { funcionario_id: 'c', ciclo_inicio: '2027-01-16', regime: 'outro' }
], () => {
  assert.equal(regimeGravado('a', date(2027, 2, 15)), 'compensatorio');   // 15/02 ainda é do ciclo de 16/01
  assert.equal(regimeGravado('a', date(2027, 2, 16)), null);              // ciclo seguinte: sem registro
  assert.equal(regimeGravado('c', date(2027, 1, 20)), null);              // valor desconhecido é ignorado
  assert.equal(policyFor('a', date(2027, 1, 20)).regime, 'ciclo');
  assert.equal(policyFor('b', date(2027, 1, 20)).regime, 'semanal');
  assert.equal(policyFor('z', date(2027, 1, 20)), getDsrPolicy());
}));

test('calendário: quem está no regime compensatório pode ter semana com 1 folga, mas o ciclo precisa de 9', comRegimes([
  { funcionario_id: 'comp', ciclo_inicio: '2027-01-16', regime: 'compensatorio' }
], () => {
  const comp = { id: 'comp', name: 'Pessoa A', sex: 'M' }, sem = { id: 'sem', name: 'Pessoa B', sex: 'M' };
  // Semana de 18 a 24/01/2027 com 5 dias de trabalho lançados: o sábado deixaria só 1 dia livre.
  const semana = new Map([18, 19, 20, 21, 22].map(d => [k(date(2027, 1, d)), 'T']));
  assert.match(validateWeeklyDsrWork(sem, date(2027, 1, 23), working(semana), reader(semana)), /precisa de 2 DSR/);
  assert.equal(validateWeeklyDsrWork(comp, date(2027, 1, 23), working(semana), reader(semana)), '');
  assert.equal(weeklyRestRestrictions(comp, date(2027, 1, 23), reader(semana)).length, 0);
  // No ciclo: com 22 dias de trabalho lançados, o 23º deixaria 8 dias livres para 9 DSR.
  const ciclo = new Map();
  for (let d = start, n = 0; n < 22; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) if (d.getDay() !== 3) { ciclo.set(k(d), 'T'); n++; }
  const livre = [...Array(31).keys()].map(i => new Date(2027, 0, 16 + i)).find(d => !ciclo.has(k(d)));
  assert.match(validateCycleDsrWork(comp, livre, working(ciclo), reader(ciclo)), /regime compensatório, o ciclo de 16\/01\/27 a 15\/02\/27 precisa de 9 DSR/);
  assert.equal(validateCycleDsrWork(sem, livre, working(ciclo), reader(ciclo)), '');
  // Análise do ciclo: a semana com 1 folga não conta como falta para quem está no regime compensatório.
  const uma = new Map([18, 19, 20, 21, 22, 23].map(d => [k(date(2027, 1, d)), 'T']));
  assert.equal(periodDsr(comp, start, end, reader(uma), () => [], { cycleTarget: 9 }).weeklyMissing, 0);
  assert.ok(periodDsr(sem, start, end, reader(uma), () => []).weeklyMissing >= 1);
}));

test('geração: a regra escolhida na tela vale mesmo quando a configuração da empresa é outra', () => {
  for (const config of ['semanal', 'ciclo']) {
    setDsrPolicy({ cycleStartDay: 16, metaDez: 'off', regime: config });
    try {
      const cob = { modo: 'minimo', dias: [6, 6, 6, 6, 6, 4, 4] };
      // 2 folgas por semana: 5 sábados + 5 domingos = 10 DSR para cada pessoa, com 2 em cada semana.
      const pol = policyDoRegime('semanal'), s = gerarAutomatica({ employees: team(9, 3), start, end, ops: '1111111', cobertura: cob, policy: pol });
      assert.equal(s.target, 10, config);
      assert.ok(dsr(ativa(s)).every(n => n === 10), `${config}: ${dsr(ativa(s))}`);
      assert.ok(semanas(ativa(s)).every(p => p.every(n => n >= 2)), `${config}: ${semanas(ativa(s)).join(' | ')}`);
      const vs = validateSchedule({ ...ativa(s), ops: s.ops, cycleTarget: s.target, policy: pol });
      assert.equal(vs.errors, 0);
      assert.deepEqual(vs.issues.flat().filter(x => /o alvo é/.test(x.text)), []);
      // Regime compensatório: cada pessoa fecha o ciclo com 9 DSR.
      const pc = policyDoRegime('compensatorio'), c = gerarAutomatica({ employees: team(9, 3), start, end, ops: '1111111', cobertura: cob, policy: pc });
      assert.equal(c.target, 9, config);
      assert.ok(dsr(ativa(c)).every(n => n === 9), `${config}: ${dsr(ativa(c))}`);
      assert.equal(validateSchedule({ ...ativa(c), ops: c.ops, cycleTarget: c.target, policy: pc }).errors, 0);
      // Padrão de grupo: o mesmo, com o desenho.
      const padrao = { nome: 'Rev', pessoas: 3, semanas: 1, dias: ['1111100', '0111110', '1101111'] };
      const gs = gerarPorGrupo({ employees: team(6, 2), padrao, start, end, policy: pol }), gc = gerarPorGrupo({ employees: team(6, 2), padrao, start, end, policy: pc });
      assert.equal(gs.target, 10);
      assert.ok(dsr(ativa(gs)).every(n => n === 10), String(dsr(ativa(gs))));
      assert.ok(semanas(ativa(gs)).every(p => p.every(n => n >= 2)));
      assert.equal(validateSchedule({ ...ativa(gs), ops: gs.ops, cycleTarget: gs.target, policy: pol }).errors, 0);
      assert.equal(gc.target, 9);
      assert.ok(dsr(ativa(gc)).every(n => n === 9), String(dsr(ativa(gc))));
      assert.equal(validateSchedule({ ...ativa(gc), ops: gc.ops, cycleTarget: gc.target, policy: pc }).errors, 0);
    } finally { setDsrPolicy({ cycleStartDay: 16 }); }
  }
});

test('2 folgas por semana: com o ciclo de 16/12 publicado (8 folgas), as da semana 11–17/01 caem em 16 e 17/01, no ciclo seguinte', () => {
  setDsrPolicy({ cycleStartDay: 16, metaDez: 'off', regime: 'semanal' });
  try {
    const employees = team(6, 2), ops = '1111110', cobertura = { modo: 'off' };
    const g1 = gerarAutomatica({ employees, ...cycleFor(date(2026, 12, 20)), ops, cobertura }), r1 = ativa(g1);
    assert.equal(g1.target, 8);                                         // 4 sábados + 4 domingos
    assert.ok(dsr(r1).every(n => n === 8), String(dsr(r1)));
    // Publica o ciclo de 16/12: ao gerar o de 16/01, os dias dele ficam como estão.
    const pub = new Map();
    r1.days.forEach((d, i) => { if (d.inPeriod) employees.forEach((e, pi) => pub.set(`${e.id}|${d.key}`, r1.codes[pi][i])); });
    const g2 = gerarAutomatica({ employees, ...cycleFor(date(2027, 1, 20)), ops, cobertura, fixed: (id, key) => pub.get(`${id}|${key}`) || null });
    const r2 = ativa(g2), at = key => r2.days.findIndex(d => d.key === key);
    assert.equal(g2.target, 10);                                        // 5 sábados + 5 domingos
    assert.ok(dsr(r2).every(n => n === 10), String(dsr(r2)));
    for (const row of r2.codes) {
      assert.deepEqual(['11', '12', '13', '14', '15'].map(d => row[at(`2027-01-${d}`)]), ['T', 'T', 'T', 'T', 'T']);
      assert.deepEqual([row[at('2027-01-16')], row[at('2027-01-17')]], ['F', 'F']);   // Seg–Sáb: ninguém no sábado 16/01
    }
    assert.ok(semanas(r2).every(p => p.every(n => n >= 2)));
    assert.equal(validateSchedule({ ...r2, ops, cycleTarget: g2.target }).errors, 0);
  } finally { setDsrPolicy({ cycleStartDay: 16 }); }
});

test('tela Gerar escala: a regra de DSR em cada modalidade, usada na geração, na conferência e na publicação', () => {
  const html = read('index.html'), js = read('js/generator-page.js');
  for (const px of ['g', 'gp']) {
    assert.match(html, new RegExp(`<input type="radio" name="${px}Regime" value="semanal" checked><span><b>2 folgas por semana</b>`));
    // A empresa não usa o regime compensatório: a opção não aparece mais.
    assert.doesNotMatch(html, new RegExp(`name="${px}Regime" value="compensatorio"`));
    assert.match(html, new RegExp(`id="${px}RegimeHint"`));
  }
  assert.ok(html.indexOf('name="gRegime"') < html.indexOf('id="gStep2"'), 'Escala automática: regra antes do passo 2');
  assert.ok(html.indexOf('name="gpRegime"') < html.indexOf('id="grT"'), 'Padrão de grupo: regra antes do passo 2');
  // Geração e conferência com a política da regra escolhida; o desenho do grupo também.
  assert.match(js, /const regime = regimeDe\(px\), policy = policyDoRegime\(regime\);/);
  assert.match(js, /M\.regime = regime; M\.policy = policy; M\.cicloInicio = dateKey\(cycle\.start\);/);
  assert.match(js, /cycleTarget: M\.res\.target, policy: M\.policy \}\)/);
  assert.match(js, /analisarPadrao\(GP\.padrao, \{ semanal: regimeDe\('gp'\) === 'semanal' \}\)/);
  assert.match(js, /generationTarget\(cycle\.start, cycle\.end, policyDoRegime\(regimeDe\('gp'\)\)\)/);
  // A fórmula só aparece no regime compensatório; 2 folgas por semana mostra os sábados e domingos do ciclo.
  assert.match(js, /<b>Regime compensatório\$\{desde\}:<\/b> \$\{cycleDays\} dias × 2 ÷ 7 = \$\{br\(formula\)\} → <b>\$\{res\.target\}<\/b> DSR por pessoa/);
  assert.match(js, /<b>2 folgas por semana\$\{desde\}:<\/b> \$\{sabados\} sábados \+ \$\{domingos\} domingos → <b>\$\{res\.target\}<\/b> DSR por pessoa/);
  assert.match(js, /\$\{sabados\} sábados \+ \$\{domingos\} domingos = <b>\$\{sabados \+ domingos\} folgas<\/b> por pessoa/);
  assert.match(html, /1 folga para cada sábado e cada domingo do ciclo \(ex\.: 4 sábados \+ 4 domingos = 8\)/);
  assert.doesNotMatch(js + html, /exato pela fórmula|\.cycleDsr\b|sem fórmula no ciclo|não é conferido/);
  // Publicação: grava a regra dos publicados antes dos lotes; sem a migração 027 só publica a regra da configuração.
  const pub = js.slice(js.indexOf('async function publish()'));
  assert.ok(pub.indexOf('gravarRegime(') > 0 && pub.indexOf('gravarRegime(') < pub.indexOf('saveScheduleBatch('));
  assert.match(js, /\['PGRST202', 'PGRST205', '42883', '42P01'\]\.includes\(error\?\.code\)/);
  assert.match(js, /if \(cycleFor\(new Date\(y, m - 1, d\)\)\.end < CHANGE_DATE\) return '';/);   // ciclo antes da 5×2: nada a gravar
  assert.match(js, /rode a migração sql\/027_regime_dsr_funcionario\.sql/);
  assert.match(read('js/data.js'), /db\.rpc\('definir_regime_dsr', \{ p_funcionarios: employeeIds, p_ciclo: cycleStart, p_regime: regime \}\)/);
  // O calendário carrega a regra de cada um (opcional sem a migração).
  assert.match(read('js/app.js'), /dsrRegimes\(\)\.catch\(optional\)/);
  // Só 2 folgas por semana no site: as regras gravadas por funcionário não valem.
  assert.match(read('js/app.js'), /setRegimesFuncionarios\(\[\]\);/);
});

test('migração 027: regra por funcionário e ciclo, gatilho pela regra de cada um e reversão', () => {
  const sql = read('sql/027_regime_dsr_funcionario.sql'), rb = read('sql/027_rollback.sql');
  assert.match(sql, /create table public\.regime_dsr_funcionario/);
  assert.match(sql, /constraint regime_dsr_funcionario_unico unique \(funcionario_id, ciclo_inicio\)/);
  assert.match(sql, /check \(regime in \('semanal', 'compensatorio'\)\)/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.regime_dsr_funcionario from public, anon, authenticated;/);
  assert.match(sql, /public\.pode_ver_funcionario\(f\.equipe, f\.gestor_id\)/);
  assert.match(sql, /public\.pode_gerir_funcionario\(v_func\.equipe, v_func\.gestor_id\)/);
  assert.match(sql, /when 'compensatorio' then 'ciclo' else 'semanal'/);
  assert.match(sql, /v_regime := public\.regime_dsr_em\(new\.funcionario_id, new\.data\);/);
  assert.doesNotMatch(sql, /v_regime := coalesce\(public\.config_escala_valor\('regime_dsr'\)/);
  assert.match(sql, /v_minimo := ceil\(\(v_fim - v_inicio \+ 1\) \* 2 \/ 7\.0\)::integer/);
  assert.match(sql, /sete dias consecutivos não são permitidos/);
  assert.match(sql, /grant execute on function public\.definir_regime_dsr\(uuid\[\], date, text\) to authenticated;/);
  assert.match(sql, /revoke execute on function public\.inicio_ciclo_dsr\(date\), public\.regime_dsr_em\(uuid, date\) from public, anon, authenticated;/);
  assert.match(sql, /p_ciclo < date '2026-12-16'/);
  assert.match(rb, /v_regime := coalesce\(public\.config_escala_valor\('regime_dsr'\),'semanal'\);/);
  assert.match(rb, /drop table if exists public\.regime_dsr_funcionario;/);
  assert.match(read('sql/admin/verificar_migracoes.sql'), /"027_regime_dsr_funcionario"/);
});

test('prévia do Gerar escala: colunas DSR ciclo, Sáb · Dom e Alertas com largura fixa, fundo e etiqueta de alerta colorida', () => {
  const js = read('js/generator-page.js'), css = read('css/style.css'), html = read('index.html');
  assert.match(js, /<th scope="col" class="sum sum-first"[^>]*>DSR<br>\$\{mesDoCalendario \? 'mês' : 'ciclo'\}<\/th><th scope="col" class="sum"[^>]*>Sáb<br>Dom<\/th><th scope="col" class="sum">Alertas<\/th>/);
  assert.match(js, /<span class="al-tag \$\{state\}">\$\{list\.length \? \(errors \? '⛔ ' : '⚠ '\) \+ list\.length : '✓ ok'\}<\/span>/);
  assert.equal(js.match(/\$\{resumoVazio\}<\/tr>/g).length, 2);            // linhas "Trabalhando no dia" e "De folga no dia"
  assert.match(css, /\.gen-grid \.sum \{ width: 56px; min-width: 56px;/);
  for (const s of ['ok', 'warn', 'bad']) assert.match(css, new RegExp(`\\.gen-grid \\.al-tag\\.${s} \\{ background: var\\(--`));
  assert.doesNotMatch(css, /\.gen-grid td\.fds \{[^}]*var\(--mut\)/);
  assert.match(html, /style\.css\?v=[\w-]+/);
  assert.match(read('js/app.js'), /generator-page\.js\?v=[\w-]+/);
});
