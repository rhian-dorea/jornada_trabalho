// Visão do período (Escalas e Gerar escala): ciclo de 16 a 15 ou mês do calendário (dia 1 ao último dia).
// A visão muda só o período; a regra continua 2 folgas em cada semana de segunda a domingo, a partir de 14/12/2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VISOES_CICLO, visaoAtual, diaDaVisao, aplicarVisao, escolherVisao, aoMudarVisao, opcoesVisao } from '../js/visao-ciclo.js?v=ciclo-14';
import { getDsrPolicy, setDsrPolicy, cycleFor, cycleStartingIn, generationTarget, DEFAULT_POLICY } from '../js/schedule-policy.js?v=ciclo-14';
import { scheduleConfigFrom } from '../js/settings.js?v=regra-semanal';
import { gerarAutomatica, gerarPorGrupo } from '../js/modalidades-escala.js?v=ciclo-mes';
import { validateSchedule, isWork } from '../js/scheduler.js?v=ciclo-mes';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dm = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
const faixa = c => `${dm(c.start)} a ${dm(c.end)}`;

test('visão do período: ciclo (16 a 15, o padrão) ou mês do calendário; a regra não muda', () => {
  assert.equal(VISOES_CICLO.ciclo.dia, 16);
  assert.equal(VISOES_CICLO.mes.dia, 1);
  // Sem escolha gravada: ciclo de 16 a 15, com o primeiro de 14/12/2026 a 15/01/2027.
  assert.equal(visaoAtual(), 'ciclo');
  assert.equal(getDsrPolicy().cycleStartDay, 16);
  assert.equal(faixa(cycleStartingIn(new Date(2026, 11, 1))), '14/12/2026 a 15/01/2027');
  assert.match(opcoesVisao(), /<option value="ciclo" selected>Ciclo \(dia 16 ao dia 15\)<\/option><option value="mes">Mês \(dia 1 ao último dia\)<\/option>/);

  const avisos = [], parar = aoMudarVisao(v => avisos.push(v));
  try {
    assert.equal(escolherVisao('mes'), true);
    assert.deepEqual(avisos, ['mes']);
    assert.equal(getDsrPolicy().cycleStartDay, 1);
    assert.equal(getDsrPolicy().regime, 'semanal');
    // Mês do calendário: do dia 1º ao último dia.
    assert.equal(faixa(cycleFor(new Date(2026, 11, 20))), '01/12/2026 a 31/12/2026');
    assert.equal(faixa(cycleStartingIn(new Date(2027, 1, 10))), '01/02/2027 a 28/02/2027');
    // 2 folgas por semana: dezembro conta de 14/12 (2 sábados + 2 domingos = 4); janeiro/2027 tem 5 sábados + 5 domingos.
    assert.equal(generationTarget(new Date(2026, 11, 1), new Date(2026, 11, 31)), 4);
    assert.equal(generationTarget(new Date(2027, 0, 1), new Date(2027, 0, 31)), 10);
    // A política carregada do banco recebe a visão escolhida.
    assert.equal(aplicarVisao(scheduleConfigFrom({ regras: {} }).policy).cycleStartDay, 1);
    // Valor desconhecido ou repetido: nada muda.
    assert.equal(escolherVisao('mes'), false);
    assert.equal(escolherVisao('semana'), false);
    assert.deepEqual(avisos, ['mes']);
    assert.equal(diaDaVisao('xyz'), 16);
  } finally {
    parar();
    escolherVisao('ciclo');
    setDsrPolicy({ ...DEFAULT_POLICY, metaDez: 'off' });
  }
  assert.equal(getDsrPolicy().cycleStartDay, 16);
  assert.deepEqual(avisos, ['mes']);   // o aviso foi cancelado antes de voltar ao ciclo
});

