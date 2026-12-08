-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Para um login que já tem perfil, mas nenhum setor.
-- Use o nome exato de listar_setores.sql. Se o login já tiver outro setor, a 014 gera erro
-- em perfil_um_setor; nesse caso use transferir_login.sql.
-- 0 linhas no resultado: o e-mail não existe ou o login já está nesse setor.
insert into public.perfil_equipes (usuario_id, equipe)
select p.id, btrim('NOME_DO_SETOR')
from public.perfis p join auth.users u on u.id = p.id
where lower(u.email) = lower('pessoa@empresa.com.br')
on conflict (usuario_id, equipe) do nothing
returning usuario_id, equipe;
