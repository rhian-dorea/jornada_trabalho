// Padrão de escala por funcionário (migração 023): dias da semana em que a pessoa trabalha.
// Módulo puro (sem banco nem DOM): valida o padrão e o projeta nos ciclos seguintes,
// preenchendo só os dias sem lançamento e respeitando as regras da escala.
import { buildPeriodDays, validateSchedule, isWork, dateKey, SITUACAO, vacationTarget } from './scheduler.js?v=maximo-2';
import { CHANGE_DATE, cycleFor, cycleDsrTarget, getDsrPolicy } from './schedule-policy.js?v=ciclo-mes';
import { holidayFor } from './holidays.js?v=20261205-1';

// Índice 0 = segunda ... 6 = domingo (mesma convenção do gerador).
export const DIAS_SEMANA = Object.freeze(['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']);
export const PADRAO_REGRAS = Object.freeze({
  ciclosAFrente: 3,      // ciclos preenchidos depois do atual
  minDiasTrabalho: 5,    // escala 5×2: exatamente 2 DSR por semana (nem mais, nem menos)
  maxDiasTrabalho: 5,
  dsrPorSemana: 2,
  historicoDias: 35      // dias anteriores lidos para sequências de trabalho e domingos
});
export const PADRAO_SUGERIDO = '1111100';
export const CICLOS_MAX = 12;            // dias fixos: até 12 ciclos para frente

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
  if (n < regras.minDiasTrabalho) erros.push('Marque ' + regras.minDiasTrabalho + ' dias de trabalho: a escala 5×2 tem exatamente ' + regras.dsrPorSemana + ' DSR em cada semana (com ' + n + ' dias, ficariam ' + (7 - n) + ' DSR).');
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
 * Ciclo inteiro (dias fixos): modelo desenhado nos dias de um ciclo (mês do calendário, ou o ciclo configurado).
 * { dias: '0111110…', inicio: 'AAAA-MM-DD' }: inicio é o 1º dia do ciclo do modelo e dias tem um caractere
 * por dia desse ciclo (1 = trabalho). Nos ciclos seguintes, cada dia copia o dia do modelo com o MESMO dia da
 * semana, na mesma altura do ciclo (diaEquivalente): domingo continua domingo e o ciclo recomeça no dia 1º.
 */
const DIA_MS = 86400000;
const keyToDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDias = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
const diaDe = date => addDias(date, 0);   // meia-noite do dia
const diasEntre = (a, b) => Math.round((b - a) / DIA_MS);

// Data do ciclo "para" que corresponde a date (do ciclo "de"): mesma distância do início, ajustada para o
// mesmo dia da semana (até 3 dias para cada lado) e trazida para dentro do ciclo "para".
export function diaEquivalente(date, de, para) {
  date = diaDe(date); de = { start: diaDe(de.start) }; para = { start: diaDe(para.start), end: diaDe(para.end) };
  const base = addDias(para.start, diasEntre(de.start, date));
  let delta = ((date.getDay() - base.getDay()) % 7 + 7) % 7;
  if (delta > 3) delta -= 7;
  let t = addDias(base, delta);
  while (t < para.start) t = addDias(t, 7);
  while (t > para.end) t = addDias(t, -7);
  return t;
}

export function cicloDoModelo(modelo, startDay = getDsrPolicy().cycleStartDay) {
  return cycleFor(keyToDate(modelo.inicio), startDay);
}

export function normalizarModeloCiclo(m, startDay = getDsrPolicy().cycleStartDay) {
  if (!m || typeof m.dias !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(m.inicio || '') || !/^[01]+$/.test(m.dias)) return null;
  const c = cycleFor(keyToDate(m.inicio), startDay);
  if (dateKey(c.start) !== m.inicio || m.dias.length !== diasEntre(c.start, c.end) + 1) return null;
  return { dias: m.dias, inicio: m.inicio };
}

// O modelo manda trabalhar nesta data (de qualquer ciclo)?
export function trabalhaNoModelo(modelo, date, startDay = getDsrPolicy().cycleStartDay) {
  const m = cicloDoModelo(modelo, startDay);
  return modelo.dias[diasEntre(m.start, diaEquivalente(date, cycleFor(date, startDay), m))] === '1';
}

const padraoValido = (p, startDay) => typeof p === 'string' ? normalizarDias(p) : normalizarModeloCiclo(p, startDay);
// Padrão semanal ('1111100') ou modelo do ciclo: a pessoa trabalha neste dia?
function trabalhaNoDia(padrao, d, startDay) {
  return typeof padrao === 'string' ? padrao[d.dow] === '1' : trabalhaNoModelo(padrao, d.date, startDay);
}

