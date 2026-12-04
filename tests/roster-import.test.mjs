import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoster, parseSheets, normalizeSex, importPayload, pendingSex, teamName, filialFromSheet } from '../js/roster-import.js';
import { scheduleRows } from '../js/xlsx-export.js';
import { buildSchedule } from '../js/scheduler.js';

test('planilha de ativos: acha o cabeçalho, monta "FILIAL · SETOR" e ignora CPF/RG', () => {
  const rows = [
    ['ATIVOS 2026 — FILIAL ITB PGU'], [],
    ['FILIAL', 'NOME', 'FUNÇÃO', 'SETOR', 'CIDADE', 'CPF', 'RG', 'Sexo', 'Matrícula'],
    ['itb', 'Ana  Souza', 'INSTALADOR DROP OPTICO', 'CLARO BACKBONE NORTE BAHIA - REDE', 'IRECE', '000.000.000-00', '123', 'Feminino', '101'],
    ['PGU', 'Bruno Lima', 'TECNICO DE FIBRA OPTICA II', 'CLARO GPON INSTALACAO', 'PORTO SEGURO', '111.111.111-11', '456', '', ''],
    ['', '', '', '', '', '', '', '', '']
  ];
  const result = parseRoster(rows);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.errors, []);
  assert.equal(result.items.length, 2);
  assert.deepEqual(result.items[0], { linha: 4, aba: '', nome: 'Ana Souza', sexo: 'F', cargo: 'INSTALADOR DROP OPTICO',
    equipe: 'ITB · CLARO BACKBONE NORTE BAHIA - REDE', matricula: '101', municipio: 'IRECE' });
  assert.deepEqual(pendingSex(result.items).map(x => x.nome), ['Bruno Lima']);
  const payload = importPayload(result.items);
  assert.equal(payload.length, 1);
  assert.deepEqual(Object.keys(payload[0]).sort(), ['cargo', 'equipe', 'matricula', 'municipio', 'nome', 'sexo']);
  assert.ok(!JSON.stringify(payload).includes('000.000.000-00'));
});

test('planilha sem coluna Sexo: todos ficam pendentes; repetidos e campos longos são apontados', () => {
  const longo = 'X'.repeat(45);
  const result = parseSheets([{ name: '', rows: [
    ['Nome', 'Função', 'Filial', 'Setor'],
    ['Carla', longo, 'ITB', 'REDE'],
    ['carla', 'Outra', 'ITB', 'REDE'],
    ['N'.repeat(61), 'A', 'ITB', 'REDE']
  ] }]);
  assert.deepEqual(result.missing, ['sexo']);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].cargo.length, 40);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.errors.length, 2);
  assert.equal(pendingSex(result.items).length, 1);
});

test('cabeçalho ausente e sexo em vários formatos', () => {
  assert.equal(parseRoster([['A', 'B'], ['1', '2']]).errors.length, 1);
  for (const [value, sex] of [['M', 'M'], ['masculino', 'M'], ['Homem', 'M'], ['F', 'F'], ['FEMININO', 'F'], ['mulher', 'F'], ['x', ''], ['', '']])
    assert.equal(normalizeSex(value), sex);
  assert.equal(teamName(' itb ', 'Rede  Norte'), 'ITB · Rede Norte');
  assert.equal(teamName('', 'Rede'), 'Rede');
});

test('exportação: uma coluna por dia do mês, legenda e fórmulas neutralizadas', () => {
  const employees = [{ id: 'a', nome: '=HYPERLINK("x")', cargo: '@cmd', equipe: 'ITB · REDE', sexo: 'F' }];
  const result = buildSchedule({ employees, year: 2026, month: 11, ops: '1111110' });
  const rows = scheduleRows(result);
  assert.equal(rows[0].length, 5 + 31 + 1);
  assert.equal(rows[0][5], '01/12/2026');
  assert.equal(rows[1][0], "'=HYPERLINK(\"x\")");
  assert.equal(rows[1][1], "'@cmd");
  assert.equal(rows[1][5 + 24], 'FERIADO');
  assert.ok(rows[1].includes('DSR'));
  assert.equal(rows.at(-1)[0], 'Trabalhando no dia');
});

