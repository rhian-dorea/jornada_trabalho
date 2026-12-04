// Leitura da planilha de ativos (.xlsx/.xls), no formato "ATIVOS CLARO BAHIA":
//   Acesso | Nome | Função | Centro-de-custo | SETOR | Municipio   (aba "ATIVOS R2T ITABUNA")
// Só nome, sexo, função, filial/setor, matrícula (Acesso) e município são usados. Colunas como CPF e RG
// são ignoradas e nunca saem do navegador.
const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const compact = value => norm(value).replace(/[^a-z0-9]/g, '');
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();

// Ordem = prioridade. "Centro-de-custo" é código numérico e não é usado como setor.
const ALIASES = {
  nome: ['nome', 'nomecompleto', 'colaborador', 'nomedocolaborador', 'funcionario', 'nomedofuncionario', 'empregado'],
  filial: ['filial', 'unidade'],
  setor: ['setor', 'departamento', 'area', 'lotacao', 'equipe'],
  cargo: ['funcao', 'cargo', 'funcaocargo', 'cargofuncao'],
  sexo: ['sexo', 'genero', 'sexomf'],
  matricula: ['matricula', 'acesso', 'chapa', 're', 'nmatricula', 'numeromatricula', 'codfuncionario'],
  municipio: ['municipio', 'cidade', 'localidade', 'municipiodetrabalho']
};
export const REQUIRED_COLUMNS = ['nome', 'sexo'];

// Quando não há coluna Filial, ela só vem do nome da aba se a aba for reconhecida
// ("ATIVOS R2T ITABUNA" → ITB, "ATIVOS R2T PORTO SEGURO" → PGU). Abas com outros nomes
// ("Excel - Ativos - Cadastro Tiago", "Plan1") não viram prefixo: a tela pede a filial.
const FILIAL_SIGLAS = { 'ITABUNA': 'ITB', 'ITB': 'ITB', 'PORTO SEGURO': 'PGU', 'PGU': 'PGU' };
export function filialFromSheet(name) {
  const city = clean(String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/\b(ATIVOS?|R2T|FILIAL|CLARO|BAHIA|NOVEMBRO|DEZEMBRO|\d{4})\b/g, ' '));
  return FILIAL_SIGLAS[city] || '';
}

export function normalizeSex(value) {
  const v = norm(value);
  if (['m', 'masc', 'masculino', 'homem', 'h'].includes(v)) return 'M';
  if (['f', 'fem', 'feminino', 'mulher'].includes(v)) return 'F';
  return '';
}

function mapHeader(row) {
  const cells = row.map(compact), map = {}, used = new Set();
  for (const [field, aliases] of Object.entries(ALIASES)) {
    for (const alias of aliases) {
      const index = cells.findIndex((c, i) => c === alias && !used.has(i));
      if (index >= 0) { map[field] = index; used.add(index); break; }
    }
  }
  return map;
}

export const teamName = (filial, setor) => [clean(filial).toUpperCase(), clean(setor)].filter(Boolean).join(' · ');

/**
 * rows: matriz de uma aba, como sheet_to_json(..., {header:1}). sheet: nome da aba.
 * filial: prefixo do setor quando a planilha não tem coluna Filial (null = detectar pelo nome da aba; '' = sem prefixo).
 */
