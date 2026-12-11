import { getDsrPolicy, setDsrPolicy } from './schedule-policy.js?v=ciclo-mes';

// Visão do período, escolhida em Escalas e em Gerar escala (a mesma escolha vale nas duas páginas e fica gravada no
// navegador): o ciclo da escala, do dia 16 ao dia 15 do mês seguinte (o primeiro vai de 13/12/2026 a 15/01/2027),
// ou o mês do calendário, do dia 1º ao último dia. A visão muda só o período mostrado e gerado: a regra continua
// 2 folgas em cada semana de segunda a domingo, contadas a partir de 14/12/2026.
export const VISOES_CICLO = Object.freeze({
  ciclo: Object.freeze({ dia: 16, nome: 'Ciclo (dia 16 ao dia 15)' }),
  mes: Object.freeze({ dia: 1, nome: 'Mês (dia 1 ao último dia)' })
});
const CHAVE = 'visaoCiclo', ouvintes = new Set();
const gravada = () => { try { return globalThis.localStorage?.getItem(CHAVE) ?? null; } catch { return null; } };
let visao = gravada() === 'mes' ? 'mes' : 'ciclo';

export const visaoAtual = () => visao;
export const diaDaVisao = (v = visao) => (VISOES_CICLO[v] || VISOES_CICLO.ciclo).dia;
// Política com o dia de início do ciclo da visão escolhida (o resto da política não muda).
export const aplicarVisao = policy => ({ ...policy, cycleStartDay: diaDaVisao() });
export const opcoesVisao = () => Object.entries(VISOES_CICLO)
  .map(([v, o]) => `<option value="${v}"${v === visao ? ' selected' : ''}>${o.nome}</option>`).join('');

export function escolherVisao(v) {
  if (!VISOES_CICLO[v] || v === visao) return false;
  visao = v;
  try { globalThis.localStorage?.setItem(CHAVE, v); } catch { /* navegador sem localStorage: vale só nesta aba */ }
  setDsrPolicy(aplicarVisao(getDsrPolicy()));
  for (const fn of ouvintes) fn(v);
  return true;
}
// Avisa as páginas quando a visão muda (devolve a função que cancela o aviso).
export const aoMudarVisao = fn => { ouvintes.add(fn); return () => ouvintes.delete(fn); };

setDsrPolicy(aplicarVisao(getDsrPolicy()));