test('formato ATIVOS CLARO BAHIA: Acesso vira matrícula, SETOR (não o centro de custo) vira equipe e a filial vem da aba', () => {
  const header = ['Acesso', 'Nome', 'Função', 'Centro-de-custo', 'SETOR', 'Municipio', '', ''];
  const result = parseSheets([
    { name: 'ATIVOS R2T ITABUNA', rows: [header,
      ['500001', 'PESSOA TESTE UM', 'INSTALADOR DROP OPTICO', '102002010', 'CLARO GPON INSTALACAO ITB/IOS - HOME CONNECT', 'ITABUNA', '', ''],
      ['500002', 'PESSOA TESTE DOIS', 'SUPERVISOR N/4', '102002001', 'CLARO GPON CONST.. E MANUT. REDES TEIXEIRA DE FREITAS - REDE', 'TEIXEIRA DE FREITAS', '', '']] },
    { name: 'ATIVOS R2T PORTO SEGURO', rows: [['Acesso', 'N-o-m-e', 'Função                        ', 'Centro-de-custo', 'SETOR', 'Numero-C-P-F', 'Identidade'],
      ['500003', 'PESSOA TESTE TRES', 'OPERADOR MULTIFUNCOES', '107001003', 'FIBRASIL MANUT', '000.000.000-00', '999'],
      ['500001', 'PESSOA TESTE UM', 'X', '1', 'Y', '', '']] }
  ]);
  assert.deepEqual(result.missing, ['sexo']);
  assert.deepEqual(result.items.map(x => [x.matricula, x.equipe, x.cargo, x.municipio]), [
    ['500001', 'ITB · CLARO GPON INSTALACAO ITB/IOS - HOME CONNECT', 'INSTALADOR DROP OPTICO', 'ITABUNA'],
    ['500002', 'ITB · CLARO GPON CONST.. E MANUT. REDES TEIXEIRA DE FREITAS - REDE', 'SUPERVISOR N/4', 'TEIXEIRA DE FREITAS'],
    ['500003', 'PGU · FIBRASIL MANUT', 'OPERADOR MULTIFUNCOES', null]]);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].text, /ATIVOS R2T PORTO SEGURO, linha 3: repetida/);
  assert.equal(pendingSex(result.items).length, 3);
  assert.deepEqual(importPayload(result.items), []);
  assert.ok(!JSON.stringify(result.items).includes('000.000.000-00'));
  assert.equal(filialFromSheet('ATIVOS R2T ITABUNA'), 'ITB');
  assert.equal(filialFromSheet('Ativos 2026 Feira de Santana'), '');
});

test('aba com nome livre ("Excel - Ativos - Cadastro Tiago") não vira prefixo; a filial digitada vale para todos', () => {
  const sheets = [{ name: 'Excel - Ativos - Cadastro Tiago', rows: [
    ['Matricula', 'NOME COMPLETO', 'cargo', 'setor', 'MUNICÍPIO', 'SEXO'],
    ['600001', 'PESSOA TESTE', 'EMENDADOR DE FIBRA OPTICA', 'CLARO GPON CONST. E MANUT. REDES EUNAPOLIS - REDE', 'EUNAPOLIS', 'M'],
    ['600002', 'OUTRA PESSOA', 'INSTALADOR', 'CLARO GPON CONST.. E MANUT. REDES TEIXEIRA DE FREITAS - REDE', 'TEIXEIRA DE FREITAS', 'F']] }];
  assert.equal(filialFromSheet('Excel - Ativos - Cadastro Tiago'), '');
  const auto = parseSheets(sheets);
  assert.equal(auto.filial, '');
  assert.deepEqual(auto.errors, []);
  assert.deepEqual(auto.items.map(x => x.equipe), ['CLARO GPON CONST. E MANUT. REDES EUNAPOLIS - REDE', 'CLARO GPON CONST.. E MANUT. REDES TEIXEIRA DE FREITAS - REDE']);
  const itb = parseSheets(sheets, { filial: 'itb' });
  assert.equal(itb.filial, 'ITB');
  assert.deepEqual(itb.items.map(x => [x.equipe, x.municipio, x.sexo]), [
    ['ITB · CLARO GPON CONST. E MANUT. REDES EUNAPOLIS - REDE', 'EUNAPOLIS', 'M'],
    ['ITB · CLARO GPON CONST.. E MANUT. REDES TEIXEIRA DE FREITAS - REDE', 'TEIXEIRA DE FREITAS', 'F']]);
  // Planilha com coluna Filial: o campo não se aplica.
  assert.equal(parseSheets([{ name: 'Plan1', rows: [['Filial', 'Nome', 'Setor', 'Sexo'], ['PGU', 'X', 'REDE', 'M']] }]).filial, null);
  // Aba reconhecida continua detectando sozinha.
  assert.equal(parseSheets([{ name: 'ATIVOS R2T ITABUNA', rows: [['Acesso', 'Nome', 'SETOR', 'Sexo'], ['1', 'Y', 'REDE', 'F']] }]).items[0].equipe, 'ITB · REDE');
});
