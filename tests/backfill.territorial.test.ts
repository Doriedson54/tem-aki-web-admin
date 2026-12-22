import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { normalizeTerritoryText, type MunicipalityRow, type NeighborhoodRow } from '../server/territory.ts';

// PACOTE 4 — Diagnostico e preparacao do backfill territorial.
//
// Este arquivo NAO conecta ao banco. Ele valida estaticamente o SQL de backfill
// preparado (idempotencia, preservacao de business, ausencia de criacao de
// territorios, correspondencias seguras) e reproduz, em memoria, a
// classificacao das correspondencias sobre a distribuicao REAL de producao.

const backfill = readFileSync(
  fileURLToPath(new URL('../supabase/migrations/12_backfill_associacoes_territoriais.sql', import.meta.url)),
  'utf8',
);

// ----------------------------------------------------------------------------
// A) Validacao estatica do SQL preparado (nao executado).
// ----------------------------------------------------------------------------

test('backfill e transacional e marcado como artefato preparado (nao auto-executavel)', () => {
  assert.match(backfill, /^begin;/m);
  assert.match(backfill, /^commit;/m);
  assert.match(backfill, /NAO deve ser executado automaticamente|PREPARADO PARA REVISAO E AUTORIZACAO/i);
});

test('backfill documenta dry-run (rollback da transacao)', () => {
  assert.match(backfill, /dry-run/i);
  assert.match(backfill, /rollback/i);
});

