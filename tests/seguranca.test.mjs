import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('index.html');

test('CSP: só scripts do site e das bibliotecas conferidas, sem inline, conexão só com o Supabase', () => {
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];
  assert.ok(csp, 'CSP no index.html');
  const dir = Object.fromEntries(csp.split(';').map(x => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(dir['script-src'], ["'self'", 'https://cdn.jsdelivr.net', 'https://cdn.sheetjs.com']);
  for (const k of ['script-src', 'style-src', 'default-src']) assert.ok(!dir[k].some(v => /unsafe-(inline|eval)/.test(v)), k);
  assert.deepEqual(dir['object-src'], ["'none'"]);
  const { SUPABASE_URL } = { SUPABASE_URL: read('js/config.js').match(/SUPABASE_URL = '([^']+)'/)[1] };
  assert.ok(dir['connect-src'].includes(SUPABASE_URL), 'connect-src tem o Supabase do config.js');
  // Sem estilos, scripts ou eventos inline (a CSP bloquearia).
  assert.doesNotMatch(html, /\sstyle="/);
  assert.doesNotMatch(html, /\son[a-z]+="/);
  assert.doesNotMatch(html, /<script>(?!<\/script>)/);
});

test('bibliotecas externas com versão fixa e hash de integridade (SRI)', () => {
  const tags = [...html.matchAll(/<script src="(https:[^"]+)"([^>]*)>/g)];
  assert.ok(tags.length >= 1);
  for (const [, src, attrs] of tags) {
    assert.match(src, /@\d+\.\d+\.\d+\/.+\.js$/, src + ' com versão e arquivo fixos');
    assert.match(attrs, /integrity="sha384-[A-Za-z0-9+/=]{64}"/, src);
    assert.match(attrs, /crossorigin="anonymous"/, src);
  }
  for (const f of ['js/extracoes.js', 'js/xlsx-export.js']) assert.match(read(f), /integrity: 'sha384-[A-Za-z0-9+/=]{64}'/, f);
});

test('o site não abre dentro de outra página (clickjacking)', () => {
  assert.match(read('js/app.js'), /if\(window\.top!==window\.self\)\{/);
});

test('repositório público: sem segredos e sem dados reais versionados', () => {
  const ignore = read('.gitignore');
  for (const p of ['sql/admin/privado/', 'docs/DUVIDAS_NOVA_ESCALA.md', 'static/', '*.xlsx', '*.csv']) assert.ok(ignore.includes(p), p);
  // Só a chave publicável no config.js; nunca a service_role / sb_secret.
  const config = read('js/config.js');
  assert.match(config, /SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_/);
  let files;
  try { files = execFileSync('git', ['ls-files'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).split('\n').filter(Boolean); }
  catch { return; }   // fora de um repositório git
  assert.ok(!files.some(f => f.startsWith('sql/admin/privado/')), 'nada de sql/admin/privado no git');
  const texto = /\.(js|mjs|sql|md|html|css|json)$/;
  for (const f of files.filter(f => texto.test(f))) {
    let s; try { s = read(f); } catch { continue; }
    assert.doesNotMatch(s, /sb_secret_[A-Za-z0-9_-]{10,}/, f);
    assert.doesNotMatch(s, /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, f + ': JWT');
    // CPF só nos exemplos fictícios.
    for (const cpf of s.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g) || []) assert.ok(/^(\d)\1\1\.\1\1\1\.\1\1\1-\1\1$/.test(cpf), f + ': ' + cpf);
    // E-mails só de exemplo.
    for (const mail of s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [])
      assert.match(mail, /@(empresa\.com\.br|example\.(com|org)|users\.noreply\.github\.com)$|^noreply@/, f + ': ' + mail);
  }
  // Os modelos de sql/admin avisam para copiar para a pasta privada.
  for (const f of readdirSync(new URL('../sql/admin/', import.meta.url)).filter(f => f.endsWith('.sql')))
    assert.match(read('sql/admin/' + f), /sql\/admin\/privado\//, f);
});
