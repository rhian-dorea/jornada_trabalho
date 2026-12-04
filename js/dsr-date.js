import { holidayFor, holidayOf } from './holidays.js?v=20261205-1';

// Política da empresa: feriados nacionais não entram no DSR, inclusive Folgas antigas.
export const calendarStatus = (status,date,employee) => status === 'F' && holidayOf(employee,date) ? 'H' : status;
export function isDsrDate(employee, date, statusAt, restrictionsAt) {
  if (holidayOf(employee, date)) return false;
  const status = statusAt(employee.id, date);
  return status === 'F' || !status && restrictionsAt(employee, date).length > 0;
}
