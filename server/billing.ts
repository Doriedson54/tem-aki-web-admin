import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Helpers puros do modulo Financeiro (FASE 4.1).
 *
 * Nao acessa banco de dados: apenas gera/valida tokens, calcula competencia e
 * vencimento no fuso America/Fortaleza, avalia sessoes/cookies e rate limit.
 * Toda a orquestracao (consultas, insert/update) permanece em
 * `api/[...path].ts`, sempre via service_role.
 *
 * As tabelas financeiras (Migration 06) nao possuem policies de RLS: nenhum
 * acesso e feito pelo navegador.
 */

export const BILLING_TIME_ZONE = 'America/Fortaleza';

// Regras comerciais aprovadas (Migration 06 / §3).
// Vencimento dia 10; tolerancia de 5 dias corridos (ate o dia 15 inclusive);
// suspensao financeira a partir do dia 16 (fuso America/Fortaleza).
export const BILLING_MONTHLY_AMOUNT_CENTS = 2000;
export const BILLING_DUE_DAY = 10;
export const BILLING_TOLERANCE_DAYS = 5;
export const BILLING_SUSPENSION_DAY = 16;
export const BILLING_START_COMPETENCE = '2027-01';

// Sessao privada: 30 min de inatividade e 30 dias absolutos.
export const BILLING_SESSION_IDLE_MS = 30 * 60 * 1000;
export const BILLING_SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
// Evita gravar last_seen_at a cada requisicao (throttle de renovacao).
export const BILLING_SESSION_TOUCH_THROTTLE_MS = 60 * 1000;

// Token do link: 32 bytes = 256 bits de entropia (base64url ~ 43 chars).
export const BILLING_LINK_TOKEN_MIN_LENGTH = 32;
export const BILLING_COOKIE_NAME = 'tem-aki-billing';
// Cookie restrito ao backend financeiro: nunca e lido pela SPA.
export const BILLING_COOKIE_PATH = '/api/billing';

// Rate limiting do endpoint publico de acesso (por IP).
export const BILLING_ACCESS_RATE_LIMIT_SCOPE = 'billing_access';
export const BILLING_ACCESS_MAX_ATTEMPTS = 12;
export const BILLING_ACCESS_WINDOW_MS = 15 * 60 * 1000;
export const BILLING_ACCESS_BLOCK_MS = 30 * 60 * 1000;

export const BILLING_LINK_LIST_LIMIT = 200;

export const BILLING_INVOICE_STATUSES = ['open', 'paid', 'overdue', 'exempt', 'canceled'] as const;
export type BillingInvoiceStatus = (typeof BILLING_INVOICE_STATUSES)[number];

export const BILLING_INVOICE_STATUS_LABELS: Record<BillingInvoiceStatus, string> = {
  open: 'Em aberto',
  paid: 'Pago',
  overdue: 'Em atraso',
  exempt: 'Isento',
  canceled: 'Cancelado',
};

// ---------------------------------------------------------------------------
// Tokens de link e credenciais de sessao
// ---------------------------------------------------------------------------

/** Gera um token criptograficamente seguro (256 bits). Nunca usar Math.random. */
export function generateBillingToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Hash SHA-256 hex do token. Apenas o hash e armazenado (Migration 06). */
export function hashBillingToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Valida o formato do token recebido antes de consultar o banco. */
export function isValidBillingToken(token: unknown): token is string {
  if (typeof token !== 'string') return false;
  const value = token.trim();
  if (value.length < BILLING_LINK_TOKEN_MIN_LENGTH) return false;
  return /^[A-Za-z0-9_-]+$/.test(value);
}

// ---------------------------------------------------------------------------
// HMAC de identificadores (IP / User-Agent / chave de rate limit)
// ---------------------------------------------------------------------------

/**
 * Segredo usado nos HMAC. Nunca armazenamos IP/UA em texto puro (§4.5/§4.7).
 * Variavel de ambiente: BILLING_HASH_SECRET (fallback: SERVICE_ROLE_KEY).
 */
export function getBillingHashSecret(): string {
  return process.env.BILLING_HASH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'tem-aki-billing-dev-secret';
}

export function hmacBilling(value: string): string {
  return createHmac('sha256', getBillingHashSecret()).update(value).digest('hex');
}

export function hashBillingIdentifier(prefix: string, value: string): string {
  return hmacBilling(`${prefix}:${value}`);
}

export function billingRateLimitKeyHash(scope: string, ip: string): string {
  return hmacBilling(`${scope}:${ip}`);
}

// ---------------------------------------------------------------------------
// Datas / competencia (America/Fortaleza)
// ---------------------------------------------------------------------------

const FORTALEZA_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: BILLING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function fortalezaYmd(date: Date): { year: number; month: number; day: number } {
  const parts = FORTALEZA_DATE_FORMATTER.formatToParts(date);
  const read = (type: string) => {
    const found = parts.find((part) => part.type === type);
    return found ? Number(found.value) : 0;
  };
  return { year: read('year'), month: read('month'), day: read('day') };
}

