// Modalidades da tela Gerar escala. Cada uma recebe SÓ a própria configuração e roda o próprio fluxo; nada de uma
// modalidade entra na outra:
//  - automatica: equipe dos filtros + modelo de operação + padrão de cobertura (mínima, exata ou máxima) +
//    distribuição das folgas;
//  - grupo: funcionários escolhidos + desenho do revezamento (Padrão de grupo) + distribuição das folgas do grupo.
// As duas usam as mesmas regras obrigatórias (scheduler.js: gerador, DSR exato do ciclo, conferência) e o mesmo
// otimizador (otimizador-escala.js). Funções puras (sem DOM nem banco).
import { buildPeriodDays, generateSchedule, buildSchedule, applyPeriodGoal, fitCycleTarget, parseOps } from './scheduler.js?v=modalidades';
import { getDsrPolicy, periodRanges, activeCycleTarget } from './schedule-policy.js?v=analise-ciclo';
import { normalizarCobertura, coberturaPorDia, verificarViabilidade } from './cobertura.js?v=modalidades';
import { otimizarEscala } from './otimizador-escala.js?v=modalidades';
import { normalizarPadrao, analisarPadrao } from './padrao-grupo.js?v=modalidades';

export const MODALIDADES = Object.freeze({ automatica: 'Escala automática', grupo: 'Padrão de grupo' });
export const PREFERENCIAS_AUTOMATICA = Object.freeze({ consecutivas: 'juntas', maxSeguidas: 0, prioridade: 'nenhuma', equilibrarDias: true,
  equilibrarFds: true, alternar: true, preservar: false });
// No grupo o desenho decide os dias: sem espalhar folgas nem alternar dias da semana.
export const PREFERENCIAS_GRUPO = Object.freeze({ consecutivas: 'indiferente', maxSeguidas: 0, prioridade: 'nenhuma', equilibrarDias: false,
  equilibrarFds: false, alternar: false, preservar: false });

const pad = n => String(n).padStart(2, '0');
const dm = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
// Várias tentativas (ordens diferentes das pessoas) para fugir de mínimos locais; fica a de menor custo. Para na
// primeira que atende toda a cobertura sem quebrar regra. Equipes grandes fazem menos tentativas (e há um limite de
// tempo) para a tela não travar.
export const tentativasPara = n => n <= 20 ? 6 : n <= 50 ? 3 : 1;
const LIMITE_MS = 4000;

// Versões da escala: "Só a lei" × "Meta da empresa" no ciclo de dezembro/2026 (meta ligada, regime semanal);
// nos outros ciclos, uma escala só.
function variantes({ opts, start, end, policy, target, tune }) {
  const fit = (r, protect = []) => target ? fitCycleTarget(r, target, { fixed: opts.fixed, history: opts.history, protect, policy }) : r;
  const goals = periodRanges(start, end, 'company').filter(r => r.from.getFullYear() === 2026 && r.from.getMonth() === 11 && r.from.getDate() === 16);
  if (goals.length && policy.regime === 'semanal' && policy.metaDez !== 'off') {
    const law = tune(fit({ ...generateSchedule(opts), added: 0 }));
    const meta = tune(fit(applyPeriodGoal(law, goals, opts.fixed), goals), goals);
    return { lista: [{ name: 'Só a lei (4 DSR em 16–31)', short: 'so-a-lei', result: law }, { name: 'Meta da empresa (5 DSR em 16–31)', short: 'meta-empresa', result: meta }],
      ativa: policy.metaDez === 'obrigatoria' ? 1 : 0, comparar: true };
  }
  return { lista: [{ name: 'Escala', short: 'escala', result: tune(fit(buildSchedule(opts))) }], ativa: 0, comparar: false };
}

function melhorTentativa(montar, seed, n) {
  let melhor = null, menor = Infinity, t = 0;
  const inicio = Date.now();
  for (; t < Math.max(1, n); t++) {
    const r = montar(seed * 97 + t);
    const custo = r.lista.reduce((s, v) => s + (v.result.otimizacao?.custoFinal ?? 0), 0);
    if (custo < menor - 1e-6) { melhor = r; menor = custo; }
    const pronta = r.lista.every(v => !v.result.otimizacao?.coberturaFora && !v.result.otimizacao?.quebraRegra);
    if (pronta || Date.now() - inicio > LIMITE_MS) { t++; break; }
  }
  return { ...melhor, custo: menor, tentativas: t };
}

