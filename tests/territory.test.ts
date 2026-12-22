import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  filterBusinessesByTerritory,
  matchMunicipalities,
  matchNeighborhoods,
  normalizeTerritoryText,
  planTerritoryQuery,
  type BusinessNeighborhoodRow,
  type MunicipalityRow,
  type NeighborhoodRow,
} from '../server/territory.ts';

// PACOTE 2A.1 — Correções de segurança territorial (R1-R7). Testes da lógica
// territorial pura (sem banco): resolução determinística (ID/slug/nome),
// ambiguidade => erro 400, validação de combinação município+bairro, filtro por
// associações (um e vários bairros), compatibilidade legada e isolamento.

const municipalities: MunicipalityRow[] = [
  { id: 'm1', name: 'São José de Ribamar', state: 'MA', slug: 'sao-jose-de-ribamar', status: 'active' },
  { id: 'm2', name: 'Paço do Lumiar', state: 'MA', slug: 'paco-do-lumiar', status: 'active' },
  { id: 'm3', name: 'Município Inativo', state: 'MA', slug: 'municipio-inativo', status: 'inactive' },
];

const neighborhoods: NeighborhoodRow[] = [
  { id: 'n1', municipality_id: 'm1', name: 'Residencial Nova Terra', slug: 'residencial-nova-terra', status: 'active' },
  { id: 'n2', municipality_id: 'm1', name: 'Residencial Nova Era', slug: 'residencial-nova-era', status: 'active' },
  { id: 'n3', municipality_id: 'm2', name: 'Centro', slug: 'centro', status: 'active' },
  { id: 'n4', municipality_id: 'm1', name: 'Bairro Inativo', slug: 'bairro-inativo', status: 'inactive' },
];

// ---------------------------------------------------------------------------
// Normalização
// ---------------------------------------------------------------------------

test('normalizeTerritoryText remove acentos, caixa e separadores', () => {
  assert.equal(normalizeTerritoryText('São José de Ribamar'), 'sao-jose-de-ribamar');
  assert.equal(normalizeTerritoryText('Residencial Nova Terra'), 'residencial-nova-terra');
  assert.equal(normalizeTerritoryText('  Nova   Era  '), 'nova-era');
  assert.equal(normalizeTerritoryText(null), '');
});

// ---------------------------------------------------------------------------
// Resolução determinística (R1) — ID exato, slug exato e nome exato
// ---------------------------------------------------------------------------

test('matchMunicipalities encontra por id, slug e nome, apenas ativos', () => {
  assert.equal(matchMunicipalities(municipalities, 'm1').kind, 'ok');
  assert.deepEqual(matchMunicipalities(municipalities, 'm1').rows.map((m) => m.id), ['m1']);
  assert.deepEqual(matchMunicipalities(municipalities, 'sao-jose-de-ribamar').rows.map((m) => m.id), ['m1']);
  assert.deepEqual(matchMunicipalities(municipalities, 'São José de Ribamar').rows.map((m) => m.id), ['m1']);
  assert.deepEqual(matchMunicipalities(municipalities, 'paco').rows.map((m) => m.id), ['m2']);
});

test('matchMunicipalities ignora municípios inativos e termos vazios', () => {
  assert.deepEqual(matchMunicipalities(municipalities, 'municipio-inativo').rows, []);
  assert.equal(matchMunicipalities(municipalities, 'municipio-inativo').kind, 'none');
  assert.deepEqual(matchMunicipalities(municipalities, '').rows, []);
  assert.deepEqual(matchMunicipalities(municipalities, undefined).rows, []);
});

test('matchNeighborhoods ativos, com restrição opcional por município', () => {
  assert.deepEqual(matchNeighborhoods(neighborhoods, 'nova terra').rows.map((n) => n.id), ['n1']);
  assert.deepEqual(matchNeighborhoods(neighborhoods, 'residencial-nova-era').rows.map((n) => n.id), ['n2']);
  // Centro pertence ao município m2; restringindo a m1, não deve aparecer.
  assert.deepEqual(matchNeighborhoods(neighborhoods, 'centro', 'm1').rows, []);
  assert.deepEqual(matchNeighborhoods(neighborhoods, 'centro', 'm2').rows.map((n) => n.id), ['n3']);
  // Bairro inativo nunca é retornado.
  assert.deepEqual(matchNeighborhoods(neighborhoods, 'bairro-inativo').rows, []);
});

