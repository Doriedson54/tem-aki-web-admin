import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  buildTerritoryQuery,
  changeMunicipality,
  neighborhoodPlaceholder,
  readTerritorySelection,
  resolveNeighborhoodStatus,
  type TerritorySelection,
} from '../src/lib/territorySelection.ts';

// PACOTE 2B — Interface de seleção territorial (somente frontend). Testes da
// lógica pura de seleção (município/bairro), do complemento de consulta e das
// garantias estruturais das telas do site e do app.

// ---------------------------------------------------------------------------
// Lógica pura de seleção
// ---------------------------------------------------------------------------

test('readTerritorySelection lê os parâmetros e ignora a ausência (acesso sem território)', () => {
  assert.deepEqual<TerritorySelection>(readTerritorySelection(new URLSearchParams('')), {
    municipality: '',
    neighborhood: '',
  });
  assert.deepEqual<TerritorySelection>(readTerritorySelection(new URLSearchParams('municipality=m1&neighborhood=n1')), {
    municipality: 'm1',
    neighborhood: 'n1',
  });
  // Espaços nas bordas são normalizados.
  assert.equal(readTerritorySelection(new URLSearchParams('municipality=%20m1%20')).municipality, 'm1');
});

test('changeMunicipality limpa o bairro ao trocar de município (Req. 6)', () => {
  const current: TerritorySelection = { municipality: 'm1', neighborhood: 'n1' };
  assert.deepEqual<TerritorySelection>(changeMunicipality(current, 'm2'), { municipality: 'm2', neighborhood: '' });
  assert.deepEqual<TerritorySelection>(changeMunicipality(current, ''), { municipality: '', neighborhood: '' });
  // Manter o mesmo município preserva o bairro selecionado.
  assert.deepEqual<TerritorySelection>(changeMunicipality(current, 'm1'), current);
});

test('buildTerritoryQuery só envia território quando há seleção (Req. 9)', () => {
  assert.deepEqual(buildTerritoryQuery({ municipality: '', neighborhood: '' }), {});
  assert.deepEqual(buildTerritoryQuery({ municipality: 'm1', neighborhood: '' }), { municipality: 'm1' });
  assert.deepEqual(buildTerritoryQuery({ municipality: 'm1', neighborhood: 'n1' }), {
    municipality: 'm1',
    neighborhood: 'n1',
  });
});

test('resolveNeighborhoodStatus cobre carregamento, ausência de bairros e erro (Req. 7)', () => {
  assert.equal(resolveNeighborhoodStatus({ municipality: '', loading: false, hasError: false, count: 0 }), 'idle');
  assert.equal(resolveNeighborhoodStatus({ municipality: 'm1', loading: true, hasError: false, count: 0 }), 'loading');
  assert.equal(resolveNeighborhoodStatus({ municipality: 'm1', loading: false, hasError: true, count: 0 }), 'error');
  assert.equal(resolveNeighborhoodStatus({ municipality: 'm1', loading: false, hasError: false, count: 0 }), 'empty');
  assert.equal(resolveNeighborhoodStatus({ municipality: 'm1', loading: false, hasError: false, count: 2 }), 'ready');
  assert.equal(neighborhoodPlaceholder('idle'), 'Selecione um município');
  assert.equal(neighborhoodPlaceholder('loading'), 'Carregando bairros...');
  assert.equal(neighborhoodPlaceholder('error'), 'Erro ao carregar bairros');
  assert.equal(neighborhoodPlaceholder('empty'), 'Nenhum bairro disponível');
  assert.equal(neighborhoodPlaceholder('ready'), 'Todos os bairros');
});

// ---------------------------------------------------------------------------
// Verificação estrutural das telas (site e app)
// ---------------------------------------------------------------------------

const selectorSource = readFileSync(
  fileURLToPath(new URL('../src/components/TerritorySelector.tsx', import.meta.url)),
  'utf8',
);
const directorySource = readFileSync(fileURLToPath(new URL('../src/pages/Directory.tsx', import.meta.url)), 'utf8');
const appDirectorySource = readFileSync(
  fileURLToPath(new URL('../src/pages/AppDirectory.tsx', import.meta.url)),
  'utf8',
);

test('seletor consome os endpoints territoriais aprovados no 2A.1', () => {
  assert.match(selectorSource, /"\/municipalities"/);
  assert.match(selectorSource, /"\/neighborhoods"/);
  // Bairros são carregados por município.
  assert.match(selectorSource, /params:\s*\{\s*municipality:\s*municipalityId\s*\}/);
});

test('seletor valida o envelope da API e expõe erro identificável (não falha em silêncio)', () => {
  // Resposta que não seja `{ success: true, data: [...] }` (ex.: HTML quando a
  // API está inacessível) é tratada como falha, não como lista vazia.
  assert.match(selectorSource, /function parseTerritoryList/);
  assert.match(selectorSource, /envelope\.success !== true \|\| !Array\.isArray\(envelope\.data\)/);
  assert.match(selectorSource, /parseTerritoryList<Municipality>\(response\.data\)/);
  assert.match(selectorSource, /parseTerritoryList<Neighborhood>\(response\.data\)/);
  // O erro fica visível ao usuário em vez de deixar a tela inutilizável.
  assert.match(selectorSource, /setMunicipalitiesError\("Não foi possível carregar os municípios/);
  assert.match(selectorSource, /setNeighborhoodsError\("Não foi possível carregar os bairros/);
});

test('seletor é reutilizado por site e app sem duplicação (Req. 12)', () => {
  assert.match(directorySource, /from "\.\.\/components\/TerritorySelector"/);
  assert.match(appDirectorySource, /from "\.\.\/components\/TerritorySelector"/);
  // Cada tela instancia o componente uma única vez.
  assert.equal((directorySource.match(/<TerritorySelector/g) || []).length, 1);
  assert.equal((appDirectorySource.match(/<TerritorySelector/g) || []).length, 1);
});

test('páginas aplicam municipality/neighborhood nas consultas e na busca (Req. 5)', () => {
  for (const source of [directorySource, appDirectorySource]) {
    assert.match(source, /params\.municipality\s*=\s*municipality/);
    assert.match(source, /params\.neighborhood\s*=\s*neighborhood/);
    // handleSearch reaplica o território selecionado.
    assert.match(source, /Object\.assign\(\s*params,\s*buildTerritoryQuery\(/);
  }
});

test('páginas preservam o território selecionado ao limpar filtros (PACOTE 2C.1)', () => {
  for (const source of [directorySource, appDirectorySource]) {
    // Limpar filtros não apaga a seleção territorial (a lista é rota por bairro).
    assert.match(
      source,
      /const clearFilters = \(\) => \{[\s\S]*?setSearchParams\(buildTerritoryQuery\(\{ municipality: selectedMunicipality, neighborhood: selectedNeighborhood \}\)\)/,
    );
    assert.doesNotMatch(source, /const clearFilters = \(\) => \{[\s\S]*?setSelectedMunicipality\(""\)/);
  }
});

test('fallback de busca do site preserva o território selecionado', () => {
  assert.match(directorySource, /fallbackParams\.municipality = municipality/);
  assert.match(directorySource, /fallbackParams\.neighborhood = neighborhood/);
});
