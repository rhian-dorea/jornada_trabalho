import { dsrPeriods, weekDates, uses5x2 } from './schedule-policy.js?v=20261204-3';
import { isDsrDate } from './dsr-date.js';
import { holidayFor } from './holidays.js';

export function monthlyDsr(employee, date, statusAt, restrictionsAt) {
  const year = date.getFullYear(), month = date.getMonth();
  let required = 0, granted = 0, missing = 0, available = 0;
  for (const period of dsrPeriods(date)) {
    let rests = 0;
    for (let day = period.start; day <= period.end; day++) {
      const current = new Date(year, month, day), status = statusAt(employee.id, current);
      if (holidayFor(current) || status === 'T' || status === 'H') continue;
      available++;
      if (isDsrDate(employee,current,statusAt,restrictionsAt)) rests++;
    }
    granted += rests;
    required += period.required;
    missing += Math.max(0, period.required - rests);
  }
  return { required, granted, missing, available, compliant: missing === 0 };
}

export function validateMonthlyDsrWork(employee, date, isWorking, statusAt = () => '') {
  const year = date.getFullYear(), month = date.getMonth();
  const { start, end, required } = dsrPeriods(date).find(period => date.getDate() <= period.end);
  const days = end - start + 1;
  let worked = 0;
  for (let day = start; day <= end; day++) {
    const current = new Date(year, month, day);
    if (holidayFor(current) || isWorking(employee.id, current) || statusAt(employee.id, current) === 'H') worked++;
  }
  const proposed = worked + (holidayFor(date) || isWorking(employee.id, date) || statusAt(employee.id, date) === 'H' ? 0 : 1);
  return days - proposed < required
    ? `Bloqueado: ${employee.name} precisa de ${required} DSR entre os dias ${start} e ${end}. Este lançamento deixaria ${days - proposed} dias disponíveis para DSR.` : '';
}

export function weeklyDsr(employee, date, statusAt, restrictionsAt) {
  const dates=weekDates(date), required=0; // Distribuição compensatória: total semanal é informativo.
  const granted=dates.filter(d=>isDsrDate(employee,d,statusAt,restrictionsAt)).length;
  return { required, granted, missing:Math.max(0,required-granted) };
}

export function weeklyRestRestrictions() {
  // Cinco dias na semana não tornam os dois dias restantes DSR obrigatórios.
  return [];
}

export function validate5x2Work(employee, date, statusAt, proposedStatus='T') {
  const same=d=>d.getFullYear()===date.getFullYear()&&d.getMonth()===date.getMonth()&&d.getDate()===date.getDate();
  const status=d=>same(d)?proposedStatus:statusAt(employee.id,d);
  if(proposedStatus==='T'){
    // Também protege edições anteriores à transição que afetem um ciclo posterior.
    for(let offset=-6;offset<=0;offset++){
      const window=Array.from({length:7},(_,i)=>new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset+i));
      if (uses5x2(window[6]) && window.every(d => status(d) === 'T')) {
        const format = d => d.toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit', year:'2-digit' });
        return `Bloqueado: com este lançamento, ${employee.name} trabalharia sete dias consecutivos, de ${format(window[0])} a ${format(window[6])}.`;
      }
    }
  }
  return '';
}
