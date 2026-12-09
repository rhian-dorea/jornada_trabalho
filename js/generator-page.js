// Tela "Gerar escala": importar ativos, gerar, comparar, ajustar, exportar e publicar.
import { journeys, saveScheduleBatch, importEmployees, mySectors } from './data.js?v=ferias';
import { deFerias } from './ferias.js?v=ferias';
import { MODELS, parseOps, buildPeriodDays, generateSchedule, buildSchedule, applyPeriodGoal, fitCycleTarget, validateSchedule,
  toJourneyItems, chunkByEmployee, compareSchedules, isWork, dateKey } from './scheduler.js?v=cobertura';
import { DIAS_SEMANA, MODOS_COBERTURA, PRIORIDADES, CONSECUTIVAS, normalizarCobertura, aplicarDiasUteis, coberturaPorDia, verificarViabilidade,
  conferirCobertura, conferirPreferencias, resumoFolgas, lerCoberturas, salvarCobertura, excluirCobertura } from './cobertura.js?v=cobertura';
import { otimizarEscala } from './otimizador-escala.js?v=cobertura';
import { getDsrPolicy, periodRanges, cycleFor, activeCycleTarget, CHANGE_DATE } from './schedule-policy.js?v=analise-ciclo';
import { holidayFor } from './holidays.js?v=20261205-1';
import { loadSheetJS, scheduleRows, downloadWorkbook } from './xlsx-export.js?v=ferias';
import { parseSheets, workbookSheets, pendingSex, importPayload } from './roster-import.js?v=20261205-1';
import { createMultiFilters, SEM } from './filtros-funcionarios.js?v=filtro-multi';
import { GRUPO_LIMITES, DIAS, novoPadrao, redimensionar, alternarDia, escalonar, analisarPadrao, nomeDia, validarEscolha,
  ajustesDoPadrao, lerPadroes, salvarPadrao, excluirPadrao } from './padrao-grupo.js?v=cobertura';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const DW = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'], DWN = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
// D = DSR, F = Férias (migração 026).
const CELL = { T: 'T', HT: 'T◆', F: 'D', H: '◆', V: 'F' };
const REC = { trabalho: 'T', folga: 'F', feriado: 'H' };

