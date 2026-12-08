import { safe } from './csv.js';

const pad = n => String(n).padStart(2, '0');
// D = DSR e F = Férias (migração 026), como na escala do site.
export const LABELS = Object.freeze({ T: 'T', HT: 'T (feriado)', F: 'D', H: 'FERIADO', V: 'F' });

// Biblioteca oficial SheetJS, carregada só quando necessária e conferida por SRI.
const SHEETJS = {
  src: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
  integrity: 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT'
};
let loading = null;
export function loadSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    Object.assign(script, { src: SHEETJS.src, integrity: SHEETJS.integrity, crossOrigin: 'anonymous', async: true });
    script.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error('Biblioteca de planilhas indisponível.'));
    script.onerror = () => { loading = null; reject(new Error('Não foi possível carregar a biblioteca de planilhas. Verifique a conexão.')); };
    document.head.append(script);
  });
  return loading;
}

/** Matriz da escala: uma linha por pessoa, uma coluna por dia do período (ciclo). */
export function scheduleRows({ employees, days, codes }) {
  const idx = days.map((d, i) => i).filter(i => days[i].inPeriod);
  const header = ['Colaborador', 'Cargo', 'Setor', 'Município', 'Sexo',
    ...idx.map(i => `${pad(days[i].date.getDate())}/${pad(days[i].date.getMonth() + 1)}/${days[i].date.getFullYear()}`), 'DSR no mês'];
  const rows = employees.map((e, pi) => [safe(e.nome ?? e.name), safe(e.cargo ?? e.role ?? ''), safe(e.equipe ?? ''), safe(e.municipio ?? ''),
    (e.sexo ?? e.sex) === 'F' ? 'F' : 'M', ...idx.map(i => LABELS[codes[pi][i]]), idx.filter(i => codes[pi][i] === 'F').length]);
  const footer = ['Trabalhando no dia', '', '', '', '', ...idx.map(i => codes.filter(row => row[i] === 'T' || row[i] === 'HT').length), ''];
  return [header, ...rows, footer];
}

export function downloadWorkbook(XLSX, sheets, filename) {
  const book = XLSX.utils.book_new();
  for (const { name, rows } of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = rows[0].map((_, i) => ({ wch: i === 0 ? 34 : i < 4 ? 24 : i === 4 ? 5 : 11 }));
    XLSX.utils.book_append_sheet(book, sheet, name.slice(0, 31));
  }
  XLSX.writeFile(book, filename);
}
