// Filtros de funcionários das telas Jornada, Padrão, Dias fixos e Gerar escala: nome (ou matrícula), função, setor e gestor.
// A Gerar escala usa também a cidade (município do cadastro).
// O setor é o da planilha de ativos (centro de custo). Valor '' = todos; SEM = sem função / setor / gestor.
// Os filtros se ajustam entre si: cada lista mostra só as opções que existem com os outros filtros
// escolhidos, com a quantidade de pessoas. Um filtro pode ter um valor (lista simples) ou vários (array:
// marca 1 ou mais; vazio = todos).
export const SEM = '__none__';

const plain = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Campos de lista: chave do filtro, valor no funcionário, rótulo de "sem".
const nomeDe = e => e.name ?? e.nome ?? '';
export const CAMPOS = Object.freeze([
  { key: 'employee', get: e => e.id, label: (v, e) => e ? nomeDe(e) : v, none: '' },
  { key: 'role', get: e => e.role ?? e.cargo, none: 'Sem função' },
  { key: 'sector', get: e => e.equipe, none: 'Sem setor' },
  { key: 'city', get: e => e.municipio, none: 'Sem município' },
  { key: 'manager', get: e => e.gestor, none: 'Sem gestor' }
]);
const one = (value, w) => w === SEM ? !value : value === w;
const matches = (value, wanted) => Array.isArray(wanted) ? !wanted.length || wanted.some(w => one(value, w)) : !wanted || one(value, wanted);
const byName = (e, name) => { const q = plain(String(name || '').trim()); return !q || [e.name ?? e.nome, e.matricula].some(v => plain(v).includes(q)); };

// except: ignora um dos filtros de lista (usado para montar as opções dele).
export function filtrarFuncionarios(list, filtros = {}, except = null) {
  return list.filter(e => byName(e, filtros.name) && CAMPOS.every(c => c.key === except || matches(c.get(e), filtros[c.key])));
}

// Opções de um campo considerando os demais filtros: [{valor, n, label}] em ordem (números em ordem numérica),
// mais quantos não têm o campo. A escolha atual continua na lista, mesmo sem ninguém.
export function opcoesCampo(list, filtros, key) {
  const campo = CAMPOS.find(c => c.key === key), base = filtrarFuncionarios(list, filtros, key), counts = new Map(), quem = new Map();
  let vazios = 0;
  for (const e of base) { const v = campo.get(e); if (v) { counts.set(v, (counts.get(v) || 0) + 1); quem.set(v, e); } else vazios++; }
  const atual = filtros[key], escolhidos = Array.isArray(atual) ? atual : atual ? [atual] : [];
  for (const v of escolhidos) if (v !== SEM && !counts.has(v)) { counts.set(v, 0); quem.set(v, list.find(e => campo.get(e) === v)); }
  const label = v => campo.label ? campo.label(v, quem.get(v)) : v;
  const valores = [...counts].map(([valor, n]) => ({ valor, n, label: String(label(valor)) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { numeric: true }));
  return { valores, vazios, total: base.length, semAtual: escolhidos.includes(SEM) };
}

/**
 * Liga os campos de filtro de uma tela. ids: { name, role, sector, manager } (seletores CSS; name é opcional).
 * fill(pool) refaz as opções a partir dos funcionários e dos outros filtros; apply(list) filtra.
 */
export function createEmployeeFilters(ids, onChange) {
  const $ = s => document.querySelector(s);
  const read = () => Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, $(id).value]));
  function fill(pool) {
    const filtros = read();
    for (const campo of CAMPOS.filter(c => ids[c.key])) {
      const select = $(ids[campo.key]), { valores, vazios, total, semAtual } = opcoesCampo(pool, filtros, campo.key);
      select.innerHTML = '<option value="">Todos (' + total + ')</option>' +
        valores.map(o => '<option value="' + esc(o.valor) + '">' + esc(o.valor) + ' (' + o.n + ')</option>').join('') +
        (vazios || semAtual ? '<option value="' + SEM + '">' + campo.none + ' (' + vazios + ')</option>' : '');
      select.value = filtros[campo.key];
      if (select.value !== filtros[campo.key]) select.value = '';
    }
  }
  if (ids.name) $(ids.name).addEventListener('input', onChange);
  for (const campo of CAMPOS.filter(c => ids[c.key])) $(ids[campo.key]).addEventListener('change', onChange);
  return { fill, read, apply: list => filtrarFuncionarios(list, read()) };
}

