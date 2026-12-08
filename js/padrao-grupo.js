// Padrão de grupo (tela Gerar escala): um desenho de dias de trabalho para 2, 3, 4... pessoas que se revezam.
// Cada pessoa do padrão (Pessoa 1, Pessoa 2...) tem os dias de 1 a 4 semanas (segunda a domingo) que se repetem
// ao longo do ciclo. Depois de escolher os funcionários (um para cada pessoa do padrão), os dias viram ajustes
// manuais da escala gerada: a conferência normal (7 dias seguidos, domingos, DSR do ciclo) continua valendo.
// Funções puras: a tela fica em generator-page.js.

export const GRUPO_LIMITES = Object.freeze({ minPessoas: 2, maxPessoas: 10, maxSemanas: 4 });
export const SEG_SEX = '1111100';            // Seg..Dom: trabalha de segunda a sexta
export const DIAS = Object.freeze(['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']);
const STORAGE_KEY = 'jornada.padroesGrupo';

const clamp = (n, min, max) => Math.min(max, Math.max(min, Math.trunc(Number(n)) || min));
const semanaPadrao = semanas => SEG_SEX.repeat(semanas);

/** Padrão novo: todas as pessoas de segunda a sexta. */
export function novoPadrao(pessoas = 2, semanas = 1, nome = '') {
  const n = clamp(pessoas, GRUPO_LIMITES.minPessoas, GRUPO_LIMITES.maxPessoas), s = clamp(semanas, 1, GRUPO_LIMITES.maxSemanas);
  return { nome, pessoas: n, semanas: s, dias: Array.from({ length: n }, () => semanaPadrao(s)) };
}

/** Garante a forma do padrão (lido do navegador ou alterado na tela): quantidade de pessoas e semanas e dias só com 0/1. */
export function normalizarPadrao(p = {}) {
  const pessoas = clamp(p.pessoas ?? p.dias?.length, GRUPO_LIMITES.minPessoas, GRUPO_LIMITES.maxPessoas);
  const semanas = clamp(p.semanas, 1, GRUPO_LIMITES.maxSemanas), tam = semanas * 7;
  const dias = Array.from({ length: pessoas }, (_, k) => {
    const atual = String(p.dias?.[k] ?? '').replace(/[^01]/g, '');
    // Semanas a mais: repete a última semana desenhada (ou segunda a sexta).
    let linha = atual.slice(0, tam);
    while (linha.length < tam) linha += (linha.length >= 7 ? linha.slice(-7) : SEG_SEX).slice(0, tam - linha.length);
    return linha;
  });
  return { nome: String(p.nome ?? '').trim().slice(0, 60), pessoas, semanas, dias };
}

/** Muda a quantidade de pessoas ou de semanas mantendo o que já foi desenhado. */
export const redimensionar = (p, { pessoas = p.pessoas, semanas = p.semanas } = {}) => normalizarPadrao({ ...p, pessoas, semanas });

/** Alterna trabalho/folga de uma pessoa num dia do padrão (dia = 0 .. semanas×7−1). */
export function alternarDia(p, pessoa, dia) {
  const dias = p.dias.slice(), linha = dias[pessoa];
  dias[pessoa] = linha.slice(0, dia) + (linha[dia] === '1' ? '0' : '1') + linha.slice(dia + 1);
  return { ...p, dias };
}

/**
 * Escalonar folgas: a Pessoa 1 fica como está e cada pessoa seguinte recebe o mesmo desenho, com as folgas
 * deslocadas dentro de cada semana (7 ÷ pessoas dias por vez). Assim as folgas não caem todas no mesmo dia.
 */
export function escalonar(p) {
  const base = p.dias[0];
  const dias = p.dias.map((_, k) => {
    const passo = Math.round(k * 7 / p.pessoas) % 7;
    let linha = '';
    for (let w = 0; w < p.semanas; w++) {
      const sem = base.slice(w * 7, w * 7 + 7);
      linha += sem.slice(7 - passo) + sem.slice(0, 7 - passo);
    }
    return linha;
  });
  return { ...p, dias };
}

/**
 * Conferência do desenho (repetindo o padrão sem fim):
 *  - cobertura: quantas pessoas do padrão trabalham em cada dia; zeros: dias sem ninguém;
 *  - erro: 7 ou mais dias seguidos de trabalho (também na virada do padrão para ele mesmo);
 *  - aviso: semana com menos de 2 folgas (5×2) quando semanal = true;
 *  - domingos[k]: a pessoa trabalha em 2 domingos seguidos (bloqueado para mulher, CLT art. 386).
 */
