// Dias fixos de trabalho (página Escalas): para os funcionários selecionados, grava nos próximos ciclos
// (1 a 12, à escolha) os dias de trabalho, SOBRESCREVENDO o que já estiver lançado neles. Dois tipos:
//  - "Mesma semana sempre": os mesmos dias da semana em todas as semanas;
//  - "Ciclo inteiro": rodízio de semanas (semana 1, 2, 3...) desenhado na grade ou copiado do que já está
//    lançado num ciclo; depois da última semana volta para a primeira, nos meses seguintes. Tem prioridade sobre
// o preenchimento da tela Padrão, que só ocupa dias vazios.
// Projeção, regras e conferência: padrao-escala.js (mesmas da tela Padrão).
// Modo "limpar": apaga os lançamentos dos selecionados num período (de hoje em diante), deixando os dias
// sem marcação. Dias passados não são apagados: o histórico é preservado.
import { DIAS_SEMANA, PADRAO_REGRAS, PADRAO_SUGERIDO, CICLOS_MAX, RODIZIO_MAX_SEMANAS, normalizarDias, validarPadrao, descreverPadrao,
  ciclosFuturos, projetarPadrao, prepararPublicacao, contarMudancas, itensParaLimpar, validarPeriodoLimpeza,
  validarRodizio, descreverRodizio, rodizioDeLancamentos } from './padrao-escala.js?v=dias-fixos-ciclo';
import { journeys, saveScheduleBatch, saveSchedulePattern } from './data.js?v=padrao-escala';
import { chunkByEmployee, dateKey } from './scheduler.js?v=aviso-6-seguidos';
import { getDsrPolicy, cycleFor } from './schedule-policy.js?v=analise-ciclo';
import { createEmployeeFilters } from './filtros-funcionarios.js?v=gerar-filtros-2';

const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = d => pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
const REC = { trabalho: 'T', folga: 'F', feriado: 'H' };
const LIMITE_LOTE = 5000;                // itens por chamada de salvar_escala_lote
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const brKey = k => k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4);
// Os mesmos que lançam escala: gestor, administrador e geral. O banco confere cada funcionário.
export const canFixDays = role => ['geral', 'administrador', 'gestor'].includes(role);

