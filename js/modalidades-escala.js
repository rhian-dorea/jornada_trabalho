// Modalidades da tela Gerar escala. Cada uma recebe SÓ a própria configuração e roda o próprio fluxo; nada de uma
// modalidade entra na outra:
//  - automatica: equipe dos filtros + modelo de operação + padrão de cobertura (mínima, exata ou máxima) +
//    distribuição das folgas;
//  - grupo: funcionários escolhidos + desenho do revezamento (Padrão de grupo) + distribuição das folgas do grupo.
// As duas usam as mesmas regras obrigatórias (scheduler.js: gerador, DSR da semana ou do ciclo conforme a regra de
// DSR escolhida, conferência) e o mesmo otimizador (otimizador-escala.js). Funções puras (sem DOM nem banco).
import { buildPeriodDays, generateSchedule, buildSchedule, applyPeriodGoal, fitCycleTarget, parseOps } from './scheduler.js?v=visao-mensal';
import { getDsrPolicy, periodRanges, generationTarget } from './schedule-policy.js?v=ciclo-mes';
import { normalizarCobertura, coberturaPorDia, verificarViabilidade } from './cobertura.js?v=ciclo-mes';
import { otimizarEscala } from './otimizador-escala.js?v=ciclo-mes';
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

// Escolha entre tentativas na ordem de prioridade: regra obrigatória quebrada → pessoas-dia fora da cobertura →
// custo (preferências e desenho). Só o custo somado poderia trocar um dia abaixo do mínimo por menos desvios do desenho.
function melhorTentativa(montar, seed, n) {
  let melhor = null, menor = Infinity, chave = null, t = 0;
  const inicio = Date.now();
  const pior = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  for (; t < Math.max(1, n); t++) {
    const r = montar(seed * 97 + t);
    const custo = r.lista.reduce((s, v) => s + (v.result.otimizacao?.custoFinal ?? 0), 0);
    const k = [r.lista.filter(v => v.result.otimizacao?.quebraRegra).length, r.lista.reduce((s, v) => s + (v.result.otimizacao?.coberturaFora ?? 0), 0), custo];
    if (!chave || pior(k, chave) < -1e-6) { melhor = r; menor = custo; chave = k; }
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
  const days = buildPeriodDays(start, end), target = generationTarget(start, end, policy);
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
 * Linha do desenho e deslocamento de cada funcionário do grupo. Automático: o funcionário k segue a linha
 * k mod pessoas; quem repete uma linha começa uma semana depois (as folgas não caem todas juntas).
 * linhas: escolha manual opcional ({ [id]: índice da linha }).
 * separar: quem segue a mesma linha não folga no mesmo dia. Cada um que repete a linha recebe o deslocamento (em
 * dias) que menos coincide com as folgas de quem já segue essa linha; empate fica com semanas inteiras (mantém o
 * dia da semana) e depois com o menor deslocamento. A forma da linha não muda, só onde ela começa.
 * porEquipe: cada linha é uma equipe e todos da equipe seguem os mesmos dias (sem deslocamento; separar não vale).
 * Retorna [{ linha, desloc (dias), semana, coincidem (folgas que ainda caem junto de alguém da linha, por semana do desenho) }].
 */
/**
 * Linha (ou equipe) automática de cada funcionário, sem escolha manual. Por pessoa: na ordem (o 1º na linha 1, o 2º
 * na linha 2...). Por equipe: pelo setor/equipe do cadastro, em ordem alfabética (o 1º setor na Equipe 1, o 2º na
 * Equipe 2...), para que todos do mesmo setor fiquem na mesma equipe e folguem juntos; com mais setores que equipes,
 * os setores dão a volta. Sem setor no cadastro: na ordem, como por pessoa.
 */
export function linhasAutomaticas(padrao, employees, { porEquipe = false } = {}) {
  const pessoas = normalizarPadrao(padrao).pessoas, setor = e => String(e.equipe ?? e.team ?? '').trim();
  const setores = porEquipe ? [...new Set(employees.map(setor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')) : [];
  return employees.map((e, k) => porEquipe && setor(e) ? setores.indexOf(setor(e)) % pessoas : k % pessoas);
}

export function atribuirLinhas(padrao, employees, linhas = {}, { separar = false, porEquipe = false } = {}) {
  const p = normalizarPadrao(padrao), tam = p.semanas * 7, usos = new Map(), auto = linhasAutomaticas(p, employees, { porEquipe });
  const ocupado = new Map();   // linha → folgas por posição do desenho de quem já segue a linha
  return employees.map((e, k) => {
    const escolhida = Number.isInteger(linhas?.[e.id]) && linhas[e.id] >= 0 && linhas[e.id] < p.pessoas ? linhas[e.id] : auto[k];
    const vez = usos.get(escolhida) || 0;
    usos.set(escolhida, vez + 1);
    let desloc = porEquipe ? 0 : (vez % p.semanas) * 7, coincidem = 0;
    if (separar && !porEquipe) {
      const folgas = [...p.dias[escolhida]].flatMap((c, j) => c === '0' ? [j] : []);
      const occ = ocupado.get(escolhida) || new Array(tam).fill(0);
      const posicoes = s => folgas.map(j => ((j - s) % tam + tam) % tam);
      const candidatos = [desloc, ...Array.from({ length: p.semanas }, (_, w) => w * 7).filter(s => s !== desloc),
        ...Array.from({ length: tam }, (_, s) => s).filter(s => s % 7)];
      let melhor = null;
      for (const s of candidatos) {
        const sc = posicoes(s).reduce((n, q) => n + occ[q], 0);
        if (!melhor || sc < melhor.sc) melhor = { s, sc };
        if (!sc) break;
      }
      desloc = melhor.s; coincidem = melhor.sc;
      for (const q of posicoes(desloc)) occ[q]++;
      ocupado.set(escolhida, occ);
    }
    return { linha: escolhida, desloc, semana: Math.floor(desloc / 7), coincidem };
  });
}

/**
 * Padrão de grupo. employees: SÓ os funcionários escolhidos nesta modalidade (são os únicos na prévia e na
 * publicação). padrao: desenho (padrao-grupo.js); inicio: semana do desenho no 1º dia da grade; linhas: escolha
 * manual da linha de cada funcionário (opcional). O desenho é seguido sempre que as regras deixam; o que precisou
 * mudar para cumprir as regras (DSR do ciclo, 1 DSR em domingo, 7 dias seguidos, mulher em 2 domingos seguidos,
 * férias, feriados) aparece em desvios. Retorna como gerarAutomatica, mais { padrao, atribuicao, desenho, desvios }.
 * porEquipe: as linhas do desenho são equipes (Equipe 1, Equipe 2...) com os dias de trabalho da equipe; cada
 * funcionário é de uma equipe (linhas) e todos da equipe seguem os mesmos dias, sem deslocamento entre eles.
 * minimo: pessoas trabalhando no mínimo em cada dia da semana ([Seg..Dom], 0 = sem mínimo). Vem logo depois das
 * regras obrigatórias: o desenho muda onde for preciso para nenhum dia ficar abaixo do mínimo.
 */
export function gerarPorGrupo({ employees, padrao, inicio = 0, linhas = {}, separar: separarPedido = false, porEquipe = false, minimo = null, start, end, prefs = {}, fixed = () => null, history = () => '',
  holidayOff = true, policy = getDsrPolicy(), from = '', seed = 0, tentativas = tentativasPara(employees.length) }) {
  const pd = normalizarPadrao(padrao), p = { ...PREFERENCIAS_GRUPO, ...prefs }, ops = '1111111';
  const days = buildPeriodDays(start, end), target = generationTarget(start, end, policy), tam = pd.semanas * 7;
  // Mínimo de pessoas trabalhando: quantidade mínima por dia da semana (feriado com "folga geral" não tem pedido).
  const cob = normalizarCobertura({ modo: Array.isArray(minimo) && minimo.some(v => +v > 0) ? 'minimo' : 'off', dias: minimo || [] });
  const required = coberturaPorDia(cob, days, { ops, from, holidayOff });
  const separar = separarPedido && !porEquipe, rotulo = porEquipe ? 'Equipe' : 'Pessoa';
  const atribuicao = atribuirLinhas(pd, employees, linhas, { separar, porEquipe });
  const desenho = (pi, i) => {
    const d = days[i];
    if (!d.inPeriod || d.key < from) return null;
    const a = atribuicao[pi];
    return pd.dias[a.linha][(i + inicio * 7 + a.desloc) % tam] === '1' ? 'T' : 'F';
  };
  // Separar: grupos de quem segue a mesma linha (o otimizador evita folga no mesmo dia dentro de cada grupo).
  const porLinha = pd.dias.map((_, k) => atribuicao.flatMap((a, pi) => a.linha === k ? [pi] : [])).filter(g => g.length > 1);
  const mesmaLinha = separar ? porLinha : [];
  // Por equipe: quem é da mesma equipe folga junto; os ajustes que as regras pedem caem, se possível, no mesmo dia.
  const equipes = porEquipe ? porLinha : [];
  const feas = verificarViabilidade({ employees, days, cobertura: cob, ops, fixed, history, holidayOff, policy, target, from,
    consecutivas: p.consecutivas, maxSeguidas: p.maxSeguidas });
  // No grupo, quem passa do mínimo é o desenho (não há "excesso" a reduzir).
  feas.conflitos = feas.conflitos.filter(c => c.tipo !== 'excesso');
  // Desenho fora das regras: não impede gerar (a escala é ajustada para cumprir a regra), mas fica explicado.
  const analise = analisarPadrao(pd, { semanal: policy.regime !== 'ciclo' });
  const nomes = linha => employees.filter((_, pi) => atribuicao[pi].linha === linha).map(e => e.nome ?? e.name ?? e.id);
  for (const texto of analise.erros.concat(analise.avisos)) {
    const k = Number((texto.match(/^Pessoa (\d+)/) || [])[1]) - 1;
    feas.conflitos.push({ tipo: 'desenho', categoria: 'info', nivel: 'info', texto: `Desenho: ${texto.replace(/^Pessoa (\d+)/, `${rotulo} $1`)} A escala gerada muda o mínimo de dias para cumprir a regra.`,
      regras: [], funcionarios: k >= 0 ? nomes(k) : [], dias: [], pedido: '', possivel: '', sugestao: 'Ajuste o desenho se quiser seguir à risca.' });
  }
  pd.dias.forEach((linha, k) => {
    if (analise.domingos[k] && employees.some((e, pi) => atribuicao[pi].linha === k && (e.sexo ?? e.sex) === 'F'))
      feas.conflitos.push({ tipo: 'desenho', categoria: 'info', nivel: 'info', texto: `Desenho: a ${rotulo} ${k + 1} trabalha em 2 domingos seguidos; para as mulheres ${porEquipe ? 'dessa equipe' : 'dessa linha'}, um desses domingos vira DSR (CLT, art. 386).`,
        regras: ['mulher sem 2 domingos seguidos (CLT, art. 386)'], funcionarios: nomes(k).filter(n => employees.find(e => (e.nome ?? e.name ?? e.id) === n && (e.sexo ?? e.sex) === 'F')),
        dias: [], pedido: '', possivel: '', sugestao: (porEquipe ? 'Mude o desenho do domingo dessa equipe' : 'Escolha um homem para essa linha ou mude o desenho do domingo') + '.' });
  });
  // Separar: a linha não tem dias de folga diferentes para todos (ex.: 4 pessoas numa linha com 2 folgas por semana).
  if (separar) pd.dias.forEach((linha, k) => {
    const sobra = atribuicao.reduce((n, a) => n + (a.linha === k ? a.coincidem : 0), 0);
    if (sobra) feas.conflitos.push({ tipo: 'separar', categoria: 'preferencia', nivel: 'aviso',
      texto: `Pessoa ${k + 1}: ${nomes(k).length} funcionários seguem esta linha e ela tem ${[...linha].filter(c => c === '0').length} folga(s) a cada ${pd.semanas * 7} dias; não há dias diferentes para todos, e ${sobra} folga(s) por repetição do desenho caem no mesmo dia que a de outro da linha.`,
      regras: [], funcionarios: nomes(k), dias: [], pedido: 'folgas em dias diferentes para quem segue a mesma linha',
      possivel: `até ${Math.floor(pd.semanas * 7 / Math.max(1, [...linha].filter(c => c === '0').length))} funcionário(s) por linha sem coincidir`,
      sugestao: 'Distribua os funcionários entre mais linhas do desenho (aumente as pessoas do desenho) ou escolha a linha de cada um.' });
  });
  if (employees.length < pd.pessoas)
    feas.conflitos.push({ tipo: 'desenho', categoria: 'info', nivel: 'info', texto: `O desenho tem ${pd.pessoas} ${porEquipe ? 'equipes' : 'pessoas'} e foram escolhidos ${employees.length} funcionário(s): ${porEquipe ? 'as equipes' : 'as linhas'} ${Array.from({ length: pd.pessoas - employees.length }, (_, j) => employees.length + j + 1).join(', ')} ficam sem ninguém.`,
      regras: [], funcionarios: [], dias: [], pedido: '', possivel: '', sugestao: 'Escolha mais funcionários ou diminua as pessoas do desenho.' });
  const enforced = periodRanges(start, end, 'enforced', policy);
  const montar = semente => {
    // Com mínimo por dia, as tentativas ímpares primeiro atendem o mínimo sem olhar o desenho (como a Escala
    // automática) e só depois se aproximam do desenho; a 2ª etapa não troca dia atendido por desenho (o mínimo pesa
    // mais). Partir sempre do desenho prende a busca em dias abaixo do mínimo que dá para atender (ex.: o domingo
    // em que as duas linhas de folga de domingo coincidem).
    const livre = required && semente % 2 === 1;
    const opts = { employees, start, end, ops, consecutivas: p.consecutivas, required, seed: semente, holidayOff, minPerDay: 0, fixed, history, policy, desenho: livre ? null : desenho };
    const comum = { required, modo: 'minimo', excesso: false, fixed, history, policy, from, seed: semente, consecutivas: p.consecutivas, maxSeguidas: p.maxSeguidas,
      prioridade: 'nenhuma', alternar: false };
    const tune = (r, protect = []) => {
      const base = livre ? otimizarEscala(r, { ...comum, protect: [...enforced, ...protect], equilibrarDias: true, equilibrarFds: true }) : r;
      return otimizarEscala(base, { ...comum, protect: [...enforced, ...protect], desenho, mesmaLinha, equipes, equilibrarDias: false, equilibrarFds: p.equilibrarFds });
    };
    return { opts, ...variantes({ opts, start, end, policy, target, tune }) };
  };
  const melhor = melhorTentativa(montar, seed, tentativas);
  return { modalidade: 'grupo', days, target, required, cobertura: required ? cob : null, prefs: p, ops: parseOps(ops), feas, padrao: pd, atribuicao, desenho, separar, porEquipe, mesmaLinha, equipes,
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
