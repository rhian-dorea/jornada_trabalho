// Jornada de horário: regras de cálculo e validação centralizadas (módulo puro, sem DOM).
// Todos os valores são minutos inteiros: durações (jornada, almoço) e horários do dia (00:00 = 0, 23:59 = 1439).
// O banco (migração 021, public.horario_jornada_erro) repete as mesmas regras de bloqueio.

export const JORNADA_REGRAS = Object.freeze({
  // Padrão da nova escala 5×2 (a partir de 14/12/2026): 8h24 por dia = 42h por semana.
  padrao: Object.freeze({ carga: 8 * 60 + 24, almoco: 2 * 60, entrada: 8 * 60, inicioAlmoco: 12 * 60 }),
  // Acima deste valor o salvamento é permitido, com aviso.
  limite5x2: 8 * 60 + 24,
  // Bloqueio: 8h normais + 2h extras por dia (CLT, art. 59).
  cargaMaxima: 10 * 60,
  // CLT, art. 71: jornada acima de 6h exige 1h de intervalo; acima de 4h, 15 min.
  intervaloMinimo: Object.freeze([
    Object.freeze({ acimaDe: 6 * 60, minimo: 60, artigo: 'CLT, art. 71' }),
    Object.freeze({ acimaDe: 4 * 60, minimo: 15, artigo: 'CLT, art. 71, § 1º' })
  ]),
  // Intervalo acima de 2h depende de acordo escrito ou convenção coletiva (aviso).
  intervaloMaximoSemAcordo: 2 * 60,
  minutosNoDia: 24 * 60
});

export const AVISO_LIMITE_5X2 = 'Atenção! A jornada informada ultrapassa o limite diário padrão de 8h24min da nova escala 5x2. Verifique a conformidade da jornada.';

const pad = n => String(n).padStart(2, '0');

// "08:24" → 504. Aceita H:mm ou HH:mm; devolve null quando o texto não é um horário válido.
export function parseHHMM(value) {
  const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(value ?? ''));
  if (!match || Number(match[2]) > 59) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

// 504 → "08:24". Totais acima de 24h continuam em horas (1500 → "25:00").
export function formatHHMM(minutes) {
  if (!Number.isInteger(minutes) || minutes < 0) return '';
  return pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60);
}

// Duração legível para mensagens: 504 → "8h24min", 120 → "2h", 15 → "15min".
export function formatDuracao(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return (h ? h + 'h' : '') + (m || !h ? pad(m) + 'min' : '');
}

export const horarioPadrao = (regras = JORNADA_REGRAS) => ({ ...regras.padrao });

// Término do almoço = início + intervalo; saída = entrada + jornada + intervalo (o almoço não conta como trabalho).
export function calcularHorario({ carga, almoco, entrada, inicioAlmoco }) {
  const valid = [carga, almoco, entrada].every(Number.isInteger);
  return {
    fimAlmoco: valid && almoco > 0 && Number.isInteger(inicioAlmoco) ? inicioAlmoco + almoco : null,
    saida: valid ? entrada + carga + almoco : null
  };
}

// Erros impedem salvar; avisos permitem salvar e precisam ser exibidos.
export function validarHorario(horario, regras = JORNADA_REGRAS) {
  const { carga, almoco, entrada, inicioAlmoco } = horario || {};
  const erros = [], avisos = [];
  if (!Number.isInteger(carga)) erros.push('Informe a jornada diária no formato HH:mm.');
  if (!Number.isInteger(almoco)) erros.push('Informe a duração do almoço no formato HH:mm.');
  if (!Number.isInteger(entrada)) erros.push('Informe o horário de entrada no formato HH:mm.');
  if (Number.isInteger(almoco) && almoco > 0 && !Number.isInteger(inicioAlmoco)) erros.push('Informe o horário de início do almoço no formato HH:mm.');
  if (erros.length) return { erros, avisos, ...calcularHorario(horario || {}) };

  if (carga <= 0) erros.push('A jornada diária deve ser maior que 00:00.');
  else if (carga > regras.cargaMaxima) erros.push('A jornada diária não pode passar de ' + formatHHMM(regras.cargaMaxima) + ' (CLT, art. 59).');
  if (almoco < 0) erros.push('A duração do almoço não pode ser negativa.');
  if (entrada < 0 || entrada >= regras.minutosNoDia) erros.push('Horário de entrada inválido.');
  if (almoco > 0 && (inicioAlmoco < 0 || inicioAlmoco >= regras.minutosNoDia)) erros.push('Horário de início do almoço inválido.');
  if (erros.length) return { erros, avisos, ...calcularHorario(horario) };

  const { fimAlmoco, saida } = calcularHorario(horario);
  if (almoco > 0) {
    if (inicioAlmoco <= entrada) erros.push('O almoço deve começar depois da entrada (' + formatHHMM(entrada) + ').');
    else if (inicioAlmoco >= entrada + carga) erros.push('O almoço deve começar antes de completar a jornada: com entrada às ' + formatHHMM(entrada) + ' e jornada de ' + formatHHMM(carga) + ', o início do almoço deve ser antes de ' + formatHHMM(entrada + carga) + '.');
  }
  if (saida >= regras.minutosNoDia) erros.push('A saída passaria da meia-noite (' + formatHHMM(saida) + '). Antecipe a entrada ou reduza a jornada ou o almoço.');
  const minimo = regras.intervaloMinimo.find(r => carga > r.acimaDe);
  if (minimo && almoco < minimo.minimo) erros.push('Jornada acima de ' + formatDuracao(minimo.acimaDe) + ' exige intervalo de pelo menos ' + formatDuracao(minimo.minimo) + ' (' + minimo.artigo + ').');

  if (carga > regras.limite5x2) avisos.push(AVISO_LIMITE_5X2);
  if (almoco > regras.intervaloMaximoSemAcordo) avisos.push('Intervalo acima de ' + formatDuracao(regras.intervaloMaximoSemAcordo) + ' só vale com acordo escrito ou convenção coletiva (CLT, art. 71).');
  return { erros, avisos, fimAlmoco, saida };
}

