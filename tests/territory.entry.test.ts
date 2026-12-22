import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  TERRITORY_STORAGE_KEY,
  clearStoredTerritory,
  readStoredTerritory,
  resolveInitialTerritory,
  writeStoredTerritory,
  type TerritoryStorageLike,
} from '../src/lib/territorySelection.ts';

// PACOTE 2C — Navegação territorial do site e do aplicativo. Testes da
// memorização local por IDs, da resolução da seleção inicial (URL x preferência)
// e das garantias estruturais da tela territorial, das rotas e do retorno.

function createMemoryStorage(): TerritoryStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

// ---------------------------------------------------------------------------
// Memorização (IDs, sem login, compartilhada na mesma origem)
// ---------------------------------------------------------------------------

test('writeStoredTerritory/readStoredTerritory persistem apenas os IDs', () => {
  const storage = createMemoryStorage();
  writeStoredTerritory({ municipality: 'm1', neighborhood: 'n1' }, storage);

  assert.deepEqual(readStoredTerritory(storage), { municipality: 'm1', neighborhood: 'n1' });

  const raw = storage.getItem(TERRITORY_STORAGE_KEY);
  assert.ok(raw);
  assert.deepEqual(JSON.parse(raw), { municipality: 'm1', neighborhood: 'n1' });
});

test('writeStoredTerritory ignora seleção sem município', () => {
  const storage = createMemoryStorage();
  writeStoredTerritory({ municipality: '', neighborhood: 'n1' }, storage);
  assert.equal(readStoredTerritory(storage), null);
});

test('readStoredTerritory trata JSON corrompido e valores inválidos', () => {
  const storage = createMemoryStorage();

  storage.setItem(TERRITORY_STORAGE_KEY, '{ not-json ');
  assert.equal(readStoredTerritory(storage), null);

  storage.setItem(TERRITORY_STORAGE_KEY, JSON.stringify({ neighborhood: 'n1' }));
  assert.equal(readStoredTerritory(storage), null);

  // Normaliza espaços nas bordas e aceita bairro opcional.
  storage.setItem(TERRITORY_STORAGE_KEY, JSON.stringify({ municipality: '  m1  ', neighborhood: '' }));
  assert.deepEqual(readStoredTerritory(storage), { municipality: 'm1', neighborhood: '' });
});

test('clearStoredTerritory remove a preferência (seleção inválida)', () => {
  const storage = createMemoryStorage();
  writeStoredTerritory({ municipality: 'm1', neighborhood: 'n1' }, storage);
  clearStoredTerritory(storage);
  assert.equal(readStoredTerritory(storage), null);
});

test('preferência é compartilhada entre site e aplicativo na mesma chave', () => {
  const storage = createMemoryStorage();
  // O site grava...
  writeStoredTerritory({ municipality: 'm1', neighborhood: 'n1' }, storage);
  // ...o aplicativo lê o mesmo registro (mesma origem => mesmo armazenamento).
  assert.deepEqual(readStoredTerritory(storage), { municipality: 'm1', neighborhood: 'n1' });
});

// ---------------------------------------------------------------------------
// Seleção inicial: URL > preferência > vazio (primeiro acesso)
// ---------------------------------------------------------------------------

test('resolveInitialTerritory prioriza a URL, depois a preferência e, por fim, vazio', () => {
  const storage = createMemoryStorage();
  writeStoredTerritory({ municipality: 'saved', neighborhood: 'savedN' }, storage);

  // Retorno via "Trocar de bairro": parâmetros de URL prevalecem.
  assert.deepEqual(resolveInitialTerritory(new URLSearchParams('municipality=url&neighborhood=urlN'), storage), {
    municipality: 'url',
    neighborhood: 'urlN',
  });

  // Sem parâmetros: reutiliza a preferência memorizada.
  assert.deepEqual(resolveInitialTerritory(new URLSearchParams(''), storage), {
    municipality: 'saved',
    neighborhood: 'savedN',
  });

  // Primeiro acesso sem preferência: campos vazios.
  assert.deepEqual(resolveInitialTerritory(new URLSearchParams(''), createMemoryStorage()), {
    municipality: '',
    neighborhood: '',
  });
});