// ---------------------------------------------------------------------------
// Ambiguidade (R1) — correspondência parcial com mais de 1 resultado
// ---------------------------------------------------------------------------

test('nome ambíguo é sinalizado (HTTP 400) e nunca aceito silenciosamente', () => {
  // "nova" casa Nova Terra e Nova Era => ambíguo.
  const byNeighborhood = planTerritoryQuery({ municipalities, neighborhoods, neighborhoodParam: 'nova' });
  assert.equal(byNeighborhood.error?.status, 400);
  assert.match(String(byNeighborhood.error?.message), /ambíguo/i);
  assert.equal(byNeighborhood.mode, 'none');

  const byMunicipality = planTerritoryQuery({
    municipalities: [
      { id: 'x1', name: 'Boa Vista', state: 'MA', slug: 'boa-vista', status: 'active' },
      { id: 'x2', name: 'Boa Esperança', state: 'MA', slug: 'boa-esperanca', status: 'active' },
    ],
    neighborhoods: [],
    municipalityParam: 'boa',
  });
  assert.equal(byMunicipality.error?.status, 400);
  assert.equal(byMunicipality.mode, 'none');
});

// ---------------------------------------------------------------------------
// Plano da consulta territorial
// ---------------------------------------------------------------------------

test('planTerritoryQuery sem parâmetros não aplica filtro (compatibilidade)', () => {
  const plan = planTerritoryQuery({ municipalities, neighborhoods });
  assert.equal(plan.mode, 'none');
  assert.equal(plan.error, null);
  assert.deepEqual(plan.targetNeighborhoodIds, []);
  assert.equal(plan.legacyText, null);
});

test('planTerritoryQuery resolve bairro por nome parcial (Nova Terra)', () => {
  const plan = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Terra' });
  assert.equal(plan.mode, 'territory');
  assert.deepEqual(plan.targetNeighborhoodIds, ['n1']);
  assert.deepEqual(plan.legacyFields, ['neighborhood']);
  // O fallback legado usa o NOME REAL do território resolvido.
  assert.equal(plan.legacyText, 'Residencial Nova Terra');
});

test('planTerritoryQuery resolve município e mira todos os bairros ativos dele', () => {
  const plan = planTerritoryQuery({ neighborhoods, municipalities, municipalityParam: 'sao-jose-de-ribamar' });
  assert.equal(plan.mode, 'territory');
  assert.deepEqual(plan.targetNeighborhoodIds, ['n1', 'n2']);
  assert.deepEqual(plan.legacyFields, ['city']);
  assert.equal(plan.legacyText, 'São José de Ribamar');
});

test('planTerritoryQuery degrada para legado quando o território não existe', () => {
  const byNeighborhood = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Bairro Fantasma' });
  assert.equal(byNeighborhood.mode, 'legacy');
  assert.deepEqual(byNeighborhood.legacyFields, ['neighborhood']);
  assert.equal(byNeighborhood.legacyText, 'Bairro Fantasma');
  assert.equal(byNeighborhood.error, null);

  const byMunicipality = planTerritoryQuery({ neighborhoods, municipalities, municipalityParam: 'Cidade Fantasma' });
  assert.equal(byMunicipality.mode, 'legacy');
  assert.deepEqual(byMunicipality.legacyFields, ['city']);
});

// ---------------------------------------------------------------------------
// Combinação município + bairro (R2)
// ---------------------------------------------------------------------------

test('município e bairro incompatíveis resultam em HTTP 400, sem fallback global', () => {
  // Nova Terra pertence a São José de Ribamar (m1), não a Paço do Lumiar (m2).
  const plan = planTerritoryQuery({
    municipalities,
    neighborhoods,
    municipalityParam: 'paco-do-lumiar',
    neighborhoodParam: 'Nova Terra',
  });
  assert.equal(plan.error?.status, 400);
  assert.match(String(plan.error?.message), /combinação territorial inválida/i);
  assert.equal(plan.mode, 'none');
  assert.deepEqual(plan.targetNeighborhoodIds, []);
  // NUNCA degrada para filtro textual global.
  assert.equal(plan.legacyText, null);
});

