// PACOTE 2B — Lógica pura da seleção territorial (frontend).
// Mantida fora dos componentes React para ser reutilizada pelas telas do site
// e do app, evitando duplicação, e para permitir testes automatizados.

export interface TerritorySelection {
  municipality: string;
  neighborhood: string;
}

export const EMPTY_TERRITORY: TerritorySelection = { municipality: "", neighborhood: "" };

// Lê a seleção territorial a partir dos parâmetros de URL. A ausência dos
// parâmetros devolve seleção vazia, preservando o acesso sem território (Req. 9).
export function readTerritorySelection(params: URLSearchParams): TerritorySelection {
  return {
    municipality: (params.get("municipality") || "").trim(),
    neighborhood: (params.get("neighborhood") || "").trim(),
  };
}

// Trocar de município invalida o bairro anteriormente escolhido (Req. 6).
// Manter o mesmo município preserva o bairro selecionado.
export function changeMunicipality(current: TerritorySelection, nextMunicipality: string): TerritorySelection {
  const municipality = (nextMunicipality || "").trim();
  if (municipality === current.municipality) return current;
  return { municipality, neighborhood: "" };
}

// Só inclui território na consulta quando há seleção. Assim, quem acessa sem
// escolher município/bairro continua vendo o catálogo completo (Req. 9).
export function buildTerritoryQuery(selection: TerritorySelection): Record<string, string> {
  const query: Record<string, string> = {};
  if (selection.municipality) query.municipality = selection.municipality;
  if (selection.neighborhood) query.neighborhood = selection.neighborhood;
  return query;
}

export type NeighborhoodStatus = "idle" | "loading" | "ready" | "empty" | "error";

const NEIGHBORHOOD_PLACEHOLDERS: Record<NeighborhoodStatus, string> = {
  idle: "Selecione um município",
  loading: "Carregando bairros...",
  error: "Erro ao carregar bairros",
  empty: "Nenhum bairro disponível",
  ready: "Todos os bairros",
};

// Estado do seletor de bairro derivado da seleção e do resultado da consulta.
// Cobre carregamento, ausência de bairros e erro (Req. 7).
export function resolveNeighborhoodStatus(input: {
  municipality: string;
  loading: boolean;
  hasError: boolean;
  count: number;
}): NeighborhoodStatus {
  if (!input.municipality) return "idle";
  if (input.loading) return "loading";
  if (input.hasError) return "error";
  return input.count === 0 ? "empty" : "ready";
}

export function neighborhoodPlaceholder(status: NeighborhoodStatus): string {
  return NEIGHBORHOOD_PLACEHOLDERS[status];
}

// Serializa a seleção territorial (IDs) para uso nos links internos de
// navegação, preservando município e bairro nas URLs entre as telas do site e
// do aplicativo.
export function buildTerritorySearch(selection: TerritorySelection): string {
  return new URLSearchParams(buildTerritoryQuery(selection)).toString();
}

// ---------------------------------------------------------------------------
// PACOTE 2C — Memorização local da última seleção territorial.
//
// A preferência é gravada apenas com os IDs do município e do bairro (nunca
// pelos nomes), não exige login e é compartilhada entre site e aplicativo por
// estarem na mesma origem. Fica isolada em uma chave própria para não colidir
// com outras preferências locais do produto.
// ---------------------------------------------------------------------------

export const TERRITORY_STORAGE_KEY = "temaki-territory-selection";

export interface TerritoryStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveTerritoryStorage(storage?: TerritoryStorageLike): TerritoryStorageLike | null {
  if (storage) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isPersistableTerritory(value: unknown): value is TerritorySelection {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.municipality === "string" && candidate.municipality.trim().length > 0;
}

// Lê a preferência salva. Devolve null quando ausente, corrompida ou quando o
// armazenamento não está disponível (ambiente sem window).
export function readStoredTerritory(storage?: TerritoryStorageLike): TerritorySelection | null {
  const store = resolveTerritoryStorage(storage);
  if (!store) return null;

  try {
    const raw = store.getItem(TERRITORY_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPersistableTerritory(parsed)) return null;
    return {
      municipality: parsed.municipality.trim(),
      neighborhood: (parsed.neighborhood || "").trim(),
    };
  } catch {
    return null;
  }
}

// Persiste a seleção confirmada (IDs). Sem município não há o que memorizar.
export function writeStoredTerritory(selection: TerritorySelection, storage?: TerritoryStorageLike): void {
  const store = resolveTerritoryStorage(storage);
  if (!store) return;
  const municipality = (selection.municipality || "").trim();
  if (!municipality) return;

  try {
    store.setItem(
      TERRITORY_STORAGE_KEY,
      JSON.stringify({ municipality, neighborhood: (selection.neighborhood || "").trim() }),
    );
  } catch {
    // Falha de armazenamento não deve interromper a navegação.
  }
}

// Remove a preferência (seleção inválida ou limpeza explícita).
export function clearStoredTerritory(storage?: TerritoryStorageLike): void {
  const store = resolveTerritoryStorage(storage);
  if (!store) return;
  try {
    store.removeItem(TERRITORY_STORAGE_KEY);
  } catch {
    // Ignora indisponibilidade do armazenamento.
  }
}

// Define a seleção inicial da tela territorial: os parâmetros de URL têm
// prioridade (retorno via "Trocar de bairro"); na ausência deles, reutiliza a
// preferência memorizada; sem nada, devolve seleção vazia (primeiro acesso).
export function resolveInitialTerritory(params: URLSearchParams, storage?: TerritoryStorageLike): TerritorySelection {
  const fromUrl = readTerritorySelection(params);
  if (fromUrl.municipality || fromUrl.neighborhood) return fromUrl;
  return readStoredTerritory(storage) ?? { ...EMPTY_TERRITORY };
}
