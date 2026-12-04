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

// Feriados estaduais e municipais cadastrados em public.config_escala.feriados.
let company = new Map();
export function setCompanyHolidays(list = []) {
  company = new Map((Array.isArray(list) ? list : [])
    .filter(h => /^\d{4}-\d{2}-\d{2}$/.test(h?.data || '') && String(h?.nome || '').trim())
    .map(h => [h.data, { data: h.data, nome: String(h.nome).trim(), abrangencia: 'Empresa' }]));
}

const cache = new Map();
export function holidayFor(date) {
  const year = date.getFullYear();
  if (!cache.has(year)) cache.set(year, new Map(nationalHolidays(year).map(h => [h.data, h])));
  const data = `${year}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  return cache.get(year).get(data) || company.get(data) || null;
}