export function initFixedDays({ state, refresh, toast, explain }) {
  const selected = new Set();
  let busy = false, mode = 'fixed';
  const todayKey = () => dateKey(new Date());

  $('#fxDays').innerHTML = '<legend>Dias de trabalho</legend>' + DIAS_SEMANA.map((d, i) =>
    '<label class="pattern-day"><input type="checkbox" data-fxday="' + i + '"><span>' + d + '</span></label>').join('');
  const readDays = () => normalizarDias([...document.querySelectorAll('[data-fxday]')].map(x => x.checked));
  const fillDays = dias => { const v = normalizarDias(dias) || '0000000'; document.querySelectorAll('[data-fxday]').forEach((x, i) => { x.checked = v[i] === '1'; }); update(); };
  const activeEmps = () => state().emps.filter(e => e.ativo);
  const filters = createEmployeeFilters({ name: '#fxSearch', role: '#fxRole', sector: '#fxSector', manager: '#fxManager' }, () => renderList());
  const shownEmps = () => filters.apply(activeEmps());
  // Quantos ciclos depois do atual (1 a 12; começa em 3). Limpar usa sempre os 3 padrão.
  $('#fxCount').innerHTML = Array.from({ length: CICLOS_MAX }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '</option>').join('');
  $('#fxCount').value = String(PADRAO_REGRAS.ciclosAFrente);
  const count = () => Number($('#fxCount').value) || PADRAO_REGRAS.ciclosAFrente;
  const cycles = (n = count()) => ciclosFuturos(new Date(), n);
  const kind = () => document.querySelector('input[name="fxKind"]:checked')?.value || 'week';

  // Ciclo inteiro: rodízio de semanas. A semana 1 começa na segunda da semana do início do 1º ciclo gravado.
  let rot = [];
  const monday = d => new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7);
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const rotStart = () => monday(cycles()[0].start);
  const weeksOfFirst = () => { const c = cycles()[0]; return Math.round((monday(c.end) - monday(c.start)) / (7 * 86400000)) + 1; };
  const readRotation = () => ({ semanas: [...rot], inicio: dateKey(rotStart()) });
  const ddmm = d => pad(d.getDate()) + '/' + pad(d.getMonth() + 1);
  function setWeeks(n) {
    n = Math.max(1, Math.min(RODIZIO_MAX_SEMANAS, n));
    while (rot.length < n) rot.push(rot.at(-1) || PADRAO_SUGERIDO);
    rot.length = n; $('#fxWeeks').value = String(n);
  }
  function renderCycleGrid() {
    const start = rotStart(), first = cycles()[0];
    $('#fxCycleGrid').innerHTML = '<table><thead><tr><th scope="col">Semana</th>' + DIAS_SEMANA.map(d => '<th scope="col">' + d + '</th>').join('') + '<th scope="col">Trabalho</th></tr></thead><tbody>' +
      rot.map((s, w) => {
        const n = s.split('').filter(c => c === '1').length;
        return '<tr><th scope="row">Semana ' + (w + 1) + '<small>' + ddmm(addDays(start, w * 7)) + ' a ' + ddmm(addDays(start, w * 7 + 6)) + '</small></th>' +
          [...s].map((c, j) => {
            const date = addDays(start, w * 7 + j), pre = date < first.start;
            return '<td><label class="cyc-day' + (pre ? ' pre' : '') + '" title="' + (pre ? 'Antes do 1º ciclo gravado: vale nas repetições' : DIAS_SEMANA[j] + ' ' + ddmm(date)) + '"><input type="checkbox" data-cw="' + w + '" data-cd="' + j + '"' + (c === '1' ? ' checked' : '') +
              ' aria-label="Semana ' + (w + 1) + ', ' + DIAS_SEMANA[j] + ': ' + (c === '1' ? 'trabalho' : 'folga') + '"><span>' + (c === '1' ? 'T' : 'F') + '<small>' + ddmm(date) + '</small></span></label></td>';
          }).join('') + '<td class="sum' + (n > PADRAO_REGRAS.maxDiasTrabalho ? ' bad' : '') + '">' + n + ' T · ' + (7 - n) + ' F</td></tr>';
      }).join('') + '</tbody></table>';
    const list = cycles(), total = Math.round((monday(list.at(-1).end) - start) / (7 * 86400000)) + 1;
    $('#fxCycleInfo').textContent = 'A semana 1 começa em ' + br(start) + ' (segunda). Depois da semana ' + rot.length + ' volta para a semana 1, sem parar: ' + total + ' semanas até ' + br(list.at(-1).end) + '. ' +
      'Datas de exemplo são da 1ª volta; dias tracejados ficam antes do 1º ciclo gravado e só valem nas repetições.';
    update();
  }
  function fillCopyOptions() {
    const pool = activeEmps(), chosen = pool.filter(e => selected.has(e.id)), list = (chosen.length ? chosen : shownEmps()).slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const current = $('#fxCopyEmp').value;
    $('#fxCopyEmp').innerHTML = list.map(e => '<option value="' + esc(e.id) + '">' + esc(e.name) + '</option>').join('');
    if (list.some(e => e.id === current)) $('#fxCopyEmp').value = current;
    $('#fxCopy').disabled = !list.length;
  }
  function fillCopyCycles() {
    const startDay = getDsrPolicy().cycleStartDay, atual = cycleFor(new Date(), startDay), opts = [];
    for (let i = -3; i <= 3; i++) {
      const c = cycleFor(new Date(atual.start.getFullYear(), atual.start.getMonth() + i, atual.start.getDate()), startDay);
      opts.push('<option value="' + dateKey(c.start) + '"' + (i === 0 ? ' selected' : '') + '>' + br(c.start) + ' a ' + br(c.end) + (i === 0 ? ' (atual)' : '') + '</option>');
    }
    $('#fxCopyCycle').innerHTML = opts.join('');
  }
  async function copyCycle() {
    const id = $('#fxCopyEmp').value, key = $('#fxCopyCycle').value; if (!id || !key) return;
    const c = cycleFor(fromKey(key), getDsrPolicy().cycleStartDay), name = activeEmps().find(e => e.id === id)?.name || '';
    $('#fxCopy').disabled = true;
    try {
      const rows = await journeys(dateKey(monday(c.start)), dateKey(addDays(monday(c.end), 6)));
      const rec = new Map(rows.filter(r => r.funcionario_id === id).map(r => [r.data, REC[r.situacao] || '']));
      if (!rec.size) { $('#fxResult').innerHTML = '<p class="hours-msg aviso">⚠ ' + esc(name) + ' não tem lançamentos de ' + br(c.start) + ' a ' + br(c.end) + '. Escolha outro ciclo ou marque na grade.</p>'; return; }
      rot = rodizioDeLancamentos({ registro: (_id, k) => rec.get(k) || '', id, start: c.start, end: c.end });
      setWeeks(rot.length); renderCycleGrid();
      $('#fxResult').innerHTML = '<p class="hours-msg ok">Copiado de ' + esc(name) + ', ciclo ' + br(c.start) + ' a ' + br(c.end) + ' (' + rot.length + ' semanas, de segunda a domingo). Folga, feriado e dia sem lançamento entram como folga. Ajuste na grade se precisar.</p>';
    } catch (error) { toast(explain(error)); }
    finally { $('#fxCopy').disabled = false; }
  }

  function update() {
    const clear = mode === 'clear', cyc = kind() === 'cycle';
    $('#fxFixedOnly').hidden = clear; $('#fxPreset').hidden = clear || cyc; $('#fxClearOnly').hidden = !clear;
    $('#fxDays').hidden = cyc; $('#fxCycleBox').hidden = !cyc;
    $('#fxT').textContent = clear ? 'Limpar escala' : 'Dias fixos de trabalho';
    $('#fxIntro').innerHTML = clear ? 'Escolha os funcionários e o período. Os lançamentos (Trabalho, Folga e Feriado) desses dias são <b>apagados</b> e os dias ficam sem marcação. Dias passados não são apagados.'
      : cyc ? 'Escolha os funcionários e desenhe as semanas do ciclo (ou copie do que já está lançado). O rodízio de semanas se repete nos próximos ciclos, <b>substituindo o que já estiver lançado</b>.'
      : 'Escolha os funcionários e os dias da semana em que trabalham. Os próximos ciclos são gravados com esses dias, <b>substituindo o que já estiver lançado</b>.';
    if (clear) {
      const err = validarPeriodoLimpeza($('#fxFrom').value, $('#fxTo').value, todayKey());
      $('#fxCycles').textContent = (err || 'Período: ' + brKey($('#fxFrom').value) + ' a ' + brKey($('#fxTo').value) + '.') + ' ' +
        (selected.size ? selected.size + ' funcionário' + (selected.size === 1 ? '' : 's') + ' selecionado' + (selected.size === 1 ? '' : 's') + '.' : 'Selecione os funcionários.');
      $('#fxApply').textContent = 'Limpar lançamentos';
      $('#fxApply').classList.add('danger');
      $('#fxApply').disabled = busy || !state().schedule?.installed || !selected.size || Boolean(err);
      return;
    }
    $('#fxApply').classList.remove('danger');
    const { schedule, patternsInstalled } = state(), list = cycles();
    let erros;
    if (cyc) {
      const v = validarRodizio(rot); erros = v.erros;
      $('#fxMsgs').innerHTML = erros.map(m => '<p class="hours-msg erro" role="alert">⛔ ' + esc(m) + '</p>').join('') +
        v.avisos.map(m => '<p class="hours-msg aviso">⚠ ' + esc(m) + '</p>').join('') +
        (!erros.length ? '<p class="hours-msg ok">' + esc(descreverRodizio(rot)) + '</p>' : '');
    } else {
      const dias = readDays(), n = (dias || '').split('').filter(c => c === '1').length;
      erros = validarPadrao(dias).erros;
      $('#fxMsgs').innerHTML = erros.map(m => '<p class="hours-msg erro" role="alert">⛔ ' + esc(m) + '</p>').join('') +
        (!erros.length && n ? '<p class="hours-msg ok">' + esc(descreverPadrao(dias)) + ' · ' + n + ' dia' + (n === 1 ? '' : 's') + ' de trabalho e ' + (7 - n) + ' de folga por semana</p>' : '');
    }
    $('#fxCycles').textContent = 'Sobrescreve de ' + br(list[0].start) + ' a ' + br(list.at(-1).end) + ' (' + list.length + ' ciclo' + (list.length === 1 ? '' : 's') + ' depois do atual). ' +
      (selected.size ? selected.size + ' funcionário' + (selected.size === 1 ? '' : 's') + ' selecionado' + (selected.size === 1 ? '' : 's') + '.' : 'Selecione os funcionários.');
    $('#fxSavePatternWrap').hidden = !patternsInstalled || cyc;   // a tela Padrão guarda só a semana
    $('#fxApply').textContent = list.length === 1 ? 'Sobrescrever o próximo ciclo' : 'Sobrescrever os próximos ' + list.length + ' ciclos';
    $('#fxApply').disabled = busy || !schedule?.installed || !selected.size || erros.length > 0;
  }

  function renderList() {
    const pool = activeEmps();
    for (const id of [...selected]) if (!pool.some(e => e.id === id)) selected.delete(id);
    filters.fill(pool);
    const shown = shownEmps(), { patterns } = state();
    $('#fxAll').checked = shown.length > 0 && shown.every(e => selected.has(e.id));
    $('#fxSelCount').textContent = selected.size ? selected.size + ' selecionado' + (selected.size === 1 ? '' : 's') : '';
    fillCopyOptions();
    $('#fxList').innerHTML = shown.length ? '<table class="hours-table"><tbody>' + shown.map(e => {
      const dias = patterns?.get(e.id);
      return '<tr class="' + (selected.has(e.id) ? 'sel' : '') + '"><td class="ck"><input type="checkbox" data-fxsel="' + esc(e.id) + '"' + (selected.has(e.id) ? ' checked' : '') + ' aria-label="Selecionar ' + esc(e.name) + '"></td>' +
        '<th scope="row">' + esc(e.name) + '<small>' + esc([e.role, e.equipe, e.gestor && 'Gestor: ' + e.gestor].filter(Boolean).join(' · ')) + '</small></th>' +
        '<td class="vig">' + (dias ? 'Padrão: ' + esc(descreverPadrao(dias)) : '<span class="hours-tag">Sem padrão</span>') + '</td></tr>';
    }).join('') + '</tbody></table>' : '<div class="empty">' + (pool.length ? 'Ninguém encontrado com estes filtros.' : 'Nenhum funcionário ativo.') + '</div>';
    update();
  }

  $('#fxList').addEventListener('change', ev => {
    const box = ev.target.closest('[data-fxsel]'); if (!box) return;
    if (box.checked) selected.add(box.dataset.fxsel); else selected.delete(box.dataset.fxsel);
    // Uma pessoa com padrão: começa pelos dias dela.
    if (selected.size === 1) { const dias = state().patterns?.get([...selected][0]); if (dias) fillDays(dias); }
    renderList();
  });
  $('#fxAll').addEventListener('change', () => {
    for (const e of shownEmps()) if ($('#fxAll').checked) selected.add(e.id); else selected.delete(e.id);
    renderList();
  });
  $('#fxDays').addEventListener('change', update);
  for (const r of document.querySelectorAll('input[name="fxKind"]')) r.addEventListener('change', () => { if (kind() === 'cycle') renderCycleGrid(); else update(); });
  $('#fxCount').addEventListener('change', () => { if (kind() === 'cycle') renderCycleGrid(); else update(); });
  $('#fxWeeks').innerHTML = Array.from({ length: RODIZIO_MAX_SEMANAS }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '</option>').join('');
  $('#fxWeeks').addEventListener('change', () => { setWeeks(Number($('#fxWeeks').value)); renderCycleGrid(); });
  $('#fxCycleGrid').addEventListener('change', ev => {
    const x = ev.target.closest('[data-cw]'); if (!x) return;
    const w = +x.dataset.cw, j = +x.dataset.cd;
    rot[w] = rot[w].slice(0, j) + (x.checked ? '1' : '0') + rot[w].slice(j + 1);
    renderCycleGrid();
    document.querySelector('[data-cw="' + w + '"][data-cd="' + j + '"]')?.focus();
  });
  $('#fxCycleFill').onclick = () => { rot = rot.map(() => PADRAO_SUGERIDO); renderCycleGrid(); };
  $('#fxCopy').onclick = copyCycle;
  $('#fxFrom').addEventListener('input', update);
  $('#fxTo').addEventListener('input', update);
  $('#fxPreset').onclick = () => fillDays(PADRAO_SUGERIDO);

  // Limpar: busca os lançamentos do período, confirma e remove em lotes (salvar_escala_lote com situação vazia).
  async function applyClear() {
    const from = $('#fxFrom').value, to = $('#fxTo').value, ids = [...selected];
    if (busy || !ids.length || validarPeriodoLimpeza(from, to, todayKey())) return;
    busy = true; update();
    try {
      $('#fxResult').innerHTML = '<p class="hours-msg">Lendo os lançamentos do período…</p>';
      const itens = itensParaLimpar(await journeys(from, to), ids, from, to);
      const people = new Set(itens.map(x => x.funcionario_id)).size;
      if (!itens.length) { $('#fxResult').innerHTML = '<p class="hours-msg ok">Nada a limpar: os selecionados não têm lançamentos de ' + brKey(from) + ' a ' + brKey(to) + '.</p>'; return; }
      if (!confirm('Apagar ' + itens.length + ' lançamento(s) de ' + people + ' funcionário(s), de ' + brKey(from) + ' a ' + brKey(to) + '?\n\n' +
        'Os dias ficam sem marcação. Esta ação não pode ser desfeita pela tela.')) { $('#fxResult').innerHTML = ''; return; }
      const days = Math.round((fromKey(to) - fromKey(from)) / 86400000) + 1;
      const chunks = chunkByEmployee(itens, Math.max(1, Math.floor(LIMITE_LOTE / days)));
      let removidos = 0;
      for (let i = 0; i < chunks.length; i++) {
        $('#fxResult').innerHTML = '<p class="hours-msg">Limpando lote ' + (i + 1) + ' de ' + chunks.length + '…</p>';
        const r = await saveScheduleBatch(chunks[i], true);
        removidos += Number(r?.removidos || 0);
      }
      await refresh();
      $('#fxResult').innerHTML = '<p class="hours-msg ok">✓ ' + removidos + ' lançamento(s) apagado(s) de ' + people + ' funcionário(s), de ' + brKey(from) + ' a ' + brKey(to) + '. Os dias estão sem marcação.</p>';
      toast('Escala limpa: ' + removidos + ' lançamento(s) apagado(s).', true);
    } catch (error) { $('#fxResult').innerHTML = ''; toast(explain(error)); }
    finally { busy = false; update(); }
  }

  $('#fxApply').onclick = async () => {
    if (mode === 'clear') return applyClear();
    const cyc = kind() === 'cycle', dias = cyc ? readRotation() : readDays(), ids = [...selected];
    if (busy || !ids.length || (cyc ? validarRodizio(rot).erros.length : validarPadrao(dias).erros.length)) return;
    const desc = cyc ? descreverRodizio(rot) : descreverPadrao(dias);
    const list = cycles(), start = list[0].start, end = list.at(-1).end;
    const targets = activeEmps().filter(e => selected.has(e.id));
    busy = true; update();
    try {
      $('#fxResult').innerHTML = '<p class="hours-msg">Conferindo a escala dos próximos ciclos…</p>';
      const from = new Date(start.getFullYear(), start.getMonth(), start.getDate() - PADRAO_REGRAS.historicoDias - 7);
      const rows = await journeys(dateKey(from), dateKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() + 7)));
      const rec = new Map();
      for (const r of rows) rec.set(r.funcionario_id + '|' + r.data, REC[r.situacao] || '');
      const registro = (id, key) => rec.get(id + '|' + key) || '';
      const policy = getDsrPolicy(), padroes = new Map(targets.map(e => [e.id, dias]));
      const projecao = projetarPadrao({ employees: targets, padroes, start, end, registro, policy, sobrescrever: true });
      const out = prepararPublicacao(projecao, { registro, policy }), m = contarMudancas(out.itens, registro);
      const people = new Set(out.itens.map(x => x.funcionario_id)).size;
      const blocked = out.bloqueados.length ? '<p class="hours-msg erro">⛔ Ficaram de fora (' + out.bloqueados.length + '): ' +
        out.bloqueados.map(b => esc(b.funcionario.name) + ' — ' + esc(b.motivos[0])).join('; ') + '.</p>' : '';
      if (!out.itens.length) { $('#fxResult').innerHTML = blocked || '<p class="hours-msg">Nada a gravar.</p>'; return; }
      if (!confirm('Gravar ' + desc + ' para ' + people + ' funcionário(s), de ' + br(start) + ' a ' + br(end) + '?\n\n' +
        m.alterados + ' dia(s) já lançado(s) serão SUBSTITUÍDOS, ' + m.novos + ' dia(s) vazios serão preenchidos e ' + m.iguais + ' já estão iguais.' +
        (out.bloqueados.length ? '\n' + out.bloqueados.length + ' pessoa(s) ficam de fora por conflito com as regras.' : ''))) { $('#fxResult').innerHTML = blocked; return; }
      // Até 12 ciclos: o lote respeita o limite de itens por chamada.
      const total = { inseridos: 0, alterados: 0, mantidos: 0 }, chunks = chunkByEmployee(out.itens, Math.max(1, Math.floor(LIMITE_LOTE / projecao.days.length)));
      for (let i = 0; i < chunks.length; i++) {
        $('#fxResult').innerHTML = '<p class="hours-msg">Gravando lote ' + (i + 1) + ' de ' + chunks.length + '…</p>';
        const r = await saveScheduleBatch(chunks[i], true);
        for (const k of Object.keys(total)) total[k] += Number(r?.[k] || 0);
      }
      // Opcional: o mesmo padrão passa a valer na tela Padrão (ciclos seguintes a estes).
      let savedPattern = false;
      if (!cyc && state().patternsInstalled && $('#fxSavePattern').checked) {
        const okIds = [...new Set(out.itens.map(x => x.funcionario_id))];
        try { await saveSchedulePattern(okIds, dias); savedPattern = true; } catch (error) { toast(explain(error)); }
      }
      await refresh();
      $('#fxResult').innerHTML = '<p class="hours-msg ok">✓ ' + esc(desc) + ' gravado para ' + people + ' funcionário(s), de ' + br(start) + ' a ' + br(end) + ': ' +
        total.alterados + ' dia(s) substituído(s), ' + total.inseridos + ' preenchido(s), ' + total.mantidos + ' já iguais.' + (savedPattern ? ' Também salvo como padrão.' : '') + '</p>' + blocked +
        (out.avisos.length ? '<p class="hours-msg aviso">⚠ ' + out.avisos.length + ' aviso(s), sem bloquear: ' + esc([...new Set(out.avisos.map(a => a.texto))].slice(0, 3).join('; ')) + '.</p>' : '');
      toast('Dias fixos gravados: ' + (total.alterados + total.inseridos) + ' dia(s) atualizados.', true);
    } catch (error) { $('#fxResult').innerHTML = ''; toast(explain(error)); }
    finally { busy = false; update(); }
  };

  $('#fxRule').textContent = 'Marque de ' + PADRAO_REGRAS.minDiasTrabalho + ' a ' + PADRAO_REGRAS.maxDiasTrabalho + ' dias. Diferente da tela Padrão, aqui os dias já lançados nos ciclos seguintes são substituídos. ' +
    'Ajustes automáticos: feriado vira feriado não trabalhado, mulher não trabalha 2 domingos seguidos, homem folga um domingo a cada 4 (comércio: 3) e a semana fica sempre com 2 DSR.';
  fillDays(PADRAO_SUGERIDO);
  fillCopyCycles();

  return {
    // mode: 'fixed' (dias fixos) ou 'clear' (limpar). O período de limpeza começa em hoje e vai até o fim
    // dos ciclos que os Dias fixos e o Padrão preenchem.
    open(nextMode = 'fixed') {
      mode = nextMode;
      const today = todayKey(), list = cycles(PADRAO_REGRAS.ciclosAFrente);
      if (!rot.length) setWeeks(weeksOfFirst());
      if (kind() === 'cycle') renderCycleGrid();
      Object.assign($('#fxFrom'), { min: today }); Object.assign($('#fxTo'), { min: today });
      if (!$('#fxFrom').value || $('#fxFrom').value < today) $('#fxFrom').value = today;
      if (!$('#fxTo').value || $('#fxTo').value < $('#fxFrom').value) $('#fxTo').value = dateKey(list.at(-1).end);
      $('#fxResult').innerHTML = '';
      renderList();
      $('#ovFixed').style.display = 'flex';
      $('#fxSearch').focus();
    },
    refreshData() { if ($('#ovFixed').style.display === 'flex') renderList(); }
  };
}