export function analisarPadrao(p, { semanal = true } = {}) {
  const tam = p.semanas * 7, erros = [], avisos = [];
  const cobertura = Array.from({ length: tam }, (_, i) => p.dias.reduce((n, linha) => n + (linha[i] === '1' ? 1 : 0), 0));
  const zeros = cobertura.flatMap((n, i) => n === 0 ? [i] : []);
  const domingos = p.dias.map(linha => {
    for (let w = 0; w < p.semanas; w++) if (linha[w * 7 + 6] === '1' && linha[((w + 1) % p.semanas) * 7 + 6] === '1') return true;
    return false;
  });
  p.dias.forEach((linha, k) => {
    const nome = 'Pessoa ' + (k + 1);
    if (!linha.includes('0')) { erros.push(nome + ': sem nenhuma folga.'); return; }
    // Maior sequência de trabalho com o padrão repetido: percorre duas voltas.
    let run = 0, maior = 0;
    for (const c of linha + linha) { run = c === '1' ? run + 1 : 0; maior = Math.max(maior, run); }
    if (maior >= 7) erros.push(nome + ': ' + maior + ' dias seguidos de trabalho (máximo 6).');
    if (semanal) for (let w = 0; w < p.semanas; w++) {
      const folgas = [...linha.slice(w * 7, w * 7 + 7)].filter(c => c === '0').length;
      if (folgas < 2) avisos.push(nome + (p.semanas > 1 ? ', semana ' + (w + 1) : '') + ': ' + folgas + ' folga' + (folgas === 1 ? '' : 's') + ' na semana (a 5×2 pede 2 DSR por semana).');
    }
  });
  if (zeros.length) avisos.push('Dia sem ninguém do grupo trabalhando: ' + zeros.map(i => nomeDia(p, i)).join(', ') + '.');
  return { cobertura, zeros, domingos, erros, avisos };
}

export const nomeDia = (p, i) => DIAS[i % 7] + (p.semanas > 1 ? ' (sem. ' + (Math.floor(i / 7) + 1) + ')' : '');

/**
 * Funcionários escolhidos para o padrão: um por pessoa, sem repetir. Mulher não pode ficar numa posição que
 * trabalha em 2 domingos seguidos. employees: [{id, nome, sexo}].
 */
export function validarEscolha(p, ids, employees, analise = analisarPadrao(p)) {
  const erros = [], vistos = new Set();
  Array.from({ length: p.pessoas }, (_, k) => ids[k]).forEach((id, k) => {
    if (!id) { erros.push('Escolha o funcionário da Pessoa ' + (k + 1) + '.'); return; }
    if (vistos.has(id)) erros.push('Funcionário repetido na Pessoa ' + (k + 1) + ': cada pessoa do padrão é um funcionário diferente.');
    vistos.add(id);
    const e = employees.find(x => x.id === id);
    if (e && (e.sexo ?? e.sex) === 'F' && analise.domingos[k]) erros.push((e.nome ?? e.name) + ' (Pessoa ' + (k + 1) + '): mulher não pode trabalhar em 2 domingos seguidos (CLT art. 386).');
  });
  return erros;
}

/**
 * Ajustes manuais da escala: { 'id|AAAA-MM-DD': 'T'|'F' } para os dias do ciclo a partir de `from`.
 * days: dias da grade (buildPeriodDays: começa numa segunda). A semana 1 do padrão cai na primeira semana da
 * grade; inicio (0 .. semanas−1) escolhe qual semana do padrão começa.
 */
export function ajustesDoPadrao(p, ids, days, { from = '', inicio = 0 } = {}) {
  const out = new Map(), tam = p.semanas * 7;
  days.forEach((d, i) => {
    if (!d.inPeriod || d.key < from) return;
    const pos = (i + inicio * 7) % tam;
    ids.slice(0, p.pessoas).forEach((id, k) => { if (id) out.set(id + '|' + d.key, p.dias[k][pos] === '1' ? 'T' : 'F'); });
  });
  return out;
}

// Padrões salvos neste navegador (localStorage). storage é injetável nos testes.
export function lerPadroes(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(list) ? list.map(normalizarPadrao).filter(x => x.nome) : [];
  } catch { return []; }
}
export function salvarPadrao(p, storage = globalThis.localStorage) {
  const novo = normalizarPadrao(p);
  if (!novo.nome) throw new Error('Dê um nome ao padrão para salvar.');
  const list = lerPadroes(storage).filter(x => x.nome.toLocaleLowerCase('pt-BR') !== novo.nome.toLocaleLowerCase('pt-BR'));
  list.push(novo);
  list.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  storage.setItem(STORAGE_KEY, JSON.stringify(list));
  return list;
}
export function excluirPadrao(nome, storage = globalThis.localStorage) {
  const list = lerPadroes(storage).filter(x => x.nome !== nome);
  storage.setItem(STORAGE_KEY, JSON.stringify(list));
  return list;
}
