# Logins, setores e funcionários

Todos os comandos ficam em [`sql/admin/`](../sql/admin/). No **SQL Editor** do projeto correto, abra uma nova consulta, cole o arquivo, substitua os valores em maiúsculas ou de exemplo e execute. Cada comando devolve as linhas gravadas; **0 linhas** significa que nada foi alterado.

| Preciso… | Arquivo |
| --- | --- |
| Ver os setores e conferir um nome novo | [listar_setores.sql](../sql/admin/listar_setores.sql) |
| Cadastrar um login com perfil e setor | [criar_login.sql](../sql/admin/criar_login.sql) |
| Vincular setor a um login que não tem nenhum | [adicionar_ao_grupo.sql](../sql/admin/adicionar_ao_grupo.sql) |
| Mudar o setor de um login | [transferir_login.sql](../sql/admin/transferir_login.sql) |
| Cadastrar funcionários em um setor | [adicionar_funcionarios.sql](../sql/admin/adicionar_funcionarios.sql) |
| Mudar o setor de um funcionário | [mover_funcionario.sql](../sql/admin/mover_funcionario.sql) |
| Cadastrar um login geral (todos os setores) | [criar_login_geral.sql](../sql/admin/criar_login_geral.sql) |
| Passar um login existente para geral | [tornar_geral.sql](../sql/admin/tornar_geral.sql) |
| Cadastrar feriados estaduais e municipais (requer a 017) | [cadastrar_feriados.sql](../sql/admin/cadastrar_feriados.sql) |
| Ver quais migrações já estão aplicadas | [verificar_migracoes.sql](../sql/admin/verificar_migracoes.sql) |

## O que é um setor

Não há tabela de setores. O setor é o texto da coluna `equipe` em `funcionarios` (pessoas da escala) e em `perfil_equipes` (logins). Um login só enxerga funcionários cujo setor tem **exatamente** o mesmo texto: maiúsculas, acentos e espaços contam. `Equipe A` e `equipe a` são setores diferentes, e um login com grafia errada entra no aplicativo e vê a escala vazia, sem erro. Os scripts aplicam `btrim` para remover espaços nas pontas; o restante da grafia é responsabilidade de quem executa. Por isso, comece sempre por [listar_setores.sql](../sql/admin/listar_setores.sql) e copie o nome da lista.

