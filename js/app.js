import { analyzeEmployeePeriod } from './employee-month-analysis.js?v=ciclo-14';
import { calendarStatus } from './dsr-date.js?v=20261205-1';
import { db, configured, profile, employees, journeys, saveEmployee, saveJourney, companySettings, scheduleConfig, managers, setManager, workHours, schedulePatterns, vacations, saveVacation, removeVacation, dsrRegimes } from './data.js?v=ciclo-mes';
import { definirFerias, feriasNoDia, feriasCarregadas, validarFerias, descreverFerias, diasDeFerias, voltaMinima, voltaPadrao, ultimoDia, brKey, dsrDepoisDasFerias, FERIAS_MIN_DIAS, FERIAS_PADRAO_DIAS } from './ferias.js?v=ferias';
import { validateWork, assessWork, workRestrictions, workWarnings, canonicalRole } from './rules.js?v=ciclo-14';
import { defaults, normalizeSettings, coverageGap, scheduleConfigFrom } from './settings.js?v=ciclo-14';
import { dayPeople, showCoverageAlert, mondayOffset } from './calendar-state.js?v=20261119-2';
import { validateMonthlyDsrWork, validateWeeklyDsrWork, validateWeeklyDsrMax, validateCycleDsrWork, validate5x2Work, weeklyDsr, weeklyRestRestrictions, cycleRestRestrictions } from './monthly-dsr.js?v=ciclo-14';
import { periodRanges, cycleStartingIn, cycleFor, setDsrPolicy, getDsrPolicy, activeCycleTarget, policyFor, setRegimesFuncionarios, inicioDaRegra } from './schedule-policy.js?v=ciclo-14';
import { holidayFor, holidayOf, setCompanyHolidays } from './holidays.js?v=20261205-1';
import { initGenerator } from './generator-page.js?v=ciclo-14';
import { cycleScheduleSheet, dsrSummarySheets, employeesSheet, downloadExtraction, cycleLabel, isoDate, safeFileName } from './extracoes.js?v=ferias';
import { JORNADA_REGRAS, AVISO_LIMITE_5X2, indexarHorarios, vigenciasNoPeriodo, colunasJornada } from './jornada-horario.js?v=jornada-extracao';
import { initHoursPage } from './jornada-page.js?v=ciclo-mes';
import { initPatternPage } from './padrao-page.js?v=ciclo-14';
import { initFixedDays, canFixDays } from './escala-fixa.js?v=ciclo-14';
import { regrasQuebradas } from './regras-quebradas.js?v=ciclo-14';
import { aplicarVisao, escolherVisao, aoMudarVisao, opcoesVisao, visaoAtual } from './visao-ciclo.js?v=ciclo-14';

