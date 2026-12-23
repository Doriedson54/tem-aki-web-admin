import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { MapPin, MapPinned } from "lucide-react";
import { TerritorySelector } from "../components/TerritorySelector";
import { MapComponent, type MapMarker } from "../components/MapComponent";
import { appLogo } from "../config/branding";
import backTAnBOuro from "../assets/Back_TAnB_Ouro1.jpg";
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

// PACOTE 10 — Zoom do mapa territorial. Valor fixo e conservador, apenas para
// enquadrar o centro disponível; não representa posições exatas dos bairros.
const TERRITORY_MAP_ZOOM = 13;

type CenterLike = { center_lat?: number | null; center_lng?: number | null };

// Extrai um par [lat, lng] somente quando as DUAS coordenadas são números
// finitos. Nunca inventa posições: sem coordenada confiável, o bairro/município
// aparece apenas nos campos, nunca como ponto no mapa.
function resolveCoordinates(entry: CenterLike | null | undefined): [number, number] | null {
  if (!entry) return null;
  const { center_lat: lat, center_lng: lng } = entry;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [lat, lng];
}

// PACOTE 10 — Botão "ACESSAR MEU BAIRRO". Usa apenas os tons oficiais do projeto
// (marrom #3B2A20 e dourado escuro #A85A1C/#8E4A14, de design-tokens.css) para
// criar profundidade discreta com gradiente e sombra, preservando o contraste.
const ACCESS_BUTTON_STYLE: CSSProperties = {
  backgroundImage: "linear-gradient(180deg, #A85A1C 0%, #8E4A14 55%, #74390B 100%)",
  boxShadow: "0 8px 18px rgba(59, 42, 32, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.28)",
};

