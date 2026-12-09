// Tela Padrão: dias de trabalho de cada funcionário e preenchimento automático dos próximos ciclos (migração 023).
// Regras e projeção ficam em padrao-escala.js; aqui só a interface.
import { DIAS_SEMANA, PADRAO_REGRAS, PADRAO_SUGERIDO, normalizarDias, validarPadrao, descreverPadrao, ciclosFuturos,
  projetarPadrao, prepararPublicacao } from './padrao-escala.js?v=regime-dsr';
import { journeys, saveSchedulePattern, saveScheduleBatch } from './data.js?v=regime-dsr';
import { deFerias } from './ferias.js?v=ferias';
import { chunkByEmployee, dateKey } from './scheduler.js?v=regime-dsr';
import { getDsrPolicy } from './schedule-policy.js?v=regime-dsr';
import { createNameMultiFilters } from './filtros-funcionarios.js?v=modalidades';

const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = d => pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
const REC = { trabalho: 'T', folga: 'F', feriado: 'H' };
// Gravam e aplicam: os mesmos que lançam escala (gestor, administrador e geral). O banco confere cada funcionário.
export const canEditPattern = role => ['geral', 'administrador', 'gestor'].includes(role);

export function initPatternPage({ state, refresh, toast, explain }) {
  const selected = new Set();
  let busy = false;

  $('#ptDays').innerHTML = '<legend>Dias de trabalho</legend>' + DIAS_SEMANA.map((d, i) =>
    '<label class="pattern-day"><input type="checkbox" data-ptday="' + i + '"><span>' + d + '</span></label>').join('');
  const readDays = () => normalizarDias([...document.querySelectorAll('[data-ptday]')].map(x => x.checked));
  const fillDays = dias => { const v = normalizarDias(dias) || '0000000'; document.querySelectorAll('[data-ptday]').forEach((x, i) => { x.checked = v[i] === '1'; }); update(); };
  const activeEmps = () => state().emps.filter(e => e.ativo);
  // Filtros: nome (ou matrícula) e função, setor e gestor de marcar 1 ou mais, que se ajustam entre si (filtros-funcionarios.js).
  const filters = createNameMultiFilters({ name: '#ptSearch', role: '#ptRole', sector: '#ptSector', manager: '#ptManager' }, () => renderList());
  const shownEmps = () => filters.apply(activeEmps());
  const cycles = () => ciclosFuturos(new Date());
  // Quem recebe a aplicação: os selecionados com padrão; sem seleção, todos com padrão.
  const applyTargets = () => {
    const { patterns } = state();
    const pool = selected.size ? activeEmps().filter(e => selected.has(e.id)) : activeEmps();
    return pool.filter(e => patterns?.has(e.id));
  };

  function update() {
    const { role, patternsInstalled, schedule } = state(), dias = readDays(), { erros } = validarPadrao(dias), edit = canEditPattern(role);
    const n = (dias || '').split('').filter(c => c === '1').length;
    $('#ptMsgs').innerHTML = erros.map(m => '<p class="hours-msg erro" role="alert">⛔ ' + esc(m) + '</p>').join('') +
      (!erros.length && n ? '<p class="hours-msg ok">' + esc(descreverPadrao(dias)) + ' · ' + n + ' dia' + (n === 1 ? '' : 's') + ' de trabalho e ' + (7 - n) + ' de folga por semana</p>' : '');
    $('#ptSave').hidden = $('#ptRemove').hidden = $('#ptApplyBox').hidden = !edit;
    $('#ptSave').disabled = busy || !patternsInstalled || !selected.size || erros.length > 0;
    $('#ptRemove').disabled = busy || !patternsInstalled || ![...selected].some(id => state().patterns?.has(id));
    $('#ptTarget').textContent = !edit ? 'Seu perfil só consulta o padrão.'
      : !selected.size ? 'Selecione na lista quem recebe este padrão.'
      : selected.size === 1 ? 'Aplicar a ' + (state().emps.find(e => e.id === [...selected][0])?.name || '1 funcionário')
      : 'Aplicar a ' + selected.size + ' funcionários selecionados';
    const list = cycles(), targets = applyTargets();
    $('#ptCycles').textContent = 'Ciclos: ' + list.map(c => br(c.start) + ' a ' + br(c.end)).join(' · ') + '. ' +
      (targets.length ? (selected.size ? 'Selecionados com padrão: ' : 'Todos com padrão: ') + targets.length + '.' : 'Ninguém com padrão ' + (selected.size ? 'entre os selecionados.' : 'cadastrado.'));
    $('#ptApply').disabled = busy || !patternsInstalled || !schedule?.installed || !targets.length;
  }

  function renderNotice() {
    const { patternsInstalled, schedule } = state();
    $('#patternNotice').innerHTML = !patternsInstalled
      ? '<div class="hours-notice" role="status"><strong>Migração 023 pendente.</strong> O padrão de escala ainda não está no banco: salvar e aplicar ficam indisponíveis.</div>'
      : !schedule?.installed ? '<div class="hours-notice" role="status"><strong>Migração 017 pendente.</strong> Aplicar nos ciclos usa a publicação em lote da 017.</div>' : '';
  }

  function renderList() {
    const { role, patterns } = state(), edit = canEditPattern(role), pool = activeEmps();
    filters.fill(pool);
    const shown = shownEmps();
    for (const id of [...selected]) if (!pool.some(e => e.id === id)) selected.delete(id);
    const withPattern = pool.filter(e => patterns?.has(e.id)).length;
    $('#patternCount').textContent = withPattern + ' de ' + pool.length + ' com padrão';
    $('#ptAllWrap').hidden = !edit;
    $('#ptAll').checked = shown.length > 0 && shown.every(e => selected.has(e.id));
    $('#ptSelCount').textContent = edit && selected.size ? selected.size + ' selecionado' + (selected.size === 1 ? '' : 's') : '';
    const rows = shown.map(e => {
      const dias = patterns?.get(e.id);
      const cells = DIAS_SEMANA.map((d, i) => '<td class="pt-d' + (dias ? (dias[i] === '1' ? ' on' : ' off') : '') + '" aria-label="' + d + ': ' + (dias ? (dias[i] === '1' ? 'trabalha' : 'DSR') : 'sem padrão') + '">' + (dias ? (dias[i] === '1' ? 'T' : 'D') : '·') + '</td>').join('');
      return '<tr class="' + (selected.has(e.id) ? 'sel' : '') + '">' +
        (edit ? '<td class="ck"><input type="checkbox" data-ptsel="' + esc(e.id) + '"' + (selected.has(e.id) ? ' checked' : '') + ' aria-label="Selecionar ' + esc(e.name) + '"></td>' : '') +
        '<th scope="row"><button type="button" class="link" data-ptopen="' + esc(e.id) + '">' + esc(e.name) + '</button><small>' + esc([e.role, e.equipe, e.gestor && 'Gestor: ' + e.gestor].filter(Boolean).join(' · ')) + '</small></th>' +
        cells + '<td class="vig">' + (dias ? esc(descreverPadrao(dias)) : '<span class="hours-tag">Sem padrão</span>') + '</td></tr>';
    }).join('');
    $('#ptList').innerHTML = shown.length ? '<table class="hours-table pattern-table"><thead><tr>' + (edit ? '<th class="ck" scope="col"><span class="sr-only">Selecionar</span></th>' : '') +
      '<th scope="col">Funcionário</th>' + DIAS_SEMANA.map(d => '<th scope="col" class="pt-d">' + d + '</th>').join('') + '<th scope="col">Padrão</th></tr></thead><tbody>' + rows + '</tbody></table>'
      : '<div class="empty">' + (pool.length ? 'Ninguém encontrado com estes filtros.' : 'Nenhum funcionário ativo.') + '</div>';
  }

  function render() { renderNotice(); renderList(); update(); }

  function loadEmployee(id) { fillDays(state().patterns?.get(id) || PADRAO_SUGERIDO); }

  $('#ptList').addEventListener('change', ev => {
    const box = ev.target.closest('[data-ptsel]'); if (!box) return;
    if (box.checked) selected.add(box.dataset.ptsel); else selected.delete(box.dataset.ptsel);
    if (selected.size === 1) loadEmployee([...selected][0]);
    renderList(); update();
  });
  $('#ptList').addEventListener('click', ev => {
    const b = ev.target.closest('[data-ptopen]'); if (!b) return;
    if (canEditPattern(state().role)) { selected.clear(); selected.add(b.dataset.ptopen); }
    loadEmployee(b.dataset.ptopen);
    renderList(); update();
    $('#patternFormPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('#ptAll').addEventListener('change', () => {
    for (const e of shownEmps()) if ($('#ptAll').checked) selected.add(e.id); else selected.delete(e.id);
    renderList(); update();
  });
  $('#ptDays').addEventListener('change', update);
  $('#ptPreset').onclick = () => fillDays(PADRAO_SUGERIDO);

  async function run(action) {
    busy = true; update();
    try { await action(); } catch (error) { toast(explain(error)); } finally { busy = false; update(); }
  }

  $('#ptSave').onclick = () => {
    const dias = readDays(), ids = [...selected];
    if (validarPadrao(dias).erros.length || !ids.length || busy) return;
    if (ids.length > 1 && !confirm('Gravar o padrão ' + descreverPadrao(dias) + ' para ' + ids.length + ' funcionários?')) return;
    run(async () => {
      await saveSchedulePattern(ids, dias);
      await refresh();
      toast('Padrão ' + descreverPadrao(dias) + ' salvo para ' + (ids.length === 1 ? '1 funcionário' : ids.length + ' funcionários') + '.', true);
    });
  };
  $('#ptRemove').onclick = () => {
    const ids = [...selected].filter(id => state().patterns?.has(id));
    if (!ids.length || busy || !confirm('Remover o padrão de ' + (ids.length === 1 ? '1 funcionário' : ids.length + ' funcionários') + '? A escala já lançada não muda.')) return;
    run(async () => { await saveSchedulePattern(ids, null); await refresh(); toast('Padrão removido.', true); });
  };

  // Preenche os próximos ciclos: lê os lançamentos, projeta, confere e publica só os dias vazios.
  $('#ptApply').onclick = () => {
    if (busy) return;
    const targets = applyTargets(), list = cycles(), start = list[0].start, end = list.at(-1).end;
    if (!targets.length) return;
    run(async () => {
      $('#ptResult').innerHTML = '<p class="hours-msg">Conferindo a escala dos próximos ciclos…</p>';
      const from = new Date(start.getFullYear(), start.getMonth(), start.getDate() - PADRAO_REGRAS.historicoDias - 7);
      const rows = await journeys(dateKey(from), dateKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() + 7)));
      const rec = new Map();
      for (const r of rows) rec.set(r.funcionario_id + '|' + r.data, REC[r.situacao] || '');
      // Férias (026): o dia de férias entra como 'V' e nunca é preenchido nem sobrescrito.
      const registro = (id, key) => deFerias(id, key) ? 'V' : rec.get(id + '|' + key) || '';
      const policy = getDsrPolicy(), { patterns } = state();
      const projecao = projetarPadrao({ employees: targets, padroes: patterns, start, end, registro, policy });
      const out = prepararPublicacao(projecao, { registro, policy });
      const people = new Set(out.itens.map(x => x.funcionario_id)).size;
      const blocked = out.bloqueados.length ? '<p class="hours-msg erro">⛔ Ficaram de fora (' + out.bloqueados.length + '): ' +
        out.bloqueados.map(b => esc(b.funcionario.name) + ' — ' + esc(b.motivos[0])).join('; ') + '. Ajuste os lançamentos dessas pessoas e aplique de novo.</p>' : '';
      if (!out.itens.length) {
        $('#ptResult').innerHTML = '<p class="hours-msg ok">Nada a preencher: os dias de ' + br(start) + ' a ' + br(end) + ' já estão lançados.</p>' + blocked;
        return;
      }
      const adj = out.resumo.reduce((s, r) => ({ feriados: s.feriados + r.ajustes.feriados, domingos: s.domingos + r.ajustes.domingos, semanas: s.semanas + r.ajustes.semanas }), { feriados: 0, domingos: 0, semanas: 0 });
      if (!confirm('Preencher ' + out.itens.length + ' dia(s) de ' + people + ' funcionário(s), de ' + br(start) + ' a ' + br(end) + '?\n\n' +
        'Dias já lançados não mudam.' + (out.bloqueados.length ? '\n' + out.bloqueados.length + ' pessoa(s) ficam de fora por conflito com as regras.' : ''))) {
        $('#ptResult').innerHTML = blocked; return;
      }
      const total = { inseridos: 0, alterados: 0, mantidos: 0 }, chunks = chunkByEmployee(out.itens);
      for (let i = 0; i < chunks.length; i++) {
        $('#ptResult').innerHTML = '<p class="hours-msg">Publicando lote ' + (i + 1) + ' de ' + chunks.length + '…</p>';
        const r = await saveScheduleBatch(chunks[i], false);
        for (const k of Object.keys(total)) total[k] += Number(r?.[k] || 0);
      }
      await refresh();
      const notes = [adj.feriados && adj.feriados + ' feriado(s) como feriado não trabalhado', adj.domingos && adj.domingos + ' domingo(s) de folga pela regra de domingos',
        adj.semanas && adj.semanas + ' folga(s) a mais para manter 2 DSR na semana'].filter(Boolean);
      $('#ptResult').innerHTML = '<p class="hours-msg ok">✓ ' + total.inseridos + ' dia(s) preenchido(s) para ' + people + ' funcionário(s), de ' + br(start) + ' a ' + br(end) + '.' +
        (notes.length ? ' Ajustes automáticos: ' + esc(notes.join('; ')) + '.' : '') + '</p>' + blocked +
        (out.avisos.length ? '<p class="hours-msg aviso">⚠ ' + out.avisos.length + ' aviso(s), sem bloquear: ' + esc([...new Set(out.avisos.map(a => a.texto))].slice(0, 3).join('; ')) + '.</p>' : '');
      toast('Padrão aplicado: ' + total.inseridos + ' dia(s) preenchido(s).', true);
    });
  };

  $('#ptRule').textContent = 'Marque de ' + PADRAO_REGRAS.minDiasTrabalho + ' a ' + PADRAO_REGRAS.maxDiasTrabalho + ' dias: a escala 5×2 exige ' + PADRAO_REGRAS.dsrPorSemana +
    ' DSR por semana. Ao aplicar, feriado vira feriado não trabalhado, mulher não trabalha 2 domingos seguidos e homem folga um domingo a cada 4 (comércio: 3).';
  $('#ptApply').textContent = 'Aplicar nos próximos ' + PADRAO_REGRAS.ciclosAFrente + ' ciclos';
  fillDays(PADRAO_SUGERIDO);
  return { show: render, refreshData: render };
}
