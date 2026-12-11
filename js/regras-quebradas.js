// Conferência das regras na página de escalas: quem está quebrando alguma regra no ciclo exibido (do dia 16 ao dia 15).
// Importe sempre como './regras-quebradas.js?v=maximo-2'. Os módulos com estado (schedule-policy, holidays)
// são importados com as mesmas versões do app.js.
//
// Regras conferidas (cada uma vira uma linha da tabela "Regras quebradas", por funcionário):
//  - erro: 7 ou mais dias seguidos de trabalho (máximo de 6);
//  - erro: mulher trabalhando 2 domingos seguidos (CLT, art. 386);
//  - erro: nenhum DSR em domingo no ciclo, a partir de 14/12/2026 (feriado não conta). Só quando todos os domingos
//    do ciclo já têm lançamento: domingo ainda sem lançamento pode virar o DSR. Quem não tem domingo possível
//    (férias ou feriado em todos) não é cobrado;
//  - erro: semana de segunda a domingo com menos de 2 DSR (regime "2 folgas por semana", a partir de 14/12/2026),
//    só quando a semana inteira já tem lançamento;
//  - erro: semana de segunda a domingo com mais de 2 DSR lançados (a regra é 2 folgas por semana, nem mais);
//  - erro: DSR do ciclo abaixo do mínimo (regime compensatório), só quando o ciclo inteiro já tem lançamento;
//  - aviso: homem com 4 domingos seguidos trabalhados (comércio: 3), Portaria MTE 2.041/2026, art. 5º.
import { assessWork } from './rules.js?v=ciclo-mes';
import { CHANGE_DATE, inicioDaRegra, getDsrPolicy } from './schedule-policy.js?v=ciclo-mes';
import { holidayOf } from './holidays.js?v=20261205-1';
import { isDsrDate } from './dsr-date.js?v=20261205-1';

const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dm = d => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
const dias = (from, to) => { const out = []; for (let d = new Date(from); d <= to; d = add(d, 1)) out.push(d); return out; };

/**
 * Regras quebradas por um funcionário no ciclo { start, end }.
 * statusAt(id, d): 'T' | 'F' | 'H' | 'V' | '' (situação exibida); isWorking(id, d): lançamento de trabalho;
 * restrictionsAt(e, d): descansos obrigatórios do dia; dsr: resultado de periodDsr do ciclo (análise individual).
 * Devolve [{ nivel: 'erro' | 'aviso', regra, datas: [Date], sugestao }], erros primeiro.
 */
export function regrasQuebradas(employee, cycle, { statusAt, isWorking, restrictionsAt, rules = {}, dsr = null }) {
  const out = [], doCiclo = dias(cycle.start, cycle.end), id = employee.id;
  const lancado = d => Boolean(statusAt(id, d)) || Boolean(holidayOf(employee, d));

  // Dia a dia: 7 dias seguidos, mulher em 2 domingos seguidos e o aviso de domingos seguidos dos homens.
  const porTipo = { dias: [], domingo: [], aviso: [] };
  for (const d of doCiclo) {
    if (!isWorking(id, d)) continue;
    const { restrictions, warnings } = assessWork(employee, d, isWorking, rules);
    if (restrictions.some(r => r.kind === 'dias')) porTipo.dias.push(d);
    if (restrictions.some(r => r.kind === 'domingo')) porTipo.domingo.push(d);
    if (warnings.some(w => w.kind === 'domingo-aviso')) porTipo.aviso.push(d);
  }
  if (porTipo.dias.length) out.push({ nivel: 'erro', regra: '7 ou mais dias seguidos de trabalho (máximo de 6)', datas: porTipo.dias,
    sugestao: 'Lance DSR num dos dias da sequência para quebrar os dias seguidos.' });
  if (porTipo.domingo.length) out.push({ nivel: 'erro', regra: 'Mulher trabalhando 2 domingos seguidos (CLT, art. 386)', datas: porTipo.domingo,
    sugestao: 'Lance DSR num desses domingos ou no domingo anterior.' });

  // 1 DSR em domingo no ciclo (a partir de 14/12/2026).
  if (cycle.end >= CHANGE_DATE) {
    const domingos = dias(inicioDaRegra(cycle.start), cycle.end).filter(d => d.getDay() === 0);
    const possiveis = domingos.filter(d => !holidayOf(employee, d) && statusAt(id, d) !== 'V');
    const temDsr = domingos.some(d => isDsrDate(employee, d, statusAt, restrictionsAt));
    if (!temDsr && possiveis.length && possiveis.every(lancado))
      out.push({ nivel: 'erro', regra: 'Nenhum DSR em domingo no ciclo (mínimo 1 por ciclo; feriado não conta)',
        datas: possiveis.filter(d => statusAt(id, d) === 'T'), sugestao: 'Troque um DSR de dia de semana por um desses domingos.' });
  }

  // DSR por semana (2 folgas por semana) e DSR do ciclo (regime compensatório).
  if (dsr) {
    for (const w of dsr.weeks || []) {
      if (!w.required || !w.missing || !dias(w.start, w.end).every(lancado)) continue;
      out.push({ nivel: 'erro', regra: `Semana de ${dm(w.start)} a ${dm(w.end)} com ${w.granted} DSR (mínimo 2; Portaria MTE 2.041/2026, art. 4º, § 1º)`,
        datas: dias(w.start, w.end).filter(d => statusAt(id, d) === 'T'), sugestao: `Lance ${w.missing} DSR nessa semana.` });
    }
    for (const w of dsr.weeks || []) {
      const folgas = w.required ? dias(w.start, w.end).filter(d => statusAt(id, d) === 'F') : [];
      if (folgas.length > 2)
        out.push({ nivel: 'erro', regra: `Semana de ${dm(w.start)} a ${dm(w.end)} com ${folgas.length} DSR (máximo 2 em cada semana de segunda a domingo)`,
          datas: folgas, sugestao: `Troque ${folgas.length - 2} desses DSR por trabalho.` });
    }
    const compensatorio = /no ciclo$/.test(dsr.label || '');
    const semanasFaltando = (dsr.weeks || []).reduce((s, w) => s + (w.required ? w.missing : 0), 0);
    const faltaCiclo = compensatorio ? dsr.missing : dsr.periodMissing || 0;
    if (faltaCiclo > 0 && (compensatorio || !semanasFaltando) && dias(inicioDaRegra(cycle.start), cycle.end).every(lancado))
      out.push({ nivel: 'erro', regra: compensatorio
        ? `Faltam ${faltaCiclo} DSR no ciclo (regime compensatório: mínimo de ${dsr.required})`
        : `Faltam ${faltaCiclo} DSR no período (regime compensatório da empresa)`,
        datas: [], sugestao: `Troque ${faltaCiclo} dia${faltaCiclo === 1 ? '' : 's'} de trabalho por DSR no ciclo.` });
  }

  if (porTipo.aviso.length) {
    const limite = getDsrPolicy().comercio ? 3 : 4;
    out.push({ nivel: 'aviso', regra: `${limite} ou mais domingos seguidos trabalhados (Portaria MTE 2.041/2026, art. 5º: DSR no domingo ao menos a cada ${limite} semanas)`,
      datas: porTipo.aviso, sugestao: 'Dê um DSR num domingo (aviso: não bloqueia o lançamento).' });
  }
  return out;
}