// Clickjacking: o site não pode ser aberto dentro de outra página (o GitHub Pages não permite o cabeçalho
// frame-ancestors, e a CSP em <meta> não vale para isso). Dentro de um frame, esconde tudo e não inicia.
if(window.top!==window.self){
  document.documentElement.hidden=true;
  try{window.top.location.replace(window.location.href)}catch{}
  throw new Error('Controle Jornada não pode ser aberto dentro de outra página.');
}
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const add = (d,n) => new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const fromKey = k => { const p=k.split('-'); return new Date(+p[0],+p[1]-1,+p[2]); };
const today = () => { const d=new Date(); return new Date(d.getFullYear(),d.getMonth(),d.getDate()); };
const MN=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const WD=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fd=d=>pad(d.getDate())+'/'+pad(d.getMonth()+1)+'/'+String(d.getFullYear()).slice(-2);
let S={emps:[],rec:{},versions:{},empVersions:{},settings:normalizeSettings()};
const legacyBrandColors=new Set(['#2457a7','#146e67']);
let user=null, role=null, mode='t', page='schedule', D=today(), busy=false, loadSeq=0, editId=null, modalReturnFocus=null;
const rawSt=(id,d)=>(S.rec[id]||{})[key(d)]||'';
const W=(id,d)=>rawSt(id,d)==='T';
const restReasonsOn=(e,d)=>W(e.id,d)?[]:[...workRestrictions(e,d,W,S.settings.regras),...weeklyRestRestrictions(e,d,rawSt),...cycleRestRestrictions(e,d,rawSt)];
// Férias (026): o dia de férias tem situação própria 'V' (F na escala), que não é trabalho nem DSR.
const vacationOn=(id,d)=>feriasNoDia(feriasCarregadas(),id,d);
const st=(id,d)=>{
  if(vacationOn(id,d))return 'V';
  const employee=empOf(id);
  const status=calendarStatus(rawSt(id,d),d,employee);
  if(status||!holidayOf(employee,d))return status;
  return employee&&restReasonsOn(employee,d).length?'H':'';
};
const restrictionsOn=(e,d)=>st(e.id,d)||holidayOf(e,d)?[]:[...workRestrictions(e,d,W,S.settings.regras),...weeklyRestRestrictions(e,d,st),...cycleRestRestrictions(e,d,st)];
// Cabeçalhos mostram feriados de todos; a situação de cada pessoa considera também o feriado do município dela.
const holidayOn=d=>holidayFor(d);
const empOf=id=>S.byId?.get(id)||S.emps.find(e=>e.id===id);
const warningsOn=(e,d)=>workWarnings(e,d,W,S.settings.regras);
// Avisos informativos (domingo dos homens) não impedem lançar Folga para corrigir a escala.
const blockingWarningsOn=(e,d)=>warningsOn(e,d).filter(w=>w.kind!=='domingo-aviso');
const check=(e,d)=>validateMonthlyDsrWork(e,d,W,st)||validateWeeklyDsrWork(e,d,W,st)||validateCycleDsrWork(e,d,W,st)||validate5x2Work(e,d,st)||validateWork(e,d,W,S.settings.regras);
function toast(m,ok=false){const t=$('#toast');t.style.background=ok?'var(--ok)':'';t.textContent=m;t.style.display='block';clearTimeout(toast.h);toast.h=setTimeout(()=>t.style.display='none',5200)}
function applyBrand(){
  const s=S.settings;
  document.documentElement.dataset.theme=s.tema;
  const color=legacyBrandColors.has(s.cor_primaria?.toLowerCase()) ? defaults.cor_primaria :
    /^#[0-9a-f]{6}$/i.test(s.cor_primaria)?s.cor_primaria:defaults.cor_primaria;
  document.documentElement.style.setProperty('--brand',color);
  const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  document.documentElement.style.setProperty('--brand-text',rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722>.179?'#111827':'#ffffff');
}
function showPage(nextPage){
  if(!user)return;
  page=nextPage;
  if((page==='generator'||page==='pattern')&&!canGenerate())page='schedule';
  for(const [name,id,button] of [['schedule','schedulePage','bSchedule'],['generator','generatorPage','bGenerate'],['employees','employeesPage','bEmployees'],['hours','hoursPage','bHours'],['pattern','patternPage','bPattern']]){
    $('#'+id).hidden=name!==page;
    $('#'+button).classList.toggle('active',name===page);
    if(name===page)$('#'+button).setAttribute('aria-current','page');else $('#'+button).removeAttribute('aria-current');
  }
  if(page==='employees')cfg();
  if(page==='generator')generator.show();
  if(page==='hours')hoursPage.show();
  if(page==='pattern')patternPage.show();
  window.scrollTo({top:0,behavior:'instant'});
}
const criticalRest=reasons=>reasons.some(r=>r.kind==='dias'||r.kind==='domingo');
function info(e,d){
  const c=st(e.id,d);
  if(c==='V')return{c:'v',t:'F · Férias',detail:descreverFerias(vacationOn(e.id,d))};
  if(c==='T'){
    const assessment=assessWork(e,d,W,S.settings.regras);
    if(assessment.restrictions.length)return{c:'bad',t:'⛔ Descanso obrigatório',detail:assessment.restrictions.map(r=>r.short).join(' · ')};
    if(assessment.warnings.length)return{c:'exception',t:'⚠ Aviso',detail:assessment.warnings.map(r=>r.short).join(' · ')};
    return{c:'t',t:'● Trabalho',detail:''};
  }
  const reasons=restReasonsOn(e,d),alert=criticalRest(reasons)?' rule-alert':'';
  if(c==='H'||!c&&holidayOf(e,d)&&reasons.length)return{c:'h'+alert,t:'◆ Feriado — não soma DSR',detail:reasons.map(r=>r.short).join(' · ')};
  if(c==='F')return{c:'f'+alert,t:'D · DSR',detail:reasons.map(r=>r.short).join(' · ')};
  const blocked=restrictionsOn(e,d);
  if(blocked.length)return{c:'blocked',t:'⛔ Descanso obrigatório',detail:blocked.map(r=>r.short).join(' · ')};
  return{c:'z',t:'—',detail:''};
}
const SHEET_WD=['D','S','T','Q','Q','S','S'];
// D = DSR (folga) e F = Férias, na tela e nas extrações.
const SHEET_CODE={t:'T',exception:'T',bad:'T',f:'D',v:'F',h:'FE',blocked:'⛔',z:''};
const CELL_SHORT={t:'Trabalho',f:'DSR',v:'Férias',h:'Feriado',bad:'Descanso',blocked:'Descanso',exception:'Aviso',z:''};
// Jornada de horário (021): a vigente em cada dia; sem cadastro, o padrão. Nova vigência não muda dias anteriores.
const hoursIn=(e,from,to)=>vigenciasNoPeriodo(S.hours,e.id,key(from),key(to));
const hoursColumnsIn=(from,to)=>e=>colunasJornada(hoursIn(e,from,to));
function journeyCell(e,days){
  const spans=hoursIn(e,days[0],days.at(-1)),cols=colunasJornada(spans),over=spans.some(x=>x.carga>JORNADA_REGRAS.limite5x2);
  const title='Jornada '+cols.jornada+' · almoço '+cols.inicioAlmoco+'–'+cols.fimAlmoco+' · '+cols.entrada+' às '+cols.saida+' · '+cols.vigencia;
  return '<td class="jr-col'+(over?' over':'')+(spans.every(x=>x.padrao)?' std':'')+'" title="'+esc(title+(over?' · '+AVISO_LIMITE_5X2:''))+'">'+esc(cols.jornada)+'</td>';
}
// Filtro por gestor na página de escalas (gerente e geral): vazio = todos; '' = funcionários sem gestor.
const canFilterManagers=()=>(role==='gerente'||role==='geral')&&Boolean(S.managers);
let managerFilter=new Set((()=>{try{return JSON.parse(localStorage.getItem('filtroGestores')||'[]')}catch{return[]}})());
// Página de escalas (calendário, tabela, semana, análise de DSR, dia, férias e extrações): só funcionários ativos.
// Desativado some de tudo, mesmo com lançamentos no período; volta ao ser reativado. Ele continua só na tela
// Funcionários (filtro "Desativados"), para poder ser reativado.
const ativos=()=>S.emps.filter(e=>e.ativo);
const byManager=()=>canFilterManagers()&&managerFilter.size?ativos().filter(e=>managerFilter.has(e.gestor_id||'')):ativos();
// Filtros por função e por cidade (município do cadastro), todos os perfis: vazio = todas; '' = sem função / sem município.
let roleFilter=new Set(),cityFilter=new Set();
const byScope=()=>byManager().filter(e=>(!roleFilter.size||roleFilter.has(e.role||''))&&(!cityFilter.size||cityFilter.has(e.municipio||'')));
// Filtro por funcionário (todos os perfis): seleção na lista e/ou nome digitado; vale só para a página de escalas.
let nameFilter=new Set(),nameQuery='';
// Filtro de DSR (todos os perfis): 'pending' = falta ajustar o DSR do ciclo exibido; 'ok' = DSR em dia;
// 'week-ne' / 'week-lt' / 'week-gt' = alguma semana (segunda a domingo) do ciclo exibido com DSR diferente de 2,
// menos de 2 ou mais de 2.
let dsrFilter='all';
const filteredEmps=()=>{
  let list=byScope();
  if(nameFilter.size)list=list.filter(e=>nameFilter.has(e.id));
  if(nameQuery)list=list.filter(e=>plain(e.name).includes(nameQuery));
  return list;
};
const viewEmps=()=>{
  const list=filteredEmps();
  if(dsrFilter==='all')return list;
  if(WEEK_FILTERS[dsrFilter])return list.filter(e=>weekDsr(e).some(w=>WEEK_FILTERS[dsrFilter](w.n)));
  return list.filter(e=>dsrMissing(e)===(dsrFilter==='pending'));
};
// DSR lançados (D) em cada semana de segunda a domingo da regra 5×2 no ciclo exibido. A regra é 2 por semana: nem
// mais nem menos. Feriado e férias não contam como DSR; a semana com férias fica de fora. A semana que cruza o início
// ou o fim do ciclo é contada inteira (os dados carregados vão de segunda a domingo).
const WEEK_FILTERS={'week-ne':n=>n!==2,'week-lt':n=>n<2,'week-gt':n=>n>2};
const weekDsr=e=>cycleAnalysis(e,extractCycle()).dsr.weeks.filter(w=>!w.vacation).map(w=>{
  let n=0;for(let d=w.start;+d<=+w.end;d=add(d,1))if(st(e.id,d)==='F')n++;
  return {start:w.start,end:w.end,n};
});
// Mínimo de DSR do ciclo da pessoa: com férias no ciclo, a contagem recomeça na volta
// (⌈(dias da volta até o fim do ciclo) × 2 ÷ 7⌉).
function cycleTargetFor(e,cycle){
  const target=activeCycleTarget(cycle.start,cycle.end,policyFor(e.id,cycle.start));if(!target)return target;
  const flags=[];for(let d=inicioDaRegra(cycle.start);+d<=+cycle.end;d=add(d,1))flags.push(vacationOn(e.id,d));
  return dsrDepoisDasFerias(target,flags);
}
// Análise do ciclo por funcionário, guardada até o próximo render (os dados só mudam ao recarregar).
let analysisCache=new Map();
const cycleAnalysis=(e,cycle)=>{
  const k=e.id+'|'+key(cycle.start)+'|'+key(cycle.end);
  if(!analysisCache.has(k))analysisCache.set(k,analyzeEmployeePeriod(e,cycle.start,cycle.end,st,restReasonsOn,{cycleTarget:cycleTargetFor(e,cycle)}));
  return analysisCache.get(k);
};
// Falta DSR no ciclo exibido (Tabela e Mensal: ciclo que começa no mês; Semanal: ciclo da semana).
const dsrMissing=e=>cycleAnalysis(e,extractCycle()).dsr.missing>0;
// Quem ainda precisa de ajuste no DSR vem primeiro; dentro de cada grupo, a ordem alfabética se mantém.
const pendingFirst=list=>list.map((e,i)=>({e,i,p:dsrMissing(e)})).sort((a,b)=>b.p-a.p||a.i-b.i).map(x=>x.e);
const visibleOn=()=>viewEmps();
const teamColors=['#173b69','#2d5c91','#426e8c','#58628c','#3c7182'];
function colorFor(e){
  let hash=0;for(const ch of String(e.equipe||e.role))hash=(hash*31+ch.charCodeAt(0))>>>0;
  return teamColors[hash%teamColors.length];
}
// Visão mensal: só as contagens do dia; os nomes ficam no modal aberto ao clicar no dia.
function daySummary(items){
  const list=items.filter(item=>item.count);
  if(!list.length)return '<span class="day-empty">—</span>';
  return '<div class="day-counts">'+list.map(item=>'<span class="day-count '+item.css+'"><b>'+item.count+'</b> '+(item.count===1?item.one:item.many)+'</span>').join('')+'</div>';
}
function renderMonthSummary(){
  // Análise pelo ciclo da escala que começa no mês exibido (padrão: o mês do calendário).
  const y=D.getFullYear(),m=D.getMonth(),policy=getDsrPolicy(),cycle=cycleStartingIn(D),dates=[];
  for(let d=cycle.start;d<=cycle.end;d=add(d,1))dates.push(d);
  const nd=dates.filter(d=>d>=inicioDaRegra(cycle.start)).length,desde16=nd<dates.length?' (de 14/12, início da nova regra)':'';
  const cycleTarget=activeCycleTarget(cycle.start,cycle.end),compensatorio=viewEmps().filter(e=>policyFor(e.id,cycle.start).regime==='ciclo').length;
  const entries=viewEmps().map(e=>({employee:e,...cycleAnalysis(e,cycle)}));
  const period=policy.cycleStartDay===1?MN[m]+' '+y:'Ciclo '+fd(cycle.start)+' a '+fd(cycle.end);
  const title='<div class="month-summary-head"><div><span class="eyebrow">Análise individual</span><h3>DSR e feriados · '+period+'</h3></div><span class="month-summary-count">'+entries.length+' funcionários</span></div>';
  const weekly=policy.regime==='semanal'&&cycle.end>=new Date(2026,11,14);
  const label=r=>r.required+' DSR de '+fd(r.from)+' a '+fd(r.to);
  const targets=periodRanges(cycle.start,cycle.end,'enforced').map(label),goals=periodRanges(cycle.start,cycle.end,'goal').map(label);
  const rules=[weekly?'Regra: 2 DSR em cada semana de segunda a domingo a partir de 14/12/2026 (início da escala 5×2; Portaria MTE 2.041/2026, art. 4º, § 1º)'+(cycleTarget?'; a semana que termina depois do ciclo tem suas folgas completadas no ciclo seguinte':'; semanas que atravessam o fim do ciclo contam inteiras'):'',
    targets.length?(policy.regime==='compensatorio'?'Regime compensatório (ACT/CCT): ':'Meta que bloqueia: ')+targets.join(' · '):'',
    goals.length?'Meta da empresa (aviso, não bloqueia): '+goals.join(' · '):'',
    cycleTarget?'Regime compensatório: mínimo de '+cycleTarget+' DSR por pessoa, em qualquer dia do ciclo, sem mínimo por semana = '+nd+' dias'+desde16+' × 2 ÷ 7 = '+(nd*2/7).toFixed(2).replace('.',',')+', arredondado para cima':'O total de DSR do ciclo é informativo',
    compensatorio&&!cycleTarget?compensatorio+' funcionário(s) neste ciclo no regime compensatório (escolhido em Gerar escala): para eles vale o mínimo de '+Math.ceil(nd*2/7)+' DSR no ciclo ('+nd+' dias'+desde16+' × 2 ÷ 7, arredondado para cima), sem mínimo por semana':''].filter(Boolean);
  const note='<p class="month-summary-note">'+rules.join('. ')+'. Feriados ficam fora da contagem.</p>';
  const expanded=new Set([...$('#monthSummary').querySelectorAll('details[open]')].map(el=>el.dataset.analysis));
  const rows=entries.map(({employee:e,summary:s,dsr,dsrDates,holidays})=>{
    const detailKey=e.id+'|'+y+'-'+m;
    const dsrRows=dsrDates.length?dsrDates.map(d=>{
      const reasons=restReasonsOn(e,d);
      return '<tr><td class="analysis-day'+(criticalRest(reasons)?' rule-alert':'')+'">'+fd(d)+'</td><td>'+esc(reasons.map(r=>r.short).join(' · ')||'DSR marcado')+'</td></tr>';
    }).join(''):'<tr><td colspan="2" class="analysis-empty">Nenhum DSR neste período.</td></tr>';
    const holidayRows=holidays.length?holidays.map(h=>'<tr><td>'+fd(h.date)+'</td><td>'+esc(h.holiday.nome)+'</td><td>'+esc(h.status==='T'?'Trabalhou':h.status==='H'?'Não trabalhou':'Sem lançamento')+'</td><td class="'+(criticalRest(h.reasons)?'analysis-reason-alert':'')+'">'+esc(h.reasons.map(r=>r.short).join(' · ')||'—')+'</td></tr>').join(''):'<tr><td colspan="4" class="analysis-empty">Nenhum feriado neste período.</td></tr>';
    return '<tr class="analysis-overview"><th scope="row"><span class="summary-name">'+esc(e.name)+'</span><small>'+esc([e.role,e.equipe,e.municipio].filter(Boolean).join(' · '))+'</small></th><td>'+s.worked+'</td><td>'+s.notWorked+'</td><td class="analysis-dsr-total">'+dsr.granted+'</td><td>'+esc(dsr.label)+'</td><td class="'+(dsr.missing?'analysis-missing':'')+'">'+dsr.missing+'</td><td>'+s.holidayOff+'</td><td><span class="analysis-state '+(dsr.compliant?'complete':'pending')+'">'+(dsr.compliant?'✓ Em dia':'⚠ Pendente')+'</span>'+(dsr.goalMissing?'<small class="analysis-goal">Meta da empresa: faltam '+dsr.goalMissing+'</small>':'')+'</td></tr>'+
      '<tr class="analysis-detail-row"><td colspan="8"><details class="employee-analysis" data-analysis="'+esc(detailKey)+'"'+(expanded.has(detailKey)?' open':'')+'><summary>Consultar datas de '+esc(e.name)+'</summary><div class="analysis-detail-grid"><section><h4>Datas de DSR <span>'+dsr.granted+'</span></h4><table class="analysis-detail-table" aria-label="Datas de DSR de '+esc(e.name)+'"><thead><tr><th scope="col">Data</th><th scope="col">Motivo</th></tr></thead><tbody>'+dsrRows+'</tbody></table></section><section><h4>Feriados nacionais <span>'+holidays.length+'</span></h4><p class="analysis-detail-note">Feriados não entram no total de DSR.</p><table class="analysis-detail-table" aria-label="Feriados de '+esc(e.name)+'"><thead><tr><th scope="col">Data</th><th scope="col">Feriado</th><th scope="col">Situação</th><th scope="col">Motivo do descanso</th></tr></thead><tbody>'+holidayRows+'</tbody></table></section></div></details></td></tr>';
  }).join('');
  $('#monthSummary').innerHTML=title+note+(entries.length?'<div class="month-summary-scroll" role="region" aria-label="Resumo mensal por funcionário" tabindex="0"><table class="analysis-overview-table"><thead><tr><th scope="col">Funcionário</th><th scope="col">Trabalhou</th><th scope="col">Não trabalhou</th><th scope="col">DSR</th><th scope="col">Mínimo DSR</th><th scope="col">Faltam</th><th scope="col">Feriados sem<br>trabalho</th><th scope="col">Situação DSR</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<p class="month-summary-empty">Nenhum funcionário cadastrado.</p>');
}
function renderManagerFilter(){
  const box=$('#managerFilter');box.hidden=!canFilterManagers();if(box.hidden)return;
  const counts=new Map();S.emps.filter(e=>e.ativo).forEach(e=>counts.set(e.gestor_id||'',(counts.get(e.gestor_id||'')||0)+1));
  const options=[...S.managers.filter(m=>m.ativo||counts.get(m.id)).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')).map(m=>[m.id,m.nome]),...(counts.get('')?[['','Sem gestor']]:[])];
  for(const id of [...managerFilter])if(!options.some(([value])=>value===id))managerFilter.delete(id);
  const chosen=options.filter(([id])=>managerFilter.has(id)).map(([,nome])=>nome);
  $('#mfLabel').textContent=!chosen.length?'Todos':chosen.length===1?chosen[0]:chosen.length+' gestores';
  box.classList.toggle('on',managerFilter.size>0);
  $('#mfList').innerHTML='<label class="mf-all"><input type="checkbox" data-mf="*"'+(managerFilter.size?'':' checked')+'> Todos <small>'+S.emps.filter(e=>e.ativo).length+'</small></label>'
    +options.map(([id,nome])=>'<label><input type="checkbox" data-mf="'+esc(id)+'"'+(managerFilter.has(id)?' checked':'')+'> '+esc(nome)+' <small>'+(counts.get(id)||0)+'</small></label>').join('');
}
function renderEmpFilter(){
  for(const id of [...nameFilter])if(!S.byId?.get(id)?.ativo)nameFilter.delete(id);
  const pool=byScope().sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  const chosen=pool.filter(e=>nameFilter.has(e.id));
  $('#efLabel').textContent=!nameFilter.size?'Todos':nameFilter.size===1?(S.byId.get([...nameFilter][0])?.name||'1 funcionário'):nameFilter.size+' funcionários';
  $('#clearFilters').hidden=!nameFilter.size&&!nameQuery&&dsrFilter==='all'&&!roleFilter.size&&!cityFilter.size&&!(canFilterManagers()&&managerFilter.size);
  $('#empFilter').classList.toggle('on',nameFilter.size>0);
  const q=plain($('#efSearch').value);
  const shown=pool.filter(e=>!q||plain(e.name).includes(q)||plain(e.matricula).includes(q));
  $('#efList').innerHTML=(q?'':'<label class="mf-all"><input type="checkbox" data-ef="*"'+(nameFilter.size?'':' checked')+'> Todos <small>'+pool.length+'</small></label>')
    +(chosen.length&&!q?'<div class="ef-section">Selecionados</div>'+chosen.map(e=>efOption(e)).join('')+'<div class="ef-section">Demais</div>':'')
    +(shown.filter(e=>q||!nameFilter.has(e.id)).slice(0,300).map(e=>efOption(e)).join('')||'<p class="ef-empty">Ninguém encontrado.</p>');
}
const efOption=e=>'<label><input type="checkbox" data-ef="'+esc(e.id)+'"'+(nameFilter.has(e.id)?' checked':'')+'> <span>'+esc(e.name)+'</span> <small>'+esc(e.equipe||'')+'</small></label>';
$('#efList').addEventListener('change',ev=>{
  const box=ev.target.closest('[data-ef]');if(!box)return;
  if(box.dataset.ef==='*')nameFilter.clear();else if(box.checked)nameFilter.add(box.dataset.ef);else nameFilter.delete(box.dataset.ef);
  render();
});
$('#efSearch').addEventListener('input',renderEmpFilter);
// Função e cidade: lista de marcar com a quantidade de pessoas ativas em cada opção. As contagens levam em conta
// o filtro de gestor e o outro filtro (função conta dentro das cidades escolhidas e vice-versa).
const SCOPE_FILTERS={role:{set:()=>roleFilter,field:'role',box:'#roleFilter',list:'#rfList',label:'#rfLabel',none:'Sem função',many:'funções'},
  city:{set:()=>cityFilter,field:'municipio',box:'#cityFilter',list:'#cfList',label:'#cfLabel',none:'Sem município',many:'cidades'}};
function renderScopeFilter(kind){
  const f=SCOPE_FILTERS[kind],set=f.set(),other=kind==='role'?cityFilter:roleFilter,otherField=kind==='role'?'municipio':'role';
  const base=byManager().filter(e=>e.ativo&&(!other.size||other.has(e[otherField]||''))),counts=new Map();
  base.forEach(e=>counts.set(e[f.field]||'',(counts.get(e[f.field]||'')||0)+1));
  for(const v of set)if(!counts.has(v))counts.set(v,0);
  const values=[...counts.keys()].filter(Boolean).sort((a,b)=>a.localeCompare(b,'pt-BR')).concat(counts.has('')?['']:[]);
  const name=v=>v||f.none,chosen=[...set];
  $(f.label).textContent=!chosen.length?'Todas':chosen.length===1?name(chosen[0]):chosen.length+' '+f.many;
  $(f.box).classList.toggle('on',set.size>0);
  $(f.list).innerHTML='<label class="mf-all"><input type="checkbox" data-sf="*"'+(set.size?'':' checked')+'> Todas <small>'+base.length+'</small></label>'
    +(values.length?values.map(v=>'<label class="'+(counts.get(v)?'':'zero')+'"><input type="checkbox" data-sf="'+esc(v)+'"'+(set.has(v)?' checked':'')+'> <span>'+esc(name(v))+'</span> <small>'+counts.get(v)+'</small></label>').join(''):'<p class="ef-empty">Nenhuma opção.</p>');
}
for(const kind of Object.keys(SCOPE_FILTERS))$(SCOPE_FILTERS[kind].list).addEventListener('change',ev=>{
  const box=ev.target.closest('[data-sf]');if(!box)return;
  const set=SCOPE_FILTERS[kind].set();
  if(box.dataset.sf==='*')set.clear();else if(box.checked)set.add(box.dataset.sf);else set.delete(box.dataset.sf);
  render();
});
// Filtro de DSR com as contagens do ciclo exibido (sobre os demais filtros).
function renderDsrFilter(){
  const cycle=extractCycle(),base=filteredEmps(),pending=base.filter(dsrMissing).length;
  const select=$('#dsrFilter');
  select.options[0].textContent='DSR: todos ('+base.length+')';
  select.options[1].textContent='Falta ajustar o DSR ('+pending+')';
  select.options[2].textContent='DSR em dia ('+(base.length-pending)+')';
  for(const [i,kind] of [[3,'week-ne'],[4,'week-lt'],[5,'week-gt']])
    select.options[i].textContent=select.options[i].dataset.label+' ('+base.filter(e=>weekDsr(e).some(w=>WEEK_FILTERS[kind](w.n))).length+')';
  select.value=dsrFilter;select.classList.toggle('on',dsrFilter!=='all');
  select.title='Situação do DSR em '+cycleName(cycle)+' ('+fd(cycle.start)+' a '+fd(cycle.end)+')';
}
$('#dsrFilter').addEventListener('change',()=>{dsrFilter=$('#dsrFilter').value;render()});
$('#empFilterText').addEventListener('input',()=>{nameQuery=plain($('#empFilterText').value.trim());render()});
$('#clearFilters').onclick=()=>{nameFilter.clear();roleFilter.clear();cityFilter.clear();nameQuery='';dsrFilter='all';$('#empFilterText').value='';$('#efSearch').value='';managerFilter.clear();localStorage.setItem('filtroGestores','[]');render()};
$('#mfList').addEventListener('change',ev=>{
  const box=ev.target.closest('[data-mf]');if(!box)return;
  if(box.dataset.mf==='*')managerFilter.clear();else if(box.checked)managerFilter.add(box.dataset.mf);else managerFilter.delete(box.dataset.mf);
  localStorage.setItem('filtroGestores',JSON.stringify([...managerFilter]));
  render();
});
document.addEventListener('click',ev=>{for(const id of ['managerFilter','empFilter','roleFilter','cityFilter','extractMenu']){const d=$('#'+id+' details');if(d?.open&&!ev.target.closest('#'+id))d.open=false}});
// Extrações (.xlsx): administrador, gestor, gerente e geral; o perfil funcionário só consulta na tela.
// Saem os funcionários e o ciclo da visão atual, com os filtros de gestor e de funcionário aplicados.
const canExtract=()=>['administrador','gestor','gerente','geral'].includes(role);
// Tabela e Mensal: ciclo que começa no mês exibido (como a Tabela e a análise). Semanal: ciclo da semana exibida.
const extractCycle=()=>mode==='w'?cycleFor(D):cycleStartingIn(D);
// Nome do ciclo: o mês ("Dezembro 2026") quando o ciclo é o mês do calendário.
const cycleName=c=>c.start.getDate()===1?MN[c.start.getMonth()]+' '+c.start.getFullYear():'Ciclo '+fd(c.start).slice(0,5)+' a '+fd(c.end).slice(0,5);
let extracting=false;
function renderExtractMenu(){
  $('#extractMenu').hidden=!canExtract();
  $('#exLabel').textContent=cycleName(extractCycle());
}
function filterInfo(){
  const parts=[];
  if(canFilterManagers()&&managerFilter.size)parts.push('Gestores: '+[...managerFilter].map(id=>id?S.managerById?.get(id)?.nome||'?':'Sem gestor').join(', '));
  if(roleFilter.size)parts.push('Funções: '+[...roleFilter].map(v=>v||'Sem função').join(', '));
  if(cityFilter.size)parts.push('Cidades: '+[...cityFilter].map(v=>v||'Sem município').join(', '));
  if(nameFilter.size){const names=[...nameFilter].map(id=>S.byId?.get(id)?.name).filter(Boolean);parts.push('Funcionários: '+(names.length>5?names.slice(0,5).join(', ')+' e mais '+(names.length-5):names.join(', ')))}
  const typed=$('#empFilterText').value.trim();if(typed)parts.push('Busca: "'+typed+'"');
  if(dsrFilter!=='all')parts.push({pending:'DSR: falta ajustar',ok:'DSR: em dia','week-ne':'DSR: semana sem 2','week-lt':'DSR: semana com menos de 2','week-gt':'DSR: semana com mais de 2'}[dsrFilter]);
  return 'Filtros: '+(parts.join(' · ')||'nenhum (todos os funcionários visíveis para o seu login)');
}
const extractStamp=()=>'Extraído em '+new Date().toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})+' · '+$('#user').textContent;
const cycleEmps=cycle=>{const days=[];for(let d=cycle.start;+d<=+cycle.end;d=add(d,1))days.push(d);return pendingFirst(viewEmps())};
// Na planilha, o descanso obrigatório (⛔ na tela) sai com o motivo por extenso.
const extractCode=(e,d)=>{const o=info(e,d),c=o.c.split(' ')[0];return c==='blocked'?o.detail||'Descanso obrigatório':SHEET_CODE[c]??''};
const EXTRACTIONS={
  cycle(){
    const cycle=extractCycle();
    return{file:'escala_ciclo_'+isoDate(cycle.start)+'_a_'+isoDate(cycle.end),title:'Escala do ciclo '+cycleLabel(cycle),
      info:['Legenda: T Trabalho · D DSR (folga) · F Férias · FE Feriado não trabalhado · texto em vermelho = descanso obrigatório e o motivo (ex.: 7º dia seguido, 2 domingos seguidos) · vazio = sem lançamento'],
      sheets:[cycleScheduleSheet({cycle,employees:cycleEmps(cycle),codeAt:extractCode,dsrOf:e=>cycleAnalysis(e,cycle).dsr,hoursOf:hoursColumnsIn(cycle.start,cycle.end)})]};
  },
  dsr(){
    const cycle=extractCycle();
    const entries=cycleEmps(cycle).map(e=>({employee:e,...cycleAnalysis(e,cycle)}));
    return{file:'resumo_dsr_'+isoDate(cycle.start)+'_a_'+isoDate(cycle.end),title:'Resumo de DSR · ciclo '+cycleLabel(cycle),
      info:[getDsrPolicy().regime==='ciclo'?'Feriados não contam como DSR. Regime compensatório: o ciclo precisa de dias × 2 ÷ 7 DSR, arredondado para cima (31 dias → 9), em qualquer dia do ciclo, sem mínimo por semana.':'Feriados não contam como DSR. Regra: 2 DSR em cada semana de segunda a domingo; quem foi gerado no regime compensatório precisa de dias do ciclo × 2 ÷ 7 DSR, arredondado para cima, no ciclo.'],
      sheets:dsrSummarySheets({cycle,entries,motiveAt:(e,d)=>restReasonsOn(e,d).map(r=>r.short).join(' · '),hoursOf:hoursColumnsIn(cycle.start,cycle.end)})};
  },
  employees(){
    const status=$('#empStatus').selectedOptions[0]?.textContent||'',query=$('#empSearch').value.trim();
    return{file:'funcionarios',title:'Funcionários',info:['Situação: '+status+(query?' · Busca: "'+query+'"':'')],sheets:[employeesSheet(employeesShown(),hoursColumnsIn(today(),today()))],employeeFilters:true};
  }
};
async function runExtraction(kind){
  if(!canExtract()||extracting)return;
  extracting=true;document.querySelectorAll('[data-ex]').forEach(b=>b.disabled=true);
  const details=$('#extractMenu details');if(details)details.open=false;
  try{
    const x=EXTRACTIONS[kind]();
    const lines=[...(x.employeeFilters?[]:[filterInfo()]),...x.info,extractStamp()];
    await downloadExtraction({filename:safeFileName(x.file)+'.xlsx',title:x.title,info:lines,sheets:x.sheets});
    toast('Planilha extraída.',true);
  }catch(error){toast(error?.message||'Falha ao extrair a planilha.')}
  finally{extracting=false;document.querySelectorAll('[data-ex]').forEach(b=>b.disabled=false)}
}
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-ex]');if(b&&!b.disabled)runExtraction(b.dataset.ex)});
function render(){
  analysisCache=new Map();
  const t=today();let y=D.getFullYear(),m=D.getMonth(),from,to;
  renderMonthSummary();
  renderManagerFilter();renderScopeFilter('role');renderScopeFilter('city');renderEmpFilter();renderExtractMenu();renderDsrFilter();
  if(ativos().length&&!viewEmps().length){
    $('#ttl').textContent=MN[m]+' '+y;
    $('#ruleBreaks').innerHTML='';
    $('#view').innerHTML='<div class="empty-state"><strong>Nenhum funcionário para os filtros escolhidos</strong><p>Mude a busca, a função, a cidade, a seleção de funcionários ou de gestores, ou clique em Limpar filtros.</p></div>';
    $('#alerts').innerHTML='';return;
  }
  if(!ativos().length){
    $('#ttl').textContent=MN[m]+' '+y;
    $('#ruleBreaks').innerHTML='';
    $('#view').innerHTML=S.emps.length?'<div class="empty-state"><strong>Nenhum funcionário ativo</strong><p>Funcionários desativados não aparecem na escala. Para voltar, reative em Funcionários (filtro Desativados).</p></div>'
      :'<div class="empty-state"><strong>Equipe ainda não cadastrada</strong><p>Abra Funcionários para adicionar a primeira pessoa à escala.</p></div>';
    $('#alerts').innerHTML='';return;
  }
  if(mode==='m'){
    $('#ttl').textContent=MN[m]+' '+y;
    const f=new Date(y,m,1),nd=new Date(y,m+1,0).getDate(),wks=Math.ceil((mondayOffset(f)+nd)/7);from=f;to=new Date(y,m,nd);
    // Visão do mês do calendário, do dia 1º ao último dia. Com o ciclo no mês (padrão), o ciclo é o próprio mês: sem
    // legenda nem etiquetas de início e fim de ciclo. Com outro dia de início, cada ciclo tem tom e faixa próprios.
    const mesCiclo=getDsrPolicy().cycleStartDay===1;
    const cycleOf=d=>{const c=cycleFor(d);return{...c,css:'cyc-'+((c.start.getFullYear()*12+c.start.getMonth())%2?'b':'a')}};
    let h=mesCiclo?'':'<div class="cycle-legend" aria-label="Ciclos da escala">'+[...new Map([...Array(wks*7)].map((_,i)=>cycleOf(add(f,i-mondayOffset(f)))).map(c=>[+c.start,c])).values()]
      .map(c=>'<span class="cycle-chip '+c.css+'"><i aria-hidden="true"></i>'+cycleName(c)+'</span>').join('')+'</div>';
    h+='<div class="cal">'+[1,2,3,4,5,6,0].map(i=>'<div class="h">'+WD[i]+'</div>').join('');
    for(let i=0;i<wks*7;i++){
      const d=add(f,i-mondayOffset(f)),cyc=cycleOf(d);
      const emps=visibleOn(d),working=emps.filter(e=>st(e.id,d)==='T'),off=emps.filter(e=>st(e.id,d)==='F'),holidayOff=emps.filter(e=>st(e.id,d)==='H'||!st(e.id,d)&&holidayOf(e,d)&&restReasonsOn(e,d).length).map(e=>({employee:e,reasons:restReasonsOn(e,d)}));
      const workEntries=working.map(e=>({employee:e,warnings:assessWork(e,d,W,S.settings.regras).restrictions}));
      const blocked=emps.filter(e=>st(e.id,d)!=='T').map(e=>({employee:e,reasons:restrictionsOn(e,d)})).filter(x=>x.reasons.length);
      const warnings=workEntries.filter(x=>x.warnings.length).length;
      const cover=coverageGap(d,viewEmps(),W,S.settings);
      const holiday=holidayOn(d);
      h+='<div class="d '+cyc.css+' '+(+d===+cyc.start?'cyc-start ':'')+(+d===+cyc.end?'cyc-end ':'')+(d.getMonth()!==m?'o ':'')+([0,6].includes(d.getDay())?'weekend ':'')+(d.getDay()===0?'s ':'')+(holiday?'holiday-day ':'')+(+d===+t?'t':'')+'" data-day="'+key(d)+'"><div class="day-head"><span class="n">'+d.getDate()+'</span>'+(mesCiclo?'':+d===+cyc.start?'<span class="cyc-label">Início de ciclo</span>':+d===+cyc.end?'<span class="cyc-label">Fim de ciclo</span>':'')+'<span class="weekday">'+WD[d.getDay()]+'</span></div>'
        +(showCoverageAlert(working.length,cover.missing)?'<span class="coverage-alert" title="Cobertura mínima: '+cover.minimum+' · Trabalhando: '+cover.count+'">⛔ Faltam '+cover.missing+'</span>':'')
        +(holiday?'<span class="holiday" title="'+esc(holiday.nome)+'">◆ Feriado · '+esc(holiday.nome)+'</span>':'')
        +daySummary([{count:working.length,one:'trabalha',many:'trabalham',css:'work'},{count:off.length,one:'DSR',many:'DSR',css:'off'},{count:emps.filter(e=>st(e.id,d)==='V').length,one:'de férias',many:'de férias',css:'vacation'},
          {count:blocked.length,one:'descanso necessário',many:'descansos necessários',css:'blocked'},{count:warnings,one:'aviso de exceção',many:'avisos de exceção',css:'warning'},
          {count:holidayOff.length,one:'feriado não trabalhado',many:'feriados não trabalhados',css:'holiday-off'}])
        +'<div class="day-actions">'+(canLaunch()?'<button type="button" class="day-action add" data-act="add" data-day="'+key(d)+'" aria-label="Adicionar funcionário em '+fd(d)+'">+ Adicionar</button>':'')
        +'<button type="button" class="day-action view" data-act="view" data-day="'+key(d)+'" aria-label="Visualizar funcionários salvos em '+fd(d)+': '+working.length+' trabalhando, '+off.length+' de DSR">Visualizar</button></div></div>';
    }
    $('#view').innerHTML=h+'</div>';
  }else if(mode==='t'){
    // Tabela do ciclo no formato da planilha: só os dias do ciclo (mês do calendário ou o ciclo configurado).
    const cycle=cycleStartingIn(D),s0=cycle.start,last=cycle.end;from=s0;to=last;
    $('#ttl').textContent=cycle.start.getDate()===1?MN[cycle.start.getMonth()]+' '+cycle.start.getFullYear():'Ciclo '+fd(cycle.start).slice(0,5)+' a '+fd(cycle.end);
    const days=[];for(let d=s0;+d<=+last;d=add(d,1))days.push(d);
    const inCycle=d=>d>=cycle.start&&d<=cycle.end,cycleTarget=activeCycleTarget(cycle.start,cycle.end);
    // Semanas (segunda a domingo) alternadas: uma sim, uma não, com um tom a mais; linha na segunda-feira.
    const semanaDe=d=>Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5+3)/7),sem0=semanaDe(days[0]);
    const wkCss=d=>((semanaDe(d)-sem0)%2?' wk-b':'')+(d.getDay()===1&&+d!==+days[0]?' wk-start':'');
    const colCss=d=>(inCycle(d)?'':' out-cycle')+([0,6].includes(d.getDay())?' wkd':'')+(+d===+t?' today-col':'')+(+d===+cycle.start?' cyc-first':'')+(+d===+cycle.end?' cyc-last':'')+wkCss(d);
    const tEmps=pendingFirst(viewEmps());
    let h='<p class="sheet-legend"><b>T</b> Trabalho <b>D</b> DSR <b class="v">F</b> Férias <b>FE</b> Feriado <b class="x">⛔</b> Descanso obrigatório <span>· passe o mouse para ver o detalhe</span></p>'
      +'<div class="cycle-sheet-wrap" role="region" aria-label="Tabela do ciclo '+fd(cycle.start)+' a '+fd(cycle.end)+'" tabindex="0"><table class="week-table cycle-sheet"><thead><tr><th class="nm" scope="col">Colaborador <small>'+tEmps.length+'</small></th><th scope="col" class="sx-col">Sexo</th><th scope="col" class="jr-col" title="Jornada diária (sem o almoço)">Jornada</th>';
    days.forEach(d=>{const holiday=holidayOn(d),count=tEmps.filter(e=>W(e.id,d)).length;
      h+='<th scope="col" class="day-col'+colCss(d)+(holiday?' holiday-col':'')+'" title="'+WD[d.getDay()]+', '+fd(d)+(holiday?' · Feriado · '+esc(holiday.nome):'')+' · '+count+' trabalhando">'+SHEET_WD[d.getDay()]+'<b>'+d.getDate()+'</b></th>'});
    h+='<th scope="col" class="dsr-col" title="DSR no '+(getDsrPolicy().cycleStartDay===1?'mês':'ciclo')+(cycleTarget?' / meta do ciclo':'')+'">DSR '+(getDsrPolicy().cycleStartDay===1?'mês':'ciclo')+'</th></tr></thead><tbody>';
    if(!tEmps.length)h+='<tr><td class="empty" colspan="'+(days.length+4)+'">Nenhum funcionário neste ciclo.</td></tr>';
    // Com o filtro de semana, os dias da semana fora da regra (DSR diferente de 2) ficam destacados.
    const weekCheck=WEEK_FILTERS[dsrFilter];
    tEmps.forEach(e=>{
      const an=cycleAnalysis(e,cycle),offWeeks=weekCheck?weekDsr(e).filter(w=>weekCheck(w.n)):[];
      const offWeek=d=>offWeeks.find(w=>d>=w.start&&d<=w.end);
      const rowCss=[e.ativo?'':'inactive',an.dsr.missing?'dsr-pending':''].filter(Boolean).join(' ');
      h+='<tr'+(rowCss?' class="'+rowCss+'"':'')+'><th scope="row" class="nm employee-row-header" title="'+esc([e.name,e.role,e.equipe,e.ativo?'':'Desativado',an.dsr.missing?'Falta ajustar o DSR do ciclo':''].filter(Boolean).join(' · '))+'">'+esc(e.name)+'</th><td class="sx-col">'+esc(e.sex||'')+'</td>'+journeyCell(e,days);
      days.forEach(d=>{const o=info(e,d),code=SHEET_CODE[o.c.split(' ')[0]]??'',off=offWeek(d);
        h+='<td class="c '+o.c+colCss(d)+(holidayOf(e,d)?' holiday-col':'')+(o.detail?' has-note':'')+(off?' wk-off':'')+'" data-e="'+e.id+'" data-d="'+key(d)+'" tabindex="0" role="button" title="'+esc(fd(d)+' · '+o.t+(o.detail?' · '+o.detail:'')+(off?' · semana de '+fd(off.start).slice(0,5)+' a '+fd(off.end).slice(0,5)+' com '+off.n+' DSR (a regra é 2)':''))+'" aria-label="'+esc(e.name)+' em '+key(d)+': '+esc(o.t)+(o.detail?' · '+esc(o.detail):'')+'">'+code+'</td>'});
      h+='<td class="dsr-col'+(an.dsr.missing?' pending':'')+'" title="'+esc(an.dsr.granted+' DSR no ciclo · mínimo: '+an.dsr.label+(an.dsr.missing?' · faltam '+an.dsr.missing:''))+'">'+an.dsr.granted+(cycleTargetFor(e,cycle)?'/'+an.dsr.required:'')+'</td></tr>';
    });
    $('#view').innerHTML=h+'</tbody></table></div>';
  }else{
    const s0=add(D,-mondayOffset(D)),s6=add(s0,6);from=s0;to=s6;
    $('#ttl').textContent=s0.getDate()+' '+MN[s0.getMonth()].slice(0,3)+' a '+s6.getDate()+' '+MN[s6.getMonth()].slice(0,3)+' '+s6.getFullYear();
    const weekEmps=viewEmps();
    let h='<p class="week-hint">Deslize para ver os próximos dias →</p><div class="sc" role="region" aria-label="Escala semanal" tabindex="0"><table class="week-table"><thead><tr><th class="nm" scope="col">Funcionário <small>'+weekEmps.length+'</small></th>';
    for(let i=0;i<7;i++){
      const d=add(s0,i),count=weekEmps.filter(e=>W(e.id,d)).length,holiday=holidayOn(d);
      const cover=coverageGap(d,viewEmps(),W,S.settings);
      h+='<th scope="col" class="'+(+d===+t?'today-col ':'')+(d.getDay()===0?'sunday-col ':'')+(holiday?'holiday-col':'')+'"'+(holiday?' title="Feriado · '+esc(holiday.nome)+'"':'')+'>'+WD[d.getDay()]+' '+fd(d).slice(0,5)+(holiday?' ◆':'')+'<span class="th-count">'+(count?count+' trab.':'—')+(showCoverageAlert(count,cover.missing)?' <span class="th-blocked" title="Cobertura mínima: '+cover.minimum+'">⛔ −'+cover.missing+'</span>':'')+'</span></th>';
    }
    h+='<th scope="col" class="dsr-col" title="DSR concedidos nesta semana">DSR</th></tr></thead><tbody>';
    if(!weekEmps.length)h+='<tr><td class="empty" colspan="9">Nenhum funcionário corresponde aos filtros desta semana.</td></tr>';
    weekEmps.forEach(e=>{
      const dsrWeek=weeklyDsr(e,s0,st,restrictionsOn);
      const title=[e.name,e.role,e.equipe,e.ativo?'':'Desativado'].filter(Boolean).join(' · ');
      h+='<tr'+(e.ativo?'':' class="inactive"')+'><th scope="row" class="nm employee-row-header" title="'+esc(title)+'">'+esc(e.name)+'</th>';
      // Célula de planilha: palavra curta com a cor da situação; o detalhe da regra fica no triângulo do canto (passe o mouse).
      for(let i=0;i<7;i++){const d=add(s0,i),o=info(e,d),holiday=holidayOf(e,d),short=CELL_SHORT[o.c.split(' ')[0]]??'';
        h+='<td class="c '+o.c+(+d===+t?' today-col':'')+(holiday?' holiday-col':'')+(o.detail?' has-note':'')+'" data-e="'+e.id+'" data-d="'+key(d)+'" tabindex="0" role="button" title="'+esc(o.t+(o.detail?' · '+o.detail:''))+'" aria-label="'+esc(e.name)+' em '+key(d)+': '+esc(o.t)+(o.detail?' · '+esc(o.detail):'')+'">'+short+'</td>'}
      h+='<td class="dsr-col'+(dsrWeek.missing?' pending':'')+'" title="'+dsrWeek.granted+' DSR nesta semana'+(dsrWeek.missing?' · faltam '+dsrWeek.missing:'')+'">'+dsrWeek.granted+'</td></tr>';
    });
    h+='</tbody></table></div><div class="week-mobile">';
    for(let i=0;i<7;i++){const d=add(s0,i),holiday=holidayOn(d),cover=coverageGap(d,viewEmps(),W,S.settings);
      const visibleWorking=weekEmps.filter(e=>W(e.id,d)).length;
      h+='<section class="mobile-day'+([0,6].includes(d.getDay())?' weekend':'')+(holiday?' holiday-day':'')+'"><h3>'+WD[d.getDay()]+' · '+fd(d)+(holiday?'<span class="holiday">◆ Feriado · '+esc(holiday.nome)+'</span>':'')+(showCoverageAlert(visibleWorking,cover.missing)?' <span class="coverage-alert">⛔ Faltam '+cover.missing+'</span>':'')+'</h3>'+
        (weekEmps.length?weekEmps.map(e=>{const o=info(e,d);return '<button class="mobile-row" data-e="'+e.id+'" data-d="'+key(d)+'"><span>'+esc(e.name)+'</span><span class="status-pill '+o.c+'">'+esc(o.t)+'</span>'+(o.detail?'<small>'+esc(o.detail)+'</small>':'')+'</button>'}).join(''):'<p class="empty">Nenhum funcionário encontrado.</p>')+'</section>';
    }
    $('#view').innerHTML=h+'</div>';
  }
  for(const [id,value] of [['tM','m'],['tT','t'],['tW','w']]){$('#'+id).className=mode===value?'on':'';$('#'+id).setAttribute('aria-pressed',String(mode===value))}
  $('.lg').hidden=mode==='t';
  // Aviso logo embaixo da escala (Tabela, Mensal e Semanal): quem está quebrando regra no ciclo exibido; os detalhes
  // ficam na tabela "Regras quebradas", logo abaixo dele.
  const rb=renderRuleBreaks(),nomes=[...new Map(rb.rows.map(x=>[x.e.id,x.e.name])).values()];
  $('#alerts').innerHTML=rb.rows.length?'<div class="d"><strong>Regras quebradas em '+esc(rb.period)+'</strong> · '
    +[rb.comErro.size?rb.comErro.size+' funcionário(s) com erro':'',rb.comAviso.size?rb.comAviso.size+' só com aviso':''].filter(Boolean).join(' · ')
    +': '+nomes.slice(0,5).map(n=>'<b>'+esc(n)+'</b>').join(', ')+(nomes.length>5?' e +'+(nomes.length-5)+' outro(s)':'')
    +' · <a href="#ruleBreaks">ver os detalhes na tabela abaixo</a></div>':'';
}
// Tabela "Regras quebradas" (embaixo da escala): uma linha por funcionário e regra no ciclo exibido (o mês), com os
// funcionários dos filtros. Confere 7 dias seguidos, mulher em 2 domingos seguidos, 1 DSR em domingo no mês, 2 DSR
// por semana ou o mínimo do regime compensatório (erros) e domingos seguidos dos homens (aviso).
function renderRuleBreaks(){
  const cycle=extractCycle(),period=cycleName(cycle),rows=[];
  viewEmps().forEach(e=>regrasQuebradas(e,cycle,{statusAt:st,isWorking:W,restrictionsAt:restReasonsOn,rules:S.settings.regras,dsr:cycleAnalysis(e,cycle).dsr}).forEach(x=>rows.push({e,...x})));
  rows.sort((a,b)=>(a.nivel==='erro'?0:1)-(b.nivel==='erro'?0:1)||a.e.name.localeCompare(b.e.name,'pt-BR'));
  const comErro=new Set(rows.filter(x=>x.nivel==='erro').map(x=>x.e.id)),comAviso=new Set(rows.filter(x=>!comErro.has(x.e.id)).map(x=>x.e.id));
  const total=comErro.size+comAviso.size;
  const head='<div class="month-summary-head"><div><span class="eyebrow">Conferência das regras</span><h3>Regras quebradas · '+esc(period)+'</h3></div><span class="month-summary-count'+(comErro.size?' rb-count-bad':'')+'">'+total+' funcionário'+(total===1?'':'s')+'</span></div>';
  const note='<p class="month-summary-note">Confere 7 dias seguidos de trabalho, mulher em 2 domingos seguidos, 1 DSR em domingo no ciclo e 2 DSR em cada semana (a partir de 14/12/2026) e, como aviso, domingos seguidos dos homens. Semana ou ciclo ainda sem lançamento completo não entra na conta de DSR. Clique na data para abrir o dia.</p>';
  const body=rows.map(x=>'<tr class="rb-'+x.nivel+'"><th scope="row"><span class="summary-name">'+esc(x.e.name)+'</span><small>'+esc([x.e.role,x.e.equipe].filter(Boolean).join(' · '))+'</small></th>'
    +'<td><span class="rb-tag rb-'+x.nivel+'">'+(x.nivel==='erro'?'⛔ Erro':'⚠ Aviso')+'</span></td><td>'+esc(x.regra)+'</td>'
    +'<td>'+(x.datas.length?x.datas.map(d=>'<button type="button" class="rb-date" data-rb-e="'+esc(x.e.id)+'" data-rb-d="'+key(d)+'" title="Abrir '+esc(x.e.name)+' em '+fd(d)+'">'+fd(d).slice(0,5)+'</button>').join(''):'—')+'</td>'
    +'<td>'+esc(x.sugestao)+'</td></tr>').join('');
  $('#ruleBreaks').innerHTML=head+note+(rows.length
    ?'<div class="month-summary-scroll" role="region" aria-label="Regras quebradas" tabindex="0"><table class="rule-breaks-table"><thead><tr><th scope="col">Funcionário</th><th scope="col">Situação</th><th scope="col">Regra quebrada</th><th scope="col">Datas</th><th scope="col">Como corrigir</th></tr></thead><tbody>'+body+'</tbody></table></div>'
    :'<p class="month-summary-empty rb-ok">✓ Ninguém quebrando as regras em '+esc(period)+' (funcionários dos filtros).</p>');
  return {rows,comErro,comAviso,period};
}
$('#ruleBreaks').addEventListener('click',ev=>{const b=ev.target.closest('[data-rb-d]');if(b)openDay(b.dataset.rbD,b.dataset.rbE)});

