import { requiredMonthlyDsr, weekDates, uses5x2 } from './schedule-policy.js?v=20261204-1';
import { isDsrDate } from './dsr-date.js';
import { holidayFor } from './holidays.js';

export function monthlyDsr(employee, date, statusAt, restrictionsAt) {
  const year = date.getFullYear(), month = date.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  const required = requiredMonthlyDsr(date);
  let granted = 0, worked = 0;
  for (let day = 1; day <= days; day++) {
    const current = new Date(year, month, day), status = statusAt(employee.id, current);
    if (holidayFor(current) || status === 'T' || status === 'H') worked++;
    else if (isDsrDate(employee,current,statusAt,restrictionsAt)) granted++;
  }
  // Um descanso com dois motivos continua sendo uma única data de DSR.
  return { required, granted, missing: Math.max(0, required - granted),
    available: days - worked, compliant: granted >= required };
}

export function validateMonthlyDsrWork(employee, date, isWorking, statusAt = () => '') {
  const year = date.getFullYear(), month = date.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  const required = requiredMonthlyDsr(date);
  let worked = 0;
  for (let day = 1; day <= days; day++) {
    const current = new Date(year, month, day);
    if (holidayFor(current) || isWorking(employee.id, current) || statusAt(employee.id, current) === 'H') worked++;
  }
  const proposed = worked + (holidayFor(date) || isWorking(employee.id, date) || statusAt(employee.id, date) === 'H' ? 0 : 1);
  return days - proposed < required
    ? `Bloqueado: ${employee.name} precisa de pelo menos ${required} folgas DSR neste mês. Este lançamento deixaria somente ${days - proposed} dias disponíveis para DSR.` : '';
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
      if(uses5x2(window[6])&&window.every(d=>status(d)==='T'))return `Bloqueado: ${employee.name} não pode trabalhar sete dias consecutivos na escala 5×2.`;
    }
  }
  return '';
}
