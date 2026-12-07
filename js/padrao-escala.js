// Padrão de escala por funcionário (migração 023): dias da semana em que a pessoa trabalha.
// Módulo puro (sem banco nem DOM): valida o padrão e o projeta nos ciclos seguintes,
// preenchendo só os dias sem lançamento e respeitando as regras da escala.
import { buildPeriodDays, validateSchedule, isWork, dateKey, SITUACAO } from './scheduler.js?v=dsr-ciclo';
import { CHANGE_DATE, cycleFor, cycleDsrTarget, getDsrPolicy } from './schedule-policy.js?v=analise-ciclo';
import { holidayFor } from './holidays.js?v=20261205-1';

// Índice 0 = segunda ... 6 = domingo (mesma convenção do gerador).
export const DIAS_SEMANA = Object.freeze(['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']);
export const PADRAO_REGRAS = Object.freeze({
  ciclosAFrente: 3,      // ciclos preenchidos depois do atual
  minDiasTrabalho: 1,
  maxDiasTrabalho: 5,    // escala 5×2: 2 DSR por semana
  dsrPorSemana: 2,
  historicoDias: 35      // dias anteriores lidos para sequências de trabalho e domingos
});
export const PADRAO_SUGERIDO = '1111100';
export const CICLOS_MAX = 12;            // dias fixos: até 12 ciclos para frente
export const RODIZIO_MAX_SEMANAS = 6;    // ciclo inteiro: rodízio de 1 a 6 semanas

// Aceita '1111100', [1,1,1,1,1,0,0] ou [true, ...]. Retorna a string de 7 dígitos ou null.
export function normalizarDias(value) {
  if (typeof value === 'string') return /^[01]{7}$/.test(value) ? value : null;
  if (Array.isArray(value) && value.length === 7) return value.map(v => v === true || v === 1 || v === '1' ? '1' : '0').join('');
  return null;
}

export const diasTrabalho = dias => (normalizarDias(dias) || '').split('').filter(c => c === '1').length;

export function validarPadrao(dias, regras = PADRAO_REGRAS) {
  const valor = normalizarDias(dias), erros = [];
  if (!valor) return { erros: ['Marque os dias de trabalho da semana.'] };
  const n = diasTrabalho(valor);
  if (n < regras.minDiasTrabalho) erros.push('Marque ao menos ' + regras.minDiasTrabalho + ' dia de trabalho.');
  if (n > regras.maxDiasTrabalho) erros.push('No máximo ' + regras.maxDiasTrabalho + ' dias de trabalho por semana: a escala 5×2 exige ' + regras.dsrPorSemana + ' DSR em cada semana.');
  return { erros };
}

// '1111100' → 'Seg–Sex'; '1010100' → 'Seg, Qua, Sex'; '0111110' → 'Ter–Sáb'.
export function descreverPadrao(dias) {
  const valor = normalizarDias(dias);
  if (!valor) return '';
  const idx = [...valor].map((c, i) => c === '1' ? i : -1).filter(i => i >= 0);
  if (!idx.length) return 'Nenhum dia';
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  if (contiguous && idx.length > 2) return DIAS_SEMANA[idx[0]] + '–' + DIAS_SEMANA[idx.at(-1)];
  return idx.map(i => DIAS_SEMANA[i]).join(', ');
}

// Os N ciclos seguintes ao ciclo que contém "hoje".
export function ciclosFuturos(hoje, quantidade = PADRAO_REGRAS.ciclosAFrente, startDay = getDsrPolicy().cycleStartDay) {
  const atual = cycleFor(hoje, startDay), out = [];
  for (let i = 1; i <= quantidade; i++) out.push(cycleFor(new Date(atual.start.getFullYear(), atual.start.getMonth() + i, startDay), startDay));
  return out;
}

/*
 * Ciclo inteiro (dias fixos): rodízio de semanas. { semanas: ['1111100', '0111110', ...], inicio: 'AAAA-MM-DD' }.
 * inicio é a segunda-feira da semana 1. Depois da última semana volta para a 1, sem parar, nos meses seguintes:
 * assim cada dia mantém o dia da semana (2 DSR por semana e domingos continuam certos).
 */