test('município inexistente combinado com bairro é inválido (HTTP 400)', () => {
  const plan = planTerritoryQuery({
    municipalities,
    neighborhoods,
    municipalityParam: 'Cidade Fantasma',
    neighborhoodParam: 'Nova Terra',
  });
  assert.equal(plan.error?.status, 400);
  assert.equal(plan.legacyText, null);
});

test('município e bairro compatíveis resolvem apenas o bairro informado', () => {
  const plan = planTerritoryQuery({
    municipalities,
    neighborhoods,
    municipalityParam: 'sao-jose-de-ribamar',
    neighborhoodParam: 'Nova Era',
  });
  assert.equal(plan.error, null);
  assert.equal(plan.mode, 'territory');
  assert.deepEqual(plan.targetNeighborhoodIds, ['n2']);
});

// ---------------------------------------------------------------------------
// Fallback legado por UUID/slug (R3) — sempre o NOME real, nunca id/slug bruto
// ---------------------------------------------------------------------------

test('UUID e slug resolvidos usam o NOME real no fallback legado', () => {
  const byMunicipalityId = planTerritoryQuery({ municipalities, neighborhoods, municipalityParam: 'm1' });
  assert.equal(byMunicipalityId.mode, 'territory');
  assert.equal(byMunicipalityId.legacyText, 'São José de Ribamar');
  assert.notEqual(byMunicipalityId.legacyText, 'm1');

  const byNeighborhoodSlug = planTerritoryQuery({ municipalities, neighborhoods, neighborhoodParam: 'residencial-nova-terra' });
  assert.equal(byNeighborhoodSlug.mode, 'territory');
  assert.deepEqual(byNeighborhoodSlug.targetNeighborhoodIds, ['n1']);
  assert.equal(byNeighborhoodSlug.legacyText, 'Residencial Nova Terra');
  assert.notEqual(byNeighborhoodSlug.legacyText, 'residencial-nova-terra');

  // Negócio SEM associação, com texto legado da cidade, é encontrado via UUID.
  const legacyCity: Business[] = [{ id: 'legacy-city', neighborhood: null, city: 'São José de Ribamar' }];
  assert.deepEqual(idsOf(filterBusinessesByTerritory({ businesses: legacyCity, associations: [], plan: byMunicipalityId })), [
    'legacy-city',
  ]);

  // Negócio SEM associação, com texto legado do bairro, é encontrado via slug.
  const legacyNeighborhood: Business[] = [{ id: 'legacy-bairro', neighborhood: 'Residencial Nova Terra', city: null }];
  assert.deepEqual(
    idsOf(filterBusinessesByTerritory({ businesses: legacyNeighborhood, associations: [], plan: byNeighborhoodSlug })),
    ['legacy-bairro'],
  );
});

// ---------------------------------------------------------------------------
// Filtro de estabelecimentos
// ---------------------------------------------------------------------------

type Business = Record<string, unknown>;

const businesses: Business[] = [
  // Sem associação; texto legado casa com Nova Terra (compatibilidade).
  { id: 'b-legacy-nova-terra', neighborhood: 'Nova Terra', city: 'São José de Ribamar' },
  // Sem associação; bairro diferente (não deve aparecer em Nova Terra).
  { id: 'b-legacy-outro', neighborhood: 'Centro', city: 'Paço do Lumiar' },
  // Associado a UM bairro (n1).
  { id: 'b-single', neighborhood: 'Texto antigo ignorado', city: null },
  // Associado a VÁRIOS bairros (n1 e n2) — multibairro.
  { id: 'b-multi', neighborhood: 'Outro texto', city: null },
  // Associado SOMENTE a n2, mas cujo texto legado casaria com Nova Terra.
  { id: 'b-territory-prevails', neighborhood: 'Nova Terra', city: null },
];

const associations: BusinessNeighborhoodRow[] = [
  { business_id: 'b-single', neighborhood_id: 'n1', is_primary: true },
  { business_id: 'b-multi', neighborhood_id: 'n1', is_primary: true },
  { business_id: 'b-multi', neighborhood_id: 'n2', is_primary: false },
  { business_id: 'b-territory-prevails', neighborhood_id: 'n2', is_primary: true },
];

