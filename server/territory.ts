// Território multibairro — lógica pura e testável (sem banco).
//
// A Migration 11 criou public.municipalities, public.neighborhoods e
// public.business_neighborhoods (associação N:N negócio <-> bairro). Este módulo
// resolve os parâmetros de consulta (?municipality / ?neighborhood) e filtra
// estabelecimentos considerando TODAS as associações territoriais de um negócio.
//
// Compatibilidade temporária (sem backfill): os negócios existentes ainda NÃO
// possuem associação em business_neighborhoods. Quando um negócio NÃO tem
// nenhuma associação, mantém-se o filtro legado pelo texto (campos
// businesses.neighborhood / businesses.city). Quando existe associação
// territorial, ela PREVALECE sobre o texto legado. Nenhum texto existente é
// alterado nem normalizado no banco — a normalização ocorre apenas em memória.
//
// Segurança territorial (R1-R3): a resolução prioriza ID exato, slug exato e
// nome exato; correspondência parcial só é aceita quando existe EXATAMENTE um
// resultado (mais de um => ambiguidade => HTTP 400). Quando município e bairro
// são informados juntos, o bairro precisa pertencer ao município (senão HTTP
// 400). Nunca se faz fallback textual global em combinação territorial inválida.
// O fallback legado usa o NOME real do território resolvido, nunca UUID/slug.

export type TerritoryMode = 'none' | 'legacy' | 'territory';

export interface MunicipalityRow {
  id: string;
  name: string;
  state: string;
  slug: string;
  status?: string | null;
  center_lat?: number | null;
  center_lng?: number | null;
}

export interface NeighborhoodRow {
  id: string;
  municipality_id: string;
  name: string;
  slug: string;
  status?: string | null;
  center_lat?: number | null;
  center_lng?: number | null;
}

export interface BusinessNeighborhoodRow {
  business_id: string;
  neighborhood_id: string;
  is_primary?: boolean | null;
}

export interface TerritoryQueryPlan {
  mode: TerritoryMode;
  targetNeighborhoodIds: string[];
  legacyFields: string[];
  legacyText: string | null;
  // Preenchido quando a combinação territorial é ambígua ou inválida (HTTP 400).
  error: { status: number; message: string } | null;
}

export type TerritoryMatch<T> = {
  kind: 'ok' | 'none' | 'ambiguous';
  rows: T[];
};

const LEGACY_NEIGHBORHOOD_FIELD = 'neighborhood';
const LEGACY_CITY_FIELD = 'city';
const DEFAULT_LEGACY_FIELDS = [LEGACY_NEIGHBORHOOD_FIELD];
// Casamento parcial (substring) só a partir de 2 caracteres, para não casar
// qualquer território com uma consulta de 1 letra.
const MIN_PARTIAL_LENGTH = 2;
// Menor comprimento aceito para casamento legado por inclusão textual.
const MIN_LEGACY_MATCH_LENGTH = 3;

// Normaliza texto territorial para comparação: remove acentos/cedilha, aplica
// caixa baixa e reduz qualquer separador a hífen (ex.: "Nova Terra" ->
// "nova-terra"). Não altera nenhum dado persistido.
export function normalizeTerritoryText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isActiveTerritory(row: { status?: string | null }): boolean {
  const status = typeof row.status === 'string' ? row.status.trim().toLowerCase() : '';
  // Ausência de status (select sem a coluna) é tratada como ativo — o banco já
  // filtra por status='active' nas consultas territoriais.
  return status === '' || status === 'active';
}

type TerritoryRow = { id: string; name: string; slug: string; status?: string | null };

// Resolve um parâmetro territorial de forma determinística:
//   1. ID exato;
//   2. slug exato ou nome exato (normalizado);
//   3. correspondência parcial, SOMENTE quando resulta em exatamente 1 registro.
// Mais de um registro em qualquer etapa => ambiguidade (kind='ambiguous').
function matchTerritoryRows<T extends TerritoryRow>(rows: T[], param: string | null | undefined): TerritoryMatch<T> {
  if (typeof param !== 'string') return { kind: 'none', rows: [] };
  const raw = param.trim();
  if (!raw) return { kind: 'none', rows: [] };

  const active = (Array.isArray(rows) ? rows : []).filter(isActiveTerritory);
  const key = normalizeTerritoryText(raw);
  if (!key) return { kind: 'none', rows: [] };

  const byId = active.filter((row) => row.id === raw);
  if (byId.length > 0) return finalize(byId);

  const exact = active.filter((row) => normalizeTerritoryText(row.slug) === key || normalizeTerritoryText(row.name) === key);
  if (exact.length > 0) return finalize(exact);

  if (key.length < MIN_PARTIAL_LENGTH) return { kind: 'none', rows: [] };
  const partial = active.filter(
    (row) => normalizeTerritoryText(row.slug).includes(key) || normalizeTerritoryText(row.name).includes(key),
  );
  return finalize(partial);
}