// Confere o modelo aplicado de start a end (os dias que serão gravados): ao menos 1 dia de trabalho, nunca
// mais de 6 dias seguidos (inclusive na virada de um ciclo para o outro; 6 seguidos é só aviso) e, na regra
// semanal, no máximo 5 dias de trabalho em cada semana de segunda a domingo. O mínimo de DSR é conferido na projeção.
export function validarModeloCiclo(modelo, start, end, regras = PADRAO_REGRAS, policy = getDsrPolicy()) {
  const erros = [], avisos = [], ok = normalizarModeloCiclo(modelo, policy.cycleStartDay);
  if (!ok) return { erros: ['Marque os dias de trabalho do ciclo.'], avisos };
  if (!ok.dias.includes('1')) return { erros: ['Marque ao menos 1 dia de trabalho.'], avisos };
  const days = buildPeriodDays(start, end), work = days.map(d => d.inPeriod && trabalhaNoModelo(ok, d.date, policy.cycleStartDay));
  const fmt = date => pad2(date.getDate()) + '/' + pad2(date.getMonth() + 1) + '/' + String(date.getFullYear()).slice(-2);
  let run = 0, avisou = false;
  for (let i = 0; i < days.length; i++) {
    run = work[i] ? run + 1 : 0;
    if (run === 7) { erros.push('7 dias seguidos de trabalho (' + fmt(days[i - 6].date) + ' a ' + fmt(days[i].date) + '). O máximo é 6.'); break; }
    if (run === 6 && !avisou) { avisos.push('6 dias seguidos de trabalho (' + fmt(days[i - 5].date) + ' a ' + fmt(days[i].date) + ').'); avisou = true; }
  }
  if (policy.regime === 'semanal') {
    for (let w = 0; w < days.length / 7 && erros.length < 3; w++) {
      const n = work.slice(w * 7, w * 7 + 7).filter(Boolean).length;
      // Semana inteira da nova regra: no máximo 2 DSR (dia sem trabalho que não é feriado).
      const semana = days.slice(w * 7, w * 7 + 7), folgas = semana.filter((d, k) => !work[w * 7 + k] && !holidayFor(d.date)).length;
      if (semana.every(d => d.inPeriod) && semana[0].date >= CHANGE_DATE && folgas > regras.dsrPorSemana)
        erros.push('Semana de ' + fmt(semana[0].date) + ' a ' + fmt(semana[6].date) + ': ' + folgas + ' DSR; no máximo ' + regras.dsrPorSemana + ' em cada semana de segunda a domingo (escala 5×2).');
      if (n > regras.maxDiasTrabalho) erros.push('Semana de ' + fmt(days[w * 7].date) + ' a ' + fmt(days[w * 7 + 6].date) + ': ' + n + ' dias de trabalho; no máximo ' + regras.maxDiasTrabalho + ' (a escala 5×2 exige ' + regras.dsrPorSemana + ' DSR em cada semana).');
    }
  }
  return { erros, avisos };
}
const pad2 = n => String(n).padStart(2, '0');

// '0111110…' → 'Modelo do ciclo: 22 dias de trabalho e 9 de folga'.
export function descreverModeloCiclo(modelo) {
  const t = (modelo?.dias || '').split('').filter(c => c === '1').length, f = (modelo?.dias || '').length - t;
  return 'Modelo do ciclo: ' + t + ' dia' + (t === 1 ? '' : 's') + ' de trabalho e ' + f + ' de folga';
}

// Copia os lançamentos de um ciclo (origem) para o ciclo do modelo, dia equivalente a dia:
// trabalho = 1; folga, feriado e dia sem lançamento = 0.
export function modeloDeLancamentos({ registro, id, origem, modeloCiclo }) {
  modeloCiclo = { start: diaDe(modeloCiclo.start), end: diaDe(modeloCiclo.end) };
  const n = diasEntre(modeloCiclo.start, modeloCiclo.end) + 1;
  const dias = Array.from({ length: n }, (_, i) => registro(id, dateKey(diaEquivalente(addDias(modeloCiclo.start, i), modeloCiclo, origem))) === 'T' ? '1' : '0').join('');
  return { dias, inicio: dateKey(modeloCiclo.start) };
}

const restCode = holiday => holiday ? 'H' : 'F';
const maiorSequencia = row => { let run = 0, max = 0; for (const c of row) { run = isWork(c) ? run + 1 : 0; max = Math.max(max, run); } return max; };
const fromRecord = (code, holiday) => code === 'T' ? (holiday ? 'HT' : 'T') : code === 'F' ? restCode(holiday) : code === 'H' ? 'H' : null;

