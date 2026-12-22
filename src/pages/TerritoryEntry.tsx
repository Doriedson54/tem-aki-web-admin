import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, MapPin } from "lucide-react";
import { TerritorySelector } from "../components/TerritorySelector";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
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

// PACOTE 2C — Tela inicial territorial. É a porta de entrada do site e do
// aplicativo: reutiliza o TerritorySelector, pré-seleciona a última escolha,
// valida se município/bairro continuam ativos e só entra no bairro quando o
// usuário confirma pelo botão (sem entrar automaticamente).
export function TerritoryEntry({ variant = "site" }: TerritoryEntryProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isApp = variant === "app";
  const directoryPath = isApp ? "/app/lista" : "/directory";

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

  const handleMunicipalityChange = (municipalityId: string) => {
    setSelection((current) => changeMunicipality(current, municipalityId));
    setNotice(null);
  };

  const handleNeighborhoodChange = (neighborhoodId: string) => {
    setSelection((current) => ({ ...current, neighborhood: neighborhoodId }));
    setNotice(null);
  };

  // Exige a escolha do bairro quando o município possui bairros, garantindo que
  // a entrada não misture estabelecimentos de bairros diferentes. Municípios sem
  // bairros cadastrados seguem com entrada direta (não há o que escolher).
  const municipalitySelected = municipality.trim().length > 0;
  const canEnter =
    municipalitySelected && (neighborhood.trim().length > 0 || (neighborhoodsLoaded && neighborhoods.length === 0));

  const handleEnter = () => {
    if (!canEnter) return;
    // Memoriza a escolha confirmada (somente IDs) e abre a página do bairro.
    writeStoredTerritory(selection);
    const query = new URLSearchParams(buildTerritoryQuery(selection)).toString();
    navigate(`${directoryPath}${query ? `?${query}` : ""}`);
  };

  return (
    <div className={isApp ? "min-h-screen bg-[#F6F1EB] pb-space-10" : "min-h-screen bg-surface-page pb-space-16"}>
      <div className="container mx-auto px-space-4 py-space-10 md:py-space-14">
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

          <Card className="mt-space-8 rounded-radius-2xl border-border-subtle bg-surface-card p-space-6 shadow-lg md:p-space-8">
            <div className="grid grid-cols-1 gap-space-6 md:grid-cols-2">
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
