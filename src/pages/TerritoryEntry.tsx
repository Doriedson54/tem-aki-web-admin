import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, MapPin, Navigation } from "lucide-react";
import { TerritorySelector } from "../components/TerritorySelector";
import { MapComponent, type MapMarker } from "../components/MapComponent";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { cn } from "../lib/utils";
import type { Municipality, Neighborhood } from "../types";
import {
  buildTerritoryQuery,
  changeMunicipality,
  clearStoredTerritory,
  resolveInitialTerritory,
  writeStoredTerritory,
  type TerritorySelection,
} from "../lib/territorySelection";

export interface TerritoryEntryProps {
  variant?: "site" | "app";
}

// PACOTE 9 — Zoom do mapa territorial. Valor fixo e conservador, apenas para
// enquadrar o centro disponível; não representa posições exatas dos bairros.
const TERRITORY_MAP_ZOOM = 13;

type CenterLike = { center_lat?: number | null; center_lng?: number | null };

// Extrai um par [lat, lng] somente quando as DUAS coordenadas são números
// finitos. Nunca inventa posições: sem coordenada confiável, o bairro aparece
// apenas na lista, nunca como ponto no mapa.
function resolveCoordinates(entry: CenterLike | null | undefined): [number, number] | null {
  if (!entry) return null;
  const { center_lat: lat, center_lng: lng } = entry;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [lat, lng];
}