function bounds(){
  let first,last;
  if(mode!=='w'){
    const f=new Date(D.getFullYear(),D.getMonth(),1), e=new Date(D.getFullYear(),D.getMonth()+1,0),cycleEnd=cycleStartingIn(D).end;
    // Carrega também o ciclo que começa neste mês (análise individual), até o domingo da última semana.
    const end=cycleEnd>e?cycleEnd:e;
    first=add(f,-mondayOffset(f));last=add(end,6-mondayOffset(end));
  }else{
    const weekStart=add(D,-mondayOffset(D)),weekEnd=add(weekStart,6);
    const monthStart=new Date(D.getFullYear(),D.getMonth(),1),monthEnd=new Date(D.getFullYear(),D.getMonth()+1,0);
    // Inclui também o ciclo da semana exibida (extrações), da segunda do início ao domingo do fim.
    const cycle=extractCycle(),cycleFirst=add(cycle.start,-mondayOffset(cycle.start)),cycleLast=add(cycle.end,6-mondayOffset(cycle.end));
    first=[weekStart,monthStart,cycleFirst].reduce((a,b)=>b<a?b:a);
    last=[weekEnd,monthEnd,cycleLast].reduce((a,b)=>b>a?b:a);
  }
  return [key(add(first,-14)),key(add(last,14))];
}
function setSync(message,error=false){$('#sync').textContent=message;$('#sync').classList.toggle('error',error)}
function explain(error){
  if(!error)return 'Erro desconhecido.';
  if(error.code==='40001')return 'Conflito de edição. Os dados foram atualizados; revise e tente novamente.';
  if(error.code==='42501')return 'Acesso negado ou sessão expirada. Verifique suas permissões.';
  // Conta do regime compensatório (dias × 2 ÷ 7) vinda do banco: a migração 030, que deixa só 2 folgas por semana,
  // ainda não foi aplicada no Supabase.
  if(error.code==='23514'&&/regime compensatório/.test(error.message||''))return error.message+' Essa conta não vale mais (a regra é 2 folgas por semana), mas o banco ainda a usa: aplique sql/030_so_2_folgas_por_semana.sql no Supabase (SQL Editor) e tente de novo.';
  // Semana de 14 a 20/12/2026 contada só de 16/12 no banco: a migração 032 ainda não foi aplicada no Supabase.
  if(error.code==='23514'&&/semana de 16\/12\/26 a 20\/12\/26 precisa de 2 DSR/.test(error.message||''))return error.message+' O banco ainda conta essa semana só a partir de 16/12 (uma folga em 14 ou 15/12 não entra). A regra é a semana inteira, de 14 a 20/12: aplique sql/032_semana_desde_14_12.sql no Supabase (SQL Editor) e publique de novo.';
  if(error.code==='23514')return error.message;
  // Banco sem a 033: salvar_funcionario ainda não recebe a cidade (p_municipio).
  if(error.code==='PGRST202'&&/salvar_funcionario/.test(error.message||''))return 'Para salvar a cidade, rode a migração sql/033_municipio_no_cadastro.sql no Supabase (passo a passo em docs/CONFIGURACAO_SUPABASE.md). Sem ela, o restante do cadastro salva normalmente se a cidade não for alterada.';
  // 57014: o banco cancelou a consulta por tempo ("canceling statement due to statement timeout").
  if(error.code==='57014'||/statement timeout/i.test(error.message||''))return 'O banco demorou demais para responder e cancelou a leitura. Clique em Atualizar. Se continuar, aplique sql/029_leitura_rapida_jornadas.sql no Supabase.';
  return error.message || 'Falha de conexão. Tente novamente.';
}
async function refresh(){
  if(!user)return;
  const seq=++loadSeq,[start,end]=bounds();setSync('Carregando…');
  if(!S.emps.length)$('#view').innerHTML='<div class="loading-state" aria-label="Carregando escala"><span></span><span></span><span></span></div>';
  try{
    const todayKey=key(today());
    const optional=error=>{if(['42P01','42883','PGRST116','PGRST202','PGRST205'].includes(error.code))return null;throw error};
    const [emps,periodRecords,p,settings,todayRecords,scheduleRow,managerRows,hourRows,patternRows,vacationRows,regimeRows]=await Promise.all([employees(),journeys(start,end),profile(user.id),companySettings().catch(optional),
      todayKey>=start&&todayKey<=end?Promise.resolve([]):journeys(todayKey,todayKey),scheduleConfig().catch(optional),managers().catch(optional),workHours().catch(optional),schedulePatterns().catch(optional),vacations().catch(optional),dsrRegimes().catch(optional)]);
    const schedule=scheduleConfigFrom(scheduleRow);
    setDsrPolicy(aplicarVisao(schedule.policy));setCompanyHolidays(schedule.feriados);setRegimesFuncionarios([]);/* só 2 folgas por semana: as regras de DSR gravadas por funcionário (027) não valem no site */
    const records=periodRecords.concat(todayRecords);
    if(seq!==loadSeq)return;
    definirFerias(vacationRows||[]);
    if(!p?.ativo){user=null;role=null;S={emps:[],rec:{},versions:{},empVersions:{}};$('#ovDay').style.display='none';$('#main').hidden=true;$('#mainNav').hidden=true;$('#ovLogin').style.display='flex';$('#loginError').textContent='Conta sem perfil ativo.';setSync('Acesso indisponível',true);return}
    role=p.perfil;$('#user').textContent=`${p.nome} · ${p.perfil==='visualizacao'||p.perfil==='funcionario'?'funcionário':p.perfil}`;
    const rec={},versions={};
    for(const r of records){
      (rec[r.funcionario_id]??={})[r.data]=({trabalho:'T',folga:'F',feriado:'H'})[r.situacao]||'';
      versions[`${r.funcionario_id}|${r.data}`]=r.atualizado_em;
    }
    const managerNames=new Map((managerRows||[]).map(m=>[m.id,m.nome]));
    const mapped=emps.map(e=>({...e,name:e.nome,sex:e.sexo,role:canonicalRole(e.cargo),gestor:managerNames.get(e.gestor_id)||''}));
    S={emps:mapped,byId:new Map(mapped.map(e=>[e.id,e])),rec,versions,settings:normalizeSettings(settings||{}),schedule,
      managers:managerRows||null,managerById:new Map((managerRows||[]).map(m=>[m.id,m])),
      empVersions:Object.fromEntries(emps.map(e=>[e.id,e.atualizado_em])),
      hours:indexarHorarios(hourRows||[]),hoursInstalled:hourRows!==null,
      patterns:new Map((patternRows||[]).map(r=>[r.funcionario_id,r.dias])),patternsInstalled:patternRows!==null,
      vacations:vacationRows||[],vacationsInstalled:vacationRows!==null};
    applyBrand();
    $('#bGenerate').hidden=!canGenerate();$('#bPattern').hidden=!canGenerate();$('#bFixed').hidden=$('#bClear').hidden=!canFixDays(role)||!S.schedule?.installed;
    $('#bVacation').hidden=!S.vacationsInstalled;
    render();if(page==='employees')cfg();if(page==='generator')generator.refreshData();if(page==='hours')hoursPage.refreshData();if(page==='pattern')patternPage.refreshData();fixedDays.refreshData();
    if($('#ovDay').style.display==='flex')openDay($('#dB').dataset.d,$('#dB').dataset.employee||undefined);
    setSync('Sincronizado às '+new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}));
  }catch(error){if(seq===loadSeq){setSync('Falha de conexão',true);toast(explain(error));if(!S.emps.length)$('#view').innerHTML='<div class="empty-state" role="alert"><strong>Não foi possível carregar a escala</strong><p>'+esc(explain(error))+'</p><button id="retryLoad">Tentar novamente</button></div>'}}
}
async function mutate(action,onError){
  if(busy)return;
  busy=true;setSync('Salvando…');
  try{await action();await refresh();toast('Alteração salva no banco.',true);return true}
  catch(error){onError?.(error);toast(explain(error));await refresh()}
  finally{busy=false}
}
async function setSt(id,ds,v){
  if(!canLaunch())return;
  const e=S.emps.find(x=>x.id===id);if(!e)return;
  const date=fromKey(ds);
  if(vacationOn(id,date)){toast(e.name+' está de férias neste dia ('+descreverFerias(vacationOn(id,date))+'). Não é possível lançar Trabalho nem DSR.');return}
  if(v==='F'&&(restrictionsOn(e,date).length||st(id,date)==='T'&&blockingWarningsOn(e,date).length)){
    toast('O aviso de descanso ou exceção já aparece na escala; não é necessário lançar DSR neste dia.');return;
  }
  if(v==='H'){
    if(!holidayOf(e,date)){toast('Feriado não cadastrado para esta data.');return}
    const message=validateMonthlyDsrWork(e,date,W,st)||validateWeeklyDsrWork(e,date,W,st)||validateCycleDsrWork(e,date,W,st)||validate5x2Work(e,date,st,'H');if(message){toast(message);return}
  }
  // DSR (fora de feriado): no máximo 2 em cada semana de segunda a domingo.
  if(v==='F'&&!holidayOf(e,date)&&st(id,date)!=='F'){
    const message=validateWeeklyDsrMax(e,date,st);if(message){toast(message);return}
  }
  if(v==='T'&&st(id,date)!=='T'){
    const message=check(e,date);if(message){toast(message);return}
  }
  if(!v && st(id,fromKey(ds)) && !confirm(`Remover o lançamento de ${e.name} em ${ds}?`))return;
  const saved=await mutate(()=>saveJourney({p_funcionario:id,p_data:ds,p_situacao:v==='F'&&holidayOf(e,date)?'feriado':({T:'trabalho',F:'folga',H:'feriado'})[v]||null,
    p_versao:S.versions[`${id}|${ds}`]??null}));
  // Janela de um funcionário (clique na célula): fecha depois de salvar e volta o foco para a célula.
  if(saved&&$('#ovDay').style.display==='flex'&&$('#dB').dataset.employee===id&&$('#dB').dataset.d===ds){
    $('#ovDay').style.display='none';($('#view [data-e="'+id+'"][data-d="'+ds+'"]')||modalReturnFocus)?.focus();
  }
}
// Janela do dia: cada funcionário tem o grupo T · D · Limpar e os avisos da regra em destaque logo abaixo.
const DAY_OPTIONS=[['T','T','Trabalho','Dia de trabalho','seg-t'],['F','D','DSR','Descanso semanal','seg-d'],['','—','Limpar','Sem lançamento','seg-x']];
const dayNote=(kind,icon,title,text)=>'<div class="dr-note '+kind+'"><i aria-hidden="true">'+icon+'</i><span><b>'+esc(title)+'</b>'+(text?' '+esc(text):'')+'</span></div>';
const longDate=d=>{const s=d.toLocaleDateString('pt-BR',{weekday:'long',day:'2-digit',month:'long',year:'numeric'});return s.charAt(0).toUpperCase()+s.slice(1)};
function renderDayRows(ds){
  if(!ds)return;
  const d=fromKey(ds),query=$('#dSearch').value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR'),filter=$('#dFilter').value,selectedId=$('#dB').dataset.employee;
  const emps=dayPeople(visibleOn(d),selectedId).filter(e=>{
    const name=e.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
    if(!name.includes(query))return false;
    const c=st(e.id,d);
    return filter==='all'||filter==='work'&&c==='T'||filter==='off'&&c==='F'||filter==='vacation'&&c==='V'||filter==='holiday'&&c==='H'||
      filter==='blocked'&&restrictionsOn(e,d).length>0||filter==='exception'&&c==='T'&&warningsOn(e,d).length>0||filter==='empty'&&!c&&!restrictionsOn(e,d).length;
  }).sort((a,b)=>{
    const rank=e=>st(e.id,d)==='T'?0:st(e.id,d)==='F'?1:st(e.id,d)==='H'?2:st(e.id,d)==='V'?3:4;
    return rank(a)-rank(b)||a.name.localeCompare(b.name,'pt-BR');
  });
  $('#dB').innerHTML=emps.length?emps.map(e=>{
    const c=st(e.id,d),o=info(e,d),reasons=restrictionsOn(e,d),warnings=c==='T'?warningsOn(e,d):[],blockingWarnings=c==='T'?blockingWarningsOn(e,d):[],bl=c==='V'?o.detail:reasons[0]?.message||'',can=canLaunch()&&c!=='V'&&(e.ativo||c&&fixesHistory());
    const noOff=reasons.length>0||blockingWarnings.length>0;
    const meta=[e.role,e.equipe,e.ativo?'':'Desativado'].filter(Boolean).join(' · ');
    const holidayReasons=holidayOf(e,d)?restReasonsOn(e,d):[];
    const state={T:{on:c==='T',off:Boolean(bl)||!can,why:bl},F:{on:c==='F'||c==='H',off:!can||noOff,why:noOff?'Aviso já exibido na escala; DSR indisponível neste dia':''},'':{on:false,off:!c||!can||c==='V',why:''}};
    const options=DAY_OPTIONS.map(([s,letter,label,hint,css])=>{const x=state[s];
      return '<button type="button" class="seg-opt '+css+(x.on?' on':'')+'" data-s="'+s+'" data-e="'+e.id+'" aria-pressed="'+x.on+'"'+(x.why?' title="'+esc(x.why)+'"':'')+(x.off?' disabled':'')+'><i aria-hidden="true">'+letter+'</i><span><b>'+label+'</b><small>'+hint+'</small></span></button>'}).join('');
    const notes=[
      c==='V'?dayNote('vac','F','Férias.',o.detail):'',
      reasons.length?dayNote('danger','⛔','Descanso obrigatório:',reasons.map(r=>r.message).join(' · ')):'',
      warnings.length?dayNote('warn','⚠','Aviso:',warnings.map(r=>r.message).join(' · ')):'',
      holidayReasons.length?dayNote('holiday','◆','Feriado · não soma DSR:',holidayReasons.map(r=>r.short).join(' · ')):'',
      !canLaunch()?dayNote('muted','i','Somente consulta.','Seu perfil não altera escalas.'):
        !can&&c!=='V'?dayNote('muted','i','Funcionário desativado.',fixesHistory()?'Só é possível corrigir um lançamento já existente.':'Somente o administrador ou o geral corrige lançamentos.'):''
    ].join('');
    return '<div class="dr"><div class="person"><span class="av '+e.sex+'">'+esc(e.name.charAt(0).toUpperCase())+'</span><span><b>'+esc(e.name)+'</b><small>'+esc(meta)+'</small></span></div><span class="status-pill '+o.c+'">'+o.t+'</span><div class="seg" role="group" aria-label="'+esc('Situação de '+e.name)+'">'+options+'</div>'+(notes?'<div class="dr-notes">'+notes+'</div>':'')+'</div>';
  }).join(''):'<div class="empty">Nenhum funcionário encontrado para este filtro.</div>';
}
function openDay(ds,selectedId){
  if(!ds)return;
  const opening=$('#ovDay').style.display!=='flex',newDay=$('#dB').dataset.d!==ds||$('#dB').dataset.employee!==(selectedId||'');
  if(opening)modalReturnFocus=document.activeElement;
  if(newDay){$('#dSearch').value='';$('#dFilter').value='all'}
  const d=fromKey(ds),emps=dayPeople(visibleOn(d),selectedId),selectedEmployee=emps[0];
  $('#ovDay').classList.toggle('single-employee',Boolean(selectedId));
  $('#dEyebrow').textContent=selectedId?'Lançamento do dia':'Lançamentos do dia';
  $('#dT').textContent=longDate(d);
  $('#dAll').hidden=!selectedId;$('#dKeys').hidden=!selectedId||!canLaunch();
  const working=emps.filter(e=>st(e.id,d)==='T').length,off=emps.filter(e=>st(e.id,d)==='F').length,blocked=emps.filter(e=>restrictionsOn(e,d).length).length;
  const closed=emps.filter(e=>st(e.id,d)==='H').length,vacationCount=emps.filter(e=>st(e.id,d)==='V').length;
  const warnings=emps.filter(e=>st(e.id,d)==='T'&&warningsOn(e,d).length).length;
  $('#dSummary').innerHTML=(closed?'<span class="summary-holiday">'+closed+' em feriado não trabalhado</span>':'')+'<span class="summary-work">'+working+' trabalhando</span><span class="summary-off">'+off+' de DSR</span>'+(vacationCount?'<span class="summary-vacation">'+vacationCount+' de férias</span>':'')+'<span>'+ (emps.length-working-off-blocked-closed-vacationCount)+' sem lançamento</span>'+(blocked?'<span class="summary-blocked">'+blocked+' descanso'+(blocked===1?'':'s')+' necessário'+(blocked===1?'':'s')+'</span>':'')+(warnings?'<span class="summary-warning">'+warnings+' aviso'+(warnings===1?'':'s')+' de exceção</span>':'');
  $('#dB').dataset.d=ds;$('#dB').dataset.employee=selectedId||'';renderDayRows(ds);$('#ovDay').style.display='flex';
  if(opening){const selected=selectedId?$('#dB .seg-opt.on:not(:disabled)')||$('#dB .seg-opt:not(:disabled)')||$('#dAll'):null;(selected||$('#dSearch')).focus()}
}
// Lançar Trabalho/Folga: gestor, administrador e geral (022); o banco confere o acesso a cada funcionário.
const canLaunch=()=>['gestor','administrador','geral'].includes(role);
// Corrigir lançamento já existente de funcionário desativado: administrador e geral (022).
const fixesHistory=()=>role==='administrador'||role==='geral';
const plain=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
// Visualizar: lista só de leitura com quem tem lançamento salvo no dia, separado por situação.
function openView(ds){
  if(!ds)return;
  const d=fromKey(ds);
  modalReturnFocus=document.activeElement;
  $('#vT').textContent=WD[d.getDay()]+', '+fd(d);
  $('#vSearch').value='';$('#vB').dataset.d=ds;$('#vB').dataset.filter='all';$('#vEdit').hidden=!canLaunch();
  renderViewRows();
  $('#ovView').style.display='flex';$('#vSearch').focus();
}
// Etiquetas de regra com cor própria: 7º dia seguido, domingos seguidos, 5×2.
const REASON_TAG={dias:'tag-dias','domingo':'tag-domingo','domingo-aviso':'tag-domingo-aviso',semana:'tag-semana'};
const VIEW_FILTERS=[['all','Todos'],['work','Trabalho'],['off','DSR'],['vacation','Férias'],['holiday','Feriado'],['dias','7 dias seguidos'],['domingo','Domingos seguidos'],['semana','5×2 (2 DSR na semana)'],['alert','Trabalhando sem o descanso']];
function viewEntries(d){
  return visibleOn(d).filter(e=>rawSt(e.id,d)||vacationOn(e.id,d)).map(e=>{
    const c=st(e.id,d)||rawSt(e.id,d);
    const a=c==='T'?assessWork(e,d,W,S.settings.regras):null;
    const reasons=c==='T'?[...a.restrictions,...a.warnings]:restReasonsOn(e,d);
    const kinds=new Set(reasons.map(r=>r.kind==='domingo-aviso'?'domingo':r.kind));
    return{e,c,reasons,kinds,alert:c==='T'&&a.restrictions.length>0};
  });
}
const viewMatches=(x,f)=>f==='all'||f==='work'&&x.c==='T'||f==='off'&&x.c==='F'||f==='vacation'&&x.c==='V'||f==='holiday'&&x.c==='H'||f==='alert'&&x.alert||x.kinds.has(f);
function renderViewRows(){
  const ds=$('#vB').dataset.d;if(!ds)return;
  const d=fromKey(ds),query=plain($('#vSearch').value),filter=$('#vB').dataset.filter||'all';
  const saved=viewEntries(d);
  // Filtros coloridos com a contagem do dia; zero fica oculto (exceto Todos).
  $('#vSummary').innerHTML=VIEW_FILTERS.map(([f,label])=>{const n=saved.filter(x=>viewMatches(x,f)).length;
    return n||f==='all'?'<button type="button" class="view-filter vf-'+f+(f===filter?' on':'')+'" data-vf="'+f+'" aria-pressed="'+(f===filter)+'"><b>'+n+'</b> '+label+'</button>':''}).join('');
  if(!saved.length){$('#vB').innerHTML='<div class="empty">Nenhum funcionário salvo neste dia.</div>';return}
  const groups=[['T','● Trabalho','work'],['F','D · DSR','off'],['V','F · Férias','vacation'],['H','◆ Feriado não trabalhado','holiday-off']];
  const html=groups.map(([c,label,css])=>{
    const list=saved.filter(x=>x.c===c&&viewMatches(x,filter)&&(!query||[x.e.name,x.e.role,x.e.equipe,x.e.matricula].some(v=>plain(v).includes(query))))
      .sort((a,b)=>(b.alert-a.alert)||(b.reasons.length-a.reasons.length)||a.e.name.localeCompare(b.e.name,'pt-BR'));
    if(!list.length)return '';
    return '<section class="view-group '+css+'"><h3>'+label+' · '+list.length+'</h3><ul class="view-list">'+list.map(x=>{
      const tags=x.reasons.map(r=>'<span class="view-tag '+(REASON_TAG[r.kind]||'tag-outro')+'" title="'+esc(r.message||r.short)+'">'+esc(r.short)+'</span>').join('');
      return '<li class="vs-'+css+(x.alert?' vs-alert':'')+'"><b>'+esc(x.e.name)+'</b><small>'+esc([x.e.role,x.e.equipe,x.e.ativo?'':'Desativado'].filter(Boolean).join(' · '))+'</small>'+(tags?'<span class="view-tags">'+tags+'</span>':'')+'</li>'}).join('')+'</ul></section>';
  }).join('');
  $('#vB').innerHTML=html||'<div class="empty">Nenhum funcionário encontrado para este filtro.</div>';
}
$('#vSummary').addEventListener('click',ev=>{const b=ev.target.closest('[data-vf]');if(!b)return;$('#vB').dataset.filter=b.dataset.vf;renderViewRows()});
$('#vSearch').addEventListener('input',renderViewRows);
$('#vEdit').onclick=()=>{const ds=$('#vB').dataset.d,back=modalReturnFocus;$('#ovView').style.display='none';openDay(ds);modalReturnFocus=back};
// Cadastro e edição de funcionários (formulário, "+ Novo funcionário" e Editar): somente o login geral.
const canManageEmployees=()=>role==='geral';
// Trocar o gestor (definir_gestor) e importar a planilha (importar_funcionarios): só administrador e geral.
const canChooseManager=()=>role==='administrador'||role==='geral';
// Lista da tela Funcion\u00e1rios com a busca e a situa\u00e7\u00e3o escolhidas (tamb\u00e9m usada na extra\u00e7\u00e3o).
function employeesShown(){
  const query=$('#empSearch').value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
  const status=$('#empStatus').value;
  return S.emps.filter(e=>(status==='all'||status==='active'&&e.ativo||status==='inactive'&&!e.ativo)&&
    (!query||[e.name,e.role,e.equipe,e.matricula,e.municipio,e.gestor].some(value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').includes(query))));
}
function renderEmployees(){
  fillCityList();
  const visible=employeesShown();
  $('#employeeCount').textContent=visible.length+' de '+S.emps.length+' funcionário'+(S.emps.length===1?'':'s');
  $('#list').innerHTML=visible.length?visible.map(e=>'<div class="employee-item'+(e.ativo?'':' inactive')+'"><span class="av '+e.sex+'">'+esc(e.name.charAt(0).toUpperCase())+'</span><div class="employee-item-info"><b>'+esc(e.name)+'</b><small>'+esc([e.role,e.equipe,e.municipio,e.gestor&&'Gestor: '+e.gestor].filter(Boolean).join(' · ')||'Sem cargo ou equipe')+'</small></div><span class="employee-state '+(e.ativo?'active':'')+'">'+(e.ativo?'Ativo':'Desativado')+'</span>'+(canManageEmployees()?'<button data-ed="'+e.id+'">Editar</button>':'')+'</div>').join(''):'<div class="empty">Nenhum funcionário encontrado.</div>';
}
function cfg(){
  populateRoleOptions();
  renderEmployees();
  $('#employeeFormPanel').hidden=!canManageEmployees();
  $('#bNewEmployee').hidden=!canManageEmployees();
  // Importar a planilha de ativos: só administrador (próprio setor) e geral (todos), como em importar_funcionarios.
  $('#bImport').hidden=!canChooseManager();
  $('#bExportEmployees').hidden=!canExtract();
  configureSectorField();
  configureManagerField();
  updateOtherRoleVisibility();
}
const defaultRoles=['Despachante','Supervisor','Coordenador','Analista'];
// Campo Gestor (migração 018). Sem a tabela de gestores, o campo fica oculto.
function configureManagerField(selected=$('#fG').value){
  $('#managerWrap').hidden=!S.managers||!canChooseManager();
  const options=(S.managers||[]).filter(m=>m.ativo||m.id===selected);
  $('#fG').replaceChildren(new Option('Sem gestor',''),...options.map(m=>new Option(m.ativo?m.nome:m.nome+' (inativo)',m.id)));
  $('#fG').value=options.some(m=>m.id===selected)?selected:'';
}
const sectorChooser=()=>role==='geral'||role==='gestor';
function configureSectorField(){
  const chooses=sectorChooser(),select=$('#fESel'),current=select.value;
  $('#fE').hidden=chooses;select.hidden=!chooses;
  $('#fELabel').htmlFor=chooses?'fESel':'fE';
  $('#fELabel').textContent=chooses?'Setor':'Setor do login';
  const sectors=[...new Set(S.emps.map(e=>(e.equipe||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  select.replaceChildren(new Option('Selecione',''),...sectors.map(name=>new Option(name,name)),new Option('+ Adicionar outro setor','__other__'));
  select.value=[...select.options].some(option=>option.value===current)?current:'';
  updateOtherSectorVisibility();
}
function updateOtherSectorVisibility(){
  $('#otherSectorWrap').hidden=!sectorChooser()||$('#fESel').value!=='__other__';
}
function selectSector(value){
  $('#fE').value=value;
  configureSectorField();
  if(!value)$('#fESel').value='';
  else if([...$('#fESel').options].some(option=>option.value===value))$('#fESel').value=value;
  else{$('#fESel').value='__other__';$('#fEOther').value=value}
  updateOtherSectorVisibility();
}
const sectorValue=()=>(sectorChooser()?($('#fESel').value==='__other__'?$('#fEOther').value:$('#fESel').value):$('#fE').value).trim();

function populateRoleOptions(){
  const select=$('#fR'),current=select.value;
  const extra=[...new Set(S.emps.map(e=>e.role).filter(Boolean))]
    .filter(name=>!defaultRoles.some(base=>base.toLocaleLowerCase('pt-BR')===name.toLocaleLowerCase('pt-BR')))
    .sort((a,b)=>a.localeCompare(b,'pt-BR'));
  select.replaceChildren(new Option('Selecione',''),...defaultRoles.map(name=>new Option(name,name)),
    ...extra.map(name=>new Option(name,name)),new Option('+ Adicionar outro cargo','__other__'));
  select.value=current;
}
function updateOtherRoleVisibility(){
  $('#otherRoleWrap').hidden=!canManageEmployees()||$('#fR').value!=='__other__';
}
function selectRole(value){
  populateRoleOptions();
  if([...$('#fR').options].some(option=>option.value===value))$('#fR').value=value;
  else{$('#fR').value='__other__';$('#fROther').value=value}
  updateOtherRoleVisibility();
}
// Sugestões do campo Cidade: as cidades já cadastradas (a pessoa também pode digitar uma nova).
function fillCityList(){$('#fCityList').replaceChildren(...[...new Set(S.emps.map(e=>(e.municipio||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(c=>new Option(c)))}
function resetForm(){editId=null;for(const id of ['fN','fM','fCity','fE','fROther','fEOther'])$('#'+id).value='';$('#fR').value='';$('#fESel').value='';$('#fG').value='';updateOtherSectorVisibility();$('#fS').value='M';$('#fA').value='true';$('#bAdd').textContent='Adicionar';$('#fT').textContent='Adicionar funcionário';$('#bCan').hidden=true;updateOtherRoleVisibility()}
$('#view').addEventListener('click',ev=>{
  if(ev.target.id==='retryLoad'){refresh();return}
  const act=ev.target.closest('[data-act]');
  if(act){if(act.dataset.act==='view')openView(act.dataset.day);else openDay(act.dataset.day);return}
  const c=ev.target.closest('[data-e]'),dy=ev.target.closest('[data-day]');
  if(c)openDay(c.dataset.d,c.dataset.e);
  else if(dy)openDay(dy.dataset.day);
});
$('#view').addEventListener('keydown',ev=>{if((ev.key==='Enter'||ev.key===' ')&&ev.target.matches('[data-day],[data-e]')){ev.preventDefault();ev.target.click()}});
$('#dB').addEventListener('click',ev=>{const b=ev.target.closest('[data-s]');if(b&&!b.disabled)setSt(b.dataset.e,$('#dB').dataset.d,b.dataset.s)});
$('#dSearch').addEventListener('input',()=>renderDayRows($('#dB').dataset.d));
$('#dAll').onclick=()=>{const back=modalReturnFocus;openDay($('#dB').dataset.d);modalReturnFocus=back;$('#dSearch').focus()};
$('#dFilter').addEventListener('change',()=>renderDayRows($('#dB').dataset.d));
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>{$('#'+b.dataset.close).style.display='none';modalReturnFocus?.focus()});
document.addEventListener('keydown',ev=>{
  const open=['ovDay','ovView','ovFixed','ovVacation'].find(id=>$('#'+id).style.display==='flex');
  if(!open)return;
  if(ev.key==='Escape'){$('#'+open).style.display='none';modalReturnFocus?.focus();return}
  // Atalhos na janela de um funcionário: T = Trabalho, D = DSR, Delete = Limpar.
  if(open==='ovDay'&&$('#ovDay').classList.contains('single-employee')&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey&&!ev.target.matches('input,select,textarea')){
    const s=({t:'T',d:'F',delete:''})[ev.key.toLowerCase()];
    if(s!==undefined){ev.preventDefault();$('#dB .seg-opt[data-s="'+s+'"]:not(:disabled)')?.click();return}
  }
  if(ev.key!=='Tab')return;
  const items=[...$('#'+open).querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)')].filter(x=>x.offsetParent!==null);
  if(!items.length)return;
  if(ev.shiftKey&&document.activeElement===items[0]){ev.preventDefault();items.at(-1).focus()}
  else if(!ev.shiftKey&&document.activeElement===items.at(-1)){ev.preventDefault();items[0].focus()}
});
$('#bSchedule').onclick=()=>showPage('schedule');$('#bEmployees').onclick=()=>showPage('employees');$('#bGenerate').onclick=()=>showPage('generator');$('#bHours').onclick=()=>showPage('hours');$('#bPattern').onclick=()=>showPage('pattern');
// Gerar escala: gestor e administrador publicam no próprio escopo; o login geral publica em qualquer setor (022).
const canGenerate=()=>['gestor','administrador','geral'].includes(role);
const generator=initGenerator({state:()=>({emps:S.emps,role,schedule:S.schedule}),refresh,toast,explain});
// Jornada de horário: todos os perfis consultam e simulam; geral, administrador e gestor gravam (021).
const hoursPage=initHoursPage({state:()=>({emps:S.emps,role,hours:S.hours,hoursInstalled:Boolean(S.hoursInstalled)}),refresh,toast,explain});
// Padrão de escala (023): gestor, administrador e geral marcam os dias de trabalho e preenchem os 3 ciclos seguintes.
// Dias fixos e Limpar escala (página Escalas): sobrescrevem ou apagam os lançamentos dos selecionados. Mesmos perfis que lançam escala.
const fixedDays=initFixedDays({state:()=>({emps:S.emps,role,patterns:S.patterns,patternsInstalled:Boolean(S.patternsInstalled),schedule:S.schedule}),refresh,toast,explain});
// Férias (migração 026): cadastrar (gestor, administrador e geral) e consultar (todos os perfis).
// Padrão de 30 dias, mínimo de 20; ao gravar, os lançamentos dos dias de férias são apagados no banco (salvar_ferias).
let vacationBusy=false,vacationPick='',vacationAutoBack='';
const VAC_LIST_MAX=200;
const vacationPool=()=>{
  const words=plain($('#vaSearch').value.trim()).split(/\s+/).filter(Boolean);
  return S.emps.filter(e=>{if(!e.ativo)return false;const text=plain([e.name,e.matricula,e.role,e.equipe,e.municipio].join(' '));return words.every(w=>text.includes(w))})
    .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
};
// Situação de férias da pessoa para a lista: em férias agora ou próximas férias marcadas.
const vacationTag=e=>{
  const todayKey=key(today()),list=feriasCarregadas().get(e.id)||[];
  const now=list.find(f=>f.inicio<=todayKey&&f.retorno>todayKey);
  if(now)return'<span class="vac-opt-tag now">De férias · volta '+esc(brKey(now.retorno).slice(0,5))+'</span>';
  const next=list.find(f=>f.inicio>todayKey);
  return next?'<span class="vac-opt-tag">Férias em '+esc(brKey(next.inicio).slice(0,5))+'</span>':'';
};
function pickVacation(id,focus=false){
  vacationPick=id||'';renderVacation();
  const opt=vacationPick&&document.getElementById('vaOpt-'+vacationPick);
  if(opt){opt.scrollIntoView({block:'nearest'});if(focus)$('#vaEmp').focus()}
}
function openVacation(){
  modalReturnFocus=document.activeElement;
  const edit=canLaunch();
  for(const id of ['vaStart','vaBack'])$('#'+id).disabled=!edit;
  $('#vaSave').hidden=!edit;
  $('#vaIntro').hidden=!edit;
  if(!$('#vaStart').value)$('#vaStart').value=key(today());
  if(!$('#vaBack').value){vacationAutoBack=voltaPadrao($('#vaStart').value);$('#vaBack').value=vacationAutoBack}
  renderVacation();
  $('#ovVacation').style.display='flex';
  $('#vaSearch').focus();
}
function renderVacation(){
  const pool=vacationPool(),shown=pool.slice(0,VAC_LIST_MAX);
  if(vacationPick&&!S.byId?.has(vacationPick))vacationPick='';
  $('#vaEmp').innerHTML=shown.length?shown.map(e=>'<div role="option" id="vaOpt-'+esc(e.id)+'" data-id="'+esc(e.id)+'" class="vac-opt'+(e.id===vacationPick?' sel':'')+'" aria-selected="'+(e.id===vacationPick)+'">'
    +'<span class="vac-opt-main"><b>'+esc(e.name)+'</b><small>'+esc([e.matricula,e.role,e.equipe].filter(Boolean).join(' · '))+(e.municipio?' · 📍 '+esc(e.municipio):'')+'</small></span>'+vacationTag(e)+'</div>').join('')
    :'<p class="empty">Ninguém encontrado para "'+esc($('#vaSearch').value.trim())+'".</p>';
  $('#vaEmp').setAttribute('aria-activedescendant',vacationPick&&shown.some(e=>e.id===vacationPick)?'vaOpt-'+vacationPick:'');
  $('#vaCount').textContent=pool.length>shown.length?'Mostrando '+shown.length+' de '+pool.length+' · refine a busca':pool.length+' funcionário'+(pool.length===1?'':'s');
  const id=vacationPick,e=S.byId?.get(id),start=$('#vaStart').value,back=$('#vaBack').value;
  $('#vaChosen').innerHTML=e?'<span>✓ <b>'+esc(e.name)+'</b>'+(e.matricula?' · '+esc(e.matricula):'')+'</span><button type="button" class="clear-filters" id="vaUnpick">Trocar</button>':'<span class="vac-none">Nenhum funcionário escolhido: clique em um nome da lista.</span>';
  if(start)$('#vaBack').min=voltaMinima(start);
  const mine=feriasCarregadas().get(id)||[];
  const dias=diasDeFerias(start,back),errors=id?validarFerias(start,back,mine):['Escolha o funcionário.'];
  $('#vaDays').textContent=start&&back&&dias>0?dias+' dia'+(dias===1?'':'s')+' de férias: de '+brKey(start)+' a '+brKey(ultimoDia(back))+', volta em '+brKey(back)+'.':'Padrão de '+FERIAS_PADRAO_DIAS+' dias; mínimo de '+FERIAS_MIN_DIAS+(start?' (volta a partir de '+brKey(voltaMinima(start))+')':'')+'.';
  const show=Boolean(id&&(start||back))&&canLaunch();
  $('#vaMsgs').innerHTML=show?errors.map(m=>'<p class="hours-msg erro">⛔ '+esc(m)+'</p>').join('')||'<p class="hours-msg ok">'+esc(e?.name||'')+': '+esc(descreverFerias({inicio:start,retorno:back}))+'. Os lançamentos desses dias serão apagados.</p>':'';
  $('#vaSave').disabled=vacationBusy||!canLaunch()||Boolean(errors.length);
  // Lista: as férias do funcionário escolhido ou, sem escolha, as atuais e futuras dos funcionários dos filtros.
  const todayKey=key(today()),byEmp=feriasCarregadas();
  const rows=id?mine.map(f=>({...f,e})):filteredEmps().flatMap(x=>(byEmp.get(x.id)||[]).filter(f=>f.retorno>todayKey).map(f=>({...f,e:x}))).sort((a,b)=>a.inicio.localeCompare(b.inicio));
  $('#vaListTitle').textContent=id&&e?'Férias de '+e.name:'Férias atuais e futuras (funcionários dos filtros da escala)';
  $('#vaList').innerHTML=rows.length?'<table class="hours-table"><tbody>'+rows.map(f=>'<tr class="'+(f.retorno<=todayKey?'past':f.inicio<=todayKey?'now':'')+'"><th scope="row">'+esc(f.e?.name||'')+'<small>'+esc(descreverFerias(f))+(f.inicio<=todayKey&&f.retorno>todayKey?' · em andamento':f.retorno<=todayKey?' · encerradas':'')+'</small></th><td class="vac-act">'+(canLaunch()?'<button type="button" class="clear-filters" data-vac-del="'+esc(f.id)+'">Excluir</button>':'')+'</td></tr>').join('')+'</tbody></table>':'<p class="empty">Nenhuma férias cadastrada'+(id?' para este funcionário.':' para os funcionários dos filtros.')+'</p>';
}
async function saveVacationNow(){
  const id=vacationPick,e=S.byId?.get(id),start=$('#vaStart').value,back=$('#vaBack').value;
  if(vacationBusy||!e||validarFerias(start,back,feriasCarregadas().get(id)||[]).length)return;
  if(!confirm('Cadastrar '+descreverFerias({inicio:start,retorno:back})+' para '+e.name+'?\n\nOs lançamentos de Trabalho e DSR desses dias serão apagados e não poderão ser lançados enquanto as férias existirem.'))return;
  vacationBusy=true;renderVacation();
  try{
    const out=await saveVacation(id,start,back);
    await refresh();
    toast('Férias de '+e.name+' salvas'+(out?.removidos?': '+out.removidos+' lançamento(s) apagado(s) nesses dias.':'.'),true);
  }catch(error){toast(explain(error))}
  finally{vacationBusy=false;if($('#ovVacation').style.display==='flex')renderVacation()}
}
$('#bVacation').onclick=openVacation;
$('#vaSearch').addEventListener('input',renderVacation);
// Enter na busca escolhe o primeiro da lista; seta para baixo entra na lista.
$('#vaSearch').addEventListener('keydown',ev=>{
  const first=$('#vaEmp .vac-opt');
  if(ev.key==='Enter'&&first){ev.preventDefault();pickVacation(first.dataset.id);canLaunch()&&$('#vaStart').focus()}
  else if(ev.key==='ArrowDown'&&first){ev.preventDefault();pickVacation(vacationPick&&document.getElementById('vaOpt-'+vacationPick)?vacationPick:first.dataset.id,true)}
});
$('#vaEmp').addEventListener('click',ev=>{const o=ev.target.closest('.vac-opt');if(o)pickVacation(o.dataset.id)});
$('#vaEmp').addEventListener('keydown',ev=>{
  const opts=[...$('#vaEmp').querySelectorAll('.vac-opt')];if(!opts.length)return;
  const at=opts.findIndex(o=>o.dataset.id===vacationPick);
  const to={ArrowDown:Math.min(opts.length-1,at+1),ArrowUp:Math.max(0,at-1),Home:0,End:opts.length-1}[ev.key];
  if(to!==undefined){ev.preventDefault();pickVacation(opts[to].dataset.id,true)}
  else if(ev.key==='Enter'&&vacationPick&&canLaunch()){ev.preventDefault();$('#vaStart').focus()}
});
$('#vaChosen').addEventListener('click',ev=>{if(ev.target.closest('#vaUnpick')){vacationPick='';renderVacation();$('#vaSearch').focus()}});
// Início novo: a volta sugerida acompanha (30 dias), a não ser que a volta tenha sido mudada à mão.
$('#vaStart').addEventListener('input',()=>{
  const start=$('#vaStart').value,back=$('#vaBack').value;
  if(start&&(!back||back===vacationAutoBack)){vacationAutoBack=voltaPadrao(start);$('#vaBack').value=vacationAutoBack}
  renderVacation();
});
$('#vaBack').addEventListener('input',renderVacation);
$('#vaSave').onclick=saveVacationNow;
$('#vaList').addEventListener('click',async ev=>{
  const b=ev.target.closest('[data-vac-del]');if(!b||vacationBusy||!canLaunch())return;
  const f=[...feriasCarregadas().values()].flat().find(x=>x.id===b.dataset.vacDel);if(!f)return;
  const name=S.byId?.get(f.funcionario_id)?.name||'';
  if(!confirm('Excluir as '+descreverFerias(f).toLowerCase()+' de '+name+'?\n\nOs dias ficam sem lançamento e voltam a aceitar Trabalho e DSR.'))return;
  vacationBusy=true;
  try{await removeVacation(f.id);await refresh();toast('Férias excluídas.',true)}
  catch(error){toast(explain(error))}
  finally{vacationBusy=false;if($('#ovVacation').style.display==='flex')renderVacation()}
});
$('#bFixed').onclick=()=>{modalReturnFocus=document.activeElement;fixedDays.open('fixed')};
$('#bClear').onclick=()=>{modalReturnFocus=document.activeElement;fixedDays.open('clear')};
const patternPage=initPatternPage({state:()=>({emps:S.emps,role,patterns:S.patterns,patternsInstalled:Boolean(S.patternsInstalled),schedule:S.schedule}),refresh,toast,explain});
$('#bNewEmployee').onclick=()=>{resetForm();$('#employeeFormPanel').scrollIntoView({behavior:'smooth',block:'start'});$('#fN').focus({preventScroll:true})};
$('#empSearch').addEventListener('input',renderEmployees);$('#empStatus').addEventListener('change',renderEmployees);
$('#tM').onclick=()=>{mode='m';refresh()};$('#tT').onclick=()=>{mode='t';refresh()};$('#tW').onclick=()=>{mode='w';refresh()};
$('#pv').onclick=()=>{D=mode!=='w'?new Date(D.getFullYear(),D.getMonth()-1,1):add(D,-7);refresh()};
$('#nx').onclick=()=>{D=mode!=='w'?new Date(D.getFullYear(),D.getMonth()+1,1):add(D,7);refresh()};
$('#td').onclick=()=>{D=today();refresh()};
// Visão do período (ciclo de 16 a 15 ou mês do calendário): a mesma escolha do Gerar escala.
$('#visaoCiclo').innerHTML=opcoesVisao();
$('#visaoCiclo').onchange=ev=>escolherVisao(ev.target.value);
aoMudarVisao(()=>{$('#visaoCiclo').value=visaoAtual();refresh()});$('#bReload').onclick=refresh;
$('#bCan').onclick=resetForm;
$('#fR').addEventListener('change',()=>{updateOtherRoleVisibility();if(!$('#otherRoleWrap').hidden)$('#fROther').focus()});
$('#fESel').addEventListener('change',()=>{updateOtherSectorVisibility();if(!$('#otherSectorWrap').hidden)$('#fEOther').focus()});
$('#list').addEventListener('click',ev=>{
  const b=ev.target.closest('[data-ed]');if(!b||!canManageEmployees())return;
  const e=S.emps.find(x=>x.id===b.dataset.ed);if(!e)return;
  editId=e.id;$('#fN').value=e.nome;$('#fS').value=e.sexo;selectRole(canonicalRole(e.cargo));
  $('#fM').value=e.matricula||'';$('#fCity').value=e.municipio||'';fillCityList();selectSector(e.equipe||'');configureManagerField(e.gestor_id||'');$('#fA').value=String(e.ativo);
  $('#bAdd').textContent='Salvar alterações';$('#fT').textContent='Editar funcionário';$('#bCan').hidden=false;$('#fN').focus();
});
$('#bAdd').onclick=async()=>{
  const name=$('#fN').value.trim(),active=$('#fA').value==='true';
  if(!name){toast('Informe o nome.');return}
  const setor=sectorValue();
  if(sectorChooser()&&!setor){toast($('#fESel').value==='__other__'?'Informe o novo setor.':'Escolha o setor.');($('#fESel').value==='__other__'?$('#fEOther'):$('#fESel')).focus();return}
  if(setor.length>80){toast('O setor deve ter até 80 caracteres.');return}
  const cargo=canonicalRole($('#fR').value==='__other__'?$('#fROther').value:$('#fR').value);
  if($('#fR').value==='__other__'&&!cargo){toast('Informe o novo cargo.');return}
  if(cargo.length>40){toast('O cargo deve ter até 40 caracteres.');return}
  const cidade=$('#fCity').value.trim();
  if(cidade.length>80){toast('A cidade deve ter até 80 caracteres.');return}
  if(editId&&!active&&S.emps.find(e=>e.id===editId)?.ativo&&!confirm(`Desativar ${name}? O histórico será preservado.`))return;
  const payload={p_id:editId,p_nome:name,p_sexo:$('#fS').value,p_cargo:cargo,
    p_matricula:$('#fM').value.trim()||null,p_equipe:setor||null,p_ativo:active,
    p_versao:editId?S.empVersions[editId]:null};
  // Cidade (033): só vai ao banco quando muda ('' = sem cidade). Sem mudança, o cadastro salva também no banco sem a 033.
  if(cidade!==(editId?(S.emps.find(e=>e.id===editId)?.municipio||'').trim():''))payload.p_municipio=cidade;
  const managerId=$('#fG').value||null;
  await mutate(async()=>{
    const saved=await saveEmployee(payload);
    if(S.managers&&canChooseManager()&&saved?.id&&(saved.gestor_id||null)!==managerId)await setManager(saved.id,managerId);
    resetForm();
  });
};
async function showSession(){
  const {data:{user:current},error}=await db.auth.getUser();
  if(error||!current){user=null;role=null;loadSeq++;S={emps:[],rec:{},versions:{},empVersions:{}};$('#ovDay').style.display='none';$('#main').hidden=true;$('#mainNav').hidden=true;$('#ovLogin').style.display='flex';$('#bReload').hidden=true;$('#bOut').hidden=true;$('#user').textContent='';setSync('Aguardando login');return}
  try{
    const p=await profile(current.id);
    if(!p||!p.ativo)throw new Error('Conta sem perfil ativo. Solicite acesso ao administrador.');
    if(user?.id!==current.id){S={emps:[],rec:{},versions:{},empVersions:{}};page='schedule'}
    user=current;role=p.perfil;$('#user').textContent=`${p.nome} · ${p.perfil==='visualizacao'||p.perfil==='funcionario'?'funcionário':p.perfil}`;
    $('#main').hidden=false;$('#mainNav').hidden=false;$('#ovLogin').style.display='none';$('#loginError').textContent='';
    $('#bReload').hidden=false;$('#bOut').hidden=false;showPage(page);
    await refresh();
  }catch(e){user=null;role=null;S={emps:[],rec:{},versions:{},empVersions:{}};$('#ovDay').style.display='none';$('#main').hidden=true;$('#mainNav').hidden=true;$('#ovLogin').style.display='flex';$('#loginError').textContent=explain(e);setSync('Acesso indisponível',true)}
}
$('#loginForm').addEventListener('submit',async ev=>{
  ev.preventDefault();if(!configured)return;
  $('#bLogin').disabled=true;$('#loginError').textContent='Entrando…';
  const {error}=await db.auth.signInWithPassword({email:$('#email').value.trim(),password:$('#password').value});
  $('#password').value='';$('#bLogin').disabled=false;
  if(error)$('#loginError').textContent='Não foi possível entrar. Confira e-mail, senha e autorização.';
  else await showSession();
});
$('#bReset').onclick=async()=>{
  const email=$('#email').value.trim();if(!email){$('#loginError').textContent='Informe o e-mail para recuperar a senha.';return}
  const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:new URL('./index.html',location.href).href});
  $('#loginError').textContent=error?explain(error):'Se a conta existir, você receberá um e-mail com instruções.';
};
$('#passwordForm').addEventListener('submit',async ev=>{
  ev.preventDefault();const {error}=await db.auth.updateUser({password:$('#newPassword').value});
  $('#passwordError').textContent=error?explain(error):'Senha atualizada.';
  if(!error){$('#newPassword').value='';$('#ovPassword').style.display='none';showSession()}
});
$('#bOut').onclick=async()=>{await db.auth.signOut();$('#ovDay').style.display='none';page='schedule';showSession()};

  if(!configured){$('#loginError').textContent='Configure SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY em js/config.js e verifique o carregamento do SDK.';setSync('Configuração pendente',true)}
else{
  db.auth.onAuthStateChange((event)=>{
    if(event==='PASSWORD_RECOVERY')$('#ovPassword').style.display='flex';
    if(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='TOKEN_REFRESHED')setTimeout(showSession,0);
  });
  showSession();
  setInterval(()=>{if(user&&document.visibilityState==='visible')refresh()},60000);
  document.addEventListener('visibilitychange',()=>{if(user&&document.visibilityState==='visible')refresh()});
}
