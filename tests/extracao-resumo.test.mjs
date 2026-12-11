// Extração da escala do ciclo: além da aba "Escala do ciclo", a aba "Resumo do período" (a tabela embaixo da
// escala) com cidade e gestor, formatada (cores das contagens e jornada acima do limite em vermelho). Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { periodSummarySheet } from '../js/extracoes.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const cycle = { start: new Date(2026, 11, 14), end: new Date(2027, 0, 15) };
const cols = { jornada: '08:00', entrada: '08:00', inicioAlmoco: '12:00', fimAlmoco: '13:00', almoco: '01:00', saida: '17:00', vigencia: 'Padrão' };
const pessoa = (over = {}) => ({ matricula: '1001', name: 'Pessoa Teste', role: 'Técnico', equipe: 'SETOR A', municipio: 'CIDADE EXEMPLO', gestor: 'GESTOR EXEMPLO', ...over });

test('aba Resumo do período: cidade, gestor, contagens e jornada', () => {
  const sheet = periodSummarySheet({ cycle, entries: [{ e: pessoa(), n: { T: 23, D: 9, FE: 1, F: 0 }, cols, over: false }] });
  assert.equal(sheet.name, 'Resumo do período');
  assert.deepEqual(sheet.columns.map(c => c.header), ['Matrícula', 'Funcionário', 'Cargo', 'Setor', 'Cidade', 'Gestor', 'Ciclo',
    'Dias de trabalho', 'DSR', 'Feriado', 'Jornada', 'Entrada', 'Almoço', 'Tempo de almoço', 'Saída', 'Vigência da jornada']);
  assert.deepEqual(sheet.rows[0], ['1001', 'Pessoa Teste', 'Técnico', 'SETOR A', 'CIDADE EXEMPLO', 'GESTOR EXEMPLO', '14/12/2026 a 15/01/2027',
    23, 9, 1, '08:00', '08:00', '12:00 – 13:00', '01:00', '17:00', 'Padrão']);
  // As contagens saem com as cores da Tabela (T azul, D verde, FE amarelo).
  assert.deepEqual(sheet.columns.slice(7, 10).map(c => c.tone[0]), ['DBEAFE', 'DCFCE7', 'FEF3C7']);
});

test('aba Resumo do período: coluna Férias só quando alguém tem férias; jornada acima do limite em vermelho', () => {
  const sheet = periodSummarySheet({ cycle, entries: [
    { e: pessoa(), n: { T: 20, D: 8, FE: 0, F: 5 }, cols: { ...cols, jornada: '09:00' }, over: true },
    { e: pessoa({ matricula: '', municipio: '', gestor: '' }), n: { T: 25, D: 8, FE: 0, F: 0 }, cols: { ...cols, inicioAlmoco: '—' }, over: false }] });
  const h = sheet.columns.map(c => c.header);
  assert.equal(h[10], 'Férias');
  assert.deepEqual(sheet.rows[0][11], { value: '09:00', tone: ['FEE2E2', 'B91C1C'] });
  assert.equal(sheet.rows[1][4], '');
  assert.equal(sheet.rows[1][13], '—');
});

test('a extração da escala do ciclo leva as duas abas; a tela e a planilha usam a mesma contagem', () => {
  const app = read('js/app.js'), ex = read('js/extracoes.js');
  assert.match(app, /periodSummarySheet\(\{cycle,entries:periodEntries\(cycle\)\}\)\]\};/);
  assert.match(app, /const entries=periodEntries\(cycle\);/);
  // Célula { value, tone } e cor fixa da coluna no gerador da planilha.
  assert.match(ex, /const tone = cellTones\[r\]\[i\] \|\| c\.tones\?\.\[cell\.value\] \|\| \(c\.otherTone && cell\.value \? c\.otherTone : null\) \|\| \(c\.tone && cell\.value !== '' \? c\.tone : null\);/);
});
