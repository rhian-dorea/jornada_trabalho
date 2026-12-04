# Criar um login e definir seu acesso

## Antes da instalação

A [migração 014](../sql/014_acesso_por_setor.sql) limita cada login do aplicativo, inclusive administrador, a um setor. No SQL, setor corresponde à coluna `equipe`. Prepare o mapa de setores no SQL Editor, usando o projeto atualizado até 013:

```sql
select p.id, p.nome, p.perfil, array_agg(pe.equipe) as setores
from public.perfis p left join public.perfil_equipes pe on pe.usuario_id=p.id
group by p.id, p.nome, p.perfil order by p.nome;
select id, nome, equipe from public.funcionarios order by equipe, nome;
```

Para cada login sem setor, execute [Adicionar ao grupo](../sql/admin/adicionar_ao_grupo.sql). Para um funcionário sem setor, use o UID da tabela de funcionários:

```sql
update public.funcionarios set equipe = 'NOME_DO_SETOR'
where id = 'COLE_O_UUID_DO_FUNCIONARIO'::uuid
returning id, nome, equipe;
```

Se um login já tem vários setores, escolha qual manter. Remova vínculos excedentes individualmente pelo par `usuario_id` e `equipe` no Table Editor. Execute a 014 depois desse mapeamento. A migração aborta integralmente se encontrar mais de um setor por login. Funcionários antigos sem setor ficam invisíveis no aplicativo até serem classificados. Novos cadastros recebem o setor do administrador. Publique o frontend desta branch junto com a migração.

## 1. Criar a conta de autenticação

No projeto correto do Supabase, abra **Authentication → Users → Add user**. Crie o usuário com e-mail e senha ou envie um convite. Copie o **User UID** da conta. O Supabase Auth administra a senha, a confirmação de e-mail e a identidade de login. [Guia oficial de usuários](https://supabase.com/docs/guides/auth/users)

## 2. Escolher um perfil

No **SQL Editor**, abra uma nova consulta, cole **um** dos arquivos abaixo, substitua o UUID, o nome e o setor, e execute. O resultado mostra o perfil criado.

| Acesso desejado | Arquivo a executar |
| --- | --- |
| Consultar a escala da equipe | [Criar perfil de consulta](../sql/admin/criar_perfil.sql) |
| Gerenciar a escala da equipe | Use o mesmo arquivo e substitua `visualizacao` por `gestor` |
| Cadastrar funcionários e gerenciar a escala do próprio setor | [Criar administrador](../sql/admin/criar_administrador.sql) |

Esses comandos são para contas novas. O vínculo com `auth.users` exige um UID válido e a chave primária impede sobrescrever um perfil existente por engano. Podem existir vários administradores, inclusive no mesmo setor.

Para promover um gestor ativo já cadastrado, confira o UID em **Authentication → Users** e execute:

```sql
update public.perfis
set perfil = 'administrador'
where id = 'COLE_O_UUID_DO_GESTOR'::uuid
  and perfil = 'gestor' and ativo
returning id, nome, perfil;
```

## 3. Vincular uma equipe

Os scripts de criação já vinculam o setor na mesma operação. Para um perfil existente sem vínculo, execute [Adicionar ao grupo](../sql/admin/adicionar_ao_grupo.sql). Use o mesmo nome do setor cadastrado nos funcionários. Para transferir um login, atualize o vínculo existente pelo UID no SQL Editor.

## 4. Conferir pelo aplicativo

Entre com a conta criada. Um gestor deve conseguir editar a escala de suas equipes. Um perfil de consulta deve conseguir ler essas escalas. Se a lista estiver vazia, confira o vínculo e a grafia da equipe.

As políticas de leitura de `perfis` e `perfil_equipes` usam o UID da sessão. Cada conta lê a própria linha de perfil e os próprios vínculos. Os funcionários da escala são registros operacionais separados das contas de login. A auditoria global fica disponível ao operador do banco no painel Supabase. O SQL Editor usa privilégios administrativos e por isso não representa a visão de um usuário conectado no aplicativo.
