import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filtrarFuncionarios, opcoesCampo, SEM } from '../js/filtros-funcionarios.js';

const emps = [
  { id: 'a', name: 'Ana Souza', matricula: '4001', role: 'Instalador', equipe: 'CLIENTE A CIDADE E', gestor: 'GESTOR 2' },
  { id: 'b', name: 'Bruno Lima', matricula: '4002', role: 'Supervisor', equipe: 'CLIENTE A CIDADE E', gestor: '' },
  { id: 'c', name: 'Caio Prado', matricula: '4003', role: 'Instalador', equipe: 'CLIENTE B MANUT', gestor: 'GESTOR 2' },
  { id: 'd', name: 'Débora', matricula: null, role: '', equipe: '', gestor: 'GESTOR 3' }
];
const ids = list => list.map(e => e.id).join('');
const opts = (filtros, key) => { const o = opcoesCampo(emps, filtros, key); return o.valores.map(x => x.valor + ':' + x.n).join(',') + (o.vazios ? ',sem:' + o.vazios : '') + ' /' + o.total; };

test('filtros: nome ou matrícula, função, setor e gestor, combináveis', () => {
  assert.equal(ids(filtrarFuncionarios(emps)), 'abcd');
  assert.equal(ids(filtrarFuncionarios(emps, { name: 'debora' })), 'd');          // sem acento e sem caixa
  assert.equal(ids(filtrarFuncionarios(emps, { name: '4003' })), 'c');            // matrícula
  assert.equal(ids(filtrarFuncionarios(emps, { name: 'gpon' })), '');             // setor não entra na busca por nome
  assert.equal(ids(filtrarFuncionarios(emps, { role: 'Instalador' })), 'ac');
  assert.equal(ids(filtrarFuncionarios(emps, { role: SEM })), 'd');
  assert.equal(ids(filtrarFuncionarios(emps, { sector: 'CLIENTE A CIDADE E' })), 'ab');
  assert.equal(ids(filtrarFuncionarios(emps, { sector: SEM })), 'd');
  assert.equal(ids(filtrarFuncionarios(emps, { manager: SEM })), 'b');
  assert.equal(ids(filtrarFuncionarios(emps, { role: 'Instalador', sector: 'CLIENTE A CIDADE E', manager: 'GESTOR 2' })), 'a');
});

test('filtros se ajustam: cada lista mostra só o que existe com os outros filtros, com a quantidade', () => {
  assert.equal(opts({}, 'role'), 'Instalador:2,Supervisor:1,sem:1 /4');
  // Setor escolhido: função e gestor só daquele setor.
  const setor = { sector: 'CLIENTE A CIDADE E' };
  assert.equal(opts(setor, 'role'), 'Instalador:1,Supervisor:1 /2');
  assert.equal(opts(setor, 'manager'), 'GESTOR 2:1,sem:1 /2');
  // A lista do próprio setor não se restringe pela escolha dele (dá para trocar de setor).
  assert.equal(opts(setor, 'sector'), 'CLIENTE A CIDADE E:2,CLIENTE B MANUT:1,sem:1 /4');
  // Função escolhida: setores e gestores de quem tem essa função.
  assert.equal(opts({ role: 'Instalador' }, 'sector'), 'CLIENTE A CIDADE E:1,CLIENTE B MANUT:1 /2');
  assert.equal(opts({ role: 'Instalador' }, 'manager'), 'GESTOR 2:2 /2');
  // Nome também restringe as opções.
  assert.equal(opts({ name: 'caio' }, 'sector'), 'CLIENTE B MANUT:1 /1');
  // A escolha atual continua na lista mesmo sem ninguém com os outros filtros.
  assert.equal(opts({ role: 'Supervisor', manager: 'GESTOR 3' }, 'manager'), 'GESTOR 3:0,sem:1 /1');
});

