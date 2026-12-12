// Extrações da página de escalas e de funcionários em .xlsx, cada aba formatada como tabela do Excel.
// As funções que montam as linhas não usam DOM nem estado global: app.js passa os dados já filtrados
// e os acessores das regras (os mesmos da tela). Assim o que sai na planilha é o que aparece na visão.

const pad = n => String(n).padStart(2, '0');
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const WEEKDAY = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const SHEET_WEEKDAY = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

export const br = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
export const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const cycleLabel = cycle => `${br(cycle.start)} a ${br(cycle.end)}`;
// Data do Excel sem hora: meia-noite UTC evita que o fuso desloque o dia na planilha.
const excelDate = d => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));

export function cycleDays(cycle) {
  const days = [];
  for (let d = new Date(cycle.start); +d <= +cycle.end; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Semanas completas (segunda a domingo) que o ciclo toca, como na Tabela da tela: ex. ciclo 16/01 a 15/02/2027 → 11/01 a 21/02. */
export function cycleWeekDays(cycle) {
  const first = addDays(cycle.start, -((cycle.start.getDay() + 6) % 7)), last = addDays(cycle.end, (7 - cycle.end.getDay()) % 7);
  const days = [];
  for (let d = first; +d <= +last; d = addDays(d, 1)) days.push(d);
  return days;
}

// Cores das células (fundo, texto): mesmas situações da Tabela do ciclo. Qualquer outro texto na
// coluna do dia é o motivo de um descanso obrigatório (ex.: "7º dia seguido") e sai em vermelho.
// T (trabalho) azul, D (DSR) verde, F (férias) roxo e FE (feriado) amarelo, como na escala do site.
export const CODE_TONES = Object.freeze({ T: ['DBEAFE', '1E3A8A'], D: ['DCFCE7', '166534'], F: ['EDE9FE', '5B21B6'], FE: ['FEF3C7', '92400E'] });
const REST_TONE = ['FEE2E2', 'B91C1C'];
const STATUS_TONES = Object.freeze({ 'Em dia': ['DCFCE7', '166534'], Pendente: ['FEF3C7', '92400E'] });
const ACTIVE_TONES = Object.freeze({ Ativo: ['DCFCE7', '166534'], Desativado: ['F1F5F9', '64748B'] });

// Colunas da jornada de horário (migração 021). hoursOf(e) devolve colunasJornada() de jornada-horario.js;
// sem hoursOf, as colunas não entram (extração sem a jornada carregada).
const HOURS_FIELDS = [['Jornada', 'jornada', 11], ['Almoço', 'almoco', 9], ['Entrada', 'entrada', 9], ['Início almoço', 'inicioAlmoco', 10],
  ['Término almoço', 'fimAlmoco', 10], ['Saída', 'saida', 9]];
const hoursColumns = hoursOf => hoursOf ? HOURS_FIELDS.map(([header, , width]) => ({ header, width, center: true, wrap: true })) : [];
const hoursCells = (hoursOf, e) => { if (!hoursOf) return []; const h = hoursOf(e) || {}; return HOURS_FIELDS.map(([, field]) => h[field] ?? ''); };

/**
 * Escala do ciclo (aba Tabela): matrícula, funcionário, sexo, setor, gestor, ciclo, um dia por coluna e DSR do ciclo.
 * Cada dia traz T, D (DSR, inclusive o automático da tela), F (férias) ou FE.
 */
// fullWeeks: colunas de segunda a domingo das semanas que o ciclo toca (como a Tabela da tela); os dias fora do ciclo
// saem em cinza (muted) e não entram no DSR do ciclo.
export function cycleScheduleSheet({ cycle, employees, codeAt, dsrOf, hoursOf, fullWeeks = false }) {
  const days = fullWeeks ? cycleWeekDays(cycle) : cycleDays(cycle), label = cycleLabel(cycle);
  const outside = d => +d < +cycle.start || +d > +cycle.end;
  const columns = [
    { header: 'Matrícula', width: 13 }, { header: 'Funcionário', width: 36 }, { header: 'Sexo', width: 7, center: true },
    { header: 'Setor', width: 34 }, { header: 'Gestor', width: 28 }, ...hoursColumns(hoursOf), { header: 'Ciclo', width: 25 },
    ...days.map(d => ({ header: `${SHEET_WEEKDAY[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`, width: 11, center: true, wrap: true, tones: CODE_TONES, otherTone: REST_TONE, ...(outside(d) ? { muted: true } : {}) })),
    { header: 'DSR ciclo', width: 11, center: true }, { header: 'Mínimo DSR', width: 15, center: true }, { header: 'Faltam', width: 9, center: true }
  ];
  const rows = employees.map(e => {
    const dsr = dsrOf(e);
    return [e.matricula || '', e.name, e.sex || '', e.equipe || '', e.gestor || '', ...hoursCells(hoursOf, e), label, ...days.map(d => codeAt(e, d) || ''), dsr.granted, dsr.label, dsr.missing];
  });
  return { name: 'Escala do ciclo', columns, rows, freeze: 2 };
}

/**
 * Resumo do período (a tabela embaixo da escala): por funcionário, matrícula, cargo, setor, cidade, gestor, dias de
 * Trabalho, DSR, Feriado não trabalhado (e Férias, se houver) e a jornada de horário: carga, entrada, almoço e saída.
 * entries: [{ e, n: { T, D, FE, F }, cols (colunasJornada), over (carga acima do limite) }].
 */
export function periodSummarySheet({ cycle, entries }) {
  const ferias = entries.some(x => x.n.F), count = (header, tone) => ({ header, width: 11, center: true, tone });
  const almoco = c => !c.inicioAlmoco || c.inicioAlmoco === '—' ? '—' : `${c.inicioAlmoco} – ${c.fimAlmoco}`;
  const columns = [
    { header: 'Matrícula', width: 13 }, { header: 'Funcionário', width: 36 }, { header: 'Cargo', width: 22 },
    { header: 'Setor', width: 30 }, { header: 'Cidade', width: 22 }, { header: 'Gestor', width: 28 }, { header: 'Ciclo', width: 25 },
    count('Dias de trabalho', CODE_TONES.T), count('DSR', CODE_TONES.D), count('Feriado', CODE_TONES.FE), ...(ferias ? [count('Férias', CODE_TONES.F)] : []),
    { header: 'Jornada', width: 11, center: true }, { header: 'Entrada', width: 10, center: true },
    { header: 'Almoço', width: 15, center: true }, { header: 'Tempo de almoço', width: 11, center: true }, { header: 'Saída', width: 10, center: true }
  ];
  const label = cycleLabel(cycle);
  const rows = entries.map(({ e, n, cols, over }) => [
    e.matricula || '', e.name, e.role || '', e.equipe || '', e.municipio || '', e.gestor || '', label,
    n.T, n.D, n.FE, ...(ferias ? [n.F] : []),
    // Carga acima do limite da escala 5×2: a célula sai em vermelho, como na tela.
    over ? { value: cols.jornada, tone: REST_TONE } : cols.jornada, cols.entrada, almoco(cols), cols.almoco, cols.saida
  ]);
  return { name: 'Resumo do período', columns, rows, freeze: 2 };
}

/** Resumo de DSR do ciclo (mesmas colunas da análise individual) e as datas que compõem cada total. */
export function dsrSummarySheets({ cycle, entries, motiveAt, hoursOf }) {
  const label = cycleLabel(cycle);
  const person = e => [e.matricula || '', e.name];
  const summary = {
    name: 'Resumo DSR', freeze: 2,
    columns: [
      { header: 'Matrícula', width: 13 }, { header: 'Funcionário', width: 36 }, { header: 'Sexo', width: 7, center: true },
      { header: 'Cargo', width: 18 }, { header: 'Setor', width: 34 }, { header: 'Município', width: 20 }, { header: 'Gestor', width: 28 },
      ...hoursColumns(hoursOf), { header: 'Ciclo', width: 25 }, { header: 'Trabalhou', width: 11, center: true }, { header: 'Não trabalhou', width: 14, center: true },
      { header: 'DSR', width: 8, center: true }, { header: 'Mínimo DSR', width: 15, center: true }, { header: 'Faltam', width: 9, center: true },
      { header: 'Feriados sem trabalho', width: 12, center: true }, { header: 'Situação DSR', width: 14, center: true, tones: STATUS_TONES },
      { header: 'Meta da empresa (faltam)', width: 14, center: true }
    ],
    rows: entries.map(({ employee: e, summary: s, dsr }) => [
      ...person(e), e.sex || '', e.role || '', e.equipe || '', e.municipio || '', e.gestor || '', ...hoursCells(hoursOf, e), label,
      s.worked, s.notWorked, dsr.granted, dsr.label, dsr.missing, s.holidayOff, dsr.compliant ? 'Em dia' : 'Pendente', dsr.goalMissing || 0
    ])
  };
  const dates = {
    name: 'Datas de DSR', freeze: 2,
    columns: [{ header: 'Matrícula', width: 13 }, { header: 'Funcionário', width: 36 }, { header: 'Data', width: 12, date: true, center: true },
      { header: 'Dia', width: 7, center: true }, { header: 'Motivo', width: 50 }],
    rows: entries.flatMap(({ employee: e, dsrDates }) => dsrDates.map(d => [...person(e), excelDate(d), WEEKDAY[d.getDay()], motiveAt(e, d) || 'DSR marcado']))
  };
  const holidays = {
    name: 'Feriados', freeze: 2,
    columns: [{ header: 'Matrícula', width: 13 }, { header: 'Funcionário', width: 36 }, { header: 'Data', width: 12, date: true, center: true },
      { header: 'Feriado', width: 30 }, { header: 'Situação', width: 16 }, { header: 'Motivo do descanso', width: 40 }],
    rows: entries.flatMap(({ employee: e, holidays: list }) => list.map(h => [...person(e), excelDate(h.date), h.holiday.nome,
      h.status === 'T' ? 'Trabalhou' : h.status === 'H' ? 'Não trabalhou' : 'Sem lançamento', h.reasons.map(r => r.short).join(' · ')]))
  };
  return [summary, dates, holidays];
}

/** Lista de funcionários da tela Funcionários (com a busca e a situação escolhidas) e a jornada vigente hoje. */
export function employeesSheet(employees, hoursOf) {
  return {
    name: 'Funcionários', freeze: 2,
    columns: [{ header: 'Matrícula', width: 13 }, { header: 'Funcionário', width: 36 }, { header: 'Sexo', width: 7, center: true },
      { header: 'Cargo', width: 18 }, { header: 'Setor', width: 40 }, { header: 'Município', width: 20 }, { header: 'Gestor', width: 30 },
      ...hoursColumns(hoursOf), { header: 'Situação', width: 12, center: true, tones: ACTIVE_TONES }],
    rows: employees.map(e => [e.matricula || '', e.name, e.sex || '', e.role || '', e.equipe || '', e.municipio || '', e.gestor || '',
      ...hoursCells(hoursOf, e), e.ativo ? 'Ativo' : 'Desativado'])
  };
}

// ExcelJS (gera a formatação de tabela, cores e painéis congelados), carregado só quando necessário e conferido por SRI.
const EXCELJS = {
  src: 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
  integrity: 'sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz'
};
let loading = null;
export function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    Object.assign(script, { src: EXCELJS.src, integrity: EXCELJS.integrity, crossOrigin: 'anonymous', async: true });
    script.onload = () => window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('Biblioteca de planilhas indisponível.'));
    script.onerror = () => { loading = null; reject(new Error('Não foi possível carregar a biblioteca de planilhas. Verifique a conexão.')); };
    document.head.append(script);
  });
  return loading;
}

