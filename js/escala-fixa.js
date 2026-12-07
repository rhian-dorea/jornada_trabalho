// Dias fixos de trabalho (página Escalas): para os funcionários selecionados, grava os dias da semana
// escolhidos nos próximos ciclos, SOBRESCREVENDO o que já estiver lançado neles. Tem prioridade sobre
// o preenchimento da tela Padrão, que só ocupa dias vazios.
// Projeção, regras e conferência: padrao-escala.js (mesmas da tela Padrão).
// Modo "limpar": apaga os lançamentos dos selecionados num período (de hoje em diante), deixando os dias
// sem marcação. Dias passados não são apagados: o histórico é preservado.
import { DIAS_SEMANA, PADRAO_REGRAS, PADRAO_SUGERIDO, normalizarDias, validarPadrao, descreverPadrao, ciclosFuturos,
  projetarPadrao, prepararPublicacao, contarMudancas, itensParaLimpar, validarPeriodoLimpeza } from './padrao-escala.js?v=aviso-6-seguidos';
import { journeys, saveScheduleBatch, saveSchedulePattern } from './data.js?v=padrao-escala';
import { chunkByEmployee, dateKey } from './scheduler.js?v=aviso-6-seguidos';
import { getDsrPolicy } from './schedule-policy.js?v=analise-ciclo';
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
  const cycles = () => ciclosFuturos(new Date());

  function update() {
    const clear = mode === 'clear';
    $('#fxFixedOnly').hidden = clear; $('#fxPreset').hidden = clear; $('#fxClearOnly').hidden = !clear;
    $('#fxT').textContent = clear ? 'Limpar escala' : 'Dias fixos de trabalho';
    $('#fxIntro').innerHTML = clear ? 'Escolha os funcionários e o período. Os lançamentos (Trabalho, Folga e Feriado) desses dias são <b>apagados</b> e os dias ficam sem marcação. Dias passados não são apagados.'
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
    const { schedule, patternsInstalled } = state(), dias = readDays(), { erros } = validarPadrao(dias);
    const n = (dias || '').split('').filter(c => c === '1').length, list = cycles();
    $('#fxMsgs').innerHTML = erros.map(m => '<p class="hours-msg erro" role="alert">⛔ ' + esc(m) + '</p>').join('') +
      (!erros.length && n ? '<p class="hours-msg ok">' + esc(descreverPadrao(dias)) + ' · ' + n + ' dia' + (n === 1 ? '' : 's') + ' de trabalho e ' + (7 - n) + ' de folga por semana</p>' : '');
    $('#fxCycles').textContent = 'Sobrescreve de ' + br(list[0].start) + ' a ' + br(list.at(-1).end) + ' (' + PADRAO_REGRAS.ciclosAFrente + ' ciclos depois do atual). ' +
      (selected.size ? selected.size + ' funcionário' + (selected.size === 1 ? '' : 's') + ' selecionado' + (selected.size === 1 ? '' : 's') + '.' : 'Selecione os funcionários.');
    $('#fxSavePatternWrap').hidden = !patternsInstalled;
    $('#fxApply').textContent = 'Sobrescrever os próximos ' + PADRAO_REGRAS.ciclosAFrente + ' ciclos';
    $('#fxApply').disabled = busy || !schedule?.installed || !selected.size || erros.length > 0;
  }

  function renderList() {
    const pool = activeEmps();
    for (const id of [...selected]) if (!pool.some(e => e.id === id)) selected.delete(id);
    filters.fill(pool);
    const shown = shownEmps(), { patterns } = state();
    $('#fxAll').checked = shown.length > 0 && shown.every(e => selected.has(e.id));
    $('#fxSelCount').textContent = selected.size ? selected.size + ' selecionado' + (selected.size === 1 ? '' : 's') : '';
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
    const dias = readDays(), ids = [...selected];
    if (busy || !ids.length || validarPadrao(dias).erros.length) return;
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
      if (!confirm('Gravar ' + descreverPadrao(dias) + ' para ' + people + ' funcionário(s), de ' + br(start) + ' a ' + br(end) + '?\n\n' +
        m.alterados + ' dia(s) já lançado(s) serão SUBSTITUÍDOS, ' + m.novos + ' dia(s) vazios serão preenchidos e ' + m.iguais + ' já estão iguais.' +
        (out.bloqueados.length ? '\n' + out.bloqueados.length + ' pessoa(s) ficam de fora por conflito com as regras.' : ''))) { $('#fxResult').innerHTML = blocked; return; }
      const total = { inseridos: 0, alterados: 0, mantidos: 0 }, chunks = chunkByEmployee(out.itens);
      for (let i = 0; i < chunks.length; i++) {
        $('#fxResult').innerHTML = '<p class="hours-msg">Gravando lote ' + (i + 1) + ' de ' + chunks.length + '…</p>';
        const r = await saveScheduleBatch(chunks[i], true);
        for (const k of Object.keys(total)) total[k] += Number(r?.[k] || 0);
      }
      // Opcional: o mesmo padrão passa a valer na tela Padrão (ciclos seguintes a estes).
      let savedPattern = false;
      if (state().patternsInstalled && $('#fxSavePattern').checked) {
        const okIds = [...new Set(out.itens.map(x => x.funcionario_id))];
        try { await saveSchedulePattern(okIds, dias); savedPattern = true; } catch (error) { toast(explain(error)); }
      }
      await refresh();
      $('#fxResult').innerHTML = '<p class="hours-msg ok">✓ ' + descreverPadrao(dias) + ' gravado para ' + people + ' funcionário(s), de ' + br(start) + ' a ' + br(end) + ': ' +
        total.alterados + ' dia(s) substituído(s), ' + total.inseridos + ' preenchido(s), ' + total.mantidos + ' já iguais.' + (savedPattern ? ' Também salvo como padrão.' : '') + '</p>' + blocked +
        (out.avisos.length ? '<p class="hours-msg aviso">⚠ ' + out.avisos.length + ' aviso(s), sem bloquear: ' + esc([...new Set(out.avisos.map(a => a.texto))].slice(0, 3).join('; ')) + '.</p>' : '');
      toast('Dias fixos gravados: ' + (total.alterados + total.inseridos) + ' dia(s) atualizados.', true);
    } catch (error) { $('#fxResult').innerHTML = ''; toast(explain(error)); }
    finally { busy = false; update(); }
  };

  $('#fxRule').textContent = 'Marque de ' + PADRAO_REGRAS.minDiasTrabalho + ' a ' + PADRAO_REGRAS.maxDiasTrabalho + ' dias. Diferente da tela Padrão, aqui os dias já lançados nos ciclos seguintes são substituídos. ' +
    'Ajustes automáticos: feriado vira feriado não trabalhado, mulher não trabalha 2 domingos seguidos, homem folga um domingo a cada 4 (comércio: 3) e a semana fica sempre com 2 DSR.';
  fillDays(PADRAO_SUGERIDO);

  return {
    // mode: 'fixed' (dias fixos) ou 'clear' (limpar). O período de limpeza começa em hoje e vai até o fim
    // dos ciclos que os Dias fixos e o Padrão preenchem.
    open(nextMode = 'fixed') {
      mode = nextMode;
      const today = todayKey(), list = cycles();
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
