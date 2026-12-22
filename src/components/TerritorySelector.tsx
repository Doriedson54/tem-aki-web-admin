import { useEffect, useRef, useState } from "react";
import { Building2, ChevronRight, MapPin } from "lucide-react";
import api from "../services/api";
import type { ApiResponse, Municipality, Neighborhood } from "../types";
import { cn } from "../lib/utils";
import { neighborhoodPlaceholder, resolveNeighborhoodStatus } from "../lib/territorySelection";

export interface TerritorySelectorProps {
  municipality: string;
  neighborhood: string;
  onMunicipalityChange: (municipalityId: string) => void;
  onNeighborhoodChange: (neighborhoodId: string) => void;
  variant?: "site" | "app";
  fieldClassName?: string;
  onFieldFocus?: () => void;
  onFieldBlur?: () => void;
  // PACOTE 2C — Reporta as listas efetivamente carregadas (somente em caso de
  // sucesso). A tela territorial usa esses retornos para validar a preferência
  // memorizada sem duplicar o carregamento feito pelo próprio seletor.
  onMunicipalitiesLoaded?: (items: Municipality[]) => void;
  onNeighborhoodsLoaded?: (items: Neighborhood[]) => void;
}

// Valida o envelope padrão da API territorial (`{ success: true, data: [...] }`).
// Uma resposta que não seja esse JSON válido — por exemplo HTML servido por
// engano quando a API não está acessível — é tratada como FALHA, e não como
// lista vazia, para que a tela não fique silenciosamente inutilizável.
function parseTerritoryList<T>(payload: unknown): T[] | null {
  if (!payload || typeof payload !== "object") return null;
  const envelope = payload as { success?: unknown; data?: unknown };
  if (envelope.success !== true || !Array.isArray(envelope.data)) return null;
  return envelope.data as T[];
}