const NAVY = '0A2257';
// Dias fora do ciclo: cabeçalho e células vazias em cinza.
const MUTED_HEAD = ['D5DBE4', '4B5B70'], MUTED = ['F1F3F6', '7A8799'];
const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + argb } });
// Linhas aproximadas que um texto ocupa numa célula com quebra automática (largura em caracteres).
export const wrappedLines = (text, width) => String(text).split(' · ')
  .reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / Math.max(1, width - 2))), 0);

/** Monta a pasta: título, linhas de informação e, abaixo, a tabela do Excel (filtro, listras, cabeçalho fixo). */
/**
 * Nomes das colunas da tabela do Excel: sem quebra de linha, nunca vazios e sem repetir (o Excel compara
 * sem diferenciar maiúsculas). Coluna sem nome vira "Coluna N"; repetida ganha " (2)", " (3)"...
 */
export function columnNames(columns) {
  const seen = new Set();
  return columns.map((c, i) => {
    const base = String(c?.header ?? '').replace(/\s+/g, ' ').trim().slice(0, 250) || 'Coluna ' + (i + 1);
    let name = base;
    for (let n = 2; seen.has(name.toLocaleLowerCase('pt-BR')); n++) name = base + ' (' + n + ')';
    seen.add(name.toLocaleLowerCase('pt-BR'));
    return name;
  });
}

