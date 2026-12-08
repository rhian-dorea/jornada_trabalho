-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Cadastra um login como gerente, ou passa um login existente para gerente. Execute após a 020.
--
-- O gerente vê funcionários, escalas e análise de DSR de todos os setores e de todos os gestores,
-- e filtra a página de escalas por um ou mais gestores. Não lança escala, não cadastra funcionários.
--
-- Passo a passo
-- 1. Se a conta ainda não existe, crie-a em Authentication → Users → Add user → Create new user
--    (e-mail + senha; marque "Auto Confirm User").
-- 2. Troque abaixo o e-mail e o nome da pessoa. Mantenha as aspas simples.
-- 3. Clique em Run: deve aparecer uma linha com o perfil 'gerente'.
--
-- Cuidados
-- - Conta que já tem perfil (administrador, gestor, geral, consulta) passa a ser gerente e é reativada;
--   o vínculo com setor é removido (o gerente vê todos). O nome já cadastrado é mantido.
-- - Se a conta estava ligada a um gestor, ela deixa de ser o login desse gestor.
-- - 0 linhas no resultado: o e-mail não existe em Authentication → Users e nada foi gravado.
begin;
create temp table alvo on commit drop as
select u.id, u.email, btrim('Nome da pessoa') as nome
from auth.users u
where lower(u.email) = lower(btrim('pessoa@empresa.com.br'));

insert into public.perfis (id, nome, perfil, ativo)
select id, nome, 'gerente', true from alvo
on conflict (id) do update set perfil = 'gerente', ativo = true;

delete from public.perfil_equipes pe using alvo a where pe.usuario_id = a.id;
update public.gestores g set usuario_id = null from alvo a where g.usuario_id = a.id;

select a.email, p.nome, p.perfil, p.ativo
from alvo a join public.perfis p on p.id = a.id;
commit;
