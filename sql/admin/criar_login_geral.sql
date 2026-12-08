-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Execute após a 015. Crie antes a conta em Authentication → Users → Add user.
-- Login geral: consulta todos os setores e cadastra funcionários em qualquer um (com a 016).
-- Não lança escala. Não tem setor.
-- 0 linhas no resultado: o e-mail não existe no Auth e nada foi gravado.
-- Erro de chave duplicada em perfis: a conta já tem perfil; use tornar_geral.sql.
insert into public.perfis (id, nome, perfil, ativo)
select id, 'Nome da pessoa', 'geral', true
from auth.users where lower(email) = lower('pessoa@empresa.com.br')
returning id, nome, perfil;