// PACOTE 9 — Porta de entrada territorial do site e do aplicativo. Reutiliza o
// TerritorySelector (município + bairro), acrescenta um mapa interativo e uma
// lista visual de bairros (seleção pelo mapa e pela lista), pré-seleciona a
// última escolha, valida se município/bairro continuam ativos e só entra no
// bairro — na página inicial visual — após a confirmação pelo botão.
export function TerritoryEntry({ variant = "site" }: TerritoryEntryProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isApp = variant === "app";
  // PACOTE 9 — O botão "Entrar no Bairro" abre a página inicial visual do
  // bairro (não mais a busca inteligente, que segue acessível pela navegação).
  const homePath = isApp ? "/app/inicio" : "/inicio";

  const [selection, setSelection] = useState<TerritorySelection>(() => resolveInitialTerritory(searchParams));
  const { municipality, neighborhood } = selection;

  const [municipalities, setMunicipalities] = useState<Municipality[]>([]);
  const [municipalitiesLoaded, setMunicipalitiesLoaded] = useState(false);
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [neighborhoodsLoaded, setNeighborhoodsLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Ao trocar de município, a lista anterior de bairros deixa de ser válida.
  useEffect(() => {
    setNeighborhoodsLoaded(false);
  }, [municipality]);

  // A preferência só é considerada válida se o município continuar ativo.
  useEffect(() => {
    if (!municipalitiesLoaded || !municipality) return;
    if (municipalities.some((item) => item.id === municipality)) return;
    setSelection({ municipality: "", neighborhood: "" });
    clearStoredTerritory();
    setNotice("O município selecionado não está mais disponível. Escolha novamente.");
  }, [municipalitiesLoaded, municipalities, municipality]);

  // O bairro precisa existir na lista do município salvo (pertencimento).
  useEffect(() => {
    if (!neighborhoodsLoaded || !municipality || !neighborhood) return;
    if (neighborhoods.some((item) => item.id === neighborhood)) return;
    setSelection({ municipality: "", neighborhood: "" });
    clearStoredTerritory();
    setNotice("O bairro selecionado não está mais disponível. Escolha novamente.");
  }, [neighborhoodsLoaded, neighborhoods, neighborhood, municipality]);

  const handleMunicipalityChange = useCallback((municipalityId: string) => {
    setSelection((current) => changeMunicipality(current, municipalityId));
    setNotice(null);
  }, []);

  const handleNeighborhoodChange = useCallback((neighborhoodId: string) => {
    setSelection((current) => ({ ...current, neighborhood: neighborhoodId }));
    setNotice(null);
  }, []);

  const selectedMunicipality = municipalities.find((item) => item.id === municipality) ?? null;
  const selectedNeighborhood = neighborhoods.find((item) => item.id === neighborhood) ?? null;

  // Apenas bairros com coordenadas confiáveis viram pontos no mapa.
  const neighborhoodsWithCoordinates = useMemo(
    () => neighborhoods.filter((item) => resolveCoordinates(item) !== null),
    [neighborhoods],
  );

  // Centro do mapa: bairro selecionado > centro do município > primeiro bairro
  // com coordenada. Sem nenhuma coordenada confiável, o mapa não é exibido.
  const mapCenter = useMemo<[number, number] | null>(() => {
    const fromNeighborhood = resolveCoordinates(selectedNeighborhood);
    if (fromNeighborhood) return fromNeighborhood;
    const fromMunicipality = resolveCoordinates(selectedMunicipality);
    if (fromMunicipality) return fromMunicipality;
    return resolveCoordinates(neighborhoodsWithCoordinates[0]);
  }, [selectedNeighborhood, selectedMunicipality, neighborhoodsWithCoordinates]);

  // Marcadores permitem selecionar o bairro diretamente pelo mapa.
  const mapMarkers = useMemo<MapMarker[]>(
    () =>
      neighborhoodsWithCoordinates.map((item) => ({
        id: item.id,
        position: resolveCoordinates(item) as [number, number],
        title: item.name,
        onClick: () => handleNeighborhoodChange(item.id),
      })),
    [neighborhoodsWithCoordinates, handleNeighborhoodChange],
  );

  // Exige a escolha do bairro quando o município possui bairros, garantindo que
  // a entrada não misture estabelecimentos de bairros diferentes. Municípios sem
  // bairros cadastrados seguem com entrada direta (não há o que escolher).
  const municipalitySelected = municipality.trim().length > 0;
  const canEnter =
    municipalitySelected && (neighborhood.trim().length > 0 || (neighborhoodsLoaded && neighborhoods.length === 0));

  const handleEnter = () => {
    if (!canEnter) return;
    // Memoriza a escolha confirmada (somente IDs) e abre a página inicial do bairro.
    writeStoredTerritory(selection);
    const query = new URLSearchParams(buildTerritoryQuery(selection)).toString();
    navigate(`${homePath}${query ? `?${query}` : ""}`);
  };

  const municipalityLabel = selectedMunicipality
    ? selectedMunicipality.state
      ? `${selectedMunicipality.name} - ${selectedMunicipality.state}`
      : selectedMunicipality.name
    : "Nenhum município selecionado";
  const neighborhoodLabel = selectedNeighborhood ? selectedNeighborhood.name : "Nenhum bairro selecionado";

  return (
    <div className={isApp ? "min-h-screen bg-[#F6F1EB] pb-space-10" : "min-h-screen bg-surface-page pb-space-16"}>
      <div className="container mx-auto px-space-4 py-space-8 md:py-space-14">
        <div className="mx-auto max-w-2xl">
          <div className="text-center">
            <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full bg-action-primary/10 text-action-primary">
              <MapPin className="h-7 w-7" />
            </div>
            <h1 className="mt-space-4 text-text-3xl font-bold tracking-tight text-text-primary md:text-text-4xl">
              Escolha seu bairro
            </h1>
            <p className="mt-space-2 text-text-secondary">
              Selecione o município e o bairro para entrar no Tem Aki no Bairro.
            </p>
          </div>

          <Card className="mt-space-6 rounded-radius-2xl border-border-subtle bg-surface-card p-space-5 shadow-lg md:p-space-8">
            {/* Resumo da seleção atual */}
            <div className="grid grid-cols-1 gap-space-3 rounded-radius-xl border border-border-subtle bg-surface-subtle p-space-4 sm:grid-cols-2">
              <div>
                <div className="text-text-xs font-bold uppercase tracking-widest text-text-primary/70">Município</div>
                <div className="mt-space-1 text-text-base font-semibold text-text-primary">{municipalityLabel}</div>
              </div>
              <div>
                <div className="text-text-xs font-bold uppercase tracking-widest text-text-primary/70">Bairro</div>
                <div className="mt-space-1 text-text-base font-semibold text-text-primary">{neighborhoodLabel}</div>
              </div>
            </div>

            <div className="mt-space-5 grid grid-cols-1 gap-space-5 md:grid-cols-2">
              <TerritorySelector
                variant={variant}
                fieldClassName=""
                municipality={municipality}
                neighborhood={neighborhood}
                onMunicipalityChange={handleMunicipalityChange}
                onNeighborhoodChange={handleNeighborhoodChange}
                onMunicipalitiesLoaded={(items) => {
                  setMunicipalities(items);
                  setMunicipalitiesLoaded(true);
                }}
                onNeighborhoodsLoaded={(items) => {
                  setNeighborhoods(items);
                  setNeighborhoodsLoaded(true);
                }}
              />
            </div>

            {notice && (
              <div className="mt-space-5 rounded-radius-xl border border-amber-300 bg-amber-50 px-space-4 py-space-3 text-text-sm text-amber-900">
                {notice}
              </div>
            )}

            {/* Mapa interativo — exibido apenas quando há coordenada confiável */}
            {mapCenter && (
              <div className="mt-space-6">
                <div className="mb-space-2 flex items-center gap-space-2 text-text-sm font-bold text-text-primary">
                  <Navigation className="h-4 w-4 text-action-primary" />
                  Localização no mapa
                </div>
                <MapComponent
                  center={mapCenter}
                  zoom={TERRITORY_MAP_ZOOM}
                  markers={mapMarkers}
                  className="h-[220px] w-full md:h-[300px]"
                  hideProviderNotice
                />
                <p className="mt-space-2 text-text-xs text-text-muted">
                  Toque em um ponto para selecionar o bairro correspondente no mapa.
                </p>
              </div>
            )}

            {/* Lista visual de bairros — seleção pela lista */}
            {neighborhoods.length > 0 && (
              <div className="mt-space-6">
                <div className="mb-space-3 text-text-sm font-bold text-text-primary">Bairros disponíveis</div>
                <div className="grid grid-cols-1 gap-space-3 sm:grid-cols-2">
                  {neighborhoods.map((item) => {
                    const isSelected = item.id === neighborhood;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNeighborhoodChange(item.id)}
                        aria-pressed={isSelected}
                        className={cn(
                          "flex items-center justify-between gap-space-3 rounded-radius-xl border px-space-4 py-space-3 text-left transition-colors",
                          isSelected
                            ? "border-action-primary bg-action-primary/10"
                            : "border-border-subtle bg-surface-card hover:bg-surface-subtle",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-space-2">
                          <MapPin
                            className={cn("h-4 w-4 shrink-0", isSelected ? "text-action-primary" : "text-text-muted")}
                          />
                          <span className="truncate font-semibold text-text-primary">{item.name}</span>
                        </span>
                        {isSelected && <Check className="h-5 w-5 shrink-0 text-action-primary" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-space-2 text-text-xs text-text-muted">
                  {selectedNeighborhood
                    ? "Bairro destacado acima. Toque em outro cartão para trocar."
                    : "Toque em um bairro para selecioná-lo."}
                </p>
              </div>
            )}

            <Button
              onClick={handleEnter}
              disabled={!canEnter}
              className="mt-space-6 h-12 w-full gap-space-2 text-text-base font-bold tracking-wide"
            >
              ENTRAR NO BAIRRO
              <ArrowRight className="h-5 w-5" />
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