export function parseRoster(rows, { sheet = '', filial = null } = {}) {
  const result = { columns: {}, missing: [], items: [], errors: [], warnings: [] };
  const where = linha => (sheet ? `${sheet}, linha ${linha}` : `Linha ${linha}`);
  const headerAt = rows.slice(0, 15).findIndex(row => 'nome' in mapHeader(row || []));
  if (headerAt < 0) { result.missing = ['nome']; result.errors.push({ linha: 0, text: `${sheet ? sheet + ': c' : 'C'}abeçalho não encontrado (a planilha precisa de uma coluna "Nome").` }); return result; }
  const map = mapHeader(rows[headerAt]);
  result.columns = map;
  result.missing = REQUIRED_COLUMNS.filter(field => !(field in map));
  const sheetFilial = 'filial' in map ? '' : clean(filial ?? filialFromSheet(sheet)).toUpperCase();
  result.filial = 'filial' in map ? null : sheetFilial;
  const cell = (row, field) => field in map ? row[map[field]] : '';
  for (let r = headerAt + 1; r < rows.length; r++) {
    const row = rows[r] || [], linha = r + 1, nome = clean(cell(row, 'nome'));
    if (!nome) continue;
    const cargo = clean(cell(row, 'cargo'));
    const equipe = teamName(cell(row, 'filial') || sheetFilial, cell(row, 'setor'));
    const municipio = clean(cell(row, 'municipio')).toUpperCase() || null;
    const item = { linha, aba: sheet, nome, sexo: normalizeSex(cell(row, 'sexo')), cargo, equipe, matricula: clean(cell(row, 'matricula')) || null, municipio };
    if (nome.length > 60) { result.errors.push({ linha, text: `${where(linha)}: nome com mais de 60 caracteres.` }); continue; }
    if (equipe.length > 80) { result.errors.push({ linha, text: `${where(linha)}: filial · setor com mais de 80 caracteres.` }); continue; }
    if (municipio && municipio.length > 80) { result.errors.push({ linha, text: `${where(linha)}: município com mais de 80 caracteres.` }); continue; }
    if (cargo.length > 40) {
      item.cargo = cargo.slice(0, 40).trim();
      result.warnings.push({ linha, text: `${where(linha)}: função encurtada para 40 caracteres ("${item.cargo}").` });
    }
    result.items.push(item);
  }
  return result;
}

/** Todas as abas: sheets = [{name, rows}]. Abas sem cabeçalho são ignoradas se outra tiver. */
export function parseSheets(sheets, { filial = null } = {}) {
  const parsed = sheets.map(({ name, rows }) => parseRoster(rows, { sheet: sheets.length > 1 || name ? name : '', filial }));
  const valid = parsed.filter(p => !(p.missing.includes('nome')));
  const used = valid.length ? valid : parsed;
  const result = { columns: used[0]?.columns || {}, missing: [...new Set(used.flatMap(p => p.missing))], items: [],
    // Filial usada como prefixo (null = a planilha tem coluna Filial; '' = sem prefixo).
    filial: used.some(p => p.filial === null) ? null : (used.map(p => p.filial).find(Boolean) || ''),
    errors: used.flatMap(p => p.errors), warnings: used.flatMap(p => p.warnings) };
  const seen = new Map();
  for (const item of used.flatMap(p => p.items)) {
    const identity = item.matricula ? 'm:' + item.matricula : 'n:' + item.nome.toLocaleLowerCase('pt-BR') + '|' + item.equipe;
    const origin = `${item.aba ? item.aba + ', ' : ''}linha ${item.linha}`;
    if (seen.has(identity)) { result.errors.push({ linha: item.linha, text: `${origin}: repetida (mesma pessoa de ${seen.get(identity)}).` }); continue; }
    seen.set(identity, origin);
    result.items.push(item);
  }
  if (!result.items.length && !result.errors.length) result.errors.push({ linha: 0, text: 'Nenhum funcionário encontrado abaixo do cabeçalho.' });
  return result;
}

export const pendingSex = items => items.filter(item => !item.sexo);
export const importPayload = items => items.filter(item => item.sexo)
  .map(({ nome, sexo, cargo, equipe, matricula, municipio }) => ({ nome, sexo, cargo, equipe: equipe || null, matricula, municipio: municipio || null }));

export function workbookSheets(XLSX, data) {
  const book = XLSX.read(data, { type: 'array', cellDates: false });
  return book.SheetNames.map(name => ({ name, rows: XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: false, blankrows: false }) }))
    .filter(sheet => sheet.rows.length);
}
