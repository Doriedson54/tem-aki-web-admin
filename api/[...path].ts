import Busboy from 'busboy';
import type { IncomingMessage, ServerResponse } from 'http';
import { requireEnv } from '../server/env.js';
import { json, methodNotAllowed, notFound, readJson } from '../server/http.js';
import { getBearerToken, requireAuth, requireAuthFromToken, requireRole, resolveEffectiveRole } from '../server/auth.js';
import { getSupabaseAdmin, getSupabaseAnon } from '../server/supabase.js';
import {
  aggregateEventMetrics,
  aggregateReviewMetrics,
  buildTimeline,
  fortalezaDateKey,
  generateShareToken,
  hashShareToken,
  isValidUuid,
  normalizeSelectedMetrics,
  previousPeriod,
  resolveStatisticsPeriod,
  type EventRow,
  type GroupedEventMetrics,
  type GroupedReviewMetrics,
  type ResolvedPeriod,
  type ReviewRow,
  type ShareMetricKey,
} from '../server/statistics.js';
import { rankBusinessesBySearch, foldForSearch, SEARCH_CANDIDATE_LIMIT } from '../server/search.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

type ApiQuery = Record<string, string | string[] | undefined>;
type ApiRequest = IncomingMessage & { query?: ApiQuery; body?: unknown };

const STANDARD_CATEGORIES = [
  { name: 'Serviços', icon: '🛠️' },
  { name: 'Comércio', icon: '🛍️' },
  { name: 'Escolar', icon: '🎓' },
  { name: 'Instituições Públicas', icon: '🏛️' },
  { name: 'Instituições Comunitárias', icon: '🤝' },
  { name: 'Instituições Religiosas', icon: '⛪' },
];
const REVIEW_STATUS_VALUES = ['pending', 'approved', 'rejected'] as const;
const BUSINESS_EVENT_TYPES = ['profile_view', 'phone_click', 'whatsapp_click', 'map_click', 'share', 'favorite'] as const;
const LEAD_STATUS_VALUES = ['novo', 'em_atendimento', 'concluido'] as const;
const LEAD_SELECT_FULL = 'id, name, whatsapp, search_term, status, closed_at, anonymized_at, created_at';
const LEAD_SELECT_LEGACY = 'id, name, whatsapp, search_term, created_at';
// Ciclo de vida (encerramento seguro): distingue suspensão, desativação,
// encerramento e (quando autorizada) exclusão física.
type LifecycleState = 'active' | 'suspended' | 'deactivated' | 'closed';
const REVIEW_AUTHOR_NAME_MAX_LENGTH = 80;
const REVIEW_CONTENT_MAX_LENGTH = 500;
const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org/search';
const GEOCODE_BATCH_DELAY_MS = 1200;
const GEOCODE_BATCH_DEFAULT_LIMIT = 3;
const GEOCODE_BATCH_MAX_LIMIT = 5;
const NOVA_TERRA_CENTER_LAT = -2.5712107;
const NOVA_TERRA_CENTER_LNG = -44.1521924;
const TARGET_NEIGHBORHOOD = 'nova terra';
// Galeria de fotos dos negócios: TEMPORARIAMENTE DESATIVADA.
// Cada negócio expõe apenas imagem de capa (image_url) e logo (logo_url).
// A reativação está prevista como recurso comercial (planos de fotos adicionais).
// Este é o ponto único de desativação: bloqueia novos uploads de galeria e impede
// que registros antigos (ou arquivos órfãos do Storage) sejam apresentados.
const BUSINESS_GALLERY_ENABLED = false;
const TARGET_CITY = 'sao jose de ribamar';
const TARGET_STATE = 'maranhao';
const POPULAR_REFERENCE_PATTERNS = [
  /\bem frente ao\b.*$/i,
  /\bproximo ao\b.*$/i,
  /\bpr[oó]ximo ao\b.*$/i,
  /\bao lado de\b.*$/i,
  /\bponto final\b.*$/i,
  /\besquina com\b.*$/i,
  /\batras de\b.*$/i,
  /\batr[aá]s de\b.*$/i,
  /\bperto de\b.*$/i,
];

type ReviewStatus = (typeof REVIEW_STATUS_VALUES)[number];
type BusinessEventType = (typeof BUSINESS_EVENT_TYPES)[number];
type LeadStatus = (typeof LEAD_STATUS_VALUES)[number];

type LeadRow = {
  id: string;
  name: string | null;
  whatsapp: string | null;
  search_term?: string | null;
  status?: string | null;
  closed_at?: string | null;
  anonymized_at?: string | null;
  created_at: string;
};

const normalizeCategoryName = (value: unknown) => String(value || '').trim().toLowerCase();
const STANDARD_CATEGORY_NAME_SET = new Set(STANDARD_CATEGORIES.map((c) => normalizeCategoryName(c.name)));

function sanitizeText(value: unknown, maxLength: number, options?: { multiline?: boolean }): string {
  if (typeof value !== 'string') return '';

  const withoutTags = value.replace(/<[^>]*>/g, ' ');
  const normalizedLineBreaks = withoutTags.replace(/\r\n?/g, '\n');
  const withoutControlChars = normalizedLineBreaks.replace(/[^\S\n]+/g, ' ').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  const trimmed = options?.multiline
    ? withoutControlChars
      .split('\n')
      .map((line) => line.trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    : withoutControlChars.replace(/\s+/g, ' ').trim();

  return trimmed.slice(0, maxLength);
}

function normalizeTextForMatch(value: unknown): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s,-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildBusinessAddressFromParts(input: Record<string, unknown>) {
  const parts = [
    sanitizeText(input.address, 160),
    sanitizeText(input.neighborhood, 120),
    sanitizeText(input.city, 120),
    sanitizeText(input.state, 80),
    sanitizeText(input.zip_code ?? input.zipCode, 40),
    'Brasil',
  ].filter(Boolean);

  return parts.join(', ');
}

function buildSearchQuery(parts: unknown[], options?: { includeBrazil?: boolean }) {
  const cleanedParts = parts
    .map((value) => sanitizeText(value, 160))
    .filter(Boolean);

  if (options?.includeBrazil !== false) {
    cleanedParts.push('Brasil');
  }

  return cleanedParts.join(', ');
}

function removePopularAddressReferences(value: unknown) {
  let cleaned = sanitizeText(value, 160);
  if (!cleaned) return '';

  cleaned = cleaned.replace(/\([^)]*\)/g, ' ');
  for (const pattern of POPULAR_REFERENCE_PATTERNS) {
    cleaned = cleaned.replace(pattern, ' ');
  }

  return cleaned
    .replace(/[-;]+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/,\s*,/g, ', ')
    .trim()
    .replace(/[,.-]+$/, '');
}

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const earthRadiusKm = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

function clamp01(value: number) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function getGeocodeConfidenceLevel(score: number): GeocodeConfidenceLevel {
  if (score >= 0.9) return 'high';
  if (score >= 0.5) return 'medium';
  return 'low';
}

function normalizeGeocodeApplySelection(value: unknown): GeocodeApplySelection {
  if (value === 'all') return 'all';
  if (value === 'high_medium') return 'high_medium';
  return 'high_only';
}

type GeocodePreparedInput = {
  businessName: string;
  address: string;
  cleanedAddress: string;
  neighborhood: string;
  city: string;
  state: string;
  zipCode: string;
};

type GeocodeConfidenceLevel = 'high' | 'medium' | 'low';
type GeocodeApplySelection = 'high_only' | 'high_medium' | 'all';

type GeocodeStrategy = {
  key:
  | 'address_full'
  | 'name_neighborhood_city_state'
  | 'name_city_state'
  | 'name_neighborhood'
  | 'clean_address'
  | 'street_lookup'
  | 'reused_street'
  | 'reused_zip'
  | 'approx_neighborhood_center';
  label: string;
  buildQuery: (input: GeocodePreparedInput) => string;
};

type GeocodeQueryContext = GeocodePreparedInput & {
  strategyKey: GeocodeStrategy['key'];
  strategyLabel: string;
  searchTerm: string;
  useBusinessName: boolean;
  useAddress: boolean;
};

type GeocodeCandidate = {
  lat: number;
  lng: number;
  display_name: string;
  returned_name: string;
  importance: number;
  confidence_score: number;
  confidence: 'found' | 'dubious' | 'not_found';
  strategy_key: GeocodeStrategy['key'];
  strategy_label: string;
  searched_address: string;
  distance_to_nova_terra_km: number | null;
  location_type: 'Exata' | 'Aproximada';
  source: 'Nominatim' | 'Rua' | 'CEP' | 'Centro do bairro';
  coordinate_origin: string;
  resolved_street: string | null;
  resolved_zip_code: string | null;
  resolved_neighborhood: string | null;
  resolved_city: string | null;
  confidence_level: GeocodeConfidenceLevel;
};

type GeocodeAttemptResult = {
  status: 'found' | 'dubious' | 'not_found' | 'invalid';
  message: string;
  address: string;
  strategy_key?: GeocodeStrategy['key'];
  strategy_label?: string;
  candidate: GeocodeCandidate | null;
};

type GeocodeStreetMemoryEntry = {
  key: string;
  street_name: string;
  neighborhood: string;
  city: string;
  lat: number;
  lng: number;
  score: number;
  display_name: string;
};

type GeocodeZipMemoryEntry = {
  key: string;
  zip_code: string;
  neighborhood: string;
  city: string;
  lat: number;
  lng: number;
  score: number;
  display_name: string;
};

type SerializedGeocodeProcessingState = {
  streets: GeocodeStreetMemoryEntry[];
  zips: GeocodeZipMemoryEntry[];
};

type GeocodeProcessingContext = {
  streets: Map<string, GeocodeStreetMemoryEntry>;
  zips: Map<string, GeocodeZipMemoryEntry>;
};

type GeocodeBatchStats = {
  successful: number;
  direct_found: number;
  recovered_by_street_lookup: number;
  recovered_by_street_reuse: number;
  recovered_by_zip: number;
  recovered_by_neighborhood_center: number;
  recovered_by_fallback: number;
};

function prepareGeocodeInput(input: Record<string, unknown>): GeocodePreparedInput {
  return {
    businessName: sanitizeText(input.name, 160),
    address: sanitizeText(input.address, 160),
    cleanedAddress: removePopularAddressReferences(input.address),
    neighborhood: sanitizeText(input.neighborhood, 120),
    city: sanitizeText(input.city, 120),
    state: sanitizeText(input.state, 80),
    zipCode: sanitizeText(input.zip_code ?? input.zipCode, 40),
  };
}

function buildGeocodeStrategies(): GeocodeStrategy[] {
  return [
    {
      key: 'address_full',
      label: 'Endereco completo',
      buildQuery: (input) => buildSearchQuery([input.address, input.neighborhood, input.city, input.state, input.zipCode]),
    },
    {
      key: 'name_neighborhood_city_state',
      label: 'Nome + Bairro + Cidade',
      buildQuery: (input) => buildSearchQuery([input.businessName, input.neighborhood, input.city, input.state], { includeBrazil: false }),
    },
    {
      key: 'name_city_state',
      label: 'Nome + Cidade',
      buildQuery: (input) => buildSearchQuery([input.businessName, input.city, input.state], { includeBrazil: false }),
    },
    {
      key: 'name_neighborhood',
      label: 'Nome + Bairro',
      buildQuery: (input) => buildSearchQuery([input.businessName, input.neighborhood], { includeBrazil: false }),
    },
    {
      key: 'clean_address',
      label: 'Endereco sem referencia popular',
      buildQuery: (input) => buildSearchQuery([input.cleanedAddress, input.neighborhood, input.city, input.state, input.zipCode]),
    },
  ];
}

function extractStreetReference(input: GeocodePreparedInput) {
  const base = input.cleanedAddress || input.address;
  if (!base) return '';
  return sanitizeText(base.split(',')[0], 120)
    .replace(/\b(s\/n|sn)\b/gi, ' ')
    .replace(/\b\d+[a-z]?\b/gi, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[,.-]+$/, '');
}

function normalizeZipCode(value: unknown) {
  const digits = String(value || '').replace(/\D+/g, '');
  return digits.length >= 8 ? digits.slice(0, 8) : digits;
}

function mapStrategyToCoordinateOrigin(strategyKey?: GeocodeStrategy['key']) {
  switch (strategyKey) {
    case 'address_full':
    case 'clean_address':
      return 'Endereço completo';
    case 'name_neighborhood_city_state':
    case 'name_city_state':
    case 'name_neighborhood':
      return 'Nome + Bairro';
    case 'street_lookup':
      return 'Rua localizada';
    case 'reused_street':
      return 'Rua reutilizada';
    case 'reused_zip':
      return 'CEP reutilizado';
    case 'approx_neighborhood_center':
      return 'Centro do bairro';
    default:
      return 'Coordenada sugerida';
  }
}

function createEmptyGeocodeBatchStats(): GeocodeBatchStats {
  return {
    successful: 0,
    direct_found: 0,
    recovered_by_street_lookup: 0,
    recovered_by_street_reuse: 0,
    recovered_by_zip: 0,
    recovered_by_neighborhood_center: 0,
    recovered_by_fallback: 0,
  };
}

function createEmptyGeocodeProcessingContext(): GeocodeProcessingContext {
  return {
    streets: new Map<string, GeocodeStreetMemoryEntry>(),
    zips: new Map<string, GeocodeZipMemoryEntry>(),
  };
}

function buildStreetCacheKey(street: unknown, neighborhood: unknown, city: unknown) {
  const normalizedStreet = normalizeTextForMatch(street);
  const normalizedNeighborhood = normalizeTextForMatch(neighborhood || TARGET_NEIGHBORHOOD);
  const normalizedCity = normalizeTextForMatch(city || TARGET_CITY);
  if (!normalizedStreet) return '';
  return `${normalizedStreet}|${normalizedNeighborhood}|${normalizedCity}`;
}

function buildZipCacheKey(zipCode: unknown, neighborhood: unknown, city: unknown) {
  const normalizedZip = normalizeZipCode(zipCode);
  if (!normalizedZip) return '';
  const normalizedNeighborhood = normalizeTextForMatch(neighborhood || TARGET_NEIGHBORHOOD);
  const normalizedCity = normalizeTextForMatch(city || TARGET_CITY);
  return `${normalizedZip}|${normalizedNeighborhood}|${normalizedCity}`;
}