/** Data local (America/Fortaleza) no formato YYYY-MM-DD. */
export function fortalezaDateString(date: Date): string {
  const { year, month, day } = fortalezaYmd(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Competencia (YYYY-MM) da data informada no fuso America/Fortaleza. */
export function competenceOf(date: Date): string {
  return fortalezaDateString(date).slice(0, 7);
}

export function compareCompetence(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function nextCompetence(competence: string): string {
  const [yearRaw, monthRaw] = competence.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const total = year * 12 + (month - 1) + 1;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

/**
 * Primeira competencia de cobranca de uma empresa: mes seguinte ao cadastro,
 * porem nunca antes de janeiro/2027 (§3). Nao existe cobranca proporcional.
 */
export function firstChargeCompetence(registrationDate: Date): string {
  const candidate = nextCompetence(competenceOf(registrationDate));
  return compareCompetence(candidate, BILLING_START_COMPETENCE) < 0 ? BILLING_START_COMPETENCE : candidate;
}

/**
 * Vencimento da competencia informada, como data local. O dia e sempre o
 * configurado (padrao: dia 10 conforme §3). O parametro opcional permite
 * recalcular por uma regra vigente diferente sem duplicar a logica.
 */
export function dueDateForCompetence(competence: string, dueDay: number = BILLING_DUE_DAY): string {
  return `${competence}-${String(dueDay).padStart(2, '0')}`;
}

/** Fim da tolerancia (dia 10 + 5 = dia 15), inclusive (§3). */
export function toleranceEndDate(competence: string): string {
  const day = BILLING_DUE_DAY + BILLING_TOLERANCE_DAYS;
  return `${competence}-${String(day).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Situacao da fatura (estados reais da Migration 06)
// ---------------------------------------------------------------------------

export function isBillingInvoiceStatus(value: unknown): value is BillingInvoiceStatus {
  return typeof value === 'string' && (BILLING_INVOICE_STATUSES as readonly string[]).includes(value);
}

/**
 * Situacao efetiva para exibicao. Nunca inventa estados: apenas deriva
 * "overdue" a partir de uma fatura "open" cujo vencimento ja passou.
 */
export function effectiveInvoiceStatus(status: unknown, dueDate: string | null, now: Date): BillingInvoiceStatus {
  const safe: BillingInvoiceStatus = isBillingInvoiceStatus(status) ? status : 'open';
  if (safe === 'open') {
    if (dueDate && fortalezaDateString(now) > dueDate) return 'overdue';
    return 'open';
  }
  return safe;
}

export function formatBillingAmountCents(cents: number): string {
  const normalized = Number.isFinite(cents) ? cents / 100 : 0;
  return normalized.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * Situações de fatura que aceitam pagamento via Pix (§4.5). Somente faturas em
 * aberto ou vencidas recebem QR Code / BR Code; cobranças pagas, canceladas,
 * isentas ou inexistentes nunca exibem QR Code de pagamento.
 */
export function isBillingPixPayableStatus(status: unknown): boolean {
  return status === 'open' || status === 'overdue';
}

// ---------------------------------------------------------------------------
// Link e sessao
// ---------------------------------------------------------------------------

export type BillingLinkLike = {
  id?: string;
  business_id?: string | null;
  revoked_at?: string | null;
  expires_at?: string | null;
  /** Exclusão lógica (Migration 08): o registro some da listagem e nunca mais gera sessão. */
  deleted_at?: string | null;
};

export type BillingSessionLike = {
  link_id?: string | null;
  business_id?: string | null;
  revoked_at?: string | null;
  last_seen_at?: string | null;
  abs_expires_at?: string | null;
};

/**
 * O link esta ativo, dentro da validade e NAO foi excluido logicamente.
 * Links excluidos (§3.4) e revogados nunca sao utilizaveis — nao geram sessao.
 */
export function isBillingLinkUsable(link: BillingLinkLike | null | undefined, now: Date): boolean {
  if (!link) return false;
  if (link.deleted_at) return false;
  if (link.revoked_at) return false;
  if (link.expires_at && new Date(link.expires_at).getTime() <= now.getTime()) return false;
  return true;
}

export function billingSessionAbsExpiry(now: Date): Date {
  return new Date(now.getTime() + BILLING_SESSION_ABSOLUTE_MS);
}

/**
 * Sessao valida: nao revogada, dentro do limite absoluto de 30 dias e com
 * inatividade inferior a 30 minutos.
 */
export function isBillingSessionActive(session: BillingSessionLike | null | undefined, now: Date): boolean {
  if (!session) return false;
  if (session.revoked_at) return false;
  const abs = session.abs_expires_at ? new Date(session.abs_expires_at).getTime() : 0;
  if (!abs || now.getTime() >= abs) return false;
  const lastSeen = session.last_seen_at ? new Date(session.last_seen_at).getTime() : 0;
  if (!lastSeen) return false;
  return now.getTime() - lastSeen <= BILLING_SESSION_IDLE_MS;
}

export function shouldTouchBillingSession(session: BillingSessionLike | null | undefined, now: Date): boolean {
  const lastSeen = session?.last_seen_at ? new Date(session.last_seen_at).getTime() : 0;
  if (!lastSeen) return true;
  return now.getTime() - lastSeen >= BILLING_SESSION_TOUCH_THROTTLE_MS;
}

/** Impede acesso cruzado entre empresas: a sessao precisa pertencer ao link. */
export function billingSessionMatchesLink(session: BillingSessionLike | null | undefined, link: BillingLinkLike | null | undefined): boolean {
  if (!session || !link) return false;
  return Boolean(session.business_id) && session.business_id === link.business_id && session.link_id === link.id;
}

// ---------------------------------------------------------------------------
// Rate limiting (persistido em billing_rate_limits)
// ---------------------------------------------------------------------------

export type BillingRateLimitRow = {
  attempts?: number | null;
  window_started_at?: string | null;
  blocked_until?: string | null;
};

export type BillingRateLimitOptions = {
  maxAttempts: number;
  windowMs: number;
  blockMs: number;
};

export type BillingRateLimitDecision = {
  allowed: boolean;
  attempts: number;
  windowStartedAt: Date;
  blockedUntil: Date | null;
};

export function evaluateBillingRateLimit(
  row: BillingRateLimitRow | null | undefined,
  now: Date,
  options: BillingRateLimitOptions,
): BillingRateLimitDecision {
  const blockedUntilRaw = row?.blocked_until ? new Date(row.blocked_until) : null;
  if (blockedUntilRaw && blockedUntilRaw.getTime() > now.getTime()) {
    return {
      allowed: false,
      attempts: row?.attempts ?? 0,
      windowStartedAt: row?.window_started_at ? new Date(row.window_started_at) : now,
      blockedUntil: blockedUntilRaw,
    };
  }

  const windowStartedAt = row?.window_started_at ? new Date(row.window_started_at) : now;
  const windowExpired = now.getTime() - windowStartedAt.getTime() > options.windowMs;
  const attempts = windowExpired ? 1 : (row?.attempts ?? 0) + 1;

  if (attempts > options.maxAttempts) {
    return {
      allowed: false,
      attempts,
      windowStartedAt: windowExpired ? now : windowStartedAt,
      blockedUntil: new Date(now.getTime() + options.blockMs),
    };
  }

  return {
    allowed: true,
    attempts,
    windowStartedAt: windowExpired ? now : windowStartedAt,
    blockedUntil: null,
  };
}

// ---------------------------------------------------------------------------
// HTTP: cabecalhos, cookie e protecao CSRF/Origin
// ---------------------------------------------------------------------------

export type BillingHeaderBag = Record<string, string | string[] | undefined>;

export function firstHeaderValue(headers: BillingHeaderBag, name: string): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : undefined;
  return typeof value === 'string' ? value : undefined;
}

export function getForwardedClientIp(headers: BillingHeaderBag): string {
  const forwarded = firstHeaderValue(headers, 'x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return firstHeaderValue(headers, 'x-real-ip') || 'unknown';
}

export function getRequestUserAgent(headers: BillingHeaderBag): string {
  return firstHeaderValue(headers, 'user-agent') || 'unknown';
}

/**
 * Protecao CSRF para operacoes autenticadas por cookie: exige mesma origem
 * (Origin compativel com o Host) e rejeita navegacao cross-site quando o
 * navegador informa `Sec-Fetch-Site`.
 */
export function isSameOriginBillingRequest(headers: BillingHeaderBag): boolean {
  const secFetchSite = firstHeaderValue(headers, 'sec-fetch-site');
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  const origin = firstHeaderValue(headers, 'origin');
  if (!origin) return true;

  const host = firstHeaderValue(headers, 'x-forwarded-host') || firstHeaderValue(headers, 'host');
  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host === host) return true;
    const allowed = (process.env.BILLING_ALLOWED_ORIGINS || '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    return allowed.includes(originUrl.origin);
  } catch {
    return false;
  }
}

/** Em producao o cookie e Secure. Em dev http, definir BILLING_COOKIE_SECURE=false. */
export function isBillingCookieSecure(): boolean {
  return process.env.BILLING_COOKIE_SECURE !== 'false';
}

export type BillingCookieOptions = {
  maxAgeSeconds?: number;
  secure?: boolean;
  path?: string;
};

export function serializeBillingCookie(value: string, options: BillingCookieOptions = {}): string {
  const path = options.path || BILLING_COOKIE_PATH;
  const secure = options.secure ?? isBillingCookieSecure();
  const parts = [`${BILLING_COOKIE_NAME}=${encodeURIComponent(value)}`, `Path=${path}`, 'HttpOnly', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  if (typeof options.maxAgeSeconds === 'number') parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`);
  return parts.join('; ');
}

export function clearBillingCookie(options: { secure?: boolean; path?: string } = {}): string {
  const path = options.path || BILLING_COOKIE_PATH;
  const secure = options.secure ?? isBillingCookieSecure();
  const parts = [`${BILLING_COOKIE_NAME}=`, `Path=${path}`, 'HttpOnly', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  parts.push('Max-Age=0');
  return parts.join('; ');
}

export function readBillingCookie(cookieHeader: string | undefined | null): string | null {
  if (!cookieHeader) return null;
  for (const rawPart of cookieHeader.split(';')) {
    const separator = rawPart.indexOf('=');
    if (separator === -1) continue;
    const name = rawPart.slice(0, separator).trim();
    if (name !== BILLING_COOKIE_NAME) continue;
    const rawValue = rawPart.slice(separator + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export const BILLING_NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function applyBillingNoStoreHeaders(res: { setHeader: (name: string, value: string) => void }): void {
  for (const [name, value] of Object.entries(BILLING_NO_STORE_HEADERS)) {
    res.setHeader(name, value);
  }
}

// ---------------------------------------------------------------------------
// FASE 4.2 — Competencia, elegibilidade, geracao de mensalidades e relatorio
// ---------------------------------------------------------------------------

export const BILLING_PIX_KEY_TYPES = ['cpf', 'cnpj', 'email', 'phone', 'random'] as const;
export type BillingPixKeyType = (typeof BILLING_PIX_KEY_TYPES)[number];

export function isBillingPixKeyType(value: unknown): value is BillingPixKeyType {
  return typeof value === 'string' && (BILLING_PIX_KEY_TYPES as readonly string[]).includes(value);
}

const BILLING_COMPETENCE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Competencia no formato YYYY-MM. */
export function isValidCompetence(value: unknown): value is string {
  return typeof value === 'string' && BILLING_COMPETENCE_PATTERN.test(value);
}

/** Competencia cobravel: formato valido e nunca anterior a janeiro de 2027 (§2). */
export function isChargeableCompetence(value: unknown): value is string {
  return isValidCompetence(value) && compareCompetence(value, BILLING_START_COMPETENCE) >= 0;
}

export type BillingEligibilityReason =
  | 'ok'
  | 'invalid_registration'
  | 'before_first_charge'
  | 'status_not_active'
  | 'lifecycle_not_active'
  | 'financially_suspended';

export type BillingEligibilityBusiness = {
  status?: string | null;
  lifecycle_state?: string | null;
  billing_suspended_at?: string | null;
  created_at?: string | null;
};

export type BillingEligibilityResult = {
  eligible: boolean;
  reason: BillingEligibilityReason;
  firstChargeCompetence: string | null;
};

/**
 * Elegibilidade de uma empresa para uma competencia (§4.2). Considera o estado
 * de cadastro (status), o ciclo de vida, a suspensao financeira e a data efetiva
 * de cadastro — nunca apenas o estado financeiro. A primeira cobranca ocorre na
 * competencia seguinte ao cadastro (piso 2027-01).
 */
export function evaluateBusinessBillingEligibility(
  business: BillingEligibilityBusiness | null | undefined,
  competence: string,
): BillingEligibilityResult {
  if (!business) return { eligible: false, reason: 'invalid_registration', firstChargeCompetence: null };

  const created = business.created_at ? new Date(business.created_at) : null;
  if (!created || Number.isNaN(created.getTime())) {
    return { eligible: false, reason: 'invalid_registration', firstChargeCompetence: null };
  }

  const first = firstChargeCompetence(created);
  if (compareCompetence(competence, first) < 0) {
    return { eligible: false, reason: 'before_first_charge', firstChargeCompetence: first };
  }
  if (business.status !== 'active') {
    return { eligible: false, reason: 'status_not_active', firstChargeCompetence: first };
  }
  if (business.lifecycle_state !== 'active') {
    return { eligible: false, reason: 'lifecycle_not_active', firstChargeCompetence: first };
  }
  if (business.billing_suspended_at) {
    return { eligible: false, reason: 'financially_suspended', firstChargeCompetence: first };
  }
  return { eligible: true, reason: 'ok', firstChargeCompetence: first };
}

export type BillingGenerationPreview = {
  competence: string;
  amountCents: number;
  eligibleCount: number;
  eligibleBusinessIds: string[];
  existingCount: number;
  newBusinessIds: string[];
  newCount: number;
  totalAmountCents: number;
};

/**
 * Previa de geracao (§4.3): calcula empresas elegiveis, mensalidades ja
 * existentes e novas, sem gravar. A gravacao idempotente usa a UNIQUE
 * (business_id, competence) — esta funcao apenas descreve o efeito esperado.
 */
export function buildBillingGenerationPreview(
  competence: string,
  businesses: Array<{ id: string } & BillingEligibilityBusiness>,
  existingBusinessIds: Iterable<string>,
  amountCents: number = BILLING_MONTHLY_AMOUNT_CENTS,
): BillingGenerationPreview {
  const existing = new Set<string>();
  for (const id of existingBusinessIds) existing.add(id);

  const eligibleBusinessIds: string[] = [];
  for (const business of businesses) {
    if (!business || typeof business.id !== 'string') continue;
    if (evaluateBusinessBillingEligibility(business, competence).eligible) {
      eligibleBusinessIds.push(business.id);
    }
  }

  const newBusinessIds = eligibleBusinessIds.filter((id) => !existing.has(id));

  return {
    competence,
    amountCents,
    eligibleCount: eligibleBusinessIds.length,
    eligibleBusinessIds,
    existingCount: existing.size,
    newBusinessIds,
    newCount: newBusinessIds.length,
    totalAmountCents: newBusinessIds.length * amountCents,
  };
}

export type BillingReportInvoice = {
  amount_cents?: number | null;
  status?: string | null;
  due_date?: string | null;
};

export type BillingReport = {
  competence: string;
  businessesWithInvoice: number;
  invoiceCount: number;
  paidAmountCents: number;
  pendingAmountCents: number;
  overdueAmountCents: number;
  confirmedPaymentCount: number;
};

/**
 * Resumo financeiro (§7.1) calculado somente a partir de registros reais:
 * pagos confirmados, pendentes e vencidos. Nunca inclui valores previstos.
 *
 * Mensalidades CANCELADAS (por exemplo, substituídas pelo reprocessamento
 * administrativo) não são cobranças vigentes: ficam preservadas no histórico,
 * mas nunca entram nas contagens nem nos valores deste resumo. Como o índice
 * único parcial garante no máximo uma mensalidade vigente por empresa e
 * competência, a contagem de vigentes equivale ao número de empresas cobradas.
 */
export function buildBillingReport(
  competence: string,
  invoices: BillingReportInvoice[],
  confirmedPaymentCount: number,
  now: Date,
): BillingReport {
  let paidAmountCents = 0;
  let pendingAmountCents = 0;
  let overdueAmountCents = 0;
  let liveCount = 0;

  for (const invoice of invoices || []) {
    if (invoice?.status === 'canceled') continue;
    liveCount += 1;
    const amount = typeof invoice?.amount_cents === 'number' ? invoice.amount_cents : BILLING_MONTHLY_AMOUNT_CENTS;
    if (invoice?.status === 'paid') {
      paidAmountCents += amount;
      continue;
    }
    const effective = effectiveInvoiceStatus(invoice?.status, invoice?.due_date ?? null, now);
    if (effective === 'overdue') overdueAmountCents += amount;
    else if (effective === 'open') pendingAmountCents += amount;
  }

  return {
    competence,
    businessesWithInvoice: liveCount,
    invoiceCount: liveCount,
    paidAmountCents,
    pendingAmountCents,
    overdueAmountCents,
    confirmedPaymentCount,
  };
}

export type BillingPixConfigInput = {
  pix_key_type?: unknown;
  pix_key?: unknown;
  pix_holder_name?: unknown;
  pix_holder_city?: unknown;
  instructions?: unknown;
};

export type BillingPixConfigNormalized = {
  pix_key_type: BillingPixKeyType;
  pix_key: string;
  pix_holder_name: string;
  pix_holder_city: string;
  instructions: string | null;
};

export type BillingPixConfigValidation =
  | { ok: true; value: BillingPixConfigNormalized }
  | { ok: false; errors: string[] };

function cleanBillingString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Valida os campos configuraveis de recebimento (§5). Somente os campos
 * existentes em billing_settings: tipo de chave, chave, recebedor, cidade e
 * instrucoes. Nunca inventa dados bancarios.
 */
export function validateBillingPixConfig(input: BillingPixConfigInput): BillingPixConfigValidation {
  const errors: string[] = [];
  const keyTypeRaw = typeof input?.pix_key_type === 'string' ? input.pix_key_type : '';
  if (!isBillingPixKeyType(keyTypeRaw)) errors.push('Tipo de chave Pix inválido.');

  const key = cleanBillingString(input?.pix_key, 160);
  if (!key) errors.push('Informe a chave Pix.');

  const holder = cleanBillingString(input?.pix_holder_name, 120);
  if (!holder) errors.push('Informe o nome do recebedor.');

  const city = cleanBillingString(input?.pix_holder_city, 60);
  if (!city) errors.push('Informe a cidade do recebedor.');

  const instructions = cleanBillingString(input?.instructions, 500);

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    value: {
      pix_key_type: keyTypeRaw as BillingPixKeyType,
      pix_key: key,
      pix_holder_name: holder,
      pix_holder_city: city,
      instructions: instructions || null,
    },
  };
}

export type BillingPayableInvoice = {
  status?: string | null;
  amount_cents?: number | null;
};

export type BillingConfirmationCheck =
  | { confirmable: true; amountCents: number; nextStatus: 'paid' }
  | { confirmable: false; reason: 'already_paid' | 'not_receivable' | 'invalid_amount' };

/**
 * Avalia se a fatura pode receber uma confirmacao manual (§8.2): exige valor
 * integral e situacao compativel com recebimento. Nunca permite duplicidade.
 */
export function evaluatePaymentConfirmation(invoice: BillingPayableInvoice | null | undefined): BillingConfirmationCheck {
  if (!invoice) return { confirmable: false, reason: 'not_receivable' };

  const status = typeof invoice.status === 'string' ? invoice.status : '';
  if (status === 'paid') return { confirmable: false, reason: 'already_paid' };

  const amount = typeof invoice.amount_cents === 'number' ? invoice.amount_cents : BILLING_MONTHLY_AMOUNT_CENTS;
  if (amount !== BILLING_MONTHLY_AMOUNT_CENTS) return { confirmable: false, reason: 'invalid_amount' };
  if (status !== 'open' && status !== 'overdue') return { confirmable: false, reason: 'not_receivable' };

  return { confirmable: true, amountCents: amount, nextStatus: 'paid' };
}

// ---------------------------------------------------------------------------
// FASE 4.2 — BR Code (Pix Copia e Cola) no padrao EMV, com CRC16-CCITT
// ---------------------------------------------------------------------------

/** CRC16/CCITT-FALSE (polinomio 0x1021, valor inicial 0xFFFF) — exigido pelo BR Code. */
export function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let index = 0; index < payload.length; index += 1) {
    crc ^= payload.charCodeAt(index) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function emvField(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

/** Normaliza texto para o BR Code: sem acentos, maiusculas, limites do padrao. */
function sanitizePixText(value: string, maxLength: number): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .toUpperCase();
}

export type PixBrCodeInput = {
  pixKey?: string | null;
  holderName?: string | null;
  holderCity?: string | null;
  amountCents?: number | null;
  txid?: string | null;
};

/**
 * Monta o BR Code (Pix Copia e Cola) no padrao EMV/BCB, com CRC16. Retorna null
 * quando faltam dados obrigatorios. Nao e um QR renderizado: e a cadeia valida
 * que qualquer app bancario lê. Nunca inventa dados bancarios (§5).
 */
export function buildPixBrCode(input: PixBrCodeInput): string | null {
  const key = typeof input.pixKey === 'string' ? input.pixKey.trim() : '';
  const name = sanitizePixText(typeof input.holderName === 'string' ? input.holderName : '', 25);
  const city = sanitizePixText(typeof input.holderCity === 'string' ? input.holderCity : '', 15);
  if (!key || !name || !city) return null;

  const txidRaw = typeof input.txid === 'string' ? input.txid.trim() : '';
  const txid = txidRaw && /^[A-Za-z0-9]{1,25}$/.test(txidRaw) ? txidRaw : '***';

  const amount =
    typeof input.amountCents === 'number' && Number.isFinite(input.amountCents) && input.amountCents > 0
      ? (input.amountCents / 100).toFixed(2)
      : null;

  let payload = emvField('00', '01');
  payload += emvField('26', emvField('00', 'br.gov.bcb.pix') + emvField('01', key));
  payload += emvField('52', '0000');
  payload += emvField('53', '986');
  if (amount) payload += emvField('54', amount);
  payload += emvField('58', 'BR');
  payload += emvField('59', name);
  payload += emvField('60', city);
  payload += emvField('62', emvField('05', txid));
  payload += '6304';

  return payload + crc16Ccitt(payload);
}

export type BillingAuditEntity = 'invoice' | 'payment' | 'link' | 'session' | 'settings' | 'business';

export type BillingAuditEntry = {
  entity: BillingAuditEntity;
  entityId?: string | null;
  action: string;
  actorId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
};

export const BILLING_AUDIT_ACTIONS = {
  invoiceGenerate: 'invoice_generate',
  invoiceReprocess: 'invoice_reprocess',
  settingsUpdate: 'settings_update',
  paymentConfirmRejected: 'payment_confirm_rejected',
  businessSuspend: 'billing_suspension',
  businessReactivate: 'billing_reactivation',
  delinquencyRun: 'delinquency_run',
  linkDelete: 'link_delete',
} as const;

/**
 * Entrada de auditoria da geracao de mensalidades (§9). Nunca inclui tokens,
 * chaves ou credenciais — apenas a competencia e as contagens.
 */
export function buildInvoiceGenerationAudit(
  competence: string,
  createdCount: number,
  existingCount: number,
  actorId: string,
): BillingAuditEntry {
  return {
    entity: 'invoice',
    entityId: null,
    action: BILLING_AUDIT_ACTIONS.invoiceGenerate,
    actorId,
    before: null,
    after: { competence, created: createdCount, existing: existingCount },
    reason: null,
  };
}

// ---------------------------------------------------------------------------
// FASE 4.6 — Reprocessamento administrativo de mensalidades por competência
//
// Corrige cobranças já gravadas com vencimento antigo quando a regra comercial
// muda legitimamente. Somente cobranças EM ABERTO/VENCIDAS e sem pagamento
// confirmado são elegíveis: elas são CANCELADAS LOGICAMENTE (status='canceled',
// nunca excluídas) e substituídas por novas cobranças com o vencimento vigente.
// Cobranças pagas, isentas ou canceladas são preservadas integralmente.
// ---------------------------------------------------------------------------

export type BillingReprocessInvoice = {
  id?: string | null;
  business_id?: string | null;
  status?: string | null;
  due_date?: string | null;
  amount_cents?: number | null;
};

export type BillingReprocessPreview = {
  competence: string;
  /** Total de mensalidades existentes na competência. */
  total: number;
  /** Em aberto (vencimento ainda não ultrapassado). */
  openCount: number;
  /** Vencidas (vencimento ultrapassado). */
  overdueCount: number;
  paidCount: number;
  canceledCount: number;
  exemptCount: number;
  /** Elegíveis: em aberto/vencidas, sem pagamento confirmado e com vencimento diferente do novo. */
  eligibleCount: number;
  /** Preservadas: pagas, isentas, canceladas ou já com o vencimento vigente. */
  protectedCount: number;
  /** Bloqueios: estado inconsistente (cobrança aberta com pagamento confirmado). */
  blockedCount: number;
  blockedReason: string | null;
  amountCents: number;
  /** Vencimento predominante atual entre as mensalidades existentes. */
  currentDueDate: string | null;
  /** Novo vencimento calculado pelas configurações vigentes. */
  newDueDate: string;
  /** Valor total envolvido nas substituições (elegíveis × valor individual). */
  totalAmountCents: number;
  /** Mudanças efetivamente necessárias: falso quando nada precisa ser reprocessado. */
  changesRequired: boolean;
};

export type BillingReprocessOptions = {
  dueDay?: number;
  amountCents?: number;
};

/**
 * Classifica as mensalidades de uma competência para o reprocessamento. Função
 * pura (sem acesso a banco) — a mesma regra é reproduzida na função
 * transacional da Migration 10. Nunca presume quantidade: deriva dos registros.
 *
 * Elegível: status em (open, overdue), sem pagamento confirmado e com
 * `due_date` diferente do novo vencimento (garante idempotência: reprocessar
 * novamente não altera nada quando o vencimento já está correto).
 */
export function buildBillingReprocessPreview(
  competence: string,
  invoices: BillingReprocessInvoice[] | null | undefined,
  paidInvoiceIds: Iterable<string>,
  now: Date,
  options: BillingReprocessOptions = {},
): BillingReprocessPreview {
  const dueDay = typeof options.dueDay === 'number' ? options.dueDay : BILLING_DUE_DAY;
  const amountCents = typeof options.amountCents === 'number' ? options.amountCents : BILLING_MONTHLY_AMOUNT_CENTS;
  const newDueDate = dueDateForCompetence(competence, dueDay);
  const today = fortalezaDateString(now);
  const paid = new Set<string>(paidInvoiceIds);

  let total = 0;
  let openCount = 0;
  let overdueCount = 0;
  let paidCount = 0;
  let canceledCount = 0;
  let exemptCount = 0;
  let eligibleCount = 0;
  let protectedCount = 0;
  let blockedCount = 0;
  const dueDateTally = new Map<string, number>();

  for (const invoice of invoices || []) {
    if (!invoice) continue;
    total += 1;
    const dueDate = typeof invoice.due_date === 'string' ? invoice.due_date : null;
    if (dueDate) dueDateTally.set(dueDate, (dueDateTally.get(dueDate) || 0) + 1);
    const status = typeof invoice.status === 'string' ? invoice.status : '';

    if (status === 'paid') {
      paidCount += 1;
      protectedCount += 1;
      continue;
    }
    if (status === 'canceled') {
      canceledCount += 1;
      continue;
    }
    if (status === 'exempt') {
      exemptCount += 1;
      protectedCount += 1;
      continue;
    }
    if (status !== 'open' && status !== 'overdue') {
      continue;
    }

    // Estado inconsistente: cobrança em aberto com pagamento já confirmado.
    // Nunca substituir sem segurança — sinaliza bloqueio.
    if (paid.has(String(invoice.id))) {
      blockedCount += 1;
      continue;
    }

    if (dueDate && dueDate > today) openCount += 1;
    else overdueCount += 1;

    if (dueDate === newDueDate) protectedCount += 1;
    else eligibleCount += 1;
  }

  let currentDueDate: string | null = null;
  let bestCount = 0;
  for (const [date, count] of dueDateTally) {
    if (count > bestCount || (count === bestCount && currentDueDate !== null && date < currentDueDate)) {
      bestCount = count;
      currentDueDate = date;
    }
  }

  const blockedReason =
    blockedCount > 0
      ? `${blockedCount} mensalidade(s) em aberto possuem pagamento confirmado (estado inconsistente). Reprocessamento bloqueado para preservar os registros.`
      : null;

  return {
    competence,
    total,
    openCount,
    overdueCount,
    paidCount,
    canceledCount,
    exemptCount,
    eligibleCount,
    protectedCount,
    blockedCount,
    blockedReason,
    amountCents,
    currentDueDate,
    newDueDate,
    totalAmountCents: eligibleCount * amountCents,
    changesRequired: blockedCount === 0 && eligibleCount > 0,
  };
}

/** Uma mensalidade é substituível: em aberto/vencida, sem pagamento confirmado e com vencimento divergente. */
export function isInvoiceReprocessEligible(
  invoice: BillingReprocessInvoice | null | undefined,
  paidInvoiceIds: Iterable<string>,
  newDueDate: string,
): boolean {
  if (!invoice) return false;
  const status = typeof invoice.status === 'string' ? invoice.status : '';
  if (status !== 'open' && status !== 'overdue') return false;
  if (new Set(paidInvoiceIds).has(String(invoice.id))) return false;
  return typeof invoice.due_date === 'string' && invoice.due_date !== newDueDate;
}

// ---------------------------------------------------------------------------
// FASE 4.3 — Suspensão e reativação automática por inadimplência
//
// Suspensão FINANCEIRA é distinta da suspensão ADMINISTRATIVA (Migration 04).
// A rotina só suspende empresas com status/lifecycle ativos e sem suspensão
// financeira prévia; o estado anterior é preservado nas colunas billing_prev_*
// (Migration 06) e restaurado somente na reativação, que exige que a suspensão
// tenha sido exclusivamente financeira.
// ---------------------------------------------------------------------------

/**
 * Motivo de ciclo de vida aplicado na suspensão financeira. Nunca sobrescreve
 * o motivo de uma suspensão administrativa: o motivo anterior é guardado em
 * `billing_prev_lifecycle_reason` e restaurado na reativação.
 */
export const BILLING_SUSPENSION_LIFECYCLE_REASON =
  'Suspensão automática por inadimplência da taxa de manutenção.';

export type BillingDelinquencyOrigin = 'automatic' | 'manual';

/** Primeiro dia em que a inadimplência de uma competência autoriza suspensão (dia 16). */
export function delinquencyStartDate(competence: string): string {
  return `${competence}-${String(BILLING_SUSPENSION_DAY).padStart(2, '0')}`;
}

export type BillingChargeableInvoice = {
  competence?: string | null;
  status?: string | null;
  due_date?: string | null;
};

/** Situações que ainda representam débito (não quitado). */
export function isChargeableInvoiceStatus(status: unknown): boolean {
  return status === 'open' || status === 'overdue';
}

/**
 * Fatura apta a justificar suspensão: precisa estar não quitada e a data local
 * já precisa ter ultrapassado o prazo de tolerância (dia 15), ou seja, a partir
 * do dia 16 da competência. Nunca suspende no vencimento nem na tolerância.
 */
export function isInvoiceSuspensionEligible(invoice: BillingChargeableInvoice | null | undefined, now: Date): boolean {
  if (!invoice) return false;
  const competence = typeof invoice.competence === 'string' ? invoice.competence : '';
  if (!isValidCompetence(competence)) return false;
  if (!isChargeableInvoiceStatus(invoice.status)) return false;
  return fortalezaDateString(now) >= delinquencyStartDate(competence);
}

/** Competências inadimplentes (não quitadas e fora da tolerância), ordenadas. */
export function collectDelinquentCompetences(
  invoices: Array<BillingChargeableInvoice | null | undefined> | null | undefined,
  now: Date,
): string[] {
  const competences = new Set<string>();
  for (const invoice of invoices || []) {
    if (isInvoiceSuspensionEligible(invoice, now)) {
      const competence = typeof invoice?.competence === 'string' ? invoice.competence : '';
      if (competence) competences.add(competence);
    }
  }
  return [...competences].sort(compareCompetence);
}

export type BillingDelinquencyBusiness = {
  id?: string | null;
  status?: string | null;
  lifecycle_state?: string | null;
  lifecycle_reason?: string | null;
  billing_suspended_at?: string | null;
};

export type BillingDelinquencyReason =
  | 'ok'
  | 'invalid_business'
  | 'already_financially_suspended'
  | 'administrative_state'
  | 'no_delinquent_invoice';

export type BillingDelinquencyResult = {
  shouldSuspend: boolean;
  reason: BillingDelinquencyReason;
  delinquentCompetences: string[];
};

/**
 * Decide a suspensão financeira de uma empresa (§5). Só suspende quando TODAS
 * as condições valem: empresa válida, não suspensa financeiramente (não
 * duplica operação), status e ciclo de vida ativos (não sobrescreve suspensão
 * administrativa) e ao menos uma competência inadimplente fora da tolerância.
 */
export function evaluateBusinessDelinquency(
  business: BillingDelinquencyBusiness | null | undefined,
  invoices: Array<BillingChargeableInvoice | null | undefined> | null | undefined,
  now: Date,
): BillingDelinquencyResult {
  if (!business || typeof business.id !== 'string' || !business.id) {
    return { shouldSuspend: false, reason: 'invalid_business', delinquentCompetences: [] };
  }
  if (business.billing_suspended_at) {
    return { shouldSuspend: false, reason: 'already_financially_suspended', delinquentCompetences: [] };
  }
  if (business.status !== 'active' || business.lifecycle_state !== 'active') {
    return { shouldSuspend: false, reason: 'administrative_state', delinquentCompetences: [] };
  }
  const delinquentCompetences = collectDelinquentCompetences(invoices, now);
  if (delinquentCompetences.length === 0) {
    return { shouldSuspend: false, reason: 'no_delinquent_invoice', delinquentCompetences: [] };
  }
  return { shouldSuspend: true, reason: 'ok', delinquentCompetences };
}

export type BillingReactivationBusiness = BillingDelinquencyBusiness & {
  billing_prev_status?: string | null;
  billing_prev_lifecycle_state?: string | null;
  billing_prev_lifecycle_reason?: string | null;
};

export type BillingReactivationReason =
  | 'ok'
  | 'not_financially_suspended'
  | 'administrative_impediment'
  | 'outstanding_delinquency';

export type BillingReactivationResult = {
  shouldReactivate: boolean;
  reason: BillingReactivationReason;
  restoreStatus: string | null;
  restoreLifecycleState: string | null;
  restoreLifecycleReason: string | null;
  outstandingCompetences: string[];
};

/**
 * Decide a reativação após quitação (§6). Só reativa quando a suspensão foi
 * EXCLUSIVAMENTE financeira (estado anterior preservado era ativo/ativo), não
 * há impedimento administrativo e não resta outra competência inadimplente
 * (o pagamento de uma competência não reativa enquanto outra justificar a
 * suspensão). Empresas com suspensão administrativa, desativadas ou encerradas
 * nunca são reativadas por este caminho.
 */
export function evaluateBusinessReactivation(
  business: BillingReactivationBusiness | null | undefined,
  invoices: Array<BillingChargeableInvoice | null | undefined> | null | undefined,
  now: Date,
): BillingReactivationResult {
  const empty = {
    restoreStatus: null,
    restoreLifecycleState: null,
    restoreLifecycleReason: null,
    outstandingCompetences: [] as string[],
  };

  if (!business || !business.billing_suspended_at) {
    return { shouldReactivate: false, reason: 'not_financially_suspended', ...empty };
  }
  if (business.billing_prev_status !== 'active' || business.billing_prev_lifecycle_state !== 'active') {
    return { shouldReactivate: false, reason: 'administrative_impediment', ...empty };
  }

  const outstandingCompetences = collectDelinquentCompetences(invoices, now);
  if (outstandingCompetences.length > 0) {
    return { shouldReactivate: false, reason: 'outstanding_delinquency', ...empty, outstandingCompetences };
  }

  return {
    shouldReactivate: true,
    reason: 'ok',
    restoreStatus: business.billing_prev_status,
    restoreLifecycleState: business.billing_prev_lifecycle_state,
    restoreLifecycleReason:
      typeof business.billing_prev_lifecycle_reason === 'string' && business.billing_prev_lifecycle_reason
        ? business.billing_prev_lifecycle_reason
        : null,
    outstandingCompetences: [],
  };
}

function formatSuspensionReason(competences: string[]): string {
  return `Suspensão financeira por inadimplência da taxa de manutenção (competência ${competences.join(', ')}).`;
}

/** Auditoria da suspensão financeira (§10). Sem PII; apenas competências e origem. */
export function buildBusinessSuspensionAudit(
  businessId: string,
  businessName: string | null,
  competences: string[],
  origin: BillingDelinquencyOrigin,
  actorId: string | null,
  suspendedAt: string,
  before: { status?: string | null; lifecycle_state?: string | null },
): BillingAuditEntry {
  return {
    entity: 'business',
    entityId: businessId,
    action: BILLING_AUDIT_ACTIONS.businessSuspend,
    actorId,
    before: { status: before.status ?? null, lifecycle_state: before.lifecycle_state ?? null },
    after: {
      business_name: businessName,
      status: 'inactive',
      lifecycle_state: 'suspended',
      billing_suspended_at: suspendedAt,
      delinquent_competences: competences,
      origin,
    },
    reason: formatSuspensionReason(competences),
  };
}

/** Auditoria da reativação financeira (§6/§10). */
export function buildBusinessReactivationAudit(
  businessId: string,
  businessName: string | null,
  origin: BillingDelinquencyOrigin,
  actorId: string | null,
  reactivatedAt: string,
  restored: { status: string | null; lifecycleState: string | null },
): BillingAuditEntry {
  return {
    entity: 'business',
    entityId: businessId,
    action: BILLING_AUDIT_ACTIONS.businessReactivate,
    actorId,
    before: { billing_suspended_at: true },
    after: {
      business_name: businessName,
      billing_suspended_at: null,
      restored_status: restored.status,
      restored_lifecycle_state: restored.lifecycleState,
      origin,
      reactivated_at: reactivatedAt,
    },
    reason: 'Reativação financeira após quitação da inadimplência.',
  };
}

export type BillingDelinquencyRunSummary = {
  origin: BillingDelinquencyOrigin;
  scannedBusinesses: number;
  suspended: Array<{ id: string; name: string | null; competences: string[] }>;
  reactivated: Array<{ id: string; name: string | null }>;
  errors: number;
  executedAt: string;
};

/** Auditoria do resumo de cada execução da rotina (§7/§10): origem, resultado e horário. */
export function buildDelinquencyRunAudit(summary: BillingDelinquencyRunSummary, actorId: string | null): BillingAuditEntry {
  return {
    entity: 'business',
    entityId: null,
    action: BILLING_AUDIT_ACTIONS.delinquencyRun,
    actorId,
    before: null,
    after: {
      origin: summary.origin,
      scanned_businesses: summary.scannedBusinesses,
      suspended_count: summary.suspended.length,
      reactivated_count: summary.reactivated.length,
      error_count: summary.errors,
      executed_at: summary.executedAt,
    },
    reason: null,
  };
}

// ---------------------------------------------------------------------------
// FASE 4.3 — Autenticação própria da execução automática (Vercel Cron)
// ---------------------------------------------------------------------------

/**
 * Extrai o segredo de cron sem misturar com a autenticação administrativa:
 * header dedicado `x-billing-cron-secret` ou `Authorization: Bearer <segredo>`
 * (formato que a Vercel Cron envia quando `CRON_SECRET` está definido).
 */
export function extractBillingCronSecret(headers: BillingHeaderBag): string | null {
  const explicit = firstHeaderValue(headers, 'x-billing-cron-secret');
  if (explicit) return explicit.trim();
  const authorization = firstHeaderValue(headers, 'authorization');
  const match = authorization ? authorization.match(/^Bearer\s+(.+)$/i) : null;
  return match ? match[1].trim() : null;
}

/** Comparação em tempo constante do segredo de cron. Ausência de segredo rejeita. */
export function verifyBillingCronSecret(provided: unknown, expected: unknown): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!provided || !expected) return false;
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(providedBuffer, expectedBuffer);
}

/**
 * Chave de ativação da execução automática da inadimplência (Fase 4.4, C.2).
 * Somente o valor literal `true` autoriza a automação. Ausente, `false` ou
 * qualquer outro valor mantêm a automação DESABILITADA — garantindo que o
 * primeiro deploy não execute suspensões automáticas sem autorização expressa.
 */
export function isBillingDelinquencyCronEnabled(raw: unknown): boolean {
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'true';
}