// ---------------------------------------------------------------------------
// Verificação estrutural (tela territorial, rotas e retorno)
// ---------------------------------------------------------------------------

const entrySource = readFileSync(fileURLToPath(new URL('../src/pages/TerritoryEntry.tsx', import.meta.url)), 'utf8');
const selectorSource = readFileSync(
  fileURLToPath(new URL('../src/components/TerritorySelector.tsx', import.meta.url)),
  'utf8',
);
const appSource = readFileSync(fileURLToPath(new URL('../src/App.tsx', import.meta.url)), 'utf8');
const homeSource = readFileSync(fileURLToPath(new URL('../src/pages/Home.tsx', import.meta.url)), 'utf8');
const appHomeSource = readFileSync(fileURLToPath(new URL('../src/pages/AppHome.tsx', import.meta.url)), 'utf8');
const directorySource = readFileSync(fileURLToPath(new URL('../src/pages/Directory.tsx', import.meta.url)), 'utf8');
const appDirectorySource = readFileSync(
  fileURLToPath(new URL('../src/pages/AppDirectory.tsx', import.meta.url)),
  'utf8',
);

test('tela territorial reutiliza o TerritorySelector e o botão de entrada', () => {
  assert.match(entrySource, /from "\.\.\/components\/TerritorySelector"/);
  assert.equal((entrySource.match(/<TerritorySelector/g) || []).length, 1);
  assert.match(entrySource, /ENTRAR NO BAIRRO/);
});

