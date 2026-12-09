// Padrões salvos neste navegador (localStorage), com nome único (maiúsculas e minúsculas contam como o mesmo nome).
// Usado pelo Padrão de grupo e pelo Padrão de cobertura da tela Gerar escala. storage é injetável nos testes.
export function criarPadroesSalvos(chave, normalizar, semNome = 'Dê um nome ao padrão para salvar.') {
  const ler = (storage = globalThis.localStorage) => {
    try {
      const list = JSON.parse(storage?.getItem(chave) || '[]');
      return Array.isArray(list) ? list.map(normalizar).filter(x => x.nome) : [];
    } catch { return []; }
  };
  const salvar = (padrao, storage = globalThis.localStorage) => {
    const novo = normalizar(padrao);
    if (!novo.nome) throw new Error(semNome);
    const list = ler(storage).filter(x => x.nome.toLocaleLowerCase('pt-BR') !== novo.nome.toLocaleLowerCase('pt-BR'));
    list.push(novo);
    list.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    storage.setItem(chave, JSON.stringify(list));
    return list;
  };
  const excluir = (nome, storage = globalThis.localStorage) => {
    const list = ler(storage).filter(x => x.nome !== nome);
    storage.setItem(chave, JSON.stringify(list));
    return list;
  };
  return { ler, salvar, excluir };
}