function restoreGeocodeProcessingContext(input: unknown): GeocodeProcessingContext {
  const context = createEmptyGeocodeProcessingContext();
  const payload = input && typeof input === 'object' ? (input as Partial<SerializedGeocodeProcessingState>) : {};

  for (const item of Array.isArray(payload.streets) ? payload.streets : []) {
    const key = typeof item?.key === 'string' ? item.key : '';
    const lat = Number(item?.lat);
    const lng = Number(item?.lng);
    if (!key || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    context.streets.set(key, {
      key,
      street_name: sanitizeText(item.street_name, 120),
      neighborhood: sanitizeText(item.neighborhood, 120),
      city: sanitizeText(item.city, 120),
      lat,
      lng,
      score: Number.isFinite(Number(item.score)) ? Number(item.score) : 0,
      display_name: sanitizeText(item.display_name, 220),
    });
  }

  for (const item of Array.isArray(payload.zips) ? payload.zips : []) {
    const key = typeof item?.key === 'string' ? item.key : '';
    const lat = Number(item?.lat);
    const lng = Number(item?.lng);
    if (!key || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    context.zips.set(key, {
      key,
      zip_code: normalizeZipCode(item.zip_code),
      neighborhood: sanitizeText(item.neighborhood, 120),
      city: sanitizeText(item.city, 120),
      lat,
      lng,
      score: Number.isFinite(Number(item.score)) ? Number(item.score) : 0,
      display_name: sanitizeText(item.display_name, 220),
    });
  }

  return context;
}

function serializeGeocodeProcessingContext(context: GeocodeProcessingContext): SerializedGeocodeProcessingState {
  return {
    streets: Array.from(context.streets.values()),
    zips: Array.from(context.zips.values()),
  };
}

function geocodeStatusRank(value: 'found' | 'dubious' | 'not_found') {
  if (value === 'found') return 3;
  if (value === 'dubious') return 2;
  return 1;
}

function getGeocodeResultScore(result: GeocodeAttemptResult | null) {
  if (!result) return 0;
  return result.candidate?.confidence_score ?? 0;
}

function pickBetterGeocodeResult(current: GeocodeAttemptResult | null, next: GeocodeAttemptResult | null) {
  if (!next) return current;
  if (!current) return next;

  const currentRank = geocodeStatusRank(current.status === 'invalid' ? 'not_found' : current.status);
  const nextRank = geocodeStatusRank(next.status === 'invalid' ? 'not_found' : next.status);
  if (nextRank > currentRank) return next;
  if (nextRank < currentRank) return current;

  return getGeocodeResultScore(next) > getGeocodeResultScore(current) ? next : current;
}

function classifyGeocodeCandidate(
  query: GeocodeQueryContext,
  candidate: { display_name?: unknown; name?: unknown; address?: Record<string, unknown> | null; importance?: unknown; lat?: unknown; lon?: unknown }
): GeocodeCandidate | null {
  const lat = Number(candidate.lat);
  const lng = Number(candidate.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const displayName = typeof candidate.display_name === 'string' ? candidate.display_name : '';
  const returnedName = typeof candidate.name === 'string' ? candidate.name : displayName.split(',')[0] || displayName;
  const normalizedDisplay = normalizeTextForMatch(displayName);
  const normalizedReturnedName = normalizeTextForMatch(returnedName);
  const normalizedStreet = normalizeTextForMatch(String(query.useAddress ? query.address || query.cleanedAddress : '').split(',')[0]);
  const normalizedBusinessName = normalizeTextForMatch(query.businessName);
  const normalizedNeighborhood = normalizeTextForMatch(query.neighborhood);
  const normalizedCity = normalizeTextForMatch(query.city);
  const normalizedState = normalizeTextForMatch(query.state);
  const address = candidate.address || {};

  const addressValues = [
    candidate.name,
    address.road,
    address.pedestrian,
    address.footway,
    address.residential,
    address.suburb,
    address.neighbourhood,
    address.quarter,
    address.city_district,
    address.city,
    address.town,
    address.village,
    address.municipality,
    address.state,
  ]
    .map((value) => normalizeTextForMatch(value))
    .filter(Boolean);

  const hasBusinessName =
    !query.useBusinessName ||
    normalizedReturnedName.includes(normalizedBusinessName) ||
    normalizedDisplay.includes(normalizedBusinessName) ||
    addressValues.some((value) => value.includes(normalizedBusinessName));
  const hasStreet = !normalizedStreet || normalizedDisplay.includes(normalizedStreet) || addressValues.some((value) => value.includes(normalizedStreet));
  const hasNeighborhood =
    !normalizedNeighborhood || normalizedDisplay.includes(normalizedNeighborhood) || addressValues.some((value) => value.includes(normalizedNeighborhood));
  const hasCity = !normalizedCity || normalizedDisplay.includes(normalizedCity) || addressValues.some((value) => value.includes(normalizedCity));
  const hasState = !normalizedState || normalizedDisplay.includes(normalizedState) || addressValues.some((value) => value.includes(normalizedState));
  const importance = typeof candidate.importance === 'number' ? candidate.importance : Number(candidate.importance) || 0;
  const resolvedStreet = sanitizeText(address.road || address.pedestrian || address.footway || address.residential, 120) || null;
  const resolvedZipCode = normalizeZipCode(address.postcode) || null;
  const resolvedNeighborhood =
    sanitizeText(address.suburb || address.neighbourhood || address.quarter || address.city_district, 120) || null;
  const resolvedCity = sanitizeText(address.city || address.town || address.village || address.municipality, 120) || null;
  const normalizedResultNeighborhood = [address.suburb, address.neighbourhood, address.quarter, address.city_district]
    .map((value) => normalizeTextForMatch(value))
    .join(' ');
  const normalizedResultCity = normalizeTextForMatch(address.city || address.town || address.village || address.municipality);
  const normalizedResultState = normalizeTextForMatch(address.state);
  const distanceToNovaTerraKm = haversineDistanceKm(lat, lng, NOVA_TERRA_CENTER_LAT, NOVA_TERRA_CENTER_LNG);

  let geoScore = 0.15;
  if (distanceToNovaTerraKm <= 2) geoScore = 1;
  else if (distanceToNovaTerraKm <= 5) geoScore = 0.92;
  else if (distanceToNovaTerraKm <= 10) geoScore = 0.75;
  else if (distanceToNovaTerraKm <= 20) geoScore = 0.45;
  else geoScore = 0.1;

  let confidenceScore = 0;
  if (query.useBusinessName) confidenceScore += hasBusinessName ? 0.24 : 0;
  if (query.useAddress) confidenceScore += hasStreet ? 0.22 : 0;
  if (normalizedNeighborhood) confidenceScore += hasNeighborhood ? 0.14 : -0.08;
  if (normalizedCity) confidenceScore += hasCity ? 0.14 : -0.14;
  if (normalizedState) confidenceScore += hasState ? 0.08 : -0.1;
  confidenceScore += clamp01(importance / 0.35) * 0.16;
  confidenceScore += geoScore * 0.18;

  if (normalizedResultNeighborhood.includes(TARGET_NEIGHBORHOOD)) confidenceScore += 0.08;
  if (normalizedResultCity.includes(TARGET_CITY)) confidenceScore += 0.06;
  if (normalizedResultState.includes(TARGET_STATE)) confidenceScore += 0.04;
  if (normalizedResultCity && !normalizedResultCity.includes(TARGET_CITY)) confidenceScore -= 0.1;
  if (normalizedResultState && !normalizedResultState.includes(TARGET_STATE)) confidenceScore -= 0.08;

  const finalScore = clamp01(confidenceScore);
  const confidence: 'found' | 'dubious' | 'not_found' =
    finalScore >= 0.9 ? 'found' : finalScore >= 0.5 ? 'dubious' : 'not_found';
  const confidenceLevel = getGeocodeConfidenceLevel(finalScore);

  return {
    lat,
    lng,
    display_name: displayName,
    returned_name: returnedName,
    importance,
    confidence,
    confidence_score: finalScore,
    strategy_key: query.strategyKey,
    strategy_label: query.strategyLabel,
    searched_address: query.searchTerm,
    distance_to_nova_terra_km: Number.isFinite(distanceToNovaTerraKm) ? Number(distanceToNovaTerraKm.toFixed(2)) : null,
    location_type: 'Exata',
    source: 'Nominatim',
    coordinate_origin: mapStrategyToCoordinateOrigin(query.strategyKey),
    resolved_street: resolvedStreet,
    resolved_zip_code: resolvedZipCode,
    resolved_neighborhood: resolvedNeighborhood,
    resolved_city: resolvedCity,
    confidence_level: confidenceLevel,
  };
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function searchGeocodeStrategy(query: GeocodeQueryContext): Promise<GeocodeAttemptResult> {
  const url = new URL(NOMINATIM_BASE_URL);
  url.searchParams.set('q', query.searchTerm);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', '5');
  url.searchParams.set('countrycodes', 'br');

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'Tem Aki no Bairro geocoder/1.0',
  };
  const contactEmail = process.env.GEOCODING_CONTACT_EMAIL;
  if (contactEmail) headers.From = contactEmail;

  const response = await fetch(url.toString(), { headers });
  if (!response.ok) {
    throw new Error(`Falha no serviço de geocodificação: ${response.status}`);
  }

  const payload = (await response.json()) as Array<Record<string, unknown>>;
  const candidates = payload
    .map((item) => classifyGeocodeCandidate(query, item))
    .filter((item): item is GeocodeCandidate => Boolean(item))
    .sort((a, b) => {
      if (geocodeStatusRank(b.confidence) !== geocodeStatusRank(a.confidence)) {
        return geocodeStatusRank(b.confidence) - geocodeStatusRank(a.confidence);
      }
      if (b.confidence_score !== a.confidence_score) return b.confidence_score - a.confidence_score;
      return b.importance - a.importance;
    });

  const best = candidates[0] || null;
  if (!best) {
    return {
      status: 'not_found' as const,
      message: 'Nenhum resultado encontrado.',
      address: query.searchTerm,
      strategy_key: query.strategyKey,
      strategy_label: query.strategyLabel,
      candidate: null,
    };
  }

  const status = best.confidence;
  const message =
    status === 'found'
      ? 'Coordenadas encontradas com boa confiança.'
      : status === 'dubious'
        ? 'Resultado encontrado, mas com confiança intermediária.'
        : 'Resultado encontrado, mas a confiança ficou baixa.';

  return {
    status,
    message,
    address: query.searchTerm,
    strategy_key: query.strategyKey,
    strategy_label: query.strategyLabel,
    candidate: best,
  };
}

function buildNeighborhoodCenterFallback(prepared: GeocodePreparedInput): GeocodeAttemptResult {
  const searchedAddress = buildSearchQuery([
    prepared.businessName || prepared.cleanedAddress || prepared.address || 'Sem referencia detalhada',
    prepared.neighborhood || 'Nova Terra',
    prepared.city || 'São José de Ribamar',
    prepared.state || 'MA',
  ]);

  return {
    status: 'dubious',
    message: 'Localização aproximada pelo centro do bairro Nova Terra.',
    address: searchedAddress,
    strategy_key: 'approx_neighborhood_center',
    strategy_label: 'Centro do bairro',
    candidate: {
      lat: NOVA_TERRA_CENTER_LAT,
      lng: NOVA_TERRA_CENTER_LNG,
      display_name: 'Centro aproximado do bairro Nova Terra, São José de Ribamar - MA',
      returned_name: prepared.businessName || 'Nova Terra',
      importance: 0.2,
      confidence_score: 0.4,
      confidence: 'dubious',
      strategy_key: 'approx_neighborhood_center',
      strategy_label: 'Centro do bairro',
      searched_address: searchedAddress,
      distance_to_nova_terra_km: 0,
      location_type: 'Aproximada',
      source: 'Centro do bairro',
      coordinate_origin: 'Centro do bairro',
      resolved_street: null,
      resolved_zip_code: normalizeZipCode(prepared.zipCode) || null,
      resolved_neighborhood: prepared.neighborhood || 'Nova Terra',
      resolved_city: prepared.city || 'São José de Ribamar',
      confidence_level: 'low',
    },
  };
}

function rememberSuccessfulGeocodeContext(
  context: GeocodeProcessingContext | null | undefined,
  prepared: GeocodePreparedInput,
  result: GeocodeAttemptResult | null
) {
  if (!context || !result?.candidate || result.status !== 'found') return;

  const streetName = result.candidate.resolved_street || extractStreetReference(prepared);
  const streetKey = buildStreetCacheKey(
    streetName,
    result.candidate.resolved_neighborhood || prepared.neighborhood,
    result.candidate.resolved_city || prepared.city
  );
  if (streetName && streetKey) {
    const nextStreetEntry: GeocodeStreetMemoryEntry = {
      key: streetKey,
      street_name: streetName,
      neighborhood: result.candidate.resolved_neighborhood || prepared.neighborhood,
      city: result.candidate.resolved_city || prepared.city,
      lat: result.candidate.lat,
      lng: result.candidate.lng,
      score: result.candidate.confidence_score,
      display_name: result.candidate.display_name,
    };
    const currentStreetEntry = context.streets.get(streetKey);
    if (!currentStreetEntry || nextStreetEntry.score >= currentStreetEntry.score) {
      context.streets.set(streetKey, nextStreetEntry);
    }
  }

  const zipCode = result.candidate.resolved_zip_code || normalizeZipCode(prepared.zipCode);
  const zipKey = buildZipCacheKey(
    zipCode,
    result.candidate.resolved_neighborhood || prepared.neighborhood,
    result.candidate.resolved_city || prepared.city
  );
  if (zipCode && zipKey) {
    const nextZipEntry: GeocodeZipMemoryEntry = {
      key: zipKey,
      zip_code: zipCode,
      neighborhood: result.candidate.resolved_neighborhood || prepared.neighborhood,
      city: result.candidate.resolved_city || prepared.city,
      lat: result.candidate.lat,
      lng: result.candidate.lng,
      score: result.candidate.confidence_score,
      display_name: result.candidate.display_name,
    };
    const currentZipEntry = context.zips.get(zipKey);
    if (!currentZipEntry || nextZipEntry.score >= currentZipEntry.score) {
      context.zips.set(zipKey, nextZipEntry);
    }
  }
}

function buildStreetReuseFallback(prepared: GeocodePreparedInput, streetReference: string, streetEntry: GeocodeStreetMemoryEntry): GeocodeAttemptResult {
  const searchedAddress = buildSearchQuery([
    streetReference,
    prepared.neighborhood || streetEntry.neighborhood || 'Nova Terra',
    prepared.city || streetEntry.city || 'São José de Ribamar',
    prepared.state || 'MA',
  ]);
  const distanceToNovaTerraKm = haversineDistanceKm(streetEntry.lat, streetEntry.lng, NOVA_TERRA_CENTER_LAT, NOVA_TERRA_CENTER_LNG);

  return {
    status: 'dubious',
    message: 'Coordenada aproximada reutilizada de outro negócio já localizado na mesma rua.',
    address: searchedAddress,
    strategy_key: 'reused_street',
    strategy_label: 'Coordenada reutilizada da rua',
    candidate: {
      lat: streetEntry.lat,
      lng: streetEntry.lng,
      display_name: streetEntry.display_name || `Rua ${streetEntry.street_name}, ${streetEntry.neighborhood}, ${streetEntry.city}`,
      returned_name: streetEntry.street_name,
      importance: 0.15,
      confidence_score: 0.65,
      confidence: 'dubious',
      strategy_key: 'reused_street',
      strategy_label: 'Coordenada reutilizada da rua',
      searched_address: searchedAddress,
      distance_to_nova_terra_km: Number.isFinite(distanceToNovaTerraKm) ? Number(distanceToNovaTerraKm.toFixed(2)) : null,
      location_type: 'Aproximada',
      source: 'Rua',
      coordinate_origin: 'Rua reutilizada',
      resolved_street: streetEntry.street_name,
      resolved_zip_code: normalizeZipCode(prepared.zipCode) || null,
      resolved_neighborhood: prepared.neighborhood || streetEntry.neighborhood,
      resolved_city: prepared.city || streetEntry.city,
      confidence_level: 'medium',
    },
  };
}

function buildZipReuseFallback(prepared: GeocodePreparedInput, zipEntry: GeocodeZipMemoryEntry): GeocodeAttemptResult {
  const searchedAddress = buildSearchQuery([
    prepared.address || prepared.cleanedAddress || prepared.businessName || 'Sem endereço detalhado',
    prepared.neighborhood || zipEntry.neighborhood || 'Nova Terra',
    prepared.city || zipEntry.city || 'São José de Ribamar',
    prepared.state || 'MA',
    zipEntry.zip_code,
  ]);
  const distanceToNovaTerraKm = haversineDistanceKm(zipEntry.lat, zipEntry.lng, NOVA_TERRA_CENTER_LAT, NOVA_TERRA_CENTER_LNG);

  return {
    status: 'dubious',
    message: 'Coordenada aproximada reutilizada a partir de outro negócio com o mesmo CEP.',
    address: searchedAddress,
    strategy_key: 'reused_zip',
    strategy_label: 'Coordenada reutilizada por CEP',
    candidate: {
      lat: zipEntry.lat,
      lng: zipEntry.lng,
      display_name: zipEntry.display_name || `CEP ${zipEntry.zip_code}, ${zipEntry.neighborhood}, ${zipEntry.city}`,
      returned_name: prepared.businessName || zipEntry.zip_code,
      importance: 0.12,
      confidence_score: 0.6,
      confidence: 'dubious',
      strategy_key: 'reused_zip',
      strategy_label: 'Coordenada reutilizada por CEP',
      searched_address: searchedAddress,
      distance_to_nova_terra_km: Number.isFinite(distanceToNovaTerraKm) ? Number(distanceToNovaTerraKm.toFixed(2)) : null,
      location_type: 'Aproximada',
      source: 'CEP',
      coordinate_origin: 'CEP reutilizado',
      resolved_street: extractStreetReference(prepared) || null,
      resolved_zip_code: zipEntry.zip_code,
      resolved_neighborhood: prepared.neighborhood || zipEntry.neighborhood,
      resolved_city: prepared.city || zipEntry.city,
      confidence_level: 'medium',
    },
  };
}

function updateGeocodeBatchStats(stats: GeocodeBatchStats, result: GeocodeAttemptResult) {
  if (result.status !== 'found' && result.status !== 'dubious') return;

  const strategyKey = result.candidate?.strategy_key ?? result.strategy_key;
  stats.successful += 1;

  if (result.status === 'found') {
    stats.direct_found += 1;
    return;
  }

  if (strategyKey === 'street_lookup') {
    stats.recovered_by_street_lookup += 1;
    stats.recovered_by_fallback += 1;
    return;
  }
  if (strategyKey === 'reused_street') {
    stats.recovered_by_street_reuse += 1;
    stats.recovered_by_fallback += 1;
    return;
  }
  if (strategyKey === 'reused_zip') {
    stats.recovered_by_zip += 1;
    stats.recovered_by_fallback += 1;
    return;
  }
  if (strategyKey === 'approx_neighborhood_center') {
    stats.recovered_by_neighborhood_center += 1;
    stats.recovered_by_fallback += 1;
  }
}

function canApplyGeocodeResult(result: GeocodeAttemptResult, selection: GeocodeApplySelection) {
  if (!result.candidate) return false;
  const level = result.candidate.confidence_level;
  if (selection === 'all') return true;
  if (selection === 'high_medium') return level === 'high' || level === 'medium';
  return level === 'high';
}

async function geocodeAddressWithNominatim(input: Record<string, unknown>, context?: GeocodeProcessingContext | null) {
  const prepared = prepareGeocodeInput(input);
  const strategies = buildGeocodeStrategies();
  const executedSearchTerms = new Set<string>();
  let executedCalls = 0;
  let bestResult: GeocodeAttemptResult | null = null;

  for (const strategy of strategies) {
    const searchTerm = strategy.buildQuery(prepared);
    const normalizedSearchTerm = normalizeTextForMatch(searchTerm);
    if (!searchTerm || !normalizedSearchTerm || executedSearchTerms.has(normalizedSearchTerm)) continue;

    executedSearchTerms.add(normalizedSearchTerm);
    if (executedCalls > 0) {
      await sleep(GEOCODE_BATCH_DELAY_MS);
    }

    executedCalls += 1;
    const result = await searchGeocodeStrategy({
      ...prepared,
      strategyKey: strategy.key,
      strategyLabel: strategy.label,
      searchTerm,
      useBusinessName: strategy.key !== 'address_full' && strategy.key !== 'clean_address',
      useAddress: strategy.key === 'address_full' || strategy.key === 'clean_address',
    });

    bestResult = pickBetterGeocodeResult(bestResult, result);

    if (result.status === 'found') {
      rememberSuccessfulGeocodeContext(context, prepared, result);
      return result;
    }
  }

  const streetReference = extractStreetReference(prepared);
  if (streetReference) {
    if (executedCalls > 0) {
      await sleep(GEOCODE_BATCH_DELAY_MS);
    }

    const approxStreetResult = await searchGeocodeStrategy({
      ...prepared,
      strategyKey: 'street_lookup',
      strategyLabel: 'Rua localizada',
      searchTerm: buildSearchQuery([streetReference, prepared.neighborhood || 'Nova Terra', prepared.city || 'São José de Ribamar', prepared.state || 'MA']),
      useBusinessName: false,
      useAddress: true,
    });

    if (approxStreetResult.candidate) {
      const forcedScore = Math.min(Math.max(approxStreetResult.candidate.confidence_score, 0.7), 0.85);
      bestResult = pickBetterGeocodeResult(bestResult, {
        ...approxStreetResult,
        status: 'dubious',
        message: 'Localização aproximada a partir da rua localizada dentro de Nova Terra.',
        candidate: {
          ...approxStreetResult.candidate,
          confidence: 'dubious',
          confidence_score: forcedScore,
          strategy_key: 'street_lookup',
          strategy_label: 'Rua localizada',
          searched_address: approxStreetResult.address,
          location_type: 'Aproximada',
          source: 'Rua',
          coordinate_origin: 'Rua localizada',
          confidence_level: 'medium',
        },
      });
    }
  }

  if (context && streetReference) {
    const streetCacheKey = buildStreetCacheKey(streetReference, prepared.neighborhood, prepared.city);
    const streetEntry = streetCacheKey ? context.streets.get(streetCacheKey) || null : null;
    if (streetEntry) {
      bestResult = pickBetterGeocodeResult(bestResult, buildStreetReuseFallback(prepared, streetReference, streetEntry));
    }
  }

  if (context) {
    const zipCacheKey = buildZipCacheKey(prepared.zipCode, prepared.neighborhood, prepared.city);
    const zipEntry = zipCacheKey ? context.zips.get(zipCacheKey) || null : null;
    if (zipEntry) {
      bestResult = pickBetterGeocodeResult(bestResult, buildZipReuseFallback(prepared, zipEntry));
    }
  }

  if (bestResult && bestResult.candidate) {
    return bestResult;
  }

  if (prepared.businessName || prepared.address || prepared.cleanedAddress || prepared.neighborhood || prepared.city || prepared.state) {
    return buildNeighborhoodCenterFallback(prepared);
  }

  return {
    status: 'not_found' as const,
    message: 'Nenhuma coordenada possível para este cadastro.',
    address: buildBusinessAddressFromParts(input),
    strategy_key: undefined,
    strategy_label: undefined,
    candidate: null,
  };
}

function isValidCoordinate(value: unknown): value is number | string {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string' && value.trim() === '') return false;
  return Number.isFinite(Number(value));
}

function parseBatchOffset(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.floor(value);
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return 0;
}

function normalizeReviewStatus(value: unknown): ReviewStatus | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return REVIEW_STATUS_VALUES.includes(normalized as ReviewStatus) ? (normalized as ReviewStatus) : null;
}

function normalizeBusinessEventType(value: unknown): BusinessEventType | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return BUSINESS_EVENT_TYPES.includes(normalized as BusinessEventType) ? (normalized as BusinessEventType) : null;
}

function mapReviewRecord(record: unknown) {
  const rr = record as Record<string, unknown>;
  const content = typeof rr.content === 'string' ? rr.content : typeof rr.comment === 'string' ? rr.comment : '';
  const userIdValue = typeof rr.user_id === 'string' ? rr.user_id : typeof rr.profile_id === 'string' ? rr.profile_id : null;
  const authorName =
    typeof rr.author_name === 'string' && rr.author_name.trim().length > 0
      ? rr.author_name
      : typeof (rr.user as { username?: unknown; name?: unknown } | undefined)?.username === 'string'
        ? String((rr.user as { username?: unknown }).username)
        : typeof (rr.user as { name?: unknown } | undefined)?.name === 'string'
          ? String((rr.user as { name?: unknown }).name)
          : null;
  const status = normalizeReviewStatus(rr.status);

  return { ...rr, content, user_id: userIdValue, author_name: authorName, status };
}

async function attachBusinessReviewMetricsAndSort(supabase: ReturnType<typeof getSupabaseAdmin>, businesses: unknown[]) {
  const list = Array.isArray(businesses) ? (businesses as Array<Record<string, unknown>>) : [];
  if (!list.length) return list;

  const ids = list
    .map((b) => b?.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  if (!ids.length) return list;

  const { data, error } = await supabase
    .from('reviews')
    .select('business_id, rating')
    .in('business_id', ids)
    .eq('status', 'approved');

  if (error) {
    const missingColumns = findMissingColumns(error, ['status']);
    if (missingColumns.length > 0) {
      const e = new Error(missingColumnsMessage(missingColumns)) as Error & { statusCode?: number };
      e.statusCode = 500;
      throw e;
    }
    throw error;
  }

  const stats = new Map<string, { sum: number; count: number }>();
  for (const row of data || []) {
    const businessId = (row as { business_id?: unknown }).business_id;
    const rating = (row as { rating?: unknown }).rating;
    if (typeof businessId !== 'string' || !businessId) continue;
    const value = typeof rating === 'number' && Number.isFinite(rating) ? rating : null;
    if (value == null) continue;
    const current = stats.get(businessId) || { sum: 0, count: 0 };
    current.sum += value;
    current.count += 1;
    stats.set(businessId, current);
  }

  const withMetrics = list.map((business, index) => {
    const id = typeof business?.id === 'string' ? business.id : '';
    const s = id ? stats.get(id) : null;
    const count = s?.count || 0;
    const avg = count > 0 ? s!.sum / count : null;
    const score = avg != null ? avg * Math.log10(count + 1) : 0;

    return {
      ...business,
      rating: avg != null ? avg : null,
      review_count: count > 0 ? count : 0,
      rating_score: score,
      __original_index: index,
    };
  });

  withMetrics.sort((a, b) => {
    const aCount = typeof a.review_count === 'number' ? a.review_count : 0;
    const bCount = typeof b.review_count === 'number' ? b.review_count : 0;
    const aHas = aCount > 0;
    const bHas = bCount > 0;
    if (aHas !== bHas) return aHas ? -1 : 1;

    const aScore = typeof a.rating_score === 'number' && Number.isFinite(a.rating_score) ? a.rating_score : 0;
    const bScore = typeof b.rating_score === 'number' && Number.isFinite(b.rating_score) ? b.rating_score : 0;
    if (bScore !== aScore) return bScore - aScore;

    const aAvg = typeof a.rating === 'number' && Number.isFinite(a.rating) ? a.rating : 0;
    const bAvg = typeof b.rating === 'number' && Number.isFinite(b.rating) ? b.rating : 0;
    if (bAvg !== aAvg) return bAvg - aAvg;

    if (bCount !== aCount) return bCount - aCount;

    const aIdx = typeof a.__original_index === 'number' ? a.__original_index : 0;
    const bIdx = typeof b.__original_index === 'number' ? b.__original_index : 0;
    return aIdx - bIdx;
  });

  return withMetrics.map((b) => {
    const { __original_index, ...rest } = b as Record<string, unknown>;
    return rest;
  });
}

function getPathSegments(req: ApiRequest): string[] {
  const raw = req.query?.path;
  if (!raw) {
    const url = typeof req.url === 'string' ? req.url : '';
    const pathname = url.split('?')[0] || '';
    const normalized = pathname.startsWith('/api/') ? pathname.slice('/api/'.length) : pathname === '/api' ? '' : pathname.replace(/^\//, '');
    if (!normalized) return [];
    return normalized.split('/').filter(Boolean);
  }
  if (Array.isArray(raw)) return raw.flatMap((v) => (typeof v === 'string' ? v.split('/').filter(Boolean) : []));
  if (typeof raw === 'string') return raw.split('/').filter(Boolean);
  return [];
}

function getQuery(req: ApiRequest, key: string): string | undefined {
  const v = req.query?.[key];
  if (Array.isArray(v)) return typeof v[0] === 'string' ? v[0] : undefined;
  return typeof v === 'string' ? v : undefined;
}

function normalizeBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'sim', 'y', 'on'].includes(v)) return true;
    if (['false', '0', 'no', 'nao', 'não', 'n', 'off'].includes(v)) return false;
  }
  return undefined;
}

