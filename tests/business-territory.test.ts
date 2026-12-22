import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { validateBusinessNeighborhoodAssignments } from '../server/businessTerritory.ts';
import {
  addTerritoryAssignment,
  ensureSinglePrimary,
  removeTerritoryAssignment,
  setPrimaryAssignment,
  toAssignmentPayload,
  type TerritoryAssignment,
} from '../src/lib/territoryAssignments.ts';

// PACOTE 3 — Gestão territorial dos estabelecimentos. Testes das regras puras
// (seleção múltipla, bairro principal, remoção, duplicidade, negócio sem
// associação) e garantias estruturais dos endpoints administrativos e do
// formulário de cadastro/edição.

// ---------------------------------------------------------------------------
// Validação do servidor (server/businessTerritory.ts)
// ---------------------------------------------------------------------------

test('validação aceita seleção múltipla de bairros (um principal)', () => {
  const result = validateBusinessNeighborhoodAssignments([
    { neighborhood_id: 'n1', is_primary: true },
    { neighborhood_id: 'n2', is_primary: false },
    { neighborhood_id: 'n3' },
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.rows, [
    { neighborhood_id: 'n1', is_primary: true },
    { neighborhood_id: 'n2', is_primary: false },
    { neighborhood_id: 'n3', is_primary: false },
  ]);
});

test('validação define automaticamente o primeiro bairro como principal quando nenhum é marcado', () => {
  const result = validateBusinessNeighborhoodAssignments([{ neighborhood_id: 'n1' }, { neighborhood_id: 'n2' }]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.rows.filter((row) => row.is_primary).length, 1);
  assert.equal(result.rows[0].is_primary, true);
});

test('validação rejeita mais de um bairro principal', () => {
  const result = validateBusinessNeighborhoodAssignments([
    { neighborhood_id: 'n1', is_primary: true },
    { neighborhood_id: 'n2', is_primary: true },
  ]);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.match(result.message, /principal/i);
});

test('validação rejeita associações duplicadas (mesmo bairro duas vezes)', () => {
  const result = validateBusinessNeighborhoodAssignments([
    { neighborhood_id: 'n1' },
    { neighborhood_id: 'n1' },
  ]);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.match(result.message, /duplicad/i);
});

test('validação aceita lista vazia (negócio sem associação territorial)', () => {
  const result = validateBusinessNeighborhoodAssignments([]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.rows, []);
});

test('validação rejeita entrada que não seja lista e bairro sem id', () => {
  assert.equal(validateBusinessNeighborhoodAssignments(null).ok, false);
  assert.equal(validateBusinessNeighborhoodAssignments('n1').ok, false);
  assert.equal(validateBusinessNeighborhoodAssignments([{ name: 'Sem id' }]).ok, false);
});

test('validação normaliza a flag is_primary recebida em vários formatos', () => {
  const result = validateBusinessNeighborhoodAssignments([
    { neighborhood_id: 'n1', is_primary: 'sim' },
    { neighborhood_id: 'n2' },
    { neighborhood_id: 'n3', is_primary: 'false' },
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(
    result.rows.map((row) => row.is_primary),
    [true, false, false],
  );

  // Número 1 também é reconhecido como principal.
  const asNumber = validateBusinessNeighborhoodAssignments([{ neighborhood_id: 'n1', isPrimary: 1 }]);
  assert.equal(asNumber.ok, true);
  if (asNumber.ok) assert.equal(asNumber.rows[0].is_primary, true);
});

test('validação aceita variações de campo (neighborhood_id/neighborhoodId/id)', () => {
  const result = validateBusinessNeighborhoodAssignments([
    { neighborhood_id: 'n1', is_primary: true },
    { neighborhoodId: 'n2' },
    { id: 'n3' },
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(
    result.rows.map((row) => row.neighborhood_id),
    ['n1', 'n2', 'n3'],
  );
});

// ---------------------------------------------------------------------------
// Auxiliares de UI (src/lib/territoryAssignments.ts)
// ---------------------------------------------------------------------------

const base = (id: string, primary = false): TerritoryAssignment => ({
  neighborhood_id: id,
  name: id.toUpperCase(),
  is_primary: primary,
});

test('addTerritoryAssignment inclui bairros e ignora duplicados', () => {
  let list = addTerritoryAssignment([], { neighborhood_id: 'n1', name: 'Bairro 1' });
  list = addTerritoryAssignment(list, { neighborhood_id: 'n2', name: 'Bairro 2' });
  // Duplicado: mantém a lista intacta.
  const duplicated = addTerritoryAssignment(list, { neighborhood_id: 'n1', name: 'Bairro 1' });
  assert.equal(duplicated.length, 2);
  assert.equal(duplicated.filter((entry) => entry.neighborhood_id === 'n1').length, 1);
});

test('ensureSinglePrimary garante exatamente um principal (ou nenhum, se vazio)', () => {
  assert.deepEqual(ensureSinglePrimary([]), []);
  const resolved = ensureSinglePrimary([base('n1'), base('n2'), base('n3')]);
  assert.equal(resolved.filter((entry) => entry.is_primary).length, 1);
  assert.equal(resolved[0].is_primary, true);
});

test('removeTerritoryAssignment remove o bairro e reatribui o principal quando necessário', () => {
  const list = [base('n1', true), base('n2'), base('n3')];
  const withoutPrimary = removeTerritoryAssignment(list, 'n1');
  assert.deepEqual(
    withoutPrimary.map((entry) => entry.neighborhood_id),
    ['n2', 'n3'],
  );
  assert.equal(withoutPrimary.filter((entry) => entry.is_primary).length, 1);
  assert.equal(withoutPrimary[0].is_primary, true);
});

test('setPrimaryAssignment define exatamente um principal', () => {
  const list = [base('n1', true), base('n2')];
  const updated = setPrimaryAssignment(list, 'n2');
  assert.deepEqual(
    updated.map((entry) => entry.is_primary),
    [false, true],
  );
});

test('toAssignmentPayload envia apenas neighborhood_id e is_primary', () => {
  const payload = toAssignmentPayload([base('n1', true), base('n2')]);
  assert.deepEqual(payload, [
    { neighborhood_id: 'n1', is_primary: true },
    { neighborhood_id: 'n2', is_primary: false },
  ]);
});

// ---------------------------------------------------------------------------
// Garantias estruturais dos endpoints administrativos (api/[...path].ts)
// ---------------------------------------------------------------------------

const apiSource = readFileSync(fileURLToPath(new URL('../api/[...path].ts', import.meta.url)), 'utf8');

test('endpoints de bairros atendidos exigem autenticação e papel de admin', () => {
  const getBlock = apiSource.match(
    /if \(b === 'neighborhoods' && a && req\.method === 'GET'\) \{[\s\S]*?\n {6}\}/,
  );
  const putBlock = apiSource.match(
    /if \(b === 'neighborhoods' && a && req\.method === 'PUT'\) \{[\s\S]*?\n {6}\}/,
  );
  assert.ok(getBlock, 'bloco GET /businesses/:id/neighborhoods não encontrado');
  assert.ok(putBlock, 'bloco PUT /businesses/:id/neighborhoods não encontrado');
  for (const block of [getBlock![0], putBlock![0]]) {
    assert.match(block, /await requireAuth\(req\)/);
    assert.match(block, /requireRole\(user, \['admin'\]\)/);
  }
});

test('PUT valida os vínculos no servidor antes de gravar', () => {
  assert.match(apiSource, /validateBusinessNeighborhoodAssignments\(received\)/);
  assert.match(apiSource, /if \(!validation\.ok\) return json\(res, 400/);
});

test('endpoints usam a tabela business_neighborhoods via service_role', () => {
  assert.match(apiSource, /from\('business_neighborhoods'\)/);
  // Não há criação automática de bairros: as rotas administrativas de território
  // apenas leem (select) e inserem associações — nunca inserem neighborhoods.
  assert.doesNotMatch(apiSource, /from\('neighborhoods'\)[\s\S]{0,120}?\.insert\(/);
  assert.match(apiSource, /from\('neighborhoods'\)[\s\S]{0,200}?\.in\('id',\s*neighborhoodIds\)/);
});

test('PUT verifica existência e atividade do bairro (não cria territórios)', () => {
  assert.match(apiSource, /Bairro\(s\) inexistente\(s\)/);
  assert.match(apiSource, /Bairro\(s\) inativo\(s\)/);
});

test('PUT substitui o conjunto preservando negócios sem associação (lista vazia limpa)', () => {
  // Exige negócio existente.
  assert.match(apiSource, /from\('businesses'\)[\s\S]{0,120}?\.maybeSingle\(\)/);
  assert.match(apiSource, /Negócio não encontrado/);
  // Remove as associações atuais e só insere quando há bairros.
  assert.match(apiSource, /from\('business_neighborhoods'\)\.delete\(\)\.eq\('business_id', a\)/);
  assert.match(apiSource, /if \(validation\.rows\.length === 0\)[\s\S]{0,80}?success: true, data: \[\]/);
});

// ---------------------------------------------------------------------------
// Garantias estruturais do formulário administrativo (BusinessForm.tsx)
// ---------------------------------------------------------------------------

const formSource = readFileSync(
  fileURLToPath(new URL('../src/pages/admin/BusinessForm.tsx', import.meta.url)),
  'utf8',
);

test('formulário permite selecionar múltiplos bairros marcando cada um (checkbox)', () => {
  assert.match(formSource, /type="checkbox"/);
  assert.match(formSource, /toggleNeighborhood\(n\)/);
});

test('formulário permite escolher o município para localizar os bairros', () => {
  assert.match(formSource, /\/neighborhoods\?municipality=\$\{encodeURIComponent\(municipalityFilter\)\}/);
  assert.match(formSource, /setMunicipalityFilter\(e\.target\.value\)/);
});

test('formulário permite definir o principal e remover bairros', () => {
  assert.match(formSource, /markPrimaryNeighborhood\(entry\.neighborhood_id\)/);
  assert.match(formSource, /removeNeighborhood\(entry\.neighborhood_id\)/);
});

test('formulário persiste os bairros atendidos pela API administrativa', () => {
  assert.match(formSource, /api\.put\(`\/businesses\/\$\{businessId\}\/neighborhoods`/);
  assert.match(formSource, /neighborhoods: toAssignmentPayload\(assignments\)/);
  // Sem associações, permanece o cadastro legado e a lista vazia é enviada.
  assert.match(formSource, /from "\.\.\/\.\.\/lib\/territoryAssignments"/);
});
