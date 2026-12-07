// Filtros de funcionários das telas Jornada e Padrão: nome (ou matrícula), função, setor e gestor.
// O setor é o da planilha de ativos (centro de custo). Valor '' = todos; SEM = sem função / setor / gestor.
// Os filtros se ajustam entre si: cada lista mostra só as opções que existem com os outros filtros
// escolhidos, com a quantidade de pessoas.
export const SEM = '__none__';

const plain = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Campos de lista: chave do filtro, valor no funcionário, rótulo de "sem".
export const CAMPOS = Object.freeze([
  { key: 'role', get: e => e.role ?? e.cargo, none: 'Sem função' },
  { key: 'sector', get: e => e.equipe, none: 'Sem setor' },
  { key: 'manager', get: e => e.gestor, none: 'Sem gestor' }
]);
const matches = (value, wanted) => !wanted || (wanted === SEM ? !value : value === wanted);
const byName = (e, name) => { const q = plain(String(name || '').trim()); return !q || [e.name ?? e.nome, e.matricula].some(v => plain(v).includes(q)); };

// except: ignora um dos filtros de lista (usado para montar as opções dele).
export function filtrarFuncionarios(list, filtros = {}, except = null) {
  return list.filter(e => byName(e, filtros.name) && CAMPOS.every(c => c.key === except || matches(c.get(e), filtros[c.key])));
}

// Opções de um campo considerando os demais filtros: [{valor, n}] em ordem (números em ordem numérica),
// mais quantos não têm o campo. A escolha atual continua na lista, mesmo sem ninguém.
export function opcoesCampo(list, filtros, key) {
  const campo = CAMPOS.find(c => c.key === key), base = filtrarFuncionarios(list, filtros, key), counts = new Map();
  let vazios = 0;
  for (const e of base) { const v = campo.get(e); if (v) counts.set(v, (counts.get(v) || 0) + 1); else vazios++; }
  const atual = filtros[key];
  if (atual && atual !== SEM && !counts.has(atual)) counts.set(atual, 0);
  const valores = [...counts].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'pt-BR', { numeric: true })).map(([valor, n]) => ({ valor, n }));
  return { valores, vazios, total: base.length, semAtual: atual === SEM };
}

/**
 * Liga os campos de filtro de uma tela. ids: { name, role, sector, manager } (seletores CSS).
 * fill(pool) refaz as opções a partir dos funcionários e dos outros filtros; apply(list) filtra.
 */
export function createEmployeeFilters(ids, onChange) {
  const $ = s => document.querySelector(s);
  const read = () => Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, $(id).value]));
  function fill(pool) {
    const filtros = read();
    for (const campo of CAMPOS) {
      const select = $(ids[campo.key]), { valores, vazios, total, semAtual } = opcoesCampo(pool, filtros, campo.key);
      select.innerHTML = '<option value="">Todos (' + total + ')</option>' +
        valores.map(o => '<option value="' + esc(o.valor) + '">' + esc(o.valor) + ' (' + o.n + ')</option>').join('') +
        (vazios || semAtual ? '<option value="' + SEM + '">' + campo.none + ' (' + vazios + ')</option>' : '');
      select.value = filtros[campo.key];
      if (select.value !== filtros[campo.key]) select.value = '';
    }
  }
  $(ids.name).addEventListener('input', onChange);
  for (const campo of CAMPOS) $(ids[campo.key]).addEventListener('change', onChange);
  return { fill, read, apply: list => filtrarFuncionarios(list, read()) };
}