// PACOTE 2B — Seletor territorial reutilizável (município + bairro), consumido
// pelas telas do site e do app para evitar duplicação (Req. 12). Não exige
// seleção: sem município escolhido o seletor permanece inativo e o catálogo
// completo continua visível (Req. 9).
export function TerritorySelector({
  municipality,
  neighborhood,
  onMunicipalityChange,
  onNeighborhoodChange,
  variant = "site",
  fieldClassName = "md:col-span-6",
  onFieldFocus,
  onFieldBlur,
  onMunicipalitiesLoaded,
  onNeighborhoodsLoaded,
}: TerritorySelectorProps) {
  // Mantém os callbacks em refs para reportar as listas sem reexecutar as
  // consultas quando o pai recria as funções a cada render.
  const onMunicipalitiesLoadedRef = useRef(onMunicipalitiesLoaded);
  const onNeighborhoodsLoadedRef = useRef(onNeighborhoodsLoaded);

  useEffect(() => {
    onMunicipalitiesLoadedRef.current = onMunicipalitiesLoaded;
  }, [onMunicipalitiesLoaded]);

  useEffect(() => {
    onNeighborhoodsLoadedRef.current = onNeighborhoodsLoaded;
  }, [onNeighborhoodsLoaded]);

  const [municipalities, setMunicipalities] = useState<Municipality[]>([]);
  const [municipalitiesLoading, setMunicipalitiesLoading] = useState(true);
  const [municipalitiesError, setMunicipalitiesError] = useState<string | null>(null);

  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [neighborhoodsLoading, setNeighborhoodsLoading] = useState(false);
  const [neighborhoodsError, setNeighborhoodsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setMunicipalitiesLoading(true);
      setMunicipalitiesError(null);
      try {
        const response = await api.get<ApiResponse<Municipality[]>>("/municipalities");
        if (cancelled) return;
        const items = parseTerritoryList<Municipality>(response.data);
        if (!items) {
          setMunicipalities([]);
          setMunicipalitiesError("Não foi possível carregar os municípios. Verifique a conexão e tente novamente.");
          return;
        }
        setMunicipalities(items);
        onMunicipalitiesLoadedRef.current?.(items);
      } catch {
        if (cancelled) return;
        setMunicipalities([]);
        setMunicipalitiesError("Não foi possível carregar os municípios. Verifique a conexão e tente novamente.");
      } finally {
        if (!cancelled) setMunicipalitiesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const municipalityId = (municipality || "").trim();
    if (!municipalityId) {
      setNeighborhoods([]);
      setNeighborhoodsError(null);
      setNeighborhoodsLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      setNeighborhoodsLoading(true);
      setNeighborhoodsError(null);
      try {
        const response = await api.get<ApiResponse<Neighborhood[]>>("/neighborhoods", {
          params: { municipality: municipalityId },
        });
        if (cancelled) return;
        const items = parseTerritoryList<Neighborhood>(response.data);
        if (!items) {
          setNeighborhoods([]);
          setNeighborhoodsError("Não foi possível carregar os bairros. Verifique a conexão e tente novamente.");
          return;
        }
        setNeighborhoods(items);
        onNeighborhoodsLoadedRef.current?.(items);
      } catch {
        if (cancelled) return;
        setNeighborhoods([]);
        setNeighborhoodsError("Não foi possível carregar os bairros. Verifique a conexão e tente novamente.");
      } finally {
        if (!cancelled) setNeighborhoodsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [municipality]);

  const isApp = variant === "app";
  const status = resolveNeighborhoodStatus({
    municipality,
    loading: neighborhoodsLoading,
    hasError: Boolean(neighborhoodsError),
    count: neighborhoods.length,
  });
  const neighborhoodDisabled = status !== "ready";

  const labelClassName =
    "text-text-xs font-bold text-text-primary/70 uppercase tracking-widest mb-space-3 block ml-1";
  const fieldWrapperClassName = cn("relative", !isApp && "group");
  const iconClassName = cn(
    "absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-text-muted pointer-events-none",
    !isApp && "group-focus-within:text-action-primary transition-colors",
  );
  const selectClassName = cn(
    "w-full pl-12 pr-space-10 bg-surface-subtle border border-border-subtle focus:outline-none focus:border-action-primary appearance-none text-text-primary disabled:opacity-60 disabled:cursor-not-allowed",
    isApp
      ? "h-12 md:h-14 rounded-[18px]"
      : "h-14 rounded-radius-xl font-medium cursor-pointer shadow-sm transition-all hover:border-border-default focus:ring-4 focus:ring-action-primary/10",
  );
  const helperTextClassName = "mt-space-2 ml-1 block text-text-xs";
  const helperErrorClassName = cn(helperTextClassName, "font-medium text-status-error");
  const helperMutedClassName = cn(helperTextClassName, "text-text-muted");

  return (
    <>
      <div className={fieldClassName}>
        <label className={labelClassName}>Município</label>
        <div className={fieldWrapperClassName}>
          <Building2 className={iconClassName} />
          <select
            className={selectClassName}
            value={municipality}
            onChange={(event) => onMunicipalityChange(event.target.value)}
            disabled={municipalitiesLoading}
            onFocus={onFieldFocus}
            onBlur={onFieldBlur}
            aria-label="Município"
          >
            <option value="">{municipalitiesLoading ? "Carregando municípios..." : "Todos os municípios"}</option>
            {municipalities.map((item) => (
              <option key={item.id} value={item.id}>
                {item.state ? `${item.name} - ${item.state}` : item.name}
              </option>
            ))}
          </select>
          <div className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none">
            <ChevronRight className="h-5 w-5 rotate-90" />
          </div>
        </div>
        {municipalitiesError && <span className={helperErrorClassName}>{municipalitiesError}</span>}
      </div>

      <div className={fieldClassName}>
        <label className={labelClassName}>Bairro</label>
        <div className={fieldWrapperClassName}>
          <MapPin className={iconClassName} />
          <select
            className={selectClassName}
            value={neighborhood}
            onChange={(event) => onNeighborhoodChange(event.target.value)}
            disabled={neighborhoodDisabled}
            onFocus={onFieldFocus}
            onBlur={onFieldBlur}
            aria-label="Bairro"
          >
            <option value="">{neighborhoodPlaceholder(status)}</option>
            {neighborhoods.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <div className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none">
            <ChevronRight className="h-5 w-5 rotate-90" />
          </div>
        </div>
        {neighborhoodsError ? (
          <span className={helperErrorClassName}>{neighborhoodsError}</span>
        ) : status === "empty" ? (
          <span className={helperMutedClassName}>Nenhum bairro cadastrado neste município.</span>
        ) : null}
      </div>
    </>
  );
}