/**
 * Filtros de marcar 1 ou mais (Gerar escala). ids: { employee, role, sector, manager } com o seletor de um
 * <div> vazio para cada filtro; chips: seletor onde aparecem as escolhas ativas (com × para tirar).
 * Cada filtro abre uma lista com busca pelo nome (sempre visível), quantidade por opção, "Marcar todos" (ou
 * "Marcar exibidos", com busca) e "Limpar".
 */
const TITULOS = { employee: 'Funcionário', role: 'Função', sector: 'Setor / equipe', city: 'Cidade', manager: 'Gestor' };
export function createMultiFilters(ids, onChange, { chips } = {}) {
  const $ = s => document.querySelector(s), campos = CAMPOS.filter(c => ids[c.key]);
  const sel = Object.fromEntries(campos.map(c => [c.key, new Set()])), busca = {}, nomes = new Map();
  let pool = [], aberto = null;
  const read = () => Object.fromEntries(campos.map(c => [c.key, [...sel[c.key]]]));
  const nomeOpcao = (key, v) => v === SEM ? CAMPOS.find(c => c.key === key).none : key === 'employee' ? nomes.get(v) || v : v;
  const root = key => $(ids[key]);

  for (const c of campos) {
    const el = root(c.key);
    el.classList.add('ms');
    el.innerHTML = '<button type="button" class="ms-trigger" aria-haspopup="true" aria-expanded="false"><span class="ms-value"></span><span class="ms-badge" hidden></span><span class="ms-caret" aria-hidden="true"></span></button>'
      + '<div class="ms-panel" hidden><input type="search" class="ms-search" placeholder="Buscar ' + TITULOS[c.key].toLowerCase() + '…" autocomplete="off" aria-label="Buscar ' + TITULOS[c.key].toLowerCase() + '">'
      + '<div class="ms-tools"><button type="button" data-ms="all">Marcar todos</button><button type="button" data-ms="none">Limpar</button></div>'
      + '<div class="ms-list" role="group" aria-label="' + TITULOS[c.key] + '"></div></div>';
    el.querySelector('.ms-trigger').addEventListener('click', () => toggle(aberto === c.key ? null : c.key));
    el.querySelector('.ms-search').addEventListener('input', ev => { busca[c.key] = ev.target.value; drawList(c.key); });
    el.querySelector('.ms-list').addEventListener('change', ev => {
      const v = ev.target.value; if (!ev.target.matches('input[type=checkbox]')) return;
      if (ev.target.checked) sel[c.key].add(v); else sel[c.key].delete(v);
      changed(c.key, v);
    });
    el.querySelector('.ms-tools').addEventListener('click', ev => {
      const b = ev.target.closest('[data-ms]'); if (!b) return;
      if (b.dataset.ms === 'none') sel[c.key].clear();
      else for (const x of el.querySelectorAll('.ms-list input[type=checkbox]')) sel[c.key].add(x.value);
      changed(c.key);
    });
    el.addEventListener('keydown', ev => { if (ev.key === 'Escape' && aberto) { ev.stopPropagation(); toggle(null); el.querySelector('.ms-trigger').focus(); } });
  }
  document.addEventListener('click', ev => { if (aberto && !root(aberto).contains(ev.target)) toggle(null); });
  if (chips) $(chips).addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.clearAll != null) for (const c of campos) sel[c.key].clear();
    else sel[b.dataset.key]?.delete(b.dataset.value);
    changed();
  });

  function toggle(key) {
    if (aberto) { const el = root(aberto); el.querySelector('.ms-panel').hidden = true; el.querySelector('.ms-trigger').setAttribute('aria-expanded', 'false'); el.classList.remove('open'); }
    aberto = key;
    if (!key) return;
    const el = root(key);
    el.querySelector('.ms-panel').hidden = false; el.querySelector('.ms-trigger').setAttribute('aria-expanded', 'true'); el.classList.add('open');
    drawList(key);
    const search = el.querySelector('.ms-search');
    search.focus();
  }
  function changed(key, value) {
    onChange(read());
    if (key && aberto === key && value != null) root(key).querySelector('.ms-list input[value="' + CSS.escape(value) + '"]')?.focus();
  }
  function drawList(key) {
    const el = root(key), list = el.querySelector('.ms-list'), top = list.scrollTop, filtros = read(), campo = CAMPOS.find(c => c.key === key);
    const { valores, vazios } = opcoesCampo(pool, filtros, key);
    const opcoes = [...valores];
    if (campo.none && (vazios || sel[key].has(SEM))) opcoes.push({ valor: SEM, n: vazios, label: campo.none, none: true });
    const q = plain(busca[key] || '').trim(), search = el.querySelector('.ms-search');
    el.querySelector('[data-ms="all"]').textContent = q ? 'Marcar exibidos' : 'Marcar todos';
    const vis = q ? opcoes.filter(o => plain(o.label + ' ' + (pool.find(e => e.id === o.valor)?.matricula || '')).includes(q)) : opcoes;
    list.innerHTML = vis.length ? vis.map(o => {
      const on = sel[key].has(o.valor), mat = key === 'employee' ? pool.find(e => e.id === o.valor) : null;
      const sub = mat ? [mat.matricula, mat.role ?? mat.cargo, mat.equipe].filter(Boolean).join(' · ') : '';
      return '<label class="ms-opt' + (on ? ' on' : '') + (o.none ? ' none' : '') + (o.n ? '' : ' zero') + '"><input type="checkbox" value="' + esc(o.valor) + '"' + (on ? ' checked' : '') + '>'
        + '<span class="ms-text"><span>' + esc(o.label) + '</span>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>'
        + (key === 'employee' ? '' : '<span class="ms-n">' + o.n + '</span>') + '</label>';
    }).join('') : '<p class="ms-empty">Nada encontrado.</p>';
    list.scrollTop = top;
  }
  function drawTrigger(key) {
    const el = root(key), s = [...sel[key]], value = el.querySelector('.ms-value'), badge = el.querySelector('.ms-badge');
    value.textContent = !s.length ? 'Todos' : s.length === 1 ? nomeOpcao(key, s[0]) : s.length + ' marcados';
    const trigger = el.querySelector('.ms-trigger');
    trigger.title = s.map(v => nomeOpcao(key, v)).join(', ');
    trigger.setAttribute('aria-label', TITULOS[key] + ': ' + value.textContent);
    el.classList.toggle('active', s.length > 0);
    badge.hidden = s.length < 2; badge.textContent = s.length;
  }
  function drawChips() {
    if (!chips) return;
    const items = campos.flatMap(c => [...sel[c.key]].map(v => '<button type="button" class="ms-chip" data-key="' + c.key + '" data-value="' + esc(v) + '" title="Tirar este filtro"><b>' + TITULOS[c.key] + ':</b> ' + esc(nomeOpcao(c.key, v)) + ' <span aria-hidden="true">×</span></button>'));
    $(chips).innerHTML = items.length ? items.join('') + (items.length > 1 ? '<button type="button" class="ms-chip ms-clear" data-clear-all>Limpar filtros</button>' : '') : '';
    $(chips).hidden = !items.length;
  }
  function fill(list) {
    pool = list;
    for (const e of list) nomes.set(e.id, nomeDe(e));
    for (const c of campos) drawTrigger(c.key);
    if (aberto) drawList(aberto);
    drawChips();
  }
  // clear(): tira todas as marcações (botão Limpar filtros).
  const clear = () => { for (const c of campos) sel[c.key].clear(); changed(); };
  return { fill, read, clear, apply: list => filtrarFuncionarios(list, read()), labelOf: nomeOpcao, active: () => campos.some(c => sel[c.key].size > 0) };
}

/**
 * Telas Jornada e Padrão: busca pelo nome (ou matrícula) num campo de texto e filtros de marcar 1 ou mais
 * (função, setor, gestor...). ids: { name, role, sector, manager } — name é um <input>, os demais são <div> vazios.
 * A busca também restringe as opções das listas. fill(pool) e apply(list) como em createEmployeeFilters.
 */
export function createNameMultiFilters(ids, onChange) {
  const { name, ...lists } = ids, $ = s => document.querySelector(s);
  const typed = () => name ? $(name).value : '';
  const multi = createMultiFilters(lists, () => onChange());
  if (name) $(name).addEventListener('input', () => onChange());
  const read = () => ({ ...multi.read(), name: typed() });
  return {
    read, clear: multi.clear, active: () => multi.active() || Boolean(typed().trim()),
    fill: pool => multi.fill(filtrarFuncionarios(pool, { name: typed() })),
    apply: list => filtrarFuncionarios(list, read())
  };
}