test('tela territorial memoriza a escolha confirmada e abre a página inicial do bairro', () => {
  assert.match(entrySource, /writeStoredTerritory\(selection\)/);
  // PACOTE 9 — o destino é a página inicial visual do bairro (site e app), não a
  // busca inteligente, que continua acessível pela navegação normal.
  assert.match(entrySource, /const homePath = isApp \? "\/app\/inicio" : "\/inicio"/);
  assert.doesNotMatch(entrySource, /isApp \? "\/app\/lista" : "\/directory"/);
  // A navegação acontece somente dentro de handleEnter (não entra automaticamente).
  assert.match(entrySource, /const handleEnter = \(\) => \{[\s\S]*?navigate\(/);
  assert.equal((entrySource.match(/navigate\(/g) || []).length, 1);
});

test('tela territorial invalida a preferência quando município/bairro saem de linha', () => {
  assert.match(entrySource, /clearStoredTerritory\(\)/);
  assert.match(entrySource, /municipalities\.some\(\(item\) => item\.id === municipality\)/);
  assert.match(entrySource, /neighborhoods\.some\(\(item\) => item\.id === neighborhood\)/);
});

test('seletor reporta as listas carregadas para permitir a validação', () => {
  assert.match(selectorSource, /onMunicipalitiesLoadedRef\.current\?\.\(items\)/);
  assert.match(selectorSource, /onNeighborhoodsLoadedRef\.current\?\.\(items\)/);
});

test('rotas territoriais do site e do app preservam as rotas existentes', () => {
  assert.match(appSource, /path="bairro" element=\{<TerritoryEntry variant="site" \/>\}/);
  assert.match(appSource, /path="bairro" element=\{<TerritoryEntry variant="app" \/>\}/);
  // Rotas estruturais preservadas.
  assert.match(appSource, /path="directory" element=\{<Directory \/>\}/);
  assert.match(appSource, /path="lista" element=\{<AppDirectory \/>\}/);
  assert.match(appSource, /path="admin"/);
  assert.match(appSource, /path="financeiro"/);
});

test('homes oferecem entrada na tela territorial (site e app)', () => {
  assert.match(homeSource, /navigate\('\/bairro'\)/);
  assert.match(appHomeSource, /to="\/app\/bairro"/);
});

test('páginas do bairro oferecem "Trocar de bairro" levando a seleção atual', () => {
  for (const source of [directorySource, appDirectorySource]) {
    assert.match(source, /Trocar de bairro/);
    assert.match(source, /const swapTerritoryPath = useMemo/);
    assert.match(source, /to=\{swapTerritoryPath\}/);
  }
  assert.match(directorySource, /return `\/bairro\$\{query/);
  assert.match(appDirectorySource, /return `\/app\/bairro\$\{query/);
});

// ---------------------------------------------------------------------------
// PACOTE 2C.1 — Porta de entrada territorial (site e aplicativo)
// ---------------------------------------------------------------------------

const headerSource = readFileSync(
  fileURLToPath(new URL('../src/components/layout/Header.tsx', import.meta.url)),
  'utf8',
);
const footerSource = readFileSync(
  fileURLToPath(new URL('../src/components/layout/Footer.tsx', import.meta.url)),
  'utf8',
);

test('raiz do site redireciona para a seleção territorial (/bairro)', () => {
  assert.match(appSource, /<Route index element=\{<Navigate to="\/bairro" replace \/>\} \/>/);
});

test('raiz do aplicativo redireciona para a seleção territorial (/app/bairro)', () => {
  assert.match(appSource, /<Route index element=\{<Navigate to="\/app\/bairro" replace \/>\} \/>/);
});

test('as homes continuam acessíveis em rotas dedicadas', () => {
  assert.match(appSource, /path="inicio" element=\{<Home \/>\}/);
  assert.match(appSource, /path="inicio" element=\{<AppHome \/>\}/);
});

test('o destino de #categorias não depende mais da Home', () => {
  assert.match(appSource, /path="categorias" element=\{<Navigate to="\/app\/lista" replace \/>\}/);
  assert.doesNotMatch(appSource, /#categorias/);
});

test('links "Início" do site levam à seleção territorial', () => {
  assert.match(headerSource, /<Link to="\/bairro"[^>]*>Início<\/Link>/);
  assert.match(footerSource, /<Link to="\/bairro"[^>]*>Início<\/Link>/);
});

test('a navegação interna do site preserva o território', () => {
  for (const source of [headerSource, footerSource]) {
    assert.match(source, /buildTerritorySearch/);
    assert.match(source, /withTerritory\("\/directory"\)/);
  }
});

test('a navegação interna do app preserva o território', () => {
  assert.match(appSource, /withTerritory\("\/app\/lista"\)/);
  assert.match(appSource, /withTerritory\("\/app\/lista\?favorites=1"\)/);
  assert.match(appSource, /withTerritory\("\/app\/mapa"\)/);
  assert.match(appSource, /withTerritory\("\/app\/proximos"\)/);
});

test('as listagens recuperam a preferência e nunca assumem um bairro padrão', () => {
  for (const source of [directorySource, appDirectorySource]) {
    assert.match(source, /resolveInitialTerritory\(searchParams\)/);
    assert.match(source, /const stored = readStoredTerritory\(\)/);
    assert.match(source, /clearStoredTerritory\(\)/);
  }
  // Sem preferência válida, encaminha para a respectiva tela de seleção.
  assert.match(directorySource, /navigate\("\/bairro", \{ replace: true \}\)/);
  assert.match(appDirectorySource, /navigate\("\/app\/bairro", \{ replace: true \}\)/);
  // Nunca assume Nova Terra como fallback automático (sem literal fixo).
  assert.doesNotMatch(directorySource, /["']Nova Terra["']/);
  assert.doesNotMatch(appDirectorySource, /["']Nova Terra["']/);
});

// ---------------------------------------------------------------------------
// PACOTE 2C.1 — Integração territorial das vitrines e da navegação interna
// ---------------------------------------------------------------------------

const businessCardSource = readFileSync(
  fileURLToPath(new URL('../src/components/BusinessCard.tsx', import.meta.url)),
  'utf8',
);
const siteDetailsSource = readFileSync(
  fileURLToPath(new URL('../src/pages/BusinessDetails.tsx', import.meta.url)),
  'utf8',
);
const appDetailsSource = readFileSync(
  fileURLToPath(new URL('../src/pages/AppBusinessDetails.tsx', import.meta.url)),
  'utf8',
);

test('as vitrines do site e do app não dependem de um bairro fixo', () => {
  for (const source of [homeSource, appHomeSource]) {
    assert.doesNotMatch(source, /["']Nova Terra["']/);
    assert.doesNotMatch(source, /São José de Ribamar/);
    // As consultas de destaque respeitam o território selecionado.
    assert.match(source, /buildTerritoryQuery\(territory\)/);
  }
  // O shell do aplicativo também não fixa o bairro no menu.
  assert.doesNotMatch(appSource, /["']Nova Terra["']/);
});

test('as vitrines preservam o território nos links internos', () => {
  for (const source of [homeSource, appHomeSource]) {
    assert.match(source, /buildTerritorySearch/);
    assert.match(source, /readStoredTerritory\(\)/);
    assert.match(source, /withTerritory\(/);
  }
  // Categorias e busca reaplicam o território junto dos demais filtros.
  assert.match(homeSource, /Object\.entries\(buildTerritoryQuery\(territory\)\)/);
  assert.match(appHomeSource, /Object\.entries\(buildTerritoryQuery\(territory\)\)/);
});

test('cards de negócio propagam o território para os detalhes', () => {
  assert.match(businessCardSource, /territoryQuery\?: string/);
  assert.match(businessCardSource, /withTerritoryQuery\(joinPath/);
  assert.match(directorySource, /territoryQuery=\{territoryQuery\}/);
  assert.match(appDirectorySource, /territoryQuery=\{territoryQuery\}/);
});

test('os detalhes retornam à listagem mantendo o território selecionado', () => {
  assert.match(appDetailsSource, /withTerritory\("\/app\/lista"\)/);
  assert.match(
    siteDetailsSource,
    /withTerritory\(backTo \|\| \(mode === "app" \? "\/app" : "\/directory"\)\)/,
  );
});

// ---------------------------------------------------------------------------
// PACOTE 9 — Refinamento da experiência territorial
// ---------------------------------------------------------------------------

test('a seleção territorial oferece mapa interativo e lista visual de bairros', () => {
  // Reutiliza a infraestrutura de mapas existente (MapComponent).
  assert.match(entrySource, /from "\.\.\/components\/MapComponent"/);
  assert.match(entrySource, /<MapComponent/);
  // O mapa só usa coordenadas territoriais confiáveis — nunca inventadas.
  assert.match(entrySource, /center_lat/);
  assert.match(entrySource, /center_lng/);
  assert.match(entrySource, /Number\.isFinite/);
  // Seleção pelo mapa (marcadores) e pela lista (cartões).
  assert.match(entrySource, /markers=\{mapMarkers\}/);
  assert.match(entrySource, /onClick: \(\) => handleNeighborhoodChange\(item\.id\)/);
  assert.match(entrySource, /Bairros disponíveis/);
  // O aviso de provedor é omitido na tela ilustrativa de seleção.
  assert.match(entrySource, /hideProviderNotice/);
});

test('o cabeçalho do site destaca "Trocar de bairro" junto ao menu', () => {
  assert.match(headerSource, /Trocar de bairro/);
  assert.match(headerSource, /withTerritory\("\/bairro"\)/);
});

test('o cabeçalho do aplicativo destaca "Trocar de bairro" junto ao menu', () => {
  assert.match(appSource, /Trocar de bairro/);
  assert.match(appSource, /withTerritory\("\/app\/bairro"\)/);
});