Desde a [migração 014](../sql/014_acesso_por_setor.sql), cada login tem um único setor, inclusive o administrador. Um administrador não vê nem cadastra funcionários de outro setor. A exceção é o [login geral](#login-geral), que consulta todos os setores e cadastra funcionários em qualquer um deles.

## Criar um setor

1. Execute a segunda consulta de [listar_setores.sql](../sql/admin/listar_setores.sql) com o nome desejado. O resultado deve voltar vazio; se aparecer um nome parecido, use o existente.
2. Crie o administrador do setor com [criar_login.sql](../sql/admin/criar_login.sql), usando o perfil `administrador`. O setor passa a existir com esse vínculo.
3. Cadastre os funcionários: pelo aplicativo, entrando com esse administrador, ou com [adicionar_funcionarios.sql](../sql/admin/adicionar_funcionarios.sql).
4. Crie os demais logins (gestores e consulta) com o mesmo nome de setor.

## Cadastrar um login

1. No projeto correto do Supabase, abra **Authentication → Users → Add user**. Crie o usuário com e-mail e senha ou envie um convite. O Supabase Auth administra a senha, a confirmação de e-mail e a identidade de login. Não insira contas diretamente em `auth.users` pelo SQL. [Guia oficial de usuários](https://supabase.com/docs/guides/auth/users)
2. Execute [criar_login.sql](../sql/admin/criar_login.sql) com o e-mail dessa conta, o nome, o perfil e o setor. O script localiza o UID pelo e-mail, cria o perfil e vincula o setor em uma única operação.

| Perfil | Acesso no próprio setor |
| --- | --- |
| `administrador` | Cadastra funcionários e altera a escala |
| `gestor` | Altera a escala; não cadastra funcionários |
| `funcionario` | Somente consulta. Em bancos sem a migração 006, use o nome legado `visualizacao` |

Para acessar todos os setores, use o [login geral](#login-geral) em vez deste script.

O script é para contas sem perfil: a chave primária de `perfis` impede sobrescrever um perfil existente por engano. Se o resultado vier com 0 linhas, o e-mail não existe no Auth. Podem existir vários administradores, inclusive no mesmo setor.

Para promover um gestor ativo já cadastrado:

```sql
update public.perfis
set perfil = 'administrador'
where id = (select id from auth.users where lower(email) = lower('pessoa@empresa.com.br'))
  and perfil = 'gestor' and ativo
returning id, nome, perfil;
```

Para mudar o setor de um login, use [transferir_login.sql](../sql/admin/transferir_login.sql). Para um perfil antigo sem setor, use [adicionar_ao_grupo.sql](../sql/admin/adicionar_ao_grupo.sql); se o login já tiver outro setor, a 014 recusa o segundo vínculo.

## Login geral

O perfil `geral` consulta funcionários e escalas de **todos** os setores, inclusive funcionários legados sem setor. Ele também cadastra e edita funcionários de qualquer setor: nome, sexo, cargo, matrícula, setor e situação. Não lança Trabalho/Folga. Não tem setor próprio. Requer as migrações [015](../sql/015_login_geral.sql) e [016](../sql/016_geral_cadastra_funcionarios.sql).

- Conta nova: crie o usuário em **Authentication → Users → Add user** e execute [criar_login_geral.sql](../sql/admin/criar_login_geral.sql) com o e-mail.
- Login existente: execute [tornar_geral.sql](../sql/admin/tornar_geral.sql) com o e-mail. O vínculo com o setor antigo é removido e aparece na coluna `setor_removido`.

No aplicativo, o login geral vê todos os setores no mesmo calendário; o setor aparece ao lado do nome de cada pessoa. Em **Funcionários**, o campo **Setor** é uma lista com os setores existentes; para criar um, escolha **+ Adicionar outro setor** e digite o nome. Confira a grafia: um nome diferente cria outro setor. Para devolver o login a um setor:

```sql
update public.perfis set perfil = 'gestor'
where id = (select id from auth.users where lower(email) = lower('pessoa@empresa.com.br'))
  and perfil = 'geral'
returning id, nome, perfil;
```

Em seguida, execute [adicionar_ao_grupo.sql](../sql/admin/adicionar_ao_grupo.sql) com o setor.

## Adicionar funcionários a um setor

O caminho preferido é o aplicativo: entre como administrador do setor e use **Funcionários → Novo funcionário**. O setor é preenchido com o do login e o cadastro passa pelas validações da RPC `salvar_funcionario`.

Para vários cadastros de uma vez, ou para um setor ainda sem administrador, use [adicionar_funcionarios.sql](../sql/admin/adicionar_funcionarios.sql). Confira o sexo (define a regra dos domingos), o limite de 60 caracteres no nome e 40 no cargo, e que a matrícula não se repita. O SQL Editor grava direto na tabela, então a auditoria registra o cadastro sem `usuario_id`.

Para mudar o setor de um funcionário ou classificar um funcionário legado sem setor, use [mover_funcionario.sql](../sql/admin/mover_funcionario.sql). As jornadas acompanham o funcionário, com o histórico.

## Antes de aplicar a 014 em um banco existente

A migração aborta integralmente se encontrar mais de um setor por login. Prepare o mapa de setores no SQL Editor, usando o projeto atualizado até 013:

```sql
select p.id, p.nome, p.perfil, array_agg(pe.equipe) as setores
from public.perfis p left join public.perfil_equipes pe on pe.usuario_id=p.id
group by p.id, p.nome, p.perfil order by p.nome;
select id, nome, equipe from public.funcionarios order by equipe, nome;
```

- Login sem setor: [adicionar_ao_grupo.sql](../sql/admin/adicionar_ao_grupo.sql).
- Funcionário sem setor: [mover_funcionario.sql](../sql/admin/mover_funcionario.sql). Funcionários sem setor ficam invisíveis no aplicativo até serem classificados.
- Login com vários setores: escolha qual manter e remova os vínculos excedentes pelo par `usuario_id` e `equipe` no Table Editor.

Execute a 014 depois desse mapeamento e publique o frontend desta branch junto com a migração.

## Conferir pelo aplicativo

Entre com a conta criada. Um gestor deve conseguir editar a escala do setor. Um perfil de consulta deve conseguir ler essa escala. Se a lista estiver vazia, confira o vínculo e a grafia do setor com [listar_setores.sql](../sql/admin/listar_setores.sql).

As políticas de leitura de `perfis` e `perfil_equipes` usam o UID da sessão. Cada conta lê a própria linha de perfil e os próprios vínculos. Os funcionários da escala são registros operacionais separados das contas de login. A auditoria global fica disponível ao operador do banco no painel Supabase. O SQL Editor usa privilégios administrativos e por isso não representa a visão de um usuário conectado no aplicativo.