function finalize<T>(rows: T[]): TerritoryMatch<T> {
  if (rows.length === 0) return { kind: 'none', rows: [] };
  if (rows.length === 1) return { kind: 'ok', rows };
  return { kind: 'ambiguous', rows };
}

// Municípios ativos que casam com o parâmetro (id/slug/nome exatos; parcial só
// quando há exatamente um resultado).
export function matchMunicipalities(rows: MunicipalityRow[], param: string | null | undefined): TerritoryMatch<MunicipalityRow> {
  return matchTerritoryRows(rows, param);
}

// Bairros ativos que casam com o parâmetro; opcionalmente restritos a um município.
export function matchNeighborhoods(
  rows: NeighborhoodRow[],
  param: string | null | undefined,
  municipalityId?: string | null,
): TerritoryMatch<NeighborhoodRow> {
  const pool = municipalityId ? (Array.isArray(rows) ? rows : []).filter((row) => row.municipality_id === municipalityId) : rows;
  return matchTerritoryRows(pool, param);
}

function planNone(): TerritoryQueryPlan {
  return { mode: 'none', targetNeighborhoodIds: [], legacyFields: [], legacyText: null, error: null };
}

function planLegacy(fields: string[], text: string): TerritoryQueryPlan {
  return { mode: 'legacy', targetNeighborhoodIds: [], legacyFields: fields, legacyText: text, error: null };
}

function planTerritory(ids: string[], fields: string[], text: string): TerritoryQueryPlan {
  return { mode: 'territory', targetNeighborhoodIds: [...new Set(ids)], legacyFields: fields, legacyText: text, error: null };
}

function planError(message: string): TerritoryQueryPlan {
  return { mode: 'none', targetNeighborhoodIds: [], legacyFields: [], legacyText: null, error: { status: 400, message } };
}

// Decide como a consulta de estabelecimentos será filtrada:
//   none      -> sem parâmetros territoriais (nenhum filtro territorial/legado);
//   legacy    -> parâmetro isolado não resolvido: mantém o filtro textual atual;
//   territory -> parâmetro resolvido: filtra pelas associações territoriais,
//                aplicando o texto legado (nome real) só a negócios SEM associação;
//   error     -> combinação ambígua/inválida (HTTP 400).
export function planTerritoryQuery(input: {
  municipalityParam?: string | null;
  neighborhoodParam?: string | null;
  municipalities: MunicipalityRow[];
  neighborhoods: NeighborhoodRow[];
}): TerritoryQueryPlan {
  const municipalityParam = typeof input.municipalityParam === 'string' ? input.municipalityParam.trim() : '';
  const neighborhoodParam = typeof input.neighborhoodParam === 'string' ? input.neighborhoodParam.trim() : '';
  const hasMunicipality = municipalityParam.length > 0;
  const hasNeighborhood = neighborhoodParam.length > 0;

  if (!hasMunicipality && !hasNeighborhood) return planNone();

  const municipalities = Array.isArray(input.municipalities) ? input.municipalities : [];
  const neighborhoods = Array.isArray(input.neighborhoods) ? input.neighborhoods : [];

  const municipalityMatch = hasMunicipality ? matchMunicipalities(municipalities, municipalityParam) : { kind: 'none' as const, rows: [] as MunicipalityRow[] };
  if (municipalityMatch.kind === 'ambiguous') {
    return planError(`Município "${municipalityParam}" é ambíguo (${municipalityMatch.rows.length} correspondências). Informe o slug ou o ID.`);
  }

  // Município informado mas inexistente/inativo.
  if (hasMunicipality && municipalityMatch.kind === 'none') {
    if (hasNeighborhood) {
      return planError(`Combinação territorial inválida: município "${municipalityParam}" não encontrado.`);
    }
    // Isolado e não resolvido: preserva o filtro legado por cidade.
    return planLegacy([LEGACY_CITY_FIELD], municipalityParam);
  }

  const municipality = municipalityMatch.kind === 'ok' ? municipalityMatch.rows[0] : null;

  if (hasNeighborhood) {
    const pool = municipality ? neighborhoods.filter((n) => n.municipality_id === municipality.id) : neighborhoods;
    const neighborhoodMatch = matchNeighborhoods(pool, neighborhoodParam);

    if (neighborhoodMatch.kind === 'ambiguous') {
      return planError(`Bairro "${neighborhoodParam}" é ambíguo (${neighborhoodMatch.rows.length} correspondências). Informe o slug ou o ID.`);
    }

    if (neighborhoodMatch.kind === 'none') {
      if (municipality) {
        // Bairro não pertence ao município informado (ou não existe): inválido.
        return planError(`Combinação territorial inválida: bairro "${neighborhoodParam}" não pertence ao município "${municipality.name}".`);
      }
      // Bairro isolado e não resolvido: preserva o filtro legado por bairro.
      return planLegacy(DEFAULT_LEGACY_FIELDS, neighborhoodParam);
    }

    const neighborhood = neighborhoodMatch.rows[0];
    return planTerritory([neighborhood.id], DEFAULT_LEGACY_FIELDS, neighborhood.name);
  }

  // Somente município, resolvido: alvo são todos os bairros ativos do município;
  // o texto legado usa o NOME real do município (campo city).
  const activeNeighborhoods = neighborhoods.filter((n) => n.municipality_id === municipality!.id && isActiveTerritory(n));
  return planTerritory(activeNeighborhoods.map((n) => n.id), [LEGACY_CITY_FIELD], municipality!.name);
}