function extractStoragePathFromPublicUrl(url: unknown, bucket: string): string | null {
  if (typeof url !== 'string' || !url) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const index = url.indexOf(marker);
  if (index === -1) return null;
  const rawPath = url.slice(index + marker.length).split('?')[0];
  if (!rawPath) return null;
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return rawPath;
  }
}

function resolveImageStoragePath(rawId: string, imageUrl: string | null, bucket: string): string | null {
  const fromUrl = extractStoragePathFromPublicUrl(imageUrl, bucket);
  if (fromUrl) return fromUrl;
  // Id sintético gerado pela listagem direta do Storage: `${businessId}:${fileName}:${index}`.
  const parts = rawId.split(':');
  if (parts.length >= 3) {
    const businessId = parts[0];
    const fileName = parts.slice(1, -1).join(':');
    if (isValidUuid(businessId) && fileName) return `businesses/${businessId}/${fileName}`;
  }
  return null;
}

/**
 * Indica se o caminho informado corresponde à imagem de capa ou ao logo do
 * negócio. Nesses casos o arquivo NÃO deve ser removido pela limpeza da galeria.
 */
async function isBusinessCoverOrLogoPath(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  businessId: string | null,
  storagePath: string,
  bucket: string,
): Promise<boolean> {
  if (!businessId || !isValidUuid(businessId)) return false;
  const { data } = await supabase.from('businesses').select('image_url, logo_url').eq('id', businessId).maybeSingle();
  if (!data) return false;
  const coverPath = extractStoragePathFromPublicUrl((data as { image_url?: unknown }).image_url, bucket);
  const logoPath = extractStoragePathFromPublicUrl((data as { logo_url?: unknown }).logo_url, bucket);
  return storagePath === coverPath || storagePath === logoPath;
}

export function isMissingColumnError(error: unknown, columnName: string): boolean {
  const message = typeof (error as { message?: unknown })?.message === 'string' ? (error as { message: string }).message : '';
  if (!message) return false;
  const msg = message.toLowerCase();
  const col = columnName.toLowerCase();
  const escapedCol = col.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  if (msg.includes(`column "${col}" does not exist`)) return true;
  if (msg.includes(`could not find the '${col}' column`)) return true;
  if (msg.includes(`could not find the "${col}" column`)) return true;
  if (msg.includes('schema cache') && msg.includes('could not find') && msg.includes(col)) return true;

  // PostgREST devolve a coluna qualificada, sem aspas: "column <[schema.]tabela>.<coluna> does not exist".
  // O regex exige o token exato da coluna antes de "does not exist" para não confundir nomes parecidos.
  const qualifiedMissingColumn = new RegExp(`column\\s+(?:[\\w"]+\\s*\\.\\s*)*"?${escapedCol}"?\\s+does not exist`);
  if (qualifiedMissingColumn.test(msg)) return true;

  return false;
}

type ProfileRow = { role?: string | null; username?: string | null; status?: string | null };
type ProfileQueryResult = { data: ProfileRow | null; error: unknown };

/**
 * Resolve o perfil do usuário no login tolerando a ausência da coluna `status`
 * em bases legadas. A consulta principal inclui `status`; se o erro indicar
 * especificamente que a coluna não existe, a consulta é refeita sem ela.
 * Qualquer outra falha é propagada como erro (o login não é concluído).
 */
export async function resolveLoginProfile(
  fullResult: ProfileQueryResult,
  fetchLegacyProfile: () => PromiseLike<ProfileQueryResult>,
): Promise<{ profile: ProfileRow | null; error: unknown }> {
  if (!fullResult.error) {
    return { profile: fullResult.data ?? null, error: null };
  }
  if (isMissingColumnError(fullResult.error, 'status')) {
    const legacy = await fetchLegacyProfile();
    return { profile: legacy.data ?? null, error: legacy.error ?? null };
  }
  return { profile: null, error: fullResult.error };
}

function findMissingColumns(error: unknown, columns: string[]): string[] {
  const unique = Array.from(new Set(columns)).filter((c) => typeof c === 'string' && c.length > 0);
  return unique.filter((c) => isMissingColumnError(error, c));
}

function missingColumnsMessage(columns: string[]): string {
  const list = columns.join(', ');
  return `Colunas ausentes no banco: ${list}. Execute o SQL de migração no Supabase SQL Editor e tente novamente.`;
}

type SupabaseErrorLike = {
  message: string;
  details?: string | null;
  hint?: string | null;
  code?: string | null;
};

function normalizeSupabaseError(error: unknown): SupabaseErrorLike | null {
  const e = error as Partial<SupabaseErrorLike> | null | undefined;
  if (!e || typeof e.message !== 'string') return null;
  return {
    message: e.message,
    details: typeof e.details === 'string' ? e.details : null,
    hint: typeof e.hint === 'string' ? e.hint : null,
    code: typeof e.code === 'string' ? e.code : null,
  };
}

function supabaseErrorResponse(error: unknown) {
  const e = normalizeSupabaseError(error);
  const code = e?.code || null;
  const message = e?.message || 'Erro no Supabase';
  const details = e?.details || null;
  const hint = e?.hint || null;

  const status =
    code === '42501' ? 403 :
      code === '42P01' ? 500 :
        code === '23503' ? 400 :
          500;

  const userMessage =
    code === '42501' ? 'Acesso negado por políticas de segurança (RLS).' :
      code === '42P01' ? 'Tabela não encontrada no banco.' :
        message;

  return { status, body: { success: false, message: userMessage, error: { code, message, details, hint } } };
}

async function parseMultipart(req: ApiRequest): Promise<{ fields: Record<string, string>; file: { filename: string; mimeType: string; buffer: Buffer } }> {
  return new Promise((resolve, reject) => {
    const bb = Busboy({ headers: req.headers, limits: { fileSize: 10 * 1024 * 1024 } });

    const fields: Record<string, string> = {};
    const fileBuffer: Buffer[] = [];
    let filename = 'image.jpg';
    let mimeType = 'image/jpeg';

    bb.on('field', (name: string, value: string) => {
      fields[name] = value;
    });

    bb.on(
      'file',
      (
        _name: string,
        file: NodeJS.ReadableStream,
        info: { filename: string; mimeType: string; encoding: string }
      ) => {
        filename = info.filename || filename;
        mimeType = info.mimeType || mimeType;
        file.on('data', (data: Buffer) => fileBuffer.push(data));
      }
    );

    bb.on('error', reject);
    bb.on('finish', () => {
      const buffer = Buffer.concat(fileBuffer);
      if (!buffer.length) return reject(new Error('Arquivo não encontrado'));
      resolve({ fields, file: { filename, mimeType, buffer } });
    });

    req.pipe(bb);
  });
}

function normalizeBusinessUpdatePayload(body: unknown): Record<string, unknown> {
  const b = (body && typeof body === 'object' ? (body as Record<string, unknown>) : {}) as Record<string, unknown>;

  const payload: Record<string, unknown> = {};
  const allowedKeys = [
    'main_product',
    'name',
    'description',
    'address',
    'delivery',
    'phone',
    'whatsapp',
    'email',
    'website',
    'instagram',
    'facebook',
    'other_social',
    'category_id',
    'subcategory_id',
    'status',
    'image_url',
    'logo_url',
    'neighborhood',
    'city',
    'state',
    'zip_code',
    'latitude',
    'longitude',
    'opening_hours',
  ] as const;

  for (const key of allowedKeys) {
    if (key in b) payload[key] = b[key];
  }

  if (!('main_product' in payload) && typeof b.mainProduct === 'string') payload.main_product = b.mainProduct;
  if (!('other_social' in payload) && typeof b.otherSocial === 'string') payload.other_social = b.otherSocial;
  if (!('opening_hours' in payload) && typeof b.openingHours === 'string') payload.opening_hours = b.openingHours;
  if ('delivery' in payload) {
    const normalized = normalizeBoolean(payload.delivery);
    if (typeof normalized !== 'undefined') payload.delivery = normalized;
  } else if (typeof b.hasDelivery !== 'undefined' || typeof b.has_delivery !== 'undefined') {
    const normalized = normalizeBoolean(b.hasDelivery ?? b.has_delivery);
    if (typeof normalized !== 'undefined') payload.delivery = normalized;
  }

  const category = b.category;
  if (!payload.category_id && typeof category === 'string') payload.category_id = category;
  if (!payload.category_id && category && typeof category === 'object') {
    const categoryId = (category as Record<string, unknown>).id;
    if (typeof categoryId === 'string') payload.category_id = categoryId;
  }

  const subcategory = b.subcategory;
  if (!payload.subcategory_id && typeof subcategory === 'string') payload.subcategory_id = subcategory;
  if (!payload.subcategory_id && subcategory && typeof subcategory === 'object') {
    const subcategoryId = (subcategory as Record<string, unknown>).id;
    if (typeof subcategoryId === 'string') payload.subcategory_id = subcategoryId;
  }

  return payload;
}

// ---------------------------------------------------------------------------
// Modulo de Estatisticas e Relatorios (Fases 2-4 e 7)
// Helpers de leitura/agregacao. Toda a orquestracao permanece neste dispatcher.
// ---------------------------------------------------------------------------

const STATISTICS_MAX_ROWS = 50000;
const STATISTICS_PAGE_SIZE = 1000;
const STATISTICS_BUSINESS_LIMIT = 1000;
const STATISTICS_SHARE_LIST_LIMIT = 200;
const STATISTICS_SHARE_TOKEN_MIN_LENGTH = 20;

type StatisticsBusinessLite = {
  id: string;
  name: string;
  status: string | null;
  logo_url: string | null;
  category: string | null;
};

type StatisticsComparison = {
  current: number;
  previous: number | null;
  absolute: number | null;
  percentage: number | null;
  hasComparison: boolean;
};

function buildStatisticsComparison(current: number, previous: number | null): StatisticsComparison {
  const hasComparison = previous !== null && previous > 0;
  const absolute = previous !== null ? current - previous : null;
  const percentage = hasComparison && previous ? ((current - previous) / previous) * 100 : null;
  return { current, previous: previous ?? null, absolute, percentage, hasComparison };
}

type FetchAllRowsResult<T> = { rows: T[]; truncated: boolean };

/**
 * Pagina consultas grandes em lotes para nao sobrecarregar a API do Supabase.
 *
 * Retorna `truncated: true` quando o volume de linhas atinge o teto
 * (`maxRows`), sinalizando que existem registros nao lidos. Nesse caso os
 * agregados sao PARCIAIS e a interface deve avisar o administrador — nunca
 * apresentar o parcial como se fosse o total.
 */
