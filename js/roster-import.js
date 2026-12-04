// Leitura da planilha de ativos (.xlsx/.xls), no formato "ATIVOS CLARO BAHIA":
//   Acesso | Nome | Função | Centro-de-custo | SETOR | Municipio   (aba "ATIVOS R2T ITABUNA")
// Só nome, sexo, função, filial/setor, matrícula (Acesso) e município são usados. Colunas como CPF e RG
// são ignoradas e nunca saem do navegador.
const norm = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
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

// Quando não há coluna Filial, ela vem do nome da aba ("ATIVOS R2T ITABUNA" → ITB).
const FILIAL_SIGLAS = { 'ITABUNA': 'ITB', 'PORTO SEGURO': 'PGU' };
export function filialFromSheet(name) {
  const city = clean(String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/\b(ATIVOS?|R2T|FILIAL|CLARO|BAHIA|NOVEMBRO|DEZEMBRO|\d{4})\b/g, ' '));
  return FILIAL_SIGLAS[city] || city;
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

/** rows: matriz de uma aba, como sheet_to_json(..., {header:1}). sheet: nome da aba. */
export function parseRoster(rows, { sheet = '' } = {}) {
  const result = { columns: {}, missing: [], items: [], errors: [], warnings: [] };
  const where = linha => (sheet ? `${sheet}, linha ${linha}` : `Linha ${linha}`);
  const headerAt = rows.slice(0, 15).findIndex(row => 'nome' in mapHeader(row || []));
  if (headerAt < 0) { result.missing = ['nome']; result.errors.push({ linha: 0, text: `${sheet ? sheet + ': c' : 'C'}abeçalho não encontrado (a planilha precisa de uma coluna "Nome").` }); return result; }
  const map = mapHeader(rows[headerAt]);
  result.columns = map;
  result.missing = REQUIRED_COLUMNS.filter(field => !(field in map));
  const sheetFilial = 'filial' in map ? '' : filialFromSheet(sheet);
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
export function parseSheets(sheets) {
  const parsed = sheets.map(({ name, rows }) => parseRoster(rows, { sheet: sheets.length > 1 || name ? name : '' }));
  const valid = parsed.filter(p => !(p.missing.includes('nome')));
  const used = valid.length ? valid : parsed;
  const result = { columns: used[0]?.columns || {}, missing: [...new Set(used.flatMap(p => p.missing))], items: [],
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
