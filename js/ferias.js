// Férias (migração 026): período em que o funcionário não pode ter Trabalho (T) nem DSR (D) lançados.
// Cada férias tem a data de início e a data da volta ao trabalho: os dias de férias vão do início até a
// véspera da volta. Padrão de 30 dias e mínimo de 20. Na escala, o dia de férias aparece como F, com cor própria.
// DSR: os dias de férias não contam. No ciclo em que há férias, a contagem recomeça na volta:
// o mínimo é ⌈(dias da volta até o fim do ciclo) × 2 ÷ 7⌉.
// Este módulo guarda as férias carregadas (registro único da página) para que todas as telas e a
// publicação em lote (data.js) saibam quem está de férias em cada dia.

export const FERIAS_MIN_DIAS = 20;
export const FERIAS_PADRAO_DIAS = 30;
const pad = n => String(n).padStart(2, '0');
const keyOf = d => typeof d === 'string' ? d.slice(0, 10) : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const brKey = k => k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4);
const addKey = (k, n) => { const d = fromKey(k); return keyOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };

/** Dias de férias entre o início e a volta (a volta já é dia de trabalho). */
export const diasDeFerias = (inicio, retorno) => inicio && retorno ? Math.round((fromKey(retorno) - fromKey(inicio)) / 86400000) : 0;
/** Último dia de férias (véspera da volta). */
export const ultimoDia = retorno => addKey(retorno, -1);
/** Data mínima da volta para um início (início + 20 dias). */
export const voltaMinima = inicio => addKey(inicio, FERIAS_MIN_DIAS);
/** Volta sugerida para um início (férias padrão de 30 dias). */
export const voltaPadrao = inicio => addKey(inicio, FERIAS_PADRAO_DIAS);

/**
 * Mínimo de DSR de um ciclo com férias. diasDeFeriasNoCiclo: um booleano por dia do ciclo, em ordem
 * (true = de férias). Sem férias, vale o alvo normal. Com férias, só contam os dias depois da volta:
 * ⌈(dias da volta até o fim do ciclo) × 2 ÷ 7⌉. Ex.: volta no dia 06/01, ciclo até 15/01 → 10 dias → 3 DSR.
 */
export function dsrDepoisDasFerias(alvo, diasDeFeriasNoCiclo) {
  const ultimo = diasDeFeriasNoCiclo.lastIndexOf(true);
  if (!alvo || ultimo < 0) return alvo;
  return Math.ceil((diasDeFeriasNoCiclo.length - 1 - ultimo) * 2 / 7);
}

/** Índice por funcionário: Map(id → [{id, inicio, retorno}]) em ordem de início. */
export function indexarFerias(rows = []) {
  const map = new Map();
  for (const r of rows) {
    if (!r?.funcionario_id || !r.inicio || !r.retorno) continue;
    (map.get(r.funcionario_id) || map.set(r.funcionario_id, []).get(r.funcionario_id))
      .push({ id: r.id, funcionario_id: r.funcionario_id, inicio: keyOf(r.inicio), retorno: keyOf(r.retorno) });
  }
  for (const list of map.values()) list.sort((a, b) => a.inicio.localeCompare(b.inicio));
  return map;
}

/** Férias do funcionário que cobrem o dia (Date ou 'AAAA-MM-DD'), ou null. */
export function feriasNoDia(index, id, dia) {
  const k = keyOf(dia);
  return index?.get(id)?.find(f => k >= f.inicio && k < f.retorno) || null;
}

/**
 * Confere um período antes de gravar: datas preenchidas, volta depois do início, no mínimo 20 dias e sem
 * cruzar outras férias do mesmo funcionário (ignorando `ignorarId`, ao editar). Retorna a lista de erros.
 */
export function validarFerias(inicio, retorno, existentes = [], ignorarId = null) {
  if (!inicio || !retorno) return ['Informe a data de início e a data da volta.'];
  const dias = diasDeFerias(inicio, retorno);
  const erros = [];
  if (dias <= 0) erros.push('A volta precisa ser depois do início.');
  else if (dias < FERIAS_MIN_DIAS) erros.push(`Férias de ${dias} dia${dias === 1 ? '' : 's'}: o mínimo é ${FERIAS_MIN_DIAS} dias (volta a partir de ${brKey(voltaMinima(inicio))}).`);
  const cruza = existentes.find(f => f.id !== ignorarId && inicio < f.retorno && f.inicio < retorno);
  if (cruza) erros.push(`Já existem férias de ${brKey(cruza.inicio)} a ${brKey(ultimoDia(cruza.retorno))} (volta ${brKey(cruza.retorno)}) neste período.`);
  return erros;
}

export const descreverFerias = f => `Férias de ${brKey(f.inicio)} a ${brKey(ultimoDia(f.retorno))} · volta ${brKey(f.retorno)} (${diasDeFerias(f.inicio, f.retorno)} dias)`;

// Registro da página: carregado em app.js e lido pelas telas e pela publicação em lote.
let registro = new Map();
export const definirFerias = rows => { registro = indexarFerias(rows); return registro; };
export const feriasCarregadas = () => registro;
export const deFerias = (id, dia) => Boolean(feriasNoDia(registro, id, dia));

/**
 * Tira da publicação em lote os dias de férias com Trabalho ou DSR (o banco recusaria o lote inteiro).
 * Apagar (situação vazia) continua permitido. Retorna { itens, ignorados }.
 */
export function semDiasDeFerias(items, index = registro) {
  const itens = [], ignorados = [];
  for (const item of items) {
    const bloqueia = item.situacao === 'trabalho' || item.situacao === 'folga';
    (bloqueia && feriasNoDia(index, item.funcionario_id, item.data) ? ignorados : itens).push(item);
  }
  return { itens, ignorados };
}
