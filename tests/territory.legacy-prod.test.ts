import test from 'node:test';
import assert from 'node:assert/strict';

import {
  filterBusinessesByTerritory,
  planTerritoryQuery,
  normalizeTerritoryText,
  type MunicipalityRow,
  type NeighborhoodRow,
} from '../server/territory.ts';

// PACOTE 2A.1 — Compatibilidade do filtro legado com os valores REAIS de produção.
//
// Distribuição real dos estabelecimentos ATIVOS (sem associação territorial):
//   "Nova terra"   -> 1
//   "Nova Terra"   -> 40
//   "Nova Terra "  -> 86   (espaço à direita)
//   TOTAL          -> 127
//
// Objetivo: confirmar que as três grafias (diferenças de caixa e espaços nas
// bordas) são preservadas quando o bairro selecionado é "Residencial Nova Terra".

const municipalities: MunicipalityRow[] = [
  { id: 'm1', name: 'São José de Ribamar', state: 'MA', slug: 'sao-jose-de-ribamar', status: 'active' },
];

const neighborhoods: NeighborhoodRow[] = [
  { id: 'n1', municipality_id: 'm1', name: 'Residencial Nova Terra', slug: 'residencial-nova-terra', status: 'active' },
];

// Grafias exatamente como existem em produção, com as contagens reais.
const PROD_VARIANTS: Array<{ label: string; value: string; count: number }> = [
  { label: 'Nova terra', value: 'Nova terra', count: 1 },
  { label: 'Nova Terra', value: 'Nova Terra', count: 40 },
  { label: 'Nova Terra (espaço à direita)', value: 'Nova Terra ', count: 86 },
];

test('as três grafias de produção normalizam para o mesmo token', () => {
  for (const { value } of PROD_VARIANTS) {
    assert.equal(normalizeTerritoryText(value), 'nova-terra');
  }
  // Caixa e espaços de borda não alteram o token.
  assert.equal(normalizeTerritoryText('Nova terra'), normalizeTerritoryText('Nova Terra '));
});

test('bairro selecionado "Residencial Nova Terra" resolve para o território correto', () => {
  const plan = planTerritoryQuery({ municipalities, neighborhoods, neighborhoodParam: 'Residencial Nova Terra' });
  assert.equal(plan.error, null);
  assert.equal(plan.mode, 'territory');
  assert.deepEqual(plan.targetNeighborhoodIds, ['n1']);
  assert.deepEqual(plan.legacyFields, ['neighborhood']);
  // O fallback legado usa o NOME REAL do território resolvido.
  assert.equal(plan.legacyText, 'Residencial Nova Terra');
});

test('legado: os 127 registros reais são preservados integralmente (1 + 40 + 86)', () => {
  const businesses = PROD_VARIANTS.flatMap(({ label, value, count }) =>
    Array.from({ length: count }, (_, i) => ({
      id: `${label}#${i}`,
      neighborhood: value,
      city: 'São José de Ribamar',
    })),
  );
  assert.equal(businesses.length, 127);

  const plan = planTerritoryQuery({ municipalities, neighborhoods, neighborhoodParam: 'Residencial Nova Terra' });
  const result = filterBusinessesByTerritory({ businesses, associations: [], plan });

  // Nenhum registro perdido: total preservado.
  assert.equal(result.length, 127);

  // Cada variante real é preservada individualmente, inclusive a da caixa mista (1).
  const counts = new Map<string, number>();
  for (const row of result) {
    const key = String(row.neighborhood);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  assert.equal(counts.get('Nova terra'), 1);
  assert.equal(counts.get('Nova Terra'), 40);
  assert.equal(counts.get('Nova Terra '), 86);

  // Comparação por identidade: todo id de origem aparece no resultado.
  const originalIds = new Set(businesses.map((b) => String(b.id)));
  const resultIds = new Set(result.map((b) => String(b.id)));
  assert.equal(resultIds.size, 127);
  for (const id of originalIds) assert.ok(resultIds.has(id), `registro ausente: ${id}`);
});
