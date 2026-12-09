// Padrão de cobertura da tela Gerar escala: quantas pessoas trabalham em cada dia da semana, como quantidade
// mínima ("pelo menos") ou exata. Também confere, ANTES de gerar, se a equipe consegue atender o padrão sem
// quebrar as regras obrigatórias (viabilidade) e, DEPOIS de gerar, o que foi alcançado em cada dia.
// Funções puras (sem DOM nem banco). Os padrões salvos ficam neste navegador, como os do Padrão de grupo.
import { holidayFor } from './holidays.js?v=20261205-1';
import { parseOps, isWork, vacationTarget } from './scheduler.js?v=cobertura';
import { CHANGE_DATE, getDsrPolicy } from './schedule-policy.js?v=analise-ciclo';
import { criarPadroesSalvos } from './padroes-salvos.js?v=cobertura';

export const DIAS_SEMANA = Object.freeze(['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']);
const DIAS_PLURAL = ['segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados', 'domingos'];
const NO_DIA = ['na segunda', 'na terça', 'na quarta', 'na quinta', 'na sexta', 'no sábado', 'no domingo'];
export const MODOS_COBERTURA = Object.freeze({ off: 'Sem padrão (só as regras)', minimo: 'Quantidade mínima', exato: 'Quantidade exata' });
export const PRIORIDADES = Object.freeze({ nenhuma: 'Sem prioridade', sabado: 'Sábado', domingo: 'Domingo', fimdesemana: 'Sábado e domingo' });
export const CONSECUTIVAS = Object.freeze({ juntas: 'Preferir as 2 folgas juntas', indiferente: 'Tanto faz', proibir: 'Não permitir' });
export const COBERTURA_MAX = 500;

const pad = n => String(n).padStart(2, '0');
const dm = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
const inteiro = v => Math.min(COBERTURA_MAX, Math.max(0, Math.trunc(Number(v)) || 0));
const lista = nomes => nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0] || '';
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Forma única do padrão: { nome, modo: 'off'|'minimo'|'exato', dias: [Seg..Dom] } com inteiros de 0 a 500. */
export function normalizarCobertura(c = {}) {
  return {
    nome: String(c.nome ?? '').trim().slice(0, 60),
    modo: ['minimo', 'exato'].includes(c.modo) ? c.modo : 'off',
    dias: Array.from({ length: 7 }, (_, i) => inteiro(c.dias?.[i]))
  };
}
/** Padrão geral dos dias úteis: o mesmo número de segunda a sexta (sábado e domingo ficam como estão). */
export const aplicarDiasUteis = (c, n) => normalizarCobertura({ ...c, dias: normalizarCobertura(c).dias.map((v, i) => i < 5 ? n : v) });

const salvos = criarPadroesSalvos('jornada.padroesCobertura', normalizarCobertura, 'Dê um nome ao padrão de cobertura para salvar.');
export const lerCoberturas = salvos.ler;
export const salvarCobertura = salvos.salvar;
export const excluirCobertura = salvos.excluir;

/**
 * Pessoas pedidas em cada dia da grade (buildPeriodDays) ou null quando o dia não tem pedido: fora do período,
 * antes de "Publicar a partir de", sem operação ou feriado com "Feriado = folga geral". Sem padrão: null.
 */
export function coberturaPorDia(cobertura, days, { ops = '1111111', from = '', holidayOff = true } = {}) {
  const c = normalizarCobertura(cobertura), op = parseOps(ops);
  if (c.modo === 'off') return null;
  return days.map(d => d.inPeriod && d.key >= from && op[d.dow] && !(holidayOff && d.holiday) ? c.dias[d.dow] : null);
}