export async function downloadExtraction({ filename, title, info = [], sheets }) {
  const ExcelJS = await loadExcelJS();
  const book = new ExcelJS.Workbook();
  book.creator = 'Controle Jornada R2 Telecom';
  book.created = new Date();
  sheets.forEach((sheet, index) => {
    const headerRow = info.length + 3;
    const ws = book.addWorksheet(sheet.name.slice(0, 31), { views: [{ state: 'frozen', xSplit: sheet.freeze || 0, ySplit: headerRow }] });
    ws.getCell(1, 1).value = title + (sheets.length > 1 ? ' · ' + sheet.name : '');
    ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF' + NAVY } };
    info.forEach((line, i) => { const cell = ws.getCell(2 + i, 1); cell.value = line; cell.font = { italic: true, size: 9, color: { argb: 'FF64748B' } }; });
    const empty = !sheet.rows.length;
    const names = columnNames(sheet.columns);
    // Célula { value, tone }: valor com cor própria (ex.: jornada acima do limite).
    const raw = (empty ? [sheet.columns.map((_, i) => (i === 1 ? 'Nenhum registro para os filtros escolhidos.' : ''))] : sheet.rows)
      .map(row => names.map((_, i) => row[i] ?? ''));
    const own = v => v && typeof v === 'object' && !(v instanceof Date) && 'value' in v;
    const cellTones = raw.map(row => row.map(v => own(v) ? v.tone || null : null));
    const rows = raw.map(row => row.map(v => own(v) ? v.value ?? '' : v));
    ws.addTable({
      name: 'Tabela' + (index + 1), ref: 'A' + headerRow, headerRow: true, totalsRow: false,
      style: { theme: 'TableStyleMedium2', showRowStripes: true },
      columns: names.map(name => ({ name, filterButton: true })), rows
    });
    // O Excel exige que o texto da célula de cabeçalho seja igual ao nome da coluna da tabela; se não for,
    // ele "repara" o arquivo e a coluna fica sem nome. Grava os nomes de novo, explicitamente.
    names.forEach((name, i) => { ws.getCell(headerRow, i + 1).value = name; });
    const lines = rows.map(() => 1);
    sheet.columns.forEach((c, i) => {
      const column = ws.getColumn(i + 1);
      column.width = c.width || 12;
      if (empty) return;
      for (let r = 0; r < rows.length; r++) {
        const cell = ws.getCell(headerRow + 1 + r, i + 1);
        if (c.date) cell.numFmt = 'dd/mm/yyyy';
        if (c.center || c.wrap) cell.alignment = { horizontal: c.center ? 'center' : 'left', vertical: 'middle', wrapText: Boolean(c.wrap) };
        // Cor: a da célula, a do valor (tones), a de qualquer outro texto (otherTone) ou a fixa da coluna (tone).
        const tone = cellTones[r][i] || c.tones?.[cell.value] || (c.otherTone && cell.value ? c.otherTone : null) || (c.tone && cell.value !== '' ? c.tone : null);
        if (c.wrap && typeof cell.value === 'string') lines[r] = Math.max(lines[r], wrappedLines(cell.value, c.width || 12));
        if (tone) { cell.fill = fill(tone[0]); cell.font = { bold: true, color: { argb: 'FF' + tone[1] } }; }
        else if (c.muted) { cell.fill = fill(MUTED[0]); cell.font = { color: { argb: 'FF' + MUTED[1] } }; }
      }
    });
    // Motivos por extenso quebram a linha dentro da célula: a altura acompanha o maior texto.
    lines.forEach((n, r) => { if (n > 1) ws.getRow(headerRow + 1 + r).height = 15 * n; });
    const header = ws.getRow(headerRow);
    header.height = 30;
    header.eachCell(cell => { cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
    // Dias fora do ciclo (só completam a semana): cabeçalho cinza, como os dias hachurados da Tabela da tela.
    sheet.columns.forEach((c, i) => { if (c.muted) { const cell = ws.getCell(headerRow, i + 1); cell.fill = fill(MUTED_HEAD[0]); cell.font = { bold: true, color: { argb: 'FF' + MUTED_HEAD[1] } }; } });
  });
  const buffer = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const safeFileName = text => String(text).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
