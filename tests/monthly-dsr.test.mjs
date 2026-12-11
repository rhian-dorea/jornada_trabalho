import test from 'node:test';
import assert from 'node:assert/strict';
import { monthlyDsr, validateMonthlyDsrWork, weeklyDsr, validate5x2Work, weeklyRestRestrictions } from '../js/monthly-dsr.js';
import { requiredMonthlyDsr, setDsrPolicy } from '../js/schedule-policy.js?v=ciclo-mes';

// Cenários do regime compensatório (ACT/CCT): a meta mensal bloqueia e a semana não.
const compensatorio = fn => () => { setDsrPolicy({ regime: 'compensatorio' }); try { fn(); } finally { setDsrPolicy(); } };
import { summarizeEmployeeMonth } from '../js/monthly-summary.js';
import { nationalHolidays, holidayFor } from '../js/holidays.js?v=20261205-1';
import { calendarStatus } from '../js/dsr-date.js';

const employee = { id: 'lara', name: 'Lara' };
const date = (year, month, day) => new Date(year, month - 1, day);

test('Sarah e Lara: Folga ou descanso por dias e domingos em 20/11 soma zero DSR', () => {
  const holiday=date(2026,11,20),reasons=()=>[{kind:'dias'},{kind:'domingo'}];
  for(const name of ['Sarah','Lara'])for(const status of ['F','H','']){
    const person={id:name,name};
    const read=(_id,d)=>+d===+holiday?status:'T';
    assert.equal(monthlyDsr(person,holiday,read,reasons).granted,0);
    assert.equal(weeklyDsr(person,holiday,read,reasons).granted,0);
    assert.equal(summarizeEmployeeMonth(person,[holiday],read,reasons).rest,0);
  }
  assert.equal(calendarStatus('F',holiday),'H');
  assert.equal(calendarStatus('F',date(2026,11,24)),'F');
});

test('DSR soma folga e descansos, conta data com dois motivos uma vez e ignora vazio', () => {
  const statuses = new Map([[1,'F'],[3,'F'],[6,'T']]);
  const reasons = (_e,d) => d.getDate() === 4 ? [{kind:'dias'},{kind:'domingo'}]
    : d.getDate() === 5 ? [{kind:'domingo'}] : [];
  const result = monthlyDsr(employee,date(2026,11,1),(_id,d)=>statuses.get(d.getDate())||'',reasons);
  assert.equal(result.granted,4);
  assert.equal(result.missing,0);
  assert.equal(result.compliant,true);
  statuses.delete(3);
  const corrected = monthlyDsr(employee,date(2026,11,1),(_id,d)=>statuses.get(d.getDate())||'',reasons);
  assert.equal(corrected.granted,3);
  assert.equal(corrected.missing,1);
});

test('meses anteriores a dezembro conservam a meta de quatro DSR', () => {
  for(const role of ['Despachante','Analista','Supervisor','Coordenador']){
    const result = monthlyDsr({...employee,role},date(2026,11,1),()=>'',()=>[]);
    assert.equal(result.granted,0);
    assert.equal(result.missing,4);
  }
  assert.ok(holidayFor(date(2026,11,20)));
});

test('feriado vazio com regra de descanso não soma DSR mensal, semanal nem descanso no resumo', () => {
  const d=date(2026,11,15), reasons=()=>[{kind:'dias'},{kind:'domingo'}];
  const read=(_id,day)=>+day===+d?'':'T';
  assert.ok(holidayFor(d));
  assert.equal(monthlyDsr(employee,d,read,reasons).granted,0);
  assert.equal(weeklyDsr(employee,d,read,reasons).granted,0);
  assert.equal(summarizeEmployeeMonth(employee,[d],read,reasons).rest,0);
  for(const status of ['H','T']){
    const recorded=()=>status;
    assert.equal(monthlyDsr(employee,d,recorded,reasons).granted,0);
    assert.equal(weeklyDsr(employee,d,recorded,reasons).granted,0);
  }
  assert.equal(monthlyDsr(employee,d,(_id,day)=>+day===+d?'F':'T',reasons).granted,0);
  assert.equal(summarizeEmployeeMonth(employee,[d],()=> 'F',reasons).holidayOff,1);
});

test('compensatório: mínimo mensal reserva o número exigido em meses de 28, 29, 30 e 31 dias', compensatorio(() => {
  for(const [year,month] of [[2025,2],[2024,2],[2026,11],[2027,1],[2027,2],[2027,4],[2028,2]]){
    const days=new Date(year,month,0).getDate();
    const required=requiredMonthlyDsr(date(year,month,1));
    const eligible=Array.from({length:days},(_,i)=>date(year,month,i+1)).filter(d=>!holidayFor(d));
    const available=eligible.length-required;
    const working=(_id,d)=>eligible.slice(0,available-1).some(x=>+x===+d);
    assert.equal(validateMonthlyDsrWork(employee,eligible[available-1],working),'');
    const filled=(_id,d)=>eligible.slice(0,available).some(x=>+x===+d);
    assert.match(validateMonthlyDsrWork(employee,eligible[available],filled),new RegExp(`${required} DSR`));
    assert.equal(validateMonthlyDsrWork(employee,eligible[0],filled),'');
  }
}));