// Situação de cada pessoa em cada dia, antes de gerar: 'V' férias, 'D' DSR já fixado, 'N' dia sem operação
// (vira DSR), 'H' feriado de folga ou feriado já lançado (não é DSR), 'T' trabalho já fixado, 'L' livre.
function situacoes(employees, days, { fixed, holidayOff, op }) {
  return employees.map(e => days.map(d => {
    const f = fixed(e.id, d.key);
    if (f === 'V') return 'V';
    if (f === 'F') return 'D';
    if (f === 'H') return 'H';
    if (f === 'T') return 'T';
    if (holidayOff && holidayFor(d.date, e.municipio)) return 'H';
    if (!op[d.dow]) return 'N';
    return 'L';
  }));
}

/**
 * Viabilidade, antes de gerar: a equipe dos filtros consegue atender o padrão e as preferências sem quebrar as
 * regras obrigatórias? Retorna { ok, conflitos: [{tipo, nivel, texto, sugestao}], dias, demanda, capacidade }.
 * nivel 'impossivel' = o pedido não pode ser atendido por inteiro; 'info' = só explica o que vai acontecer.
 * As regras obrigatórias nunca são flexibilizadas: o que não couber aparece aqui e marcado na prévia.
 */
export function verificarViabilidade({ employees, days, cobertura, ops = '1111111', fixed = () => null, history = () => '',
  holidayOff = true, policy = getDsrPolicy(), target = null, from = '', consecutivas = 'juntas', maxSeguidas = 0 }) {
  const c = normalizarCobertura(cobertura), op = parseOps(ops), conflitos = [], dias = [];
  const add = (tipo, nivel, texto, sugestao = '') => conflitos.push({ tipo, nivel, texto, sugestao });
  const sit = situacoes(employees, days, { fixed, holidayOff, op });
  const required = coberturaPorDia(c, days, { ops, from, holidayOff });
  const conta = i => days[i].inPeriod && days[i].key >= from;
  const periodo = days.map((_, i) => i).filter(i => days[i].inPeriod);
  let demanda = 0, capacidade = 0;

  // Folgas seguidas forçadas pelos dias sem operação (ex.: Seg–Sex deixa sábado e domingo de folga para todos).
  const semOp = [0, 1, 2, 3, 4, 5, 6].filter(i => !op[i]);
  let maiorSemOp = 0;
  for (let k = 0, run = 0; k < 14; k++) { run = op[k % 7] ? 0 : run + 1; maiorSemOp = Math.max(maiorSemOp, Math.min(run, 7)); }
  if (consecutivas === 'proibir' && semOp.some(i => semOp.includes((i + 1) % 7)))
    add('seguidas', 'impossivel', `Sem operação ${lista(semOp.map(i => NO_DIA[i].replace(/^n(a|o) /, (_, x) => x === 'a' ? 'nas ' : 'nos ') + 's'))}: todos ficam de folga nesses dias, e as folgas seguidas não podem ser evitadas neles.`,
      'Marque um desses dias em "Dias de operação" se quiser separar as folgas.');
  if (maxSeguidas > 0 && maiorSemOp > maxSeguidas)
    add('seguidas', 'impossivel', `Há ${maiorSemOp} dias seguidos sem operação, mais que o limite de ${maxSeguidas} folga(s) seguida(s).`,
      `Aumente o limite para ${maiorSemOp} ou marque um desses dias em "Dias de operação".`);

  if (c.modo !== 'off') {
    const pedidoSemOp = c.dias.flatMap((n, i) => n > 0 && !op[i] ? [i] : []);
    if (pedidoSemOp.length)
      add('operacao', 'impossivel', `O padrão pede ${lista(pedidoSemOp.map(i => plural(c.dias[i], 'pessoa', 'pessoas') + ' ' + NO_DIA[i]))}, mas ${pedidoSemOp.length === 1 ? 'esse dia está' : 'esses dias estão'} fora dos dias de operação: ninguém é escalado.`,
        `Marque ${lista(pedidoSemOp.map(i => DIAS_SEMANA[i]))} em "Dias de operação" ou deixe 0 no padrão.`);
    const feriados = periodo.filter(i => conta(i) && holidayOff && days[i].holiday && op[days[i].dow] && c.dias[days[i].dow] > 0);
    if (feriados.length)
      add('feriado', 'info', `Feriado ${lista(feriados.map(i => dm(days[i].date) + ' (' + days[i].holiday.nome + ')'))}: com "Feriado = folga geral" ninguém trabalha nesse dia e o padrão não é cobrado.`,
        'Para escalar gente no feriado, desmarque "Feriado = folga geral".');

    // Dia a dia: quem pode trabalhar (livre ou com trabalho já fixado) contra o pedido.
    days.forEach((d, i) => {
      const r = required?.[i];
      if (r == null) return;
      demanda += r;
      const disponivel = sit.filter(s => s[i] === 'T' || s[i] === 'L').length, fixos = sit.filter(s => s[i] === 'T').length;
      if (disponivel < r) dias.push({ i, key: d.key, date: d.date, dow: d.dow, pedido: r, disponivel, ferias: sit.filter(s => s[i] === 'V').length, tipo: 'falta' });
      else if (c.modo === 'exato' && fixos > r) dias.push({ i, key: d.key, date: d.date, dow: d.dow, pedido: r, disponivel: fixos, ferias: 0, tipo: 'fixos' });
    });
    const faltam = dias.filter(x => x.tipo === 'falta'), fixos = dias.filter(x => x.tipo === 'fixos');
    if (faltam.length)
      add('dia', 'impossivel', `${plural(faltam.length, 'dia não tem', 'dias não têm')} gente suficiente: ` + faltam.slice(0, 8).map(x =>
        `${dm(x.date)} (${DIAS_SEMANA[x.dow]}) pede ${x.pedido} e só ${x.disponivel} pode${x.disponivel === 1 ? '' : 'm'} trabalhar${x.ferias ? ` (${x.ferias} de férias)` : ''}`).join('; ') + (faltam.length > 8 ? `; e mais ${faltam.length - 8}` : '') + '.',
        `Reduza a cobertura desses dias (${lista([...new Set(faltam.map(x => DIAS_SEMANA[x.dow]))])}) ou inclua mais funcionários nos filtros.`);
    if (fixos.length)
      add('dia', 'impossivel', `${plural(fixos.length, 'dia já tem', 'dias já têm')} mais trabalho fixado (ajustes, lançamentos mantidos) do que a quantidade exata: ` +
        fixos.slice(0, 8).map(x => `${dm(x.date)} tem ${x.disponivel} e pede ${x.pedido}`).join('; ') + '.', 'Use "Quantidade mínima" ou desfaça os ajustes manuais desses dias.');

    // Capacidade do período: dias que cada pessoa pode trabalhar depois do DSR obrigatório, das férias e dos feriados.
    const semanal = policy.regime === 'semanal';
    const porPessoa = employees.map((e, pi) => {
      const s = sit[pi];
      let alvo;
      if (target) alvo = vacationTarget(target, periodo.map(i => s[i] === 'V'));
      else if (semanal) {
        // Sem alvo no ciclo: 2 DSR por semana (semanas com férias não têm mínimo); a parte da semana fora do período
        // pode receber as folgas.
        alvo = 0;
        for (let w = 0; w < days.length / 7; w++) {
          const ix = [0, 1, 2, 3, 4, 5, 6].map(k => w * 7 + k);
          if (ix.some(i => s[i] === 'V') || days[ix[6]].date < CHANGE_DATE) continue;
          alvo += Math.max(0, 2 - ix.filter(i => !days[i].inPeriod).length);
        }
      } else alvo = 0;
      const dsrFixo = periodo.filter(i => s[i] === 'D' || s[i] === 'N').length;
      const livresAntes = periodo.filter(i => !conta(i) && s[i] === 'L').length;
      const precisa = Math.max(0, alvo - dsrFixo - livresAntes);
      const depois = periodo.filter(conta);
      const trabalhoFixo = depois.filter(i => s[i] === 'T').length, livres = depois.filter(i => s[i] === 'L').length;
      return trabalhoFixo + Math.max(0, livres - precisa);
    });
    capacidade = porPessoa.reduce((a, b) => a + b, 0);
    const media = employees.length ? capacidade / employees.length : 0;
    const semanas = Math.max(1, periodo.filter(conta).length / 7);
    if (capacidade < demanda) {
      const falta = demanda - capacidade;
      add('capacidade', 'impossivel', `No período, a equipe tem ${capacidade} dias de trabalho depois das folgas obrigatórias (DSR, férias e feriados), e o padrão pede ${demanda}: faltam ${falta}.`,
        `Inclua ${media ? `cerca de ${plural(Math.ceil(falta / media), 'funcionário', 'funcionários')}` : 'mais funcionários'} nos filtros ou reduza o padrão em ${falta} pessoa-dia(s) no período (≈ ${Math.ceil(falta / semanas)} por semana).`);
    } else if (c.modo === 'exato' && capacidade > demanda) {
      const sobra = capacidade - demanda;
      add('sobra', 'impossivel', `Com o DSR de cada pessoa, a equipe soma ${capacidade} dias de trabalho no período e o padrão exato pede ${demanda}: sobram ${sobra}. Sem dar folgas além do DSR, alguns dias ficam acima do padrão.`,
        `Use "Quantidade mínima", aumente o padrão em ≈ ${Math.ceil(sobra / semanas)} pessoa(s) por semana${media >= 1 && sobra >= media ? ` ou tire ${plural(Math.floor(sobra / media), 'funcionário', 'funcionários')} dos filtros` : ''}.`);
    }

    // Regime semanal: cada semana inteira do período também precisa caber (2 DSR por pessoa na semana).
    if (semanal) for (let w = 0; w < days.length / 7; w++) {
      const ix = [0, 1, 2, 3, 4, 5, 6].map(k => w * 7 + k);
      if (!ix.every(i => conta(i)) || days[ix[0]].date < CHANGE_DATE) continue;
      const pedido = ix.reduce((n, i) => n + (required[i] ?? 0), 0);
      const cap = sit.reduce((n, s) => {
        if (ix.some(i => s[i] === 'V')) return n + ix.filter(i => s[i] === 'T' || s[i] === 'L').length;
        const precisa = Math.max(0, 2 - ix.filter(i => s[i] === 'D' || s[i] === 'N').length);
        return n + ix.filter(i => s[i] === 'T').length + Math.max(0, ix.filter(i => s[i] === 'L').length - precisa);
      }, 0);
      if (cap < pedido) add('semana', 'impossivel', `Semana de ${dm(days[ix[0]].date)} a ${dm(days[ix[6]].date)}: com 2 DSR por pessoa, a equipe tem ${cap} dias de trabalho e o padrão pede ${pedido}.`,
        'Reduza o padrão nessa semana ou inclua mais funcionários nos filtros.');
    }

    // Domingos: mulher não trabalha 2 domingos seguidos (CLT art. 386). Em cada par de domingos seguidos, cada
    // mulher cobre no máximo um deles.
    const fem = employees.map(e => (e.sexo ?? e.sex) === 'F');
    const domingos = days.map((_, i) => i).filter(i => days[i].dow === 6 && required?.[i]);
    const podeDom = (pi, i) => sit[pi][i] === 'T' || sit[pi][i] === 'L';
    for (const i of domingos) {
      const j = i + 7;
      if (!required?.[j]) continue;
      const homens = k => employees.filter((_, pi) => !fem[pi] && podeDom(pi, k)).length;
      const mulheres = employees.filter((_, pi) => fem[pi] && (podeDom(pi, i) || podeDom(pi, j))).length;
      const pedido = required[i] + required[j], max = homens(i) + homens(j) + mulheres;
      if (pedido > max) add('domingo', 'impossivel', `Domingos ${dm(days[i].date)} e ${dm(days[j].date)}: pedem ${pedido} no total, mas só dá para cobrir ${max} (mulher não trabalha 2 domingos seguidos).`,
        'Inclua mais homens nos filtros ou reduza a cobertura do domingo.');
    }
  }
  return { ok: !conflitos.some(x => x.nivel === 'impossivel'), conflitos, dias, demanda, capacidade, required };
}

