import { createHash, randomBytes } from 'crypto';

/**
 * Helpers puros do modulo de Estatisticas e Relatorios.
 *
 * Nao acessa banco de dados: apenas resolve periodos (fuso America/Fortaleza),
 * agrega linhas ja carregadas pelo dispatcher e gera/valida tokens de
 * compartilhamento. A orquestracao permanece em `api/[...path].ts`.
 */

export const FORTALEZA_TIME_ZONE = 'America/Fortaleza';
// America/Fortaleza nao possui horario de verao desde 2019 (offset fixo -03:00).
const FORTALEZA_OFFSET = '-03:00';

export type Granularity = 'day' | 'week' | 'month';

export type EventRow = {
  business_id: string;
  event_type: string;
  visitor_id: string | null;
  source?: string | null;
  created_at: string;
};

export type ReviewRow = {
  business_id: string;
  rating: number;
  created_at: string;
};

export type ResolvedPeriod = {
  preset: string;
  fromKey: string | null;
  toKey: string | null;
  fromIso: string | null;
  toIso: string | null;
  granularity: Granularity;
};

export type PeriodResolution =
  | { ok: true; period: ResolvedPeriod }
  | { ok: false; message: string };

export const STATISTICS_PERIOD_PRESET_VALUES = [
  'today',
  'yesterday',
  'last7',
  'last30',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'last3m',
  'last6m',
  'last12m',
  'all',
  'custom',
] as const;

export type StatisticsPeriodPreset = (typeof STATISTICS_PERIOD_PRESET_VALUES)[number];

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00.000${FORTALEZA_OFFSET}`);
  return Number.isFinite(parsed.getTime()) && fortalezaDateKey(parsed) === value;
}

/** Converte um instante para a data local (America/Fortaleza) no formato YYYY-MM-DD. */
export function fortalezaDateKey(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FORTALEZA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function fortalezaTodayKey(): string {
  return fortalezaDateKey(new Date());
}

/** Inicio do dia local (00:00:00.000) em UTC ISO. */
export function dayStartIso(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00.000${FORTALEZA_OFFSET}`).toISOString();
}

/** Fim do dia local (23:59:59.999) em UTC ISO — intervalo inclusivo. */
export function dayEndIso(dateKey: string): string {
  return new Date(`${dateKey}T23:59:59.999${FORTALEZA_OFFSET}`).toISOString();
}

export function addDaysToKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T12:00:00.000${FORTALEZA_OFFSET}`);
  date.setUTCDate(date.getUTCDate() + days);
  return fortalezaDateKey(date);
}

export function addMonthsToKey(dateKey: string, months: number): string {
  const [year, month] = dateKey.split('-').map((v) => Number.parseInt(v, 10));
  const date = new Date(Date.UTC(year, month - 1 + months, 1, 12));
  return fortalezaDateKey(date);
}

export function monthStartKey(dateKey: string): string {
  return `${dateKey.slice(0, 7)}-01`;
}

export function monthEndKey(dateKey: string): string {
  const [year, month] = dateKey.split('-').map((v) => Number.parseInt(v, 10));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${dateKey.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
}

/** Segunda-feira da semana da data informada. */
export function weekStartKey(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00.000${FORTALEZA_OFFSET}`);
  const weekday = date.getUTCDay(); // 0 = domingo
  const daysSinceMonday = (weekday + 6) % 7;
  return addDaysToKey(dateKey, -daysSinceMonday);
}

function diffDays(fromKey: string, toKey: string): number {
  const from = new Date(`${fromKey}T12:00:00.000${FORTALEZA_OFFSET}`).getTime();
  const to = new Date(`${toKey}T12:00:00.000${FORTALEZA_OFFSET}`).getTime();
  return Math.round((to - from) / 86400000);
}

function pickGranularity(fromKey: string | null, toKey: string | null): Granularity {
  if (!fromKey || !toKey) return 'month';
  const days = diffDays(fromKey, toKey);
  if (days <= 62) return 'day';
  if (days <= 400) return 'week';
  return 'month';
}

function buildPeriod(preset: string, fromKey: string | null, toKey: string | null): ResolvedPeriod {
  return {
    preset,
    fromKey,
    toKey,
    fromIso: fromKey ? dayStartIso(fromKey) : null,
    toIso: toKey ? dayEndIso(toKey) : null,
    granularity: pickGranularity(fromKey, toKey),
  };
}

/**
 * Resolve o periodo solicitado. `custom` exige datas validas e impede
 * data inicial posterior a final.
 */