const DIA_MS = 86400000;
const keyToDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const segundaDe = date => new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7);
export function normalizarRodizio(r) {
  if (!r || !Array.isArray(r.semanas) || !r.semanas.length || r.semanas.length > RODIZIO_MAX_SEMANAS) return null;
  const semanas = r.semanas.map(normalizarDias);
  if (semanas.some(s => !s) || !/^\d{4}-\d{2}-\d{2}$/.test(r.inicio || '') || keyToDate(r.inicio).getDay() !== 1) return null;
  return { semanas, inicio: r.inicio };
}
// Semana do rodízio (0 = semana 1) de uma data.
export function semanaDoRodizio(rodizio, date) {
  const n = rodizio.semanas.length, w = Math.round((segundaDe(date) - keyToDate(rodizio.inicio)) / (7 * DIA_MS));
  return ((w % n) + n) % n;
}
const padraoValido = p => typeof p === 'string' ? normalizarDias(p) : normalizarRodizio(p);
// Padrão semanal ('1111100') ou rodízio: a pessoa trabalha neste dia?
function trabalhaNoDia(padrao, d) {
  return (typeof padrao === 'string' ? padrao : padrao.semanas[semanaDoRodizio(padrao, d.date)])[d.dow] === '1';
}

// Confere o rodízio: no máximo 5 dias por semana (só na regra semanal; no regime por ciclo a semana pode ter 6),
// ao menos 1 dia no total e nunca mais de 6 dias seguidos, inclusive da última semana para a primeira
// (o rodízio recomeça). 6 seguidos é só aviso. O mínimo de DSR do ciclo é conferido na projeção.
export function validarRodizio(semanas, regras = PADRAO_REGRAS, policy = getDsrPolicy()) {
  const erros = [], avisos = [];
  if (!Array.isArray(semanas) || !semanas.length || semanas.some(s => !normalizarDias(s))) return { erros: ['Marque os dias de trabalho de cada semana.'], avisos };
  semanas.forEach((s, i) => {
    if (policy.regime === 'semanal' && diasTrabalho(s) > regras.maxDiasTrabalho) erros.push('Semana ' + (i + 1) + ': no máximo ' + regras.maxDiasTrabalho + ' dias de trabalho (a escala 5×2 exige ' + regras.dsrPorSemana + ' DSR em cada semana).');
  });
  if (!semanas.some(s => diasTrabalho(s) > 0)) erros.push('Marque ao menos 1 dia de trabalho.');
  // Sequências de trabalho no rodízio repetido (duas voltas cobrem a passagem da última para a primeira semana).
  const seq = semanas.join('').repeat(2), n = semanas.length * 7;
  let run = 0, maior = 0, onde = -1;
  for (let i = 0; i < seq.length; i++) { run = seq[i] === '1' ? run + 1 : 0; if (run > maior) { maior = run; onde = i; } }
  if (maior >= n * 2) maior = Infinity;
  const fim = onde % n, semanaFim = Math.floor(fim / 7) + 1, label = 'até ' + DIAS_SEMANA[fim % 7] + ' da semana ' + semanaFim;
  if (maior > 6) erros.push((Number.isFinite(maior) ? maior : 'Mais de 6') + ' dias seguidos de trabalho (' + label + '). O máximo é 6.');
  else if (maior === 6) avisos.push('6 dias seguidos de trabalho (' + label + ').');
  return { erros, avisos };
}

// ['1111100', '0111110'] → 'Rodízio de 2 semanas: S1 Seg–Sex · S2 Ter–Sáb'.
export function descreverRodizio(semanas) {
  if (semanas.length === 1) return descreverPadrao(semanas[0]);
  return 'Rodízio de ' + semanas.length + ' semanas: ' + semanas.map((s, i) => 'S' + (i + 1) + ' ' + (diasTrabalho(s) ? descreverPadrao(s) : 'folga')).join(' · ');
}

// Copia os lançamentos de um ciclo (semanas de segunda a domingo que o cobrem) como rodízio:
// trabalho = 1; folga, feriado e dia sem lançamento = 0.
export function rodizioDeLancamentos({ registro, id, start, end }) {
  const days = buildPeriodDays(start, end), semanas = [];
  for (let w = 0; w < days.length / 7; w++) semanas.push(days.slice(w * 7, w * 7 + 7).map(d => registro(id, d.key) === 'T' ? '1' : '0').join(''));
  return semanas.slice(0, RODIZIO_MAX_SEMANAS);
}