// PACOTE 10 — Tela de Abertura territorial (site e aplicativo). Primeira
// experiência visual: logomarca oficial, chamada, mapa interativo e seleção de
// município/bairro que abrem a página inicial do bairro. Reutiliza o
// TerritorySelector e o MapComponent já existentes; não duplica fluxos.
export function TerritoryEntry({ variant = "site" }: TerritoryEntryProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isApp = variant === "app";
  // O botão de acesso abre a página inicial visual do bairro (não a busca
  // inteligente, que segue acessível pela navegação normal).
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

  // Apenas entradas com coordenadas confiáveis viram pontos no mapa.
  const municipalitiesWithCoordinates = useMemo(
    () => municipalities.filter((item) => resolveCoordinates(item) !== null),
    [municipalities],
  );
  const neighborhoodsWithCoordinates = useMemo(
    () => neighborhoods.filter((item) => resolveCoordinates(item) !== null),
    [neighborhoods],
  );

  // Marcadores: prioriza os bairros do município escolhido e, na ausência deles,
  // mostra os municípios com coordenadas. Clicar seleciona a localidade.
  const mapMarkers = useMemo<MapMarker[]>(() => {
    if (neighborhoodsWithCoordinates.length > 0) {
      return neighborhoodsWithCoordinates.map((item) => ({
        id: item.id,
        position: resolveCoordinates(item) as [number, number],
        title: item.name,
        onClick: () => handleNeighborhoodChange(item.id),
      }));
    }
    return municipalitiesWithCoordinates.map((item) => ({
      id: item.id,
      position: resolveCoordinates(item) as [number, number],
      title: item.name,
      onClick: () => handleMunicipalityChange(item.id),
    }));
  }, [neighborhoodsWithCoordinates, municipalitiesWithCoordinates, handleNeighborhoodChange, handleMunicipalityChange]);

  // Centro do mapa: bairro selecionado > centro do município > primeiro ponto
  // confiável. Sem nenhuma coordenada confiável, o mapa não é exibido.
  const mapCenter = useMemo<[number, number] | null>(() => {
    return (
      resolveCoordinates(selectedNeighborhood) ??
      resolveCoordinates(selectedMunicipality) ??
      resolveCoordinates(neighborhoodsWithCoordinates[0]) ??
      resolveCoordinates(municipalitiesWithCoordinates[0])
    );
  }, [selectedNeighborhood, selectedMunicipality, neighborhoodsWithCoordinates, municipalitiesWithCoordinates]);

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

  return (
    <div className="relative flex min-h-[100dvh] flex-col text-text-primary">
      {/* Camada 1 — imagem oficial de fundo (Back_TAnB_Ouro1), clareada e
          suavizada para ficar visível como fundo sem competir com o conteúdo. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center"
        style={{
          backgroundImage: `url(${backTAnBOuro})`,
          filter: "brightness(1.12) contrast(0.92) saturate(0.92)",
        }}
      />
      {/* Camada 2 — véu oficial bem leve (creme/dourado claro) apenas para
          reforçar o contraste dos textos sobre a imagem, que segue visível. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          backgroundImage:
            "linear-gradient(180deg, rgba(255, 247, 240, 0.40) 0%, rgba(255, 241, 231, 0.44) 45%, rgba(242, 232, 224, 0.58) 100%)",
        }}
      />

      <main className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col px-space-4 pb-space-6 pt-space-6 md:pt-space-10">
        {/* A. Cabeçalho institucional */}
        <header className="flex flex-col items-center text-center">
          <img
            src={appLogo}
            alt="Tem Aki no Bairro"
            className="h-auto w-[220px] max-w-[70vw] object-contain md:w-[260px]"
          />
          <h1 className="mt-space-4 text-text-xl font-extrabold leading-snug text-[#3B2A20] md:text-text-2xl">
            Tenha os negócios do seu bairro na sua mão.
          </h1>
          <p className="mt-space-2 text-text-sm text-text-secondary md:text-text-base">
            Encontre comércios, serviços, profissionais e instituições locais.
          </p>
        </header>

        {/* Divisória dourada oficial */}
        <div className="mt-space-5 h-[3px] w-full rounded-radius-full bg-[#A85A1C]" aria-hidden="true" />

        {/* B. Mapa interativo */}
        <section className="mt-space-5">
          <h2 className="flex items-center gap-space-2 text-text-lg font-extrabold text-[#3B2A20]">
            <MapPin className="h-5 w-5 shrink-0 text-[#A85A1C]" />
            Encontre seu bairro no mapa
          </h2>
          {mapCenter ? (
            <div className="mt-space-3 overflow-hidden rounded-radius-2xl border-2 border-[#A85A1C]">
              <MapComponent
                center={mapCenter}
                zoom={TERRITORY_MAP_ZOOM}
                markers={mapMarkers}
                className="h-[240px] w-full md:h-[300px]"
                hideProviderNotice
              />
            </div>
          ) : (
            <p className="mt-space-3 rounded-radius-xl border border-border-subtle bg-surface-subtle px-space-4 py-space-3 text-text-sm text-text-muted">
              O mapa aparecerá quando houver localidades com coordenadas disponíveis.
            </p>
          )}
        </section>

        {/* C. Seleção territorial */}
        <section className="mt-space-6">
          <h2 className="flex items-center gap-space-2 text-text-lg font-extrabold text-[#3B2A20]">
            <MapPinned className="h-5 w-5 shrink-0 text-[#A85A1C]" />
            Escolha onde deseja acessar
          </h2>
          <div className="mt-space-3 flex flex-col gap-space-2">
            <TerritorySelector
              variant={variant}
              fieldClassName="w-full"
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
            <div className="mt-space-3 rounded-radius-xl border border-amber-300 bg-amber-50 px-space-4 py-space-3 text-text-sm text-amber-900">
              {notice}
            </div>
          )}
        </section>

        {/* D. Botão principal — abre a página inicial do bairro */}
        <button
          type="button"
          onClick={handleEnter}
          disabled={!canEnter}
          style={canEnter ? ACCESS_BUTTON_STYLE : undefined}
          className={
            "mt-space-6 inline-flex h-14 w-full items-center justify-center gap-space-2 rounded-radius-full text-text-lg font-extrabold uppercase tracking-wide text-white transition-[transform,filter] duration-150 " +
            (canEnter
              ? "hover:brightness-[1.04] active:translate-y-[1px]"
              : "cursor-not-allowed bg-[#3B2A20]/40 opacity-70")
          }
        >
          <MapPin className="h-6 w-6" />
          ACESSAR MEU BAIRRO
        </button>
      </main>

      {/* Onda decorativa inferior — identidade da marca (marrom + dourado) */}
      <svg
        viewBox="0 0 1440 64"
        preserveAspectRatio="none"
        className="relative z-10 block h-16 w-full"
        aria-hidden="true"
        focusable="false"
      >
        <path fill="#A85A1C" d="M0,30 C240,62 480,6 720,24 C960,42 1200,10 1440,32 L1440,64 L0,64 Z" />
        <path fill="#3B2A20" d="M0,46 C240,74 480,22 720,40 C960,58 1200,28 1440,48 L1440,64 L0,64 Z" />
      </svg>
    </div>
  );
}
