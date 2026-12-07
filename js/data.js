import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

export const configured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && window.supabase);
export const db = configured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    }) : null;

function check(result) {
  if (result.error) throw result.error;
  return result.data;
}

export async function all(table, columns, query = q => q) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const rows = check(await query(db.from(table).select(columns)).range(offset, offset + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export const profile = async id => check(await db.from('perfis').select('id,nome,perfil,ativo').eq('id', id).maybeSingle());
// '*' inclui municipio (migração 017) quando existir, sem quebrar bancos anteriores.
export const employees = () => all('funcionarios', '*', q => q.order('nome'));
export const journeys = (start, end) => all('jornadas', 'id,funcionario_id,data,situacao,atualizado_em',
  q => q.gte('data', start).lte('data', end).order('data').order('id'));
export const allJourneys = () => all('jornadas', 'id,funcionario_id,data,situacao', q => q.order('data').order('id'));
export const saveEmployee = payload => db.rpc('salvar_funcionario', payload).then(check);
export const saveJourney = payload => db.rpc('salvar_jornada', payload).then(check);
export const companySettings = async () => check(await db.rpc('configuracao_do_setor'));
// Migração 017: regime de DSR, meta de dezembro e feriados da empresa (somente leitura na tela).
export const scheduleConfig = async () => check(await db.from('config_escala').select('regras,feriados').eq('id', 1).maybeSingle());
export const saveScheduleBatch = (items, overwrite = false) =>
  db.rpc('salvar_escala_lote', { p_itens: items, p_sobrescrever: overwrite }).then(check);
export const importEmployees = items => db.rpc('importar_funcionarios', { p_itens: items }).then(check);
// Migração 018: gestores (nome e situação) e vínculo funcionário → gestor.
export const managers = async () => check(await db.from('gestores').select('id,nome,ativo').order('nome'));
export const setManager = (employeeId, managerId) =>
  db.rpc('definir_gestor', { p_funcionario: employeeId, p_gestor: managerId }).then(check);
// Migração 021: jornada de horário por funcionário, com vigência (minutos inteiros).
export const workHours = () => all('horarios_jornada', 'id,funcionario_id,vigente_desde,carga_min,almoco_min,entrada_min,inicio_almoco_min,atualizado_em',
  q => q.order('funcionario_id').order('vigente_desde').order('id'));
export const saveWorkHours = payload => db.rpc('salvar_horario_jornada', payload).then(check);
export const removeWorkHours = id => db.rpc('remover_horario_jornada', { p_id: id }).then(check);
// Migração 023: padrão de escala (dias da semana de trabalho) por funcionário.
export const schedulePatterns = () => all('padroes_escala', 'funcionario_id,dias,atualizado_em', q => q.order('funcionario_id'));
export const saveSchedulePattern = (ids, dias) => db.rpc('salvar_padrao_escala', { p_funcionarios: ids, p_dias: dias }).then(check);
// Setor do login (perfil_equipes; RLS mostra só as linhas do próprio usuário).
export const mySectors = async () => check(await db.from('perfil_equipes').select('equipe')).map(row => row.equipe);
export const importRows = rows => db.rpc('importar_csv', { p_linhas: rows }).then(check);
export const migrateLocal = (origin, emps, rec) => db.rpc('migrar_local', {
  p_origem: origin, p_funcionarios: emps, p_jornadas: rec
}).then(check);