// Compara um texto de negócio com o nome resolvido do território: casa quando um
// é substring do outro (ex.: "Nova Terra" <-> "Residencial Nova Terra"). A
// inclusão exige comprimento mínimo para evitar ruído.
function legacyTextMatches(value: unknown, resolvedNameKey: string): boolean {
  const folded = normalizeTerritoryText(value);
  if (!folded || !resolvedNameKey) return false;
  const shorter = folded.length <= resolvedNameKey.length ? folded : resolvedNameKey;
  const longer = folded.length <= resolvedNameKey.length ? resolvedNameKey : folded;
  if (shorter === longer) return true;
  if (shorter.length < MIN_LEGACY_MATCH_LENGTH) return false;
  return longer.includes(shorter);
}

// Filtra os estabelecimentos segundo as associações territoriais:
//   * negócio COM associação -> mantido se alguma associação aponta para um
//     bairro-alvo (prevalece sobre qualquer texto legado);
//   * negócio SEM associação -> mantém o comportamento legado, casando o nome
//     real do território resolvido contra os campos legados (neighborhood/city).
export function filterBusinessesByTerritory<T extends Record<string, unknown>>(input: {
  businesses: T[];
  associations: BusinessNeighborhoodRow[];
  plan: TerritoryQueryPlan;
}): T[] {
  const { businesses, associations, plan } = input;
  if (!plan || plan.mode !== 'territory') return Array.isArray(businesses) ? businesses : [];

  const targets = new Set(plan.targetNeighborhoodIds);
  const associationsByBusiness = new Map<string, Set<string>>();
  for (const row of Array.isArray(associations) ? associations : []) {
    const businessId = typeof row?.business_id === 'string' ? row.business_id : '';
    const neighborhoodId = typeof row?.neighborhood_id === 'string' ? row.neighborhood_id : '';
    if (!businessId || !neighborhoodId) continue;
    let set = associationsByBusiness.get(businessId);
    if (!set) {
      set = new Set();
      associationsByBusiness.set(businessId, set);
    }
    set.add(neighborhoodId);
  }

  const legacyNameKey = plan.legacyText ? normalizeTerritoryText(plan.legacyText) : '';
  const legacyFields = plan.legacyFields.length > 0 ? plan.legacyFields : DEFAULT_LEGACY_FIELDS;
  const list = Array.isArray(businesses) ? businesses : [];

  return list.filter((business) => {
    const businessId = typeof business?.id === 'string' ? business.id : '';
    const linked = businessId ? associationsByBusiness.get(businessId) : undefined;

    // Possui associação territorial: ela prevalece sobre o texto legado.
    if (linked && linked.size > 0) {
      for (const neighborhoodId of linked) {
        if (targets.has(neighborhoodId)) return true;
      }
      return false;
    }

    // Sem nenhuma associação: mantém o filtro legado pelo nome real do território.
    if (!legacyNameKey) return false;
    return legacyFields.some((field) => legacyTextMatches(business?.[field], legacyNameKey));
  });
}