export function resolveStatisticsPeriod(
  presetRaw: unknown,
  fromRaw: unknown,
  toRaw: unknown,
): PeriodResolution {
  const preset = typeof presetRaw === 'string' && presetRaw.trim() ? presetRaw.trim().toLowerCase() : 'last30';
  const today = fortalezaTodayKey();

  switch (preset as StatisticsPeriodPreset) {
    case 'today':
      return { ok: true, period: buildPeriod('today', today, today) };
    case 'yesterday': {
      const key = addDaysToKey(today, -1);
      return { ok: true, period: buildPeriod('yesterday', key, key) };
    }
    case 'last7':
      return { ok: true, period: buildPeriod('last7', addDaysToKey(today, -6), today) };
    case 'last30':
      return { ok: true, period: buildPeriod('last30', addDaysToKey(today, -29), today) };
    case 'this_week':
      return { ok: true, period: buildPeriod('this_week', weekStartKey(today), today) };
    case 'last_week': {
      const start = addDaysToKey(weekStartKey(today), -7);
      return { ok: true, period: buildPeriod('last_week', start, addDaysToKey(start, 6)) };
    }
    case 'this_month':
      return { ok: true, period: buildPeriod('this_month', monthStartKey(today), today) };
    case 'last_month': {
      const start = addMonthsToKey(monthStartKey(today), -1);
      return { ok: true, period: buildPeriod('last_month', start, monthEndKey(start)) };
    }
    case 'last3m':
      return { ok: true, period: buildPeriod('last3m', addMonthsToKey(monthStartKey(today), -2), today) };
    case 'last6m':
      return { ok: true, period: buildPeriod('last6m', addMonthsToKey(monthStartKey(today), -5), today) };
    case 'last12m':
      return { ok: true, period: buildPeriod('last12m', addMonthsToKey(monthStartKey(today), -11), today) };
    case 'all':
      return { ok: true, period: buildPeriod('all', null, null) };
    case 'custom': {
      if (!isValidDateKey(fromRaw) || !isValidDateKey(toRaw)) {
        return { ok: false, message: 'Período personalizado exige data inicial e final válidas (YYYY-MM-DD).' };
      }
      if (fromRaw > toRaw) {
        return { ok: false, message: 'A data inicial não pode ser posterior à data final.' };
      }
      return { ok: true, period: buildPeriod('custom', fromRaw, toRaw) };
    }
    default:
      return { ok: true, period: buildPeriod('last30', addDaysToKey(today, -29), today) };
  }
}

/** Periodo anterior de duracao equivalente (imediatamente antes de `from`). */
export function previousPeriod(period: ResolvedPeriod): ResolvedPeriod | null {
  if (!period.fromKey || !period.toKey) return null;
  const span = diffDays(period.fromKey, period.toKey) + 1;
  const prevTo = addDaysToKey(period.fromKey, -1);
  const prevFrom = addDaysToKey(prevTo, -(span - 1));
  return buildPeriod(`${period.preset}:previous`, prevFrom, prevTo);
}

export type GroupedEventMetrics = {
  views: number;
  whatsapp: number;
  phone: number;
  shares: number;
  favorites: number;
  mapClicks: number;
  uniqueVisitors: number;
  byBusiness: Map<string, { views: number; whatsapp: number; visitors: Set<string> }>;
  bySource: Map<string, number>;
};

export function aggregateEventMetrics(rows: EventRow[]): GroupedEventMetrics {
  const byBusiness = new Map<string, { views: number; whatsapp: number; visitors: Set<string> }>();
  const bySource = new Map<string, number>();
  const visitors = new Set<string>();

  let views = 0;
  let whatsapp = 0;
  let phone = 0;
  let shares = 0;
  let favorites = 0;
  let mapClicks = 0;

  for (const row of rows) {
    const businessId = typeof row.business_id === 'string' ? row.business_id : '';
    if (!businessId) continue;

    let record = byBusiness.get(businessId);
    if (!record) {
      record = { views: 0, whatsapp: 0, visitors: new Set<string>() };
      byBusiness.set(businessId, record);
    }

    const source = typeof row.source === 'string' && row.source ? row.source : 'site';
    bySource.set(source, (bySource.get(source) || 0) + 1);

    switch (row.event_type) {
      case 'profile_view':
        views += 1;
        record.views += 1;
        if (row.visitor_id) {
          record.visitors.add(row.visitor_id);
          visitors.add(row.visitor_id);
        }
        break;
      case 'whatsapp_click':
        whatsapp += 1;
        record.whatsapp += 1;
        break;
      case 'phone_click':
        phone += 1;
        break;
      case 'share':
        shares += 1;
        break;
      case 'favorite':
        favorites += 1;
        break;
      case 'map_click':
        mapClicks += 1;
        break;
      default:
        break;
    }
  }

  return { views, whatsapp, phone, shares, favorites, mapClicks, uniqueVisitors: visitors.size, byBusiness, bySource };
}

export type GroupedReviewMetrics = {
  count: number;
  average: number | null;
  distribution: [number, number, number, number, number];
  byBusiness: Map<string, { count: number; average: number | null; distribution: [number, number, number, number, number] }>;
};

