-- Move um login para outro setor. Use o nome exato de listar_setores.sql.
-- 0 linhas no resultado: o e-mail não existe ou o login ainda não tem setor (use adicionar_ao_grupo.sql).
update public.perfil_equipes set equipe = btrim('NOVO_SETOR')
where usuario_id = (select id from auth.users where lower(email) = lower('pessoa@empresa.com.br'))
returning usuario_id, equipe;
