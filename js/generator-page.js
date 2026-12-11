// Tela "Gerar escala": duas modalidades independentes, Escala automática e Padrão de grupo. Cada uma tem os próprios
// filtros, parâmetros, botão Gerar, viabilidade, prévia, ajustes manuais, exportação e publicação; ao gerar, só a
// configuração da própria modalidade é lida (o fluxo fica em modalidades-escala.js). Comum às duas: o período
// (ciclo, "Publicar a partir de" e "Feriado = folga geral") e as regras obrigatórias. Também importa a planilha de ativos.
import { journeys, saveScheduleBatch, importEmployees, mySectors, setDsrRegime } from './data.js?v=ciclo-mes';
import { deFerias } from './ferias.js?v=ferias';
import { MODELS, parseOps, buildPeriodDays, validateSchedule, toJourneyItems, chunkByEmployee, compareSchedules, isWork, dateKey } from './scheduler.js?v=visao-mensal';
import { DIAS_SEMANA, MODOS_COBERTURA, SINAL_COBERTURA, PRIORIDADES, CONSECUTIVAS, normalizarCobertura, aplicarDiasUteis,
  conferirCobertura, conferirPreferencias, resumoFolgas, resumirAjustes, lerCoberturas, salvarCobertura, excluirCobertura } from './cobertura.js?v=ciclo-mes';
import { gerarAutomatica, gerarPorGrupo, atribuirLinhas, linhasAutomaticas } from './modalidades-escala.js?v=visao-mensal';
import { getDsrPolicy, cycleFor, generationTarget, cycleDsrTarget, weekendDays, CHANGE_DATE, REGIMES_DSR, policyDoRegime, escolhaDoRegime, inicioDaRegra } from './schedule-policy.js?v=ciclo-mes';
import { holidayFor } from './holidays.js?v=20261205-1';
import { CICLO_DO_SITE, REGIME_DO_SITE } from './settings.js?v=regra-semanal';
import { escolherVisao, aoMudarVisao, opcoesVisao, visaoAtual } from './visao-ciclo.js?v=visao-mensal';
import { loadSheetJS, scheduleRows, downloadWorkbook } from './xlsx-export.js?v=ferias';
import { parseSheets, workbookSheets, pendingSex, importPayload } from './roster-import.js?v=20261205-1';
import { createMultiFilters, filtrarFuncionarios, SEM } from './filtros-funcionarios.js?v=modalidades';
import { GRUPO_LIMITES, DIAS, novoPadrao, redimensionar, alternarDia, escalonar, analisarPadrao, nomeDia,
  lerPadroes, salvarPadrao, excluirPadrao } from './padrao-grupo.js?v=modalidades';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const DW = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'], DWN = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
