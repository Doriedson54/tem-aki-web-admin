// Pacote 3 — Auxiliares puros de UI para os "bairros atendidos" de um
// estabelecimento. Espelham, no cliente, as invariantes garantidas no servidor
// (server/businessTerritory.ts): sem duplicidade e no máximo um bairro principal.
//
// O território é sempre opcional: uma lista vazia significa "sem associação
// territorial" e preserva o cadastro legado do negócio.

export interface TerritoryAssignment {
  neighborhood_id: string;
  name: string;
  municipality_name?: string;
  is_primary: boolean;
}

// Garante as invariantes: sem itens => lista vazia; com itens => exatamente um
// principal (se nenhum estiver marcado, o primeiro assume).
export function ensureSinglePrimary(list: TerritoryAssignment[]): TerritoryAssignment[] {
  if (list.length === 0) return [];
  const primaryIndex = list.findIndex((item) => item.is_primary);
  const resolvedIndex = primaryIndex >= 0 ? primaryIndex : 0;
  return list.map((item, index) => ({ ...item, is_primary: index === resolvedIndex }));
}

// Adiciona um bairro. Se o bairro já estiver na lista, a lista é mantida tal
// como está (impede associações duplicadas).
export function addTerritoryAssignment(
  list: TerritoryAssignment[],
  item: { neighborhood_id: string; name: string; municipality_name?: string; is_primary?: boolean },
): TerritoryAssignment[] {
  if (list.some((entry) => entry.neighborhood_id === item.neighborhood_id)) return list;
  const next = [...list, { ...item, is_primary: Boolean(item.is_primary) }];
  return ensureSinglePrimary(next);
}

// Remove um bairro. Se o principal for removido, o primeiro remanescente assume.
export function removeTerritoryAssignment(
  list: TerritoryAssignment[],
  neighborhoodId: string,
): TerritoryAssignment[] {
  return ensureSinglePrimary(list.filter((entry) => entry.neighborhood_id !== neighborhoodId));
}

// Define o bairro principal (exatamente um na lista).
export function setPrimaryAssignment(
  list: TerritoryAssignment[],
  neighborhoodId: string,
): TerritoryAssignment[] {
  return ensureSinglePrimary(list.map((entry) => ({ ...entry, is_primary: entry.neighborhood_id === neighborhoodId })));
}

// Converte para o payload aceito por PUT /businesses/:id/neighborhoods.
export function toAssignmentPayload(
  list: TerritoryAssignment[],
): Array<{ neighborhood_id: string; is_primary: boolean }> {
  return list.map((entry) => ({ neighborhood_id: entry.neighborhood_id, is_primary: entry.is_primary }));
}
