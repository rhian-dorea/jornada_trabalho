-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Execute após a 014. Crie antes a conta em Authentication → Users → Add user.
-- Preencha e-mail, nome, perfil e setor. Perfis: 'administrador' | 'gestor' | 'funcionario'.
-- Sem a migração 006, use 'visualizacao' no lugar de 'funcionario'.
-- Login que consulta todos os setores: use criar_login_geral.sql.
-- 0 linhas no resultado: o e-mail não existe no Auth e nada foi gravado.
-- Erro de chave duplicada em perfis: a conta já tem perfil; use transferir_login.sql.
with conta as (
  select id from auth.users where lower(email) = lower('pessoa@empresa.com.br')
), novo as (
  insert into public.perfis (id, nome, perfil, ativo)
  select id, 'Nome da pessoa', 'gestor', true from conta
  returning id
)
insert into public.perfil_equipes (usuario_id, equipe)
select id, btrim('NOME_DO_SETOR') from novo
returning usuario_id, equipe;
