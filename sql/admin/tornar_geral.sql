-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Execute após a 015. Passa um login existente para o perfil geral:
-- consulta todos os setores e cadastra funcionários em qualquer um (com a 016); não lança escala.
-- O vínculo com o setor antigo é removido e aparece em setor_removido.
-- 0 linhas no resultado: o e-mail não existe ou a conta ainda não tem perfil (use criar_login_geral.sql).
-- Para voltar a um setor: update public.perfis set perfil = 'gestor' (ou outro) e adicionar_ao_grupo.sql.
with alterado as (
  update public.perfis set perfil = 'geral'
  where id = (select id from auth.users where lower(email) = lower('pessoa@empresa.com.br'))
  returning id, nome, perfil
), sem_setor as (
  delete from public.perfil_equipes where usuario_id in (select id from alterado)
  returning equipe
)
select a.id, a.nome, a.perfil, (select string_agg(equipe, ', ') from sem_setor) as setor_removido
from alterado a;
