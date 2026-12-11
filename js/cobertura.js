// Padrão de cobertura da tela Gerar escala: quantas pessoas trabalham em cada dia da semana, como quantidade
// mínima ("pelo menos"), exata ou máxima ("no máximo"). Também confere, ANTES de gerar, se a equipe consegue atender o padrão sem
// quebrar as regras obrigatórias (viabilidade) e, DEPOIS de gerar, o que foi alcançado em cada dia.
// Funções puras (sem DOM nem banco). Os padrões salvos ficam neste navegador, como os do Padrão de grupo.
import { holidayFor } from './holidays.js?v=20261205-1';
import { parseOps, isWork, vacationTarget, seed } from './scheduler.js?v=semana-14';
import { CHANGE_DATE, getDsrPolicy } from './schedule-policy.js?v=ciclo-14';
import { criarPadroesSalvos } from './padroes-salvos.js?v=modalidades';

export const DIAS_SEMANA = Object.freeze(['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']);
const DIAS_PLURAL = ['segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados', 'domingos'];
const NO_DIA = ['na segunda', 'na terça', 'na quarta', 'na quinta', 'na sexta', 'no sábado', 'no domingo'];
export const MODOS_COBERTURA = Object.freeze({ off: 'Sem padrão (só as regras)', minimo: 'Quantidade mínima', exato: 'Quantidade exata', maximo: 'Quantidade máxima' });
// Sinal mostrado junto do pedido na prévia: ≥ (mínima), = (exata), ≤ (máxima).
export const SINAL_COBERTURA = Object.freeze({ minimo: '≥', exato: '=', maximo: '≤' });
export const PRIORIDADES = Object.freeze({ nenhuma: 'Sem prioridade', sabado: 'Sábado', domingo: 'Domingo', fimdesemana: 'Sábado e domingo' });
export const CONSECUTIVAS = Object.freeze({ juntas: 'Preferir as 2 folgas juntas', indiferente: 'Tanto faz', proibir: 'Não permitir' });
export const COBERTURA_MAX = 500;

