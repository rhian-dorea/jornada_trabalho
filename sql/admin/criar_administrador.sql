-- Execute após a 014. Preencha UID, nome e setor. Para gestor use 'gestor'.
with novo as (
  insert into public.perfis (id, nome, perfil, ativo)
  values ('COLE_O_UUID_DO_AUTH'::uuid, 'Nome do administrador', 'administrador', true)
  returning id
)
insert into public.perfil_equipes (usuario_id,equipe)
select id, 'NOME_DO_SETOR' from novo
returning usuario_id,equipe;