/** Cobertura alcançada, depois de gerar: por dia com pedido, quantos trabalham, quantos folgam e se atende. */
export function conferirCobertura(result, required, modo = 'minimo') {
  if (!required) return null;
  const { days, codes } = result, dias = [];
  days.forEach((d, i) => {
    const r = required[i];
    if (r == null) return;
    const trabalhando = codes.reduce((n, row) => n + (isWork(row[i]) ? 1 : 0), 0);
    const folga = codes.reduce((n, row) => n + (row[i] === 'F' || row[i] === 'H' ? 1 : 0), 0);
    const status = trabalhando < r ? 'falta' : modo === 'exato' && trabalhando > r ? 'sobra' : 'ok';
    dias.push({ i, key: d.key, date: d.date, dow: d.dow, pedido: r, trabalhando, folga, status });
  });
  return {
    modo, dias, porIndice: new Map(dias.map(x => [x.i, x])),
    atendidos: dias.filter(x => x.status === 'ok').length, total: dias.length,
    falta: dias.filter(x => x.status === 'falta'), sobra: dias.filter(x => x.status === 'sobra')
  };
}

/**
 * Preferências de folga que não foram atendidas (não conformidades), por pessoa: DSR em dias seguidos quando não
 * é permitido e folgas seguidas acima do limite. Dias sem operação não contam (a folga neles é obrigatória).
 */
