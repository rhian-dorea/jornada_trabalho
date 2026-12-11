// Otimização da escala gerada (tela Gerar escala). Troca o DSR e um dia de trabalho de UMA MESMA pessoa para
// atender o padrão de cobertura e as preferências de folga, sem mudar a quantidade de DSR de ninguém:
// no regime semanal a troca fica dentro da mesma semana (continua com 2 DSR); no regime por ciclo, dentro do ciclo.
// Prioridades (pesos): regras obrigatórias (7 dias seguidos, mulher em 2 domingos seguidos, 1 DSR em domingo no
// ciclo, metas que bloqueiam) >> folgas seguidas proibidas e limite de folgas seguidas >> modalidade de cobertura
// (mínima, exata ou máxima) >> desenho do Padrão de grupo >> menos gente além do mínimo nos dias de menor pedido
// >> folgas equilibradas >> preferências adicionais (prioridade de sábado/domingo, folgas juntas).
// Uma troca só é aceita se melhora o total; nunca cria uma quebra de regra obrigatória para ganhar preferência.
// Não mexe em dias fixados (ajustes manuais, férias, lançamentos mantidos), feriados, dias sem operação (que são
// sempre folga), dias antes de "Publicar a partir de" nem dias anteriores a 14/12/2026. Função pura.
import { holidayFor } from './holidays.js?v=20261205-1';
import { isWork, parseOps, seed as historico, shuffled, ciclosDaGrade, faltaDomingoDsr } from './scheduler.js?v=semana-14';
import { CHANGE_DATE, getDsrPolicy } from './schedule-policy.js?v=ciclo-14';

export const PESOS = Object.freeze({
  regra: 1e6, proibida: 1e4, cobertura: 1000, domingos: 800, desenho: 300, semanaSeis: 250, seisSeguidos: 40, desenhoPerto: 10,
  excesso: 40, mesmoDia: 100, equipe: 400, fds: 2, alternar: 1, equilibrio: 1, prioridade: 2, juntas: 2
});
const DIAS_PRIORIDADE = { sabado: [5], domingo: [6], fimdesemana: [5, 6] };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * result: escala de generateSchedule/fitCycleTarget. Opções:
 *  required (pessoas pedidas por dia da grade, cobertura.js) e modo ('minimo' | 'exato' | 'maximo');
 *  excesso: na quantidade mínima, pesa o que passa do mínimo (false no Padrão de grupo: lá o desenho decide);
 *  desenho(pi, i) → 'T'|'F'|null: dias desenhados no Padrão de grupo (seguidos sempre que as regras deixam);
 *  mesmaLinha: grupos de pessoas (índices) que não devem folgar no mesmo dia (Padrão de grupo, mesma linha);
 *  equipes: grupos de pessoas (índices) que folgam juntas (Padrão de grupo por equipe);
 *  consecutivas ('juntas' | 'indiferente' | 'proibir'), maxSeguidas (0 = sem limite);
 *  prioridade ('nenhuma' | 'sabado' | 'domingo' | 'fimdesemana');
 *  equilibrarDias (folgas espalhadas pelo período), equilibrarFds (sábados e domingos de folga iguais entre as
 *  pessoas), alternar (cada pessoa folga em dias da semana diferentes);
 *  fixed, history, policy, protect (metas por período que não podem cair), from, seed, maxPassadas.
 */