/**
 * Projeta o padrão de cada funcionário no período [start, end].
 * employees: [{id, sexo|sex, municipio}] · padroes: Map id → '1111100' ou modelo do ciclo { dias, inicio }
 * registro(id, 'AAAA-MM-DD') → 'T' | 'F' | 'H' | 'V' | '' (lançamentos já gravados, inclusive anteriores ao período;
 * 'V' = férias, migração 026: nunca é preenchido nem sobrescrito, e não é publicado).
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
  const people = employees.filter(e => padraoValido(padroes.get(e.id), policy.cycleStartDay));
  const codes = [], fill = [], ajustes = [];
  for (const e of people) {
    const padrao = padraoValido(padroes.get(e.id), policy.cycleStartDay), fem = (e.sexo ?? e.sex) === 'F';
    const row = [], mine = [], adj = { feriados: 0, domingos: 0, semanas: 0 };
    // Domingos trabalhados em sequência antes da grade (a grade começa numa segunda).
    let sundays = 0;
    while (sundays < 8 && registro(e.id, dateKey(new Date(days[0].date.getFullYear(), days[0].date.getMonth(), days[0].date.getDate() - 1 - 7 * sundays))) === 'T') sundays++;
    days.forEach((d, i) => {
      const holiday = Boolean(holidayFor(d.date, e.municipio)) && holidayOff;
      const gravado = registro(e.id, d.key);
      const kept = gravado === 'V' ? 'V' : sobrescrever && d.inPeriod ? null : fromRecord(gravado, Boolean(holidayFor(d.date, e.municipio)));
      let code;
      if (kept) { code = kept; mine.push(false); }
      else {
        const works = trabalhaNoDia(padrao, d, policy.cycleStartDay);
        code = works ? (holiday ? 'H' : 'T') : restCode(holiday);
        if (works && holiday) adj.feriados++;
        // Domingo: mulher alterna; homem descansa depois de (limite − 1) domingos seguidos.
        if (d.dow === 6 && code === 'T' && (fem ? sundays >= 1 : sundays >= sundayLimit - 1)) { code = 'F'; adj.domingos++; }
        mine.push(d.inPeriod);
      }
      if (d.dow === 6) sundays = isWork(code) ? sundays + 1 : 0;
      row.push(code);
    });
    // Regra semanal (2 DSR, só dias a partir de 14/12/2026): feriado não conta como DSR.
    if (policy.regime === 'semanal') {
      for (let w = 0; w < days.length / 7; w++) {
        const idx = [0, 1, 2, 3, 4, 5, 6].map(k => w * 7 + k).filter(i => days[i].date >= CHANGE_DATE);
        if (!idx.length || idx.some(i => row[i] === 'V')) continue;   // semana com férias: sem mínimo de DSR
        let dsr = idx.filter(i => row[i] === 'F').length;
        while (dsr < PADRAO_REGRAS.dsrPorSemana) {
          const cand = idx.filter(i => mine[i] && row[i] === 'T');
          if (!cand.length) break;
          const dist = i => Math.min(...idx.filter(j => !isWork(row[j])).map(j => Math.abs(j - i)), 7);
          cand.sort((a, b) => dist(a) - dist(b) || b - a);
          row[cand[0]] = 'F'; dsr++; adj.semanas++;
        }
        // Mais de 2 DSR (ex.: o domingo da regra das mulheres somado às 2 folgas do padrão): a folga preenchida de dia
        // de semana vira trabalho, sem criar 7 dias seguidos de trabalho.
        while (dsr > PADRAO_REGRAS.dsrPorSemana) {
          const sai = idx.filter(i => mine[i] && row[i] === 'F' && days[i].dow !== 6).reverse();
          const ok = sai.find(i => { row[i] = 'T'; if (maiorSequencia(row) <= 6) return true; row[i] = 'F'; return false; });
          if (ok === undefined) break;
          dsr--; adj.semanas++;
        }
      }
    }
    // Regime por ciclo (sem mínimo por semana): cada ciclo inteiro da grade precisa de ⌈dias × 2 ÷ 7⌉ DSR.
    // Falta folga: o dia de trabalho preenchido mais próximo das folgas vira folga.
    if (policy.regime === 'ciclo') {
      for (let c = cycleFor(days[0].date, policy.cycleStartDay); c.start <= days.at(-1).date; c = cycleFor(new Date(c.end.getFullYear(), c.end.getMonth(), c.end.getDate() + 1), policy.cycleStartDay)) {
        if (c.end < CHANGE_DATE || c.start < days[0].date || c.end > days.at(-1).date) continue;
        const s = c.start < CHANGE_DATE ? CHANGE_DATE : c.start;   // dezembro/2026: conta de 14/12 em diante
        const idx = days.map((d, i) => i).filter(i => days[i].date >= s && days[i].date <= c.end);
        let dsr = idx.filter(i => row[i] === 'F').length;
        const alvo = vacationTarget(cycleDsrTarget(s, c.end), idx.map(i => row[i] === 'V'));
        while (dsr < alvo) {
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