/**
 * Escala automática. employees: equipe dos filtros desta modalidade. ops: dias de operação (modelo).
 * cobertura: { modo: 'off'|'minimo'|'exato'|'maximo', dias: [Seg..Dom] }. prefs: distribuição das folgas.
 * fixed/history: ajustes, férias e lançamentos (a tela monta). Retorna { lista (versões), ativa, comparar, feas,
 * required, cobertura, prefs, ops, days, target, opts, custo }.
 */
export function gerarAutomatica({ employees, start, end, ops = '1111110', cobertura, prefs = {}, fixed = () => null, history = () => '',
  holidayOff = true, policy = getDsrPolicy(), from = '', seed = 0, tentativas = tentativasPara(employees.length) }) {
  const p = { ...PREFERENCIAS_AUTOMATICA, ...prefs }, cob = normalizarCobertura(cobertura), op = parseOps(ops);
  const days = buildPeriodDays(start, end), target = activeCycleTarget(start, end, policy);
  const required = coberturaPorDia(cob, days, { ops: op, from, holidayOff });
  const feas = verificarViabilidade({ employees, days, cobertura: cob, ops: op, fixed, history, holidayOff, policy, target, from,
    consecutivas: p.consecutivas, maxSeguidas: p.maxSeguidas });
  const enforced = periodRanges(start, end, 'enforced', policy);
  const montar = semente => {
    const opts = { employees, start, end, ops: op, consecutivas: p.consecutivas, required, seed: semente, holidayOff, minPerDay: 0, fixed, history, policy };
    const tune = (r, protect = []) => otimizarEscala(r, { required, modo: cob.modo, fixed, history, policy, from,
      protect: [...enforced, ...protect], seed: semente, consecutivas: p.consecutivas, maxSeguidas: p.maxSeguidas, prioridade: p.prioridade,
      equilibrarDias: p.equilibrarDias, equilibrarFds: p.equilibrarFds, alternar: p.alternar });
    return { opts, ...variantes({ opts, start, end, policy, target, tune }) };
  };
  return { modalidade: 'automatica', days, target, required, cobertura: cob, prefs: p, ops: op, feas, ...melhorTentativa(montar, seed, tentativas) };
}

/**
 * Linha do desenho e semana de início de cada funcionário do grupo. Automático: o funcionário k segue a linha
 * k mod pessoas; quem repete uma linha começa uma semana depois (as folgas não caem todas juntas).
 * linhas: escolha manual opcional ({ [id]: índice da linha }).
 */
export function atribuirLinhas(padrao, employees, linhas = {}) {
  const p = normalizarPadrao(padrao), usos = new Map();
  return employees.map((e, k) => {
    const escolhida = Number.isInteger(linhas?.[e.id]) && linhas[e.id] >= 0 && linhas[e.id] < p.pessoas ? linhas[e.id] : k % p.pessoas;
    const vez = usos.get(escolhida) || 0;
    usos.set(escolhida, vez + 1);
    return { linha: escolhida, semana: vez % p.semanas };
  });
}

/**
 * Padrão de grupo. employees: SÓ os funcionários escolhidos nesta modalidade (são os únicos na prévia e na
 * publicação). padrao: desenho (padrao-grupo.js); inicio: semana do desenho no 1º dia da grade; linhas: escolha
 * manual da linha de cada funcionário (opcional). O desenho é seguido sempre que as regras deixam; o que precisou
 * mudar para cumprir as regras (DSR do ciclo, 1 DSR em domingo, 7 dias seguidos, mulher em 2 domingos seguidos,
 * férias, feriados) aparece em desvios. Retorna como gerarAutomatica, mais { padrao, atribuicao, desenho, desvios }.
 */
