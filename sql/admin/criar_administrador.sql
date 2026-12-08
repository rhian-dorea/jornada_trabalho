-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Cadastra um login como administrador de um setor, ou passa um login existente para administrador.
-- Execute após a 014.
--
-- Passo a passo
-- 1. Veja o nome exato do setor em listar_setores.sql (primeira consulta).
-- 2. Se a conta ainda não existe, crie-a em Authentication → Users → Add user → Create new user
--    (e-mail + senha; marque "Auto Confirm User").
-- 3. Troque abaixo o e-mail, o nome da pessoa e o setor. Mantenha as aspas simples.
-- 4. Clique em Run e confira o resultado.
--
-- O administrador vê e altera a escala e cadastra funcionários somente do próprio setor.
--
-- Cuidados
-- - Conta que já tem perfil (gestor, geral, consulta) passa a ser administrador, é reativada e
--   fica com o setor informado no lugar do anterior. O nome já cadastrado é mantido.
-- - Cada login tem um só setor. Para ver todos os setores, use criar_login_geral.sql.
-- - "funcionarios_no_setor" = 0: setor digitado errado ou setor novo, ainda sem funcionários.
-- - 0 linhas no resultado: o e-mail não existe em Authentication → Users e nada foi gravado.
begin;
create temp table alvo on commit drop as
select u.id, u.email, btrim('Nome da pessoa') as nome, btrim('NOME_DO_SETOR') as setor
from auth.users u
where lower(u.email) = lower(btrim('pessoa@empresa.com.br'));

insert into public.perfis (id, nome, perfil, ativo)
select id, nome, 'administrador', true from alvo
on conflict (id) do update set perfil = 'administrador', ativo = true;

delete from public.perfil_equipes pe using alvo a
where pe.usuario_id = a.id and pe.equipe <> a.setor;
insert into public.perfil_equipes (usuario_id, equipe)
select id, setor from alvo
on conflict do nothing;

select a.email, p.nome, p.perfil, p.ativo, pe.equipe as setor,
  (select count(*) from public.funcionarios f where f.equipe = pe.equipe and f.ativo) as funcionarios_no_setor
from alvo a
join public.perfis p on p.id = a.id
left join public.perfil_equipes pe on pe.usuario_id = a.id;
commit;
