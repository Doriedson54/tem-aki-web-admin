// Pacote 3 — Gestão territorial dos estabelecimentos (validação pura, sem banco).
//
// Regras de public.business_neighborhoods (Migration 11), garantidas aqui antes
// de qualquer escrita com service_role:
//   * um negócio atende várias associações (lista);
//   * sem associações duplicadas (o mesmo bairro duas vezes);
//   * no máximo um bairro principal (is_primary);
//   * quando há associações, exatamente um é o principal;
//   * lista vazia é válida e remove todas as associações (negócio sem território).
//
// Este módulo NÃO cria municípios nem bairros: valida apenas o formato. A
// existência/atividade dos bairros é verificada no banco (service_role) pelo
// endpoint, respeitando a estrutura município -> bairros.

export interface BusinessNeighborhoodAssignment {
  neighborhood_id: string;
  is_primary: boolean;
}

export type AssignmentValidation =
  | { ok: true; rows: BusinessNeighborhoodAssignment[] }
  | { ok: false; message: string };

function normalizeFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    return v === 'true' || v === '1' || v === 'yes' || v === 'sim';
  }
  return false;
}

// Valida e normaliza a lista de bairros atendidos recebida do cliente.
export function validateBusinessNeighborhoodAssignments(input: unknown): AssignmentValidation {
  if (!Array.isArray(input)) {
    return { ok: false, message: 'Envie "neighborhoods" como uma lista de bairros.' };
  }

  const seen = new Set<string>();
  const rows: BusinessNeighborhoodAssignment[] = [];

  for (const item of input) {
    const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : null;
    const rawId = record ? record.neighborhood_id ?? record.neighborhoodId ?? record.id : null;
    const neighborhoodId = typeof rawId === 'string' ? rawId.trim() : '';
    if (!neighborhoodId) {
      return { ok: false, message: 'Cada bairro precisa de um "neighborhood_id" válido.' };
    }
    if (seen.has(neighborhoodId)) {
      return { ok: false, message: `Bairro duplicado: ${neighborhoodId}.` };
    }
    seen.add(neighborhoodId);
    rows.push({
      neighborhood_id: neighborhoodId,
      is_primary: normalizeFlag(record?.is_primary ?? record?.isPrimary),
    });
  }

  const primaries = rows.filter((row) => row.is_primary);
  if (primaries.length > 1) {
    return { ok: false, message: 'Apenas um bairro principal é permitido por estabelecimento.' };
  }

  // Havendo associações, exatamente um bairro é o principal: se nenhum foi
  // marcado, o primeiro assume (identificação determinística).
  if (rows.length > 0 && primaries.length === 0) {
    rows[0].is_primary = true;
  }

  return { ok: true, rows };
}