export function initGenerator(ctx) {
  // ctx: { state(): {emps, role, schedule}, refresh(), toast(msg, ok), explain(error) }
  const G = { man: new Map(), rec: {}, variants: [], active: 0, ops: parseOps('1111110'), roster: null, busy: false, seed: 0 };

  $('#gModel').innerHTML = MODELS.map(m => `<option value="${m.value}">${esc(m.label)}</option>`).join('') + '<option value="custom">Personalizado (marque os dias)</option>';
  $('#gModel').value = '1111110';
  // Ciclos da escala (padrão: 16 a 15). O primeiro da nova regra é 16/12/2026 a 15/01/2027.
  const fmtDate = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  function fillCycles() {
    const select = $('#gCycle'), current = select.value, today = new Date(), startDay = getDsrPolicy().cycleStartDay;
    const first = cycleFor(today < CHANGE_DATE ? today : CHANGE_DATE, startDay).start, options = [];
    for (let i = 0, d = first; i < 14; i++, d = new Date(d.getFullYear(), d.getMonth() + 1, d.getDate())) {
      const { start, end } = cycleFor(d, startDay);
      options.push(new Option(`${fmtDate(start)} a ${fmtDate(end)}${+start === +CHANGE_DATE ? ' (início da 5×2)' : start < CHANGE_DATE && end >= CHANGE_DATE ? ' (transição)' : ''}`, dateKey(start)));
    }
    select.replaceChildren(...options);
    const fallback = dateKey(cycleFor(today < CHANGE_DATE ? CHANGE_DATE : today, startDay).start);
    select.value = [...select.options].some(o => o.value === current) ? current : fallback;
    $('#gCycleLabel').textContent = startDay === 1 ? 'Mês' : `Ciclo (dia ${startDay} ao dia ${startDay - 1})`;
  }
  function currentCycle() {
    const [y, m, d] = ($('#gCycle').value || '').split('-').map(Number);
    return y ? cycleFor(new Date(y, m - 1, d)) : null;
  }

  // Publicar a partir de: por padrão hoje (ou o início do ciclo, se for futuro). Dias anteriores não são reescritos.
  function resetFrom() {
    const cycle = currentCycle(); if (!cycle) return;
    const first = dateKey(cycle.start), last = dateKey(cycle.end), today = dateKey(new Date());
    Object.assign($('#gFrom'), { min: first, max: last, value: today > first ? (today > last ? last : today) : first });
  }
  const publishFrom = () => $('#gFrom').value || '';

  function drawOps() {
    $('#gOpsBox').innerHTML = DWN.map((d, i) => `<label class="gen-check"><input type="checkbox" data-op="${i}"${G.ops[i] ? ' checked' : ''}> ${d}</label>`).join('');
    drawCoverage();
  }

  // Padrão de cobertura (cobertura.js): modo e pessoas por dia da semana; dias sem operação ficam marcados.
  $('#gCovMode').innerHTML = Object.entries(MODOS_COBERTURA).map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('');
  $('#gConsec').innerHTML = Object.entries(CONSECUTIVAS).map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('');
  $('#gPrio').innerHTML = Object.entries(PRIORIDADES).map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('');
  function drawCoverage(cob = readCoverage()) {
    const off = cob.modo === 'off';
    $('#gCovDays').innerHTML = DIAS_SEMANA.map((d, i) => `<label class="cov-day${G.ops[i] ? '' : ' no-op'}"${G.ops[i] ? '' : ' title="Dia fora dos dias de operação"'}><span>${d}</span>`
      + `<input type="number" min="0" max="500" inputmode="numeric" data-cov="${i}" value="${cob.dias[i]}"${off ? ' disabled' : ''} aria-label="Pessoas trabalhando ${esc(d)}"></label>`).join('');
    $('#gCovWeek').disabled = off;
    $('#gCovPanel').classList.toggle('off', off);
    $('#gCovHint').textContent = off ? 'Sem padrão: o gerador só segue as regras de jornada e descanso e espalha as folgas.'
      : cob.modo === 'exato' ? 'Exata: o gerador busca exatamente essa quantidade trabalhando em cada dia (nem menos, nem mais).'
      : 'Mínima: o gerador garante pelo menos essa quantidade trabalhando em cada dia; o que sobrar é espalhado.';
  }
  function readCoverage() {
    const inputs = [...document.querySelectorAll('#gCovDays input')];
    return normalizarCobertura({ nome: $('#gCovName').value, modo: $('#gCovMode').value, dias: inputs.length ? inputs.map(x => x.value) : G.covDias });
  }
  function fillSavedCoverage(selected = $('#gCovSaved').value) {
    const list = lerCoberturas();
    $('#gCovSaved').innerHTML = '<option value="">Novo padrão</option>' + list.map(p => `<option value="${esc(p.nome)}">${esc(p.nome)} · ${esc(MODOS_COBERTURA[p.modo])} · ${p.dias.join('/')}</option>`).join('');
    $('#gCovSaved').value = list.some(p => p.nome === selected) ? selected : '';
    $('#gCovDelete').hidden = !$('#gCovSaved').value;
  }
  // Preferências de distribuição das folgas.
  const readPrefs = () => ({
    consecutivas: $('#gConsec').value, maxSeguidas: Math.max(0, Math.min(7, Math.trunc(+$('#gMaxRun').value) || 0)), prioridade: $('#gPrio').value,
    equilibrarDias: $('#gBalDays').checked, equilibrarFds: $('#gBalWeekend').checked, alternar: $('#gAlternate').checked, preservar: $('#gPreserve').checked
  });
  G.covDias = [0, 0, 0, 0, 0, 0, 0];
  drawOps(); fillCycles(); resetFrom(); fillSavedCoverage();
  const message = (text, error = false) => { $('#gMsg').textContent = text; $('#gMsg').classList.toggle('error', error); };
  // Aviso logo acima da grade, perto de onde a troca é feita: 'erro' (ajuste bloqueado) ou 'aviso' (6 dias seguidos).
  const notice = (text = '', level = 'aviso') => {
    const box = $('#gNotice'); box.hidden = !text;
    box.className = 'gen-notice ' + level;
    box.querySelector('span').textContent = text;
  };
  // Publicar: gestor, administrador e login geral (022); o banco confere o acesso a cada funcionário.
  const canEdit = () => ['gestor', 'administrador', 'geral'].includes(ctx.state().role);
  const installed = () => ctx.state().schedule?.installed;

  // Quem entra na escala: funcionários ativos que passam nos filtros de funcionário, função, setor e gestor.
  // Cada filtro aceita 1 ou mais opções marcadas; os filtros se ajustam entre si (cascata).
  const activeEmployees = () => ctx.state().emps.filter(e => e.ativo);
  const filters = createMultiFilters({ employee: '#gEmp', role: '#gRole', sector: '#gSector', city: '#gCity', manager: '#gManager' }, () => {
    fillFilters(); G.man.clear(); G.compared = false; renderEmpty(); message('');
  }, { chips: '#gChips' });
  function teamEmployees() {
    return filters.apply(activeEmployees()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  function renderRegime() {
    const p = getDsrPolicy();
    const regime = p.regime === 'ciclo' ? 'Por ciclo: ⌈dias × 2 ÷ 7⌉ DSR no ciclo (31 dias → 9), em qualquer dia, sem mínimo por semana'
      : p.regime === 'semanal' ? 'Semanal sem ACT/CCT: 2 DSR em cada semana (Portaria 2.041, art. 4º, § 1º)'
      : 'Compensatório (ACT/CCT): média de 2 DSR por semana no mês e no máximo 6 dias seguidos';
    const meta = { aviso: 'aviso (não bloqueia)', obrigatoria: 'obrigatória', off: 'desligada' }[p.metaDez];
    $('#genRegime').innerHTML = `<span class="pill"><b>Regime:</b> ${esc(regime)}</span><span class="pill"><b>Meta dez/26 (1+1+5):</b> ${meta}</span>`
      + `<span class="pill" title="${p.jornadaMin > 480 ? 'Acima de 8h por dia sem acordo coletivo: base na liminar do STF (ADIs 8041/8042), que ainda pode mudar no julgamento.' : ''}"><b>Jornada:</b> ${Math.floor(p.jornadaMin / 60)}h${pad(p.jornadaMin % 60)}${p.jornadaMin === 504 ? ' · 42h/semana (liminar STF)' : ''}</span>`
      + `<span class="pill" title="${p.cycleDsr === 'exato' ? 'Política da empresa: cada pessoa fecha o ciclo com ⌈dias × 2 ÷ 7⌉ DSR. A folga que sobra na semana que atravessa o fim do ciclo vai para o ciclo seguinte (a semana continua com 2 DSR).' : 'Só a regra semanal: o total do ciclo varia por pessoa.'}"><b>DSR no ciclo:</b> ${p.cycleDsr === 'exato' ? 'exato pela fórmula' : 'livre'}</span>`
      + (p.comercio ? '<span class="pill">Comércio: domingo a cada 3 semanas</span>' : '')
      + (installed() ? '' : '<span class="pill bad">Migração 017 pendente: publicar e importar ficam indisponíveis (ver docs/CONFIGURACAO_SUPABASE.md)</span>');
  }

  function fillFilters() {
    filters.fill(activeEmployees());
    const n = teamEmployees().length;
    $('#gCount').textContent = n === 1 ? '1 funcionário' : `${n} funcionários`;
    $('#gCount').classList.toggle('zero', !n);
    $('#gClearFilters').hidden = !filters.active();
  }

  // Dias fora do mês e dias anteriores a "publicar a partir de" usam o que já está gravado, se houver.
  // "Preservar folgas já gravadas": DSR e feriado já lançados no período ficam como estão (não viram trabalho).
  const fixed = (days, preservar = false) => {
    const from = publishFrom(), kept = new Set(days.filter(d => !d.inPeriod || d.key < from).map(d => d.key));
    const saved = (id, key) => { const r = G.rec[id]?.[key]; return preservar && (r === 'F' || r === 'H') ? r : null; };
    // Férias vêm antes de tudo: o dia fica 'V' (não vira trabalho nem DSR e não é publicado).
    return (id, key) => deFerias(id, key) ? 'V' : G.man.get(`${id}|${key}`) || (kept.has(key) ? G.rec[id]?.[key] || null : saved(id, key));
  };
  const history = (id, date) => G.rec[id]?.[dateKey(date)] || '';

  // outra = true: "Gerar outra opção" (outra semente: muda a ordem e o desempate, mantendo as regras).
  async function generate({ outra = false } = {}) {
    if (G.busy) return;
    const cycle = currentCycle();
    if (!cycle) { message('Escolha o ciclo.', true); return; }
    const employees = teamEmployees();
    if (!employees.length) { message('Nenhum funcionário ativo com esses filtros.', true); renderEmpty(); return; }
    if (outra) G.seed++;
    G.busy = true; message('Gerando…');
    // Deixa a mensagem aparecer antes do cálculo (equipes grandes levam 1 a 2 segundos).
    await new Promise(r => setTimeout(r, 0));
    try {
      const days = buildPeriodDays(cycle.start, cycle.end);
      const first = days[0].date;
      // 35 dias antes da grade: cobre sequências de trabalho e até 5 domingos anteriores.
      const rows = await journeys(dateKey(new Date(first.getFullYear(), first.getMonth(), first.getDate() - 35)), days.at(-1).key);
      G.rec = {};
      for (const r of rows) (G.rec[r.funcionario_id] ??= {})[r.data] = REC[r.situacao] || '';
      const cob = readCoverage(), prefs = readPrefs(), from = publishFrom(), holidayOff = $('#gHoliday').checked;
      const required = coberturaPorDia(cob, days, { ops: G.ops, from, holidayOff });
      const opts = { employees, start: cycle.start, end: cycle.end, ops: G.ops, consecutivas: prefs.consecutivas, required, seed: G.seed,
        holidayOff, minPerDay: 0, fixed: fixed(days, prefs.preservar), history };
      const p = getDsrPolicy();
      // DSR exato no ciclo (padrão): cada pessoa fecha com ⌈dias × 2 ÷ 7⌉, movendo folgas nas semanas de borda.
      const target = activeCycleTarget(cycle.start, cycle.end, p);
      const fit = (r, protect = []) => target ? fitCycleTarget(r, target, { fixed: opts.fixed, history, protect }) : r;
      // Viabilidade antes de gerar: o que não couber é informado e marcado; as regras obrigatórias não são afrouxadas.
      G.feas = verificarViabilidade({ employees, days, cobertura: cob, ops: G.ops, fixed: opts.fixed, history, holidayOff, policy: p, target, from,
        consecutivas: prefs.consecutivas, maxSeguidas: prefs.maxSeguidas });
      // Otimização: troca DSR e trabalho de cada pessoa para atender a cobertura e as preferências (mesmo número de DSR).
      const enforced = periodRanges(cycle.start, cycle.end, 'enforced', p);
      const tune = (r, protect = []) => otimizarEscala(r, { required, modo: cob.modo, fixed: opts.fixed, history, policy: p, from,
        protect: [...enforced, ...protect], seed: G.seed, ...prefs });
      G.target = target; G.cov = cob; G.prefs = prefs; G.required = required;
      // Meta da empresa de dez/2026 (5 DSR em 16–31/12): só aparece no ciclo que a contém inteira.
      const goals = periodRanges(cycle.start, cycle.end, 'company').filter(r => r.from.getFullYear() === 2026 && r.from.getMonth() === 11 && r.from.getDate() === 16);
      // Abas "Só a lei" × "Meta da empresa" só quando a meta de dezembro está ligada (aviso ou obrigatória).
      // Com meta_dez_2026 = off, aparece uma escala só: a da lei (2 DSR por semana e o alvo do ciclo).
      if (goals.length && p.regime === 'semanal' && p.metaDez !== 'off') {
        const law = tune(fit({ ...generateSchedule(opts), added: 0 })), meta = tune(fit(applyPeriodGoal(law, goals, opts.fixed), goals), goals);
        G.variants = [{ name: 'Só a lei (4 DSR em 16–31)', short: 'so-a-lei', result: law },
          { name: 'Meta da empresa (5 DSR em 16–31)', short: 'meta-empresa', result: meta }];
        if (G.active > 1 || !G.variants[G.active] || !G.compared) G.active = p.metaDez === 'obrigatoria' ? 1 : 0;
        G.compared = true;
      } else {
        G.variants = [{ name: 'Escala', short: 'escala', result: tune(fit(buildSchedule(opts))) }];
        G.active = 0; G.compared = false;
      }
      G.opts = opts;
      render();
      message(G.seed ? `Opção ${G.seed + 1} gerada.` : '');
    } catch (error) { message(ctx.explain(error), true); }
    finally { G.busy = false; }
  }

  function check(result) {
    return validateSchedule({ ...result, ops: G.opts.ops, holidayOff: G.opts.holidayOff, minPerDay: G.opts.minPerDay, history, cycleTarget: G.target });
  }

  function renderEmpty() {
    G.variants = []; G.feas = null; notice();
    for (const id of ['#gGrid', '#gSummary', '#gCompare', '#gAlerts', '#gFeas']) $(id).innerHTML = '';
    $('#gVariants').hidden = true; $('#gExport').disabled = true; $('#gPublish').disabled = true; $('#gAgain').disabled = true;
  }

  // Painel de viabilidade (antes da prévia): conflitos, dias sem gente suficiente e sugestões de ajuste.
  function renderFeas() {
    const f = G.feas, box = $('#gFeas');
    if (!f) { box.innerHTML = ''; return; }
    const impossiveis = f.conflitos.filter(x => x.nivel === 'impossivel'), infos = f.conflitos.filter(x => x.nivel !== 'impossivel');
    if (!f.conflitos.length) {
      box.innerHTML = G.cov?.modo !== 'off' ? `<div class="feas ok" role="status"><b>Padrão viável.</b> A equipe tem ${f.capacidade} dias de trabalho no período para ${f.demanda} pedidos no padrão (${esc(MODOS_COBERTURA[G.cov.modo].toLowerCase())}).</div>` : '';
      return;
    }
    const item = x => `<li><span>${esc(x.texto)}</span>${x.sugestao ? `<small>Sugestão: ${esc(x.sugestao)}</small>` : ''}</li>`;
    box.innerHTML = (impossiveis.length ? `<div class="feas bad" role="alert"><b>Não dá para atender tudo o que foi pedido sem quebrar as regras obrigatórias.</b>`
      + `<p>A prévia abaixo é a melhor escala possível dentro das regras; o que ficou fora do pedido está marcado nela e na conferência. Nenhuma regra obrigatória foi afrouxada.</p><ul>${impossiveis.map(item).join('')}</ul></div>` : '')
      + (infos.length ? `<div class="feas info"><ul>${infos.map(item).join('')}</ul></div>` : '');
  }

  function render() {
    const variant = G.variants[G.active];
    if (!variant) { renderEmpty(); return; }
    const { result } = variant, v = check(result), { days, codes, employees } = result;
    renderFeas();
    $('#gAgain').disabled = false;
    // Cobertura alcançada × pedida e preferências de folga não atendidas (não conformidades).
    const cov = conferirCobertura(result, G.required, G.cov?.modo), folgas = resumoFolgas(result, publishFrom());
    const prefIssues = conferirPreferencias(result, { ...G.prefs, from: publishFrom(), history, fixed: G.opts?.fixed });
    const prefCount = prefIssues.reduce((n, list) => n + list.length, 0);
    G.nonConform = { cobertura: cov ? cov.falta.length + cov.sobra.length : 0, preferencias: prefCount };
    $('#gVariants').hidden = G.variants.length < 2;
    $('#gVariants').innerHTML = G.variants.map((x, i) => {
      const errors = check(x.result).errors;
      return `<button data-variant="${i}" class="${i === G.active ? 'on' : ''}" aria-pressed="${i === G.active}">${esc(x.name)}${errors ? ` · ⛔ ${errors}` : ''}</button>`;
    }).join('');
    const withErr = v.issues.filter(list => list.some(x => x.level === 'erro')).length;
    const withWarn = v.issues.filter(list => list.some(x => x.level === 'aviso') && !list.some(x => x.level === 'erro')).length;
    const totalDsr = v.dsrCount.reduce((a, b) => a + b, 0), avg = employees.length ? totalDsr / employees.length : 0;
    // Referência da fórmula da Portaria (dias × 2 ÷ 7, arredondado para cima). Só informativa: sem ACT/CCT vale 2 DSR por semana.
    const cycleDays = days.filter(d => d.inPeriod).length, formula = cycleDays * 2 / 7;
    const br = (n, dec = 2) => n.toFixed(dec).replace('.', ',');
    // Dias do ciclo em que ninguém trabalha (0 na linha "Trabalhando no dia"): aviso no resumo, na grade e na conferência.
    const ddmm = d => pad(d.getDate()) + '/' + pad(d.getMonth() + 1);
    const zeroDays = v.coverage.flatMap((n, i) => days[i].inPeriod && n === 0 ? [i] : []);
    $('#gSummary').innerHTML = `<span class="pill"><b>${employees.length}</b> pessoas</span>`
      + `<span class="pill ${withErr ? 'bad' : 'ok'}"><b>${withErr}</b> com erro</span>`
      + `<span class="pill ${withWarn ? 'warn' : ''}"><b>${withWarn}</b> só com aviso</span>`
      + (zeroDays.length ? `<span class="pill bad" title="${esc(zeroDays.map(i => ddmm(days[i].date)).join(', '))}"><b>${zeroDays.length}</b> ${zeroDays.length === 1 ? 'dia' : 'dias'} sem ninguém trabalhando</span>` : '')
      + (cov ? `<span class="pill ${cov.falta.length || cov.sobra.length ? 'bad' : 'ok'}" title="${esc(cov.falta.length ? cov.falta.length + ' dia(s) abaixo do pedido' : '')}${esc(cov.sobra.length ? (cov.falta.length ? ' · ' : '') + cov.sobra.length + ' dia(s) acima do pedido' : '')}"><b>Cobertura ${cov.modo === 'exato' ? 'exata' : 'mínima'}:</b> ${cov.atendidos} de ${cov.total} dias atendidos</span>` : '')
      + (prefCount ? `<span class="pill warn"><b>${prefCount}</b> preferência(s) de folga não atendida(s)</span>` : '')
      + (G.seed ? `<span class="pill"><b>Opção ${G.seed + 1}</b></span>` : '')
      + `<span class="pill ${G.target ? 'ok' : ''}" title="Fórmula da Portaria MTE 2.041/2026, art. 4º, § 4º, aplicada aos dias do ciclo. ${G.target ? 'Configurado como alvo exato do ciclo (política da empresa).' : 'Só referência: sem acordo coletivo vale 2 DSR em cada semana.'}"><b>Fórmula:</b> ${cycleDays} dias × 2 ÷ 7 = ${br(formula)} → <b>${Math.ceil(formula)}</b> DSR ${G.target ? '(alvo do ciclo, cada pessoa)' : '(referência)'}</span>`
      + `<span class="pill" title="Média do que o gerador distribuiu: total de DSR no ciclo dividido pelo número de pessoas. Varia por pessoa (8, 9 ou 10) conforme a última semana do ciclo cai dentro ou fora dele."><b>Média distribuída:</b> ${br(avg, 1)} DSR por pessoa (${totalDsr} DSR ÷ ${employees.length} ${employees.length === 1 ? 'pessoa' : 'pessoas'})</span>`
      + (G.man.size ? `<span class="pill"><b>${G.man.size}</b> ajustes manuais</span>` : '');
    renderCompare();
    // A grade mostra só os dias do ciclo; os dias da semana que ficam fora (ex.: 14–15/12, 16–17/01)
    // continuam na conta das 2 folgas por semana, mas não aparecem para evitar confusão.
    // "Trabalhando no dia" fica no topo, logo abaixo dos dias, e acompanha a rolagem da grade.
    // Conta só quem está na grade (os filtros escolhidos), como antes; cada número vai num selo para não
    // se misturar com a data do cabeçalho (ex.: dia 16 com 5 pessoas não pode parecer "165").
    const covRow = `<tr class="cov"><th scope="row" class="nm">Trabalhando no dia<small>de ${employees.length} ${employees.length === 1 ? 'pessoa' : 'pessoas'} na grade</small></th><td></td>${v.coverage.map((n, i) => {
      if (!days[i].inPeriod) return '';
      const c = cov?.porIndice.get(i), status = c?.status || '';
      const tip = ddmm(days[i].date) + ': ' + (n === 0 ? 'ninguém trabalhando neste dia' : n + ' de ' + employees.length + ' trabalhando') + (days[i].holiday ? ' (feriado: ' + days[i].holiday.nome + ')' : '')
        + (c ? ` · pedido: ${cov.modo === 'exato' ? 'exatamente' : 'pelo menos'} ${c.pedido}${status === 'falta' ? ` (faltam ${c.pedido - n})` : status === 'sobra' ? ` (sobram ${n - c.pedido})` : ' (atendido)'}` : '');
      return `<td class="${n === 0 ? 'zero' : status === 'falta' ? 'low' : status === 'sobra' ? 'over' : ''}" title="${esc(tip)}"><b class="cov-n">${n === 0 ? '<span aria-hidden="true">⚠ </span>0' : n}</b>${c ? `<small class="cov-req ${status}">${cov.modo === 'exato' ? '=' : '≥'}${c.pedido}</small>` : ''}</td>`;
    }).join('')}<td></td><td></td><td></td></tr>`;
    // Rodapé: de folga em cada dia (DSR e feriado), para comparar com quem trabalha.
    const offRow = `<tr class="off-row"><th scope="row" class="nm">De folga no dia<small>DSR e feriado</small></th><td></td>${days.map((d, i) => !d.inPeriod ? ''
      : `<td>${codes.reduce((sum, row) => sum + (row[i] === 'F' || row[i] === 'H' ? 1 : 0), 0)}</td>`).join('')}<td></td><td></td><td></td></tr>`;
    const head = `<tr><th class="nm" scope="col">Colaborador</th><th scope="col">Sexo</th>${days.map(d => !d.inPeriod ? '' : `<th scope="col" class="${d.holiday ? 'hol ' : ''}${d.inPeriod ? '' : 'out '}${d.dow === 6 ? 'sun' : ''}" title="${esc(d.key + (d.holiday ? ' — ' + d.holiday.nome : ''))}">${DW[d.dow]}<br>${d.date.getDate()}</th>`).join('')}<th scope="col" title="Total de DSR no ciclo (informativo: a regra é 2 por semana)">DSR ciclo</th><th scope="col" title="Sábados e domingos de folga no período (a partir de Publicar a partir de)">Sáb · Dom</th><th scope="col">Alertas</th></tr>`;
    const from = publishFrom();
    const body = employees.map((e, pi) => {
      const list = v.issues[pi].concat(prefIssues[pi]), errors = list.filter(x => x.level === 'erro').length;
      const cells = codes[pi].map((c, i) => {
        if (!days[i].inPeriod) return '';
        const d = days[i], man = G.man.has(`${e.id}|${d.key}`), editable = d.inPeriod && d.key >= from && c !== 'V', h = holidayFor(d.date, e.municipio);
        return `<td class="c ${c}${d.inPeriod ? '' : ' out'}${d.inPeriod && !editable ? ' past' : ''}${h ? ' hol' : ''}${v.flags[pi][i] ? ' v-' + v.flags[pi][i] : ''}${man ? ' man' : ''}"${editable ? ` data-p="${pi}" data-i="${i}" tabindex="0" role="button"` : ''} title="${esc(`${e.nome} · ${d.key}${h ? ' · ' + h.nome + (h.municipio ? ' (' + h.municipio + ')' : '') : ''}${c === 'V' ? ' · férias' : editable ? '' : ' · não será publicado'}`)}">${CELL[c]}</td>`;
      }).join('');
      const state = errors ? 'bad' : list.length ? 'warn' : 'ok';
      // Linha de uma altura só: nome e detalhes na mesma linha (cortados com …); o texto inteiro aparece no mouse.
      const info = [e.cargo, e.equipe, e.municipio, e.gestor && 'Gestor: ' + e.gestor].filter(Boolean).join(' · ');
      return `<tr><th scope="row" class="nm" title="${esc(e.nome + (info ? ' · ' + info : ''))}"><b>${esc(e.nome)}</b><small>${esc(info)}</small></th><td class="sx">${e.sexo}</td>${cells}<td class="num">${v.dsrCount[pi]}</td><td class="num fds" title="${folgas[pi].sabados} sábado(s) e ${folgas[pi].domingos} domingo(s) de folga">${folgas[pi].sabados} · ${folgas[pi].domingos}</td><td class="al ${state}" title="${esc(list.map(x => x.text).join('\n'))}">${list.length ? (errors ? '⛔ ' : '⚠ ') + list.length : 'ok'}</td></tr>`;
    }).join('');
    $('#gGrid').innerHTML = `<table><thead>${head}${covRow}</thead><tbody>${body}</tbody><tfoot>${offRow}</tfoot></table>`;
    const covLines = cov ? cov.dias.filter(x => x.status !== 'ok').map(x => `<li class="${x.status === 'falta' ? 'erro' : 'aviso'}"><b>${ddmm(x.date)} (${DWN[x.dow]})</b>: ${x.trabalhando} trabalhando; o padrão pede ${cov.modo === 'exato' ? 'exatamente' : 'pelo menos'} ${x.pedido} (${x.status === 'falta' ? 'faltam ' + (x.pedido - x.trabalhando) : 'sobram ' + (x.trabalhando - x.pedido)}).</li>`) : [];
    const lines = zeroDays.map(i => `<li class="erro"><b>${ddmm(days[i].date)} (${DWN[days[i].dow]})</b>: ninguém trabalhando neste dia.</li>`)
      .concat(covLines)
      .concat(v.general.map(x => `<li class="${x.level}">${esc(x.text)}</li>`))
      .concat(v.issues.flatMap((list, pi) => list.concat(prefIssues[pi]).map(x => `<li class="${x.level}"><b>${esc(employees[pi].nome)}</b>: ${esc(x.text)}</li>`)));
    $('#gAlerts').innerHTML = `<h3>Conferência</h3>` + (lines.length ? `<ul>${lines.slice(0, 300).join('')}${lines.length > 300 ? `<li>… e mais ${lines.length - 300}</li>` : ''}</ul>`
      : '<p class="ok">Nenhum alerta: a escala cumpre as regras conferidas.</p>');
    $('#gExport').disabled = false;
    $('#gPublish').disabled = !v.publishable || !canEdit() || !installed();
    $('#gPublish').title = !v.publishable ? 'Corrija os itens em vermelho antes de publicar.' : !installed() ? 'Aplique a migração 017 no Supabase.' : '';
  }

  function renderCompare() {
    if (G.variants.length < 2) { $('#gCompare').innerHTML = ''; return; }
    const diff = compareSchedules(G.variants[0].result, G.variants[1].result);
    const rows = diff.days.map(d => `<tr><td>${pad(d.date.getDate())}/${pad(d.date.getMonth() + 1)} (${DWN[(d.date.getDay() + 6) % 7]})</td><td class="num">${d.base}</td><td class="num">${d.other}</td><td class="num">${d.other - d.base}</td></tr>`).join('');
    $('#gCompare').innerHTML = `<div class="panel gen-compare-box"><span class="eyebrow">Comparação dezembro/2026</span>`
      + `<p><b>Só a lei</b>: 2 DSR em cada semana (Portaria 2.041, art. 4º, § 1º). Em 16–31/12 caem 4 DSR + o Natal; as folgas de 2 e 3/1 pertencem à semana de 28/12 a 3/1.<br>`
      + `<b>Meta da empresa</b>: a mesma escala com <b>+${diff.extraFolgas}</b> folga(s), uma por pessoa, no dia menos carregado de 28 a 31/12. É política interna, não exigência da Portaria.</p>`
      + (rows ? `<table class="gen-compare-table"><thead><tr><th>Dia</th><th>Trabalhando (lei)</th><th>Trabalhando (meta)</th><th>Diferença</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>As duas versões são iguais.</p>')
      + '</div>';
  }

  // Regras que bloqueiam o ajuste manual: 7 dias seguidos de trabalho e mulher em 2 domingos seguidos.
  // Regras que só avisam na troca: 6 dias seguidos de trabalho e semana com 6 dias de trabalho.
  const BLOCKING = new Set(['seguidos', 'domingo-mulher']), WARNING = new Set(['seis-seguidos', 'seis-dias']);
  const issuesOf = (result, id, rules) => {
    const pi = result.employees.findIndex(x => x.id === id);
    return pi < 0 ? [] : check(result).issues[pi].filter(x => rules.has(x.rule)).map(x => x.text);
  };
  const blocking = (result, id) => issuesOf(result, id, BLOCKING);

  // Clique na célula: alterna trabalho ↔ folga e refaz a escala. Se o resultado criar 7 dias seguidos de
  // trabalho ou 2 domingos seguidos para uma mulher, o ajuste é desfeito e aparece o motivo.
  async function toggleCell(cell) {
    const variant = G.variants[G.active]; if (!variant) return;
    const { result } = variant, pi = +cell.dataset.p, i = +cell.dataset.i, e = result.employees[pi], d = result.days[i];
    const keyMan = `${e.id}|${d.key}`, code = result.codes[pi][i], previous = G.man.get(keyMan);
    const before = new Set(blocking(result, e.id)), warnedBefore = new Set(issuesOf(result, e.id, WARNING));
    notice();
    if (G.man.has(keyMan)) G.man.delete(keyMan); else G.man.set(keyMan, isWork(code) ? 'F' : 'T');
    await generate();
    const now = G.variants[G.active]?.result, added = now ? blocking(now, e.id).filter(t => !before.has(t)) : [];
    if (added.length) {
      if (previous === undefined) G.man.delete(keyMan); else G.man.set(keyMan, previous);
      await generate();
      const text = `Ajuste bloqueado (${e.nome}): ${added.join('; ')}.`;
      message(text, true); notice(text, 'erro'); ctx.toast(text);
    } else if (now) {
      const warned = issuesOf(now, e.id, WARNING).filter(t => !warnedBefore.has(t));
      const text = `Atenção (${e.nome}): esta troca deixa ${warned.join('; ')}. Confira se é isso mesmo.`;
      // Aviso também no rodapé da tela (some sozinho), visível mesmo com a grade rolada.
      if (warned.length) { notice(text, 'aviso'); ctx.toast(text); $('#toast').style.background = '#b45f1b'; }
    }
    $(`#gGrid td[data-p="${pi}"][data-i="${i}"]`)?.focus();
  }

  // Padrão de grupo: revezamento desenhado para 2, 3, 4... pessoas; os dias viram ajustes manuais (G.man) dos
  // funcionários escolhidos, do "Publicar a partir de" até o fim do ciclo. Regras puras em padrao-grupo.js.
  const GP = { padrao: null, ids: [], inicio: 0 };
  const groupPool = () => teamEmployees();
  const groupAnalysis = () => analisarPadrao(GP.padrao, { semanal: getDsrPolicy().regime !== 'ciclo' });
  const optionList = (n, from, label) => Array.from({ length: n }, (_, i) => `<option value="${i + from}">${label(i + from)}</option>`).join('');
  function openGroup() {
    if (!GP.padrao) GP.padrao = novoPadrao(2, 1);
    $('#grPeople').innerHTML = optionList(GRUPO_LIMITES.maxPessoas - GRUPO_LIMITES.minPessoas + 1, GRUPO_LIMITES.minPessoas, n => n);
    $('#grWeeks').innerHTML = optionList(GRUPO_LIMITES.maxSemanas, 1, n => n === 1 ? '1 semana' : n + ' semanas');
    fillSavedGroups();
    renderGroup();
    $('#ovGroup').style.display = 'flex';
    $('#grPeople').focus();
  }
  function fillSavedGroups() {
    const saved = lerPadroes(), current = GP.padrao.nome;
    $('#grSaved').innerHTML = '<option value="">Novo padrão</option>' + saved.map(p => `<option value="${esc(p.nome)}">${esc(p.nome)} (${p.pessoas} pessoas · ${p.semanas} sem.)</option>`).join('');
    $('#grSaved').value = saved.some(p => p.nome === current) ? current : '';
    $('#grDelete').hidden = !$('#grSaved').value;
  }
  function renderGroup() {
    const p = GP.padrao, a = groupAnalysis(), tam = p.semanas * 7, pool = groupPool();
    GP.ids = GP.ids.slice(0, p.pessoas); GP.inicio = Math.min(GP.inicio, p.semanas - 1);
    $('#grPeople').value = String(p.pessoas); $('#grWeeks').value = String(p.semanas);
    if (document.activeElement !== $('#grName')) $('#grName').value = p.nome;
    $('#grStart').innerHTML = optionList(p.semanas, 0, i => 'semana ' + (i + 1) + ' do padrão');
    $('#grStart').value = String(GP.inicio); $('#grStart').disabled = p.semanas === 1;
    const nameOf = k => pool.find(e => e.id === GP.ids[k])?.nome;
    const weekHead = p.semanas > 1 ? `<tr><th></th>${Array.from({ length: p.semanas }, (_, w) => `<th colspan="7" class="wk">Semana ${w + 1}</th>`).join('')}<th></th></tr>` : '';
    $('#grGrid').innerHTML = `<table><thead>${weekHead}<tr><th scope="col" class="who">Pessoa</th>${Array.from({ length: tam }, (_, i) => `<th scope="col" class="${i % 7 === 6 ? 'sun' : ''}${i % 7 === 0 && i ? ' wk-start' : ''}">${DIAS[i % 7]}</th>`).join('')}<th scope="col">Total</th></tr></thead><tbody>`
      + p.dias.map((linha, k) => {
        const t = [...linha].filter(c => c === '1').length;
        return `<tr><th scope="row" class="who">Pessoa ${k + 1}${nameOf(k) ? `<small>${esc(nameOf(k))}</small>` : ''}</th>` + [...linha].map((c, i) =>
          `<td class="${i % 7 === 0 && i ? 'wk-start' : ''}"><button type="button" class="gd ${c === '1' ? 'on' : 'off'}" data-gp="${k}" data-gd="${i}" aria-pressed="${c === '1'}" aria-label="Pessoa ${k + 1}, ${esc(nomeDia(p, i))}: ${c === '1' ? 'trabalho' : 'DSR'}">${c === '1' ? 'T' : 'D'}</button></td>`).join('')
          + `<td class="tot">${t} T · ${tam - t} F</td></tr>`;
      }).join('')
      + `<tr class="cov"><th scope="row" class="who">Trabalhando</th>${a.cobertura.map((n, i) => `<td class="${n === 0 ? 'zero' : ''}${i % 7 === 0 && i ? ' wk-start' : ''}" title="${esc(nomeDia(p, i))}: ${n} de ${p.pessoas}"><b class="cov-n">${n === 0 ? '⚠ 0' : n}</b></td>`).join('')}<td></td></tr></tbody></table>`;
    // DSR do ciclo (alvo exato ou regime por ciclo): folgas que o padrão dá a cada pessoa nos dias do ciclo.
    const cycle = currentCycle(), target = cycle && activeCycleTarget(cycle.start, cycle.end), avisos = a.avisos.slice();
    if (target) {
      const days = buildPeriodDays(cycle.start, cycle.end), adj = ajustesDoPadrao(p, p.dias.map((_, k) => 'p' + k), days, { inicio: GP.inicio });
      p.dias.forEach((_, k) => {
        const folgas = days.filter(d => d.inPeriod && adj.get('p' + k + '|' + d.key) === 'F').length;
        if (folgas < target) avisos.push(`Pessoa ${k + 1}: ${folgas} folgas no ciclo ${fmtDate(cycle.start)} a ${fmtDate(cycle.end)}; o ciclo pede ${target} DSR.`);
      });
    }
    $('#grMsgs').innerHTML = a.erros.map(m => `<p class="hours-msg erro" role="alert">⛔ ${esc(m)}</p>`).join('')
      + avisos.map(m => `<p class="hours-msg aviso">⚠ ${esc(m)}</p>`).join('')
      + (!a.erros.length && !avisos.length ? '<p class="hours-msg ok">Padrão sem alertas: todo dia tem alguém trabalhando e ninguém passa de 6 dias seguidos.</p>' : '');
    renderGroupPick(a);
  }
  function renderGroupPick(a = groupAnalysis()) {
    const p = GP.padrao, pool = groupPool().slice().sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'));
    $('#grPoolInfo').textContent = `Escolha ${p.pessoas} funcionários, um para cada pessoa do padrão. A lista traz os ${pool.length} funcionário(s) dos filtros da Gerar escala; para outras pessoas, mude os filtros acima.`;
    $('#grPick').innerHTML = Array.from({ length: p.pessoas }, (_, k) => `<div><label for="grPick${k}">Pessoa ${k + 1}${a.domingos[k] ? ' <span class="hours-tag" title="Trabalha em 2 domingos seguidos: não pode ser mulher">domingos seguidos</span>' : ''}</label><select id="grPick${k}" data-pick="${k}"><option value="">— escolha —</option>`
      + pool.map(e => `<option value="${esc(e.id)}"${GP.ids[k] === e.id ? ' selected' : ''}${GP.ids.includes(e.id) && GP.ids[k] !== e.id ? ' disabled' : ''}>${esc(e.nome)}${e.sexo ? ' (' + e.sexo + ')' : ''}${e.equipe ? ' · ' + esc(e.equipe) : ''}</option>`).join('') + '</select></div>').join('');
    const pickErr = pool.length < p.pessoas ? [`Os filtros da Gerar escala têm ${pool.length} funcionário(s); o padrão precisa de ${p.pessoas}.`] : validarEscolha(p, GP.ids, pool, a);
    const shown = GP.ids.some(Boolean) || pool.length < p.pessoas ? pickErr : [];
    $('#grPickMsgs').innerHTML = shown.map(m => `<p class="hours-msg erro">⛔ ${esc(m)}</p>`).join('');
    $('#grApply').disabled = G.busy || Boolean(a.erros.length || pickErr.length);
    $('#grApply').textContent = `Aplicar a ${p.pessoas} funcionários`;
  }
  async function applyGroup() {
    const p = GP.padrao, a = groupAnalysis(), pool = groupPool(), cycle = currentCycle();
    if (!cycle || a.erros.length || validarEscolha(p, GP.ids, pool, a).length || G.busy) return;
    const days = buildPeriodDays(cycle.start, cycle.end), from = publishFrom();
    const adj = ajustesDoPadrao(p, GP.ids, days, { from, inicio: GP.inicio });
    // Com "Feriado = folga geral" marcado, o feriado (nacional, da empresa ou do município da pessoa) continua folga.
    const byId = new Map(pool.map(e => [e.id, e])), holidayOffOn = $('#gHoliday').checked;
    for (const [k, code] of adj) {
      const [id, key] = k.split('|'), [y, m, d] = key.split('-').map(Number);
      if (holidayOffOn && holidayFor(new Date(y, m - 1, d), byId.get(id)?.municipio)) continue;
      G.man.set(k, code);
    }
    $('#ovGroup').style.display = 'none';
    await generate();
    const first = days.find(d => d.inPeriod && d.key >= from);
    const text = `Padrão${p.nome ? ' "' + p.nome + '"' : ''} aplicado a ${p.pessoas} funcionários${first ? ' de ' + fmtDate(first.date) + ' a ' + fmtDate(cycle.end) : ''}. Confira a grade e a conferência; para desfazer, use "Limpar ajustes manuais".`;
    message(text); ctx.toast(text, true);
  }

  async function exportXlsx() {
    if (!G.variants.length) return;
    try {
      const XLSX = await loadSheetJS();
      // Nome do arquivo: as escolhas dos filtros (mais de 2 em um filtro vira "N_funcionarios", "N_setores"...).
      const plural = { employee: 'funcionarios', role: 'funcoes', sector: 'setores', city: 'cidades', manager: 'gestores' };
      const chosen = Object.entries(filters.read()).flatMap(([key, values]) => values.length > 2 ? [`${values.length}_${plural[key]}`]
        : values.filter(v => v !== SEM).map(v => filters.labelOf(key, v)));
      const team = chosen.length ? chosen.join('_') : 'todos';
      const safeName = team.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50);
      const sheets = (G.variants.length > 1 ? G.variants : [G.variants[G.active]]).map(x => ({ name: x.name.split(' (')[0], rows: scheduleRows(x.result) }));
      downloadWorkbook(XLSX, sheets, `escala_${safeName}_${$('#gCycle').value}.xlsx`);
      message('Planilha exportada.');
    } catch (error) { message(error.message || 'Falha ao exportar.', true); }
  }

  async function publish() {
    const variant = G.variants[G.active];
    if (!variant || G.busy || !canEdit()) return;
    const from = publishFrom(), items = toJourneyItems(variant.result, { from });
    if (!items.length) { message('Nada a publicar a partir da data escolhida.', true); return; }
    const differs = x => { const old = G.rec[x.funcionario_id]?.[x.data]; return old && old !== REC[x.situacao]; };
    const conflicts = items.filter(differs).length;
    const [y, m, d] = from.split('-');
    const nc = G.nonConform || {};
    if (!confirm(`Publicar "${variant.name}" para ${variant.result.employees.length} pessoa(s), de ${d}/${m}/${y} até o fim do ciclo (${fmtDate(variant.result.end)})?` +
      (conflicts ? `\n\n${conflicts} lançamento(s) já gravado(s) serão substituídos.` : '') +
      (nc.cobertura ? `\n\nAtenção: ${nc.cobertura} dia(s) fora do padrão de cobertura pedido.` : '') +
      (nc.preferencias ? `\n${nc.cobertura ? '' : '\n'}Atenção: ${nc.preferencias} preferência(s) de folga não atendida(s).` : '') +
      '\n\nDias anteriores a essa data não são alterados.')) return;
    const chunks = chunkByEmployee(items, 40), total = { inseridos: 0, alterados: 0, mantidos: 0 };
    G.busy = true;
    let done = 0;
    try {
      for (const chunk of chunks) {
        message(`Publicando lote ${done + 1} de ${chunks.length}…`);
        const out = await saveScheduleBatch(chunk, chunk.some(differs));
        for (const k of Object.keys(total)) total[k] += out[k] || 0;
        done++;
      }
      ctx.toast(`Escala publicada: ${total.inseridos} novos, ${total.alterados} alterados, ${total.mantidos} mantidos.`, true);
      message('');
      G.man.clear();
    } catch (error) {
      const text = (done ? `${done} de ${chunks.length} lote(s) foram gravados. ` : '') +
        `Falhou no lote ${done + 1}: ${ctx.explain(error)} Corrija e publique de novo; o que já foi gravado será mantido.`;
      ctx.toast(text); message(text, true);
    } finally { G.busy = false; }
    await ctx.refresh();
    generate();
  }

  // Importação da planilha de ativos.
  // Administrador importa só o próprio setor (migração 014); o login geral, qualquer setor.
  const inScope = item => !G.sectors || G.sectors.includes(item.equipe);
  async function openImport() {
    G.roster = null; G.sheets = null;
    G.sectors = ctx.state().role === 'administrador' ? await mySectors().catch(() => null) : null;
    $('#iPrefix').value = ''; $('#iPrefixWrap').hidden = true;
    $('#iFile').value = ''; $('#iSummary').innerHTML = ''; $('#iPreview').innerHTML = ''; $('#iConfirm').disabled = true;
    $('#ovImport').style.display = 'flex'; $('#iFile').focus();
  }
  async function readImport() {
    const file = $('#iFile').files[0]; if (!file) return;
    $('#iSummary').textContent = 'Lendo planilha…';
    try {
      const XLSX = await loadSheetJS();
      G.sheets = workbookSheets(XLSX, await file.arrayBuffer());
      G.roster = parseSheets(G.sheets);
      // Prefixo de filial é opcional: por padrão o setor fica exatamente como na planilha.
      $('#iPrefixWrap').hidden = false;
      $('#iPrefix').value = '';
      renderImport();
    } catch (error) { G.roster = null; $('#iSummary').innerHTML = `<p class="error">${esc(error.message || 'Não foi possível ler o arquivo.')}</p>`; }
  }
  // Mesmo critério da RPC: matrícula; senão nome + equipe. Homônimo em outra equipe vira cadastro novo.
  function isNewHomonym(item) {
    const emps = ctx.state().emps, name = item.nome.toLocaleLowerCase('pt-BR');
    if (item.matricula && emps.some(e => e.matricula === item.matricula)) return false;
    const same = e => e.nome.toLocaleLowerCase('pt-BR') === name;
    if (emps.some(e => same(e) && (e.equipe || '') === item.equipe && (!e.matricula || !item.matricula))) return false;
    return emps.some(e => same(e) && (e.equipe || '') !== item.equipe);
  }
  function renderImport() {
    const r = G.roster; if (!r) return;
    renderImportSummary();
    $('#iPreview').innerHTML = r.items.length ? `<table><thead><tr><th>Linha</th><th>Nome</th><th>Função</th><th>Setor</th><th>Município</th><th>Matrícula</th><th>Sexo</th></tr></thead><tbody>`
      + r.items.map((x, i) => `<tr class="${x.sexo ? '' : 'pending'}${isNewHomonym(x) ? ' homonym' : ''}${inScope(x) ? '' : ' outside'}"><td>${x.linha}</td><td>${esc(x.nome)}</td><td>${esc(x.cargo)}</td><td>${esc(x.equipe)}</td><td>${esc(x.municipio || '')}</td><td>${esc(x.matricula || '')}</td><td><select data-sex="${i}" aria-label="Sexo de ${esc(x.nome)}"><option value="">—</option><option value="M"${x.sexo === 'M' ? ' selected' : ''}>M</option><option value="F"${x.sexo === 'F' ? ' selected' : ''}>F</option></select></td></tr>`).join('')
      + '</tbody></table>' : '';
  }
  function renderImportSummary() {
    const r = G.roster; if (!r) return;
    const scoped = r.items.filter(inScope), outside = r.items.length - scoped.length;
    const pending = pendingSex(scoped), payload = importPayload(scoped);
    const teams = new Set(r.items.map(x => x.equipe).filter(Boolean));
    const known = new Set(ctx.state().emps.map(e => e.equipe));
    const newTeams = [...teams].filter(t => !known.has(t));
    const risky = r.items.filter(isNewHomonym);
    $('#iSummary').innerHTML = `<p><b>${r.items.length}</b> funcionário(s) lido(s) · <b>${payload.length}</b> prontos · <b>${pending.length}</b> sem sexo · <b>${teams.size}</b> setor(es)</p>`
      + (outside ? `<p class="warn">${outside} pessoa(s) são de outro setor e não serão importadas: o administrador importa só o setor do próprio login (${esc((G.sectors || []).join(', ') || 'sem setor')}). Para a planilha inteira, use o login geral.</p>` : '')
      + (r.missing.includes('sexo') ? '<p class="warn">A planilha não tem coluna Sexo. Preencha abaixo ou acrescente a coluna "Sexo" (M/F) na planilha. Linhas sem sexo não são importadas.</p>' : '')
      + (pending.length && !r.missing.includes('sexo') ? '<p class="warn">Linhas sem sexo não são importadas: preencha abaixo.</p>' : '')
      + r.errors.concat(r.warnings).map(x => `<p class="${r.errors.includes(x) ? 'error' : 'warn'}">${esc(x.text)}</p>`).join('')
      + (risky.length ? `<p class="warn">${risky.length} pessoa(s) já existem com o mesmo nome em outra equipe e, sem matrícula igual, serão criadas como novas (destacadas abaixo). Se for a mesma pessoa, inclua a matrícula na planilha e no cadastro antes de importar.</p>` : '')
      + (newTeams.length ? `<p class="note">Equipes novas (${newTeams.length}). Depois de importar, libere os gestores em <code>perfil_equipes</code> (passo 8 do guia).</p>` : '');
    $('#iConfirm').disabled = !payload.length || !installed();
    $('#iConfirm').textContent = payload.length ? `Importar ${payload.length} funcionário(s)` : 'Importar';
  }
  async function confirmImport() {
    const payload = importPayload((G.roster?.items || []).filter(inScope));
    if (!payload.length || G.busy) return;
    G.busy = true; $('#iConfirm').disabled = true;
    try {
      const out = await importEmployees(payload);
      ctx.toast(`Importação concluída: ${out.inseridos} novos e ${out.atualizados} atualizados.`, true);
      $('#ovImport').style.display = 'none';
      await ctx.refresh();
    } catch (error) { $('#iSummary').insertAdjacentHTML('afterbegin', `<p class="error">${esc(ctx.explain(error))}</p>`); $('#iConfirm').disabled = false; }
    finally { G.busy = false; }
  }

  // Eventos
  $('#gModel').addEventListener('change', () => { const v = $('#gModel').value; if (v !== 'custom') { G.ops = parseOps(v); drawOps(); } });
  $('#gOpsBox').addEventListener('change', ev => { const i = ev.target.dataset.op; if (i == null) return; G.ops[+i] = ev.target.checked ? 1 : 0; $('#gModel').value = 'custom'; drawCoverage(); });
  $('#gGenerate').onclick = () => { G.seed = 0; generate(); };
  $('#gAgain').onclick = () => generate({ outra: true });
  $('#gCovMode').addEventListener('change', () => drawCoverage());
  $('#gCovWeek').addEventListener('input', () => {
    if ($('#gCovWeek').value === '') return;
    drawCoverage(aplicarDiasUteis(readCoverage(), $('#gCovWeek').value));
  });
  $('#gCovSaved').addEventListener('change', () => {
    const saved = lerCoberturas().find(p => p.nome === $('#gCovSaved').value);
    if (saved) { $('#gCovMode').value = saved.modo; $('#gCovName').value = saved.nome; drawCoverage(saved); }
    else $('#gCovName').value = '';
    $('#gCovWeek').value = ''; $('#gCovDelete').hidden = !saved;
  });
  $('#gCovSave').onclick = () => {
    try { const cob = readCoverage(); salvarCobertura(cob); fillSavedCoverage(cob.nome); ctx.toast(`Padrão de cobertura "${cob.nome}" salvo neste navegador.`, true); }
    catch (error) { ctx.toast(error.message); $('#gCovName').focus(); }
  };
  $('#gCovDelete').onclick = () => {
    const nome = $('#gCovSaved').value; if (!nome || !confirm(`Excluir o padrão de cobertura "${nome}" deste navegador?`)) return;
    excluirCobertura(nome); $('#gCovName').value = ''; fillSavedCoverage('');
  };
  $('#gClear').onclick = () => { G.man.clear(); if (G.variants.length) generate(); };
  $('#gGroup').onclick = openGroup;
  $('#gClearFilters').onclick = () => filters.clear();
  $('#grPeople').addEventListener('change', () => { GP.padrao = redimensionar(GP.padrao, { pessoas: +$('#grPeople').value }); renderGroup(); });
  $('#grWeeks').addEventListener('change', () => { GP.padrao = redimensionar(GP.padrao, { semanas: +$('#grWeeks').value }); renderGroup(); });
  $('#grStart').addEventListener('change', () => { GP.inicio = +$('#grStart').value; });
  $('#grName').addEventListener('input', () => { GP.padrao = { ...GP.padrao, nome: $('#grName').value }; });
  $('#grAllWeek').onclick = () => { GP.padrao = novoPadrao(GP.padrao.pessoas, GP.padrao.semanas, GP.padrao.nome); renderGroup(); };
  $('#grStagger').onclick = () => { GP.padrao = escalonar(GP.padrao); renderGroup(); };
  $('#grGrid').addEventListener('click', ev => {
    const b = ev.target.closest('[data-gd]'); if (!b) return;
    const k = +b.dataset.gp, i = +b.dataset.gd;
    GP.padrao = alternarDia(GP.padrao, k, i); renderGroup();
    $(`#grGrid [data-gp="${k}"][data-gd="${i}"]`)?.focus();
  });
  $('#grPick').addEventListener('change', ev => { const s = ev.target.closest('[data-pick]'); if (!s) return; GP.ids[+s.dataset.pick] = s.value; renderGroup(); $('#' + s.id)?.focus(); });
  $('#grSaved').addEventListener('change', () => {
    const nome = $('#grSaved').value, saved = lerPadroes().find(p => p.nome === nome);
    GP.padrao = saved || novoPadrao(GP.padrao.pessoas, GP.padrao.semanas); GP.inicio = 0;
    $('#grName').value = GP.padrao.nome; $('#grDelete').hidden = !saved; renderGroup();
  });
  $('#grSave').onclick = () => {
    try { salvarPadrao({ ...GP.padrao, nome: $('#grName').value }); GP.padrao = { ...GP.padrao, nome: $('#grName').value.trim() }; fillSavedGroups(); ctx.toast('Padrão salvo neste navegador.', true); }
    catch (error) { ctx.toast(error.message); $('#grName').focus(); }
  };
  $('#grDelete').onclick = () => {
    const nome = $('#grSaved').value; if (!nome || !confirm(`Excluir o padrão "${nome}" deste navegador?`)) return;
    excluirPadrao(nome); GP.padrao = { ...GP.padrao, nome: '' }; fillSavedGroups(); renderGroup();
  };
  $('#grApply').onclick = applyGroup;
  $('#gNotice button').onclick = () => notice();
  $('#gExport').onclick = exportXlsx;
  $('#gPublish').onclick = publish;
  $('#gCycle').addEventListener('change', () => { G.man.clear(); G.compared = false; resetFrom(); renderEmpty(); message(''); });
  $('#gFrom').addEventListener('change', () => { if (G.variants.length) generate(); });
  $('#gVariants').addEventListener('click', ev => { const b = ev.target.closest('[data-variant]'); if (b) { G.active = +b.dataset.variant; render(); } });
  $('#gGrid').addEventListener('click', ev => { const c = ev.target.closest('td[data-p]'); if (c && !G.busy) toggleCell(c); });
  $('#gGrid').addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('td[data-p]')) { ev.preventDefault(); toggleCell(ev.target); } });
  $('#bImport').onclick = openImport;
  $('#iFile').addEventListener('change', readImport);
  $('#iPreview').addEventListener('change', ev => {
    const s = ev.target.closest('[data-sex]'); if (!s || !G.roster) return;
    G.roster.items[+s.dataset.sex].sexo = s.value;
    s.closest('tr').classList.toggle('pending', !s.value);
    renderImportSummary();
  });
  $('#iConfirm').onclick = confirmImport;
  // Trocar a filial refaz a leitura e mantém o sexo escolhido na prévia, linha a linha.
  $('#iPrefix').addEventListener('input', () => {
    if (!G.sheets) return;
    const chosen = new Map((G.roster?.items || []).map(x => [`${x.aba}|${x.linha}`, x.sexo]));
    G.roster = parseSheets(G.sheets, { filial: $('#iPrefix').value });
    for (const x of G.roster.items) if (!x.sexo && chosen.get(`${x.aba}|${x.linha}`)) x.sexo = chosen.get(`${x.aba}|${x.linha}`);
    renderImport();
  });

  return {
    show() {
      fillFilters(); renderRegime(); fillCycles();
      if (G.variants.length) render();
    },
    refreshData() { fillFilters(); renderRegime(); fillCycles(); }
  };
}