test('backfill e idempotente (ON CONFLICT DO NOTHING + NOT EXISTS)', () => {
  assert.match(backfill, /on conflict \(business_id, neighborhood_id\) do nothing/);
  assert.match(backfill, /not exists \([\s\S]*?from public\.business_neighborhoods bn[\s\S]*?where bn\.business_id = c\.business_id/);
});

test('backfill nao altera public.businesses (nem update nem delete nem alter)', () => {
  assert.doesNotMatch(backfill, /\balter table public\.businesses\b/i);
  assert.doesNotMatch(backfill, /\bupdate\s+public\.businesses\b/i);
  assert.doesNotMatch(backfill, /\bdelete\s+from\s+public\.businesses\b/i);
});

test('backfill somente INSERE: nenhum UPDATE/DELETE/ALTER em qualquer tabela publica', () => {
  assert.doesNotMatch(backfill, /\bupdate\s+public\./i);
  assert.doesNotMatch(backfill, /\bdelete\s+from\s+public\./i);
  assert.doesNotMatch(backfill, /\balter table public\./i);
});

test('backfill nao cria municipios nem bairros; insere apenas associacoes', () => {
  assert.doesNotMatch(backfill, /insert into public\.municipalities/i);
  assert.doesNotMatch(backfill, /insert into public\.neighborhoods\b/i);
  assert.match(backfill, /insert into public\.business_neighborhoods \(business_id, neighborhood_id, is_primary\)/);
});

test('backfill nao depende de Residencial Nova Era (sempre comentada)', () => {
  assert.doesNotMatch(backfill, /residencial-nova-era/i);
});

test('backfill associa apenas correspondencias SEGURAS e exclui ambiguos', () => {
  // O plano considera somente 'exata'/'normalizada_segura'.
  assert.match(backfill, /classificacao in \('exata', 'normalizada_segura'\)/);
  // Ambiguos e sem correspondencia sao reportados e NUNCA inseridos.
  assert.match(backfill, /where classificacao in \('ambigua', 'sem_correspondencia'\)/);
  assert.match(backfill, /match_count > 1 then 'ambigua'/);
  assert.match(backfill, /match_count = 0 then 'sem_correspondencia'/);
});

test('backfill tem pre-validacoes bloqueantes (abortam via RAISE EXCEPTION)', () => {
  const raises = backfill.match(/raise exception/gi) ?? [];
  assert.ok(raises.length >= 3, 'deve haver pre-validacoes bloqueantes suficientes');
  assert.match(backfill, /to_regclass/);
  assert.match(backfill, /PRE-VALIDACAO V1/);
  assert.match(backfill, /having count\(\*\) > 1/);
});

test('backfill garante no maximo UM bairro principal por negocio', () => {
  // O INSERT marca a unica linha de cada negocio como principal.
  assert.match(backfill, /select p\.business_id, p\.neighborhood_id, true\b/);
  // Guarda de duplicidade (um vinculo por negocio) antes do INSERT.
  assert.match(backfill, /select business_id from tmp_backfill_plano[\s\S]*?group by business_id having count\(\*\) > 1/);
});

test('backfill preserva associacoes existentes (so adiciona para quem nao tem)', () => {
  assert.match(backfill, /where bn\.business_id = c\.business_id/);
  assert.match(backfill, /PRE-VALIDACAO V4/);
});

// ----------------------------------------------------------------------------
// B) Reproducao da classificacao sobre a distribuicao REAL de producao.
//    (Somente leitura em memoria — nenhum acesso ao banco.)
// ----------------------------------------------------------------------------

const municipalities: MunicipalityRow[] = [
  { id: 'm1', name: 'São José de Ribamar', state: 'MA', slug: 'sao-jose-de-ribamar', status: 'active' },
];

const neighborhoods: NeighborhoodRow[] = [
  { id: 'n1', municipality_id: 'm1', name: 'Residencial Nova Terra', slug: 'residencial-nova-terra', status: 'active' },
];

// Grupos REAIS (neighborhood, city, quantidade) — soma 127.
const PROD_GROUPS: Array<{ neighborhood: string; city: string; count: number }> = [
  { neighborhood: 'Nova Terra ', city: 'São José de Ribamar ', count: 76 },
  { neighborhood: 'Nova Terra', city: 'São José de Ribamar', count: 20 },
  { neighborhood: 'Nova Terra', city: 'São José de Ribamar ', count: 20 },
  { neighborhood: 'Nova Terra ', city: 'São José de Ribamar', count: 9 },
  { neighborhood: 'Nova terra', city: 'São José de Ribamar ', count: 1 },
  { neighborhood: 'Nova Terra ', city: 'Sao José de Ribamar ', count: 1 },
];

type Classificacao = 'exata' | 'normalizada_segura' | 'ambigua' | 'sem_correspondencia';

// Espelha, em memoria, a regra do SQL preparado (token inteiro no slug).
function classify(
  legacyNeighborhood: string,
  legacyCity: string,
  munis: MunicipalityRow[],
  hoods: NeighborhoodRow[],
): { classificacao: Classificacao; neighborhoodId: string | null } {
  const nhToken = normalizeTerritoryText(legacyNeighborhood);
  const cityToken = normalizeTerritoryText(legacyCity);

  if (nhToken === '') return { classificacao: 'sem_correspondencia', neighborhoodId: null };

  const matchedMunis = munis.filter(
    (m) => (m.status ?? 'active') === 'active' && (m.slug === cityToken || normalizeTerritoryText(m.name) === cityToken),
  );

  const candidates = new Set<string>();
  for (const m of matchedMunis) {
    for (const n of hoods) {
      if (n.municipality_id !== m.id || (n.status ?? 'active') !== 'active') continue;
      if (`-${n.slug}-`.includes(`-${nhToken}-`)) candidates.add(n.id);
    }
  }

  if (candidates.size === 0) return { classificacao: 'sem_correspondencia', neighborhoodId: null };
  if (candidates.size > 1) return { classificacao: 'ambigua', neighborhoodId: null };

  const soleId = [...candidates][0];
  const sole = hoods.find((n) => n.id === soleId)!;
  const exata = legacyNeighborhood.trim() === sole.name;
  return { classificacao: exata ? 'exata' : 'normalizada_segura', neighborhoodId: soleId };
}

test('os 127 estabelecimentos de producao classificam como correspondencia normalizada segura', () => {
  const tally: Record<Classificacao, number> = {
    exata: 0,
    normalizada_segura: 0,
    ambigua: 0,
    sem_correspondencia: 0,
  };

  let total = 0;
  for (const g of PROD_GROUPS) {
    for (let i = 0; i < g.count; i += 1) {
      const { classificacao, neighborhoodId } = classify(g.neighborhood, g.city, municipalities, neighborhoods);
      tally[classificacao] += 1;
      assert.equal(neighborhoodId, 'n1', 'toda correspondencia segura aponta para Residencial Nova Terra');
      total += 1;
    }
  }

  assert.equal(total, 127);
  assert.equal(tally.exata, 0);
  assert.equal(tally.normalizada_segura, 127);
  assert.equal(tally.ambigua, 0);
  assert.equal(tally.sem_correspondencia, 0);
});

test('grafias com caixa/espaco/acento resolvem para o MESMO bairro (sem ambiguidade)', () => {
  const tokens = ['Nova Terra', 'Nova terra', 'Nova Terra ', '  nova terra  '].map((v) => normalizeTerritoryText(v));
  assert.deepEqual([...new Set(tokens)], ['nova-terra']);
  for (const t of tokens) {
    const r = classify(t, 'Sao José de Ribamar', municipalities, neighborhoods);
    assert.equal(r.classificacao, 'normalizada_segura');
    assert.equal(r.neighborhoodId, 'n1');
  }
});

test('correspondencia ambigua NAO gera associacao', () => {
  const hoods: NeighborhoodRow[] = [
    ...neighborhoods,
    { id: 'n2', municipality_id: 'm1', name: 'Residencial Nova Terra II', slug: 'residencial-nova-terra-ii', status: 'active' },
  ];
  // 'nova-terra' casa com 'residencial-nova-terra' e 'residencial-nova-terra-ii'.
  const r = classify('Nova Terra', 'São José de Ribamar', municipalities, hoods);
  assert.equal(r.classificacao, 'ambigua');
  assert.equal(r.neighborhoodId, null);
});

test('valor sem correspondencia NAO gera associacao', () => {
  const r = classify('Bairro Inexistente', 'São José de Ribamar', municipalities, neighborhoods);
  assert.equal(r.classificacao, 'sem_correspondencia');
  assert.equal(r.neighborhoodId, null);
});

test('bairro legado vazio NAO gera associacao', () => {
  const r = classify('   ', 'São José de Ribamar', municipalities, neighborhoods);
  assert.equal(r.classificacao, 'sem_correspondencia');
  assert.equal(r.neighborhoodId, null);
});

test('municipio nao cadastrado NAO gera associacao', () => {
  const r = classify('Nova Terra', 'Cidade Desconhecida', municipalities, neighborhoods);
  assert.equal(r.classificacao, 'sem_correspondencia');
  assert.equal(r.neighborhoodId, null);
});

test('correspondencia exata e reconhecida quando o texto coincide com o nome do bairro', () => {
  const r = classify('Residencial Nova Terra', 'São José de Ribamar', municipalities, neighborhoods);
  assert.equal(r.classificacao, 'exata');
  assert.equal(r.neighborhoodId, 'n1');
});
