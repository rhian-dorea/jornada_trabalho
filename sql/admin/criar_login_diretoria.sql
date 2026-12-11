-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Cadastra um login da diretoria, ou passa um login existente para diretoria. Execute após a 034.
--
-- A diretoria vê só a página Escalas, com as escalas de todos os setores e de todos os gestores, e extrai as
-- planilhas. Não vê o filtro de DSR, não lança escala, não cadastra funcionários e não altera nada.
--
-- Passo a passo
-- 0. Rode antes a migração sql/034_login_diretoria.sql.
-- 1. Se a conta ainda não existe, crie-a em Authentication → Users → Add user → Create new user
--    (e-mail + senha; marque "Auto Confirm User").
-- 2. Troque abaixo o e-mail e o nome da pessoa. Mantenha as aspas simples.
-- 3. Clique em Run: deve aparecer uma linha com o perfil 'diretoria'.
--
-- Cuidados
-- - Conta que já tem perfil (administrador, gestor, geral, consulta, gerente) passa a ser diretoria e é reativada;
--   o vínculo com setor é removido (a diretoria vê todos). O nome já cadastrado é mantido.
-- - Se a conta estava ligada a um gestor, ela deixa de ser o login desse gestor.
-- - 0 linhas no resultado: o e-mail não existe em Authentication → Users e nada foi gravado.
begin;
do $$begin
  if not exists (select 1 from pg_constraint where conname = 'perfis_perfil_check'
                 and pg_get_constraintdef(oid) like '%diretoria%') then
    raise exception 'Rode antes a migração sql/034_login_diretoria.sql (ela cria o perfil diretoria).';
  end if;
end $$;
create temp table alvo on commit drop as
select u.id, u.email, btrim('Nome da pessoa') as nome
from auth.users u
where lower(u.email) = lower(btrim('pessoa@empresa.com.br'));

insert into public.perfis (id, nome, perfil, ativo)
select id, nome, 'diretoria', true from alvo
on conflict (id) do update set perfil = 'diretoria', ativo = true;

delete from public.perfil_equipes pe using alvo a where pe.usuario_id = a.id;
update public.gestores g set usuario_id = null from alvo a where g.usuario_id = a.id;

select a.email, p.nome, p.perfil, p.ativo
from alvo a join public.perfis p on p.id = a.id;
commit;