// Linhas de public.horarios_jornada → Map(funcionario_id → vigências em ordem crescente de data).
export function indexarHorarios(rows) {
  const index = new Map();
  for (const row of rows || []) {
    const item = { id: row.id, vigenteDesde: row.vigente_desde, carga: row.carga_min, almoco: row.almoco_min,
      entrada: row.entrada_min, inicioAlmoco: row.inicio_almoco_min ?? null, atualizadoEm: row.atualizado_em ?? null };
    if (!index.has(row.funcionario_id)) index.set(row.funcionario_id, []);
    index.get(row.funcionario_id).push(item);
  }
  for (const list of index.values()) list.sort((a, b) => a.vigenteDesde.localeCompare(b.vigenteDesde));
  return index;
}

// Jornada vigente na data (AAAA-MM-DD): a última vigência que começou até a data; sem vigência, o padrão.
// Uma nova vigência só vale da sua data em diante, então os dias anteriores mantêm a jornada da época.
export function horarioEm(index, funcionarioId, dataKey, regras = JORNADA_REGRAS) {
  let atual = null;
  for (const item of index?.get(funcionarioId) || []) {
    if (item.vigenteDesde <= dataKey) atual = item; else break;
  }
  return atual ? { ...atual, padrao: false } : { ...horarioPadrao(regras), vigenteDesde: null, padrao: true };
}

// Jornada atual: a última cadastrada no banco (a de vigência mais recente), sem as anteriores; sem cadastro, o padrão.
// Usada no Resumo do período e nas extrações, que mostram só o horário que vale agora.
export function horarioAtual(index, funcionarioId, regras = JORNADA_REGRAS) {
  const lista = index?.get(funcionarioId) || [];
  return lista.length ? { ...lista[lista.length - 1], padrao: false } : { ...horarioPadrao(regras), vigenteDesde: null, padrao: true };
}

// Jornadas que valem entre duas datas (AAAA-MM-DD): a vigente no início e as que começam depois, até o fim.
export function vigenciasNoPeriodo(index, funcionarioId, inicioKey, fimKey, regras = JORNADA_REGRAS) {
  const lista = [horarioEm(index, funcionarioId, inicioKey, regras)];
  for (const item of index?.get(funcionarioId) || []) {
    if (item.vigenteDesde > inicioKey && item.vigenteDesde <= fimKey) lista.push({ ...item, padrao: false });
  }
  return lista;
}

const dataBR = k => k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4);
// Colunas de jornada em texto (extrações e telas). Quando a jornada muda no período, mostra "08:00 → 08:24".
export function colunasJornada(vigencias) {
  const juntar = valores => valores.filter((v, i) => i === 0 || v !== valores[i - 1]).join(' → ');
  const campo = f => juntar(vigencias.map(f));
  const temAlmoco = h => h.almoco > 0 && Number.isInteger(h.inicioAlmoco);
  return {
    jornada: campo(h => formatHHMM(h.carga)),
    almoco: campo(h => formatHHMM(h.almoco)),
    entrada: campo(h => formatHHMM(h.entrada)),
    inicioAlmoco: campo(h => temAlmoco(h) ? formatHHMM(h.inicioAlmoco) : '—'),
    fimAlmoco: campo(h => temAlmoco(h) ? formatHHMM(h.inicioAlmoco + h.almoco) : '—'),
    saida: campo(h => formatHHMM(h.entrada + h.carga + h.almoco)),
    vigencia: campo(h => h.padrao ? 'Padrão' : 'desde ' + dataBR(h.vigenteDesde))
  };
}
