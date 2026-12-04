-- Move um funcionário para outro setor, ou classifica um funcionário legado sem setor.
-- As jornadas acompanham o funcionário, com o histórico.
-- Consulte o UUID com: select id, nome, equipe from public.funcionarios order by equipe, nome;
update public.funcionarios set equipe = btrim('NOVO_SETOR')
where id = 'UUID_DO_FUNCIONARIO'::uuid
returning id, nome, equipe;