const idsOf = (list: Business[]): string[] => list.map((b) => String(b.id)).sort();

test('filtro por um único bairro inclui associados e a compatibilidade legada', () => {
  const plan = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Terra' });
  const result = filterBusinessesByTerritory({ businesses, associations, plan });
  // b-single e b-multi: associados a n1. b-legacy-nova-terra: sem associação e
  // texto legado casa. b-territory-prevails tem associação (n2) e é excluído,
  // apesar do texto legado "Nova Terra".
  assert.deepEqual(idsOf(result), ['b-legacy-nova-terra', 'b-multi', 'b-single']);
});

test('estabelecimento em vários bairros aparece em cada bairro associado', () => {
  const planTerra = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Terra' });
  const planEra = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Era' });
  assert.ok(idsOf(filterBusinessesByTerritory({ businesses, associations, plan: planTerra })).includes('b-multi'));
  assert.ok(idsOf(filterBusinessesByTerritory({ businesses, associations, plan: planEra })).includes('b-multi'));
});

test('associação territorial prevalece sobre o texto legado', () => {
  const planTerra = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Terra' });
  const result = filterBusinessesByTerritory({ businesses, associations, plan: planTerra });
  // Apesar de o texto legado citar "Nova Terra", possui associação apenas a n2.
  assert.ok(!idsOf(result).includes('b-territory-prevails'));

  const planEra = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Era' });
  const resultEra = filterBusinessesByTerritory({ businesses, associations, plan: planEra });
  assert.deepEqual(idsOf(resultEra), ['b-multi', 'b-territory-prevails']);
});

test('isolamento entre bairros: negócio associado a um bairro não vaza para outro', () => {
  const isolated: Business[] = [{ id: 'b-only-n2', neighborhood: '', city: null }];
  const isolatedAssoc: BusinessNeighborhoodRow[] = [{ business_id: 'b-only-n2', neighborhood_id: 'n2', is_primary: true }];

  const planTerra = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Terra' });
  const planEra = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Era' });

  assert.deepEqual(filterBusinessesByTerritory({ businesses: isolated, associations: isolatedAssoc, plan: planTerra }), []);
  assert.deepEqual(idsOf(filterBusinessesByTerritory({ businesses: isolated, associations: isolatedAssoc, plan: planEra })), ['b-only-n2']);
});

test('isolamento entre municípios: negócio de m1 não aparece em m2', () => {
  const list: Business[] = [{ id: 'only-n1', neighborhood: '', city: null }];
  const assoc: BusinessNeighborhoodRow[] = [{ business_id: 'only-n1', neighborhood_id: 'n1', is_primary: true }];

  const planM1 = planTerritoryQuery({ municipalities, neighborhoods, municipalityParam: 'sao-jose-de-ribamar' });
  const planM2 = planTerritoryQuery({ municipalities, neighborhoods, municipalityParam: 'paco-do-lumiar' });

  assert.deepEqual(idsOf(filterBusinessesByTerritory({ businesses: list, associations: assoc, plan: planM1 })), ['only-n1']);
  assert.deepEqual(filterBusinessesByTerritory({ businesses: list, associations: assoc, plan: planM2 }), []);
});

test('registros sem associação usam o fallback legado (Nova Terra continua funcionando)', () => {
  const onlyLegacy: Business[] = [
    { id: 'b1', neighborhood: 'Residencial Nova Terra', city: 'São José de Ribamar' },
    { id: 'b2', neighborhood: null, city: 'São José de Ribamar' },
  ];
  const plan = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Terra' });
  const result = filterBusinessesByTerritory({ businesses: onlyLegacy, associations: [], plan });
  assert.deepEqual(idsOf(result), ['b1']);
});

test('filtro por município usa os bairros do município e o texto legado de cidade', () => {
  const plan = planTerritoryQuery({ neighborhoods, municipalities, municipalityParam: 'sao-jose-de-ribamar' });
  const cityBusinesses: Business[] = [
    { id: 'c1', neighborhood: null, city: 'São José de Ribamar' },
    { id: 'c2', neighborhood: null, city: 'Paço do Lumiar' },
  ];
  const result = filterBusinessesByTerritory({ businesses: cityBusinesses, associations: [], plan });
  assert.deepEqual(idsOf(result), ['c1']);
});