async function fetchAllRows<T>(
  buildPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  maxRows: number = STATISTICS_MAX_ROWS,
): Promise<FetchAllRowsResult<T>> {
  const rows: T[] = [];
  let from = 0;
  while (rows.length < maxRows) {
    const to = Math.min(from + STATISTICS_PAGE_SIZE - 1, maxRows - 1);
    const { data, error } = await buildPage(from, to);
    if (error) throw error;
    const batch = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < STATISTICS_PAGE_SIZE) return { rows, truncated: false };
    from += STATISTICS_PAGE_SIZE;
  }

  // Atingiu o teto em uma pagina cheia: confirma se ha registros alem do limite.
  const probe = await buildPage(maxRows, maxRows);
  if (probe.error) throw probe.error;
  const truncated = Array.isArray(probe.data) && probe.data.length > 0;
  return { rows, truncated };
}

type StatisticsFilters = { fromIso: string | null; toIso: string | null; businessId?: string };

function normalizeEventRow(row: Record<string, unknown>): EventRow {
  return {
    business_id: typeof row.business_id === 'string' ? row.business_id : '',
    event_type: typeof row.event_type === 'string' ? row.event_type : '',
    visitor_id: typeof row.visitor_id === 'string' && row.visitor_id ? row.visitor_id : null,
    source: typeof row.source === 'string' ? row.source : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
  };
}

/**
 * Le eventos do periodo. Tolera a ausencia da coluna `visitor_id` (migration
 * ainda nao aplicada) repetindo a consulta sem ela — os totais continuam
 * corretos e os visitantes unicos apenas ficam indisponiveis.
 */
async function fetchStatisticsEventRows(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  filters: StatisticsFilters,
): Promise<FetchAllRowsResult<EventRow>> {
  const make = (includeVisitor: boolean) => (from: number, to: number) => {
    // Lista de colunas como LITERAL direto: o parser de tipos do Supabase
    // resolve as colunas em tempo de compilacao. Variavel do tipo `string`
    // faria o parser falhar (ParserError) e quebraria o contrato de
    // `fetchAllRows` (data tipado como erro em vez do registro).
    const base = includeVisitor
      ? supabase.from('business_events').select('business_id, event_type, visitor_id, source, created_at')
      : supabase.from('business_events').select('business_id, event_type, source, created_at');
    let q = base.order('created_at', { ascending: true }).range(from, to);
    if (filters.fromIso) q = q.gte('created_at', filters.fromIso);
    if (filters.toIso) q = q.lte('created_at', filters.toIso);
    if (filters.businessId) q = q.eq('business_id', filters.businessId);
    return q;
  };

  try {
    const result = await fetchAllRows<Record<string, unknown>>(make(true));
    return { rows: result.rows.map(normalizeEventRow), truncated: result.truncated };
  } catch (error) {
    if (!isMissingColumnError(error, 'visitor_id')) throw error;
    const result = await fetchAllRows<Record<string, unknown>>(make(false));
    return {
      rows: result.rows.map((row) => normalizeEventRow({ ...row, visitor_id: null })),
      truncated: result.truncated,
    };
  }
}

/** Le apenas avaliacoes com status `approved`. */
async function fetchStatisticsReviewRows(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  filters: StatisticsFilters,
): Promise<FetchAllRowsResult<ReviewRow>> {
  try {
    const result = await fetchAllRows<Record<string, unknown>>((from, to) => {
      let q = supabase
        .from('reviews')
        .select('business_id, rating, created_at')
        .eq('status', 'approved')
        .order('created_at', { ascending: true })
        .range(from, to);
      if (filters.fromIso) q = q.gte('created_at', filters.fromIso);
      if (filters.toIso) q = q.lte('created_at', filters.toIso);
      if (filters.businessId) q = q.eq('business_id', filters.businessId);
      return q;
    });

    return {
      rows: result.rows
        .map((row) => ({
          business_id: typeof row.business_id === 'string' ? row.business_id : '',
          rating: typeof row.rating === 'number' ? row.rating : Number.NaN,
          created_at: typeof row.created_at === 'string' ? row.created_at : '',
        }))
        .filter((row) => row.business_id.length > 0),
      truncated: result.truncated,
    };
  } catch (error) {
    const missingColumns = findMissingColumns(error, ['status']);
    if (missingColumns.length > 0) {
      const e = new Error(missingColumnsMessage(missingColumns)) as Error & { statusCode?: number };
      e.statusCode = 500;
      throw e;
    }
    throw error;
  }
}

function normalizeBusinessLite(row: Record<string, unknown>): StatisticsBusinessLite {
  const categoryRaw = row.category as { name?: unknown } | { name?: unknown }[] | null | undefined;
  const categoryName = Array.isArray(categoryRaw) ? categoryRaw[0]?.name : categoryRaw?.name;
  return {
    id: typeof row.id === 'string' ? row.id : '',
    name: typeof row.name === 'string' ? row.name : 'Estabelecimento',
    status: typeof row.status === 'string' ? row.status : null,
    logo_url: typeof row.logo_url === 'string' ? row.logo_url : null,
    category: typeof categoryName === 'string' ? categoryName : null,
  };
}

async function fetchStatisticsBusinesses(
  supabase: ReturnType<typeof getSupabaseAdmin>,
): Promise<StatisticsBusinessLite[]> {
  const { data, error } = await supabase
    .from('businesses')
    .select('id, name, status, logo_url, category:categories(name)')
    .order('name', { ascending: true })
    .limit(STATISTICS_BUSINESS_LIMIT);

  if (error) throw error;

  return (data || [])
    .map((row) => normalizeBusinessLite(row as Record<string, unknown>))
    .filter((business) => business.id.length > 0);
}

async function fetchStatisticsBusinessById(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  id: string,
): Promise<StatisticsBusinessLite | null> {
  const { data, error } = await supabase
    .from('businesses')
    .select('id, name, status, logo_url, category:categories(name)')
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return normalizeBusinessLite(data as Record<string, unknown>);
}

async function loadStatisticsMetrics(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  period: ResolvedPeriod,
  businessId?: string,
) {
  const [eventsResult, reviewsResult] = await Promise.all([
    fetchStatisticsEventRows(supabase, { fromIso: period.fromIso, toIso: period.toIso, businessId }),
    fetchStatisticsReviewRows(supabase, { fromIso: period.fromIso, toIso: period.toIso, businessId }),
  ]);

  return {
    events: eventsResult.rows,
    reviews: reviewsResult.rows,
    truncated: eventsResult.truncated || reviewsResult.truncated,
    eventMetrics: aggregateEventMetrics(eventsResult.rows),
    reviewMetrics: aggregateReviewMetrics(reviewsResult.rows),
  };
}

const ALL_TIME_PERIOD: ResolvedPeriod = {
  preset: 'all',
  fromKey: null,
  toKey: null,
  fromIso: null,
  toIso: null,
  granularity: 'month',
};

function formatDateKeyLabel(dateKey: string): string {
  const [year, month, day] = dateKey.split('-');
  return `${day}/${month}/${year}`;
}

function formatPeriodLabel(period: ResolvedPeriod): string {
  if (!period.fromKey || !period.toKey) return 'Todo o período';
  if (period.fromKey === period.toKey) return formatDateKeyLabel(period.fromKey);
  return `${formatDateKeyLabel(period.fromKey)} a ${formatDateKeyLabel(period.toKey)}`;
}

function serializePeriod(period: ResolvedPeriod) {
  return {
    preset: period.preset,
    from: period.fromKey,
    to: period.toKey,
    fromIso: period.fromIso,
    toIso: period.toIso,
    granularity: period.granularity,
    label: formatPeriodLabel(period),
  };
}

function serializeEventMetrics(metrics: GroupedEventMetrics) {
  return {
    views: metrics.views,
    whatsapp: metrics.whatsapp,
    phone: metrics.phone,
    shares: metrics.shares,
    favorites: metrics.favorites,
    mapClicks: metrics.mapClicks,
    uniqueVisitors: metrics.uniqueVisitors,
  };
}

function serializeReviewMetrics(metrics: GroupedReviewMetrics) {
  return {
    count: metrics.count,
    average: metrics.average,
    distribution: metrics.distribution,
  };
}

function serializeSources(metrics: GroupedEventMetrics) {
  return Array.from(metrics.bySource.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count);
}

