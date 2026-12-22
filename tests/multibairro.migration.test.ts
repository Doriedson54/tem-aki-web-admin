import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Validação estática do PACOTE 1 (estrutura territorial multibairro). Não
// conecta ao banco: verifica a integridade dos artefatos SQL entregues para
// aplicação manual autorizada (migration, rollback e teste territorial).

const migration = readFileSync(
  fileURLToPath(new URL('../supabase/migrations/11_multibairro_territorial.sql', import.meta.url)),
  'utf8',
);
const rollback = readFileSync(
  fileURLToPath(new URL('../supabase/migrations/11_multibairro_territorial_rollback.sql', import.meta.url)),
  'utf8',
);
const territorialTest = readFileSync(
  fileURLToPath(new URL('../supabase/tests/11_multibairro_territorial.sql', import.meta.url)),
  'utf8',
);

test('M11 cria as tres tabelas territoriais de forma idempotente', () => {
  assert.match(migration, /create table if not exists public\.municipalities\b/);
  assert.match(migration, /create table if not exists public\.neighborhoods\b/);
  assert.match(migration, /create table if not exists public\.business_neighborhoods\b/);
});

test('M11 garante no maximo um bairro principal por negocio (indice unico parcial)', () => {
  assert.match(
    migration,
    /create unique index if not exists business_neighborhoods_primary_uq\s+on public\.business_neighborhoods \(business_id\)\s+where is_primary;/,
  );
});

test('M11 preserva integridade referencial (CASCADE no negocio; RESTRICT bairro/municipio)', () => {
  assert.match(
    migration,
    /foreign key \(business_id\) references public\.businesses \(id\) on delete cascade/,
  );
  assert.match(
    migration,
    /foreign key \(neighborhood_id\) references public\.neighborhoods \(id\) on delete restrict/,
  );
  assert.match(
    migration,
    /foreign key \(municipality_id\) references public\.municipalities \(id\) on delete restrict/,
  );
});

test('M11 habilita RLS nas tres tabelas e nao cria policies publicas', () => {
  const rlsCount = (migration.match(/enable row level security/g) ?? []).length;
  assert.ok(rlsCount >= 3, 'RLS deve ser habilitada nas tres tabelas');
  assert.doesNotMatch(migration, /create policy/i);
});

test('M11 concede acesso apenas a service_role e nao amplia anon/authenticated', () => {
  assert.match(migration, /revoke all on[\s\S]*?from public, anon, authenticated;/);
  assert.match(migration, /grant select, insert, update, delete on[\s\S]*?to service_role;/);
  assert.doesNotMatch(migration, /grant[^;]*\bto\s+(?:public|anon|authenticated)\b/i);
});

test('M11 mantem Residencial Nova Era comentado ate haver dados geograficos confirmados', () => {
  const novaEraLines = migration
    .split(/\r?\n/)
    .filter((line) => line.includes('residencial-nova-era'));
  assert.ok(novaEraLines.length > 0, 'o modelo de Residencial Nova Era deve existir');
  assert.ok(
    novaEraLines.every((line) => line.trimStart().startsWith('--')),
    'Residencial Nova Era deve permanecer comentado (sem dados geograficos confirmados)',
  );

  const novaTerraActive = migration
    .split(/\r?\n/)
    .some((line) => !line.trimStart().startsWith('--') && line.includes('residencial-nova-terra'));
  assert.ok(novaTerraActive, 'Residencial Nova Terra deve ser semeado como bairro padrao temporario');
});

test('M11 nao altera colunas nem dados de businesses nem do financeiro', () => {
  assert.doesNotMatch(migration, /alter table public\.businesses/i);
  assert.doesNotMatch(migration, /\bupdate\s+public\./i);
  assert.doesNotMatch(migration, /\bdelete\s+from\s+public\./i);
});

test('rollback remove exatamente as tres tabelas em ordem inversa de dependencia', () => {
  const assocIndex = rollback.indexOf('drop table if exists public.business_neighborhoods');
  const neighIndex = rollback.indexOf('drop table if exists public.neighborhoods');
  const muniIndex = rollback.indexOf('drop table if exists public.municipalities');
  assert.ok(assocIndex >= 0 && neighIndex >= 0 && muniIndex >= 0);
  assert.ok(
    assocIndex < neighIndex && neighIndex < muniIndex,
    'ordem esperada: associacao -> bairros -> municipios',
  );
  assert.doesNotMatch(rollback, /drop table if exists public\.businesses\b/i);
});

test('teste SQL territorial cobre as regras e reverte a transacao', () => {
  assert.match(territorialTest, /^begin;/m);
  assert.match(territorialTest, /^rollback;/m);
  assert.match(territorialTest, /unique_violation/);
  assert.match(territorialTest, /foreign_key_violation/);
  assert.match(territorialTest, /enable row level security|relrowsecurity/);
});