export function otimizarEscala(result, o = {}) {
  const { required = null, modo = 'minimo', fixed = () => null, history = () => '', policy = getDsrPolicy(), protect = [], from = '',
    consecutivas = 'juntas', maxSeguidas = 0, prioridade = 'nenhuma', equilibrarDias = true, equilibrarFds = true, alternar = true,
    desenho = null, mesmaLinha = [], equipes = [], excesso: pesarExcesso = true, seed = 0, maxPassadas = 30 } = o;
  const { days, employees } = result, n = days.length, op = parseOps(result.ops || '1111111'), P = PESOS;
  const codes = result.codes.map(row => [...row]);
  const sundayLimit = policy.comercio ? 3 : 4, preferidos = DIAS_PRIORIDADE[prioridade] || [];
  const conta = days.map(d => d.inPeriod && d.key >= from);
  const movable = employees.map(e => days.map((d, i) => conta[i] && d.date >= CHANGE_DATE && !fixed(e.id, d.key) && !holidayFor(d.date, e.municipio)));
  // Dia real: do período ou já gravado. Os dias de referência fora do período sem lançamento são inventados pelo
  // gerador e não entram na conta das folgas seguidas.
  const real = employees.map(e => days.map(d => d.inPeriod || Boolean(fixed(e.id, d.key))));
  // Dias de referência fora do ciclo (semanas de borda) sem lançamento: não são publicados e podem trocar com um dia
  // da mesma semana, desde que a folga que sai do ciclo numa borda entre na outra (o DSR do ciclo não muda).
  const virtual = employees.map(e => days.map(d => !d.inPeriod && d.date >= CHANGE_DATE && !fixed(e.id, d.key) && !holidayFor(d.date, e.municipio)));
  const bordas = [0, days.length / 7 - 1].filter((w, k, a) => a.indexOf(w) === k && days.slice(w * 7, w * 7 + 7).some(d => !d.inPeriod) && days.slice(w * 7, w * 7 + 7).some(d => d.inPeriod));
  const fem = employees.map(e => (e.sexo ?? e.sex) === 'F');
  const inicio = employees.map(e => {
    const s = historico(e.id, days[0].date, history);
    let folgas = 0;
    while (folgas < 7 && history(e.id, addDays(days[0].date, -(folgas + 1))) === 'F') folgas++;
    return { ...s, folgas };
  });
  const semanas = days.length / 7;
  // Regra do domingo: domingos de cada ciclo inteiro da grade (1 DSR em domingo por ciclo).
  const ciclos = ciclosDaGrade(days, policy);
  // Quantidade mínima: a sobra (cada pessoa trabalha todos os dias fora do DSR) vai primeiro para os dias de maior
  // pedido. Peso do excesso por dia: 0 no maior pedido, 1 no seguinte, 2... (dia de pedido menor só passa do mínimo
  // quando os outros já estão cheios). Fica abaixo do aviso de semana com 6 dias (até 5 níveis).
  const pedidos = [...new Set((required || []).filter((r, i) => r != null && conta[i]))].sort((a, b) => b - a);
  const nivel = new Map(pedidos.map((r, k) => [r, Math.min(k, 5)]));

  // Custo de uma pessoa (só depende da linha dela).
  function custoLinha(pi) {
    const row = codes[pi], s = inicio[pi], porDia = [0, 0, 0, 0, 0, 0, 0];
    let cost = 0, run = s.run, folgas = s.folgas, domingos = s.sundays;
    for (let i = 0; i < n; i++) {
      const c = row[i], d = days[i];
      if (isWork(c)) {
        run++; folgas = 0;
        if (run > 6) cost += P.regra; else if (run === 6 && conta[i]) cost += P.seisSeguidos;
      } else {
        run = 0;
        if (c === 'F' && real[pi][i]) {
          folgas++;
          // Folga seguida que envolve um dia com operação (sábado e domingo sem operação são sempre folga).
          if (folgas >= 2 && (op[d.dow] || op[days[Math.max(0, i - 1)].dow])) {
            if (consecutivas === 'proibir') cost += P.proibida;
            if (maxSeguidas > 0 && folgas > maxSeguidas) cost += P.proibida;
          }
          if (conta[i]) { porDia[d.dow]++; if (preferidos.includes(d.dow) && op[d.dow]) cost -= P.prioridade; }
        } else folgas = 0;
      }
      if (d.dow === 6) {
        domingos = isWork(c) ? domingos + 1 : 0;
        if (fem[pi] && domingos >= 2) cost += P.regra;
        if (!fem[pi] && d.date >= CHANGE_DATE && domingos === sundayLimit) cost += P.domingos;   // como na conferência (inclui a grade inteira)
      }
    }
    for (let w = 0; w < semanas; w++) {
      const ix = [0, 1, 2, 3, 4, 5, 6].map(k => w * 7 + k);
      if (!ix.some(i => conta[i])) continue;
      if (ix.filter(i => isWork(row[i])).length === 6) cost += P.semanaSeis;
      if (consecutivas === 'juntas') cost += ix.filter(i => row[i] === 'F' && op[days[i].dow] && row[i - 1] !== 'F' && row[i + 1] !== 'F').length * P.juntas;
    }
    if (alternar) cost += porDia.reduce((a, x) => a + x * x, 0) * P.alternar;
    for (const c of ciclos) if (faltaDomingoDsr(row, c.domingos)) cost += P.regra;
    if (desenho) for (let i = 0; i < n; i++) {
      if (!conta[i] || row[i] === 'V' || row[i] === 'H') continue;
      const want = desenho(pi, i);
      if (want && (want === 'F') !== (row[i] === 'F')) cost += P.desenho;
      // DSR fora do desenho (ex.: obrigatório na 1ª semana pelos dias trabalhados antes do ciclo): perto de uma folga
      // do desenho na mesma semana, para mudar o mínimo da semana.
      if (want === 'T' && row[i] === 'F') {
        const w0 = i - (i % 7), folgas = [0, 1, 2, 3, 4, 5, 6].filter(k => w0 + k < n && desenho(pi, w0 + k) === 'F');
        if (folgas.length) cost += P.desenhoPerto * Math.min(...folgas.map(k => Math.abs(w0 + k - i)));
      }
    }
    for (const r of protect) {
      const got = days.filter((d, i) => d.inPeriod && d.date >= r.from && d.date <= r.to && row[i] === 'F').length;
      if (got < r.required) cost += (r.required - got) * P.regra;
    }
    return cost;
  }

  // Custo de cada dia: modalidade de cobertura, excesso acima do mínimo e equilíbrio entre os dias.
  //  exata: |trabalhando − pedido|; máxima: o que passar do pedido; mínima: o que faltar, e o excesso pesa mais nos
  //  dias de menor pedido. Equilíbrio: o que sobra (ou falta, na máxima) fica espalhado entre dias parecidos.
  const trabalhando = days.map((_, i) => codes.reduce((s, row) => s + (isWork(row[i]) ? 1 : 0), 0));
  const custoDia = (i, w) => {
    if (!conta[i]) return 0;
    const r = required?.[i] ?? null;
    let cost = 0, x = w;
    if (r != null) {
      if (modo === 'exato') { cost += Math.abs(w - r) * P.cobertura; x = w - r; }
      else if (modo === 'maximo') { cost += Math.max(0, w - r) * P.cobertura; x = w - r; }
      else { const excesso = Math.max(0, w - r); cost += Math.max(0, r - w) * P.cobertura + (pesarExcesso ? excesso * P.excesso * nivel.get(r) : 0); x = excesso; }
    }
    if (equilibrarDias && op[days[i].dow] && !days[i].holiday) cost += x * x * P.equilibrio;
    return cost;
  };
  // Sábados e domingos de folga por pessoa (equilíbrio entre os funcionários: soma dos quadrados).
  const fds = codes.map(row => [5, 6].map(dw => days.reduce((s, d, i) => s + (conta[i] && d.dow === dw && row[i] === 'F' ? 1 : 0), 0)));
  const custoFds = ([sab, dom]) => equilibrarFds ? (sab * sab + dom * dom) * P.fds : 0;
  const mudaFds = (atual, dia, delta) => {
    const dw = days[dia].dow;
    return dw === 5 ? [atual[0] + delta, atual[1]] : dw === 6 ? [atual[0], atual[1] + delta] : atual;
  };

  // Grupos de pessoas do Padrão de grupo, com custo por dia conforme quantos do grupo folgam (f de m):
  //  mesma linha ("não folgar no mesmo dia"): cada par que folga junto pesa P.mesmoDia → f(f−1)/2;
  //  equipe (folgam juntas): cada par em que um folga e o outro trabalha pesa P.equipe → f(m−f), com m = quem da
  //  equipe está disponível no dia (férias e feriado não contam como separado).
  // Mesma linha fica abaixo do desenho. Equipe fica acima do desenho (folgar junto vale mais que seguir o desenho ao
  // pé da letra quando uma regra muda o dia de alguém) e abaixo do mínimo e das regras.
  const grupos = [...mesmaLinha.map(pis => ({ pis, juntar: false })), ...equipes.map(pis => ({ pis, juntar: true }))].filter(g => g.pis.length > 1);
  const gruposDe = employees.map(() => []);
  grupos.forEach((g, k) => { for (const pi of g.pis) gruposDe[pi].push(k); });
  const folgasGrupo = grupos.map(g => days.map((_, i) => g.pis.reduce((s, pi) => s + (codes[pi][i] === 'F' ? 1 : 0), 0)));
  // Disponíveis no dia (trabalho ou DSR): as trocas só alternam T e F, então não muda durante a otimização.
  const ativosGrupo = grupos.map(g => days.map((_, i) => g.pis.reduce((s, pi) => s + (codes[pi][i] === 'F' || isWork(codes[pi][i]) ? 1 : 0), 0)));
  const custoG = (k, f, i) => grupos[k].juntar ? f * (ativosGrupo[k][i] - f) * P.equipe : f * (f - 1) / 2 * P.mesmoDia;
  const custoGrupos = () => grupos.reduce((s, _, k) => s + folgasGrupo[k].reduce((t, f, i) => t + (conta[i] ? custoG(k, f, i) : 0), 0), 0);
  // Variação do custo dos grupos da pessoa pi quando ela passa a folgar (+1) ou a trabalhar (−1) no dia i.
  const deltaGrupo = (pi, i, mud) => {
    if (!conta[i]) return 0;
    let d = 0;
    for (const k of gruposDe[pi]) { const f = folgasGrupo[k][i]; d += custoG(k, f + mud, i) - custoG(k, f, i); }
    return d;
  };
  const moveGrupo = (pi, i, mud) => { for (const k of gruposDe[pi]) folgasGrupo[k][i] += mud; };
  const custoGruposEm = (pis, dias) => { let s = 0; for (const k of new Set(pis.flatMap(pi => gruposDe[pi]))) for (const i of dias) if (conta[i]) s += custoG(k, folgasGrupo[k][i], i); return s; };

  const linha = employees.map((_, pi) => custoLinha(pi));
  const ordem = seed ? shuffled(employees.map((_, pi) => pi), seed + 101) : employees.map((_, pi) => pi);
  const custoTotal = () => linha.reduce((a, b) => a + b, 0) + trabalhando.reduce((a, w, i) => a + custoDia(i, w), 0) + fds.reduce((a, x) => a + custoFds(x), 0)
    + custoGrupos();
  const custoInicial = custoTotal();
  // Ganho (negativo = melhor) de aplicar as trocas [[a, b], ...] da pessoa pi: a vira trabalho e b vira DSR.
  function delta(pi, pares) {
    const row = codes[pi];
    let d = 0, f = fds[pi];
    for (const [a, b] of pares) {
      d += custoDia(a, trabalhando[a] + 1) - custoDia(a, trabalhando[a]) + custoDia(b, trabalhando[b] - 1) - custoDia(b, trabalhando[b]);
      if (gruposDe[pi].length) d += deltaGrupo(pi, b, 1) + deltaGrupo(pi, a, -1);
      f = mudaFds(mudaFds(f, a, -1), b, 1);
      row[a] = 'T'; row[b] = 'F';
    }
    d += custoFds(f) - custoFds(fds[pi]) + custoLinha(pi) - linha[pi];
    for (const [a, b] of pares) { row[a] = 'F'; row[b] = 'T'; }
    return d;
  }
  function aplicar(pi, pares) {
    const row = codes[pi];
    for (const [a, b] of pares) {
      row[a] = 'T'; row[b] = 'F'; trabalhando[a]++; trabalhando[b]--;
      moveGrupo(pi, a, -1); moveGrupo(pi, b, 1);
      fds[pi] = mudaFds(mudaFds(fds[pi], a, -1), b, 1);
    }
    linha[pi] = custoLinha(pi);
  }
  // Trocas possíveis da pessoa dentro de uma semana (ou de todo o período, no regime por ciclo).
  function trocasNa(pi, semana = null) {
    const row = codes[pi], out = [], ini = semana == null ? 0 : semana * 7, fim = semana == null ? n : ini + 7;
    for (let a = ini; a < fim; a++) {
      if (!movable[pi][a] || row[a] !== 'F' || !op[days[a].dow]) continue;
      for (let b = ini; b < fim; b++) {
        if (!movable[pi][b] || row[b] !== 'T') continue;
        if (semana == null && policy.regime !== 'ciclo' && Math.floor(a / 7) !== Math.floor(b / 7)) continue;
        out.push([a, b]);
      }
    }
    return out;
  }
  // Troca entre duas pessoas na mesma semana: A folgava no sábado/domingo e B trabalhava; passam a trocar com um
  // dia em que B folgava e A trabalhava. Cada dia continua com a mesma gente (cobertura igual) e cada pessoa com o
  // mesmo número de DSR na semana; serve para equilibrar os sábados e domingos de folga entre os funcionários.
  let trocas = 0;
  function trocaEntrePessoas() {
    let melhorou = false;
    for (let w = 0; w < semanas; w++) for (const d of [w * 7 + 5, w * 7 + 6]) {
      if (!conta[d]) continue;
      const k = days[d].dow - 5;
      for (const a of ordem) {
        if (codes[a][d] !== 'F' || !movable[a][d]) continue;
        for (const b of ordem) {
          if (b === a || codes[a][d] !== 'F' || !isWork(codes[b][d]) || !movable[b][d] || fds[a][k] <= fds[b][k] + 1) continue;
          for (let e = w * 7; e < w * 7 + 7; e++) {
            if (e === d || !movable[a][e] || !movable[b][e] || !isWork(codes[a][e]) || codes[b][e] !== 'F' || !op[days[e].dow]) continue;
            // Grupos (mesma linha ou equipe): aplica a troca nas contagens, mede e desfaz se não for aceita.
            const comGrupo = gruposDe[a].length || gruposDe[b].length, g0 = comGrupo ? custoGruposEm([a, b], [d, e]) : 0;
            if (comGrupo) { moveGrupo(a, d, -1); moveGrupo(a, e, 1); moveGrupo(b, e, -1); moveGrupo(b, d, 1); }
            const junto = comGrupo ? custoGruposEm([a, b], [d, e]) - g0 : 0;
            const antes = linha[a] + linha[b] + custoFds(fds[a]) + custoFds(fds[b]);
            codes[a][d] = 'T'; codes[a][e] = 'F'; codes[b][d] = 'F'; codes[b][e] = 'T';
            const fa = mudaFds(mudaFds(fds[a], d, -1), e, 1), fb = mudaFds(mudaFds(fds[b], e, -1), d, 1);
            const la = custoLinha(a), lb = custoLinha(b);
            if (la + lb + custoFds(fa) + custoFds(fb) + junto < antes - 1e-6) {
              fds[a] = fa; fds[b] = fb; linha[a] = la; linha[b] = lb; trocas += 2; melhorou = true;
              break;
            }
            if (comGrupo) { moveGrupo(a, d, 1); moveGrupo(a, e, -1); moveGrupo(b, e, 1); moveGrupo(b, d, -1); }
            codes[a][d] = 'F'; codes[a][e] = 'T'; codes[b][d] = 'T'; codes[b][e] = 'F';
          }
        }
      }
    }
    return melhorou;
  }
  // Equipe dividida num dia (uns folgam, outros trabalham): todos passam a folgar (ou todos a trabalhar), cada um
  // compensando num outro dia em que a troca é permitida. Juntas as trocas melhoram mesmo quando uma a uma não
  // melhoram (ex.: a folga a mais que o DSR do ciclo pede cai no mesmo dia para a equipe inteira).
  const temEquipes = grupos.some(g => g.juntar);
  function alinharEquipes() {
    let melhorou = false;
    grupos.forEach((g, k) => {
      if (!g.juntar) return;
      for (let x = 0; x < n; x++) {
        const f = folgasGrupo[k][x], m = ativosGrupo[k][x];
        if (!conta[x] || !f || f >= m) continue;
        for (const alvo of f * 2 >= m ? ['F', 'T'] : ['T', 'F']) {
          const feitos = [];
          let total = 0, ok = true;
          for (const pi of g.pis.filter(pi => (alvo === 'F' ? isWork(codes[pi][x]) : codes[pi][x] === 'F'))) {
            let melhor = null, menor = Infinity;
            for (const par of trocasNa(pi)) {
              if (alvo === 'F' ? par[1] !== x : par[0] !== x) continue;
              const d = delta(pi, [par]); if (d < menor) { menor = d; melhor = par; }
            }
            if (!melhor) { ok = false; break; }
            total += menor; aplicar(pi, [melhor]); feitos.push([pi, melhor]);
          }
          if (ok && total < -1e-6) { trocas += feitos.length; melhorou = true; break; }
          for (const [pi, [a, b]] of feitos.reverse()) aplicar(pi, [[b, a]]);
        }
      }
      // Equipe junta: a mesma troca (folga em a vira trabalho, trabalho em b vira folga) para todos de uma vez; é o
      // que leva a equipe de volta ao desenho sem separar ninguém.
      const lider = g.pis.find(pi => trocasNa(pi).length);
      if (lider == null) return;
      for (const [a, b] of trocasNa(lider)) {
        const quem = g.pis.filter(pi => codes[pi][a] === 'F' && isWork(codes[pi][b]));
        if (quem.some(pi => !movable[pi][a] || !movable[pi][b]) || quem.length < ativosGrupo[k][a]) continue;
        let total = 0;
        for (const pi of quem) { total += delta(pi, [[a, b]]); aplicar(pi, [[a, b]]); }
        if (total < -1e-6) { trocas += quem.length; melhorou = true; continue; }
        for (const pi of quem.reverse()) aplicar(pi, [[b, a]]);
      }
    });
    return melhorou;
  }
  // Trocas de borda da pessoa na semana w: [a (folga → trabalho), b (trabalho → folga)] com pelo menos um dia fora
  // do ciclo; saldo = folgas que entram no ciclo (+1, 0 ou −1).
  function trocasBorda(pi, w) {
    const row = codes[pi], out = [], livre = i => movable[pi][i] || virtual[pi][i];
    for (let a = w * 7; a < w * 7 + 7; a++) {
      if (!livre(a) || row[a] !== 'F' || (days[a].inPeriod && !op[days[a].dow])) continue;
      for (let b = w * 7; b < w * 7 + 7; b++) {
        if (!livre(b) || row[b] !== 'T' || (days[a].inPeriod && days[b].inPeriod)) continue;
        out.push({ par: [a, b], saldo: (days[b].inPeriod ? 1 : 0) - (days[a].inPeriod ? 1 : 0) });
      }
    }
    return out;
  }
  // Etapas: 0 = trocas simples; 1 = duas trocas em semanas vizinhas; 2 = trocas entre pessoas (equilíbrio de fim
  // de semana). Qualquer melhora volta para as simples; sem melhora na última etapa, para.
  let passadas = 0, etapa = 0;
  for (; passadas < maxPassadas; passadas++) {
    let melhorou = false;
    const combinadas = etapa === 1;
    if (etapa === 2) melhorou = trocaEntrePessoas();
    // Cada pessoa aplica até 4 trocas por passada (a melhor de cada vez): converge em menos passadas.
    else for (const pi of ordem) for (let vez = 0; vez < (combinadas ? 1 : 4); vez++) {
      let melhor = null, melhorDelta = -1e-6;
      if (!combinadas) for (const par of trocasNa(pi)) { const d = delta(pi, [par]); if (d < melhorDelta) { melhorDelta = d; melhor = [par]; } }
      // Quando as trocas simples param de melhorar: duas trocas em semanas vizinhas ao mesmo tempo (ex.: a mulher
      // passa a trabalhar num domingo e folga no domingo seguinte; 7 dias seguidos que só se desfazem nas duas semanas).
      else for (let w = 0; w + 1 < semanas; w++) {
        const s1 = trocasNa(pi, w); if (!s1.length) continue;
        const s2 = trocasNa(pi, w + 1);
        for (const p1 of s1) for (const p2 of s2) { const d = delta(pi, [p1, p2]); if (d < melhorDelta) { melhorDelta = d; melhor = [p1, p2]; } }
      }
      // Bordas do ciclo: uma folga sai do ciclo numa semana de borda e outra entra na outra (ex.: ninguém folgava no
      // último dia do ciclo, que fica numa semana quase toda fora dele).
      if (combinadas && bordas.length === 2) {
        const b1 = trocasBorda(pi, bordas[0]), b2 = trocasBorda(pi, bordas[1]);
        for (const x of b1) for (const y of b2) {
          if (x.saldo + y.saldo !== 0 || (!x.saldo && !y.saldo)) continue;
          const d = delta(pi, [x.par, y.par]); if (d < melhorDelta) { melhorDelta = d; melhor = [x.par, y.par]; }
        }
      }
      if (!melhor) break;
      aplicar(pi, melhor);
      trocas += melhor.length; melhorou = true;
    }
    if (combinadas && temEquipes && alinharEquipes()) melhorou = true;
    if (melhorou) etapa = 0;
    else if (etapa === 2 || (etapa === 1 && !equilibrarFds)) break;
    else etapa++;
  }
  // Pessoas-dia fora da modalidade de cobertura (0 = todos os dias com pedido atendidos).
  const coberturaFora = required ? days.reduce((s, d, i) => {
    const r = required[i];
    if (r == null || !conta[i]) return s;
    const w = trabalhando[i];
    return s + (modo === 'exato' ? Math.abs(w - r) : modo === 'maximo' ? Math.max(0, w - r) : Math.max(0, r - w));
  }, 0) : 0;
  const custoFinal = custoTotal();
  return { ...result, codes, otimizacao: { trocas, passadas, custoInicial, custoFinal, coberturaFora, quebraRegra: custoFinal >= P.regra } };
}
