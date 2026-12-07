import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// app.js e as páginas só rodam no navegador: um erro de sintaxe derruba o site inteiro sem nenhum teste importar o arquivo.
test('todos os arquivos js/ têm sintaxe válida', () => {
  const dir = fileURLToPath(new URL('../js/', import.meta.url));
  for (const file of readdirSync(dir).filter(f => f.endsWith('.js'))) {
    const r = spawnSync(process.execPath, ['--check', dir + file], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${file}: ${r.stderr}`);
  }
});