test('metas proporcionais incluem as duas pontas do período e fevereiro bissexto', () => {
  assert.equal(requiredMonthlyDsr(date(2026,11,30)),4);
  // Dezembro/2026 (escala 5×2 a partir de 14/12): 1 (1–7) + 1 (8–13) + 6 (14–31: 18 dias × 2 ÷ 7 → 6).
  for(const day of [1,13,14,31]) assert.equal(requiredMonthlyDsr(date(2026,12,day)),8);
  assert.equal(requiredMonthlyDsr(date(2027,2,1)),8);
  for(const d of [date(2028,2,1),date(2027,4,1),date(2027,1,1)]) assert.equal(requiredMonthlyDsr(d),9);
});

test('compensatório: dezembro exige 1 + 1 + 6 por período (1–7, 8–13, 14–31) e permite descanso adicional', compensatorio(() => {
  const month=date(2026,12,1), rests=new Set([7,13,14,16,17,18,19,31]);
  const read=(_id,d)=>rests.has(d.getDate())?'F':'';
  const result=()=>monthlyDsr(employee,month,read,()=>[]);
  assert.equal(result().missing,0);
  rests.delete(13); rests.add(30);   // 25/12 é feriado: não conta como DSR
  assert.equal(result().granted,8);
  assert.equal(result().missing,1);
  assert.equal(result().compliant,false);
  // Com um DSR a mais em 14–31 (dia 15), qualquer dia desse período pode virar trabalho; 7 e 13 não.
  const work=(_id,d)=>![7,13,14,15,16,17,18,19,31].includes(d.getDate());
  for (const day of [7,13]) assert.match(validateMonthlyDsrWork(employee,date(2026,12,day),work),/Bloqueado/);
  for (const day of [15,31]) assert.equal(validateMonthlyDsrWork(employee,date(2026,12,day),work),'');
}));

test('9 DSR mais um feriado não trabalhado são 10 dias sem trabalho, sem DSR extra', () => {
  const dates=Array.from({length:31},(_,i)=>date(2027,1,i+1));
  const read=(_id,d)=>d.getDate()>=2&&d.getDate()<=10?'F':d.getDate()===1?'H':'T';
  assert.ok(holidayFor(dates[0]));
  assert.equal(monthlyDsr(employee,dates[0],read,()=>[]).granted,9);
  const summary=summarizeEmployeeMonth(employee,dates,read,()=>[]);
  assert.equal(summary.notWorked,10);
  assert.equal(summary.holidayOff,1);
  const coinciding=(_id,d)=>d.getDate()<=9?'F':'T';
  assert.equal(monthlyDsr(employee,dates[0],coinciding,()=>[]).granted,8);
  assert.equal(summarizeEmployeeMonth(employee,dates,coinciding,()=>[]).notWorked,9);
});

test('compensatório: Brisa pode trabalhar o sexto dia; sétimo consecutivo continua bloqueado', compensatorio(() => {
  const records=new Map(Array.from({length:5},(_,i)=>[`2026-12-${14+i}`,'T']));
  const read=(_id,d)=>records.get(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`)||'';
  assert.equal(validate5x2Work({...employee,name:'Brisa'},date(2026,12,19),read),'');
  assert.deepEqual(weeklyRestRestrictions(employee,date(2026,12,19),read),[]);
  records.set('2026-12-19','T');
  assert.match(validate5x2Work(employee,date(2026,12,20),read),/sete dias consecutivos/);
  records.set('2026-12-17','F');
  assert.equal(validate5x2Work(employee,date(2026,12,20),read),'');
  assert.equal(weeklyDsr(employee,date(2026,12,20),read,()=>[]).required,0);
  assert.equal(validate5x2Work(employee,date(2026,12,20),read,'H'),'');
}));
test('Brisa em 18/12: permite o sexto dia e identifica o intervalo se 19 já estiver lançado',()=>{
  const brisa={id:'brisa',name:'Brisa',sex:'F'}, target=date(2026,12,18);
  const days=new Set([13,14,15,16,17]);
  const read=(_id,d)=>d.getMonth()===11 && days.has(d.getDate())?'T':'';
  assert.equal(validateMonthlyDsrWork(brisa,target,(id,d)=>read(id,d)==='T',read),'');
  assert.equal(validate5x2Work(brisa,target,read),'');
  days.add(19);
  assert.match(validate5x2Work(brisa,target,read),/13\/12\/26 a 19\/12\/26/);
  days.delete(13);
  assert.equal(validate5x2Work(brisa,target,read),'');
});
test('seis dias cruzando o ano são permitidos; edição que une sete é bloqueada',()=>{
  const dates=['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01'];
  const read=(_id,d)=>dates.includes(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`)?'T':'';
  assert.equal(validate5x2Work(employee,date(2027,1,2),read),'');
  dates.push('2027-01-02');
  assert.match(validate5x2Work(employee,date(2027,1,3),read),/sete dias/);
});

test('feriados nacionais incluem 20/11 a partir de 2024; calendário não inventa pontos facultativos', () => {
  assert.equal(nationalHolidays(2026).length,9);
  assert.equal(nationalHolidays(2023).some(h=>h.data==='2023-11-20'),false);
  assert.match(holidayFor(date(2026,11,20)).nome,/Consciência Negra/);
  assert.equal(holidayFor(date(2026,2,17)),null); // Carnaval depende de localidade/regime.
  assert.equal(holidayFor(date(2026,4,3)),null); // Sexta-Feira da Paixão depende de lei local.
  assert.equal(holidayFor(date(2026,6,4)),null); // Corpus Christi não é feriado nacional geral.
  assert.equal(holidayFor(date(2026,1,1)).data,'2026-01-01');
});

test('calendário nacional não inclui feriados estaduais ou municipais', () => {
  for(const [m,d] of [[3,19],[6,24],[7,2],[7,28]])assert.equal(holidayFor(date(2026,m,d)),null);
});