const restCode = holiday => holiday ? 'H' : 'F';
const fromRecord = (code, holiday) => code === 'T' ? (holiday ? 'HT' : 'T') : code === 'F' ? restCode(holiday) : code === 'H' ? 'H' : null;

/**
 * Projeta o padrão de cada funcionário no período [start, end].
 * employees: [{id, sexo|sex, municipio}] · padroes: Map id → '1111100' ou rodízio { semanas, inicio }
 * registro(id, 'AAAA-MM-DD') → 'T' | 'F' | 'H' | '' (lançamentos já gravados, inclusive anteriores ao período).
 * Dias com lançamento são mantidos; só os vazios dentro do período são preenchidos (fill).
 * sobrescrever: true (dias fixos da página Escalas) ignora os lançamentos DENTRO do período e
 * preenche todos os dias dele; os lançamentos de fora continuam valendo para as regras de borda.
 * Ajustes automáticos, sempre para MAIS descanso:
 *  - feriado em dia de trabalho vira feriado não trabalhado ('H');
 *  - mulher não trabalha 2 domingos seguidos (CLT art. 386); homem folga um domingo a cada 4 (comércio: 3);
 *  - semana com menos de 2 DSR (feriado no dia de folga) ganha folga no dia de trabalho mais próximo das folgas.
 */
export function projetarPadrao({ employees, padroes, start, end, registro = () => '', policy = getDsrPolicy(), holidayOff = true, sobrescrever = false }) {
  const days = buildPeriodDays(start, end), sundayLimit = policy.comercio ? 3 : 4;
  const people = employees.filter(e => padraoValido(padroes.get(e.id)));
  const codes = [], fill = [], ajustes = [];
  for (const e of people) {
    const padrao = padraoValido(padroes.get(e.id)), fem = (e.sexo ?? e.sex) === 'F';
    const row = [], mine = [], adj = { feriados: 0, domingos: 0, semanas: 0 };
    // Domingos trabalhados em sequência antes da grade (a grade começa numa segunda).
    let sundays = 0;
    while (sundays < 8 && registro(e.id, dateKey(new Date(days[0].date.getFullYear(), days[0].date.getMonth(), days[0].date.getDate() - 1 - 7 * sundays))) === 'T') sundays++;
    days.forEach((d, i) => {
      const holiday = Boolean(holidayFor(d.date, e.municipio)) && holidayOff;
      const kept = sobrescrever && d.inPeriod ? null : fromRecord(registro(e.id, d.key), Boolean(holidayFor(d.date, e.municipio)));
      let code;
      if (kept) { code = kept; mine.push(false); }
      else {
        const works = trabalhaNoDia(padrao, d);
        code = works ? (holiday ? 'H' : 'T') : restCode(holiday);
        if (works && holiday) adj.feriados++;
        // Domingo: mulher alterna; homem descansa depois de (limite − 1) domingos seguidos.
        if (d.dow === 6 && code === 'T' && (fem ? sundays >= 1 : sundays >= sundayLimit - 1)) { code = 'F'; adj.domingos++; }
        mine.push(d.inPeriod);
      }
      if (d.dow === 6) sundays = isWork(code) ? sundays + 1 : 0;
      row.push(code);
    });
    // Regra semanal (2 DSR, só dias a partir de 16/12/2026): feriado não conta como DSR.
    if (policy.regime === 'semanal') {
      for (let w = 0; w < days.length / 7; w++) {
        const idx = [0, 1, 2, 3, 4, 5, 6].map(k => w * 7 + k).filter(i => days[i].date >= CHANGE_DATE);
        if (!idx.length) continue;
        let dsr = idx.filter(i => row[i] === 'F').length;
        while (dsr < PADRAO_REGRAS.dsrPorSemana) {
          const cand = idx.filter(i => mine[i] && row[i] === 'T');
          if (!cand.length) break;
          const dist = i => Math.min(...idx.filter(j => !isWork(row[j])).map(j => Math.abs(j - i)), 7);
          cand.sort((a, b) => dist(a) - dist(b) || b - a);
          row[cand[0]] = 'F'; dsr++; adj.semanas++;
        }
      }
    }
    // Regime por ciclo (sem mínimo por semana): cada ciclo inteiro da grade precisa de ⌈dias × 2 ÷ 7⌉ DSR.
    // Falta folga: o dia de trabalho preenchido mais próximo das folgas vira folga.
    if (policy.regime === 'ciclo') {
      for (let c = cycleFor(days[0].date, policy.cycleStartDay); c.start <= days.at(-1).date; c = cycleFor(new Date(c.end.getFullYear(), c.end.getMonth(), c.end.getDate() + 1), policy.cycleStartDay)) {
        if (c.start < CHANGE_DATE || c.start < days[0].date || c.end > days.at(-1).date) continue;
        const idx = days.map((d, i) => i).filter(i => days[i].date >= c.start && days[i].date <= c.end);
        let dsr = idx.filter(i => row[i] === 'F').length;
        while (dsr < cycleDsrTarget(c.start, c.end)) {
          const cand = idx.filter(i => mine[i] && row[i] === 'T');
          if (!cand.length) break;
          const dist = i => Math.min(...idx.filter(j => !isWork(row[j])).map(j => Math.abs(j - i)), 7);
          cand.sort((a, b) => dist(a) - dist(b) || b - a);
          row[cand[0]] = 'F'; dsr++; adj.semanas++;
        }
      }
    }
    codes.push(row); fill.push(mine); ajustes.push(adj);
  }
  return { employees: people, days, codes, fill, ajustes, start, end };
}