test('compatibilidade: preserva os 123 registros legados de Nova Terra (sem associação)', () => {
  const legacyBusinesses: Business[] = Array.from({ length: 123 }, (_, i) => ({
    id: `legacy-${i}`,
    neighborhood: i % 2 === 0 ? 'Residencial Nova Terra' : 'Nova Terra',
    city: 'São José de Ribamar',
  }));
  const plan = planTerritoryQuery({ neighborhoods, municipalities, neighborhoodParam: 'Nova Terra' });
  const result = filterBusinessesByTerritory({ businesses: legacyBusinesses, associations: [], plan });
  assert.equal(result.length, 123);
});

test('filterBusinessesByTerritory não altera a lista fora do modo territorial', () => {
  const plan = planTerritoryQuery({ municipalities, neighborhoods });
  const result = filterBusinessesByTerritory({ businesses, associations, plan });
  assert.equal(result, businesses);
});

// ---------------------------------------------------------------------------
// Verificação estática da API (rotas, fail-closed e escalabilidade)
// ---------------------------------------------------------------------------

const apiSource = readFileSync(fileURLToPath(new URL('../api/[...path].ts', import.meta.url)), 'utf8');

test('API expõe consulta de municípios e bairros ATIVOS pelo backend', () => {
  assert.match(apiSource, /resource === 'municipalities'/);
  assert.match(apiSource, /resource === 'neighborhoods'/);
  assert.match(apiSource, /from\('municipalities'\)[\s\S]*?eq\('status', 'active'\)/);
  assert.match(apiSource, /from\('neighborhoods'\)[\s\S]*?eq\('status', 'active'\)/);
  // Acesso privilegiado somente via service_role (getSupabaseAdmin).
  assert.match(apiSource, /async function loadActiveTerritory/);
});

test('filtro territorial preserva status/visibilidade e usa as associações', () => {
  assert.match(apiSource, /getQuery\(req, 'municipality'\)/);
  assert.match(apiSource, /getQuery\(req, 'neighborhood'\)/);
  assert.match(apiSource, /filterBusinessesByTerritory/);
  assert.match(apiSource, /\.from\('business_neighborhoods'\)/);
  // Regra de visibilidade atual mantida no filtro de busca.
  assert.match(apiSource, /if \(!isAdmin\) q = q\.eq\('status', 'active'\);/);
});

test('cobertura das rotas: busca, categoria e subcategoria reutilizam a lógica territorial', () => {
  assert.ok((apiSource.match(/await resolveTerritoryPlan\(/g) || []).length >= 4);
  assert.ok((apiSource.match(/await applyTerritoryFilter\(/g) || []).length >= 4);
  assert.match(apiSource, /if \(a === 'search' && req\.method === 'GET'\) \{[\s\S]{0,400}?await resolveTerritoryPlan\(/);
  assert.match(apiSource, /if \(a === 'category' && b && req\.method === 'GET'\) \{[\s\S]{0,200}?await resolveTerritoryPlan\(/);
  assert.match(apiSource, /if \(a === 'subcategory' && b && req\.method === 'GET'\) \{[\s\S]{0,200}?await resolveTerritoryPlan\(/);
});

test('fail-closed: erro territorial => HTTP 500 e nunca consulta legada aparente', () => {
  // Não deve existir degradação silenciosa para o filtro legado.
  assert.doesNotMatch(apiSource, /usando filtro legado/);
  assert.match(apiSource, /Falha ao consultar dados territoriais/);
  assert.match(apiSource, /Falha ao consultar associações territoriais/);
  assert.match(apiSource, /statusCode = 500/);
  // Ambiguidade/combinação inválida => HTTP 400.
  assert.match(apiSource, /if \(plan\.error\) return json\(res, plan\.error\.status/);
  // Resultado válido vazio continua sendo um 200 normal com data.
  assert.match(apiSource, /success: true, data: sorted/);
});

test('escalabilidade: paginação completa evita o limite padrão do PostgREST', () => {
  assert.match(apiSource, /TERRITORY_FETCH_PAGE_SIZE = 1000/);
  assert.match(apiSource, /async function fetchAllRowsPaged/);
  assert.match(apiSource, /\.range\(from, to\)/);
});
