import { holidayOf } from './holidays.js?v=20261205-1';
import { calendarStatus, isDsrDate } from './dsr-date.js?v=20261205-1';
import { periodDsr } from './monthly-dsr.js?v=regime-dsr';
import { summarizeEmployeeMonth } from './monthly-summary.js?v=ferias';

// Análise de um período: mês do calendário ou ciclo da escala (ex.: 16/12 a 15/01).
export function analyzeEmployeePeriod(employee, start, end, statusAt, reasonsAt, options = {}) {
  const dates = [];
  for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) dates.push(d);
  const effective=(id,d)=>{
    const status=calendarStatus(statusAt(id,d),d,employee);
    return !status&&holidayOf(employee,d)&&reasonsAt(employee,d).length?'H':status;
  };
  return {
    summary:summarizeEmployeeMonth(employee,dates,effective,reasonsAt),
    dsr:periodDsr(employee,start,end,effective,reasonsAt,options),
    dsrDates:dates.filter(d=>isDsrDate(employee,d,effective,reasonsAt)),
    holidays:dates.filter(d=>holidayOf(employee,d)).map(d=>({date:d,holiday:holidayOf(employee,d),status:effective(employee.id,d),reasons:effective(employee.id,d)==='T'?[]:reasonsAt(employee,d)}))
  };
}

export const analyzeEmployeeMonth = (employee, date, statusAt, reasonsAt) =>
  analyzeEmployeePeriod(employee, new Date(date.getFullYear(), date.getMonth(), 1), new Date(date.getFullYear(), date.getMonth() + 1, 0), statusAt, reasonsAt);