export function gerarPorGrupo({ employees, padrao, inicio = 0, linhas = {}, start, end, prefs = {}, fixed = () => null, history = () => '',
  holidayOff = true, policy = getDsrPolicy(), from = '', seed = 0, tentativas = tentativasPara(employees.length) }) {
  const pd = normalizarPadrao(padrao), p = { ...PREFERENCIAS_GRUPO, ...prefs }, ops = '1111111';
  const days = buildPeriodDays(start, end), target = activeCycleTarget(start, end, policy), tam = pd.semanas * 7;
  const atribuicao = atribuirLinhas(pd, employees, linhas);
  const desenho = (pi, i) => {
    const d = days[i];
    if (!d.inPeriod || d.key < from) return null;
    const a = atribuicao[pi];
    return pd.dias[a.linha][(i + (inicio + a.semana) * 7) % tam] === '1' ? 'T' : 'F';
  };
  const feas = verificarViabilidade({ employees, days, cobertura: { modo: 'off' }, ops, fixed, history, holidayOff, policy, target, from,
    consecutivas: p.consecutivas, maxSeguidas: p.maxSeguidas });
  // Desenho fora das regras: não impede gerar (a escala é ajustada para cumprir a regra), mas fica explicado.
  const analise = analisarPadrao(pd, { semanal: policy.regime !== 'ciclo' });
  const nomes = linha => employees.filter((_, pi) => atribuicao[pi].linha === linha).map(e => e.nome ?? e.name ?? e.id);
  for (const texto of analise.erros.concat(analise.avisos)) {
    const k = Number((texto.match(/^Pessoa (\d+)/) || [])[1]) - 1;
    feas.conflitos.push({ tipo: 'desenho', categoria: 'info', nivel: 'info', texto: `Desenho: ${texto} A escala gerada muda o mínimo de dias para cumprir a regra.`,
      regras: [], funcionarios: k >= 0 ? nomes(k) : [], dias: [], pedido: '', possivel: '', sugestao: 'Ajuste o desenho se quiser seguir à risca.' });
  }
  pd.dias.forEach((linha, k) => {
    if (analise.domingos[k] && employees.some((e, pi) => atribuicao[pi].linha === k && (e.sexo ?? e.sex) === 'F'))
      feas.conflitos.push({ tipo: 'desenho', categoria: 'info', nivel: 'info', texto: `Desenho: a Pessoa ${k + 1} trabalha em 2 domingos seguidos; para as mulheres dessa linha, um desses domingos vira DSR (CLT, art. 386).`,
        regras: ['mulher sem 2 domingos seguidos (CLT, art. 386)'], funcionarios: nomes(k).filter(n => employees.find(e => (e.nome ?? e.name ?? e.id) === n && (e.sexo ?? e.sex) === 'F')),
        dias: [], pedido: '', possivel: '', sugestao: 'Escolha um homem para essa linha ou mude o desenho do domingo.' });
  });
  if (employees.length < pd.pessoas)
    feas.conflitos.push({ tipo: 'desenho', categoria: 'info', nivel: 'info', texto: `O desenho tem ${pd.pessoas} pessoas e foram escolhidos ${employees.length} funcionário(s): as linhas ${Array.from({ length: pd.pessoas - employees.length }, (_, j) => employees.length + j + 1).join(', ')} ficam sem ninguém.`,
      regras: [], funcionarios: [], dias: [], pedido: '', possivel: '', sugestao: 'Escolha mais funcionários ou diminua as pessoas do desenho.' });
  const enforced = periodRanges(start, end, 'enforced', policy);
  const montar = semente => {
    const opts = { employees, start, end, ops, consecutivas: p.consecutivas, required: null, seed: semente, holidayOff, minPerDay: 0, fixed, history, policy, desenho };
    const tune = (r, protect = []) => otimizarEscala(r, { required: null, fixed, history, policy, from, protect: [...enforced, ...protect], seed: semente, desenho,
      consecutivas: p.consecutivas, maxSeguidas: p.maxSeguidas, prioridade: 'nenhuma', equilibrarDias: false, equilibrarFds: p.equilibrarFds, alternar: false });
    return { opts, ...variantes({ opts, start, end, policy, target, tune }) };
  };
  const melhor = melhorTentativa(montar, seed, tentativas);
  return { modalidade: 'grupo', days, target, required: null, cobertura: null, prefs: p, ops: parseOps(ops), feas, padrao: pd, atribuicao, desenho,
    desvios: melhor.lista.map(v => desviosDoDesenho(v.result, desenho)), ...melhor };
}

/** Dias em que a escala gerada ficou diferente do desenho (por pessoa): [{ i, key, data, desenhado, gerado }]. */
export function desviosDoDesenho(result, desenho) {
  return result.codes.map((row, pi) => row.flatMap((c, i) => {
    const want = desenho(pi, i);
    if (!want || (c !== 'T' && c !== 'F') || c === want) return [];
    return [{ i, key: result.days[i].key, data: dm(result.days[i].date), desenhado: want, gerado: c }];
  }));
}