test('Jornada e Padrão usam os mesmos filtros: nome, função, setor e gestor (marcar 1 ou mais)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['hSearch', 'hRole', 'hSector', 'hManager', 'ptSearch', 'ptRole', 'ptSector', 'ptManager']) assert.match(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(html, /id="(h|pt)Cost"/);
  for (const file of ['jornada-page.js', 'padrao-page.js'])
    assert.match(readFileSync(new URL(`../js/${file}`, import.meta.url), 'utf8'), /createNameMultiFilters\(\{ name: '#\w+', role: '#\w+', sector: '#\w+', manager: '#\w+' \}/);
  for (const id of ['hRole', 'hSector', 'hManager', 'ptRole', 'ptSector', 'ptManager']) assert.match(html, new RegExp(`<div id="${id}"></div>`), id + ' vira lista de marcar');
});

test('marcar 1 ou mais: cada filtro aceita várias opções (vazio = todos) e o funcionário vira filtro', () => {
  assert.equal(ids(filtrarFuncionarios(emps, { sector: [] })), 'abcd');
  assert.equal(ids(filtrarFuncionarios(emps, { sector: ['CLIENTE A CIDADE E', 'CLIENTE B MANUT'] })), 'abc');
  assert.equal(ids(filtrarFuncionarios(emps, { sector: ['CLIENTE B MANUT', SEM] })), 'cd');
  assert.equal(ids(filtrarFuncionarios(emps, { employee: ['a', 'd'], manager: ['GESTOR 2'] })), 'a');
  // Funcionários listados pelo nome, só os que passam nos outros filtros.
  const pessoas = opcoesCampo(emps, { sector: ['CLIENTE A CIDADE E'] }, 'employee');
  assert.deepEqual(pessoas.valores.map(o => o.label), ['Ana Souza', 'Bruno Lima']);
  // Funcionários escolhidos restringem as outras listas; a escolha continua na lista mesmo fora dos outros filtros.
  assert.equal(opts({ employee: ['a', 'c'] }, 'sector'), 'CLIENTE A CIDADE E:1,CLIENTE B MANUT:1 /2');
  assert.deepEqual(opcoesCampo(emps, { employee: ['c'], sector: ['CLIENTE A CIDADE E'] }, 'employee').valores.map(o => o.label + ':' + o.n), ['Ana Souza:1', 'Bruno Lima:1', 'Caio Prado:0']);
  assert.equal(opts({ role: ['Instalador', SEM] }, 'role'), 'Instalador:2,Supervisor:1,sem:1 /4');
});

test('Gerar escala: filtros de funcionário, função, setor e gestor (marcar 1 ou mais) no lugar da equipe', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const gen = readFileSync(new URL('../js/generator-page.js', import.meta.url), 'utf8');
  // Cada modalidade tem a própria instância dos filtros (prefixo g = automática, gp = grupo).
  for (const px of ['g', 'gp']) for (const id of ['Emp', 'Role', 'Sector', 'City', 'Manager', 'Count', 'Chips', 'ClearFilters', 'FilterNote']) assert.match(html, new RegExp(`id="${px}${id}"`));
  assert.doesNotMatch(html + gen, /gTeam/);
  assert.match(gen, /createMultiFilters\(\{ employee: `#\$\{px\}Emp`, role: `#\$\{px\}Role`, sector: `#\$\{px\}Sector`, city: `#\$\{px\}City`, manager: `#\$\{px\}Manager` \}/);
  assert.match(gen, /const team = \(\) => f\.apply\(activeEmployees\(\)\)/);
  assert.match(gen, /criarFiltros\('g', /);
  assert.match(gen, /criarFiltros\('gp', /);
});

test('Gerar escala: filtro por cidade (município do cadastro), com "Sem município"', () => {
  const pessoas = [{ id: 'a', municipio: 'CIDADE E' }, { id: 'b', municipio: 'CIDADE C' }, { id: 'c', municipio: 'CIDADE E' }, { id: 'd', municipio: '' }];
  assert.equal(ids(filtrarFuncionarios(pessoas, { city: ['CIDADE E'] })), 'ac');
  assert.equal(ids(filtrarFuncionarios(pessoas, { city: ['CIDADE C', SEM] })), 'bd');
  const o = opcoesCampo(pessoas, {}, 'city');
  assert.deepEqual(o.valores.map(x => x.valor + ':' + x.n), ['CIDADE C:1', 'CIDADE E:2']);
  assert.equal(o.vazios, 1);
  // Telas que não usam cidade não são afetadas.
  assert.equal(ids(filtrarFuncionarios(pessoas, {})), 'abcd');
});