export function aggregateReviewMetrics(rows: ReviewRow[]): GroupedReviewMetrics {
  const byBusiness = new Map<string, { sum: number; count: number; distribution: [number, number, number, number, number] }>();
  const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  let count = 0;
  let sum = 0;

  for (const row of rows) {
    const rating = typeof row.rating === 'number' ? Math.round(row.rating) : Number.NaN;
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) continue;
    const businessId = typeof row.business_id === 'string' ? row.business_id : '';
    if (!businessId) continue;

    count += 1;
    sum += rating;
    distribution[rating - 1] += 1;

    let record = byBusiness.get(businessId);
    if (!record) {
      record = { sum: 0, count: 0, distribution: [0, 0, 0, 0, 0] };
      byBusiness.set(businessId, record);
    }
    record.sum += rating;
    record.count += 1;
    record.distribution[rating - 1] += 1;
  }

  const normalizedByBusiness = new Map<string, { count: number; average: number | null; distribution: [number, number, number, number, number] }>();
  for (const [businessId, record] of byBusiness) {
    normalizedByBusiness.set(businessId, {
      count: record.count,
      average: record.count > 0 ? record.sum / record.count : null,
      distribution: record.distribution,
    });
  }

  return {
    count,
    average: count > 0 ? sum / count : null,
    distribution,
    byBusiness: normalizedByBusiness,
  };
}

export type TimelinePoint = {
  key: string;
  label: string;
  views: number;
  whatsapp: number;
  reviews: number;
  visitors: number;
};

function timelineLabel(granularity: Granularity, key: string): string {
  if (granularity === 'day') {
    const [, month, day] = key.split('-');
    return `${day}/${month}`;
  }
  if (granularity === 'week') {
    const [, month, day] = key.split('-');
    return `${day}/${month}`;
  }
  const [year, month] = key.split('-');
  return `${month}/${year}`;
}

/** Agrupa eventos e avaliacoes em baldes ordenados (dia, semana ou mes). */
export function buildTimeline(
  eventRows: EventRow[],
  reviewRows: ReviewRow[],
  granularity: Granularity,
  fromKey: string | null,
  toKey: string | null,
): TimelinePoint[] {
  const buckets = new Map<string, TimelinePoint>();

  const keyFor = (createdAt: string): string => {
    const dayKey = fortalezaDateKey(createdAt);
    if (!dayKey) return '';
    if (granularity === 'day') return dayKey;
    if (granularity === 'week') return weekStartKey(dayKey);
    return dayKey.slice(0, 7);
  };

  const ensureBucket = (key: string): TimelinePoint | null => {
    if (!key) return null;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { key, label: timelineLabel(granularity, key), views: 0, whatsapp: 0, reviews: 0, visitors: 0 };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  if (fromKey && toKey) {
    let cursor = granularity === 'month' ? monthStartKey(fromKey) : granularity === 'week' ? weekStartKey(fromKey) : fromKey;
    while (cursor <= toKey) {
      ensureBucket(cursor);
      cursor = granularity === 'month'
        ? addMonthsToKey(cursor, 1)
        : addDaysToKey(cursor, granularity === 'week' ? 7 : 1);
    }
  }

  const visitorsByKey = new Map<string, Set<string>>();

  for (const row of eventRows) {
    const bucket = ensureBucket(keyFor(row.created_at));
    if (!bucket) continue;
    if (row.event_type === 'profile_view') {
      bucket.views += 1;
      if (row.visitor_id) {
        let set = visitorsByKey.get(bucket.key);
        if (!set) {
          set = new Set<string>();
          visitorsByKey.set(bucket.key, set);
        }
        set.add(row.visitor_id);
      }
    } else if (row.event_type === 'whatsapp_click') {
      bucket.whatsapp += 1;
    }
  }

  for (const row of reviewRows) {
    const bucket = ensureBucket(keyFor(row.created_at));
    if (!bucket) continue;
    bucket.reviews += 1;
  }

  for (const [key, set] of visitorsByKey) {
    const bucket = buckets.get(key);
    if (bucket) bucket.visitors = set.size;
  }

  return Array.from(buckets.values()).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Geracao e hash de tokens de compartilhamento (nunca armazenar o token original). */
export function generateShareToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashShareToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const SHARE_METRIC_KEYS = [
  'views',
  'uniqueVisitors',
  'whatsapp',
  'reviews',
  'averageRating',
  'distribution',
  'timeline',
  'comparison',
] as const;

export type ShareMetricKey = (typeof SHARE_METRIC_KEYS)[number];

export function normalizeSelectedMetrics(value: unknown): ShareMetricKey[] {
  if (!Array.isArray(value)) return [...SHARE_METRIC_KEYS];
  const allowed = new Set<string>(SHARE_METRIC_KEYS);
  const selected = value.filter((item): item is ShareMetricKey => typeof item === 'string' && allowed.has(item));
  return selected.length ? selected : [...SHARE_METRIC_KEYS];
}