/**
 * Confere a projeção com o mesmo validador do "Gerar escala" e separa quem pode ser publicado.
 * Retorna itens para salvar_escala_lote (só dias vazios), quem ficou de fora e os avisos.
 */
export function prepararPublicacao(projecao, { registro = () => '', policy = getDsrPolicy(), holidayOff = true } = {}) {
  const history = (id, date) => registro(id, dateKey(date));
  const check = validateSchedule({ employees: projecao.employees, days: projecao.days, codes: projecao.codes,
    ops: '1111111', holidayOff, history, policy, cycleTarget: null });
  const itens = [], bloqueados = [], avisos = [], resumo = [];
  projecao.employees.forEach((e, pi) => {
    const issues = check.issues[pi], erros = issues.filter(x => x.level === 'erro');
    if (erros.length) { bloqueados.push({ funcionario: e, motivos: erros.map(x => x.text) }); return; }
    issues.filter(x => x.level === 'aviso').forEach(x => avisos.push({ funcionario: e, texto: x.text }));
    let dias = 0;
    projecao.days.forEach((d, i) => {
      if (!projecao.fill[pi][i]) return;
      itens.push({ funcionario_id: e.id, data: d.key, situacao: SITUACAO[projecao.codes[pi][i]] });
      dias++;
    });
    resumo.push({ funcionario: e, dias, ajustes: projecao.ajustes[pi] });
  });
  return { itens, bloqueados, avisos, resumo };
}

// Quantos itens criam um lançamento novo, mudam um existente ou repetem o que já está gravado.
const CODE = { trabalho: 'T', folga: 'F', feriado: 'H' };
export function contarMudancas(itens, registro = () => '') {
  const out = { novos: 0, alterados: 0, iguais: 0 };
  for (const item of itens) {
    const atual = registro(item.funcionario_id, item.data);
    if (!atual) out.novos++;
    else if (atual === CODE[item.situacao]) out.iguais++;
    else out.alterados++;
  }
  return out;
}

// Limpar escala (página Escalas): remoção dos lançamentos dos selecionados num período, de hoje em diante.
export const LIMPAR_MAX_DIAS = 366;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };

// Itens de remoção (situacao '') para os lançamentos existentes dos funcionários no período [from, to].
export function itensParaLimpar(rows, ids, from, to) {
  const wanted = new Set(ids);
  return rows.filter(r => wanted.has(r.funcionario_id) && r.data >= from && r.data <= to)
    .map(r => ({ funcionario_id: r.funcionario_id, data: r.data, situacao: '' }));
}
// Valida o período de limpeza: datas preenchidas, início de hoje em diante, fim depois do início, até 366 dias.
export function validarPeriodoLimpeza(from, to, today) {
  if (!from || !to) return 'Informe o período.';
  if (from < today) return 'O início não pode ser antes de hoje: os dias passados ficam como estão.';
  if (to < from) return 'O fim do período é antes do início.';
  if ((fromKey(to) - fromKey(from)) / 86400000 + 1 > LIMPAR_MAX_DIAS) return 'Período de no máximo ' + LIMPAR_MAX_DIAS + ' dias.';
  return '';
}
