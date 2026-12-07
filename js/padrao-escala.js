// Padrão de escala por funcionário (migração 023): dias da semana em que a pessoa trabalha.
// Módulo puro (sem banco nem DOM): valida o padrão e o projeta nos ciclos seguintes,
// preenchendo só os dias sem lançamento e respeitando as regras da escala.
import { buildPeriodDays, validateSchedule, isWork, dateKey, parseOps, SITUACAO } from './scheduler.js?v=ciclo-sem-fds-3';
import { CHANGE_DATE, cycleFor, getDsrPolicy } from './schedule-policy.js?v=analise-ciclo';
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

const restCode = holiday => holiday ? 'H' : 'F';
const fromRecord = (code, holiday) => code === 'T' ? (holiday ? 'HT' : 'T') : code === 'F' ? restCode(holiday) : code === 'H' ? 'H' : null;

/**
 * Projeta o padrão de cada funcionário no período [start, end].
 * employees: [{id, sexo|sex, municipio}] · padroes: Map id → '1111100'
 * registro(id, 'AAAA-MM-DD') → 'T' | 'F' | 'H' | '' (lançamentos já gravados, inclusive anteriores ao período).
 * Dias com lançamento são mantidos; só os vazios dentro do período são preenchidos (fill).
 * Ajustes automáticos, sempre para MAIS descanso:
 *  - feriado em dia de trabalho vira feriado não trabalhado ('H');
 *  - mulher não trabalha 2 domingos seguidos (CLT art. 386); homem folga um domingo a cada 4 (comércio: 3);
 *  - semana com menos de 2 DSR (feriado no dia de folga) ganha folga no dia de trabalho mais próximo das folgas.
 */
export function projetarPadrao({ employees, padroes, start, end, registro = () => '', policy = getDsrPolicy(), holidayOff = true }) {
  const days = buildPeriodDays(start, end), sundayLimit = policy.comercio ? 3 : 4;
  const people = employees.filter(e => normalizarDias(padroes.get(e.id)));
  const codes = [], fill = [], ajustes = [];
  for (const e of people) {
    const op = parseOps(padroes.get(e.id)), fem = (e.sexo ?? e.sex) === 'F';
    const row = [], mine = [], adj = { feriados: 0, domingos: 0, semanas: 0 };
    // Domingos trabalhados em sequência antes da grade (a grade começa numa segunda).
    let sundays = 0;
    while (sundays < 8 && registro(e.id, dateKey(new Date(days[0].date.getFullYear(), days[0].date.getMonth(), days[0].date.getDate() - 1 - 7 * sundays))) === 'T') sundays++;
    days.forEach((d, i) => {
      const holiday = Boolean(holidayFor(d.date, e.municipio)) && holidayOff;
      const kept = fromRecord(registro(e.id, d.key), Boolean(holidayFor(d.date, e.municipio)));
      let code;
      if (kept) { code = kept; mine.push(false); }
      else {
        const works = op[d.dow] === 1;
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
