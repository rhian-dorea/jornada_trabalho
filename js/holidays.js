// Importe este módulo sempre como './holidays.js?v=20261205-1': os feriados da empresa são estado do módulo.
const FIXED = [
  ['01-01', 'Confraternização Universal'], ['04-21', 'Tiradentes'],
  ['05-01', 'Dia do Trabalho'], ['09-07', 'Independência do Brasil'],
  ['10-12', 'Nossa Senhora Aparecida'], ['11-02', 'Finados'],
  ['11-15', 'Proclamação da República'], ['12-25', 'Natal']
];

export function nationalHolidays(year) {
  const dates = [...FIXED];
  if (year >= 2024) dates.push(['11-20', 'Dia Nacional de Zumbi e da Consciência Negra']);
  return dates.map(([day, nome]) => ({ data: `${year}-${day}`, nome, abrangencia: 'Nacional' }))
    .sort((a, b) => a.data.localeCompare(b.data));
}

// Mesma normalização do banco (normalizar_municipio): sem acentos, maiúsculas, espaços simples.
export const normalizeMunicipio = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/\s+/g, ' ').trim();

// Feriados da empresa (public.config_escala.feriados). Sem "municipio": valem para todos (ex.: feriado estadual).
// Com "municipio": valem só para quem trabalha naquele município.
let company = new Map(), municipal = new Map();
export function setCompanyHolidays(list = []) {
  company = new Map(); municipal = new Map();
  for (const h of Array.isArray(list) ? list : []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(h?.data || '') || !String(h?.nome || '').trim()) continue;
    const city = normalizeMunicipio(h.municipio);
    const entry = { data: h.data, nome: String(h.nome).trim(), abrangencia: city ? 'Municipal' : 'Empresa', ...(city ? { municipio: city } : {}) };
    if (city) municipal.set(`${h.data}|${city}`, entry); else company.set(h.data, entry);
  }
}

const cache = new Map();
// municipio (opcional): inclui o feriado municipal do local de trabalho da pessoa.
export function holidayFor(date, municipio) {
  const year = date.getFullYear();
  if (!cache.has(year)) cache.set(year, new Map(nationalHolidays(year).map(h => [h.data, h])));
  const data = `${year}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const city = municipio ? normalizeMunicipio(municipio) : '';
  return cache.get(year).get(data) || company.get(data) || (city && municipal.get(`${data}|${city}`)) || null;
}
// Feriado para a pessoa (nacional, da empresa ou do município dela).
export const holidayOf = (employee, date) => holidayFor(date, employee?.municipio);