test('tela: a opção de visão aparece em Escalas e em Gerar escala, com a mesma escolha', () => {
  const html = read('index.html'), app = read('js/app.js'), page = read('js/generator-page.js'), css = read('css/style.css');
  assert.match(html, /<button id="td">Hoje<\/button><label class="visao-ciclo"><span>Visão<\/span><select id="visaoCiclo"/);
  assert.match(html, /<label for="gVisao">Visão<\/label><select id="gVisao"/);
  // Mesmo módulo (mesma versão) nas duas páginas: a escolha é uma só.
  // Módulo com estado (a visão escolhida): o mesmo endereço nas duas páginas.
  const tag = src => src.match(/from '\.\/visao-ciclo\.js(\?v=[\w-]+)'/)?.[1];
  assert.ok(tag(app));
  assert.equal(tag(page), tag(app));
  // Escalas: a política do banco recebe a visão; ao trocar, recarrega o período.
  assert.match(app, /setDsrPolicy\(aplicarVisao\(schedule\.policy\)\)/);
  assert.match(app, /\$\('#visaoCiclo'\)\.onchange=ev=>escolherVisao\(ev\.target\.value\);/);
  assert.match(app, /aoMudarVisao\(\(\)=>\{\$\('#visaoCiclo'\)\.value=visaoAtual\(\);refresh\(\)\}\);/);
  assert.match(app, /const dsrHead=getDsrPolicy\(\)\.cycleStartDay===1\?'mês':'ciclo';/);
  assert.match(app, /'">DSR '\+dsrHead\+'<\/th>/);
  // Gerar escala: ao trocar, refaz a lista de períodos e descarta as prévias (eram de outro período).
  assert.match(page, /\$\('#gVisao'\)\.addEventListener\('change', ev => escolherVisao\(ev\.target\.value\)\);/);
  assert.match(page, /aoMudarVisao\(\(\) => \{ \$\('#gVisao'\)\.value = visaoAtual\(\); fillCycles\(\); auto\.reset\(\); grupo\.reset\(\); resetFrom\(\);/);
  assert.match(page, /\$\('#gCycleLabel'\)\.textContent = startDay === 1 \? 'Mês' :/);
  assert.match(css, /\.gen-period \.gen-controls \{ grid-template-columns: minmax\(0, 230px\) minmax\(0, 320px\) 180px minmax\(0, 1fr\);/);
  assert.match(css, /\.visao-ciclo select \{/);
});

test('visão Mês: gera de 1 ao último dia com 2 folgas por semana; em dezembro, os dias antes de 14/12 nunca ficam com 7 dias seguidos', () => {
  const equipe = (n, mulheres) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, nome: 'Pessoa ' + i, sexo: i < mulheres ? 'F' : 'M', equipe: i % 2 ? 'SETOR A' : 'SETOR B' }));
  const maiorSequencia = row => { let run = 0, max = 0; for (const c of row) { run = isWork(c) ? run + 1 : 0; max = Math.max(max, run); } return max; };
  escolherVisao('mes');
  try {
    for (const mes of [11, 12, 13]) {
      const { start, end } = cycleFor(new Date(2026, mes, 20));
      assert.equal(start.getDate(), 1);
      for (const g of [
        gerarAutomatica({ employees: equipe(8, 3), start, end, ops: '1111111', cobertura: { modo: 'minimo', dias: [1, 1, 1, 1, 1, 1, 1] } }),
        gerarPorGrupo({ employees: equipe(8, 3), start, end, padrao: { pessoas: 2, semanas: 1, dias: ['1111100', '0011111'] }, porEquipe: true })]) {
        const r = g.lista[g.ativa].result, v = validateSchedule({ ...r, ops: g.ops, cycleTarget: g.target });
        assert.equal(v.errors, 0, `${dm(start)}: ${v.issues.flat().filter(x => x.level === 'erro').map(x => x.text).join(' | ')}`);
        assert.ok(r.codes.every(row => maiorSequencia(row) <= 6));
        // 2 folgas em cada semana inteira de segunda a domingo da nova regra.
        for (let i = 0; i < r.days.length; i += 7) if (r.days.slice(i, i + 7).every(d => d.inPeriod) && r.days[i].date >= new Date(2026, 11, 14))
          for (const row of r.codes) assert.equal(row.slice(i, i + 7).filter(c => c === 'F').length, 2);
      }
    }
  } finally { escolherVisao('ciclo'); }
});