export function conferirPreferencias(result, { consecutivas = 'juntas', maxSeguidas = 0, from = '', history = () => '', fixed = () => null } = {}) {
  const { days, codes, employees } = result, op = parseOps(result.ops || '1111111');
  const conta = i => days[i].inPeriod && days[i].key >= from;
  return employees.map((e, pi) => {
    const row = codes[pi], out = [];
    let run = 0;
    while (run < 7 && history(e.id, new Date(days[0].date.getFullYear(), days[0].date.getMonth(), days[0].date.getDate() - run - 1)) === 'F') run++;
    let inicio = -run;
    const fechar = fim => {
      const len = fim - inicio + 1, idx = [];
      for (let k = Math.max(0, inicio); k <= fim; k++) idx.push(k);
      if (len < 2 || !idx.some(conta) || !idx.some(k => op[days[k].dow])) return;
      const quando = `${dm(days[Math.max(0, inicio)].date)} a ${dm(days[fim].date)}`;
      if (consecutivas === 'proibir') out.push({ level: 'aviso', rule: 'folga-seguida', text: `DSR em ${len} dias seguidos (${quando}); as folgas seguidas não estão permitidas` });
      else if (maxSeguidas > 0 && len > maxSeguidas) out.push({ level: 'aviso', rule: 'folga-max', text: `${len} folgas seguidas (${quando}); o limite é ${maxSeguidas}` });
    };
    row.forEach((c, i) => {
      // Dia de referência fora do período sem lançamento gravado: inventado pelo gerador, não conta.
      if (c === 'F' && (days[i].inPeriod || fixed(e.id, days[i].key))) { if (!run) inicio = i; run++; }
      else { if (run) fechar(i - 1); run = 0; }
    });
    if (run) fechar(row.length - 1);
    return out;
  });
}

/** Folgas de cada pessoa no período: DSR, sábados e domingos de folga (equilíbrio entre os funcionários). */
export function resumoFolgas(result, from = '') {
  const { days, codes } = result;
  return codes.map(row => {
    let dsr = 0, sabados = 0, domingos = 0;
    days.forEach((d, i) => {
      if (!d.inPeriod || d.key < from || row[i] !== 'F') return;
      dsr++; if (d.dow === 5) sabados++; if (d.dow === 6) domingos++;
    });
    return { dsr, sabados, domingos };
  });
}