const pad = n => String(n).padStart(2, '0');
const dm = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
const inteiro = v => Math.min(COBERTURA_MAX, Math.max(0, Math.trunc(Number(v)) || 0));
const lista = nomes => nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0] || '';
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Forma única do padrão: { nome, modo: 'off'|'minimo'|'exato'|'maximo', dias: [Seg..Dom] } com inteiros de 0 a 500. */
export function normalizarCobertura(c = {}) {
  return {
    nome: String(c.nome ?? '').trim().slice(0, 60),
    modo: ['minimo', 'exato', 'maximo'].includes(c.modo) ? c.modo : 'off',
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
 * Viabilidade, antes de gerar: a equipe desta modalidade consegue atender o padrão e as preferências sem quebrar
 * as regras obrigatórias? Só usa a configuração recebida (nada de outra modalidade).
 * Retorna { ok, conflitos, dias, demanda, capacidade, required }. Cada conflito traz:
 *   tipo, categoria ('regra' = o pedido bate numa regra obrigatória; 'configuracao' = parâmetros incoerentes entre si;
 *   'preferencia' = preferência de folga impossível; 'info' = só explica), nivel ('impossivel' | 'info'), texto,
 *   regras (em conflito), funcionarios (afetados), dias ('dd/mm'), pedido (cobertura pedida), possivel (o máximo
 *   matematicamente possível) e sugestao (o que ajustar).
 * As regras obrigatórias nunca são flexibilizadas: o que não couber aparece aqui e marcado na prévia.
 */
export function verificarViabilidade({ employees, days, cobertura, ops = '1111111', fixed = () => null, history = () => '',
  holidayOff = true, policy = getDsrPolicy(), target = null, from = '', consecutivas = 'juntas', maxSeguidas = 0 }) {
  const c = normalizarCobertura(cobertura), op = parseOps(ops), conflitos = [], dias = [];
  const add = (tipo, categoria, texto, extra = {}) => conflitos.push({ tipo, categoria, nivel: categoria === 'info' ? 'info' : 'impossivel', texto,
    regras: [], funcionarios: [], dias: [], pedido: '', possivel: '', sugestao: '', ...extra });
  const sit = situacoes(employees, days, { fixed, holidayOff, op });
  const required = coberturaPorDia(c, days, { ops, from, holidayOff });
  const conta = i => days[i].inPeriod && days[i].key >= from;
  const periodo = days.map((_, i) => i).filter(i => days[i].inPeriod);
  const nome = e => e.nome ?? e.name ?? e.id;
  const semanal = policy.regime === 'semanal';
  const regraDsr = target ? `DSR do ciclo (${target}: ${semanal ? '1 por sábado e domingo' : 'dias × 2 ÷ 7'})` : semanal ? '2 DSR por semana (Portaria MTE 2.041/2026)' : 'DSR do período';
  const regraDomingo = '1 DSR em domingo por ciclo', regraMulher = 'mulher sem 2 domingos seguidos (CLT, art. 386)';
  // Dias do período em que vale a nova regra (em dezembro/2026, de 16 a 31): o alvo do ciclo e o DSR em domingo contam só eles.
  const periodoRegra = periodo.filter(i => days[i].date >= CHANGE_DATE), transicao = periodoRegra.length < periodo.length;
  const cicloNovo = periodoRegra.length > 0;
  let demanda = 0, capacidade = 0;

  // Folgas seguidas forçadas pelos dias sem operação (ex.: Seg–Sex deixa sábado e domingo de folga para todos).
  const semOp = [0, 1, 2, 3, 4, 5, 6].filter(i => !op[i]);
  let maiorSemOp = 0;
  for (let k = 0, run = 0; k < 14; k++) { run = op[k % 7] ? 0 : run + 1; maiorSemOp = Math.max(maiorSemOp, Math.min(run, 7)); }
  const nomesSemOp = lista(semOp.map(i => DIAS_PLURAL[i]));
  // Dias já trabalhados antes da grade (ex.: escala 6×1 até 13/12/2026): podem obrigar o DSR logo na 1ª semana, fora
  // do padrão ou do desenho escolhido (no máximo 6 dias seguidos; mulher não trabalha 2 domingos seguidos).
  if (days.length >= 7) {
    const inicio = days[0].date, primeiroDomingo = days.findIndex(d => d.dow === 6), antes = [];
    employees.forEach(e => {
      const { run, sundays } = seed(e.id, inicio, history), motivos = [];
      if (run >= 2 && run <= 6) {
        const ultimo = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 6 - run), desde = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() - run);
        motivos.push(`trabalhou de ${dm(desde)} a ${dm(new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() - 1))}, DSR até ${dm(ultimo)}`);
      } else if (run >= 7) motivos.push(`trabalhou os 7 dias antes de ${dm(inicio)}, DSR em ${dm(inicio)}`);
      if ((e.sexo ?? e.sex) === 'F' && sundays >= 1 && primeiroDomingo >= 0)
        motivos.push(`trabalhou no domingo ${dm(new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() - (inicio.getDay() || 7)))}, DSR no domingo ${dm(days[primeiroDomingo].date)}`);
      if (motivos.length) antes.push(`${nome(e)} (${motivos.join('; ')})`);
    });
    if (antes.length)
      add('historico', 'info', `Semana de ${dm(inicio)}: ${plural(antes.length, 'pessoa tem', 'pessoas têm')} DSR obrigatório por causa dos dias já lançados antes do ciclo e pode${antes.length === 1 ? '' : 'm'} sair do padrão nessa semana: ${antes.slice(0, 12).join('; ')}${antes.length > 12 ? `; e mais ${antes.length - 12}` : ''}.`,
        { regras: ['máximo de 6 dias seguidos de trabalho', regraMulher], funcionarios: antes.map(t => t.slice(0, t.indexOf(' ('))), sugestao: 'É a lei: o banco recusa 7 dias seguidos de trabalho. Nas semanas seguintes o padrão volta.' });
  }
  if (consecutivas === 'proibir' && semOp.some(i => semOp.includes((i + 1) % 7)))
    add('seguidas', 'preferencia', `Sem operação nos ${nomesSemOp}: todos ficam de folga nesses dias, e as folgas seguidas não podem ser evitadas neles.`,
      { regras: ['folgas seguidas: "Não permitir"'], funcionarios: ['todos'], sugestao: 'Marque um desses dias em "Dias de operação" ou escolha "Tanto faz" em "Folgas em dias seguidos".' });
  if (maxSeguidas > 0 && maiorSemOp > maxSeguidas)
    add('seguidas', 'preferencia', `Há ${maiorSemOp} dias seguidos sem operação, mais que o limite de ${maxSeguidas} folga(s) seguida(s).`,
      { regras: [`máximo de ${maxSeguidas} folga(s) seguida(s)`], funcionarios: ['todos'], sugestao: `Aumente o limite para ${maiorSemOp} ou marque um desses dias em "Dias de operação".` });

  if (c.modo !== 'off') {
    const sinal = { minimo: 'pelo menos', exato: 'exatamente', maximo: 'no máximo' }[c.modo];
    const pedidoSemOp = c.dias.flatMap((n, i) => n > 0 && !op[i] ? [i] : []);
    if (pedidoSemOp.length && c.modo !== 'maximo')
      add('operacao', 'configuracao', `O padrão pede ${lista(pedidoSemOp.map(i => plural(c.dias[i], 'pessoa', 'pessoas') + ' ' + NO_DIA[i]))}, mas ${pedidoSemOp.length === 1 ? 'esse dia está' : 'esses dias estão'} fora dos dias de operação desta modalidade: ninguém é escalado.`,
        { regras: ['dias de operação'], pedido: lista(pedidoSemOp.map(i => `${DIAS_SEMANA[i]}: ${c.dias[i]}`)), possivel: '0 (dia sem operação)',
          sugestao: `Marque ${lista(pedidoSemOp.map(i => DIAS_SEMANA[i]))} em "Dias de operação" ou deixe 0 no padrão.` });
    const feriados = periodo.filter(i => conta(i) && holidayOff && days[i].holiday && op[days[i].dow] && c.dias[days[i].dow] > 0);
    if (feriados.length)
      add('feriado', 'info', `Feriado ${lista(feriados.map(i => dm(days[i].date) + ' (' + days[i].holiday.nome + ')'))}: com "Feriado = folga geral" ninguém trabalha nesse dia e o padrão não é cobrado.`,
        { dias: feriados.map(i => dm(days[i].date)), sugestao: 'Para escalar gente no feriado, desmarque "Feriado = folga geral".' });

    // Dia a dia: quem pode trabalhar (livre ou com trabalho já fixado) contra o pedido.
    days.forEach((d, i) => {
      const r = required?.[i];
      if (r == null) return;
      demanda += r;
      const disponivel = sit.filter(s => s[i] === 'T' || s[i] === 'L').length, fixos = sit.filter(s => s[i] === 'T').length;
      const fora = employees.filter((_, pi) => ['V', 'D', 'H'].includes(sit[pi][i]));
      if (c.modo !== 'maximo' && disponivel < r) dias.push({ i, key: d.key, date: d.date, dow: d.dow, pedido: r, disponivel, ferias: sit.filter(s => s[i] === 'V').length, fora, tipo: 'falta' });
      else if (c.modo !== 'minimo' && fixos > r) dias.push({ i, key: d.key, date: d.date, dow: d.dow, pedido: r, disponivel: fixos, ferias: 0, fora: employees.filter((_, pi) => sit[pi][i] === 'T'), tipo: 'fixos' });
    });
    const faltam = dias.filter(x => x.tipo === 'falta'), fixos = dias.filter(x => x.tipo === 'fixos');
    if (faltam.length)
      add('dia', 'regra', `${plural(faltam.length, 'dia não tem', 'dias não têm')} gente suficiente: ` + faltam.slice(0, 8).map(x =>
        `${dm(x.date)} (${DIAS_SEMANA[x.dow]}) pede ${x.pedido} e só ${x.disponivel} pode${x.disponivel === 1 ? '' : 'm'} trabalhar${x.ferias ? ` (${x.ferias} de férias)` : ''}`).join('; ') + (faltam.length > 8 ? `; e mais ${faltam.length - 8}` : '') + '.',
        { regras: [faltam.some(x => x.ferias) && 'férias (o dia não muda)', faltam.some(x => x.fora.length > x.ferias) && 'folgas e feriados já lançados ou de folga geral'].filter(Boolean).concat(faltam.some(x => !x.fora.length) ? ['tamanho da equipe'] : []),
          funcionarios: [...new Set(faltam.flatMap(x => x.fora.map(nome)))],
          dias: faltam.map(x => dm(x.date)), pedido: lista([...new Set(faltam.map(x => `${sinal} ${x.pedido}`))]) + ' por dia', possivel: lista([...new Set(faltam.map(x => String(x.disponivel)))]) + ' por dia nesses dias',
          sugestao: `Reduza a cobertura desses dias (${lista([...new Set(faltam.map(x => DIAS_SEMANA[x.dow]))])}) ou inclua mais funcionários.` });
    if (fixos.length)
      add('dia', 'configuracao', `${plural(fixos.length, 'dia já tem', 'dias já têm')} mais trabalho fixado (ajustes manuais, lançamentos mantidos) do que a quantidade ${c.modo === 'exato' ? 'exata' : 'máxima'}: ` +
        fixos.slice(0, 8).map(x => `${dm(x.date)} tem ${x.disponivel} e pede ${x.pedido}`).join('; ') + '.',
        { regras: ['ajustes manuais e lançamentos mantidos (não mudam)'], funcionarios: [...new Set(fixos.flatMap(x => x.fora.map(nome)))], dias: fixos.map(x => dm(x.date)),
          pedido: lista([...new Set(fixos.map(x => `${sinal} ${x.pedido}`))]), possivel: `pelo menos ${Math.min(...fixos.map(x => x.disponivel))} (já fixados)`,
          sugestao: c.modo === 'exato' ? 'Use "Quantidade mínima" ou desfaça os ajustes manuais desses dias.' : 'Aumente o máximo desses dias ou desfaça os ajustes manuais.' });

    // Capacidade do período: dias que cada pessoa trabalha depois do DSR obrigatório, das férias e dos feriados.
    // Com o alvo do ciclo (sábados + domingos ou dias × 2 ÷ 7), esse número é fixo: cada pessoa trabalha todos os outros dias.
    const porPessoa = employees.map((e, pi) => {
      const s = sit[pi];
      let alvo;
      if (target) alvo = vacationTarget(target, periodoRegra.map(i => s[i] === 'V'), semanal ? periodoRegra.map(i => days[i].dow >= 5) : null);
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
      const pAlvo = target ? periodoRegra : periodo;
      const dsrFixo = pAlvo.filter(i => s[i] === 'D' || s[i] === 'N').length;
      const livresAntes = pAlvo.filter(i => !conta(i) && s[i] === 'L').length;
      const precisa = Math.max(0, alvo - dsrFixo - livresAntes);
      const depois = periodo.filter(conta);
      const trabalhoFixo = depois.filter(i => s[i] === 'T').length, livres = depois.filter(i => s[i] === 'L').length;
      return trabalhoFixo + Math.max(0, livres - precisa);
    });
    capacidade = porPessoa.reduce((a, b) => a + b, 0);
    const media = employees.length ? capacidade / employees.length : 0;
    const semanas = Math.max(1, periodo.filter(conta).length / 7);
    const regrasCap = [regraDsr, 'férias', 'feriados'];
    if (capacidade < demanda && c.modo !== 'maximo') {
      const falta = demanda - capacidade;
      add('capacidade', 'regra', `No período, a equipe tem ${capacidade} dias de trabalho depois das folgas obrigatórias (DSR, férias e feriados), e o padrão pede ${demanda}: faltam ${falta}.`,
        { regras: regrasCap, funcionarios: [`os ${employees.length} da modalidade`], pedido: `${demanda} pessoas-dia (${sinal} ${c.dias.join('/')} de Seg a Dom)`, possivel: `${capacidade} pessoas-dia (média de ${(capacidade / Math.max(1, periodo.filter(conta).length)).toFixed(1).replace('.', ',')} por dia)`,
          sugestao: `Inclua ${media ? `cerca de ${plural(Math.ceil(falta / media), 'funcionário', 'funcionários')}` : 'mais funcionários'} ou reduza o padrão em ${falta} pessoa-dia(s) no período (≈ ${Math.ceil(falta / semanas)} por semana).` });
    } else if (c.modo !== 'minimo' && capacidade > demanda) {
      const sobra = capacidade - demanda;
      add('sobra', 'regra', `Com o DSR de cada pessoa, a equipe soma ${capacidade} dias de trabalho no período e o padrão ${c.modo === 'exato' ? 'exato' : 'máximo'} permite ${demanda}: sobram ${sobra}. Folga além do DSR não é dada, então alguns dias ficam acima do padrão.`,
        { regras: [regraDsr + ': cada pessoa trabalha os demais dias'], funcionarios: [`os ${employees.length} da modalidade`], pedido: `${demanda} pessoas-dia (${sinal} ${c.dias.join('/')})`, possivel: `${capacidade} pessoas-dia (nem mais, nem menos)`,
          sugestao: `Use "Quantidade mínima", aumente o padrão em ≈ ${Math.ceil(sobra / semanas)} pessoa(s) por semana${media >= 1 && sobra >= media ? ` ou tire ${plural(Math.floor(sobra / media), 'funcionário', 'funcionários')} da modalidade` : ''}.` });
    } else if (c.modo === 'minimo' && capacidade > demanda)
      add('excesso', 'info', `Sobram ${capacidade - demanda} pessoas-dia acima do mínimo: cada pessoa trabalha todos os dias fora do DSR. O que sobra vai primeiro para os dias de maior pedido; os dias de menor pedido só passam do mínimo quando os outros já estão cheios.`,
        { pedido: `${demanda} pessoas-dia`, possivel: `${capacidade} pessoas-dia trabalhadas`, sugestao: 'Para não passar do número em nenhum dia, use "Quantidade máxima" ou "Quantidade exata" (a viabilidade avisa se não couber).' });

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
      const semana = `${dm(days[ix[0]].date)} a ${dm(days[ix[6]].date)}`;
      if (cap < pedido && c.modo !== 'maximo') add('semana', 'regra', `Semana de ${semana}: com 2 DSR por pessoa, a equipe tem ${cap} dias de trabalho e o padrão pede ${pedido}.`,
        { regras: ['2 DSR por semana (Portaria MTE 2.041/2026)'], dias: [semana], pedido: `${pedido} pessoas-dia na semana`, possivel: `${cap}`, sugestao: 'Reduza o padrão nessa semana ou inclua mais funcionários.' });
    }

    // 2 folgas por semana com o alvo do ciclo (sábados + domingos): nas semanas inteiras cada pessoa já usa 2 DSR; o que
    // sobra do alvo é exatamente o que ela folga nos dias de borda (semanas que cruzam o início ou o fim do ciclo). Com
    // férias no período o alvo muda por pessoa: a conferência fica de fora (a prévia mostra o resultado).
    const semanaParcial = w => { const ix = [0, 1, 2, 3, 4, 5, 6].map(k => w * 7 + k); return ix.some(i => days[i].inPeriod) && ix.some(i => !days[i].inPeriod); };
    const diasBorda = periodo.filter(i => semanaParcial(Math.floor(i / 7)));
    const pedidosBorda = diasBorda.filter(i => required?.[i] != null);
    if (semanal && target && !transicao && pedidosBorda.length && !sit.some(s => periodo.some(i => s[i] === 'V'))) {
      const livre = (s, i) => s[i] === 'L';
      let precisamFolgar = 0, cabemFolgas = 0;
      const folgasBorda = sit.map(s => {
        let cheias = 0;
        for (let w = 0; w < days.length / 7; w++) {
          const ix = [0, 1, 2, 3, 4, 5, 6].map(k => w * 7 + k);
          if (!semanaParcial(w) && ix.some(i => days[i].inPeriod)) cheias += Math.max(2, ix.filter(i => s[i] === 'D' || s[i] === 'N').length);
        }
        const resto = Math.max(0, target - cheias - diasBorda.filter(i => s[i] === 'D' || s[i] === 'N').length);
        const livres = diasBorda.filter(i => livre(s, i)), comPedido = livres.filter(i => required[i] != null);
        precisamFolgar += Math.max(0, Math.min(resto, livres.length) - (livres.length - comPedido.length));   // folgas que caem em dia com pedido
        cabemFolgas += Math.min(resto, comPedido.length);                                                  // folgas que podem cair em dia com pedido
        return resto;
      });
      const disp = i => sit.filter(s => s[i] === 'T' || s[i] === 'L').length;
      const folgaMin = pedidosBorda.reduce((n, i) => n + Math.max(0, disp(i) - required[i]), 0);   // máxima/exata: folgas necessárias
      const nomesBorda = pedidosBorda.map(i => `${dm(days[i].date)} (${DIAS_SEMANA[days[i].dow]})`);
      const porPessoa = lista([...new Set(folgasBorda)].sort((a, b) => a - b).map(String));
      const base = { regras: ['2 DSR por semana (Portaria MTE 2.041/2026)', regraDsr], funcionarios: [`os ${employees.length} da modalidade`], dias: nomesBorda };
      if (c.modo !== 'minimo' && folgaMin > cabemFolgas)
        add('borda', 'regra', `Dias das semanas que cruzam o ciclo (${lista(nomesBorda)}): com 2 DSR em cada semana inteira, cada pessoa tem ${porPessoa} DSR do ciclo para esses dias (${cabemFolgas} folgas no total), e o padrão ${c.modo === 'exato' ? 'exato' : 'máximo'} pede pelo menos ${folgaMin} folgas neles.`,
          { ...base, pedido: lista(pedidosBorda.map(i => `${dm(days[i].date)}: ${sinal} ${required[i]}`)), possivel: `no máximo ${cabemFolgas} folgas nesses dias (sobram ${folgaMin - cabemFolgas} pessoas trabalhando além do pedido)`,
            sugestao: `Aumente a quantidade ${c.modo === 'exato' ? 'exata' : 'máxima'} de ${lista([...new Set(pedidosBorda.map(i => DIAS_SEMANA[days[i].dow]))])} (≈ ${folgaMin - cabemFolgas} no total) ou use "Quantidade mínima".` });
      if (c.modo !== 'maximo' && precisamFolgar > folgaMin)
        add('borda', 'regra', `Dias das semanas que cruzam o ciclo (${lista(nomesBorda)}): com 2 DSR em cada semana inteira, cada pessoa ainda precisa folgar ${porPessoa} desses dias (${precisamFolgar} folgas), mas o padrão só permite ${folgaMin} folgas neles.`,
          { ...base, pedido: lista(pedidosBorda.map(i => `${dm(days[i].date)}: ${sinal} ${required[i]}`)), possivel: `${pedidosBorda.reduce((n, i) => n + disp(i), 0) - precisamFolgar} pessoas-dia trabalhando nesses dias`,
            sugestao: `Reduza o pedido de ${lista([...new Set(pedidosBorda.map(i => DIAS_SEMANA[days[i].dow]))])} nesses dias ou inclua mais funcionários.` });
    }

    // Domingos. Por pessoa, o máximo de domingos pedidos que ela pode trabalhar no ciclo: mulher nunca em 2 domingos
    // seguidos (CLT art. 386) e todos precisam de 1 DSR em domingo no ciclo (dentro do total de DSR).
    const fem = employees.map(e => (e.sexo ?? e.sex) === 'F');
    const todosDom = periodo.filter(i => days[i].dow === 6);
    const pedidos = todosDom.filter(i => required?.[i] > 0);
    const pedidoDom = pedidos.reduce((n, i) => n + required[i], 0);
    if (pedidos.length && c.modo !== 'maximo') {
      const maxDom = employees.map((e, pi) => {
        const s = sit[pi], pode = pedidos.filter(i => s[i] === 'T' || s[i] === 'L');
        const domRegra = todosDom.filter(i => days[i].date >= CHANGE_DATE);
        const temDsr = domRegra.some(i => s[i] === 'D' || s[i] === 'N');
        const folgaFora = domRegra.some(i => s[i] === 'L' && !(required?.[i] > 0));
        const precisa = cicloNovo && !temDsr && domRegra.some(i => s[i] === 'L') && !folgaFora ? 1 : 0;
        let max = pode.length - precisa;
        if (fem[pi]) {
          // Domingos não seguidos: escolhe da esquerda para a direita (ótimo numa fila de domingos).
          const d0 = days[todosDom[0]].date;
          let ultimo = history(e.id, new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - 7)) === 'T' ? todosDom[0] - 7 : -Infinity, n = 0;
          for (const i of todosDom) {
            if (s[i] === 'T') { if (pedidos.includes(i)) n++; ultimo = i; }
            else if (pode.includes(i) && i - ultimo > 7) { n++; ultimo = i; }
          }
          max = Math.min(max, n);
        }
        return Math.max(0, max);
      });
      const possivel = maxDom.reduce((a, b) => a + b, 0);
      if (pedidoDom > possivel) {
        const mulheres = employees.filter((_, pi) => fem[pi]).map(nome);
        add('domingo', 'regra', `Domingos: o padrão pede ${pedidoDom} pessoas-domingo no ciclo (${pedidos.length} domingos), mas o máximo possível é ${possivel}: todos precisam de 1 DSR em domingo${mulheres.length ? ' e mulher não trabalha 2 domingos seguidos' : ''}.`,
          { regras: [regraDomingo].concat(mulheres.length ? [regraMulher] : []), funcionarios: mulheres.length ? mulheres : [`os ${employees.length} da modalidade`],
            dias: pedidos.map(i => dm(days[i].date)), pedido: `${sinal} ${c.dias[6]} por domingo (${pedidoDom} no ciclo)`, possivel: `${possivel} no ciclo (≈ ${Math.floor(possivel / pedidos.length)} por domingo)`,
            sugestao: `Reduza a cobertura do domingo para ${Math.floor(possivel / pedidos.length)} ou inclua mais funcionários${mulheres.length ? ' (homens podem trabalhar domingos seguidos)' : ''}.` });
      } else {
        // Par de domingos seguidos: cada mulher cobre no máximo um deles.
        const podeDom = (pi, k) => sit[pi][k] === 'T' || sit[pi][k] === 'L';
        for (const i of pedidos) {
          const j = i + 7;
          if (!required?.[j]) continue;
          const homens = k => employees.filter((_, pi) => !fem[pi] && podeDom(pi, k)).length;
          const mulheres = employees.filter((_, pi) => fem[pi] && (podeDom(pi, i) || podeDom(pi, j)));
          const pedido = required[i] + required[j], max = homens(i) + homens(j) + mulheres.length;
          if (pedido > max) add('domingo', 'regra', `Domingos ${dm(days[i].date)} e ${dm(days[j].date)}: pedem ${pedido} no total, mas só dá para cobrir ${max} (mulher não trabalha 2 domingos seguidos).`,
            { regras: [regraMulher], funcionarios: mulheres.map(nome), dias: [dm(days[i].date), dm(days[j].date)], pedido: String(pedido), possivel: String(max),
              sugestao: 'Inclua mais homens ou reduza a cobertura do domingo.' });
        }
      }
    }
  }
  return { ok: !conflitos.some(x => x.nivel === 'impossivel'), conflitos, dias, demanda, capacidade, required };
}

