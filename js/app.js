import { analyzeEmployeePeriod } from './employee-month-analysis.js?v=ciclo-14';
import { calendarStatus } from './dsr-date.js?v=20261205-1';
import { db, configured, profile, employees, journeys, saveEmployee, saveJourney, saveScheduleBatch, companySettings, scheduleConfig, managers, setManager, workHours, schedulePatterns, vacations, saveVacation, removeVacation, dsrRegimes } from './data.js?v=ciclo-mes';
import { definirFerias, feriasNoDia, feriasCarregadas, validarFerias, descreverFerias, diasDeFerias, voltaMinima, voltaPadrao, ultimoDia, brKey, dsrDepoisDasFerias, FERIAS_MIN_DIAS, FERIAS_PADRAO_DIAS } from './ferias.js?v=ferias';
import { validateWork, assessWork, workRestrictions, workWarnings, canonicalRole } from './rules.js?v=ciclo-14';
import { defaults, normalizeSettings, coverageGap, scheduleConfigFrom } from './settings.js?v=ciclo-14';
import { dayPeople, showCoverageAlert, mondayOffset } from './calendar-state.js?v=20261119-2';
import { validateMonthlyDsrWork, validateWeeklyDsrWork, validateWeeklyDsrMax, validateCycleDsrWork, validate5x2Work, weeklyDsr, weeklyRestRestrictions, cycleRestRestrictions } from './monthly-dsr.js?v=ciclo-14';
import { periodRanges, cycleStartingIn, cycleFor, setDsrPolicy, getDsrPolicy, activeCycleTarget, policyFor, setRegimesFuncionarios, inicioDaRegra } from './schedule-policy.js?v=ciclo-14';
import { holidayFor, holidayOf, setCompanyHolidays } from './holidays.js?v=20261205-1';
import { initGenerator } from './generator-page.js?v=semana-14';
import { cycleScheduleSheet, dsrSummarySheets, employeesSheet, periodSummarySheet, downloadExtraction, cycleLabel, isoDate, safeFileName } from './extracoes.js?v=semanas-ciclo';
import { JORNADA_REGRAS, AVISO_LIMITE_5X2, indexarHorarios, horarioAtual, colunasJornada } from './jornada-horario.js?v=jornada-atual';
import { initHoursPage } from './jornada-page.js?v=jornada-atual';
import { initPatternPage } from './padrao-page.js?v=semana-14';
import { initFixedDays, canFixDays } from './escala-fixa.js?v=semana-14';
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
  if(isDiretoria())page='schedule';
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
  // Dia sem lançamento em que a regra obriga o descanso (2 DSR na semana, domingo, 7 dias seguidos...): aparece como
  // D de DSR automático (contorno tracejado). Ele já conta como DSR nas regras; no banco continua sem lançamento até
  // alguém lançar o DSR.
  const blocked=restrictionsOn(e,d);
  if(blocked.length)return{c:'f auto',t:'D · DSR automático',detail:'Descanso obrigatório: '+blocked.map(r=>r.short).join(' · ')+' · ainda sem lançamento'};
  return{c:'z',t:'—',detail:''};
}
const SHEET_WD=['D','S','T','Q','Q','S','S'];
// D = DSR (folga) e F = Férias, na tela e nas extrações.
const SHEET_CODE={t:'T',exception:'T',bad:'T',f:'D',v:'F',h:'FE',z:''};
const CELL_SHORT={t:'Trabalho',f:'DSR',v:'Férias',h:'Feriado',bad:'Descanso',exception:'Aviso',z:''};
// Jornada de horário (021): só a atual, a última cadastrada no banco (sem as anteriores); sem cadastro, o padrão.
const hoursNow=e=>[horarioAtual(S.hours,e.id)];
const hoursColumnsNow=e=>colunasJornada(hoursNow(e));
// Login da diretoria (034): só a página Escalas, só consulta e extrai planilhas; sem o filtro de DSR.
const isDiretoria=()=>role==='diretoria';
// Filtro por gestor na página de escalas (gerente, diretoria e geral): vazio = todos; '' = funcionários sem gestor.
const canFilterManagers=()=>(role==='gerente'||role==='diretoria'||role==='geral')&&Boolean(S.managers);
let managerFilter=new Set((()=>{try{return JSON.parse(localStorage.getItem('filtroGestores')||'[]')}catch{return[]}})());
// Página de escalas (calendário, tabela, semana, análise de DSR, dia, férias e extrações): só funcionários ativos.
// Desativado some de tudo, mesmo com lançamentos no período; volta ao ser reativado. Ele continua só na tela
// Funcionários (filtro "Desativados"), para poder ser reativado.
const ativos=()=>S.emps.filter(e=>e.ativo);
// Filtros por função e por cidade (município do cadastro), todos os perfis: vazio = todas; '' = sem função / sem município.
let roleFilter=new Set(),cityFilter=new Set();
// Filtro por funcionário (todos os perfis): seleção na lista e/ou nome digitado; vale só para a página de escalas.
let nameFilter=new Set(),nameQuery='';
// Filtro de DSR (todos os perfis): 'pending' = falta ajustar o DSR do ciclo exibido; 'ok' = DSR em dia;
// 'week-ne' / 'week-lt' / 'week-gt' = alguma semana (segunda a domingo) do ciclo exibido com DSR diferente de 2,
// menos de 2 ou mais de 2.
let dsrFilter='all';
// Filtros cruzados (como no Excel): cada filtro mostra só as opções que existem com os OUTROS filtros aplicados.
// Conjunto vazio = todos marcados (sem filtro); NONE = nenhum marcado (desmarcou "Selecionar todos").
const NONE='\u0000nenhum';
const FACETS={
  m:e=>!canFilterManagers()||!managerFilter.size||managerFilter.has(e.gestor_id||''),
  r:e=>!roleFilter.size||roleFilter.has(e.role||''),
  c:e=>!cityFilter.size||cityFilter.has(e.municipio||''),
  n:e=>!nameFilter.size||nameFilter.has(e.id),
  q:e=>!nameQuery||plain(e.name).includes(nameQuery),
  d:e=>dsrFilter==='all'||(WEEK_FILTERS[dsrFilter]?weekDsr(e).some(w=>WEEK_FILTERS[dsrFilter](w.n)):dsrMissing(e)===(dsrFilter==='pending'))
};
// Funcionários ativos que passam em todos os filtros, menos o "skip" (o próprio filtro, para montar as opções dele).
// Ao montar opções, filtro com nada marcado ("Nenhum") não conta: senão as outras listas ficariam vazias.
const FACET_SETS={m:()=>managerFilter,r:()=>roleFilter,c:()=>cityFilter,n:()=>nameFilter};
const facetPool=skip=>ativos().filter(e=>Object.entries(FACETS).every(([k,ok])=>k===skip||skip&&FACET_SETS[k]?.().has(NONE)||ok(e)));
const filteredEmps=()=>facetPool('d');
const viewEmps=()=>facetPool(null);
// Marcar/desmarcar uma opção. Partindo de "todos" (vazio), desmarcar uma deixa marcadas as outras opções mostradas;
// marcar de novo todas as mostradas volta a "todos".
function toggleOption(set,value,checked,shown){
  if(!set.size){if(checked)return;shown.forEach(v=>set.add(v));}
  set.delete(NONE);
  if(checked)set.add(value);else set.delete(value);
  if(!set.size)set.add(NONE);
  else if(shown.length&&shown.every(v=>set.has(v)))set.clear();
}
// "Selecionar todos": marcado = todos (sem filtro); desmarcado = nenhum.
const toggleAll=(set,checked)=>{set.clear();if(!checked)set.add(NONE)};
const optionOn=(set,v)=>!set.size||set.has(v);
// Texto do botão do filtro: Todos, Nenhum, o nome (1 marcado) ou a quantidade.
const filterLabel=(set,all,none,one,many)=>!set.size?all:set.has(NONE)?none:set.size===1?one([...set][0]):set.size+' '+many;
const selectAllRow=(attr,set,shown,n)=>'<label class="mf-all"><input type="checkbox" '+attr+'="*"'+(shown.every(v=>optionOn(set,v))&&!set.has(NONE)?' checked':'')+'> Selecionar todos <small>'+n+'</small></label>';
// DSR lançados (D) em cada semana de segunda a domingo da regra 5×2 no ciclo exibido. A regra é 2 por semana: nem
// mais nem menos. Feriado e férias não contam como DSR; a semana com férias fica de fora. A semana que cruza o início
// ou o fim do ciclo é contada inteira (os dados carregados vão de segunda a domingo).
const WEEK_FILTERS={'week-ne':n=>n!==2,'week-lt':n=>n<2,'week-gt':n=>n>2};
const weekDsr=e=>cycleAnalysis(e,extractCycle()).dsr.weeks.filter(w=>!w.vacation).map(w=>{
  // Conta o D lançado e o D automático (descanso obrigatório sem lançamento), como aparecem na Tabela.
  let n=0;for(let d=w.start;+d<=+w.end;d=add(d,1))if(SHEET_CODE[info(e,d).c.split(' ')[0]]==='D')n++;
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
// Resumo do período embaixo da escala (substitui a antiga Análise individual): por funcionário, os dias de trabalho,
// DSR, feriado e férias do período exibido (as mesmas letras da Tabela) e a jornada de horário: carga, entrada,
// almoço e saída. Com mais de uma vigência no período, os horários aparecem em sequência (antes → depois).
// Resumo do período: dias de Trabalho, DSR, Feriado e Férias (as mesmas letras da Tabela) e a jornada de horário de
// cada funcionário da visão. Usado na tabela embaixo da escala e na aba "Resumo do período" da extração.
function periodEntries(cycle){
  const dates=[];
  for(let d=cycle.start;+d<=+cycle.end;d=add(d,1))dates.push(d);
  return viewEmps().map(e=>{
    const n={T:0,D:0,FE:0,F:0};
    for(const d of dates){const code=SHEET_CODE[info(e,d).c.split(' ')[0]];if(code in n)n[code]++}
    const spans=hoursNow(e);
    return {e,n,cols:colunasJornada(spans),padrao:spans.every(x=>x.padrao),over:spans.some(x=>x.carga>JORNADA_REGRAS.limite5x2)};
  });
}
function renderMonthSummary(){
  const policy=getDsrPolicy(),cycle=cycleStartingIn(D);
  const period=policy.cycleStartDay===1?MN[cycle.start.getMonth()]+' '+cycle.start.getFullYear():'Ciclo '+fd(cycle.start)+' a '+fd(cycle.end);
  const entries=periodEntries(cycle);
  const ferias=entries.some(x=>x.n.F);
  const title='<div class="month-summary-head"><div><span class="eyebrow">Resumo do período</span><h3>Dias e jornada de horário · '+esc(period)+'</h3></div><span class="month-summary-count">'+entries.length+' funcionário'+(entries.length===1?'':'s')+'</span></div>';
  const note='<p class="month-summary-note">Contagem dos dias lançados no período: Trabalho (T), DSR (D) e Feriado não trabalhado (FE)'+(ferias?' e Férias (F)':'')+'. Jornada é a carga diária sem o almoço; o horário é o cadastrado na página Jornada (sem cadastro, o padrão).</p>';
  const almoco=c=>c.inicioAlmoco==='—'?'—':c.inicioAlmoco+'–'+c.fimAlmoco;
  const rows=entries.map(({e,n,cols,padrao,over})=>'<tr class="journey-summary-row"><th scope="row"><span class="summary-name">'+esc(e.name)+'</span><small>'+esc([e.role,e.equipe,e.municipio].filter(Boolean).join(' · '))+'</small></th>'
    +'<td class="js-t">'+n.T+'</td><td class="js-d">'+n.D+'</td><td class="js-fe">'+n.FE+'</td>'+(ferias?'<td class="js-f">'+n.F+'</td>':'')
    +'<td class="js-hours'+(over?' over':'')+'" title="'+esc('Carga diária sem o almoço'+(over?' · '+AVISO_LIMITE_5X2:''))+'">'+esc(cols.jornada)+'</td><td>'+esc(cols.entrada)+'</td><td title="'+esc('Almoço de '+cols.almoco)+'">'+esc(almoco(cols))+'</td><td>'+esc(cols.saida)+'</td></tr>').join('');
  $('#monthSummary').innerHTML=title+note+(entries.length?'<div class="month-summary-scroll" role="region" aria-label="Dias e jornada de horário por funcionário" tabindex="0"><table class="analysis-overview-table journey-summary-table"><thead><tr><th scope="col">Funcionário</th><th scope="col">Dias de<br>trabalho</th><th scope="col">DSR</th><th scope="col">Feriado</th>'+(ferias?'<th scope="col">Férias</th>':'')+'<th scope="col">Jornada</th><th scope="col">Entrada</th><th scope="col">Almoço</th><th scope="col">Saída</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<p class="month-summary-empty">Nenhum funcionário neste período.</p>');
}
function renderManagerFilter(){
  const box=$('#managerFilter');box.hidden=!canFilterManagers();if(box.hidden)return;
  // Gestores com funcionários dentro dos outros filtros (e os já marcados).
  const pool=facetPool('m'),counts=new Map();pool.forEach(e=>counts.set(e.gestor_id||'',(counts.get(e.gestor_id||'')||0)+1));
  const nameOf=id=>id?S.managerById?.get(id)?.nome||S.managers.find(m=>m.id===id)?.nome||'?':'Sem gestor';
  for(const id of [...managerFilter])if(id!==NONE&&id&&!S.managers.some(m=>m.id===id))managerFilter.delete(id);
  const ids=[...new Set([...counts.keys(),...[...managerFilter].filter(v=>v!==NONE)])];
  const options=ids.filter(Boolean).sort((a,b)=>nameOf(a).localeCompare(nameOf(b),'pt-BR')).concat(ids.includes('')?['']:[]);
  $('#mfList').dataset.shown=JSON.stringify(options);
  $('#mfLabel').textContent=filterLabel(managerFilter,'Todos','Nenhum',nameOf,'gestores');
  box.classList.toggle('on',managerFilter.size>0);
  $('#mfList').innerHTML=selectAllRow('data-mf',managerFilter,options,pool.length)
    +(options.length?options.map(id=>'<label><input type="checkbox" data-mf="'+esc(id)+'"'+(optionOn(managerFilter,id)?' checked':'')+'> '+esc(nameOf(id))+' <small>'+(counts.get(id)||0)+'</small></label>').join(''):'<p class="ef-empty">Nenhum gestor com os filtros escolhidos.</p>');
}
function renderEmpFilter(){
  for(const id of [...nameFilter])if(id!==NONE&&!S.byId?.get(id)?.ativo)nameFilter.delete(id);
  // Funcionários dentro dos outros filtros (gestor, função, cidade, busca e DSR).
  const pool=facetPool('n').sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  $('#efList').dataset.shown=JSON.stringify(pool.map(e=>e.id));
  const chosen=nameFilter.size?pool.filter(e=>nameFilter.has(e.id)):[];
  $('#efLabel').textContent=filterLabel(nameFilter,'Todos','Nenhum',id=>S.byId.get(id)?.name||'1 funcionário','funcionários');
  $('#clearFilters').hidden=!nameFilter.size&&!nameQuery&&dsrFilter==='all'&&!roleFilter.size&&!cityFilter.size&&!(canFilterManagers()&&managerFilter.size);
  $('#empFilter').classList.toggle('on',nameFilter.size>0);
  const q=plain($('#efSearch').value);
  const shown=pool.filter(e=>!q||plain(e.name).includes(q)||plain(e.matricula).includes(q));
  $('#efList').innerHTML=(q?'':selectAllRow('data-ef',nameFilter,pool.map(e=>e.id),pool.length))
    +(chosen.length&&!q?'<div class="ef-section">Selecionados</div>'+chosen.map(e=>efOption(e)).join('')+'<div class="ef-section">Demais</div>':'')
    +(shown.filter(e=>q||!nameFilter.has(e.id)).slice(0,300).map(e=>efOption(e)).join('')||'<p class="ef-empty">Ninguém encontrado.</p>');
}
const efOption=e=>'<label><input type="checkbox" data-ef="'+esc(e.id)+'"'+(optionOn(nameFilter,e.id)?' checked':'')+'> <span>'+esc(e.name)+'</span> <small>'+esc(e.equipe||'')+'</small></label>';
$('#efList').addEventListener('change',ev=>{
  const box=ev.target.closest('[data-ef]');if(!box)return;
  if(box.dataset.ef==='*')toggleAll(nameFilter,box.checked);else toggleOption(nameFilter,box.dataset.ef,box.checked,JSON.parse($('#efList').dataset.shown||'[]'));
  render();
});
$('#efSearch').addEventListener('input',renderEmpFilter);
// Função e cidade: lista de marcar com a quantidade de pessoas em cada opção, dentro dos outros filtros (gestor,
// funcionário, busca, DSR e o outro destes dois); só aparecem as opções que existem com esses filtros e as já marcadas.
const SCOPE_FILTERS={role:{set:()=>roleFilter,facet:'r',field:'role',box:'#roleFilter',list:'#rfList',label:'#rfLabel',none:'Sem função',many:'funções'},
  city:{set:()=>cityFilter,facet:'c',field:'municipio',box:'#cityFilter',list:'#cfList',label:'#cfLabel',none:'Sem município',many:'cidades'}};
function renderScopeFilter(kind){
  const f=SCOPE_FILTERS[kind],set=f.set(),base=facetPool(f.facet),counts=new Map();
  base.forEach(e=>counts.set(e[f.field]||'',(counts.get(e[f.field]||'')||0)+1));
  for(const v of set)if(v!==NONE&&!counts.has(v))counts.set(v,0);
  const values=[...counts.keys()].filter(Boolean).sort((a,b)=>a.localeCompare(b,'pt-BR')).concat(counts.has('')?['']:[]);
  const name=v=>v||f.none;
  $(f.list).dataset.shown=JSON.stringify(values);
  $(f.label).textContent=filterLabel(set,'Todas','Nenhuma',name,f.many);
  $(f.box).classList.toggle('on',set.size>0);
  $(f.list).innerHTML=selectAllRow('data-sf',set,values,base.length)
    +(values.length?values.map(v=>'<label class="'+(counts.get(v)?'':'zero')+'"><input type="checkbox" data-sf="'+esc(v)+'"'+(optionOn(set,v)?' checked':'')+'> <span>'+esc(name(v))+'</span> <small>'+counts.get(v)+'</small></label>').join(''):'<p class="ef-empty">Nenhuma opção com os filtros escolhidos.</p>');
}
for(const kind of Object.keys(SCOPE_FILTERS))$(SCOPE_FILTERS[kind].list).addEventListener('change',ev=>{
  const box=ev.target.closest('[data-sf]');if(!box)return;
  const set=SCOPE_FILTERS[kind].set();
  if(box.dataset.sf==='*')toggleAll(set,box.checked);else toggleOption(set,box.dataset.sf,box.checked,JSON.parse($(SCOPE_FILTERS[kind].list).dataset.shown||'[]'));
  render();
});
// Filtro de DSR com as contagens do ciclo exibido (sobre os demais filtros).
function renderDsrFilter(){
  // A diretoria não vê o filtro de DSR (quem está com DSR pendente ou semana sem 2 DSR).
  $('#dsrFilter').hidden=isDiretoria();if(isDiretoria()){dsrFilter='all';return}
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
  if(box.dataset.mf==='*')toggleAll(managerFilter,box.checked);else toggleOption(managerFilter,box.dataset.mf,box.checked,JSON.parse($('#mfList').dataset.shown||'[]'));
  localStorage.setItem('filtroGestores',JSON.stringify([...managerFilter]));
  render();
});
document.addEventListener('click',ev=>{for(const id of ['managerFilter','empFilter','roleFilter','cityFilter','extractMenu']){const d=$('#'+id+' details');if(d?.open&&!ev.target.closest('#'+id))d.open=false}});
// Extrações (.xlsx): administrador, gestor, gerente, diretoria e geral; o perfil funcionário só consulta na tela.
// Saem os funcionários e o ciclo da visão atual, com os filtros de gestor e de funcionário aplicados.
const canExtract=()=>['administrador','gestor','gerente','diretoria','geral'].includes(role);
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
  const listed=(set,fn)=>set.has(NONE)?'nenhum':[...set].map(fn).join(', ');
  if(canFilterManagers()&&managerFilter.size)parts.push('Gestores: '+listed(managerFilter,id=>id?S.managerById?.get(id)?.nome||'?':'Sem gestor'));
  if(roleFilter.size)parts.push('Funções: '+listed(roleFilter,v=>v||'Sem função'));
  if(cityFilter.size)parts.push('Cidades: '+listed(cityFilter,v=>v||'Sem município'));
  if(nameFilter.size){const names=[...nameFilter].map(id=>S.byId?.get(id)?.name).filter(Boolean);parts.push('Funcionários: '+(names.length>5?names.slice(0,5).join(', ')+' e mais '+(names.length-5):names.join(', ')))}
  const typed=$('#empFilterText').value.trim();if(typed)parts.push('Busca: "'+typed+'"');
  if(dsrFilter!=='all')parts.push({pending:'DSR: falta ajustar',ok:'DSR: em dia','week-ne':'DSR: semana sem 2','week-lt':'DSR: semana com menos de 2','week-gt':'DSR: semana com mais de 2'}[dsrFilter]);
  return 'Filtros: '+(parts.join(' · ')||'nenhum (todos os funcionários visíveis para o seu login)');
}
const extractStamp=()=>'Extraído em '+new Date().toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})+' · '+$('#user').textContent;
const cycleEmps=cycle=>{const days=[];for(let d=cycle.start;+d<=+cycle.end;d=add(d,1))days.push(d);return viewEmps()};
// Na planilha, as mesmas letras da tela (o DSR automático sai como D).
const extractCode=(e,d)=>SHEET_CODE[info(e,d).c.split(' ')[0]]??'';
const EXTRACTIONS={
  cycle(){
    const cycle=extractCycle();
    return{file:'escala_ciclo_'+isoDate(cycle.start)+'_a_'+isoDate(cycle.end),title:'Escala do ciclo '+cycleLabel(cycle),
      info:['Legenda: T Trabalho · D DSR (folga) · F Férias · FE Feriado não trabalhado · texto em vermelho = descanso obrigatório e o motivo (ex.: 7º dia seguido, 2 domingos seguidos) · vazio = sem lançamento',
        'Como na Tabela da tela: semanas completas de segunda a domingo ('+fd(add(cycle.start,-mondayOffset(cycle.start)))+' a '+fd(add(cycle.end,6-mondayOffset(cycle.end)))+'). Colunas em cinza = fora do ciclo, só completam a semana e não entram no DSR do ciclo.'],
      sheets:[cycleScheduleSheet({cycle,employees:cycleEmps(cycle),codeAt:extractCode,dsrOf:e=>cycleAnalysis(e,cycle).dsr,hoursOf:hoursColumnsNow,fullWeeks:true}),
        periodSummarySheet({cycle,entries:periodEntries(cycle)})]};
  },
  dsr(){
    const cycle=extractCycle();
    const entries=cycleEmps(cycle).map(e=>({employee:e,...cycleAnalysis(e,cycle)}));
    return{file:'resumo_dsr_'+isoDate(cycle.start)+'_a_'+isoDate(cycle.end),title:'Resumo de DSR · ciclo '+cycleLabel(cycle),
      info:[getDsrPolicy().regime==='ciclo'?'Feriados não contam como DSR. Regime compensatório: o ciclo precisa de dias × 2 ÷ 7 DSR, arredondado para cima (31 dias → 9), em qualquer dia do ciclo, sem mínimo por semana.':'Feriados não contam como DSR. Regra: 2 DSR em cada semana de segunda a domingo; quem foi gerado no regime compensatório precisa de dias do ciclo × 2 ÷ 7 DSR, arredondado para cima, no ciclo.'],
      sheets:dsrSummarySheets({cycle,entries,motiveAt:(e,d)=>restReasonsOn(e,d).map(r=>r.short).join(' · '),hoursOf:hoursColumnsNow})};
  },
  employees(){
    const status=$('#empStatus').selectedOptions[0]?.textContent||'',query=$('#empSearch').value.trim();
    return{file:'funcionarios',title:'Funcionários',info:['Situação: '+status+(query?' · Busca: "'+query+'"':'')],sheets:[employeesSheet(employeesShown(),hoursColumnsNow)],employeeFilters:true};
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
    $('#view').innerHTML='<div class="empty-state"><strong>Nenhum funcionário para os filtros escolhidos</strong><p>Mude a busca, a função, a cidade, a seleção de funcionários ou de gestores, ou clique em Limpar filtros.</p></div>';
    return;
  }
  if(!ativos().length){
    $('#ttl').textContent=MN[m]+' '+y;
    $('#view').innerHTML=S.emps.length?'<div class="empty-state"><strong>Nenhum funcionário ativo</strong><p>Funcionários desativados não aparecem na escala. Para voltar, reative em Funcionários (filtro Desativados).</p></div>'
      :'<div class="empty-state"><strong>Equipe ainda não cadastrada</strong><p>Abra Funcionários para adicionar a primeira pessoa à escala.</p></div>';
    return;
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
    // Mostra as semanas completas (segunda a domingo) que o ciclo toca, porque a regra de 2 DSR conta por semana. Os dias
    // antes do início e depois do fim do ciclo só completam a semana; as contas (DSR do ciclo) continuam só no ciclo.
    const cycle=cycleStartingIn(D),s0=add(cycle.start,-mondayOffset(cycle.start)),last=add(cycle.end,6-mondayOffset(cycle.end));from=s0;to=last;
    $('#ttl').textContent=cycle.start.getDate()===1?MN[cycle.start.getMonth()]+' '+cycle.start.getFullYear():'Ciclo '+fd(cycle.start).slice(0,5)+' a '+fd(cycle.end);
    const days=[];for(let d=s0;+d<=+last;d=add(d,1))days.push(d);
    const inCycle=d=>d>=cycle.start&&d<=cycle.end,cycleTarget=activeCycleTarget(cycle.start,cycle.end);
    // Semanas de segunda a domingo: faixa com o nome da semana em cima e linha forte na segunda-feira.
    const weeks=[];for(let i=0;i<days.length;i+=7)weeks.push(days.slice(i,i+7));
    const wkCss=d=>d.getDay()===1&&+d!==+days[0]?' wk-start':'';
    const colCss=d=>(inCycle(d)?' in-cycle':' out-cycle')+([0,6].includes(d.getDay())?' wkd':'')+(+d===+t?' today-col':'')+(+d===+cycle.start?' cyc-first':'')+(+d===+cycle.end?' cyc-last':'')+wkCss(d);
    const tEmps=viewEmps();
    const dsrHead=getDsrPolicy().cycleStartDay===1?'mês':'ciclo';
    let h='<p class="sheet-legend"><b>T</b> Trabalho <b>D</b> DSR <b class="v">F</b> Férias <b>FE</b> Feriado <b class="auto">D</b> DSR automático (descanso obrigatório ainda sem lançamento)'
      +'<span class="lg-sep"></span><span class="cyc-key"><i></i> Dias do ciclo ('+fd(cycle.start).slice(0,5)+' a '+fd(cycle.end).slice(0,5)+')</span><span class="out-key"><i></i> Fora do ciclo (só completa a semana)</span><span class="lg-hint">Passe o mouse para ver o detalhe</span></p>'
      +'<div class="cycle-sheet-wrap" role="region" aria-label="Tabela do ciclo '+fd(cycle.start)+' a '+fd(cycle.end)+'" tabindex="0"><table class="week-table cycle-sheet"><thead><tr class="wk-row"><th class="nm" scope="col" rowspan="2">Colaborador <small>'+tEmps.length+'</small></th><th scope="col" class="sx-col" rowspan="2">Sexo</th>'
      +weeks.map((w,i)=>'<th scope="colgroup" colspan="'+w.length+'" class="wk-band'+(i?' wk-start':'')+'" title="'+esc('Semana de segunda a domingo: '+fd(w[0])+' a '+fd(w[w.length-1])+' · a regra é 2 DSR por semana')+'">Semana '+(i+1)+'<small>'+fd(w[0]).slice(0,5)+' a '+fd(w[w.length-1]).slice(0,5)+'</small></th>').join('')
      +'<th scope="col" class="dsr-col" rowspan="2" title="DSR no '+dsrHead+(cycleTarget?' / meta do ciclo':'')+'">DSR '+dsrHead+'</th></tr><tr class="day-row">';
    days.forEach(d=>{const holiday=holidayOn(d),count=tEmps.filter(e=>W(e.id,d)).length;
      h+='<th scope="col" class="day-col'+colCss(d)+(holiday?' holiday-col':'')+'" title="'+WD[d.getDay()]+', '+fd(d)+(holiday?' · Feriado · '+esc(holiday.nome):'')+' · '+count+' trabalhando">'+SHEET_WD[d.getDay()]+'<b>'+d.getDate()+'</b></th>'});
    h+='</tr>';
    // Linha "Trabalhando": quantos dos funcionários mostrados (com os filtros) têm Trabalho lançado em cada dia.
    h+='<tr class="count-row"><th scope="row" class="nm" title="Funcionários com Trabalho lançado no dia, contando só os mostrados (filtros aplicados)">Trabalhando</th><td class="sx-col"></td>'
      +days.map(d=>{const n=tEmps.filter(e=>W(e.id,d)).length,holiday=holidayOn(d);
        return '<td class="cnt'+colCss(d)+(holiday?' holiday-col':'')+(n?'':' zero')+'" title="'+esc(WD[d.getDay()]+', '+fd(d)+' · '+n+' de '+tEmps.length+' trabalhando')+'">'+n+'</td>'}).join('')
      +'<td class="dsr-col"></td></tr></thead><tbody>';
    if(!tEmps.length)h+='<tr><td class="empty" colspan="'+(days.length+3)+'">Nenhum funcionário neste ciclo.</td></tr>';
    // Com o filtro de semana, os dias da semana fora da regra (DSR diferente de 2) ficam destacados.
    const weekCheck=WEEK_FILTERS[dsrFilter];
    tEmps.forEach(e=>{
      const an=cycleAnalysis(e,cycle),offWeeks=weekCheck?weekDsr(e).filter(w=>weekCheck(w.n)):[];
      const offWeek=d=>offWeeks.find(w=>d>=w.start&&d<=w.end);
      // Sem destaque de quem está com DSR pendente (nome em vermelho): a Tabela mostra só a escala.
      h+='<tr'+(e.ativo?'':' class="inactive"')+'><th scope="row" class="nm employee-row-header" title="'+esc([e.name,e.role,e.equipe,e.ativo?'':'Desativado'].filter(Boolean).join(' · '))+'">'+esc(e.name)+'</th><td class="sx-col">'+esc(e.sex||'')+'</td>';
      days.forEach(d=>{const o=info(e,d),code=SHEET_CODE[o.c.split(' ')[0]]??'',off=offWeek(d);
        h+='<td class="c '+o.c+colCss(d)+(holidayOf(e,d)?' holiday-col':'')+(o.detail?' has-note':'')+(off?' wk-off':'')+'" data-e="'+e.id+'" data-d="'+key(d)+'" tabindex="0" role="button" title="'+esc(fd(d)+' · '+o.t+(o.detail?' · '+o.detail:'')+(off?' · semana de '+fd(off.start).slice(0,5)+' a '+fd(off.end).slice(0,5)+' com '+off.n+' DSR (a regra é 2)':''))+'" aria-label="'+esc(e.name)+' em '+key(d)+': '+esc(o.t)+(o.detail?' · '+esc(o.detail):'')+'">'+code+'</td>'});
      h+='<td class="dsr-col" title="'+esc(an.dsr.granted+' DSR no ciclo')+'">'+an.dsr.granted+(cycleTargetFor(e,cycle)?'/'+an.dsr.required:'')+'</td></tr>';
    });
    $('#view').innerHTML=h+'</tbody></table></div>';
    // Ao rolar a página ficam congeladas logo abaixo do menu do topo: a faixa das semanas, a linha das datas (letra
    // do dia e data) e a linha "Trabalhando".
    const sheet=$('#view .cycle-sheet'),[band,head]=sheet?.tHead?.rows||[];
    if(band&&head){sheet.style.setProperty('--nav-h',($('.main-nav')?.offsetHeight||0)+'px');sheet.style.setProperty('--sheet-week',band.offsetHeight+'px');sheet.style.setProperty('--sheet-head',band.offsetHeight+head.offsetHeight+'px')}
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
}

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
    // Diretoria: só a página Escalas (sem Funcionários e Jornada; Gerar escala, Padrão, Dias fixos e Limpar já ficam ocultos).
    $('#bEmployees').hidden=$('#bHours').hidden=isDiretoria();if(isDiretoria()&&page!=='schedule')showPage('schedule');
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
// Dia de feriado da pessoa: no lugar do DSR fica FE · Feriado (feriado não trabalhado), para voltar a marcar depois de limpar.
const HOLIDAY_OPTION=['H','FE','Feriado','Feriado não trabalhado','seg-h'];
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
  const pickable=[];
  $('#dB').innerHTML=emps.length?emps.map(e=>{
    const c=st(e.id,d),o=info(e,d),reasons=restrictionsOn(e,d),warnings=c==='T'?warningsOn(e,d):[],blockingWarnings=c==='T'?blockingWarningsOn(e,d):[],bl=c==='V'?o.detail:reasons[0]?.message||'',can=canLaunch()&&c!=='V'&&(e.ativo||c&&fixesHistory());
    const noOff=reasons.length>0||blockingWarnings.length>0;
    const meta=[e.role,e.equipe,e.ativo?'':'Desativado'].filter(Boolean).join(' · ');
    const holidayReasons=holidayOf(e,d)?restReasonsOn(e,d):[];
    const state={T:{on:c==='T',off:Boolean(bl)||!can,why:bl},F:{on:c==='F'||c==='H',off:!can||noOff,why:noOff?'Aviso já exibido na escala; DSR indisponível neste dia':''},H:{on:c==='H'&&Boolean(rawSt(e.id,d)),off:!can,why:''},'':{on:false,off:!c||!can||c==='V',why:''}};
    const options=(holidayOf(e,d)?DAY_OPTIONS.map(o=>o[0]==='F'?HOLIDAY_OPTION:o):DAY_OPTIONS).map(([s,letter,label,hint,css])=>{const x=state[s];
      return '<button type="button" class="seg-opt '+css+(x.on?' on':'')+'" data-s="'+s+'" data-e="'+e.id+'" aria-pressed="'+x.on+'"'+(x.why?' title="'+esc(x.why)+'"':'')+(x.off?' disabled':'')+'><i aria-hidden="true">'+letter+'</i><span><b>'+label+'</b><small>'+hint+'</small></span></button>'}).join('');
    const notes=[
      c==='V'?dayNote('vac','F','Férias.',o.detail):'',
      reasons.length?dayNote('danger','⛔','Descanso obrigatório:',reasons.map(r=>r.message).join(' · ')):'',
      warnings.length?dayNote('warn','⚠','Aviso:',warnings.map(r=>r.message).join(' · ')):'',
      holidayReasons.length?dayNote('holiday','◆','Feriado · não soma DSR:',holidayReasons.map(r=>r.short).join(' · ')):'',
      !canLaunch()?dayNote('muted','i','Somente consulta.','Seu perfil não altera escalas.'):
        !can&&c!=='V'?dayNote('muted','i','Funcionário desativado.',fixesHistory()?'Só é possível corrigir um lançamento já existente.':'Somente o administrador ou o geral corrige lançamentos.'):''
    ].join('');
    const pick=batchMode()?'<input type="checkbox" class="dr-pick" data-pick="'+e.id+'" aria-label="'+esc('Marcar '+e.name)+'"'+(dayPick.has(e.id)?' checked':'')+(can?'':' disabled')+'>':'';
    if(can)pickable.push(e.id);
    return '<div class="dr"><div class="person">'+pick+'<span class="av '+e.sex+'">'+esc(e.name.charAt(0).toUpperCase())+'</span><span><b>'+esc(e.name)+'</b><small>'+esc(meta)+'</small></span></div><span class="status-pill '+o.c+'">'+o.t+'</span><div class="seg" role="group" aria-label="'+esc('Situação de '+e.name)+'">'+options+'</div>'+(notes?'<div class="dr-notes">'+notes+'</div>':'')+'</div>';
  }).join(''):'<div class="empty">Nenhum funcionário encontrado para este filtro.</div>';
  $('#dB').dataset.pickable=pickable.join(',');$('#dBatchH').hidden=!emps.some(e=>holidayOf(e,d));updateBatchBar();
}
function openDay(ds,selectedId){
  if(!ds)return;
  const opening=$('#ovDay').style.display!=='flex',newDay=$('#dB').dataset.d!==ds||$('#dB').dataset.employee!==(selectedId||'');
  if(opening)modalReturnFocus=document.activeElement;
  if(newDay){$('#dSearch').value='';$('#dFilter').value='all';dayPick.clear();$('#dBatchMsg').innerHTML=''}
  const d=fromKey(ds),emps=dayPeople(visibleOn(d),selectedId),selectedEmployee=emps[0];
  $('#ovDay').classList.toggle('single-employee',Boolean(selectedId));
  $('#dEyebrow').textContent=selectedId?'Lançamento do dia':'Lançamentos do dia';
  $('#dT').textContent=longDate(d);
  $('#dAll').hidden=!selectedId;$('#dKeys').hidden=!selectedId||!canLaunch();$('#dB').dataset.employee=selectedId||'';$('#dBatch').hidden=!batchMode();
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
// Lançar em lote (janela do dia com todos): marca vários funcionários e lança Trabalho, DSR ou Limpar de uma vez.
// Cada pessoa passa pelas mesmas regras do lançamento um a um; quem não pode fica de fora, com o motivo.
let dayPick=new Set();
const batchMode=()=>canLaunch()&&!$('#dB').dataset.employee;
function updateBatchBar(){
  const shown=($('#dB').dataset.pickable||'').split(',').filter(Boolean);
  for(const id of [...dayPick])if(!S.byId?.has(id))dayPick.delete(id);
  $('#dPickCount').textContent=dayPick.size+' marcado'+(dayPick.size===1?'':'s');
  $('#dPickAll').checked=shown.length>0&&shown.every(id=>dayPick.has(id));
  $('#dPickAll').disabled=!shown.length;
  for(const b of document.querySelectorAll('[data-batch]'))b.disabled=!dayPick.size||busy;
}
// Motivo para não lançar v (T, F ou '' = limpar) no dia; 'igual' quando já está assim.
function batchReason(e,date,v){
  const c=st(e.id,date);
  if(vacationOn(e.id,date))return 'está de férias';
  if(!e.ativo)return 'funcionário desativado';
  if(v==='')return c?'':'igual';
  if(v==='T')return c==='T'?'igual':check(e,date)||'';
  if(v==='H')return !holidayOf(e,date)?'não é feriado para este funcionário':rawSt(e.id,date)?(st(e.id,date)==='H'?'igual':''):'';
  if(c==='F'||c==='H'&&holidayOf(e,date))return 'igual';
  return holidayOf(e,date)?'':validateWeeklyDsrMax(e,date,st)||'';
}
async function launchBatch(v){
  if(!batchMode()||busy)return;
  const ds=$('#dB').dataset.d,date=fromKey(ds),label={T:'Trabalho',F:'DSR',H:'Feriado','':'Limpar'}[v];
  const items=[],skipped=[];let same=0;
  for(const id of dayPick){
    const e=empOf(id);if(!e)continue;
    const why=batchReason(e,date,v);
    if(why==='igual'){same++;continue}
    if(why){skipped.push([e.name,why]);continue}
    items.push({funcionario_id:id,data:ds,situacao:v===''?null:v==='T'?'trabalho':v==='H'||holidayOf(e,date)?'feriado':'folga'});
  }
  const list=rows=>'<ul>'+rows.map(([n,why])=>'<li><b>'+esc(n)+'</b> — '+esc(why)+'</li>').join('')+'</ul>';
  const report=(ok,failed)=>$('#dBatchMsg').innerHTML=
    '<p class="hours-msg ok">'+esc(label)+' em '+fd(date)+': '+ok+' gravado(s)'+(same?', '+same+' já estava(m) assim':'')+'.</p>'
    +(skipped.length?'<div class="hours-msg erro">Ficaram de fora pelas regras ('+skipped.length+'):'+list(skipped)+'</div>':'')
    +(failed.length?'<div class="hours-msg erro">O banco recusou ('+failed.length+'):'+list(failed)+'</div>':'');
  if(!items.length){report(0,[]);return}
  if(!confirm((v===''?'Limpar o lançamento de ':'Lançar '+label+' para ')+items.length+' funcionário(s) em '+fd(date)+'?'
    +(skipped.length?'\n\n'+skipped.length+' ficam de fora pelas regras (a lista aparece na janela).':'')))return;
  busy=true;setSync('Salvando…');updateBatchBar();
  let ok=0;const failed=[];
  try{await saveScheduleBatch(items,true);ok=items.length}
  catch{
    // Um dia recusado pelo banco desfaz o lote inteiro: grava um por um para salvar o que for possível.
    for(const it of items){try{await saveScheduleBatch([it],true);ok++}catch(error){failed.push([empOf(it.funcionario_id)?.name||'?',explain(error)])}}
  }finally{busy=false}
  dayPick.clear();report(ok,failed);
  await refresh();
  if(ok)toast(label+': '+ok+' lançamento(s) gravado(s).',true);
}
$('#dB').addEventListener('change',ev=>{const b=ev.target.closest('[data-pick]');if(!b)return;if(b.checked)dayPick.add(b.dataset.pick);else dayPick.delete(b.dataset.pick);updateBatchBar()});
$('#dPickAll').addEventListener('change',()=>{const shown=($('#dB').dataset.pickable||'').split(',').filter(Boolean);for(const id of shown)if($('#dPickAll').checked)dayPick.add(id);else dayPick.delete(id);renderDayRows($('#dB').dataset.d)});
for(const b of document.querySelectorAll('[data-batch]'))b.addEventListener('click',()=>launchBatch(b.dataset.batch));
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
    if(s!==undefined){ev.preventDefault();($('#dB .seg-opt[data-s="'+s+'"]:not(:disabled)')||s==='F'&&$('#dB .seg-opt[data-s="H"]:not(:disabled)'))?.click();return}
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
    $('#bReload').hidden=false;$('#bOut').hidden=false;$('#bEmployees').hidden=$('#bHours').hidden=isDiretoria();showPage(page);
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
