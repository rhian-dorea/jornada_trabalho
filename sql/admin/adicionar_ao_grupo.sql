-- Para um login existente sem setor. Um vínculo diferente gera erro.
-- O grupo é o campo equipe no cadastro dos funcionários. Use o mesmo nome.
insert into public.perfil_equipes (usuario_id, equipe)
values ('COLE_O_UUID_DO_PERFIL'::uuid, 'Equipe A')
on conflict (usuario_id, equipe) do nothing;