// D = DSR, F = Férias (migração 026).
const CELL = { T: 'T', HT: 'T◆', F: 'D', H: '◆', V: 'F' };
const REC = { trabalho: 'T', folga: 'F', feriado: 'H' };
const NOME_MODO = { minimo: 'mínima', exato: 'exata', maximo: 'máxima' };
const PEDIDO_MODO = { minimo: 'pelo menos', exato: 'exatamente', maximo: 'no máximo' };
const porNome = (a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR');

export function initGenerator(ctx) {
  // ctx: { state(): {emps, role, schedule}, refresh(), toast(msg, ok), explain(error) }
  // G: só o que é comum às duas modalidades (lançamentos lidos, importação, "ocupado").
  const G = { rec: {}, roster: null, busy: false };

  // ───── Período (comum) ─────
  // Ciclos da escala (dia 16 ao dia 15). O primeiro da nova escala vai de 13/12/2026 a 15/01/2027: a nova regra vale de 14/12 em diante.
  const fmtDate = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  function fillCycles() {
    const select = $('#gCycle'), current = select.value, today = new Date(), startDay = getDsrPolicy().cycleStartDay;
    const first = cycleFor(today < CHANGE_DATE ? today : CHANGE_DATE, startDay).start, options = [];
    // Um ciclo depois do outro (o primeiro da nova escala vai de 13/12/2026 a 15/01/2027).
    for (let i = 0, d = first; i < 14; i++) {
      const { start, end } = cycleFor(d, startDay);
      d = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
      const nome = startDay === 1 ? `${MESES[start.getMonth()]} de ${start.getFullYear()} (${fmtDate(start).slice(0, 5)} a ${fmtDate(end).slice(0, 5)})` : `${fmtDate(start)} a ${fmtDate(end)}`;
      options.push(new Option(`${nome}${+start === +CHANGE_DATE ? ' (início da 5×2)' : start < CHANGE_DATE && end >= CHANGE_DATE ? ` (transição: 5×2 a partir de ${fmtDate(CHANGE_DATE).slice(0, 5)})` : ''}`, dateKey(start)));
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
  // Regra de DSR de cada modalidade: 'semanal' = 2 folgas em cada semana, fechando o ciclo com 1 folga por sábado e por
  // domingo do ciclo; 'compensatorio' = ⌈dias do ciclo × 2 ÷ 7⌉ folgas no ciclo, sem mínimo por semana. Ao publicar, fica gravada para os funcionários
  // publicados naquele ciclo (migração 027) e o banco e o calendário passam a conferir cada um pela sua regra.
  const regimeDe = px => document.querySelector(`input[name="${px}Regime"]:checked`)?.value === 'compensatorio' ? 'compensatorio' : 'semanal';
  function renderRegimeHint(px) {
    const box = $(`#${px}RegimeHint`), cycle = currentCycle();
    if (!box || !cycle) { if (box) box.textContent = ''; return; }
    // No mês da transição (dezembro/2026), o alvo conta de 14/12 em diante; antes vale a regra antiga (6×1).
    const s = inicioDaRegra(cycle.start), dias = Math.round((cycle.end - s) / 86400000) + 1;
    const periodo = s > cycle.start ? `${fmtDate(cycle.start)} a ${fmtDate(cycle.end)}: até ${fmtDate(new Date(s.getFullYear(), s.getMonth(), s.getDate() - 1))} vale a regra antiga (6×1); de ${fmtDate(s)} a ${fmtDate(cycle.end)}`
      : `${fmtDate(cycle.start)} a ${fmtDate(cycle.end)}`;
    const { sabados, domingos } = weekendDays(s, cycle.end);
    box.innerHTML = cycle.end < CHANGE_DATE ? `Ciclo ${periodo}: antes de ${fmtDate(CHANGE_DATE)}, quando ainda vale a regra antiga (6×1).`
      : regimeDe(px) === 'semanal'
      ? `Ciclo ${periodo}: ${sabados} sábados + ${domingos} domingos = <b>${sabados + domingos} folgas</b> por pessoa, 2 em cada semana de segunda a domingo (Portaria MTE 2.041/2026, art. 4º, § 1º). Na semana que cruza a virada do ciclo, as folgas ficam no ciclo em que caem o sábado e o domingo dela. Com férias no ciclo, contam só os sábados e domingos depois da volta.`
      : `Ciclo ${periodo}: ${dias} dias × 2 ÷ 7 = ${(dias * 2 / 7).toFixed(2).replace('.', ',')} → <b>${cycleDsrTarget(s, cycle.end)} folgas</b> por pessoa, em quaisquer dias do ciclo (Portaria MTE 2.041/2026, art. 4º, § 4º). Com férias no ciclo, conta só a partir da volta.`;
  }
  // Grava a regra dos funcionários antes da publicação. Sem a migração 027, só publica se a regra escolhida for a
  // mesma da configuração da empresa (o banco confere todos por ela). Ciclo que termina antes de 14/12/2026 (regra
  // antiga, 6×1): não há regra de DSR a gravar. Dezembro/2026 (transição) grava, e vale de 14/12 em diante (028).
  async function gravarRegime(ids, cicloInicio, regime) {
    const [y, m, d] = cicloInicio.split('-').map(Number);
    if (cycleFor(new Date(y, m - 1, d)).end < CHANGE_DATE) return '';
    try { await setDsrRegime(ids, cicloInicio, regime); return ''; }
    catch (error) {
      // Banco com outro ciclo (migração 028 aplicada, ciclo no mês): não aceita o dia 16 como início de ciclo.
      if (error?.code === '22023' && /Ciclo inválido/.test(error?.message || '')) {
        return escolhaDoRegime(getDsrPolicy()) === regime ? ''
          : `Para publicar com a regra "${REGIMES_DSR[regime]}" no ciclo de 16 a 15, desfaça a migração 028 no Supabase: rode sql/028_rollback.sql (passo a passo em docs/CONFIGURACAO_SUPABASE.md). Sem isso, o banco confere todos os funcionários pela regra "${REGIMES_DSR[escolhaDoRegime(getDsrPolicy())]}".`;
      }
      if (!['PGRST202', 'PGRST205', '42883', '42P01'].includes(error?.code)) throw error;
      return escolhaDoRegime(getDsrPolicy()) === regime ? ''
        : `Para publicar com a regra "${REGIMES_DSR[regime]}", rode a migração sql/027_regime_dsr_funcionario.sql no Supabase (passo a passo em docs/CONFIGURACAO_SUPABASE.md). Sem ela, o banco confere todos os funcionários pela regra "${REGIMES_DSR[escolhaDoRegime(getDsrPolicy())]}".`;
    }
  }
  // Publicar: gestor, administrador e login geral (022); o banco confere o acesso a cada funcionário.
  const canEdit = () => ['gestor', 'administrador', 'geral'].includes(ctx.state().role);
  const installed = () => ctx.state().schedule?.installed;
  const cicloDoBanco = () => ctx.state().schedule?.cicloDoBanco ?? null;
  const regimeDoBanco = () => ctx.state().schedule?.regimeDoBanco ?? null, metaDoBanco = () => ctx.state().schedule?.metaDoBanco ?? null;
  const activeEmployees = () => ctx.state().emps.filter(e => e.ativo);
  const history = (id, date) => G.rec[id]?.[dateKey(date)] || '';
  // Lançamentos de 35 dias antes da grade até o fim: dias fora do ciclo, antes de "Publicar a partir de", sequências
  // de trabalho e domingos do mês anterior.
  async function loadRecords(days) {
    const first = days[0].date;
    const rows = await journeys(dateKey(new Date(first.getFullYear(), first.getMonth(), first.getDate() - 35)), days.at(-1).key);
    G.rec = {};
    for (const r of rows) (G.rec[r.funcionario_id] ??= {})[r.data] = REC[r.situacao] || '';
  }

  // A regra de DSR (2 folgas por semana × regime compensatório) é escolhida em cada modalidade, logo abaixo.
  function renderRegime() {
    const p = getDsrPolicy();
    $('#genRegime').innerHTML = `<span class="pill" title="Portaria MTE 2.041/2026, art. 4º, § 1º. A empresa não usa o regime compensatório (dias × 2 ÷ 7) nem a meta de dezembro/2026."><b>Regra de DSR:</b> 2 folgas em cada semana (a partir de ${fmtDate(CHANGE_DATE)})</span>`
      + `<span class="pill" title="${p.jornadaMin > 480 ? 'Acima de 8h por dia sem acordo coletivo: base na liminar do STF (ADIs 8041/8042), que ainda pode mudar no julgamento.' : ''}"><b>Jornada:</b> ${Math.floor(p.jornadaMin / 60)}h${pad(p.jornadaMin % 60)}${p.jornadaMin === 504 ? ' · 42h/semana (liminar STF)' : ''}</span>`
      + '<span class="pill" title="Regra obrigatória em todas as modalidades: um dos DSR do ciclo cai num domingo (feriado não conta).">1 DSR em domingo por ciclo</span>'
      + (p.comercio ? '<span class="pill">Comércio: domingo a cada 3 semanas</span>' : '')
      + (installed() ? '' : '<span class="pill bad">Migração 017 pendente: publicar e importar ficam indisponíveis (ver docs/CONFIGURACAO_SUPABASE.md)</span>')
      // Banco com outro ciclo (migração 028 aplicada: dia 1): o regime compensatório e a regra de DSR por funcionário são conferidos no ciclo do banco.
      // Banco com regime compensatório ou meta de dezembro obrigatória na configuração: ele bloquearia pela regra dele.
      + (installed() && ((regimeDoBanco() && regimeDoBanco() !== REGIME_DO_SITE) || metaDoBanco() === 'obrigatoria') ? `<span class="pill bad" title="Banco: regime_dsr = ${esc(regimeDoBanco() || '')}, meta_dez_2026 = ${esc(metaDoBanco() || '')}.">Banco com outra regra de DSR na configuração: rode no Supabase update public.config_escala set regras = regras || '{"regime_dsr":"semanal","meta_dez_2026":"off"}' where id = 1;</span>` : '')
      + (installed() && cicloDoBanco() && cicloDoBanco() !== CICLO_DO_SITE ? `<span class="pill bad" title="O site usa o ciclo do dia ${CICLO_DO_SITE} ao dia ${CICLO_DO_SITE - 1}; o banco está com dia_inicio_ciclo = ${cicloDoBanco()}.">Banco com o ciclo no mês do calendário (migração 028): rode sql/028_rollback.sql no Supabase para voltar ao ciclo de 16 a 15</span>` : '');
  }

  // ───── Filtros de cada modalidade (instâncias separadas: o que é marcado numa não vale na outra) ─────
  // Elegíveis: ativos que passam nos filtros de função, setor, cidade e gestor. Selecionados: os elegíveis marcados
  // no filtro Funcionário (sem marcação = todos os elegíveis). Só os selecionados entram na geração e na publicação.
  function criarFiltros(px, onChange) {
    const f = createMultiFilters({ employee: `#${px}Emp`, role: `#${px}Role`, sector: `#${px}Sector`, city: `#${px}City`, manager: `#${px}Manager` },
      () => { fill(); onChange(); }, { chips: `#${px}Chips` });
    const team = () => f.apply(activeEmployees()).sort(porNome);
    function fill() {
      const all = activeEmployees(), filtros = f.read();
      f.fill(all);
      const elegiveis = filtrarFuncionarios(all, filtros, 'employee').length, sel = team(), ids = new Set(sel.map(e => e.id));
      const fora = filtros.employee.filter(id => !ids.has(id)).length;
      $(`#${px}Count`).textContent = `${elegiveis} elegíve${elegiveis === 1 ? 'l' : 'is'} · ${sel.length} selecionado${sel.length === 1 ? '' : 's'}`;
      $(`#${px}Count`).classList.toggle('zero', !sel.length);
      $(`#${px}Count`).title = filtros.employee.length ? 'Funcionários marcados no filtro Funcionário que passam nos outros filtros.' : 'Nenhum funcionário marcado: entram todos os elegíveis.';
      const note = $(`#${px}FilterNote`);
      note.hidden = !fora;
      note.textContent = fora ? `${fora} funcionário(s) marcado(s) em "Funcionário" não entram: não passam nos filtros de função, setor, cidade ou gestor.` : '';
      $(`#${px}ClearFilters`).hidden = !f.active();
    }
    $(`#${px}ClearFilters`).onclick = () => f.clear();
    return { ...f, team, fill };
  }
  // Nome do arquivo exportado: as escolhas dos filtros (mais de 2 em um filtro vira "N_funcionarios", "N_setores"...).
  function nomeFiltros(filters) {
    const plural = { employee: 'funcionarios', role: 'funcoes', sector: 'setores', city: 'cidades', manager: 'gestores' };
    const chosen = Object.entries(filters.read()).flatMap(([key, values]) => values.length > 2 ? [`${values.length}_${plural[key]}`]
      : values.filter(v => v !== SEM).map(v => filters.labelOf(key, v)));
    return chosen.length ? chosen.join('_') : 'todos';
  }

  // ───── Prévia de uma modalidade (estado próprio: versões, ajustes manuais, semente, viabilidade) ─────
  // px: prefixo dos ids da modalidade ('g' = automática, 'gp' = grupo). cfg: titulo, participantes(), config() (lê SÓ
  // os campos da modalidade), executar(base, config), nomeArquivo(), vazio (mensagem sem funcionários).
  function criarModalidade(px, cfg) {
    const M = { man: new Map(), variants: [], active: 0, seed: 0, res: null, compared: false, nonConform: {} };
    const el = s => $('#' + px + s);
    const message = (text, error = false) => { el('Msg').textContent = text; el('Msg').classList.toggle('error', error); };
    // Aviso logo acima da grade, perto de onde a troca é feita: 'erro' (ajuste bloqueado) ou 'aviso' (6 dias seguidos).
    const notice = (text = '', level = 'aviso') => {
      const box = el('Notice'); box.hidden = !text;
      box.className = 'gen-notice ' + level;
      box.querySelector('span').textContent = text;
    };
    // Dias fora do ciclo e antes de "Publicar a partir de" usam o que já está gravado, se houver.
    // "Preservar folgas já gravadas": DSR e feriado já lançados no período ficam como estão (não viram trabalho).
    const fixedFor = (days, preservar = false) => {
      const from = publishFrom(), kept = new Set(days.filter(d => !d.inPeriod || d.key < from).map(d => d.key));
      const saved = (id, key) => { const r = G.rec[id]?.[key]; return preservar && (r === 'F' || r === 'H') ? r : null; };
      // Férias vêm antes de tudo: o dia fica 'V' (não vira trabalho nem DSR e não é publicado).
      return (id, key) => deFerias(id, key) ? 'V' : M.man.get(`${id}|${key}`) || (kept.has(key) ? G.rec[id]?.[key] || null : saved(id, key));
    };

    // outra = true: "Gerar outra opção" (outra semente: muda a ordem e o desempate, mantendo as regras).
    async function generate({ outra = false } = {}) {
      if (G.busy) return;
      const cycle = currentCycle();
      if (!cycle) { message('Escolha o ciclo.', true); return; }
      const employees = cfg.participantes();
      if (!employees.length) { message(cfg.vazio, true); renderEmpty(); return; }
      if (outra) M.seed++;
      const regime = regimeDe(px), policy = policyDoRegime(regime);
      G.busy = true; message('Gerando…');
      // Deixa a mensagem aparecer antes do cálculo (equipes grandes levam 1 a 3 segundos).
      await new Promise(r => setTimeout(r, 0));
      try {
        const days = buildPeriodDays(cycle.start, cycle.end);
        await loadRecords(days);
        const conf = cfg.config();
        const fixed = fixedFor(days, conf.prefs?.preservar);
        const res = cfg.executar({ employees, start: cycle.start, end: cycle.end, fixed, history, holidayOff: $('#gHoliday').checked,
          policy, from: publishFrom(), seed: M.seed }, conf);
        M.res = res; M.fixed = fixed; M.variants = res.lista; M.regime = regime; M.policy = policy; M.cicloInicio = dateKey(cycle.start);
        // Abas "Só a lei" × "Meta da empresa" só no ciclo de dezembro/2026 com a meta ligada.
        if (res.comparar) { if (M.active > 1 || !M.variants[M.active] || !M.compared) M.active = res.ativa; M.compared = true; }
        else { M.active = 0; M.compared = false; }
        render();
        message(M.seed ? `Opção ${M.seed + 1} gerada.` : '');
      } catch (error) { message(ctx.explain(error), true); }
      finally { G.busy = false; }
    }

    const check = result => validateSchedule({ ...result, ops: M.res.ops, holidayOff: $('#gHoliday').checked, minPerDay: 0, history, cycleTarget: M.res.target, policy: M.policy });

    function renderEmpty() {
      M.variants = []; M.res = null; notice();
      for (const id of ['Grid', 'Summary', 'Compare', 'Alerts', 'Feas']) el(id).innerHTML = '';
      el('Variants').hidden = true; el('Export').disabled = true; el('Publish').disabled = true; el('Again').disabled = true;
    }
    function reset() { M.man.clear(); M.compared = false; M.seed = 0; renderEmpty(); message(''); }

    // Viabilidade, só desta modalidade. O que for impossível é ajustado automaticamente: a escala gerada já é a
    // mais próxima do pedido sem afrouxar regra obrigatória, e o painel mostra o que mudou (pedido × ficou) e, em
    // "Por que não cabe", cada conflito com regras, funcionários, dias, pedido, possível e o que ajustar.
    const CATEGORIA = { regra: 'Regra obrigatória', configuracao: 'Configuração incoerente', preferencia: 'Preferência de folga' };
    function renderFeas(cov) {
      const f = M.res?.feas, box = el('Feas');
      if (!f) { box.innerHTML = ''; return; }
      const lista = v => v.length > 12 ? v.slice(0, 12).join(', ') + ` e mais ${v.length - 12}` : v.join(', ');
      const linha = (rot, v) => (Array.isArray(v) ? v.length : v) ? `<span><b>${rot}:</b> ${esc(Array.isArray(v) ? lista(v) : v)}</span>` : '';
      const item = x => `<li>${CATEGORIA[x.categoria] ? `<em class="feas-tag ${x.categoria}">${CATEGORIA[x.categoria]}</em> ` : ''}<span>${esc(x.texto)}</span><div class="feas-det">${linha('Regras em conflito', x.regras)}${linha('Funcionários afetados', x.funcionarios)}`
        + `${linha('Dias', x.dias)}${linha('Cobertura pedida', x.pedido)}${linha('Possível', x.possivel)}</div>${x.sugestao ? `<small>${x.categoria === 'info' ? 'Dica' : 'Para chegar ao pedido'}: ${esc(x.sugestao)}</small>` : ''}</li>`;
      const conflitos = f.conflitos.filter(x => x.categoria !== 'info'), info = f.conflitos.filter(x => x.categoria === 'info');
      const cob = M.res.cobertura, ajustes = resumirAjustes(cov), sinal = SINAL_COBERTURA[cob?.modo] || '';
      const mudou = ajustes.map(a => `<li><b>${a.dia}</b>: pedido ${sinal}${a.pedido}, ficou <b>${a.alcancado}</b> em ${a.dias.length} dia(s) (${esc(lista(a.dias))})</li>`).join('');
      const temRegra = conflitos.some(x => x.categoria === 'regra');
      box.innerHTML = (!conflitos.length && cob && cob.modo !== 'off'
        ? `<div class="feas ok" role="status"><b>Padrão viável.</b> A equipe tem ${f.capacidade} dias de trabalho no período para ${f.demanda} pedidos no padrão (quantidade ${NOME_MODO[cob.modo]}).</div>` : '')
        + (conflitos.length ? `<div class="feas adj" role="status"><b>Ajustado automaticamente: ${temRegra ? 'o pedido não cabe inteiro nas regras obrigatórias' : 'parte do pedido não se aplica a esta configuração'}.</b>`
          + `<p>A escala abaixo já está ajustada ao mais próximo possível do pedido. Nenhuma regra obrigatória foi afrouxada, e nada é gravado antes de "Confirmar e publicar".</p>`
          + (mudou ? `<ul class="feas-adj">${mudou}</ul>` : cov ? '<p>Nesta escala, todos os dias com pedido ficaram atendidos.</p>' : '')
          + `<details><summary>Por que não cabe e o que mudar no pedido (${conflitos.length})</summary><ul>${conflitos.map(item).join('')}</ul></details></div>` : '')
        + (info.length ? `<div class="feas info" role="status"><ul>${info.map(item).join('')}</ul></div>` : '');
    }

    function render() {
      const variant = M.variants[M.active];
      if (!variant) { renderEmpty(); return; }
      const { result } = variant, v = check(result), { days, codes, employees } = result, res = M.res;
      // Cobertura alcançada × pedida e preferências de folga não atendidas (não conformidades).
      const modo = res.cobertura?.modo, cov = conferirCobertura(result, res.required, modo), folgas = resumoFolgas(result, publishFrom());
      renderFeas(cov);
      el('Again').disabled = false;
      const prefIssues = conferirPreferencias(result, { ...res.prefs, from: publishFrom(), history, fixed: M.fixed });
      const desvios = res.desvios?.[M.active] || employees.map(() => []), devSet = new Set(desvios.flatMap((list, pi) => list.map(x => pi + '|' + x.i)));
      const devCount = desvios.reduce((n, l) => n + l.length, 0);
      // Separar: dias em que 2 ou mais funcionários da mesma linha ficaram de folga juntos.
      const juntosLinha = (res.mesmaLinha || []).reduce((n, g) => n + days.filter((d, i) => d.inPeriod && g.filter(pi => codes[pi][i] === 'F').length > 1).length, 0);
      const prefCount = prefIssues.reduce((n, list) => n + list.length, 0);
      M.nonConform = { cobertura: cov ? cov.falta.length + cov.sobra.length : 0, preferencias: prefCount };
      el('Variants').hidden = M.variants.length < 2;
      el('Variants').innerHTML = M.variants.map((x, i) => {
        const errors = check(x.result).errors;
        return `<button data-variant="${i}" class="${i === M.active ? 'on' : ''}" aria-pressed="${i === M.active}">${esc(x.name)}${errors ? ` · ⛔ ${errors}` : ''}</button>`;
      }).join('');
      const withErr = v.issues.filter(list => list.some(x => x.level === 'erro')).length;
      const withWarn = v.issues.filter(list => list.some(x => x.level === 'aviso') && !list.some(x => x.level === 'erro')).length;
      // Mês da transição (dezembro/2026): o alvo e a coluna "DSR ciclo" contam de 14/12 em diante.
      const mesDoCalendario = getDsrPolicy().cycleStartDay === 1;
      const transicao = Boolean(res.target) && days.some(d => d.inPeriod && d.date < CHANGE_DATE), dsrCol = transicao ? v.dsrRegra : v.dsrCount;
      const naRegra = d => d.inPeriod && d.date >= CHANGE_DATE, desde = transicao ? ` de ${fmtDate(CHANGE_DATE).slice(0, 5)} em diante` : '';
      const totalDsr = dsrCol.reduce((a, b) => a + b, 0), avg = employees.length ? totalDsr / employees.length : 0;
      // Alvo do ciclo: 2 folgas por semana = sábados + domingos do ciclo; regime compensatório = fórmula da Portaria
      // (dias × 2 ÷ 7, arredondado para cima).
      const cycleDays = days.filter(naRegra).length, formula = cycleDays * 2 / 7;
      const sabados = days.filter(d => naRegra(d) && d.dow === 5).length, domingos = days.filter(d => naRegra(d) && d.dow === 6).length;
      const br = (n, dec = 2) => n.toFixed(dec).replace('.', ',');
      const ddmm = d => pad(d.getDate()) + '/' + pad(d.getMonth() + 1);
      const zeroDays = v.coverage.flatMap((n, i) => days[i].inPeriod && n === 0 ? [i] : []);
      const sundayOk = v.issues.every(list => !list.some(x => x.rule === 'domingo-dsr'));
      el('Summary').innerHTML = `<span class="pill"><b>${esc(cfg.titulo)}</b></span><span class="pill"><b>${employees.length}</b> ${employees.length === 1 ? 'pessoa' : 'pessoas'}</span>`
        + `<span class="pill ${withErr ? 'bad' : 'ok'}"><b>${withErr}</b> com erro</span>`
        + `<span class="pill ${withWarn ? 'warn' : ''}"><b>${withWarn}</b> só com aviso</span>`
        + `<span class="pill ${sundayOk ? 'ok' : 'bad'}" title="Regra obrigatória: pelo menos 1 DSR num domingo em cada ciclo, dentro do total de DSR (feriado não conta).">${sundayOk ? 'Todos com' : 'Falta'} DSR em domingo</span>`
        + (zeroDays.length ? `<span class="pill bad" title="${esc(zeroDays.map(i => ddmm(days[i].date)).join(', '))}"><b>${zeroDays.length}</b> ${zeroDays.length === 1 ? 'dia' : 'dias'} sem ninguém trabalhando</span>` : '')
        + (cov ? `<span class="pill ${cov.falta.length || cov.sobra.length ? 'bad' : 'ok'}" title="${esc([cov.falta.length && cov.falta.length + ' dia(s) abaixo do pedido', cov.sobra.length && cov.sobra.length + ' dia(s) acima do pedido', cov.acima.length && cov.acima.length + ' dia(s) acima do mínimo (permitido)'].filter(Boolean).join(' · '))}"><b>Cobertura ${NOME_MODO[cov.modo]}:</b> ${cov.atendidos} de ${cov.total} dias atendidos</span>` : '')
        + (cov && cov.acima.length && res.modalidade !== 'grupo' ? `<span class="pill" title="Cada pessoa trabalha todos os dias fora do DSR; o que sobra vai primeiro para os dias de maior pedido."><b>${cov.acima.length}</b> dia(s) acima do mínimo</span>` : '')
        + (res.desvios ? `<span class="pill ${devCount ? 'warn' : 'ok'}" title="Dias em que a escala ficou diferente do desenho para cumprir as regras obrigatórias (DSR da semana ou do ciclo, conforme a regra de DSR, 1 DSR em domingo, 7 dias seguidos, domingos das mulheres, férias e feriados).">${devCount ? `<b>${devCount}</b> dia(s) ajustados no desenho` : 'Desenho seguido à risca'}</span>` : '')
        + (res.separar ? `<span class="pill ${juntosLinha ? 'warn' : 'ok'}" title="Quem segue a mesma linha do desenho não folga no mesmo dia (quando a linha tem dias suficientes para todos).">${juntosLinha ? `<b>${juntosLinha}</b> dia(s) com 2 ou mais da mesma linha de folga` : 'Mesma linha: nenhuma folga no mesmo dia'}</span>` : '')
        + (prefCount ? `<span class="pill warn"><b>${prefCount}</b> preferência(s) de folga não atendida(s)</span>` : '')
        + (M.seed ? `<span class="pill"><b>Opção ${M.seed + 1}</b></span>` : '')
        + (!res.target
          ? `<span class="pill" title="Antes de 14/12/2026 vale a regra antiga (6×1): 4 DSR no mês e no máximo 6 dias seguidos."><b>Regra antiga (6×1)</b> · ciclo antes de 14/12/2026</span>`
          : M.regime === 'compensatorio'
          ? `<span class="pill ok" title="Regime compensatório (Portaria MTE 2.041/2026, art. 4º, § 4º) aplicado aos dias do ciclo: cada pessoa fecha o ciclo com esse número de DSR, em quaisquer dias; a semana pode ter menos de 2, sem passar de 6 dias seguidos de trabalho."><b>Regime compensatório${desde}:</b> ${cycleDays} dias × 2 ÷ 7 = ${br(formula)} → <b>${res.target}</b> DSR por pessoa</span>`
          : `<span class="pill ok" title="Portaria MTE 2.041/2026, art. 4º, § 1º: 2 DSR em cada semana de segunda a domingo. Cada pessoa fecha o ciclo com 1 folga para cada sábado e cada domingo do ciclo; na semana que cruza a virada do ciclo, as folgas ficam no ciclo em que caem o sábado e o domingo dela."><b>2 folgas por semana${desde}:</b> ${sabados} sábados + ${domingos} domingos → <b>${res.target}</b> DSR por pessoa</span>`)
        + `<span class="pill" title="Total de DSR no ciclo${desde} dividido pelo número de pessoas."><b>Média distribuída:</b> ${br(avg, 1)} DSR por pessoa (${totalDsr} DSR ÷ ${employees.length} ${employees.length === 1 ? 'pessoa' : 'pessoas'})</span>`
        + (M.man.size ? `<span class="pill"><b>${M.man.size}</b> ajustes manuais</span>` : '');
      renderCompare();
      // "Trabalhando no dia" fica no topo, logo abaixo dos dias; conta só quem está na grade (os desta modalidade).
      const sinal = SINAL_COBERTURA[modo] || '';
      // Colunas de resumo (DSR ciclo, Sáb · Dom e Alertas) vazias nas linhas de contagem por dia.
      const resumoVazio = '<td class="sum sum-first"></td><td class="sum"></td><td class="sum"></td>';
      // Semanas (segunda a domingo) alternadas: uma sim, uma não, com um tom a mais; linha na segunda-feira.
      const primeiro = days.findIndex(d => d.inPeriod);
      const semanaCss = i => ((Math.floor(i / 7) - Math.floor(primeiro / 7)) % 2 ? ' wk-b' : '') + (days[i].dow === 0 && i > primeiro ? ' wk-start' : '');
      const covRow = `<tr class="cov"><th scope="row" class="nm">Trabalhando no dia<small>de ${employees.length} ${employees.length === 1 ? 'pessoa' : 'pessoas'} na grade</small></th><td></td>${v.coverage.map((n, i) => {
        if (!days[i].inPeriod) return '';
        const c = cov?.porIndice.get(i), status = c?.status || '';
        const tip = ddmm(days[i].date) + ': ' + (n === 0 ? 'ninguém trabalhando neste dia' : n + ' de ' + employees.length + ' trabalhando') + (days[i].holiday ? ' (feriado: ' + days[i].holiday.nome + ')' : '')
          + (c ? ` · pedido: ${PEDIDO_MODO[cov.modo]} ${c.pedido}${status === 'falta' ? ` (faltam ${c.pedido - n})` : status === 'sobra' ? ` (sobram ${n - c.pedido})` : n > c.pedido ? ` (${n - c.pedido} acima do mínimo)` : ' (atendido)'}` : '');
        return `<td class="${n === 0 ? 'zero' : status === 'falta' ? 'low' : status === 'sobra' ? 'over' : ''}${semanaCss(i)}" title="${esc(tip)}"><b class="cov-n">${n === 0 ? '<span aria-hidden="true">⚠ </span>0' : n}</b>${c ? `<small class="cov-req ${status}">${sinal}${c.pedido}</small>` : ''}</td>`;
      }).join('')}${resumoVazio}</tr>`;
      // Rodapé: de folga em cada dia (DSR e feriado), para comparar com quem trabalha.
      const offRow = `<tr class="off-row"><th scope="row" class="nm">De folga no dia<small>DSR e feriado</small></th><td></td>${days.map((d, i) => !d.inPeriod ? ''
        : `<td class="${semanaCss(i).trim()}">${codes.reduce((sum, row) => sum + (row[i] === 'F' || row[i] === 'H' ? 1 : 0), 0)}</td>`).join('')}${resumoVazio}</tr>`;
      const head = `<tr><th class="nm" scope="col">Colaborador</th><th scope="col">Sexo</th>${days.map((d, i) => !d.inPeriod ? '' : `<th scope="col" class="${d.holiday ? 'hol ' : ''}${d.dow === 6 ? 'sun' : ''}${semanaCss(i)}" title="${esc(d.key + (d.holiday ? ' — ' + d.holiday.nome : ''))}">${DW[d.dow]}<br>${d.date.getDate()}</th>`).join('')}<th scope="col" class="sum sum-first" title="Total de DSR no ${mesDoCalendario ? 'mês' : 'ciclo'}${transicao ? ` de ${ddmm(CHANGE_DATE)} em diante (antes vale a regra antiga)` : ''}">DSR<br>${mesDoCalendario ? 'mês' : 'ciclo'}</th><th scope="col" class="sum" title="Sábados e domingos de folga no período (a partir de Publicar a partir de)">Sáb<br>Dom</th><th scope="col" class="sum">Alertas</th></tr>`;
      const from = publishFrom();
      const body = employees.map((e, pi) => {
        const list = v.issues[pi].concat(prefIssues[pi]), errors = list.filter(x => x.level === 'erro').length;
        const cells = codes[pi].map((c, i) => {
          if (!days[i].inPeriod) return '';
          const d = days[i], man = M.man.has(`${e.id}|${d.key}`), editable = d.key >= from && c !== 'V', h = holidayFor(d.date, e.municipio), dev = devSet.has(pi + '|' + i);
          return `<td class="c ${c}${semanaCss(i)}${editable ? '' : ' past'}${h ? ' hol' : ''}${v.flags[pi][i] ? ' v-' + v.flags[pi][i] : ''}${man ? ' man' : ''}${dev ? ' dev' : ''}"${editable ? ` data-p="${pi}" data-i="${i}" tabindex="0" role="button"` : ''} title="${esc(`${e.nome} · ${d.key}${h ? ' · ' + h.nome + (h.municipio ? ' (' + h.municipio + ')' : '') : ''}${c === 'V' ? ' · férias' : editable ? '' : ' · não será publicado'}${dev ? ' · diferente do desenho (ajuste para cumprir as regras)' : ''}`)}">${CELL[c]}</td>`;
        }).join('');
        const state = errors ? 'bad' : list.length ? 'warn' : 'ok';
        const info = [e.cargo, e.equipe, e.municipio, e.gestor && 'Gestor: ' + e.gestor].filter(Boolean).join(' · ');
        return `<tr><th scope="row" class="nm" title="${esc(e.nome + (info ? ' · ' + info : ''))}"><b>${esc(e.nome)}</b><small>${esc(info)}</small></th><td class="sx">${e.sexo}</td>${cells}<td class="num sum sum-first">${dsrCol[pi]}</td><td class="num fds sum" title="${folgas[pi].sabados} sábado(s) e ${folgas[pi].domingos} domingo(s) de folga">${folgas[pi].sabados} · ${folgas[pi].domingos}</td><td class="al sum" title="${esc(list.length ? list.map(x => x.text).join('\n') : 'Sem alertas')}"><span class="al-tag ${state}">${list.length ? (errors ? '⛔ ' : '⚠ ') + list.length : '✓ ok'}</span></td></tr>`;
      }).join('');
      el('Grid').innerHTML = `<table><thead>${head}${covRow}</thead><tbody>${body}</tbody><tfoot>${offRow}</tfoot></table>`;
      const covLines = cov ? cov.dias.filter(x => x.status !== 'ok').map(x => `<li class="${x.status === 'falta' ? 'erro' : 'aviso'}"><b>${ddmm(x.date)} (${DWN[x.dow]})</b>: ${x.trabalhando} trabalhando; o padrão pede ${PEDIDO_MODO[cov.modo]} ${x.pedido} (${x.status === 'falta' ? 'faltam ' + (x.pedido - x.trabalhando) : 'sobram ' + (x.trabalhando - x.pedido)}).</li>`) : [];
      const devLines = desvios.flatMap((list, pi) => list.length ? [`<li class="info"><b>${esc(employees[pi].nome)}</b>: ${list.length} dia(s) diferentes do desenho para cumprir as regras (${esc(list.slice(0, 8).map(x => `${x.data} ${x.desenhado === 'F' ? 'DSR→T' : 'T→DSR'}`).join(', '))}${list.length > 8 ? '…' : ''}).</li>`] : []);
      const lines = zeroDays.map(i => `<li class="erro"><b>${ddmm(days[i].date)} (${DWN[days[i].dow]})</b>: ninguém trabalhando neste dia.</li>`)
        .concat(covLines)
        .concat(v.general.map(x => `<li class="${x.level}">${esc(x.text)}</li>`))
        .concat(v.issues.flatMap((list, pi) => list.concat(prefIssues[pi]).map(x => `<li class="${x.level}"><b>${esc(employees[pi].nome)}</b>: ${esc(x.text)}</li>`)))
        .concat(devLines);
      el('Alerts').innerHTML = `<h3>Conferência · ${esc(cfg.titulo)}</h3>` + (lines.length ? `<ul>${lines.slice(0, 300).join('')}${lines.length > 300 ? `<li>… e mais ${lines.length - 300}</li>` : ''}</ul>`
        : '<p class="ok">Nenhum alerta: a escala cumpre as regras conferidas.</p>');
      el('Export').disabled = false;
      el('Publish').disabled = !v.publishable || !canEdit() || !installed();
      el('Publish').title = !v.publishable ? 'Corrija os itens em vermelho antes de publicar.' : !installed() ? 'Aplique a migração 017 no Supabase.' : '';
    }

    function renderCompare() {
      if (M.variants.length < 2) { el('Compare').innerHTML = ''; return; }
      const diff = compareSchedules(M.variants[0].result, M.variants[1].result);
      const rows = diff.days.map(d => `<tr><td>${pad(d.date.getDate())}/${pad(d.date.getMonth() + 1)} (${DWN[(d.date.getDay() + 6) % 7]})</td><td class="num">${d.base}</td><td class="num">${d.other}</td><td class="num">${d.other - d.base}</td></tr>`).join('');
      el('Compare').innerHTML = `<div class="panel gen-compare-box"><span class="eyebrow">Comparação dezembro/2026</span>`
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

    // Clique na célula: alterna trabalho ↔ folga (ajuste manual desta modalidade) e refaz a escala. Se o resultado
    // criar 7 dias seguidos de trabalho ou 2 domingos seguidos para uma mulher, o ajuste é desfeito, com o motivo.
    async function toggleCell(cell) {
      const variant = M.variants[M.active]; if (!variant) return;
      const { result } = variant, pi = +cell.dataset.p, i = +cell.dataset.i, e = result.employees[pi], d = result.days[i];
      const keyMan = `${e.id}|${d.key}`, code = result.codes[pi][i], previous = M.man.get(keyMan);
      const before = new Set(blocking(result, e.id)), warnedBefore = new Set(issuesOf(result, e.id, WARNING));
      notice();
      if (M.man.has(keyMan)) M.man.delete(keyMan); else M.man.set(keyMan, isWork(code) ? 'F' : 'T');
      await generate();
      const now = M.variants[M.active]?.result, added = now ? blocking(now, e.id).filter(t => !before.has(t)) : [];
      if (added.length) {
        if (previous === undefined) M.man.delete(keyMan); else M.man.set(keyMan, previous);
        await generate();
        const text = `Ajuste bloqueado (${e.nome}): ${added.join('; ')}.`;
        message(text, true); notice(text, 'erro'); ctx.toast(text);
      } else if (now) {
        const warned = issuesOf(now, e.id, WARNING).filter(t => !warnedBefore.has(t));
        const text = `Atenção (${e.nome}): esta troca deixa ${warned.join('; ')}. Confira se é isso mesmo.`;
        if (warned.length) { notice(text, 'aviso'); ctx.toast(text); $('#toast').style.background = '#b45f1b'; }
      }
      el('Grid').querySelector(`td[data-p="${pi}"][data-i="${i}"]`)?.focus();
    }

    async function exportXlsx() {
      if (!M.variants.length) return;
      try {
        const XLSX = await loadSheetJS();
        const safeName = cfg.nomeArquivo().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50);
        const sheets = (M.variants.length > 1 ? M.variants : [M.variants[M.active]]).map(x => ({ name: x.name.split(' (')[0], rows: scheduleRows(x.result) }));
        downloadWorkbook(XLSX, sheets, `escala_${safeName}_${$('#gCycle').value}.xlsx`);
        message('Planilha exportada.');
      } catch (error) { message(error.message || 'Falha ao exportar.', true); }
    }

    // Publica SÓ os funcionários desta modalidade: os outros não são tocados.
    async function publish() {
      const variant = M.variants[M.active];
      if (!variant || G.busy || !canEdit()) return;
      const from = publishFrom(), items = toJourneyItems(variant.result, { from });
      if (!items.length) { message('Nada a publicar a partir da data escolhida.', true); return; }
      const differs = x => { const old = G.rec[x.funcionario_id]?.[x.data]; return old && old !== REC[x.situacao]; };
      const conflicts = items.filter(differs).length;
      const [y, m, d] = from.split('-');
      const nc = M.nonConform || {};
      const regime = M.regime || 'semanal';
      if (!confirm(`${cfg.titulo}: publicar "${variant.name}" para ${variant.result.employees.length} pessoa(s), de ${d}/${m}/${y} até o fim do ciclo (${fmtDate(variant.result.end)})?` +
        '\nSó esses funcionários são alterados.' +
        `\nRegra de DSR: ${REGIMES_DSR[regime]}${M.res?.target ? ` (${M.res.target} DSR no ciclo, por pessoa)` : ''}; fica gravada para essas pessoas neste ciclo.` +
        (conflicts ? `\n\n${conflicts} lançamento(s) já gravado(s) serão substituídos.` : '') +
        (nc.cobertura ? `\n\nAtenção: ${nc.cobertura} dia(s) fora do padrão de cobertura pedido (ajuste automático para cumprir as regras).` : '') +
        (nc.preferencias ? `\n${nc.cobertura ? '' : '\n'}Atenção: ${nc.preferencias} preferência(s) de folga não atendida(s).` : '') +
        '\n\nDias anteriores a essa data não são alterados.')) return;
      const chunks = chunkByEmployee(items, 40), total = { inseridos: 0, alterados: 0, mantidos: 0 };
      G.busy = true;
      let done = 0;
      try {
        message('Gravando a regra de DSR…');
        const semMigracao = await gravarRegime(variant.result.employees.map(e => e.id), M.cicloInicio, regime);
        if (semMigracao) { ctx.toast(semMigracao); message(semMigracao, true); return; }
        for (const chunk of chunks) {
          message(`Publicando lote ${done + 1} de ${chunks.length}…`);
          const out = await saveScheduleBatch(chunk, chunk.some(differs));
          for (const k of Object.keys(total)) total[k] += out[k] || 0;
          done++;
        }
        ctx.toast(`Escala publicada: ${total.inseridos} novos, ${total.alterados} alterados, ${total.mantidos} mantidos.`, true);
        message('');
        M.man.clear();
      } catch (error) {
        const text = (done ? `${done} de ${chunks.length} lote(s) foram gravados. ` : '') +
          `Falhou no lote ${done + 1}: ${ctx.explain(error)} Corrija e publique de novo; o que já foi gravado será mantido.`;
        ctx.toast(text); message(text, true);
      } finally { G.busy = false; }
      await ctx.refresh();
      generate();
    }

    el('Generate').onclick = () => { M.seed = 0; generate(); };
    el('Again').onclick = () => generate({ outra: true });
    el('Clear').onclick = () => { M.man.clear(); if (M.variants.length) generate(); };
    el('Notice').querySelector('button').onclick = () => notice();
    el('Export').onclick = exportXlsx;
    el('Publish').onclick = publish;
    el('Variants').addEventListener('click', ev => { const b = ev.target.closest('[data-variant]'); if (b) { M.active = +b.dataset.variant; render(); } });
    el('Grid').addEventListener('click', ev => { const c = ev.target.closest('td[data-p]'); if (c && !G.busy) toggleCell(c); });
    el('Grid').addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('td[data-p]')) { ev.preventDefault(); toggleCell(ev.target); } });
    return { generate, render, renderEmpty, reset, state: M, temPrevia: () => M.variants.length > 0 };
  }

  // ───── Modalidade 1: Escala automática (modelo de operação + padrão de cobertura + distribuição das folgas) ─────
  const A = { ops: parseOps('1111110'), covDias: [0, 0, 0, 0, 0, 0, 0] };
  $('#gModel').innerHTML = MODELS.map(m => `<option value="${m.value}">${esc(m.label)}</option>`).join('') + '<option value="custom">Personalizado (marque os dias)</option>';
  $('#gModel').value = '1111110';
  $('#gCovMode').innerHTML = Object.entries(MODOS_COBERTURA).map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('');
  for (const id of ['#gConsec', '#gpConsec']) $(id).innerHTML = Object.entries(CONSECUTIVAS).map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('');
  $('#gpConsec').value = 'indiferente';
  $('#gPrio').innerHTML = Object.entries(PRIORIDADES).map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('');
  function drawOps() {
    $('#gOpsBox').innerHTML = DWN.map((d, i) => `<label class="gen-check"><input type="checkbox" data-op="${i}"${A.ops[i] ? ' checked' : ''}> ${d}</label>`).join('');
    drawCoverage();
  }
  // Padrão de cobertura: modo e pessoas por dia da semana; dias sem operação ficam marcados.
  function drawCoverage(cob = readCoverage()) {
    const off = cob.modo === 'off';
    $('#gCovDays').innerHTML = DIAS_SEMANA.map((d, i) => `<label class="cov-day${A.ops[i] ? '' : ' no-op'}"${A.ops[i] ? '' : ' title="Dia fora dos dias de operação"'}><span>${d}</span>`
      + `<input type="number" min="0" max="500" inputmode="numeric" data-cov="${i}" value="${cob.dias[i]}"${off ? ' disabled' : ''} aria-label="Pessoas trabalhando ${esc(d)}"></label>`).join('');
    $('#gCovWeek').disabled = off;
    $('#gCovPanel').classList.toggle('off', off);
    $('#gCovHint').textContent = {
      off: 'Sem padrão: o gerador só segue as regras de jornada e descanso e espalha as folgas.',
      minimo: 'Mínima: pelo menos essa quantidade em cada dia, com o menor excesso possível. Como cada pessoa trabalha todos os dias fora do DSR, o que sobrar vai primeiro para os dias de maior pedido.',
      exato: 'Exata: exatamente essa quantidade em cada dia (nem menos, nem mais). Se não couber nas regras, a viabilidade explica o motivo.',
      maximo: 'Máxima: nunca mais que essa quantidade em cada dia. Se a equipe precisar trabalhar mais dias do que o máximo permite, a viabilidade avisa.'
    }[cob.modo];
  }
  function readCoverage() {
    const inputs = [...document.querySelectorAll('#gCovDays input')];
    return normalizarCobertura({ nome: $('#gCovName').value, modo: $('#gCovMode').value, dias: inputs.length ? inputs.map(x => x.value) : A.covDias });
  }
  function fillSavedCoverage(selected = $('#gCovSaved').value) {
    const list = lerCoberturas();
    $('#gCovSaved').innerHTML = '<option value="">Novo padrão</option>' + list.map(p => `<option value="${esc(p.nome)}">${esc(p.nome)} · ${esc(MODOS_COBERTURA[p.modo])} · ${p.dias.join('/')}</option>`).join('');
    $('#gCovSaved').value = list.some(p => p.nome === selected) ? selected : '';
    $('#gCovDelete').hidden = !$('#gCovSaved').value;
  }
  // Configuração da Escala automática: SÓ os campos desta modalidade (ids gModel/gOps/gCov*/gConsec/gMaxRun/gPrio/gBal*/gAlternate/gPreserve).
  const lerConfigAutomatica = () => ({
    ops: [...A.ops], cobertura: readCoverage(),
    prefs: { consecutivas: $('#gConsec').value, maxSeguidas: Math.max(0, Math.min(7, Math.trunc(+$('#gMaxRun').value) || 0)), prioridade: $('#gPrio').value,
      equilibrarDias: $('#gBalDays').checked, equilibrarFds: $('#gBalWeekend').checked, alternar: $('#gAlternate').checked, preservar: $('#gPreserve').checked }
  });
  const autoFiltros = criarFiltros('g', () => auto.reset());
  const auto = criarModalidade('g', {
    titulo: 'Escala automática', vazio: 'Nenhum funcionário ativo com esses filtros.',
    participantes: () => autoFiltros.team(), config: lerConfigAutomatica,
    executar: (base, conf) => gerarAutomatica({ ...base, ops: conf.ops, cobertura: conf.cobertura, prefs: conf.prefs }),
    nomeArquivo: () => nomeFiltros(autoFiltros)
  });

  // ───── Modalidade 2: Padrão de grupo (desenho do revezamento + funcionários escolhidos) ─────
  // O desenho é seguido sempre que as regras deixam; o gerador distribui as folgas entre os escolhidos e cumpre as
  // regras obrigatórias (o que mudou aparece como "ajustado no desenho"). Regras do desenho em padrao-grupo.js.
  // porEquipe: as linhas do desenho são equipes (todos da equipe seguem os mesmos dias de trabalho).
  const GP = { padrao: novoPadrao(2, 1), inicio: 0, linhas: {}, minimo: [1, 1, 1, 1, 1, 1, 1], porEquipe: false };
  // Textos do modo "Por pessoa" (os do HTML) e do modo "Por equipe".
  const TEXTOS_GRUPO = {
    linha: { grTitle: $('#grTitle').textContent, grHint: $('#grHint').innerHTML, grPeopleLabel: $('#grPeopleLabel').textContent,
      grGridHint: $('#grGridHint').innerHTML, gpStep3Title: $('#gpStep3Title').textContent, grAutoHint: $('#grAutoHint').innerHTML },
    equipe: { grTitle: 'Equipes e dias de trabalho',
      grHint: 'Escolha quantas equipes e marque os dias de trabalho de cada uma (as semanas que se repetem valem para todas). Todos da equipe seguem os mesmos dias. Ao gerar, o sistema cumpre para cada pessoa as regras obrigatórias (DSR da semana ou do ciclo, conforme a regra de DSR, 1 DSR em domingo, no máximo 6 dias seguidos, mulher sem 2 domingos seguidos, férias, feriados e o mês anterior) e o mínimo de pessoas por dia; o que precisar mudar aparece marcado na prévia.',
      grPeopleLabel: 'Equipes',
      grGridHint: 'Clique num dia para alternar <b>T</b> (trabalho) e <b>D</b> (DSR) da equipe inteira. A linha "Pessoas trabalhando" soma os funcionários das equipes que trabalham em cada dia e fica em destaque quando não chega ao mínimo do passo 4.',
      gpStep3Title: 'Quem é de cada equipe',
      grAutoHint: 'Automática: todos do mesmo setor/equipe do cadastro ficam na mesma equipe e folgam juntos (setores em ordem alfabética: o 1º na Equipe 1, o 2º na Equipe 2...). Para dividir um setor entre equipes, escolha abaixo a equipe de cada um.' }
  };
  function textosDoModo() {
    const t = TEXTOS_GRUPO[GP.porEquipe ? 'equipe' : 'linha'];
    for (const id of ['grTitle', 'gpStep3Title', 'grPeopleLabel']) $('#' + id).textContent = t[id];
    for (const id of ['grHint', 'grGridHint', 'grAutoHint']) $('#' + id).innerHTML = t[id];
    $('#gpSepararBox').hidden = GP.porEquipe;
    $('#grGrid').setAttribute('aria-label', GP.porEquipe ? 'Dias de trabalho de cada equipe' : 'Dias de trabalho de cada linha do desenho');
  }
  // Mínimo de pessoas trabalhando por dia da semana (Padrão de grupo).
  function drawMinimo() {
    $('#gpMinDays').innerHTML = DIAS_SEMANA.map((d, i) => `<label class="cov-day"><span>${d}</span>`
      + `<input type="number" min="0" max="500" inputmode="numeric" data-min="${i}" value="${GP.minimo[i]}" aria-label="Mínimo de pessoas trabalhando ${esc(d)}"></label>`).join('');
  }
  const optionList = (n, from, label) => Array.from({ length: n }, (_, i) => `<option value="${i + from}">${label(i + from)}</option>`).join('');
  $('#grPeople').innerHTML = optionList(GRUPO_LIMITES.maxPessoas - GRUPO_LIMITES.minPessoas + 1, GRUPO_LIMITES.minPessoas, n => n);
  $('#grWeeks').innerHTML = optionList(GRUPO_LIMITES.maxSemanas, 1, n => n === 1 ? '1 semana' : n + ' semanas');
  const groupAnalysis = () => analisarPadrao(GP.padrao, { semanal: regimeDe('gp') === 'semanal' });
  function fillSavedGroups() {
    const saved = lerPadroes(), current = GP.padrao.nome;
    $('#grSaved').innerHTML = '<option value="">Novo padrão</option>' + saved.map(p => `<option value="${esc(p.nome)}">${esc(p.nome)} (${p.pessoas} pessoas · ${p.semanas} sem.)</option>`).join('');
    $('#grSaved').value = saved.some(p => p.nome === current) ? current : '';
    $('#grDelete').hidden = !$('#grSaved').value;
  }
  function renderGroup() {
    const eq = GP.porEquipe, R = eq ? 'Equipe' : 'Pessoa';
    const p = GP.padrao, a = groupAnalysis(), tam = p.semanas * 7, team = grupoFiltros.team(), atrib = atribuirLinhas(p, team, GP.linhas, { separar: $('#gpSeparar').checked, porEquipe: eq });
    textosDoModo();
    GP.inicio = Math.min(GP.inicio, p.semanas - 1);
    $('#grPeople').value = String(p.pessoas); $('#grWeeks').value = String(p.semanas);
    if (document.activeElement !== $('#grName')) $('#grName').value = p.nome;
    $('#grStart').innerHTML = optionList(p.semanas, 0, i => 'semana ' + (i + 1) + ' do desenho');
    $('#grStart').value = String(GP.inicio); $('#grStart').disabled = p.semanas === 1;
    const quem = k => team.filter((_, j) => atrib[j].linha === k).map(e => e.nome);
    // Por equipe: pessoas trabalhando em cada dia do desenho (soma dos funcionários das equipes que trabalham).
    const membros = p.dias.map((_, k) => quem(k).length);
    const pessoasDia = Array.from({ length: tam }, (_, i) => p.dias.reduce((n, linha, k) => n + (linha[i] === '1' ? membros[k] : 0), 0));
    const weekHead = p.semanas > 1 ? `<tr><th></th>${Array.from({ length: p.semanas }, (_, w) => `<th colspan="7" class="wk">Semana ${w + 1}</th>`).join('')}<th></th></tr>` : '';
    $('#grGrid').innerHTML = `<table><thead>${weekHead}<tr><th scope="col" class="who">${eq ? 'Equipe' : 'Linha'}</th>${Array.from({ length: tam }, (_, i) => `<th scope="col" class="${i % 7 === 6 ? 'sun' : ''}${i % 7 === 0 && i ? ' wk-start' : ''}">${DIAS[i % 7]}</th>`).join('')}<th scope="col">Total</th></tr></thead><tbody>`
      + p.dias.map((linha, k) => {
        const t = [...linha].filter(c => c === '1').length, nomes = quem(k);
        const resumo = nomes.length > 2 ? nomes.slice(0, 2).join(', ') + ' +' + (nomes.length - 2) : nomes.join(', ');
        const sub = eq ? `${nomes.length} pessoa(s)${nomes.length ? ': ' + resumo : ''}` : resumo;
        return `<tr><th scope="row" class="who">${R} ${k + 1}${sub ? `<small title="${esc(nomes.join(', '))}"${eq && !nomes.length ? ' class="vazia"' : ''}>${esc(sub)}</small>` : ''}</th>` + [...linha].map((c, i) =>
          `<td class="${i % 7 === 0 && i ? 'wk-start' : ''}"><button type="button" class="gd ${c === '1' ? 'on' : 'off'}" data-gp="${k}" data-gd="${i}" aria-pressed="${c === '1'}" aria-label="${R} ${k + 1}, ${esc(nomeDia(p, i))}: ${c === '1' ? 'trabalho' : 'DSR'}">${c === '1' ? 'T' : 'D'}</button></td>`).join('')
          + `<td class="tot">${t} T · ${tam - t} D</td></tr>`;
      }).join('')
      + (eq
        ? `<tr class="cov"><th scope="row" class="who">Pessoas trabalhando</th>${pessoasDia.map((n, i) => { const min = GP.minimo[i % 7], baixo = n < min;
          return `<td class="${n === 0 ? 'zero' : baixo ? 'low' : ''}${i % 7 === 0 && i ? ' wk-start' : ''}" title="${esc(nomeDia(p, i))}: ${n} de ${team.length} pessoa(s)${min ? `; mínimo ${min}` : ''}"><b class="cov-n">${n === 0 ? '⚠ 0' : n}</b></td>`; }).join('')}<td></td></tr></tbody></table>`
        : `<tr class="cov"><th scope="row" class="who">Trabalhando</th>${a.cobertura.map((n, i) => `<td class="${n === 0 ? 'zero' : ''}${i % 7 === 0 && i ? ' wk-start' : ''}" title="${esc(nomeDia(p, i))}: ${n} de ${p.pessoas}"><b class="cov-n">${n === 0 ? '⚠ 0' : n}</b></td>`).join('')}<td></td></tr></tbody></table>`);
    // Alvo do ciclo (sábados + domingos ou dias × 2 ÷ 7): folgas que cada linha do desenho dá nos dias do ciclo; o
    // gerador completa ou tira.
    const cycle = currentCycle(), target = cycle && generationTarget(cycle.start, cycle.end, policyDoRegime(regimeDe('gp'))), avisos = a.erros.concat(a.avisos).map(m => eq ? m.replace(/^Pessoa (\d+)/, 'Equipe $1') : m);
    if (eq && team.length) {
      membros.forEach((n, k) => { if (!n) avisos.push(`Equipe ${k + 1} sem ninguém: escolha quem é dessa equipe no passo 3 ou diminua o número de equipes.`); });
      const abaixo = DIAS.flatMap((d, dw) => { const menor = Math.min(...pessoasDia.filter((_, i) => i % 7 === dw)); return menor < GP.minimo[dw] ? [`${d} (${menor} de ${GP.minimo[dw]})`] : []; });
      if (abaixo.length) avisos.push(`As equipes deixam menos gente trabalhando que o mínimo em: ${abaixo.join(', ')}. Ao gerar, a escala muda o desenho nesses dias para cumprir o mínimo.`);
    }
    if (target) {
      const days = buildPeriodDays(cycle.start, cycle.end);
      p.dias.forEach((linha, k) => {
        const folgas = days.filter((d, i) => d.inPeriod && linha[(i + GP.inicio * 7) % tam] === '0').length;
        if (folgas !== target) avisos.push(`${R} ${k + 1}: ${folgas} folgas no ciclo ${fmtDate(cycle.start)} a ${fmtDate(cycle.end)}; o ciclo pede ${target} DSR.`);
      });
    }
    $('#grMsgs').innerHTML = avisos.map(m => `<p class="hours-msg aviso">⚠ ${esc(m)}</p>`).join('')
      + (avisos.length ? '<p class="hours-msg info">O desenho pode ficar fora das regras: ao gerar, a escala muda o mínimo de dias para cumprir as regras obrigatórias, e esses dias aparecem marcados na prévia.</p>'
        : '<p class="hours-msg ok">Desenho sem alertas: todo dia tem alguém trabalhando e ninguém passa de 6 dias seguidos.</p>');
    // Quem segue cada linha: automático (funcionário k → linha k mod pessoas; quem repete a linha começa uma semana
    // depois) ou escolhido. Com "não folgar no mesmo dia", mostra o deslocamento de quem repete a linha.
    const deslocTexto = d => !d ? '' : d % 7 === 0 ? `começa ${d / 7} semana(s) depois` : `linha deslocada ${d} dia(s): folgas em outros dias`;
    $('#grPoolInfo').textContent = team.length
      ? `${team.length} funcionário(s) neste grupo (filtros acima). Só eles entram na geração e na publicação; os outros não são alterados.`
      : 'Escolha os funcionários do grupo nos filtros acima.';
    const auto = linhasAutomaticas(p, team, { porEquipe: eq });
    $('#grPick').innerHTML = team.map((e, k) => {
      const linhaAuto = auto[k], escolhida = GP.linhas[e.id];
      const domingos = (e.sexo ?? e.sex) === 'F' && a.domingos[atrib[k].linha];
      const desl = eq ? '' : deslocTexto(atrib[k].desloc);
      return `<div><label for="grPick${k}">${esc(e.nome)}${e.sexo ? ' (' + esc(e.sexo) + ')' : ''}${domingos ? ` <span class="hours-tag" title="${eq ? 'Esta equipe' : 'Esta linha'} trabalha 2 domingos seguidos: para ela, um deles vira DSR (CLT art. 386).">domingos seguidos</span>` : ''}</label>`
        + `<select id="grPick${k}" data-pick="${esc(e.id)}"${desl ? ` aria-describedby="grPickD${k}"` : ''}><option value="">Automática (${R} ${linhaAuto + 1})</option>${p.dias.map((_, i) => `<option value="${i}"${escolhida === i ? ' selected' : ''}>${R} ${i + 1}</option>`).join('')}</select>`
        + `${desl ? `<small id="grPickD${k}" class="pick-shift${atrib[k].coincidem ? ' warn' : ''}">${esc(desl)}${atrib[k].coincidem ? ' · ainda coincide com outro da linha' : ''}</small>` : ''}</div>`;
    }).join('');
  }
  // Configuração do Padrão de grupo: SÓ os campos desta modalidade (desenho, linhas e ids gp*).
  const lerConfigGrupo = () => ({
    padrao: GP.padrao, inicio: GP.inicio, linhas: { ...GP.linhas }, separar: $('#gpSeparar').checked, porEquipe: GP.porEquipe, minimo: [...GP.minimo],
    prefs: { consecutivas: $('#gpConsec').value, maxSeguidas: Math.max(0, Math.min(7, Math.trunc(+$('#gpMaxRun').value) || 0)),
      equilibrarFds: $('#gpBalWeekend').checked, preservar: $('#gpPreserve').checked }
  });
  const grupoFiltros = criarFiltros('gp', () => { grupo.reset(); renderGroup(); });
  const grupo = criarModalidade('gp', {
    titulo: 'Padrão de grupo', vazio: 'Escolha os funcionários do grupo nos filtros desta modalidade.',
    participantes: () => grupoFiltros.team(), config: lerConfigGrupo,
    executar: (base, conf) => gerarPorGrupo({ ...base, padrao: conf.padrao, inicio: conf.inicio, linhas: conf.linhas, separar: conf.separar, porEquipe: conf.porEquipe, minimo: conf.minimo, prefs: conf.prefs }),
    nomeArquivo: () => 'grupo_' + (GP.padrao.nome || nomeFiltros(grupoFiltros))
  });
  const mudouDesenho = () => { renderGroup(); };

  // ───── Abas das modalidades ─────
  function showMode(key) {
    for (const b of document.querySelectorAll('#gModes [data-mode]')) {
      const on = b.dataset.mode === key;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      $('#' + b.getAttribute('aria-controls')).hidden = !on;
    }
  }
  $('#gModes').addEventListener('click', ev => { const b = ev.target.closest('[data-mode]'); if (b) showMode(b.dataset.mode); });
  $('#gModes').addEventListener('keydown', ev => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const tabs = [...document.querySelectorAll('#gModes [data-mode]')], i = tabs.findIndex(b => b.classList.contains('on'));
    const next = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    showMode(next.dataset.mode); next.focus();
  });

  drawOps(); fillCycles(); resetFrom(); fillSavedCoverage(); fillSavedGroups();

  // ───── Eventos ─────
  $('#gModel').addEventListener('change', () => { const v = $('#gModel').value; if (v !== 'custom') { A.ops = parseOps(v); drawOps(); } });
  $('#gOpsBox').addEventListener('change', ev => { const i = ev.target.dataset.op; if (i == null) return; A.ops[+i] = ev.target.checked ? 1 : 0; $('#gModel').value = 'custom'; drawCoverage(); });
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
  $('#grPeople').addEventListener('change', () => { GP.padrao = redimensionar(GP.padrao, { pessoas: +$('#grPeople').value }); GP.linhas = {}; mudouDesenho(); });
  $('#grWeeks').addEventListener('change', () => { GP.padrao = redimensionar(GP.padrao, { semanas: +$('#grWeeks').value }); mudouDesenho(); });
  $('#grStart').addEventListener('change', () => { GP.inicio = +$('#grStart').value; mudouDesenho(); });
  $('#grName').addEventListener('input', () => { GP.padrao = { ...GP.padrao, nome: $('#grName').value }; });
  $('#grAllWeek').onclick = () => { GP.padrao = novoPadrao(GP.padrao.pessoas, GP.padrao.semanas, GP.padrao.nome); mudouDesenho(); };
  $('#grStagger').onclick = () => { GP.padrao = escalonar(GP.padrao); mudouDesenho(); };
  $('#grGrid').addEventListener('click', ev => {
    const b = ev.target.closest('[data-gd]'); if (!b) return;
    const k = +b.dataset.gp, i = +b.dataset.gd;
    GP.padrao = alternarDia(GP.padrao, k, i); mudouDesenho();
    $(`#grGrid [data-gp="${k}"][data-gd="${i}"]`)?.focus();
  });
  $('#gpSeparar').addEventListener('change', () => renderGroup());
  // Regra de DSR: atualiza a explicação e, se já houver prévia, gera de novo com a regra escolhida.
  for (const [px, modalidade] of [['g', auto], ['gp', grupo]]) for (const r of document.querySelectorAll(`input[name="${px}Regime"]`)) r.addEventListener('change', () => {
    renderRegimeHint(px);
    if (px === 'gp') renderGroup();
    if (modalidade.temPrevia()) modalidade.generate();
  });
  for (const r of document.querySelectorAll('input[name="gpModo"]')) r.addEventListener('change', () => { GP.porEquipe = r.value === 'equipe' && r.checked; renderGroup(); });
  drawMinimo();
  $('#gpMinDays').addEventListener('input', ev => {
    const x = ev.target.closest('[data-min]'); if (!x) return;
    GP.minimo[+x.dataset.min] = Math.max(0, Math.min(500, Math.trunc(+x.value) || 0));
    $('#gpMinAll').value = '';
    if (GP.porEquipe) renderGroup();   // a linha "Pessoas trabalhando" compara com o mínimo
  });
  $('#gpMinAll').addEventListener('input', () => {
    if ($('#gpMinAll').value === '') return;
    GP.minimo = GP.minimo.map(() => Math.max(0, Math.min(500, Math.trunc(+$('#gpMinAll').value) || 0)));
    drawMinimo();
    if (GP.porEquipe) renderGroup();
  });
  $('#grPick').addEventListener('change', ev => {
    const s = ev.target.closest('[data-pick]'); if (!s) return;
    if (s.value === '') delete GP.linhas[s.dataset.pick]; else GP.linhas[s.dataset.pick] = +s.value;
    const id = s.id; renderGroup(); $('#' + id)?.focus();
  });
  $('#grSaved').addEventListener('change', () => {
    const nome = $('#grSaved').value, saved = lerPadroes().find(p => p.nome === nome);
    GP.padrao = saved || novoPadrao(GP.padrao.pessoas, GP.padrao.semanas); GP.inicio = 0; GP.linhas = {};
    $('#grName').value = GP.padrao.nome; $('#grDelete').hidden = !saved; mudouDesenho();
  });
  $('#grSave').onclick = () => {
    try { salvarPadrao({ ...GP.padrao, nome: $('#grName').value }); GP.padrao = { ...GP.padrao, nome: $('#grName').value.trim() }; fillSavedGroups(); ctx.toast('Padrão salvo neste navegador.', true); }
    catch (error) { ctx.toast(error.message); $('#grName').focus(); }
  };
  $('#grDelete').onclick = () => {
    const nome = $('#grSaved').value; if (!nome || !confirm(`Excluir o padrão "${nome}" deste navegador?`)) return;
    excluirPadrao(nome); GP.padrao = { ...GP.padrao, nome: '' }; fillSavedGroups(); mudouDesenho();
  };
  // Período: vale para as duas modalidades. Trocar o ciclo limpa as prévias e os ajustes manuais de ambas.
  $('#gCycle').addEventListener('change', () => { auto.reset(); grupo.reset(); resetFrom(); renderGroup(); renderRegimeHint('g'); renderRegimeHint('gp'); });
  // Visão do período (ciclo de 16 a 15 ou mês do calendário): a mesma escolha da página Escalas. Ao trocar, a lista de
  // períodos muda e as prévias geradas são descartadas (eram de outro período).
  $('#gVisao').innerHTML = opcoesVisao();
  $('#gVisao').addEventListener('change', ev => escolherVisao(ev.target.value));
  aoMudarVisao(() => { $('#gVisao').value = visaoAtual(); fillCycles(); auto.reset(); grupo.reset(); resetFrom(); renderRegime(); renderGroup(); renderRegimeHint('g'); renderRegimeHint('gp'); });
  const refazer = async () => { for (const m of [auto, grupo]) if (m.temPrevia()) await m.generate(); };
  $('#gFrom').addEventListener('change', refazer);
  $('#gHoliday').addEventListener('change', refazer);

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

  // A regra de DSR começa pela configuração da empresa (regime da config_escala), uma vez, quando os dados chegam.
  function regimeInicial() {
    if (G.regimeIniciado || !ctx.state().emps.length) return;
    G.regimeIniciado = true;
    const padrao = escolhaDoRegime(getDsrPolicy());
    for (const px of ['g', 'gp']) { const r = document.querySelector(`input[name="${px}Regime"][value="${padrao}"]`); if (r) r.checked = true; }
  }
  const atualizar = () => { regimeInicial(); autoFiltros.fill(); grupoFiltros.fill(); renderRegime(); fillCycles(); renderGroup(); renderRegimeHint('g'); renderRegimeHint('gp'); };
  return {
    show() { atualizar(); for (const m of [auto, grupo]) if (m.temPrevia()) m.render(); },
    refreshData: atualizar
  };
}
