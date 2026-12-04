export const CHANGE_DATE = new Date(2026, 11, 16);
export const uses5x2 = date => date >= CHANGE_DATE;
export function dsrPeriods(date) {
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  const end = last.getDate();
  if (last < CHANGE_DATE) return [{ start: 1, end, required: 4 }];
  const transition = date.getFullYear() === CHANGE_DATE.getFullYear() && date.getMonth() === CHANGE_DATE.getMonth();
  const start = transition ? CHANGE_DATE.getDate() : 1;
  const proportional = { start, end, required: Math.ceil((end - start + 1) * 2 / 7) };
  return transition ? [
    { start: 1, end: 7, required: 1 },
    { start: 8, end: 14, required: 1 },
    { start: 15, end: 15, required: 0 },
    proportional
  ] : [proportional];
}

export const requiredMonthlyDsr = date => dsrPeriods(date).reduce((sum, period) => sum + period.required, 0);
export function weekDates(date) {
  const start = new Date(date.getFullYear(),date.getMonth(),date.getDate()-(date.getDay()+6)%7);
  return Array.from({length:7},(_,i)=>new Date(start.getFullYear(),start.getMonth(),start.getDate()+i));
}