function rankBusinessesBy(
  byBusiness: GroupedEventMetrics['byBusiness'],
  getValue: (record: { views: number; whatsapp: number; visitors: Set<string> }) => number,
  nameById: Map<string, StatisticsBusinessLite>,
  limit = 10,
) {
  return Array.from(byBusiness.entries())
    .map(([id, record]) => ({
      id,
      name: nameById.get(id)?.name || 'Estabelecimento',
      value: getValue(record),
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

function mapShareRecord(row: Record<string, unknown>) {
  return {
    id: typeof row.id === 'string' ? row.id : '',
    business_id: typeof row.business_id === 'string' ? row.business_id : '',
    created_by: typeof row.created_by === 'string' ? row.created_by : null,
    period_start: typeof row.period_start === 'string' ? row.period_start : null,
    period_end: typeof row.period_end === 'string' ? row.period_end : null,
    period_preset: typeof row.period_preset === 'string' ? row.period_preset : null,
    granularity: typeof row.granularity === 'string' ? row.granularity : null,
    selected_metrics: normalizeSelectedMetrics(row.selected_metrics),
    expires_at: typeof row.expires_at === 'string' ? row.expires_at : null,
    revoked_at: typeof row.revoked_at === 'string' ? row.revoked_at : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : null,
  };
}

export default async function handler(req: ApiRequest, res: ServerResponse) {
  const segments = getPathSegments(req);
  const [resource, a, b] = segments;

  try {
    if (segments.length === 1 && resource === 'health') {
      if (req.method !== 'GET') return methodNotAllowed(res);
      return json(res, 200, { success: true, status: 'ok', timestamp: new Date().toISOString() });
    }

    if (resource === 'auth') {
      if (a === 'login' && req.method !== 'POST') return methodNotAllowed(res);
      if (a === 'logout' && req.method !== 'POST') return methodNotAllowed(res);
      if (a === 'verify' && req.method !== 'POST') return methodNotAllowed(res);
      if (a === 'refresh' && req.method !== 'POST') return methodNotAllowed(res);
      if (a === 'register' && req.method !== 'POST') return methodNotAllowed(res);
      if (a === 'bootstrap-admin' && req.method !== 'POST') return methodNotAllowed(res);
      if (a === 'profile' && req.method !== 'PUT') return methodNotAllowed(res);
      if (a === 'account' && req.method !== 'PATCH') return methodNotAllowed(res);

      if (a === 'login' && req.method === 'POST') {
        const body = await readJson(req);
        const email = body?.email;
        const password = body?.password;
        if (!email || !password) return json(res, 400, { success: false, message: 'Email e senha são obrigatórios' });

        const supabaseAnon = getSupabaseAnon();
        const { data, error } = await supabaseAnon.auth.signInWithPassword({ email, password });
        if (error || !data.session || !data.user) return json(res, 401, { success: false, message: 'Credenciais inválidas' });

        const supabaseAdmin = getSupabaseAdmin();
        const profileResFull = await supabaseAdmin.from('profiles').select('role, username, status').eq('id', data.user.id).maybeSingle();
        const { profile, error: profileError } = await resolveLoginProfile(
          profileResFull,
          () => supabaseAdmin.from('profiles').select('role, username').eq('id', data.user.id).maybeSingle(),
        );

        if (profileError) {
          return json(res, 500, { success: false, message: 'Não foi possível carregar o perfil do usuário.' });
        }
        if (profile?.status && profile.status !== 'active') {
          return json(res, 403, { success: false, message: 'Conta suspensa ou encerrada. Procure o canal de privacidade para regularizar.' });
        }

        const user = {
          id: data.user.id,
          email: data.user.email,
          username: profile?.username || data.user.email?.split('@')[0] || 'user',
          role: resolveEffectiveRole(profile?.role, data.user.email),
        };

        return json(res, 200, {
          success: true,
          token: data.session.access_token,
          data: { token: data.session.access_token, refreshToken: data.session.refresh_token, user },
        });
      }

      if (a === 'logout' && req.method === 'POST') {
        return json(res, 200, { success: true });
      }

      if (a === 'verify' && req.method === 'POST') {
        const body = await readJson(req);
        const token = body?.token;
        if (!token || typeof token !== 'string') return json(res, 400, { success: false, message: 'token é obrigatório' });

        const supabaseAnon = getSupabaseAnon();
        const { data, error } = await supabaseAnon.auth.getUser(token);
        if (error || !data?.user) return json(res, 401, { success: false, message: 'Token inválido' });
        return json(res, 200, { success: true });
      }

      if (a === 'refresh' && req.method === 'POST') {
        const body = await readJson(req);
        const refreshToken = body?.refreshToken;
        if (!refreshToken || typeof refreshToken !== 'string') return json(res, 400, { success: false, message: 'refreshToken é obrigatório' });

        const supabaseUrl = requireEnv('SUPABASE_URL');
        const anonKey = requireEnv('SUPABASE_ANON_KEY');

        const resp = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST',
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });

        if (!resp.ok) return json(res, 401, { success: false, message: 'Refresh token inválido' });
        const payload = (await resp.json()) as {
          access_token?: string;
          refresh_token?: string;
          user?: { id?: string; email?: string };
        };

        const accessToken = payload?.access_token;
        const newRefreshToken = payload?.refresh_token;
        const userId = payload?.user?.id;
        if (!accessToken || !userId) return json(res, 500, { success: false, message: 'Resposta inválida do Supabase' });

        const supabaseAdmin = getSupabaseAdmin();
        const profileRes = await supabaseAdmin.from('profiles').select('role, username').eq('id', userId).maybeSingle();

        const user = {
          id: userId,
          email: payload?.user?.email,
          username: profileRes.data?.username || payload?.user?.email?.split('@')[0] || 'user',
          role: resolveEffectiveRole(profileRes.data?.role, payload?.user?.email),
        };

        return json(res, 200, {
          success: true,
          token: accessToken,
          data: { token: accessToken, refreshToken: newRefreshToken || refreshToken, user },
        });
      }

      if (a === 'profile' && req.method === 'PUT') {
        const user = await requireAuth(req);
        const body = await readJson(req);
        const allowed: { username?: string; role?: string } = {};
        if (typeof body.username === 'string') allowed.username = body.username;
        if (typeof body.role === 'string') {
          requireRole(user, ['admin']);
          allowed.role = body.role;
        }

        const supabaseAdmin = getSupabaseAdmin();
        const { data, error } = await supabaseAdmin
          .from('profiles')
          .upsert([{ id: user.id, ...allowed }], { onConflict: 'id' })
          .select('id, username, role')
          .single();

        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true, data });
      }

      if (a === 'register' && req.method === 'POST') {
        const requester = await requireAuth(req);
        requireRole(requester, ['admin']);

        const body = await readJson(req);
        const email = body?.email;
        const password = body?.password;
        const username = body?.username;
        const role = body?.role;
        if (!email || !password) return json(res, 400, { success: false, message: 'email e password são obrigatórios' });

        const supabaseAdmin = getSupabaseAdmin();
        const createRes = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true });
        if (createRes.error || !createRes.data?.user) {
          return json(res, 500, { success: false, message: createRes.error?.message || 'Falha ao criar usuário' });
        }

        const userId = createRes.data.user.id;
        const profileRes = await supabaseAdmin
          .from('profiles')
          .upsert(
            [
              {
                id: userId,
                username: typeof username === 'string' ? username : String(email).split('@')[0],
                role: typeof role === 'string' ? role : 'user',
              },
            ],
            { onConflict: 'id' }
          )
          .select('id, username, role')
          .single();

        if (profileRes.error) return json(res, 500, { success: false, message: profileRes.error.message });
        return json(res, 201, { success: true, data: { user: profileRes.data } });
      }

      if (a === 'bootstrap-admin' && req.method === 'POST') {
        const expected = process.env.BOOTSTRAP_ADMIN_TOKEN;
        if (!expected) return json(res, 500, { success: false, message: 'BOOTSTRAP_ADMIN_TOKEN não configurado' });

        const body = await readJson(req);
        const provided =
          (typeof body?.token === 'string' ? body.token : null) ||
          (typeof req.headers?.['x-bootstrap-token'] === 'string' ? req.headers['x-bootstrap-token'] : null) ||
          (typeof req.headers?.['X-Bootstrap-Token'] === 'string' ? req.headers['X-Bootstrap-Token'] : null);

        if (!provided || provided !== expected) return json(res, 401, { success: false, message: 'Unauthorized' });

        const email = body?.email;
        const password = body?.password;
        const username = body?.username;
        if (!email || !password) return json(res, 400, { success: false, message: 'email e password são obrigatórios' });

        const supabaseAdmin = getSupabaseAdmin();
        const adminsCountRes = await supabaseAdmin
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'admin');

        if (adminsCountRes.error) return json(res, 500, { success: false, message: adminsCountRes.error.message });
        if ((adminsCountRes.count || 0) > 0) return json(res, 409, { success: false, message: 'Admin já configurado' });

        const createRes = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true });
        if (createRes.error || !createRes.data?.user) {
          return json(res, 500, { success: false, message: createRes.error?.message || 'Falha ao criar usuário' });
        }

        const userId = createRes.data.user.id;
        const profileRes = await supabaseAdmin
          .from('profiles')
          .upsert(
            [
              {
                id: userId,
                username: typeof username === 'string' ? username : String(email).split('@')[0],
                role: 'admin',
              },
            ],
            { onConflict: 'id' }
          )
          .select('id, username, role')
          .single();

        if (profileRes.error) return json(res, 500, { success: false, message: profileRes.error.message });
        return json(res, 201, { success: true, data: { user: profileRes.data } });
      }

      // Encerramento seguro de conta: suspende/desativa/encerra/reativa o perfil
      // SEM apagar o usuário de autenticação nem dados associados.
      if (a === 'account' && b && req.method === 'PATCH') {
        const requester = await requireAuth(req);
        requireRole(requester, ['admin']);

        if (!isValidUuid(b)) return json(res, 400, { success: false, message: 'id inválido' });

        const body = await readJson(req);
        const action = typeof body?.action === 'string' ? body.action : '';
        const reasonRaw = typeof body?.reason === 'string' ? body.reason.trim() : '';
        const reason = reasonRaw ? reasonRaw.slice(0, 500) : null;

        const actionMap: Record<string, LifecycleState> = {
          suspend: 'suspended',
          deactivate: 'deactivated',
          close: 'closed',
          reactivate: 'active',
        };
        const nextState = actionMap[action];
        if (!nextState) {
          return json(res, 400, { success: false, message: `action inválida. Use: ${Object.keys(actionMap).join(', ')}` });
        }

        const now = new Date().toISOString();
        const payload: Record<string, unknown> = {
          status: nextState,
          lifecycle_updated_at: now,
          lifecycle_reason: nextState === 'active' ? null : reason,
          closed_at: nextState === 'closed' ? now : null,
        };

        const supabaseAdmin = getSupabaseAdmin();
        const { data, error } = await supabaseAdmin
          .from('profiles')
          .update(payload)
          .eq('id', b)
          .select('id, username, role, status, lifecycle_updated_at, lifecycle_reason, closed_at')
          .single();

        if (error) {
          const missingColumns = findMissingColumns(error, Object.keys(payload));
          if (missingColumns.length > 0) {
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }
          return json(res, 500, { success: false, message: error.message });
        }

        return json(res, 200, { success: true, data });
      }
    }

    if (resource === 'categories') {
      const supabase = getSupabaseAdmin();

      if (!a && req.method === 'GET') {
        const onlyStandard = getQuery(req, 'standard') || getQuery(req, 'onlyStandard');
        const includeAll = getQuery(req, 'all');
        const { data, error } = await supabase.from('categories').select('*').order('name', { ascending: true });
        if (error) return json(res, 500, { success: false, message: error.message });
        const list = data || [];
        if (!onlyStandard || includeAll) return json(res, 200, { success: true, data: list });

        const byName = new Map<string, any>();
        for (const c of list) {
          const key = normalizeCategoryName((c as any)?.name);
          if (!STANDARD_CATEGORY_NAME_SET.has(key)) continue;
          if (!byName.has(key)) byName.set(key, c);
        }

        const standardized = STANDARD_CATEGORIES
          .map((c) => byName.get(normalizeCategoryName(c.name)))
          .filter(Boolean);

        return json(res, 200, { success: true, data: standardized });
      }

      if (a === 'standardize' && req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const body = await readJson(req);
        const action = body?.action;

        const { data, error } = await supabase.from('categories').select('*').order('name', { ascending: true });
        if (error) return json(res, 500, { success: false, message: error.message });
        const list = data || [];

        const byName = new Map<string, any>();
        for (const c of list) {
          const key = normalizeCategoryName((c as any)?.name);
          if (!byName.has(key)) byName.set(key, c);
        }

        if (action === 'create-missing') {
          const missing = STANDARD_CATEGORIES.filter((c) => !byName.has(normalizeCategoryName(c.name)));
          if (!missing.length) return json(res, 200, { success: true, data: { created: 0 } });

          const insertRes = await supabase.from('categories').insert(missing).select('*');
          if (insertRes.error) return json(res, 500, { success: false, message: insertRes.error.message });
          return json(res, 200, { success: true, data: { created: missing.length, inserted: insertRes.data || [] } });
        }

        if (action === 'delete-nonstandard') {
          const nonStandardIds = (list || [])
            .filter((c: any) => !STANDARD_CATEGORY_NAME_SET.has(normalizeCategoryName(c?.name)))
            .map((c: any) => c.id)
            .filter((id: any) => typeof id === 'string' && id.length > 0);

          if (!nonStandardIds.length) return json(res, 200, { success: true, data: { deleted: 0 } });

          const subsDel = await supabase.from('subcategories').delete().in('category_id', nonStandardIds);
          if (subsDel.error) return json(res, 500, { success: false, message: subsDel.error.message });

          const catDel = await supabase.from('categories').delete().in('id', nonStandardIds);
          if (catDel.error) return json(res, 500, { success: false, message: catDel.error.message });

          return json(res, 200, { success: true, data: { deleted: nonStandardIds.length } });
        }

        return json(res, 400, { success: false, message: 'action inválida' });
      }

      if (!a && req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);
        const body = await readJson(req);
        const name = body?.name;
        const icon = body?.icon;
        if (!name) return json(res, 400, { success: false, message: 'name é obrigatório' });

        const { data, error } = await supabase.from('categories').insert([{ name, icon: icon || null }]).select('*').single();
        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 201, { success: true, data });
      }

      if (a && req.method === 'PUT') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);
        const body = await readJson(req);
        const updatePayload: Record<string, unknown> = { ...(body as Record<string, unknown>) };
        delete updatePayload.id;
        const { data, error } = await supabase.from('categories').update(updatePayload).eq('id', a).select('*').single();
        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true, data });
      }

      if (a && req.method === 'DELETE') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);
        const { error } = await supabase.from('categories').delete().eq('id', a);
        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'subcategories') {
      const supabase = getSupabaseAdmin();

      if (!a && req.method === 'GET') {
        const category = getQuery(req, 'category');
        let q = supabase.from('subcategories').select('*, category:categories(id,name)').order('name', { ascending: true });
        if (category) q = q.eq('category_id', category);
        const { data, error } = await q;
        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true, data: data || [] });
      }

      if (a && req.method === 'GET') {
        const { data, error } = await supabase
          .from('subcategories')
          .select('*, category:categories(id,name)')
          .eq('category_id', a)
          .order('name', { ascending: true });
        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true, data: data || [] });
      }

      if (!a && req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);
        const body = await readJson(req);
        const name = body?.name;
        const categoryId = body?.category_id;
        if (!name || typeof name !== 'string') return json(res, 400, { success: false, message: 'name é obrigatório' });
        if (!categoryId || typeof categoryId !== 'string') return json(res, 400, { success: false, message: 'category_id é obrigatório' });

        const { data, error } = await supabase
          .from('subcategories')
          .insert([{ name, category_id: categoryId }])
          .select('*, category:categories(id,name)')
          .single();

        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 201, { success: true, data });
      }

      if (a && req.method === 'PUT') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);
        const body = await readJson(req);
        const updatePayload: Record<string, unknown> = { ...(body as Record<string, unknown>) };
        delete updatePayload.id;

        const { data, error } = await supabase
          .from('subcategories')
          .update(updatePayload)
          .eq('id', a)
          .select('*, category:categories(id,name)')
          .single();

        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true, data });
      }

      if (a && req.method === 'DELETE') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);
        const { error } = await supabase.from('subcategories').delete().eq('id', a);
        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'businesses') {
      const supabase = getSupabaseAdmin();
      const requester = await (async () => {
        const token = getBearerToken(req);
        if (!token) return null;
        try {
          return await requireAuthFromToken(token);
        } catch {
          return null;
        }
      })();
      const isAdmin = requester?.role === 'admin';

      if (a === 'geocode' && b === 'resolve' && req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const body = await readJson(req);
        const result = await geocodeAddressWithNominatim((body && typeof body === 'object' ? body : {}) as Record<string, unknown>);

        return json(res, 200, {
          success: true,
          data: {
            ...result,
            latitude: result.candidate?.lat ?? null,
            longitude: result.candidate?.lng ?? null,
            strategy_key: result.candidate?.strategy_key ?? result.strategy_key ?? null,
            strategy_label: result.candidate?.strategy_label ?? result.strategy_label ?? null,
            confidence_score: result.candidate?.confidence_score ?? null,
            confidence_level: result.candidate?.confidence_level ?? null,
            returned_name: result.candidate?.returned_name ?? null,
            location_type: result.candidate?.location_type ?? null,
            source: result.candidate?.source ?? null,
            distance_to_nova_terra_km: result.candidate?.distance_to_nova_terra_km ?? null,
          },
        });
      }

      if (a === 'geocode' && b === 'batch' && req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const body = await readJson(req);
        const mode = body?.mode === 'apply' ? 'apply' : 'dry-run';
        const applySelection = normalizeGeocodeApplySelection(body?.apply_selection);
        const processingContext = restoreGeocodeProcessingContext(body?.processing_state);
        const limitRaw = typeof body?.limit === 'number' ? body.limit : typeof body?.limit === 'string' ? Number.parseInt(body.limit, 10) : GEOCODE_BATCH_DEFAULT_LIMIT;
        const safeLimit =
          Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, GEOCODE_BATCH_MAX_LIMIT) : GEOCODE_BATCH_DEFAULT_LIMIT;
        const safeOffset = parseBatchOffset(body?.offset ?? body?.cursor);

        const query = supabase
          .from('businesses')
          .select('id, name, address, neighborhood, city, state, zip_code, latitude, longitude', { count: 'exact' })
          .or('latitude.is.null,longitude.is.null')
          .order('created_at', { ascending: false })
          .range(safeOffset, safeOffset + safeLimit - 1);

        const { data, error, count } = await query;

        if (error) return json(res, 500, { success: false, message: error.message });

        const items = Array.isArray(data) ? data : [];
        let processed = 0;
        const report = {
          mode,
          processed,
          totalRemaining: 0,
          found: [] as Array<Record<string, unknown>>,
          not_found: [] as Array<Record<string, unknown>>,
          dubious: [] as Array<Record<string, unknown>>,
          updated: [] as Array<Record<string, unknown>>,
          stats: createEmptyGeocodeBatchStats(),
          processing_state: serializeGeocodeProcessingContext(processingContext),
          apply_selection: applySelection,
          nextOffset: null as number | null,
          hasMore: false,
        };

        for (let index = 0; index < items.length; index += 1) {
          const business = items[index] as Record<string, unknown>;
          const hasCoords = isValidCoordinate(business.latitude) && isValidCoordinate(business.longitude);
          if (hasCoords) continue;

          processed += 1;
          const result = await geocodeAddressWithNominatim(business, processingContext);
          updateGeocodeBatchStats(report.stats, result);
          const baseEntry = {
            id: business.id,
            name: business.name,
            address: result.address,
            searched_address: result.address,
            strategy_key: result.candidate?.strategy_key ?? result.strategy_key ?? null,
            strategy_label: result.candidate?.strategy_label ?? result.strategy_label ?? null,
            latitude: result.candidate?.lat ?? null,
            longitude: result.candidate?.lng ?? null,
            display_name: result.candidate?.display_name ?? null,
            returned_name: result.candidate?.returned_name ?? null,
            confidence: result.candidate?.confidence ?? null,
            confidence_score: result.candidate?.confidence_score ?? null,
            confidence_level: result.candidate?.confidence_level ?? null,
            location_type: result.candidate?.location_type ?? null,
            source: result.candidate?.source ?? null,
            coordinate_origin: result.candidate?.coordinate_origin ?? mapStrategyToCoordinateOrigin(result.strategy_key),
            distance_to_nova_terra_km: result.candidate?.distance_to_nova_terra_km ?? null,
            message: result.message,
          };

          if (result.status === 'found') {
            report.found.push(baseEntry);
            if (mode === 'apply' && typeof business.id === 'string' && result.candidate && canApplyGeocodeResult(result, applySelection)) {
              const updateRes = await supabase
                .from('businesses')
                .update({ latitude: result.candidate.lat, longitude: result.candidate.lng })
                .eq('id', business.id)
                .is('latitude', null)
                .is('longitude', null)
                .select('id, name, latitude, longitude')
                .single();

              if (!updateRes.error && updateRes.data) {
                report.updated.push(updateRes.data as Record<string, unknown>);
              }
            }
          } else if (result.status === 'dubious') {
            report.dubious.push(baseEntry);
            if (mode === 'apply' && typeof business.id === 'string' && result.candidate && canApplyGeocodeResult(result, applySelection)) {
              const updateRes = await supabase
                .from('businesses')
                .update({ latitude: result.candidate.lat, longitude: result.candidate.lng })
                .eq('id', business.id)
                .is('latitude', null)
                .is('longitude', null)
                .select('id, name, latitude, longitude')
                .single();

              if (!updateRes.error && updateRes.data) {
                report.updated.push(updateRes.data as Record<string, unknown>);
              }
            }
          } else {
            report.not_found.push(baseEntry);
          }

          if (index < items.length - 1) {
            await sleep(GEOCODE_BATCH_DELAY_MS);
          }
        }

        const totalCandidates = typeof count === 'number' ? count : safeOffset + processed;
        const advanceBy = mode === 'apply' ? processed - report.updated.length : processed;
        const nextOffset = safeOffset + Math.max(advanceBy, 0);
        report.processed = processed;
        report.totalRemaining = Math.max(totalCandidates - (safeOffset + processed), 0);
        report.processing_state = serializeGeocodeProcessingContext(processingContext);
        report.nextOffset = report.totalRemaining > 0 ? nextOffset : null;
        report.hasMore = report.totalRemaining > 0;

        return json(res, 200, { success: true, data: report });
      }

      if (!a && req.method === 'GET') {
        const search = (getQuery(req, 'search') || '').trim();
        const hasSearchParam = search.length > 0;
        // Pesquisa exige no mínimo 2 caracteres após a normalização (acentos/pontuação/espaços).
        const hasSearch = foldForSearch(search).length >= 2;
        if (hasSearchParam && !hasSearch) return json(res, 200, { success: true, data: [] });
        const category = getQuery(req, 'category');
        const subcategory = getQuery(req, 'subcategory');
        const neighborhood = getQuery(req, 'neighborhood');
        const limitRaw = getQuery(req, 'limit');
        const limit = limitRaw ? Number.parseInt(limitRaw, 10) : null;

        const buildQuery = () => {
          let q = supabase
            .from('businesses')
            .select('*, category:categories(id,name), subcategory:subcategories(id,name)')
            .order('created_at', { ascending: false });
          if (!isAdmin) q = q.eq('status', 'active');
          if (category) q = q.eq('category_id', category);
          if (subcategory) q = q.eq('subcategory_id', subcategory);
          if (neighborhood) q = q.ilike('neighborhood', `%${neighborhood}%`);
          // Em buscas, o filtro textual e o ranking sao aplicados em memoria (tolerante a erros).
          if (hasSearch) q = q.limit(SEARCH_CANDIDATE_LIMIT);
          else if (Number.isFinite(limit) && (limit as number) > 0) q = q.limit(limit as number);
          return q;
        };

        const { data, error } = await buildQuery();

        if (error) return json(res, 500, { success: false, message: error.message });
        const list = Array.isArray(data) ? data : [];
        let sorted: Array<Record<string, unknown>> = !isAdmin
          ? await attachBusinessReviewMetricsAndSort(supabase, list)
          : (list as Array<Record<string, unknown>>);
        if (hasSearch) {
          sorted = rankBusinessesBySearch(sorted, search);
          if (Number.isFinite(limit) && (limit as number) > 0) sorted = sorted.slice(0, limit as number);
        }
        return json(res, 200, { success: true, data: sorted });
      }

      if (!a && req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);
        const body = await readJson(req);
        if (!body?.name) return json(res, 400, { success: false, message: 'name é obrigatório' });

        const delivery = normalizeBoolean(body.delivery ?? body.hasDelivery ?? body.has_delivery) ?? false;
        const openingHoursInput = body.opening_hours ?? body.openingHours ?? null;
        const openingHoursText = typeof openingHoursInput === 'string' ? openingHoursInput.trim() : null;
        const openingHoursJson =
          openingHoursText ? { description: openingHoursText } : openingHoursInput && typeof openingHoursInput === 'object' ? openingHoursInput : null;

        const insertPayloadBase = {
          name: body.name,
          main_product: typeof body.main_product === 'string' ? body.main_product : typeof body.mainProduct === 'string' ? body.mainProduct : null,
          description: body.description || '',
          address: body.address || '',
          delivery,
          phone: body.phone || '',
          whatsapp: body.whatsapp || null,
          email: body.email || '',
          website: body.website || null,
          instagram: body.instagram || null,
          facebook: body.facebook || null,
          other_social: body.other_social || body.otherSocial || null,
          category_id: body.category_id || null,
          subcategory_id: body.subcategory_id || null,
          status: body.status || 'pending',
          image_url: body.image_url || null,
          logo_url: body.logo_url || null,
          neighborhood: body.neighborhood || null,
          city: body.city || null,
          state: body.state || null,
          zip_code: body.zip_code || null,
          latitude: body.latitude || null,
          longitude: body.longitude || null,
        };

        const attemptInsert = async (payload: Record<string, unknown>) =>
          supabase.from('businesses').insert([payload]).select('*, category:categories(id,name), subcategory:subcategories(id,name)').single();

        const insertPayloadJson = { ...(insertPayloadBase as Record<string, unknown>), opening_hours: openingHoursJson };
        const insertPayloadText = { ...(insertPayloadBase as Record<string, unknown>), opening_hours: openingHoursText || null };

        let { data, error } = await attemptInsert(insertPayloadJson);

        if (error) {
          const missingColumns = findMissingColumns(error, Object.keys(insertPayloadJson));
          if (missingColumns.length > 0) {
            console.error('[businesses] missing columns', { missingColumns, error: normalizeSupabaseError(error) });
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }

          if (typeof openingHoursText === 'string' && insertPayloadText.opening_hours !== insertPayloadJson.opening_hours) {
            ({ data, error } = await attemptInsert(insertPayloadText));

            if (error) {
              const missingColumnsRetry = findMissingColumns(error, Object.keys(insertPayloadText));
              if (missingColumnsRetry.length > 0) {
                console.error('[businesses] missing columns', { missingColumns: missingColumnsRetry, error: normalizeSupabaseError(error) });
                return json(res, 500, { success: false, message: missingColumnsMessage(missingColumnsRetry), error: { missingColumns: missingColumnsRetry } });
              }
            }
          }
        }

        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 201, { success: true, data });
      }

      if (a === 'category' && b && req.method === 'GET') {
        let q = supabase
          .from('businesses')
          .select('*, category:categories(id,name)')
          .eq('category_id', b)
          .order('created_at', { ascending: false });
        if (!isAdmin) q = q.eq('status', 'active');
        const { data, error } = await q;

        if (error) return json(res, 500, { success: false, message: error.message });
        const list = Array.isArray(data) ? data : [];
        const sorted = !isAdmin ? await attachBusinessReviewMetricsAndSort(supabase, list) : list;
        return json(res, 200, { success: true, data: sorted });
      }

      if (a === 'subcategory' && b && req.method === 'GET') {
        let q = supabase
          .from('businesses')
          .select('*, category:categories(id,name)')
          .eq('subcategory_id', b)
          .order('created_at', { ascending: false });
        if (!isAdmin) q = q.eq('status', 'active');
        const { data, error } = await q;

        if (error) return json(res, 500, { success: false, message: error.message });
        const list = Array.isArray(data) ? data : [];
        const sorted = !isAdmin ? await attachBusinessReviewMetricsAndSort(supabase, list) : list;
        return json(res, 200, { success: true, data: sorted });
      }

      if (a === 'search' && req.method === 'GET') {
        const query = (getQuery(req, 'q') || '').trim();
        // Pesquisa exige no mínimo 2 caracteres após a normalização (acentos/pontuação/espaços).
        if (foldForSearch(query).length < 2) return json(res, 200, { success: true, data: [] });

        let q = supabase
          .from('businesses')
          .select('*, category:categories(id,name), subcategory:subcategories(id,name)')
          .order('created_at', { ascending: false })
          .limit(SEARCH_CANDIDATE_LIMIT);
        if (!isAdmin) q = q.eq('status', 'active');

        const { data, error } = await q;

        if (error) return json(res, 500, { success: false, message: error.message });
        const list = Array.isArray(data) ? data : [];
        const withMetrics: Array<Record<string, unknown>> = !isAdmin
          ? await attachBusinessReviewMetricsAndSort(supabase, list)
          : (list as Array<Record<string, unknown>>);
        return json(res, 200, { success: true, data: rankBusinessesBySearch(withMetrics, query) });
      }

      if (a && req.method === 'GET') {
        const { data, error } = await supabase
          .from('businesses')
          .select('*, category:categories(id,name), subcategory:subcategories(id,name)')
          .eq('id', a)
          .limit(1);

        if (error) return json(res, 500, { success: false, message: error.message });
        const business = data?.[0];
        if (!business) return json(res, 404, { success: false, message: 'Não encontrado' });
        if (!isAdmin && (business as { status?: unknown }).status !== 'active') return json(res, 404, { success: false, message: 'Não encontrado' });
        return json(res, 200, { success: true, data: business });
      }

      // Encerramento seguro: suspensão, desativação, encerramento e reativação.
      // NUNCA executa exclusão física; apenas altera o estado de ciclo de vida.
      if (b === 'lifecycle' && a && req.method === 'PATCH') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const body = await readJson(req);
        const action = typeof body?.action === 'string' ? body.action : '';
        const reasonRaw = typeof body?.reason === 'string' ? body.reason.trim() : '';
        const reason = reasonRaw ? reasonRaw.slice(0, 500) : null;

        const actionMap: Record<string, LifecycleState> = {
          suspend: 'suspended',
          deactivate: 'deactivated',
          close: 'closed',
          reactivate: 'active',
        };
        const nextState = actionMap[action];
        if (!nextState) {
          return json(res, 400, { success: false, message: `action inválida. Use: ${Object.keys(actionMap).join(', ')}` });
        }

        const now = new Date().toISOString();
        const payload: Record<string, unknown> = {
          status: nextState === 'active' ? 'active' : 'inactive',
          lifecycle_state: nextState,
          lifecycle_updated_at: now,
          lifecycle_reason: nextState === 'active' ? null : reason,
        };

        const { data, error } = await supabase
          .from('businesses')
          .update(payload)
          .eq('id', a)
          .select('id, name, status, lifecycle_state, lifecycle_updated_at, lifecycle_reason')
          .single();

        if (error) {
          const missingColumns = findMissingColumns(error, Object.keys(payload));
          if (missingColumns.length > 0) {
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }
          return json(res, 500, { success: false, message: error.message });
        }

        return json(res, 200, { success: true, data });
      }

      if (a && req.method === 'PUT') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);
        const body = await readJson(req);
        const updatePayload = normalizeBusinessUpdatePayload(body);

        const attemptUpdate = async (payload: Record<string, unknown>) =>
          supabase.from('businesses').update(payload).eq('id', a).select('*, category:categories(id,name), subcategory:subcategories(id,name)').single();

        const openingHoursInput = (body as Record<string, unknown>)?.opening_hours ?? (body as Record<string, unknown>)?.openingHours ?? null;
        const openingHoursText = typeof openingHoursInput === 'string' ? openingHoursInput.trim() : null;
        const updatePayloadJson = { ...(updatePayload as Record<string, unknown>) };
        const updatePayloadText = { ...(updatePayload as Record<string, unknown>) };

        if (typeof openingHoursText === 'string') {
          updatePayloadJson.opening_hours = openingHoursText ? { description: openingHoursText } : null;
          updatePayloadText.opening_hours = openingHoursText || null;
        }

        let { data, error } = await attemptUpdate(updatePayloadJson);

        if (error) {
          const missingColumns = findMissingColumns(error, Object.keys(updatePayloadJson));
          if (missingColumns.length > 0) {
            console.error('[businesses] missing columns', { missingColumns, error: normalizeSupabaseError(error) });
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }

          if (typeof openingHoursText === 'string' && updatePayloadText.opening_hours !== updatePayloadJson.opening_hours) {
            ({ data, error } = await attemptUpdate(updatePayloadText));

            if (error) {
              const missingColumnsRetry = findMissingColumns(error, Object.keys(updatePayloadText));
              if (missingColumnsRetry.length > 0) {
                console.error('[businesses] missing columns', { missingColumns: missingColumnsRetry, error: normalizeSupabaseError(error) });
                return json(res, 500, { success: false, message: missingColumnsMessage(missingColumnsRetry), error: { missingColumns: missingColumnsRetry } });
              }
            }
          }
        }

        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true, data });
      }

      if (a && req.method === 'DELETE') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        // Exclusão física: operação destrutiva e irreversível. Exige
        // confirmação explícita para não ser disparada por engano. O caminho
        // recomendado é o encerramento seguro (PATCH .../lifecycle).
        const confirmRaw = getQuery(req, 'confirm') || getQuery(req, 'purge');
        const confirmed = confirmRaw === '1' || confirmRaw === 'true' || confirmRaw === 'purge';
        if (!confirmed) {
          return json(res, 409, {
            success: false,
            message:
              'Exclusão física requer confirmação explícita (?confirm=purge). Para encerrar sem apagar dados, use PATCH /businesses/:id/lifecycle.',
          });
        }

        const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'business-images';
        const prefix = `businesses/${a}`;

        // Remove os arquivos de imagem do estabelecimento no Storage para não
        // deixar arquivos órfãos. Se a remoção falhar, o resultado é sinalizado
        // (não se declara limpeza concluída com objeto remanescente) e o prefixo
        // fica registrado para nova tentativa, sem expor dados pessoais.
        let storageRemoved = true;
        let storagePending = 0;

        const listRes = await supabase.storage.from(bucket).list(prefix, { limit: 1000 });
        if (listRes.error) {
          storageRemoved = false;
          console.error('[businesses] storage list failed', { businessId: a, prefix, error: listRes.error.message });
        } else if (Array.isArray(listRes.data) && listRes.data.length > 0) {
          const paths = listRes.data
            .filter((f) => typeof f.name === 'string' && f.name.length > 0)
            .map((f) => `${prefix}/${f.name}`);
          if (paths.length > 0) {
            const removeRes = await supabase.storage.from(bucket).remove(paths);
            if (removeRes.error) {
              storageRemoved = false;
              storagePending = paths.length;
              console.error('[businesses] storage remove failed', { businessId: a, prefix, pending: paths.length, error: removeRes.error.message });
            }
          }
        }

        // Remove as linhas de imagens vinculadas (caso a FK não seja cascade).
        await supabase.from('business_images').delete().eq('business_id', a);

        const { error } = await supabase.from('businesses').delete().eq('id', a);
        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 200, { success: true, data: { storageRemoved, storagePending } });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'dashboard') {
      const supabase = getSupabaseAdmin();

      if (a === 'recent' && req.method === 'GET') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const limitBusinessesRaw = getQuery(req, 'limitBusinesses');
        const limitActivitiesRaw = getQuery(req, 'limitActivities');
        const limitBusinesses = limitBusinessesRaw ? Number.parseInt(limitBusinessesRaw, 10) : 8;
        const limitActivities = limitActivitiesRaw ? Number.parseInt(limitActivitiesRaw, 10) : 12;

        const safeLimitBusinesses = Number.isFinite(limitBusinesses) && limitBusinesses > 0 ? Math.min(limitBusinesses, 50) : 8;
        const safeLimitActivities = Number.isFinite(limitActivities) && limitActivities > 0 ? Math.min(limitActivities, 100) : 12;

        const [
          recentBusinessesRes,
          businessesActivityRes,
          categoriesRes,
          categoriesAllRes,
          subcategoriesRes,
          leadsRes,
          favoritesRes,
          businessesCountRes,
          reviewsCountRes,
          leadsCountRes,
        ] = await Promise.all([
          supabase
            .from('businesses')
            .select('id, name, status, neighborhood, city, created_at, updated_at')
            .order('created_at', { ascending: false })
            .limit(safeLimitBusinesses),
          supabase
            .from('businesses')
            .select('id, name, status, created_at, updated_at')
            .order('updated_at', { ascending: false })
            .limit(50),
          supabase
            .from('categories')
            .select('id, name, created_at')
            .order('created_at', { ascending: false })
            .limit(30),
          supabase.from('categories').select('id, name'),
          supabase
            .from('subcategories')
            .select('id, name, category_id, created_at')
            .order('created_at', { ascending: false })
            .limit(30),
          supabase
            .from('leads')
            .select(LEAD_SELECT_FULL)
            .order('created_at', { ascending: false })
            .limit(30),
          supabase
            .from('favorites')
            .select('id, business_id, user_id, created_at, business:businesses(id,name)')
            .order('created_at', { ascending: false })
            .limit(30),
          supabase.from('businesses').select('id', { count: 'exact', head: true }),
          supabase.from('reviews').select('id', { count: 'exact', head: true }),
          supabase.from('leads').select('id', { count: 'exact', head: true }),
        ]);

        const recentBusinesses = recentBusinessesRes.data || [];

        let recentLeads: LeadRow[] = leadsRes.data || [];
        if (leadsRes.error && isMissingColumnError(leadsRes.error, 'status')) {
          const legacyLeadsRes = await supabase
            .from('leads')
            .select(LEAD_SELECT_LEGACY)
            .order('created_at', { ascending: false })
            .limit(30);
          recentLeads = legacyLeadsRes.data || [];
        }

        type Activity = {
          id: string;
          type: 'business' | 'category' | 'subcategory' | 'lead' | 'favorite';
          action: string;
          title: string;
          created_at: string;
          entity_id?: string;
        };

        const activities: Activity[] = [];

        for (const bItem of businessesActivityRes.data || []) {
          const createdAt = typeof bItem.created_at === 'string' ? bItem.created_at : new Date().toISOString();
          const updatedAt = typeof bItem.updated_at === 'string' ? bItem.updated_at : createdAt;
          const isNew = Math.abs(new Date(updatedAt).getTime() - new Date(createdAt).getTime()) < 5000;
          activities.push({
            id: `business:${bItem.id}:${updatedAt}`,
            type: 'business',
            action: isNew ? 'Novo negócio' : 'Negócio atualizado',
            title: bItem.name ? String(bItem.name) : 'Negócio',
            created_at: updatedAt,
            entity_id: bItem.id,
          });
        }

        for (const cItem of categoriesRes.data || []) {
          const createdAt = typeof cItem.created_at === 'string' ? cItem.created_at : new Date().toISOString();
          activities.push({
            id: `category:${cItem.id}:${createdAt}`,
            type: 'category',
            action: 'Nova categoria',
            title: cItem.name ? String(cItem.name) : 'Categoria',
            created_at: createdAt,
            entity_id: cItem.id,
          });
        }

        for (const sItem of subcategoriesRes.data || []) {
          const createdAt = typeof sItem.created_at === 'string' ? sItem.created_at : new Date().toISOString();
          activities.push({
            id: `subcategory:${sItem.id}:${createdAt}`,
            type: 'subcategory',
            action: 'Nova subcategoria',
            title: sItem.name ? String(sItem.name) : 'Subcategoria',
            created_at: createdAt,
            entity_id: sItem.id,
          });
        }

        for (const lItem of recentLeads) {
          const createdAt = typeof lItem.created_at === 'string' ? lItem.created_at : new Date().toISOString();
          const isAnonymized = Boolean(lItem.anonymized_at);
          activities.push({
            id: `lead:${lItem.id}:${createdAt}`,
            type: 'lead',
            action: 'Novo lead',
            title: isAnonymized || !lItem.name ? 'Lead (anonimizado)' : String(lItem.name),
            created_at: createdAt,
            entity_id: lItem.id,
          });
        }

        for (const fItem of favoritesRes.data || []) {
          const createdAt = typeof fItem.created_at === 'string' ? fItem.created_at : new Date().toISOString();
          const businessName = (fItem as { business?: { name?: string } }).business?.name;
          activities.push({
            id: `favorite:${fItem.id}:${createdAt}`,
            type: 'favorite',
            action: 'Favorito adicionado',
            title: businessName ? String(businessName) : 'Negócio',
            created_at: createdAt,
            entity_id: fItem.business_id,
          });
        }

        activities.sort((x, y) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime());
        const standardCategoriesFound = new Set<string>();
        for (const cItem of categoriesAllRes.data || []) {
          const key = normalizeCategoryName((cItem as any)?.name);
          if (STANDARD_CATEGORY_NAME_SET.has(key)) standardCategoriesFound.add(key);
        }

        return json(res, 200, {
          success: true,
          data: {
            totals: {
              businesses: businessesCountRes.count || 0,
              categories: standardCategoriesFound.size,
              reviews: reviewsCountRes.count || 0,
              leads: leadsCountRes.count || 0,
            },
            recentBusinesses,
            recentLeads,
            activities: activities.slice(0, safeLimitActivities),
          },
        });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'statistics') {
      const user = await requireAuth(req);
      requireRole(user, ['admin']);
      const supabase = getSupabaseAdmin();

      const resolution = resolveStatisticsPeriod(
        getQuery(req, 'preset'),
        getQuery(req, 'from'),
        getQuery(req, 'to'),
      );
      if (!resolution.ok) return json(res, 400, { success: false, message: resolution.message });
      const period = resolution.period;

      if (a === 'overview' && req.method === 'GET') {
        const prevPeriod = previousPeriod(period);
        const [businesses, current, previous, allReviews] = await Promise.all([
          fetchStatisticsBusinesses(supabase),
          loadStatisticsMetrics(supabase, period),
          prevPeriod ? loadStatisticsMetrics(supabase, prevPeriod) : Promise.resolve(null),
          fetchStatisticsReviewRows(supabase, { fromIso: null, toIso: null }),
        ]);

        const accumulatedReviews = aggregateReviewMetrics(allReviews.rows);
        const nameById = new Map(businesses.map((business) => [business.id, business]));
        const limited = current.truncated || allReviews.truncated || Boolean(previous?.truncated);

        let businessesWithViews = 0;
        for (const record of current.eventMetrics.byBusiness.values()) {
          if (record.views > 0) businessesWithViews += 1;
        }

        return json(res, 200, {
          success: true,
          data: {
            period: serializePeriod(period),
            limited,
            periodMetrics: serializeEventMetrics(current.eventMetrics),
            periodReviews: serializeReviewMetrics(current.reviewMetrics),
            accumulated: {
              reviews: serializeReviewMetrics(accumulatedReviews),
              ratingDistribution: accumulatedReviews.distribution,
            },
            comparison: previous
              ? {
                views: buildStatisticsComparison(current.eventMetrics.views, previous.eventMetrics.views),
                whatsapp: buildStatisticsComparison(current.eventMetrics.whatsapp, previous.eventMetrics.whatsapp),
                uniqueVisitors: buildStatisticsComparison(current.eventMetrics.uniqueVisitors, previous.eventMetrics.uniqueVisitors),
                approvedReviews: buildStatisticsComparison(current.reviewMetrics.count, previous.reviewMetrics.count),
              }
              : null,
            businessesWithViews,
            totalBusinesses: businesses.length,
            sources: serializeSources(current.eventMetrics),
            topViewed: rankBusinessesBy(current.eventMetrics.byBusiness, (record) => record.views, nameById, 5),
            topWhatsapp: rankBusinessesBy(current.eventMetrics.byBusiness, (record) => record.whatsapp, nameById, 5),
            timeline: buildTimeline(current.events, current.reviews, period.granularity, period.fromKey, period.toKey),
            generatedAt: new Date().toISOString(),
          },
        });
      }

      if (a === 'businesses' && req.method === 'GET') {
        const [businesses, current, allReviews] = await Promise.all([
          fetchStatisticsBusinesses(supabase),
          loadStatisticsMetrics(supabase, period),
          fetchStatisticsReviewRows(supabase, { fromIso: null, toIso: null }),
        ]);

        const accumulatedReviews = aggregateReviewMetrics(allReviews.rows);
        const limited = current.truncated || allReviews.truncated;

        const items = businesses.map((business) => {
          const eventRecord = current.eventMetrics.byBusiness.get(business.id);
          const reviewRecord = accumulatedReviews.byBusiness.get(business.id);
          return {
            id: business.id,
            name: business.name,
            category: business.category,
            status: business.status,
            views: eventRecord?.views || 0,
            uniqueVisitors: eventRecord?.visitors.size || 0,
            whatsapp: eventRecord?.whatsapp || 0,
            reviews: reviewRecord?.count || 0,
            averageRating: reviewRecord?.average ?? null,
          };
        });

        return json(res, 200, {
          success: true,
          data: {
            period: serializePeriod(period),
            limited,
            businesses: items,
            generatedAt: new Date().toISOString(),
          },
        });
      }

      if (a === 'business' && typeof b === 'string' && req.method === 'GET') {
        if (!isValidUuid(b)) {
          return json(res, 400, { success: false, message: 'Identificador de estabelecimento inválido.' });
        }

        const prevPeriod = previousPeriod(period);
        const [business, current, accumulated, previous] = await Promise.all([
          fetchStatisticsBusinessById(supabase, b),
          loadStatisticsMetrics(supabase, period, b),
          loadStatisticsMetrics(supabase, ALL_TIME_PERIOD, b),
          prevPeriod ? loadStatisticsMetrics(supabase, prevPeriod, b) : Promise.resolve(null),
        ]);

        if (!business) {
          return json(res, 404, { success: false, message: 'Estabelecimento não encontrado.' });
        }

        const timeline = buildTimeline(current.events, current.reviews, period.granularity, period.fromKey, period.toKey);
        const limited = current.truncated || accumulated.truncated || Boolean(previous?.truncated);

        if (segments[3] === 'timeline') {
          return json(res, 200, {
            success: true,
            data: { period: serializePeriod(period), limited, timeline },
          });
        }

        return json(res, 200, {
          success: true,
          data: {
            business,
            period: serializePeriod(period),
            limited,
            periodMetrics: {
              ...serializeEventMetrics(current.eventMetrics),
              reviews: serializeReviewMetrics(current.reviewMetrics),
            },
            accumulatedMetrics: {
              ...serializeEventMetrics(accumulated.eventMetrics),
              reviews: serializeReviewMetrics(accumulated.reviewMetrics),
            },
            comparison: previous
              ? {
                views: buildStatisticsComparison(current.eventMetrics.views, previous.eventMetrics.views),
                whatsapp: buildStatisticsComparison(current.eventMetrics.whatsapp, previous.eventMetrics.whatsapp),
                uniqueVisitors: buildStatisticsComparison(current.eventMetrics.uniqueVisitors, previous.eventMetrics.uniqueVisitors),
                approvedReviews: buildStatisticsComparison(current.reviewMetrics.count, previous.reviewMetrics.count),
              }
              : null,
            sources: serializeSources(current.eventMetrics),
            ratingDistribution: accumulated.reviewMetrics.distribution,
            periodRatingDistribution: current.reviewMetrics.distribution,
            timeline,
            generatedAt: new Date().toISOString(),
          },
        });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'report-shares') {
      const supabase = getSupabaseAdmin();

      // Acesso publico: GET /api/report-shares/public/:token
      if (a === 'public' && typeof b === 'string' && req.method === 'GET') {
        const token = b.trim();
        if (token.length < STATISTICS_SHARE_TOKEN_MIN_LENGTH) {
          return json(res, 404, { success: false, message: 'Link inválido ou expirado.' });
        }

        const { data: share, error } = await supabase
          .from('business_report_shares')
          .select('*')
          .eq('token_hash', hashShareToken(token))
          .maybeSingle();

        if (error) {
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        if (!share) return json(res, 404, { success: false, message: 'Link inválido ou expirado.' });

        const shareRow = share as Record<string, unknown>;
        if (shareRow.revoked_at) return json(res, 410, { success: false, message: 'Este link foi revogado.' });
        if (typeof shareRow.expires_at === 'string' && new Date(shareRow.expires_at).getTime() < Date.now()) {
          return json(res, 410, { success: false, message: 'Este link expirou.' });
        }

        const businessId = typeof shareRow.business_id === 'string' ? shareRow.business_id : '';
        const selected = normalizeSelectedMetrics(shareRow.selected_metrics);
        const fromIso = typeof shareRow.period_start === 'string' ? shareRow.period_start : null;
        const toIso = typeof shareRow.period_end === 'string' ? shareRow.period_end : null;
        const granularityRaw = typeof shareRow.granularity === 'string' ? shareRow.granularity : null;
        const granularity: ResolvedPeriod['granularity'] =
          granularityRaw === 'day' || granularityRaw === 'week' || granularityRaw === 'month' ? granularityRaw : 'month';

        const sharedPeriod: ResolvedPeriod = {
          preset: typeof shareRow.period_preset === 'string' ? shareRow.period_preset : 'all',
          fromIso,
          toIso,
          fromKey: fromIso ? fortalezaDateKey(fromIso) : null,
          toKey: toIso ? fortalezaDateKey(toIso) : null,
          granularity,
        };

        const needsComparison = selected.includes('comparison');
        const prevPeriod = needsComparison ? previousPeriod(sharedPeriod) : null;

        const [business, current, accumulated, previous] = await Promise.all([
          fetchStatisticsBusinessById(supabase, businessId),
          loadStatisticsMetrics(supabase, sharedPeriod, businessId),
          loadStatisticsMetrics(supabase, ALL_TIME_PERIOD, businessId),
          prevPeriod ? loadStatisticsMetrics(supabase, prevPeriod, businessId) : Promise.resolve(null),
        ]);

        if (!business) return json(res, 404, { success: false, message: 'Link inválido ou expirado.' });

        const has = (key: ShareMetricKey) => selected.includes(key);
        const reviewSource = has('distribution') || has('averageRating') || has('reviews') ? accumulated.reviewMetrics : current.reviewMetrics;

        const metrics: Record<string, number> = {};
        if (has('views')) metrics.views = current.eventMetrics.views;
        if (has('uniqueVisitors')) metrics.uniqueVisitors = current.eventMetrics.uniqueVisitors;
        if (has('whatsapp')) metrics.whatsapp = current.eventMetrics.whatsapp;

        const reviews: Record<string, unknown> = {};
        if (has('reviews')) reviews.count = accumulated.reviewMetrics.count;
        if (has('averageRating')) reviews.average = accumulated.reviewMetrics.average;
        if (has('distribution')) reviews.distribution = reviewSource.distribution;

        const limited = current.truncated || accumulated.truncated || Boolean(previous?.truncated);

        return json(res, 200, {
          success: true,
          data: {
            business,
            period: serializePeriod(sharedPeriod),
            limited,
            selectedMetrics: selected,
            metrics,
            reviews,
            ...(has('timeline')
              ? { timeline: buildTimeline(current.events, current.reviews, sharedPeriod.granularity, sharedPeriod.fromKey, sharedPeriod.toKey) }
              : {}),
            ...(has('comparison') && previous
              ? {
                comparison: {
                  views: buildStatisticsComparison(current.eventMetrics.views, previous.eventMetrics.views),
                  whatsapp: buildStatisticsComparison(current.eventMetrics.whatsapp, previous.eventMetrics.whatsapp),
                  uniqueVisitors: buildStatisticsComparison(current.eventMetrics.uniqueVisitors, previous.eventMetrics.uniqueVisitors),
                  approvedReviews: buildStatisticsComparison(current.reviewMetrics.count, previous.reviewMetrics.count),
                },
              }
              : {}),
            generatedAt: new Date().toISOString(),
          },
        });
      }

      // A partir daqui, somente administradores.
      const user = await requireAuth(req);
      requireRole(user, ['admin']);

      if (req.method === 'GET') {
        const businessId = getQuery(req, 'businessId');
        let query = supabase
          .from('business_report_shares')
          .select('id, business_id, created_by, period_start, period_end, period_preset, granularity, selected_metrics, expires_at, revoked_at, created_at')
          .order('created_at', { ascending: false })
          .limit(STATISTICS_SHARE_LIST_LIMIT);

        if (typeof businessId === 'string' && isValidUuid(businessId)) {
          query = query.eq('business_id', businessId);
        }

        const { data, error } = await query;
        if (error) {
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }

        return json(res, 200, {
          success: true,
          data: (data || []).map((row) => mapShareRecord(row as Record<string, unknown>)),
        });
      }

      if (req.method === 'POST') {
        const body = await readJson(req);
        const businessId = body?.business_id;
        if (!isValidUuid(businessId)) {
          return json(res, 400, { success: false, message: 'Estabelecimento inválido.' });
        }

        const resolution = resolveStatisticsPeriod(body?.preset, body?.from, body?.to);
        if (!resolution.ok) return json(res, 400, { success: false, message: resolution.message });
        const period = resolution.period;

        const selectedMetrics = normalizeSelectedMetrics(body?.selected_metrics);

        let expiresAt: string | null = null;
        const daysRaw = body?.expires_in_days;
        if (daysRaw !== null && daysRaw !== undefined && daysRaw !== '') {
          const days = typeof daysRaw === 'number' ? daysRaw : Number.parseInt(String(daysRaw), 10);
          if (!Number.isFinite(days) || days < 1 || days > 365) {
            return json(res, 400, { success: false, message: 'Validade deve ser entre 1 e 365 dias (ou vazio para não expirar).' });
          }
          expiresAt = new Date(Date.now() + days * 86400000).toISOString();
        }

        const { data: businessRow, error: businessError } = await supabase
          .from('businesses')
          .select('id')
          .eq('id', businessId)
          .maybeSingle();

        if (businessError) {
          const resp = supabaseErrorResponse(businessError);
          return json(res, resp.status, resp.body);
        }
        if (!businessRow) return json(res, 404, { success: false, message: 'Estabelecimento não encontrado.' });

        const token = generateShareToken();
        const { data, error } = await supabase
          .from('business_report_shares')
          .insert([
            {
              business_id: businessId,
              token_hash: hashShareToken(token),
              created_by: user.id,
              period_start: period.fromIso,
              period_end: period.toIso,
              period_preset: period.preset,
              granularity: period.granularity,
              selected_metrics: selectedMetrics,
              expires_at: expiresAt,
            },
          ])
          .select('id, business_id, created_by, period_start, period_end, period_preset, granularity, selected_metrics, expires_at, revoked_at, created_at')
          .single();

        if (error) {
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }

        return json(res, 201, {
          success: true,
          data: {
            ...mapShareRecord(data as Record<string, unknown>),
            token,
            path: `/relatorio-compartilhado/${token}`,
          },
        });
      }

      if (req.method === 'DELETE') {
        if (typeof a !== 'string' || !isValidUuid(a)) {
          return json(res, 400, { success: false, message: 'Link inválido.' });
        }

        const { data, error } = await supabase
          .from('business_report_shares')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', a)
          .is('revoked_at', null)
          .select('id')
          .maybeSingle();

        if (error) {
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        if (!data) return json(res, 404, { success: false, message: 'Link não encontrado ou já revogado.' });

        return json(res, 200, { success: true, data: { id: (data as { id?: string }).id || a, revoked: true } });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'favorites') {
      const supabase = getSupabaseAdmin();
      const user = await requireAuth(req);
      const attemptUserIdField = async (fn: (userIdField: 'user_id' | 'profile_id') => PromiseLike<{ data: any; error: any }>) => {
        let { data, error } = await fn('user_id');
        if (error && isMissingColumnError(error, 'user_id')) {
          ({ data, error } = await fn('profile_id'));
        }
        return { data, error, userIdField: error && isMissingColumnError(error, 'user_id') ? 'profile_id' : 'user_id' as 'user_id' | 'profile_id' };
      };

      if (!a && req.method === 'GET') {
        const { data, error } = await attemptUserIdField((userIdField) =>
          supabase
            .from('favorites')
            .select(`id, business_id, ${userIdField}, created_at, business:businesses(*, category:categories(id,name))`)
            .eq(userIdField, user.id)
            .order('created_at', { ascending: false })
        );

        if (error) {
          console.error('[favorites] GET failed', { error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        return json(res, 200, { success: true, data: data || [] });
      }

      if (!a && req.method === 'POST') {
        const body = await readJson(req);
        const businessId = body?.business_id;
        if (!businessId || typeof businessId !== 'string') return json(res, 400, { success: false, message: 'business_id é obrigatório' });

        const attemptInsert = async (userIdField: 'user_id' | 'profile_id') =>
          supabase.from('favorites').insert([{ [userIdField]: user.id, business_id: businessId }]);

        let { error } = await attemptInsert('user_id');
        if (error && isMissingColumnError(error, 'user_id')) {
          ({ error } = await attemptInsert('profile_id'));
        }

        if (error) {
          const code = (error as { code?: string } | null)?.code;
          const msg = error.message || '';
          if (code === '23505' || msg.toLowerCase().includes('duplicate')) {
            return json(res, 200, { success: true, message: 'Favorito já existe' });
          }
          console.error('[favorites] POST failed', { businessId, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        return json(res, 201, { success: true, message: 'Favorito adicionado' });
      }

      if (a === 'check' && b && req.method === 'GET') {
        const { data, error } = await attemptUserIdField((userIdField) =>
          supabase.from('favorites').select('id').eq(userIdField, user.id).eq('business_id', b).maybeSingle()
        );
        if (error) {
          console.error('[favorites] CHECK failed', { businessId: b, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        return json(res, 200, { success: true, is_favorite: Boolean(data?.id) });
      }

      if (a && req.method === 'DELETE') {
        const { error } = await attemptUserIdField((userIdField) =>
          supabase.from('favorites').delete().eq(userIdField, user.id).eq('business_id', a)
        );
        if (error) {
          console.error('[favorites] DELETE failed', { businessId: a, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        return json(res, 200, { success: true, message: 'Favorito removido' });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'leads') {
      const supabase = getSupabaseAdmin();

      // Captura pública de lead (formulário do site/app).
      if (!a && req.method === 'POST') {
        const body = await readJson(req);
        const name = body?.name;
        const whatsapp = body?.whatsapp;
        const searchTerm = body?.searchTerm;
        if (!name || !whatsapp) return json(res, 400, { success: false, message: 'name e whatsapp são obrigatórios' });

        const { data, error } = await supabase
          .from('leads')
          .insert([{ name, whatsapp, search_term: searchTerm || null }])
          .select('*')
          .single();

        if (error) {
          console.error('[leads] POST failed', { error: normalizeSupabaseError(error) });
          return json(res, 500, { success: false, message: error.message });
        }
        return json(res, 201, { success: true, data });
      }

      // Listagem administrativa com o estado do ciclo de atendimento.
      if (!a && req.method === 'GET') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const limitRaw = getQuery(req, 'limit');
        const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 200;
        const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 500) : 200;

        let data: LeadRow[] | null = null;
        let error: unknown = null;
        ({ data, error } = await supabase
          .from('leads')
          .select(LEAD_SELECT_FULL)
          .order('created_at', { ascending: false })
          .limit(safeLimit));

        if (error && isMissingColumnError(error, 'status')) {
          ({ data, error } = await supabase
            .from('leads')
            .select(LEAD_SELECT_LEGACY)
            .order('created_at', { ascending: false })
            .limit(safeLimit));
        }

        if (error) {
          console.error('[leads] LIST failed', { error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }

        return json(res, 200, { success: true, data: data || [] });
      }

      // Atualização do ciclo de atendimento e anonimização (M1).
      if (a && req.method === 'PATCH') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const body = await readJson(req);
        const nextStatus = typeof body?.status === 'string' ? body.status.trim() : '';
        if (!LEAD_STATUS_VALUES.includes(nextStatus as LeadStatus)) {
          return json(res, 400, {
            success: false,
            message: `status inválido. Use: ${LEAD_STATUS_VALUES.join(', ')}`,
          });
        }

        const now = new Date().toISOString();
        // A conclusão elimina os identificadores diretos (nome e WhatsApp) e
        // preserva apenas estatísticas anonimizadas (contagens). Os demais
        // estados mantêm os dados para continuidade do atendimento.
        const payload: Record<string, unknown> =
          nextStatus === 'concluido'
            ? { status: 'concluido', closed_at: now, anonymized_at: now, name: null, whatsapp: null }
            : { status: nextStatus };

        const { data, error } = await supabase
          .from('leads')
          .update(payload)
          .eq('id', a)
          .select(LEAD_SELECT_FULL)
          .single();

        if (error) {
          const missingColumns = findMissingColumns(error, ['status', 'closed_at', 'anonymized_at']);
          if (missingColumns.length > 0) {
            console.error('[leads] migration missing', { missingColumns });
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }
          if ((error as { code?: string })?.code === '23502') {
            return json(res, 500, {
              success: false,
              message: 'A migração M1 (01_leads_lifecycle.sql) precisa ser aplicada: name/whatsapp ainda exigem valor.',
            });
          }
          console.error('[leads] PATCH failed', { leadId: a, status: nextStatus, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }

        return json(res, 200, { success: true, data });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'business-events') {
      // Agregação diária (admin) — idempotente. Recalcula e grava/atualiza o
      // agregado anonimizado do dia informado (padrão: dia anterior, UTC).
      if (a === 'aggregate' && req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const body = await readJson(req);
        const dayInput = typeof body?.day === 'string' ? body.day.trim() : '';
        const day = dayInput || new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
          return json(res, 400, { success: false, message: 'day deve estar no formato YYYY-MM-DD' });
        }

        const supabase = getSupabaseAdmin();
        const { data, error } = await supabase.rpc('aggregate_business_events_day', { p_day: day });
        if (error) {
          console.error('[business-events] aggregate failed', { day, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        return json(res, 200, { success: true, data: { day, affected: typeof data === 'number' ? data : null } });
      }

      // Expurgo (admin) — NÃO é executado automaticamente. Exige confirmação
      // explícita e backup prévio. Trabalha por dias UTC completos: agrega
      // todos os dias elegíveis ANTES de excluir e só remove os eventos de
      // dias já consolidados. Não remove os agregados diários.
      if (a === 'purge' && req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const body = await readJson(req);
        if (body?.confirm !== true) {
          return json(res, 400, {
            success: false,
            message: 'Confirmação obrigatória: envie { "confirm": true } para executar o expurgo.',
          });
        }

        const daysRaw = typeof body?.retentionDays === 'number' ? body.retentionDays : Number.parseInt(String(body?.retentionDays ?? ''), 10);
        const retentionDays = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.floor(daysRaw) : 90;

        const supabase = getSupabaseAdmin();
        const { data, error } = await supabase.rpc('purge_business_events_older_than', { p_days: retentionDays });
        if (error) {
          console.error('[business-events] purge failed', { retentionDays, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        return json(res, 200, { success: true, data: { retentionDays, deleted: typeof data === 'number' ? data : null } });
      }

      if (req.method !== 'POST') return methodNotAllowed(res);

      const body = await readJson(req);
      const businessId = body?.business_id;
      const eventType = normalizeBusinessEventType(body?.event_type);
      const source = sanitizeText(body?.source || 'site', 40);
      const metadata =
        body?.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
          ? body.metadata
          : {};
      const visitorId = isValidUuid(body?.visitor_id) ? String(body.visitor_id).trim() : null;

      if (!businessId || typeof businessId !== 'string') {
        return json(res, 400, { success: false, message: 'business_id é obrigatório' });
      }

      if (!eventType) {
        return json(res, 400, {
          success: false,
          message: `event_type inválido. Use: ${BUSINESS_EVENT_TYPES.join(', ')}`,
        });
      }

      // Acessos administrativos nao sao contabilizados. Token invalido tambem
      // impede o registro ate que a autenticacao seja regularizada.
      const token = getBearerToken(req) || (typeof body?.token === 'string' ? body.token : null);
      if (token) {
        try {
          const user = await requireAuthFromToken(token);
          if (user.role === 'admin') {
            return json(res, 200, { success: true, data: null, skipped: true, reason: 'admin_access' });
          }
        } catch {
          return json(res, 200, { success: true, data: null, skipped: true, reason: 'invalid_token' });
        }
      }

      const supabase = getSupabaseAdmin();
      const payload: Record<string, unknown> = {
        business_id: businessId,
        event_type: eventType,
        source: source || 'site',
        metadata,
      };
      if (visitorId) payload.visitor_id = visitorId;

      let insertRes = await supabase.from('business_events').insert([payload]).select('*').single();

      if (insertRes.error && isMissingColumnError(insertRes.error, 'visitor_id')) {
        const withoutVisitor: Record<string, unknown> = { ...payload };
        delete withoutVisitor.visitor_id;
        insertRes = await supabase.from('business_events').insert([withoutVisitor]).select('*').single();
      }

      const { data, error } = insertRes;

      if (error) {
        console.error('[business-events] POST failed', {
          businessId,
          eventType,
          error: normalizeSupabaseError(error),
        });
        const resp = supabaseErrorResponse(error);
        return json(res, resp.status, resp.body);
      }

      return json(res, 201, { success: true, data });
    }

    if (resource === 'upload' && a === 'image') {
      if (req.method !== 'POST') return methodNotAllowed(res);
      const { fields, file } = await parseMultipart(req);
      const token = getBearerToken(req) || (typeof fields.token === 'string' ? fields.token : null);
      const user = await requireAuthFromToken(token);
      requireRole(user, ['admin']);

      const businessId = fields.businessId || 'misc';

      const supabase = getSupabaseAdmin();
      const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'business-images';
      const safeName = file.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `businesses/${businessId}/${Date.now()}-${safeName}`;

      const uploadRes = await supabase.storage.from(bucket).upload(path, file.buffer, { contentType: file.mimeType, upsert: true });
      if (uploadRes.error) return json(res, 500, { success: false, message: uploadRes.error.message });

      const publicUrl = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
      return json(res, 200, { success: true, data: { url: publicUrl, path } });
    }

    if (resource === 'reviews') {
      const supabase = getSupabaseAdmin();

      if (!a && req.method === 'GET') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const limitRaw = getQuery(req, 'limit');
        const statusFilter = normalizeReviewStatus(getQuery(req, 'status'));
        const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 200;
        const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 500) : 200;

        const attempt = async (options: { withProfile: boolean; withBusiness: boolean; useCommentField: boolean; useProfileId: boolean }) => {
          const contentField = options.useCommentField ? 'comment' : 'content';
          const userIdField = options.useProfileId ? 'profile_id' : 'user_id';
          const base = `id, business_id, ${userIdField}, author_name, rating, ${contentField}, status, created_at`;
          const select = [
            base,
            options.withBusiness ? 'business:businesses(id,name)' : null,
            options.withProfile ? 'user:profiles(id, username)' : null,
          ]
            .filter(Boolean)
            .join(', ');

          let query = supabase.from('reviews').select(select).order('created_at', { ascending: false }).limit(safeLimit);
          if (statusFilter) query = query.eq('status', statusFilter);
          return query;
        };

        let { data, error } = await attempt({ withProfile: true, withBusiness: true, useCommentField: false, useProfileId: false });
        if (error && isMissingColumnError(error, 'content')) {
          ({ data, error } = await attempt({ withProfile: true, withBusiness: true, useCommentField: true, useProfileId: false }));
        }
        if (error && isMissingColumnError(error, 'user_id')) {
          ({ data, error } = await attempt({ withProfile: true, withBusiness: true, useCommentField: isMissingColumnError(error, 'content'), useProfileId: true }));
        }
        if (error) {
          ({ data, error } = await attempt({
            withProfile: false,
            withBusiness: true,
            useCommentField: isMissingColumnError(error, 'content'),
            useProfileId: isMissingColumnError(error, 'user_id'),
          }));
        }
        if (error) {
          const missingColumns = findMissingColumns(error, ['author_name', 'status']);
          if (missingColumns.length > 0) {
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }
          console.error('[reviews] LIST failed', { error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }

        const mapped = Array.isArray(data) ? data.map(mapReviewRecord) : [];

        return json(res, 200, { success: true, data: mapped });
      }

      if (a && req.method === 'GET') {
        const attempt = async (options: { withProfile: boolean; useCommentField: boolean; useProfileId: boolean }) => {
          const contentField = options.useCommentField ? 'comment' : 'content';
          const userIdField = options.useProfileId ? 'profile_id' : 'user_id';
          const base = `id, business_id, ${userIdField}, author_name, rating, ${contentField}, status, created_at`;
          const select = options.withProfile ? `${base}, user:profiles(id, username)` : base;

          return supabase
            .from('reviews')
            .select(select)
            .eq('business_id', a)
            .eq('status', 'approved')
            .order('created_at', { ascending: false });
        };

        let { data, error } = await attempt({ withProfile: true, useCommentField: false, useProfileId: false });
        if (error && isMissingColumnError(error, 'content')) {
          ({ data, error } = await attempt({ withProfile: true, useCommentField: true, useProfileId: false }));
        }
        if (error && isMissingColumnError(error, 'user_id')) {
          ({ data, error } = await attempt({ withProfile: true, useCommentField: isMissingColumnError(error, 'content'), useProfileId: true }));
        }
        if (error) {
          ({ data, error } = await attempt({
            withProfile: false,
            useCommentField: isMissingColumnError(error, 'content'),
            useProfileId: isMissingColumnError(error, 'user_id'),
          }));
        }

        if (error) {
          const missingColumns = findMissingColumns(error, ['author_name', 'status']);
          if (missingColumns.length > 0) {
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }
          console.error('[reviews] GET failed', { businessId: a, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }

        const mapped = Array.isArray(data) ? data.map(mapReviewRecord) : [];

        return json(res, 200, { success: true, data: mapped });
      }

      if (a && req.method === 'PATCH') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const body = await readJson(req);
        const nextStatus = normalizeReviewStatus(body?.status);

        if (!nextStatus) {
          return json(res, 400, {
            success: false,
            message: `status inválido. Use: ${REVIEW_STATUS_VALUES.join(', ')}`,
          });
        }

        const attemptUpdate = async (options: { withProfile: boolean; withBusiness: boolean; useCommentField: boolean; useProfileId: boolean }) => {
          const contentField = options.useCommentField ? 'comment' : 'content';
          const userIdField = options.useProfileId ? 'profile_id' : 'user_id';
          const base = `id, business_id, ${userIdField}, author_name, rating, ${contentField}, status, created_at`;
          const select = [
            base,
            options.withBusiness ? 'business:businesses(id,name)' : null,
            options.withProfile ? 'user:profiles(id, username)' : null,
          ]
            .filter(Boolean)
            .join(', ');

          return supabase.from('reviews').update({ status: nextStatus }).eq('id', a).select(select).single();
        };

        let { data, error } = await attemptUpdate({ withProfile: true, withBusiness: true, useCommentField: false, useProfileId: false });
        if (error && isMissingColumnError(error, 'content')) {
          ({ data, error } = await attemptUpdate({ withProfile: true, withBusiness: true, useCommentField: true, useProfileId: false }));
        }
        if (error && isMissingColumnError(error, 'user_id')) {
          ({ data, error } = await attemptUpdate({ withProfile: true, withBusiness: true, useCommentField: isMissingColumnError(error, 'content'), useProfileId: true }));
        }
        if (error) {
          ({ data, error } = await attemptUpdate({
            withProfile: false,
            withBusiness: true,
            useCommentField: isMissingColumnError(error, 'content'),
            useProfileId: isMissingColumnError(error, 'user_id'),
          }));
        }

        if (error) {
          const missingColumns = findMissingColumns(error, ['author_name', 'status']);
          if (missingColumns.length > 0) {
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }
          console.error('[reviews] PATCH failed', { reviewId: a, status: nextStatus, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }

        return json(res, 200, { success: true, data: data ? mapReviewRecord(data) : data });
      }

      if (a && req.method === 'DELETE') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const { error } = await supabase.from('reviews').delete().eq('id', a);
        if (error) {
          console.error('[reviews] DELETE failed', { reviewId: a, error: normalizeSupabaseError(error) });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }
        return json(res, 200, { success: true });
      }

      if (req.method === 'POST') {
        const body = await readJson(req);
        const businessId = body?.business_id;
        const ratingValue = typeof body?.rating === 'number' ? body.rating : typeof body?.rating === 'string' ? Number(body.rating) : NaN;
        const authorNameRaw = body?.author_name ?? body?.authorName;
        const commentOrContent = body?.comment ?? body?.content ?? null;
        const authorName = sanitizeText(authorNameRaw, REVIEW_AUTHOR_NAME_MAX_LENGTH);
        const content = sanitizeText(commentOrContent, REVIEW_CONTENT_MAX_LENGTH, { multiline: true });
        const authorPublic = Boolean(body?.author_public ?? body?.authorPublic);

        if (!businessId || typeof businessId !== 'string') return json(res, 400, { success: false, message: 'business_id é obrigatório' });
        if (!Number.isFinite(ratingValue)) return json(res, 400, { success: false, message: 'rating é obrigatório' });
        if (Math.round(ratingValue) < 1 || Math.round(ratingValue) > 5) {
          return json(res, 400, { success: false, message: 'rating deve estar entre 1 e 5' });
        }
        if (!authorName) return json(res, 400, { success: false, message: 'author_name é obrigatório' });
        if (commentOrContent != null && typeof commentOrContent !== 'string') {
          return json(res, 400, { success: false, message: 'content deve ser texto' });
        }
        if (!authorPublic) {
          return json(res, 400, {
            success: false,
            message: 'É necessário confirmar o aviso de que o nome ou apelido poderá ser exibido publicamente.',
          });
        }

        const safeRating = Math.round(ratingValue);

        const attemptInsert = async (options: { useCommentField: boolean; useProfileId: boolean; withConsent: boolean }) => {
          const contentField = options.useCommentField ? 'comment' : 'content';
          const userIdField = options.useProfileId ? 'profile_id' : 'user_id';

          const selectBase = `id, business_id, ${userIdField}, author_name, rating, ${contentField}, status, created_at`;

          const payload: Record<string, unknown> = {
            business_id: businessId,
            author_name: authorName,
            rating: safeRating,
            status: 'pending',
            [userIdField]: null,
            [contentField]: content || null,
          };

          // Registro da manifestação de ciência da exposição pública do nome.
          if (options.withConsent) {
            payload.author_public = authorPublic;
            payload.consent_at = new Date().toISOString();
          }

          return supabase.from('reviews').insert([payload]).select(selectBase).single();
        };

        let useCommentField = false;
        let useProfileId = false;
        let withConsent = true;

        let { data, error } = await attemptInsert({ useCommentField, useProfileId, withConsent });

        for (let attempt = 0; attempt < 4 && error; attempt += 1) {
          let changed = false;
          if (!useCommentField && isMissingColumnError(error, 'content')) {
            useCommentField = true;
            changed = true;
          } else if (!useProfileId && isMissingColumnError(error, 'user_id')) {
            useProfileId = true;
            changed = true;
          } else if (withConsent && (isMissingColumnError(error, 'author_public') || isMissingColumnError(error, 'consent_at'))) {
            withConsent = false;
            changed = true;
          }
          if (!changed) break;
          ({ data, error } = await attemptInsert({ useCommentField, useProfileId, withConsent }));
        }

        if (error) {
          const missingColumns = findMissingColumns(error, ['author_name', 'status']);
          if (missingColumns.length > 0) {
            return json(res, 500, { success: false, message: missingColumnsMessage(missingColumns), error: { missingColumns } });
          }
          console.error('[reviews] POST failed', {
            businessId,
            error: normalizeSupabaseError(error),
          });
          const resp = supabaseErrorResponse(error);
          return json(res, resp.status, resp.body);
        }

        const mapped = (data && typeof data === 'object' ? mapReviewRecord(data) : data) as unknown;

        return json(res, 201, { success: true, message: 'Avaliação enviada para moderação.', data: mapped });
      }

      return methodNotAllowed(res);
    }

    if (resource === 'business-images') {
      const supabase = getSupabaseAdmin();

      if (a && req.method === 'GET') {
        // Galeria temporariamente desativada: nenhuma imagem de galeria é
        // apresentada — nem registros antigos nem arquivos órfãos do Storage.
        // Assim os perfis públicos exibem apenas capa e logo.
        if (!BUSINESS_GALLERY_ENABLED) {
          return json(res, 200, { success: true, data: [] });
        }

        // Fonte única: a tabela business_images. A antiga listagem direta do
        // bucket foi removida por reexibir arquivos órfãos como se fossem galeria.
        const { data, error } = await supabase
          .from('business_images')
          .select('*')
          .eq('business_id', a)
          .order('created_at', { ascending: false });

        if (error) return json(res, 200, { success: true, data: [] });
        return json(res, 200, { success: true, data: Array.isArray(data) ? data : [] });
      }

      if (req.method === 'POST') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        if (!BUSINESS_GALLERY_ENABLED) {
          return json(res, 403, { success: false, message: 'A galeria de fotos está temporariamente desativada.' });
        }

        const body = await readJson(req);
        const businessId = (typeof a === 'string' && a.length > 0) ? a : body?.business_id;
        const imageUrl = body?.image_url;
        const isPrimary = Boolean(body?.is_primary);

        if (!businessId || typeof businessId !== 'string') {
          return json(res, 400, { success: false, message: 'business_id é obrigatório' });
        }
        if (!imageUrl || typeof imageUrl !== 'string') {
          return json(res, 400, { success: false, message: 'image_url é obrigatório' });
        }

        const { data, error } = await supabase
          .from('business_images')
          .insert([{ business_id: businessId, image_url: imageUrl, is_primary: isPrimary }])
          .select('*')
          .single();

        if (error) return json(res, 500, { success: false, message: error.message });
        return json(res, 201, { success: true, data });
      }

      if (a && req.method === 'DELETE') {
        const user = await requireAuth(req);
        requireRole(user, ['admin']);

        const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'business-images';

        // Recupera os dados antes de remover a linha, para excluir também o
        // arquivo correspondente no Storage e evitar imagens órfãs.
        const { data: row } = await supabase
          .from('business_images')
          .select('id, business_id, image_url')
          .eq('id', a)
          .maybeSingle();

        const rowBusinessId =
          row && typeof (row as { business_id?: unknown }).business_id === 'string'
            ? (row as { business_id: string }).business_id
            : null;
        const rowImageUrl =
          row && typeof (row as { image_url?: unknown }).image_url === 'string'
            ? (row as { image_url: string }).image_url
            : null;

        // Remove a linha primeiro: o item deixa de alimentar a galeria mesmo que a
        // remoção física falhe (a falha fica registrada como pendência de retry).
        const { error } = await supabase.from('business_images').delete().eq('id', a);
        if (error) return json(res, 500, { success: false, message: error.message });

        const storagePath = resolveImageStoragePath(a, rowImageUrl, bucket);
        let storageRemoved = false;
        let storagePending = 0;
        let protectedAsset = false;

        if (storagePath) {
          // Nunca remover arquivo que ainda seja a capa ou o logo do negócio.
          protectedAsset = await isBusinessCoverOrLogoPath(supabase, rowBusinessId, storagePath, bucket);
          if (protectedAsset) {
            console.warn('[business-images] storage remove skipped (cover/logo)', { storagePath });
          } else {
            const removeRes = await supabase.storage.from(bucket).remove([storagePath]);
            if (removeRes.error) {
              storagePending = 1;
              // Sem PII: apenas caminho técnico e mensagem do provedor.
              console.error('[business-images] storage remove failed', { storagePath, error: removeRes.error.message });
            } else {
              storageRemoved = true;
            }
          }
        }

        return json(res, 200, { success: true, data: { storageRemoved, storagePending, protectedAsset } });
      }

      return methodNotAllowed(res);
    }

    return notFound(res);
  } catch (e: unknown) {
    const err = e as { statusCode?: number; message?: string };
    const status = err?.statusCode || 500;
    return json(res, status, { success: false, message: err?.message || 'Erro interno' });
  }
}