/**
 * Cobertura alcançada, depois de gerar: por dia com pedido, quantos trabalham, quantos folgam e se atende.
 * status: 'falta' (abaixo do pedido, na mínima e na exata), 'sobra' (acima, na exata e na máxima) ou 'ok'.
 * acima: dias da quantidade mínima com gente além do mínimo (permitido; a prévia informa).
 */
export function conferirCobertura(result, required, modo = 'minimo') {
  if (!required) return null;
  const { days, codes } = result, dias = [];
  days.forEach((d, i) => {
    const r = required[i];
    if (r == null) return;
    const trabalhando = codes.reduce((n, row) => n + (isWork(row[i]) ? 1 : 0), 0);
    const folga = codes.reduce((n, row) => n + (row[i] === 'F' || row[i] === 'H' ? 1 : 0), 0);
    const status = trabalhando < r && modo !== 'maximo' ? 'falta' : trabalhando > r && modo !== 'minimo' ? 'sobra' : 'ok';
    dias.push({ i, key: d.key, date: d.date, dow: d.dow, pedido: r, trabalhando, folga, status });
  });
  return {
    modo, dias, porIndice: new Map(dias.map(x => [x.i, x])),
    atendidos: dias.filter(x => x.status === 'ok').length, total: dias.length,
    falta: dias.filter(x => x.status === 'falta'), sobra: dias.filter(x => x.status === 'sobra'),
    acima: modo === 'minimo' ? dias.filter(x => x.trabalhando > x.pedido) : []
  };
}

/**
 * Ajuste automático: quando o pedido não cabe inteiro nas regras, o que a escala gerada entregou nos dias fora do
 * pedido, agrupado por dia da semana: [{ dow, dia, pedido, status, alcancado ('4' ou '3 a 4'), dias: ['dd/mm'] }].
 */
export function resumirAjustes(cov) {
  if (!cov) return [];
  const grupos = new Map();
  for (const x of cov.dias) {
    if (x.status === 'ok') continue;
    const k = `${x.dow}|${x.pedido}|${x.status}`;
    if (!grupos.has(k)) grupos.set(k, { dow: x.dow, dia: DIAS_SEMANA[x.dow], pedido: x.pedido, status: x.status, valores: [], dias: [] });
    const g = grupos.get(k); g.valores.push(x.trabalhando); g.dias.push(dm(x.date));
  }
  return [...grupos.values()].sort((a, b) => a.dow - b.dow || a.pedido - b.pedido).map(({ valores, ...g }) => {
    const min = Math.min(...valores), max = Math.max(...valores);
    return { ...g, alcancado: min === max ? String(min) : `${min} a ${max}` };
  });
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
