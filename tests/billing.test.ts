import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  BILLING_ACCESS_BLOCK_MS,
  BILLING_ACCESS_MAX_ATTEMPTS,
  BILLING_ACCESS_WINDOW_MS,
  BILLING_AUDIT_ACTIONS,
  BILLING_COOKIE_NAME,
  BILLING_LINK_TOKEN_MIN_LENGTH,
  BILLING_MONTHLY_AMOUNT_CENTS,
  BILLING_SESSION_ABSOLUTE_MS,
  BILLING_SESSION_IDLE_MS,
  BILLING_START_COMPETENCE,
  billingRateLimitKeyHash,
  billingSessionAbsExpiry,
  billingSessionMatchesLink,
  buildBillingGenerationPreview,
  buildBillingReport,
  buildBillingReprocessPreview,
  buildInvoiceGenerationAudit,
  buildPixBrCode,
  clearBillingCookie,
  competenceOf,
  crc16Ccitt,
  dueDateForCompetence,
  effectiveInvoiceStatus,
  evaluateBillingRateLimit,
  evaluateBusinessBillingEligibility,
  evaluatePaymentConfirmation,
  firstChargeCompetence,
  formatBillingAmountCents,
  generateBillingToken,
  getForwardedClientIp,
  hashBillingIdentifier,
  hashBillingToken,
  isBillingLinkUsable,
  isBillingPixPayableStatus,
  isBillingSessionActive,
  isChargeableCompetence,
  isSameOriginBillingRequest,
  isValidBillingToken,
  isValidCompetence,
  nextCompetence,
  readBillingCookie,
  serializeBillingCookie,
  shouldTouchBillingSession,
  toleranceEndDate,
  validateBillingPixConfig,
} from '../server/billing.ts';

import {
  BILLING_SUSPENSION_DAY,
  BILLING_SUSPENSION_LIFECYCLE_REASON,
  buildBusinessReactivationAudit,
  buildBusinessSuspensionAudit,
  buildDelinquencyRunAudit,
  collectDelinquentCompetences,
  delinquencyStartDate,
  evaluateBusinessDelinquency,
  evaluateBusinessReactivation,
  extractBillingCronSecret,
  fortalezaDateString,
  isBillingDelinquencyCronEnabled,
  isChargeableInvoiceStatus,
  isInvoiceReprocessEligible,
  isInvoiceSuspensionEligible,
  verifyBillingCronSecret,
} from '../server/billing.ts';

import QRCodeLib from 'qrcode';
import jsQrPkg from 'jsqr';
import pngLib from 'pngjs';

// Decodificacao de QR nos testes (§5.2): comprova a correspondencia exata entre
// a imagem PNG gerada e a cadeia BR Code original.
const jsQR = (jsQrPkg as unknown as { default?: unknown }).default ?? jsQrPkg;
const PNG = (
  pngLib as unknown as { PNG: { sync: { read(data: Buffer): { data: Uint8Array; width: number; height: number } } } }
).PNG;

function decodeQrPng(buffer: Buffer): string | null {
  const png = PNG.sync.read(buffer);
  const result = (jsQR as (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null)(
    new Uint8ClampedArray(png.data),
    png.width,
    png.height,
  );
  return result ? result.data : null;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------
// §11.1 - Token criptograficamente seguro
// ---------------------------------------------------------------------------

test('generateBillingToken produz token seguro de 256 bits', () => {
  const token = generateBillingToken();
  assert.ok(token.length >= BILLING_LINK_TOKEN_MIN_LENGTH);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  // 32 bytes em base64url => 43 caracteres.
  assert.equal(token.length, 43);
});

test('generateBillingToken nao se repete entre chamadas', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i += 1) {
    const token = generateBillingToken();
    assert.ok(!seen.has(token), 'token repetido gerado');
    seen.add(token);
  }
});

// ---------------------------------------------------------------------------
// §11.2 - Apenas o hash e armazenado
// ---------------------------------------------------------------------------

test('hashBillingToken e SHA-256 hex deterministico e diferente do token', () => {
  const token = generateBillingToken();
  const hash = hashBillingToken(token);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, token);
  assert.equal(hashBillingToken(token), hash);
});

test('isValidBillingToken rejeita valores ausentes, curtos ou com caracteres invalidos', () => {
  assert.equal(isValidBillingToken(undefined), false);
  assert.equal(isValidBillingToken(''), false);
  assert.equal(isValidBillingToken('abc'), false);
  assert.equal(isValidBillingToken('a'.repeat(40) + '/+=%'), false);
  assert.equal(isValidBillingToken(generateBillingToken()), true);
});

// ---------------------------------------------------------------------------
// §11.3 - Link valido / invalido / expirado / revogado
// ---------------------------------------------------------------------------

test('isBillingLinkUsable reconhece link ativo', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  assert.equal(isBillingLinkUsable({ id: 'l1', business_id: 'b1', revoked_at: null, expires_at: null }, now), true);
});

test('isBillingLinkUsable rejeita link inexistente, revogado e expirado', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  assert.equal(isBillingLinkUsable(null, now), false);
  assert.equal(isBillingLinkUsable({ id: 'l1', revoked_at: '2027-02-01T00:00:00Z' }, now), false);
  assert.equal(isBillingLinkUsable({ id: 'l1', expires_at: '2027-02-01T00:00:00Z' }, now), false);
  // Expirado exatamente agora tambem e invalido.
  assert.equal(isBillingLinkUsable({ id: 'l1', expires_at: '2027-03-01T12:00:00Z' }, now), false);
});

// ---------------------------------------------------------------------------
// §11.4 / §11.5 / §11.6 / §11.7 - Sessao
// ---------------------------------------------------------------------------

test('billingSessionAbsExpiry define limite absoluto de 30 dias', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  assert.equal(billingSessionAbsExpiry(now).getTime() - now.getTime(), BILLING_SESSION_ABSOLUTE_MS);
});

test('isBillingSessionActive rejeita sessao ausente ou revogada', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  assert.equal(isBillingSessionActive(null, now), false);
  assert.equal(
    isBillingSessionActive(
      { revoked_at: '2027-03-01T00:00:00Z', last_seen_at: now.toISOString(), abs_expires_at: new Date(now.getTime() + DAY).toISOString() },
      now,
    ),
    false,
  );
});

test('isBillingSessionActive expira por inatividade acima de 30 minutos', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  const active = {
    revoked_at: null,
    abs_expires_at: new Date(now.getTime() + DAY).toISOString(),
  };
  assert.equal(isBillingSessionActive({ ...active, last_seen_at: new Date(now.getTime() - 10 * 60 * 1000).toISOString() }, now), true);
  assert.equal(
    isBillingSessionActive({ ...active, last_seen_at: new Date(now.getTime() - BILLING_SESSION_IDLE_MS - 1000).toISOString() }, now),
    false,
  );
});

test('isBillingSessionActive respeita o limite absoluto mesmo com atividade recente', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  assert.equal(
    isBillingSessionActive({ revoked_at: null, last_seen_at: now.toISOString(), abs_expires_at: now.toISOString() }, now),
    false,
  );
});

test('shouldTouchBillingSession aplica throttle de renovacao', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  assert.equal(shouldTouchBillingSession({ last_seen_at: now.toISOString() }, now), false);
  assert.equal(shouldTouchBillingSession({ last_seen_at: new Date(now.getTime() - 5 * 60 * 1000).toISOString() }, now), true);
  assert.equal(shouldTouchBillingSession(null, now), true);
});

// ---------------------------------------------------------------------------
// §11.9 - Isolamento entre empresas (anti cross-tenant)
// ---------------------------------------------------------------------------

test('billingSessionMatchesLink exige mesma empresa e mesmo link', () => {
  const link = { id: 'link-1', business_id: 'biz-1' };
  assert.equal(billingSessionMatchesLink({ link_id: 'link-1', business_id: 'biz-1' }, link), true);
  assert.equal(billingSessionMatchesLink({ link_id: 'link-2', business_id: 'biz-1' }, link), false);
  assert.equal(billingSessionMatchesLink({ link_id: 'link-1', business_id: 'biz-2' }, link), false);
  assert.equal(billingSessionMatchesLink(null, link), false);
  assert.equal(billingSessionMatchesLink({ link_id: 'link-1', business_id: 'biz-1' }, null), false);
});

// ---------------------------------------------------------------------------
// §11.12 - Rate limiting persistente
// ---------------------------------------------------------------------------

test('evaluateBillingRateLimit permite ate o maximo e bloqueia em seguida', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  const options = { maxAttempts: 3, windowMs: BILLING_ACCESS_WINDOW_MS, blockMs: BILLING_ACCESS_BLOCK_MS };

  let row: { attempts: number | null; window_started_at: string | null; blocked_until: string | null } = {
    attempts: null,
    window_started_at: null,
    blocked_until: null,
  };

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const decision = evaluateBillingRateLimit(row, now, options);
    assert.equal(decision.allowed, true, `tentativa ${attempt} deveria ser permitida`);
    assert.equal(decision.attempts, attempt);
    row = { attempts: decision.attempts, window_started_at: decision.windowStartedAt.toISOString(), blocked_until: null };
  }

  const blocked = evaluateBillingRateLimit(row, now, options);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.blockedUntil);
});

test('evaluateBillingRateLimit mantem bloqueio ativo e libera apos expirar', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  const options = { maxAttempts: 3, windowMs: BILLING_ACCESS_WINDOW_MS, blockMs: BILLING_ACCESS_BLOCK_MS };
  const blockedRow = {
    attempts: 4,
    window_started_at: now.toISOString(),
    blocked_until: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
  };
  assert.equal(evaluateBillingRateLimit(blockedRow, now, options).allowed, false);

  const later = new Date(now.getTime() + BILLING_ACCESS_BLOCK_MS + 1000);
  assert.equal(evaluateBillingRateLimit(blockedRow, later, options).allowed, true);
});

test('evaluateBillingRateLimit reinicia quando a janela expira', () => {
  const now = new Date('2027-03-01T12:00:00Z');
  const options = { maxAttempts: 3, windowMs: BILLING_ACCESS_WINDOW_MS, blockMs: BILLING_ACCESS_BLOCK_MS };
  const staleRow = {
    attempts: 3,
    window_started_at: new Date(now.getTime() - BILLING_ACCESS_WINDOW_MS - 1000).toISOString(),
    blocked_until: null,
  };
  const decision = evaluateBillingRateLimit(staleRow, now, options);
  assert.equal(decision.allowed, true);
  assert.equal(decision.attempts, 1);
});

test('billingRateLimitKeyHash e estavel e nao expoe o IP', () => {
  const hash = billingRateLimitKeyHash('billing_access', '203.0.113.7');
  assert.equal(hash, billingRateLimitKeyHash('billing_access', '203.0.113.7'));
  assert.notEqual(hash, billingRateLimitKeyHash('billing_access', '203.0.113.8'));
  assert.ok(!hash.includes('203.0.113.7'));
});

// ---------------------------------------------------------------------------
// §11.10 - Protecao CSRF / Origin
// ---------------------------------------------------------------------------

test('isSameOriginBillingRequest rejeita cross-site e origem divergente', () => {
  assert.equal(isSameOriginBillingRequest({ 'sec-fetch-site': 'cross-site' }), false);
  assert.equal(
    isSameOriginBillingRequest({ origin: 'https://evil.example', host: 'temaki.example' }),
    false,
  );
});

test('isSameOriginBillingRequest aceita mesma origem e requisicoes sem Origin', () => {
  assert.equal(isSameOriginBillingRequest({ 'sec-fetch-site': 'same-origin' }), true);
  assert.equal(isSameOriginBillingRequest({}), true);
  assert.equal(
    isSameOriginBillingRequest({ origin: 'https://temaki.example', host: 'temaki.example' }),
    true,
  );
  assert.equal(
    isSameOriginBillingRequest({ origin: 'https://temaki.example', 'x-forwarded-host': 'temaki.example' }),
    true,
  );
});

// ---------------------------------------------------------------------------
// §5 - Cookie de sessao HttpOnly
// ---------------------------------------------------------------------------

test('serializeBillingCookie sempre inclui HttpOnly, SameSite=Lax e Path restrito', () => {
  const cookie = serializeBillingCookie('abc123', { secure: true, maxAgeSeconds: 3600 });
  assert.ok(cookie.startsWith(`${BILLING_COOKIE_NAME}=abc123`));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Max-Age=3600/);
  assert.match(cookie, /Path=\/api\/billing/);
});

test('clearBillingCookie expira o cookie imediatamente', () => {
  const cookie = clearBillingCookie({ secure: true });
  assert.match(cookie, /Max-Age=0/);
  assert.match(cookie, new RegExp(`^${BILLING_COOKIE_NAME}=;`));
});

test('readBillingCookie extrai apenas o cookie financeiro', () => {
  assert.equal(readBillingCookie(`${BILLING_COOKIE_NAME}=tok123; other=xyz`), 'tok123');
  assert.equal(readBillingCookie('other=xyz'), null);
  assert.equal(readBillingCookie(undefined), null);
  assert.equal(readBillingCookie(`${BILLING_COOKIE_NAME}=a%2Fb`), 'a/b');
});

// ---------------------------------------------------------------------------
// §3 - Regras de competencia e vencimento
// ---------------------------------------------------------------------------

test('competencia e datas no fuso America/Fortaleza', () => {
  // 02:00 UTC = 23:00 do dia anterior em Fortaleza (UTC-3).
  assert.equal(competenceOf(new Date('2026-12-10T02:00:00Z')), '2026-12');
  assert.equal(competenceOf(new Date('2026-12-10T12:00:00Z')), '2026-12');
  assert.equal(nextCompetence('2026-12'), '2027-01');
  assert.equal(dueDateForCompetence('2027-01'), '2027-01-10');
  assert.equal(toleranceEndDate('2027-01'), '2027-01-15');
});

test('firstChargeCompetence usa o mes seguinte com piso em 2027-01', () => {
  assert.equal(firstChargeCompetence(new Date('2026-08-10T12:00:00Z')), '2027-01');
  assert.equal(firstChargeCompetence(new Date('2026-12-10T12:00:00Z')), '2027-01');
  assert.equal(firstChargeCompetence(new Date('2027-03-10T12:00:00Z')), '2027-04');
});

test('effectiveInvoiceStatus deriva atraso sem inventar estados', () => {
  const now = new Date('2027-02-01T12:00:00Z');
  assert.equal(effectiveInvoiceStatus('open', '2027-01-10', now), 'overdue');
  assert.equal(effectiveInvoiceStatus('open', '2027-03-10', now), 'open');
  assert.equal(effectiveInvoiceStatus('paid', '2027-01-10', now), 'paid');
  assert.equal(effectiveInvoiceStatus('exempt', null, now), 'exempt');
  assert.equal(effectiveInvoiceStatus('desconhecido', null, now), 'open');
});

test('formatBillingAmountCents formata o valor mensal em BRL', () => {
  const formatted = formatBillingAmountCents(BILLING_MONTHLY_AMOUNT_CENTS);
  assert.match(formatted, /20,00/);
});

// ---------------------------------------------------------------------------
// Helpers de headers
// ---------------------------------------------------------------------------

test('getForwardedClientIp usa o primeiro IP do x-forwarded-for', () => {
  assert.equal(getForwardedClientIp({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }), '203.0.113.7');
  assert.equal(getForwardedClientIp({ 'x-real-ip': '198.51.100.9' }), '198.51.100.9');
  assert.equal(getForwardedClientIp({}), 'unknown');
});

test('hashBillingIdentifier nunca e reversivel ao valor original', () => {
  const hash = hashBillingIdentifier('ip', '203.0.113.7');
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.ok(!hash.includes('203.0.113.7'));
});

// ===========================================================================
// FASE 4.2 - Mensalidades, Pix, confirmacao e auditoria (§11)
// ===========================================================================

// §11.1 - Competencia minima janeiro de 2027
test('§11.1 competencia cobravel nunca e anterior a janeiro de 2027', () => {
  assert.equal(BILLING_START_COMPETENCE, '2027-01');
  assert.equal(isChargeableCompetence('2027-01'), true);
  assert.equal(isChargeableCompetence('2027-02'), true);
  assert.equal(isChargeableCompetence('2026-12'), false);
  assert.equal(isChargeableCompetence('2027-13'), false);
  assert.equal(isChargeableCompetence('2027-00'), false);
  assert.equal(isChargeableCompetence('2027-1'), false);
  assert.equal(isValidCompetence('2027-12'), true);
});

// §11.2 - Vencimento no fuso America/Fortaleza
test('§11.2 vencimento e tolerancia derivam atraso no fuso correto', () => {
  assert.equal(dueDateForCompetence('2027-01'), '2027-01-10');
  assert.equal(toleranceEndDate('2027-01'), '2027-01-15');
  // Fortaleza = UTC-3: 03:00 UTC do dia 11 ja e 00:00 do dia 11 local -> atraso.
  assert.equal(effectiveInvoiceStatus('open', '2027-01-10', new Date('2027-01-11T03:00:00Z')), 'overdue');
  // 23:59 do dia 10 local (02:59 UTC do dia 11) ainda esta no prazo.
  assert.equal(effectiveInvoiceStatus('open', '2027-01-10', new Date('2027-01-11T02:59:00Z')), 'open');
});

// §11.3 / §11.4 / §11.5 - Elegibilidade
test('§11.3 empresa cadastrada antes da competencia e elegivel', () => {
  const result = evaluateBusinessBillingEligibility(
    { status: 'active', lifecycle_state: 'active', billing_suspended_at: null, created_at: '2026-12-10T12:00:00Z' },
    '2027-03',
  );
  assert.equal(result.eligible, true);
  assert.equal(result.reason, 'ok');
  assert.equal(result.firstChargeCompetence, '2027-01');
});

test('§11.4 empresa cadastrada durante a competencia so cobra na seguinte', () => {
  const result = evaluateBusinessBillingEligibility(
    { status: 'active', lifecycle_state: 'active', created_at: '2027-03-05T12:00:00Z' },
    '2027-03',
  );
  assert.equal(result.eligible, false);
  assert.equal(result.reason, 'before_first_charge');
  assert.equal(result.firstChargeCompetence, '2027-04');
});

test('§11.5 exclui empresas nao elegiveis (cadastro, ciclo de vida e suspensao)', () => {
  const base = { created_at: '2026-01-01T12:00:00Z' };
  assert.equal(evaluateBusinessBillingEligibility({ ...base, status: 'pending', lifecycle_state: 'active' }, '2027-03').reason, 'status_not_active');
  assert.equal(evaluateBusinessBillingEligibility({ ...base, status: 'active', lifecycle_state: 'closed' }, '2027-03').reason, 'lifecycle_not_active');
  assert.equal(
    evaluateBusinessBillingEligibility({ ...base, status: 'active', lifecycle_state: 'active', billing_suspended_at: '2027-02-01T00:00:00Z' }, '2027-03').reason,
    'financially_suspended',
  );
  assert.equal(evaluateBusinessBillingEligibility({ ...base, status: 'active', lifecycle_state: 'active', created_at: 'invalido' }, '2027-03').reason, 'invalid_registration');
  assert.equal(evaluateBusinessBillingEligibility(null, '2027-03').eligible, false);
});

// §11.6 / §11.7 / §11.8 - Previa, geracao idempotente e prevencao de duplicatas
test('§11.6/§11.7/§11.8 previa de geracao e idempotencia por competencia', () => {
  const businesses = [
    { id: 'b1', status: 'active', lifecycle_state: 'active', created_at: '2026-12-01T12:00:00Z' },
    { id: 'b2', status: 'active', lifecycle_state: 'active', created_at: '2026-12-01T12:00:00Z' },
    { id: 'b3', status: 'pending', lifecycle_state: 'active', created_at: '2026-12-01T12:00:00Z' },
    { id: 'b4', status: 'active', lifecycle_state: 'active', created_at: '2027-02-10T12:00:00Z' },
  ];

  const first = buildBillingGenerationPreview('2027-03', businesses, []);
  assert.equal(first.eligibleCount, 3);
  assert.equal(first.existingCount, 0);
  assert.equal(first.newCount, 3);
  assert.equal(first.totalAmountCents, 3 * BILLING_MONTHLY_AMOUNT_CENTS);
  assert.deepEqual([...first.newBusinessIds].sort(), ['b1', 'b2', 'b4']);

  // Reexecucao: as ja existentes nao sao duplicadas nem recontadas como novas.
  const second = buildBillingGenerationPreview('2027-03', businesses, ['b1', 'b2', 'b4']);
  assert.equal(second.existingCount, 3);
  assert.equal(second.newCount, 0);
  assert.equal(second.totalAmountCents, 0);

  // Geracao parcial: apenas as ausentes entram como novas.
  const partial = buildBillingGenerationPreview('2027-03', businesses, ['b1']);
  assert.equal(partial.newCount, 2);
  assert.equal(partial.totalAmountCents, 2 * BILLING_MONTHLY_AMOUNT_CENTS);
});

// §11.9 - Configuracao Pix
test('§11.9 validacao da configuracao Pix (somente campos existentes)', () => {
  const invalid = validateBillingPixConfig({ pix_key_type: 'pix', pix_key: '', pix_holder_name: '', pix_holder_city: '' });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.ok(invalid.errors.length >= 4);

  const valid = validateBillingPixConfig({
    pix_key_type: 'cnpj',
    pix_key: '12.345.678/0001-90',
    pix_holder_name: 'Tem Aki no Bairro',
    pix_holder_city: 'Nova Terra',
    instructions: 'Informe a competencia no comprovante.',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.pix_key_type, 'cnpj');
    assert.equal(valid.value.pix_key, '12.345.678/0001-90');
    assert.equal(valid.value.pix_holder_city, 'Nova Terra');
    assert.equal(valid.value.instructions, 'Informe a competencia no comprovante.');
  }
});

// §5 - BR Code (Pix Copia e Cola) EMV com CRC16 valido
test('§5 BR Code EMV e montado com CRC16 verificavel', () => {
  const brcode = buildPixBrCode({
    pixKey: '12345678900',
    holderName: 'Tem Aki no Bairro',
    holderCity: 'Nova Terra',
    amountCents: BILLING_MONTHLY_AMOUNT_CENTS,
  });
  assert.ok(brcode);
  const value = brcode as string;
  assert.ok(value.startsWith('000201'));
  assert.ok(value.includes('br.gov.bcb.pix'));
  assert.ok(value.includes('5303986'));
  assert.ok(value.includes('540520.00'));
  // Recalculo do CRC16-CCITT deve reproduzir os 4 ultimos digitos.
  assert.equal(crc16Ccitt(value.slice(0, -4)), value.slice(-4));
  // Sem dados obrigatorios nao ha BR Code.
  assert.equal(buildPixBrCode({ pixKey: '', holderName: 'X', holderCity: 'Y' }), null);
  assert.equal(buildPixBrCode({ pixKey: 'k', holderName: '', holderCity: '' }), null);
});

// §11.10 / §11.11 - Leitura do associado e isolamento entre empresas
test('§11.10/§11.11 associado le apenas a propria empresa (anti cross-tenant)', () => {
  const linkA = { id: 'link-a', business_id: 'biz-a' };
  const linkB = { id: 'link-b', business_id: 'biz-b' };
  assert.equal(billingSessionMatchesLink({ link_id: 'link-a', business_id: 'biz-a' }, linkA), true);
  // Sessao de A nao casa com o link de B.
  assert.equal(billingSessionMatchesLink({ link_id: 'link-a', business_id: 'biz-a' }, linkB), false);
  assert.equal(billingSessionMatchesLink({ link_id: 'link-b', business_id: 'biz-b' }, linkA), false);
});

// §11.12 / §11.13 / §11.14 / §11.15 - Confirmacao, duplicidade, valor e consistencia
test('§11.12/§11.13/§11.14/§11.15 confirmacao exige valor integral e estado receptivel', () => {
  const payable = evaluatePaymentConfirmation({ status: 'open', amount_cents: BILLING_MONTHLY_AMOUNT_CENTS });
  assert.equal(payable.confirmable, true);
  if (payable.confirmable) {
    assert.equal(payable.amountCents, BILLING_MONTHLY_AMOUNT_CENTS);
    assert.equal(payable.nextStatus, 'paid');
  }

  // Fatura vencida tambem pode ser confirmada.
  assert.equal(evaluatePaymentConfirmation({ status: 'overdue', amount_cents: BILLING_MONTHLY_AMOUNT_CENTS }).confirmable, true);

  // Duplicidade bloqueada.
  assert.deepEqual(evaluatePaymentConfirmation({ status: 'paid', amount_cents: BILLING_MONTHLY_AMOUNT_CENTS }), {
    confirmable: false,
    reason: 'already_paid',
  });

  // Valor diferente do integral bloqueado.
  assert.deepEqual(evaluatePaymentConfirmation({ status: 'open', amount_cents: 1500 }), {
    confirmable: false,
    reason: 'invalid_amount',
  });

  // Estado que nao permite recebimento.
  assert.deepEqual(evaluatePaymentConfirmation({ status: 'canceled', amount_cents: BILLING_MONTHLY_AMOUNT_CENTS }), {
    confirmable: false,
    reason: 'not_receivable',
  });
  assert.deepEqual(evaluatePaymentConfirmation(null), { confirmable: false, reason: 'not_receivable' });
});

// §11.16 - Registro de auditoria
test('§11.16 auditoria da geracao registra competencia e contagens sem segredos', () => {
  const entry = buildInvoiceGenerationAudit('2027-03', 4, 1, 'admin-1');
  assert.equal(entry.entity, 'invoice');
  assert.equal(entry.action, BILLING_AUDIT_ACTIONS.invoiceGenerate);
  assert.equal(entry.actorId, 'admin-1');
  assert.deepEqual(entry.after, { competence: '2027-03', created: 4, existing: 1 });
  assert.ok(!/token|pix_key|secret|password|credential/i.test(JSON.stringify(entry)));
});

// §11.17 / §11.18 - Rejeicao de usuario nao autorizado e protecao das rotas admin
//
// O modulo `server/auth.ts` nao e importavel sob o runner de TypeScript nativo do
// Node (usa especificador relativo `.js`, convencao do build da Vercel). O guard
// de autorizacao e verificado diretamente na fonte das rotas, garantindo que
// cada endpoint administrativo do financeiro exige papel admin no servidor.
const apiSource = readFileSync(fileURLToPath(new URL('../api/[...path].ts', import.meta.url)), 'utf8');
const billingServiceSource = readFileSync(fileURLToPath(new URL('../src/services/billing.ts', import.meta.url)), 'utf8');

test('§11.17/§11.18 rotas administrativas do financeiro exigem papel admin no servidor', () => {
  const adminGuards = apiSource.match(/requireRole\(user, \['admin'\]\)/g) || [];
  // Endpoints administrativos: links (POST/DELETE), settings (PUT), invoices (preview/generate/confirm/list/detail), report.
  assert.ok(adminGuards.length >= 6, `esperado guard admin nos endpoints administrativos (encontrado ${adminGuards.length})`);
  // O acesso por link/sessao continua protegido por CSRF de mesma origem.
  assert.ok(apiSource.includes('isSameOriginBillingRequest'));
  // Nenhuma credencial privilegiada pode vazar para o cliente do navegador.
  assert.ok(!/SERVICE_ROLE|service_role/i.test(billingServiceSource));
});


// §7.1 - Resumo financeiro calculado apenas de registros reais
test('§7.1 resumo separa pago, pendente e vencido sem contar previsto', () => {
  const now = new Date('2027-02-01T12:00:00Z');
  const report = buildBillingReport(
    '2027-01',
    [
      { status: 'paid', amount_cents: 2000, due_date: '2027-01-10' },
      { status: 'open', amount_cents: 2000, due_date: '2027-01-10' },
      { status: 'open', amount_cents: 2000, due_date: '2027-03-10' },
      { status: 'exempt', amount_cents: 2000, due_date: null },
    ],
    1,
    now,
  );
  assert.equal(report.invoiceCount, 4);
  assert.equal(report.paidAmountCents, 2000);
  assert.equal(report.overdueAmountCents, 2000);
  assert.equal(report.pendingAmountCents, 2000);
  assert.equal(report.confirmedPaymentCount, 1);
});

// ===========================================================================
// FASE 4.3 - Suspensao e reativacao automatica por inadimplencia (§11)
//
// Regras: R$ 20,00/mes, vencimento dia 10, tolerancia ate o dia 15, suspensao
// financeira a partir do dia 16 (fuso America/Fortaleza). Datas controladas e
// dados simulados — nenhuma escrita real no banco de producao.
// ===========================================================================

type TestBusiness = {
  id: string;
  status: string;
  lifecycle_state: string;
  lifecycle_reason?: string | null;
  billing_suspended_at?: string | null;
  billing_prev_status?: string | null;
  billing_prev_lifecycle_state?: string | null;
  billing_prev_lifecycle_reason?: string | null;
};

const activeBusiness = (overrides: Partial<TestBusiness> = {}): TestBusiness => ({
  id: 'biz-1',
  status: 'active',
  lifecycle_state: 'active',
  lifecycle_reason: null,
  billing_suspended_at: null,
  ...overrides,
});

const openInvoice = (competence: string, overrides: Record<string, unknown> = {}) => ({
  competence,
  status: 'open',
  due_date: dueDateForCompetence(competence),
  ...overrides,
});

// Recorte do bloco de controle de inadimplencia na fonte das rotas (rotina
// centralizada + endpoints de cron/status/previa/execucao manual).
const delinquencyBlock = apiSource.slice(
  apiSource.indexOf('DELINQUENCY_BUSINESS_SELECT'),
  apiSource.indexOf("if (resource === 'favorites')"),
);

// ---------------------------------------------------------------------------
// Datas e vencimentos
// ---------------------------------------------------------------------------

test('§4.3.1 dia 10 (vencimento) nao provoca suspensao', () => {
  const now = new Date('2027-01-10T12:00:00Z');
  assert.equal(delinquencyStartDate('2027-01'), '2027-01-16');
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-01'), now), false);
  const result = evaluateBusinessDelinquency(activeBusiness(), [openInvoice('2027-01')], now);
  assert.equal(result.shouldSuspend, false);
  assert.equal(result.reason, 'no_delinquent_invoice');
});

test('§4.3.2 dia 15 (fim da tolerancia) ainda nao suspende', () => {
  const now = new Date('2027-01-15T18:00:00Z');
  assert.equal(fortalezaDateString(now), '2027-01-15');
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-01'), now), false);
  assert.equal(evaluateBusinessDelinquency(activeBusiness(), [openInvoice('2027-01')], now).shouldSuspend, false);
});

test('§4.3.3 dia 16 suspende empresa inadimplente elegivel', () => {
  const now = new Date('2027-01-16T12:00:00Z');
  const result = evaluateBusinessDelinquency(activeBusiness(), [openInvoice('2027-01')], now);
  assert.equal(result.shouldSuspend, true);
  assert.equal(result.reason, 'ok');
  assert.deepEqual(result.delinquentCompetences, ['2027-01']);
});

test('§4.3.4 mudanca de mes e ano reposiciona a competencia responsavel', () => {
  // Virada de ano: 15/12/2026 ainda nao; 16/12/2026 ja suspende a competencia 2026-12.
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2026-12'), new Date('2026-12-15T18:00:00Z')), false);
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2026-12'), new Date('2026-12-16T18:00:00Z')), true);
  // 2027-01 nao esta vencida durante dezembro/2026.
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-01'), new Date('2026-12-25T12:00:00Z')), false);
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-01'), new Date('2027-01-16T12:00:00Z')), true);
});

test('§4.3.4b virada de mes em fevereiro e meses de 30/31 dias mantem as datas', () => {
  // Fevereiro (28 dias em 2027): vencimento dia 10, tolerancia ate 15, suspensao dia 16.
  assert.equal(dueDateForCompetence('2027-02'), '2027-02-10');
  assert.equal(toleranceEndDate('2027-02'), '2027-02-15');
  assert.equal(delinquencyStartDate('2027-02'), '2027-02-16');
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-02'), new Date('2027-02-15T18:00:00Z')), false);
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-02'), new Date('2027-02-16T18:00:00Z')), true);
  // Mes de 31 dias (marco): nao desloca as datas.
  assert.equal(dueDateForCompetence('2027-03'), '2027-03-10');
  assert.equal(toleranceEndDate('2027-03'), '2027-03-15');
  assert.equal(delinquencyStartDate('2027-03'), '2027-03-16');
  // Mes de 30 dias (abril): idem.
  assert.equal(dueDateForCompetence('2027-04'), '2027-04-10');
  assert.equal(toleranceEndDate('2027-04'), '2027-04-15');
  assert.equal(delinquencyStartDate('2027-04'), '2027-04-16');
  // Virada de fevereiro para marco: a competencia reposiciona no dia 1.
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-02'), new Date('2027-03-01T12:00:00Z')), true);
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-03'), new Date('2027-03-01T12:00:00Z')), false);
});

test('§4.3.5 o corte do dia 16 respeita o fuso America/Fortaleza', () => {
  // 02:00 UTC do dia 16 = 23:00 do dia 15 em Fortaleza (UTC-3) -> ainda em tolerancia.
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-01'), new Date('2027-01-16T02:00:00Z')), false);
  // 03:00 UTC do dia 16 = 00:00 do dia 16 em Fortaleza -> elegivel.
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-01'), new Date('2027-01-16T03:00:00Z')), true);
});

// ---------------------------------------------------------------------------
// Pagamentos
// ---------------------------------------------------------------------------

test('§4.3.6 fatura integralmente paga nao suspende', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  assert.equal(isChargeableInvoiceStatus('paid'), false);
  assert.equal(isChargeableInvoiceStatus('exempt'), false);
  assert.equal(isChargeableInvoiceStatus('canceled'), false);
  assert.equal(isInvoiceSuspensionEligible({ competence: '2027-01', status: 'paid' }, now), false);
  assert.equal(evaluateBusinessDelinquency(activeBusiness(), [{ competence: '2027-01', status: 'paid' }], now).shouldSuspend, false);
});

test('§4.3.7 pagamento confirmado antes da suspensao nao suspende', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  // Confirmacao efetiva marca a fatura como 'paid' -> fora da inadimplencia.
  const invoices = [openInvoice('2027-01', { status: 'paid' })];
  assert.equal(collectDelinquentCompetences(invoices, now).length, 0);
  assert.equal(evaluateBusinessDelinquency(activeBusiness(), invoices, now).shouldSuspend, false);
});

test('§4.3.8 pagamento confirmado depois da suspensao permite reativacao', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  const suspended = activeBusiness({
    status: 'inactive',
    lifecycle_state: 'suspended',
    billing_suspended_at: '2027-01-21T12:00:00Z',
    billing_prev_status: 'active',
    billing_prev_lifecycle_state: 'active',
    billing_prev_lifecycle_reason: null,
  });
  const result = evaluateBusinessReactivation(suspended, [{ competence: '2027-01', status: 'paid' }], now);
  assert.equal(result.shouldReactivate, true);
  assert.equal(result.reason, 'ok');
  assert.equal(result.restoreStatus, 'active');
  assert.equal(result.restoreLifecycleState, 'active');
});

test('§4.3.9 quitar uma competencia com outra ainda vencida nao reativa', () => {
  const now = new Date('2027-02-25T12:00:00Z');
  const suspended = activeBusiness({
    status: 'inactive',
    lifecycle_state: 'suspended',
    billing_suspended_at: '2027-01-21T12:00:00Z',
    billing_prev_status: 'active',
    billing_prev_lifecycle_state: 'active',
  });
  const result = evaluateBusinessReactivation(
    suspended,
    [
      { competence: '2027-01', status: 'paid' },
      openInvoice('2027-02'),
    ],
    now,
  );
  assert.equal(result.shouldReactivate, false);
  assert.equal(result.reason, 'outstanding_delinquency');
  assert.deepEqual(result.outstandingCompetences, ['2027-02']);
});

test('§4.3.10 comprovante nao confirmado nao quita a fatura', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  // Sem pagamento confirmado, a fatura permanece 'open' e continua elegivel.
  assert.equal(isChargeableInvoiceStatus('open'), true);
  assert.equal(isInvoiceSuspensionEligible(openInvoice('2027-01'), now), true);
  assert.equal(evaluateBusinessDelinquency(activeBusiness(), [openInvoice('2027-01')], now).shouldSuspend, true);
  // A rotina considera apenas faturas em aberto/vencidas (nao presuncao de quitacao).
  assert.ok(delinquencyBlock.includes(".in('status', ['open', 'overdue'])"));
});

// ---------------------------------------------------------------------------
// Estados administrativos
// ---------------------------------------------------------------------------

test('§4.3.11 empresa suspensa administrativamente preserva a suspensao', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  const adminSuspended = activeBusiness({ status: 'inactive', lifecycle_state: 'suspended', billing_suspended_at: null });
  const suspend = evaluateBusinessDelinquency(adminSuspended, [openInvoice('2027-01')], now);
  assert.equal(suspend.shouldSuspend, false);
  assert.equal(suspend.reason, 'administrative_state');
  // Sem suspensao financeira registrada, nao ha reativacao por este caminho.
  assert.equal(evaluateBusinessReactivation(adminSuspended, [], now).reason, 'not_financially_suspended');
});

test('§4.3.12 empresa desativada nao e reativada', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  const deactivated = activeBusiness({
    status: 'inactive',
    lifecycle_state: 'deactivated',
    billing_suspended_at: '2027-01-21T12:00:00Z',
    billing_prev_status: 'inactive',
    billing_prev_lifecycle_state: 'deactivated',
  });
  const result = evaluateBusinessReactivation(deactivated, [], now);
  assert.equal(result.shouldReactivate, false);
  assert.equal(result.reason, 'administrative_impediment');
});

test('§4.3.13 empresa encerrada nao e reativada', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  const closed = activeBusiness({
    status: 'inactive',
    lifecycle_state: 'closed',
    billing_suspended_at: '2027-01-21T12:00:00Z',
    billing_prev_status: 'active',
    billing_prev_lifecycle_state: 'closed',
  });
  assert.equal(evaluateBusinessReactivation(closed, [], now).reason, 'administrative_impediment');
  // Empresa encerrada nunca e alvo da rotina financeira (nao vira ativa).
  const closedWithoutFinancial = activeBusiness({ status: 'inactive', lifecycle_state: 'closed' });
  assert.equal(
    evaluateBusinessDelinquency(closedWithoutFinancial, [openInvoice('2027-01')], now).reason,
    'administrative_state',
  );
});

test('§4.3.14 empresa ativa e inadimplente permite suspensao financeira', () => {
  const now = new Date('2027-02-22T12:00:00Z');
  const result = evaluateBusinessDelinquency(activeBusiness({ id: 'biz-14' }), [openInvoice('2027-02')], now);
  assert.equal(result.shouldSuspend, true);
  assert.equal(result.reason, 'ok');
  assert.deepEqual(result.delinquentCompetences, ['2027-02']);
  // A auditoria registra a origem e as competencias, sem PII/segredos.
  const audit = buildBusinessSuspensionAudit('biz-14', 'Empresa X', ['2027-02'], 'manual', 'admin-1', now.toISOString(), {
    status: 'active',
    lifecycle_state: 'active',
  });
  assert.equal(audit.entity, 'business');
  assert.equal(audit.action, BILLING_AUDIT_ACTIONS.businessSuspend);
  assert.equal(audit.actorId, 'admin-1');
  assert.deepEqual((audit.after as Record<string, unknown>).delinquent_competences, ['2027-02']);
  assert.equal((audit.after as Record<string, unknown>).origin, 'manual');
  assert.ok(!/token|pix_key|secret|password|credential/i.test(JSON.stringify(audit)));
});

test('§4.3.15 empresa ja suspensa financeiramente nao duplica operacao', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  const alreadySuspended = activeBusiness({
    status: 'inactive',
    lifecycle_state: 'suspended',
    billing_suspended_at: '2027-01-21T12:00:00Z',
  });
  const result = evaluateBusinessDelinquency(alreadySuspended, [openInvoice('2027-01')], now);
  assert.equal(result.shouldSuspend, false);
  assert.equal(result.reason, 'already_financially_suspended');
  // Guard atomico: so suspende quem ainda nao tem suspensao financeira.
  assert.ok(delinquencyBlock.includes(".is('billing_suspended_at', null)"));
});

// ---------------------------------------------------------------------------
// Seguranca e concorrencia
// ---------------------------------------------------------------------------

test('§4.3.16 o controle de inadimplencia no servidor exige admin autenticado', () => {
  assert.ok(delinquencyBlock.length > 0, 'bloco de inadimplencia nao encontrado na fonte');
  assert.ok(delinquencyBlock.includes("requireRole(user, ['admin'])"));
  assert.ok(delinquencyBlock.includes('isSameOriginBillingRequest'));
  // Nenhuma credencial privilegiada pode vazar para o cliente do navegador.
  assert.ok(!/CRON_SECRET/.test(billingServiceSource));
});

test('§4.3.17 a execucao automatica exige segredo de cron valido', () => {
  // Sem segredo configurado ou sem segredo valido, o endpoint rejeita (401).
  assert.equal(verifyBillingCronSecret(null, 's3cret'), false);
  assert.equal(verifyBillingCronSecret('', 's3cret'), false);
  assert.equal(verifyBillingCronSecret('s3cret', ''), false);
  assert.equal(verifyBillingCronSecret('wrong', 's3cret'), false);
  assert.equal(verifyBillingCronSecret('a-much-longer-secret', 's3cret'), false);
  assert.equal(verifyBillingCronSecret('s3cret', 's3cret'), true);
  // Extracao do segredo: header dedicado ou Authorization: Bearer.
  assert.equal(extractBillingCronSecret({ 'x-billing-cron-secret': 'abc' }), 'abc');
  assert.equal(extractBillingCronSecret({ authorization: 'Bearer xyz' }), 'xyz');
  assert.equal(extractBillingCronSecret({ authorization: 'Basic xyz' }), null);
  assert.equal(extractBillingCronSecret({}), null);
  // O endpoint de cron valida o segredo antes de processar.
  assert.ok(delinquencyBlock.includes('verifyBillingCronSecret'));
  assert.ok(delinquencyBlock.includes('extractBillingCronSecret'));
});

test('§4.3.18 duas execucoes simultaneas nao duplicam a suspensao', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  // 1a execucao: empresa ativa e inadimplente -> suspende.
  assert.equal(evaluateBusinessDelinquency(activeBusiness(), [openInvoice('2027-01')], now).shouldSuspend, true);
  // 2a execucao (apos a 1a): empresa ja suspensa -> nao suspende de novo.
  const afterFirstRun = activeBusiness({
    status: 'inactive',
    lifecycle_state: 'suspended',
    billing_suspended_at: '2027-01-25T12:00:00Z',
  });
  assert.equal(evaluateBusinessDelinquency(afterFirstRun, [openInvoice('2027-01')], now).shouldSuspend, false);
  // Garantia no banco: atualizacao condicional unica por empresa.
  assert.ok(delinquencyBlock.includes(".is('billing_suspended_at', null)"));
  assert.ok(delinquencyBlock.includes(".not('billing_suspended_at', 'is', null)"));
});

test('§4.3.19 falha parcial e contabilizada e registrada sem estado parcial', () => {
  const summary = {
    origin: 'automatic' as const,
    scannedBusinesses: 3,
    suspended: [{ id: 'b1', name: 'A', competences: ['2027-01'] }],
    reactivated: [],
    errors: 1,
    executedAt: '2027-01-21T12:00:00Z',
  };
  const entry = buildDelinquencyRunAudit(summary, null);
  assert.equal(entry.action, BILLING_AUDIT_ACTIONS.delinquencyRun);
  assert.equal(entry.actorId, null);
  assert.equal((entry.after as Record<string, unknown>).error_count, 1);
  assert.equal((entry.after as Record<string, unknown>).suspended_count, 1);
  assert.equal((entry.after as Record<string, unknown>).reactivated_count, 0);
  assert.ok(!/token|secret|password|credential/i.test(JSON.stringify(entry)));
  // Cada falha e contada sem interromper as demais empresas.
  assert.ok(delinquencyBlock.includes('errors += 1'));
});

test('§4.3.20 confirmacao de pagamento e reativacao mantem consistencia', () => {
  const now = new Date('2027-01-25T12:00:00Z');
  // A confirmacao transacional ocorre via RPC; a reativacao e best-effort e
  // nunca desfaz a confirmacao ja efetivada.
  assert.ok(apiSource.includes("rpc('confirm_billing_payment'"));
  assert.ok(apiSource.includes('reactivateBusinessAfterPayment'));
  assert.ok(apiSource.includes('reactivation after payment failed'));

  // Auditoria de reativacao registra origem e estado restaurado.
  const audit = buildBusinessReactivationAudit('biz-1', 'Empresa X', 'manual', 'admin-1', now.toISOString(), {
    status: 'active',
    lifecycleState: 'active',
  });
  assert.equal(audit.entity, 'business');
  assert.equal(audit.action, BILLING_AUDIT_ACTIONS.businessReactivate);
  assert.equal((audit.after as Record<string, unknown>).restored_status, 'active');
  assert.equal((audit.after as Record<string, unknown>).origin, 'manual');
  assert.ok(!/token|pix_key|secret|password|credential/i.test(JSON.stringify(audit)));
  assert.equal(BILLING_SUSPENSION_LIFECYCLE_REASON.length > 0, true);
  assert.equal(BILLING_SUSPENSION_DAY, 16);
});

// ===========================================================================
// Efetividade da suspensao no app - visibilidade publica
//
// Contrato (§8.1 da especificacao): `status='active'` -> aparece nas listagens;
// caso contrario, some da listagem e o detalhe retorna 404. A suspensao
// financeira grava `status='inactive'`, portanto a protecao e no servidor: as
// consultas publicas ocultam empresas suspensas, sem apagar o cadastro.
// ===========================================================================

// Recorte do resource `businesses` (listas, busca, detalhe e ciclo de vida).
const publicVisibilityBlock = apiSource.slice(
  apiSource.indexOf("if (resource === 'businesses')"),
  apiSource.indexOf("if (resource === 'dashboard')"),
);

test('§4.3.21 listagens e busca ocultam empresas nao ativas no servidor', () => {
  assert.ok(publicVisibilityBlock.length > 0, 'bloco de empresas nao encontrado na fonte');
  // Lista geral, categoria, subcategoria e busca filtram `status='active'` para nao-admin.
  const activeFilters = publicVisibilityBlock.match(/\.eq\('status', 'active'\)/g) || [];
  assert.ok(
    activeFilters.length >= 4,
    `esperado filtro status=active nas consultas publicas (encontrado ${activeFilters.length})`,
  );
  assert.ok(publicVisibilityBlock.includes("if (!isAdmin) q = q.eq('status', 'active');"));
});

test('§4.3.22 abertura de perfil por acesso direto retorna 404 para empresa nao ativa', () => {
  assert.ok(
    publicVisibilityBlock.includes(
      "if (!isAdmin && (business as { status?: unknown }).status !== 'active') return json(res, 404",
    ),
  );
});

test('§4.3.23 suspensao financeira oculta a empresa sem excluir o cadastro', () => {
  // A suspensao financeira republica a empresa como inativa/suspensa -> some da listagem.
  assert.ok(delinquencyBlock.includes("status: 'inactive'"));
  assert.ok(delinquencyBlock.includes("lifecycle_state: 'suspended'"));
  // Preserva o registro e o historico: a rotina de inadimplencia nao exclui empresas.
  assert.ok(!/\.delete\(\)/.test(delinquencyBlock));
});

test('§4.3.24 reativacao financeira restaura a exibicao publica e limpa a suspensao', () => {
  // Restaura o estado anterior preservado e zera os marcadores financeiros.
  assert.ok(delinquencyBlock.includes('status: item.restore.restoreStatus'));
  assert.ok(delinquencyBlock.includes('billing_suspended_at: null'));
  // Somente quando a suspensao foi exclusivamente financeira a empresa volta a ativa.
  const result = evaluateBusinessReactivation(
    activeBusiness({
      status: 'inactive',
      lifecycle_state: 'suspended',
      billing_suspended_at: '2027-01-21T12:00:00Z',
      billing_prev_status: 'active',
      billing_prev_lifecycle_state: 'active',
    }),
    [{ competence: '2027-01', status: 'paid' }],
    new Date('2027-01-25T12:00:00Z'),
  );
  assert.equal(result.shouldReactivate, true);
  assert.equal(result.restoreStatus, 'active');
});

// ---------------------------------------------------------------------------
// Regra atualizada: vencimento dia 10, tolerancia ate o dia 15, suspensao dia 16
// ---------------------------------------------------------------------------

test('§4.3.25 pagamento confirmado dentro da tolerancia nao suspende', () => {
  // Vencimento dia 10, tolerancia ate o dia 15. Pagamento quitado no dia 14.
  const within = new Date('2027-01-14T12:00:00Z');
  const invoices = [openInvoice('2027-01', { status: 'paid' })];
  assert.equal(isInvoiceSuspensionEligible(invoices[0], within), false);
  assert.equal(collectDelinquentCompetences(invoices, within).length, 0);
  assert.equal(evaluateBusinessDelinquency(activeBusiness(), invoices, within).shouldSuspend, false);
  // No dia 16 (apos a tolerancia), a fatura quitada continua fora da inadimplencia.
  assert.equal(
    evaluateBusinessDelinquency(activeBusiness(), invoices, new Date('2027-01-16T12:00:00Z')).shouldSuspend,
    false,
  );
});

test('§4.3.26 faturas e pagamentos historicos permanecem preservados', () => {
  // A geracao usa upsert com ON CONFLICT DO NOTHING (alvo OMITIDO): faturas
  // existentes nunca sao reescritas (vencimento historico preservado). O alvo
  // do ON CONFLICT e omitido de proposito para respeitar o indice unico PARCIAL
  // business_invoices_business_competence_live_uq da Migration 10.
  assert.ok(apiSource.includes('upsert(rows, { ignoreDuplicates: true })'));
  assert.ok(!apiSource.includes("onConflict: 'business_id,competence'"));
  // A migration de vencimento nao altera faturas nem pagamentos ja registrados.
  const migration = readFileSync(
    fileURLToPath(new URL('../supabase/migrations/09_billing_due_day_10.sql', import.meta.url)),
    'utf8',
  );
  assert.ok(!/update\s+public\.business_invoices/i.test(migration));
  assert.ok(!/update\s+public\.invoice_payments/i.test(migration));
});

test('§4.3.27 configuracao persistida do banco e alinhada e tem precedencia sobre os padroes', () => {
  // A API usa billing_settings quando presente, com fallback para as constantes.
  assert.ok(apiSource.includes("typeof settings.due_day === 'number' ? settings.due_day : BILLING_DUE_DAY"));
  assert.ok(
    apiSource.includes("typeof settings.suspension_day === 'number' ? settings.suspension_day : BILLING_SUSPENSION_DAY"),
  );
  // A migration recompõe os CHECK constraints e migra o registro singleton.
  const migration = readFileSync(
    fileURLToPath(new URL('../supabase/migrations/09_billing_due_day_10.sql', import.meta.url)),
    'utf8',
  );
  assert.ok(/due_day\s*=\s*10/.test(migration));
  assert.ok(/tolerance_days\s*=\s*5/.test(migration));
  assert.ok(/suspension_day\s*=\s*16/.test(migration));
});

// ===========================================================================
// FASE 4.4 - Controle de ativacao da execucao automatica (C.2)
// ===========================================================================

test('§4.4.1 somente o valor literal true habilita a automacao de inadimplencia', () => {
  assert.equal(isBillingDelinquencyCronEnabled('true'), true);
  assert.equal(isBillingDelinquencyCronEnabled('TRUE'), true);
  assert.equal(isBillingDelinquencyCronEnabled('  true '), true);
  // Ausente, false ou qualquer outro valor mantem a automacao desabilitada.
  assert.equal(isBillingDelinquencyCronEnabled(undefined), false);
  assert.equal(isBillingDelinquencyCronEnabled(null), false);
  assert.equal(isBillingDelinquencyCronEnabled(''), false);
  assert.equal(isBillingDelinquencyCronEnabled('false'), false);
  assert.equal(isBillingDelinquencyCronEnabled('1'), false);
  assert.equal(isBillingDelinquencyCronEnabled('yes'), false);
});

test('§4.4.2 a rota de cron verifica a chave de ativacao antes de processar', () => {
  // A rota automatica valida o CRON_SECRET (401) e, em seguida, a chave de
  // ativacao (503), sem executar nenhum processamento financeiro quando desligada.
  assert.ok(delinquencyBlock.includes('isBillingDelinquencyCronEnabled(process.env.BILLING_DELINQUENCY_CRON_ENABLED)'));
  assert.ok(delinquencyBlock.includes('return json(res, 503'));
  const guardIndex = delinquencyBlock.indexOf('BILLING_DELINQUENCY_CRON_ENABLED');
  const runIndex = delinquencyBlock.indexOf("runBillingDelinquency('automatic'");
  assert.ok(guardIndex >= 0 && runIndex >= 0 && guardIndex < runIndex);
});

// ===========================================================================
// FASE 4.5 - MELHORIA A: Links financeiros (§3 e §5.1)
// ===========================================================================

const billingLinksSource = readFileSync(
  fileURLToPath(new URL('../src/pages/admin/BillingLinks.tsx', import.meta.url)),
  'utf8',
);

// Recorte do bloco de rotas /api/billing/links (da rota de links ate a de settings).
const linksRouteStart = apiSource.indexOf("if (a === 'links')");
const linksRouteEnd = apiSource.indexOf("if (a === 'settings')", linksRouteStart);
const billingLinksRouteBlock = apiSource.slice(
  linksRouteStart,
  linksRouteEnd > linksRouteStart ? linksRouteEnd : apiSource.length,
);

// Recorte da rota DELETE /api/billing/links/:id/delete (exclusao logica).
const linkDeleteStart = apiSource.indexOf("billingPathSegments[3] === 'delete'");
const linkRevokeStart = apiSource.indexOf("if (req.method === 'DELETE') {", linkDeleteStart);
const linkDeleteBlock =
  linkDeleteStart >= 0
    ? apiSource.slice(linkDeleteStart, linkRevokeStart > linkDeleteStart ? linkRevokeStart : apiSource.length)
    : '';

test('§5.1.1/§5.1.2 gerar link exige admin e devolve o endereco completo', () => {
  assert.ok(billingLinksRouteBlock.includes("requireRole(user, ['admin'])"));
  assert.ok(billingLinksRouteBlock.includes('path: `/financeiro/${token}`'));
});

test('§5.1.3/§5.1.4 copiar e compartilhar usam o endereco completo (com token)', () => {
  assert.ok(billingLinksSource.includes('navigator.clipboard.writeText(fullUrl)'));
  assert.ok(billingLinksSource.includes('https://wa.me/?text='));
  assert.ok(billingLinksSource.includes('encodeURIComponent('));
});

test('§5.1.5/§5.1.6 gerar novo link revoga o anterior e invalida as sessoes', () => {
  assert.ok(billingLinksRouteBlock.includes("update({ revoked_at: now.toISOString() })"));
  assert.ok(billingLinksRouteBlock.includes("from('business_payment_sessions')"));
  assert.ok(billingLinksRouteBlock.includes(".in('link_id', previousIds)"));
});

test('§5.1.7 link revogado nao gera nova sessao', () => {
  const now = new Date('2027-02-01T12:00:00Z');
  assert.equal(isBillingLinkUsable({ id: 'l', business_id: 'b', revoked_at: '2027-01-01T00:00:00Z' }, now), false);
  assert.equal(isBillingLinkUsable({ id: 'l', business_id: 'b', revoked_at: null }, now), true);
});

test('§5.1.8/§5.1.9 excluir funciona para link ativo e revogado (logico)', () => {
  assert.ok(linkDeleteBlock.includes("from('business_payment_links')"));
  // A rotina nao exige link ativo: qualquer registro pode ser excluido.
  assert.ok(linkDeleteBlock.includes('wasActive'));
  assert.ok(linkDeleteBlock.includes('update({ deleted_at: now.toISOString() })'));
});

test('§5.1.10 link excluido desaparece da listagem principal', () => {
  assert.ok(billingLinksRouteBlock.includes(".is('deleted_at', null)"));
});

test('§5.1.11 link excluido nao pode ser utilizado', () => {
  const now = new Date('2027-02-01T12:00:00Z');
  assert.equal(
    isBillingLinkUsable({ id: 'l', business_id: 'b', revoked_at: null, deleted_at: '2027-01-01T00:00:00Z' }, now),
    false,
  );
});

test('§5.1.12 exclusao repetida nao gera inconsistencia (idempotente)', () => {
  assert.ok(linkDeleteBlock.includes('alreadyDeleted: true'));
  assert.ok(linkDeleteBlock.includes(".is('deleted_at', null)"));
});

test('§5.1.13 auditoria registra a exclusao logica', () => {
  assert.ok(linkDeleteBlock.includes('BILLING_AUDIT_ACTIONS.linkDelete'));
  assert.ok(linkDeleteBlock.includes("entity: 'link'"));
  assert.ok(linkDeleteBlock.includes('actorId: user.id'));
});

test('§5.1.14 faturas e pagamentos permanecem preservados (sem DELETE fisico)', () => {
  assert.ok(!/\.delete\(\)/.test(linkDeleteBlock));
  assert.ok(!/from\('business_invoices'\)/.test(linkDeleteBlock));
  assert.ok(!/from\('invoice_payments'\)/.test(linkDeleteBlock));
});

test('§5.1.15 usuario sem permissao administrativa nao exclui', () => {
  assert.ok(billingLinksRouteBlock.includes('await requireAuth(req);'));
  const authIndex = billingLinksRouteBlock.indexOf("requireRole(user, ['admin'])");
  const deleteIndex = billingLinksRouteBlock.indexOf("billingPathSegments[3] === 'delete'");
  assert.ok(authIndex >= 0 && deleteIndex > authIndex, 'guard admin deve preceder a exclusao');
});

// ===========================================================================
// FASE 4.5 - MELHORIA B: QR Code Pix (§4 e §5.2)
// ===========================================================================

const PIX_TEST_KEY = '12345678900';
const PIX_TEST_HOLDER = 'Tem Aki no Bairro';
const PIX_TEST_CITY = 'Nova Terra';

function brCodeForCompetence(competence: string, amountCents: number = BILLING_MONTHLY_AMOUNT_CENTS): string {
  const code = buildPixBrCode({
    pixKey: PIX_TEST_KEY,
    holderName: PIX_TEST_HOLDER,
    holderCity: PIX_TEST_CITY,
    amountCents,
    txid: competence.replace('-', ''),
  });
  assert.ok(code, 'o BR Code deveria ser gerado');
  return code as string;
}

function qrPngFor(code: string): Promise<Buffer> {
  return QRCodeLib.toBuffer(code, { type: 'png', width: 320, margin: 4, errorCorrectionLevel: 'M' });
}

test('§5.2.1 geracao de PNG a partir do BR Code existente', async () => {
  const code = brCodeForCompetence('2027-01');
  const buffer = await qrPngFor(code);
  assert.ok(buffer.length > 0);
  assert.equal(buffer[0], 0x89);
  assert.equal(buffer.toString('ascii', 1, 4), 'PNG');
});

test('§5.2.2 o QR Code decodificado corresponde exatamente ao BR Code', async () => {
  const code = brCodeForCompetence('2027-01');
  const buffer = await qrPngFor(code);
  assert.equal(decodeQrPng(buffer), code);
});

test('§5.2.3 o CRC16 permanece valido no conteudo decodificado', async () => {
  const code = brCodeForCompetence('2027-03');
  const buffer = await qrPngFor(code);
  const decoded = decodeQrPng(buffer);
  assert.ok(decoded);
  assert.equal(crc16Ccitt(decoded.slice(0, -4)), decoded.slice(-4));
});

test('§5.2.4 valor e recebedor correspondem a cobranca', async () => {
  const code = brCodeForCompetence('2027-01');
  assert.ok(code.includes('540520.00'));
  const buffer = await qrPngFor(code);
  const decoded = decodeQrPng(buffer) || '';
  assert.ok(decoded.includes('540520.00'));
  assert.ok(decoded.includes('TEM AKI NO BAIRRO'));
});

test('§5.2.5 o download produz um PNG valido (data URL do componente)', async () => {
  const code = brCodeForCompetence('2027-01');
  const dataUrl = await QRCodeLib.toDataURL(code, { type: 'image/png', width: 320, margin: 4 });
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  const fromDataUrl = Buffer.from(dataUrl.split(',')[1], 'base64');
  assert.equal(fromDataUrl[0], 0x89);
  assert.equal(decodeQrPng(fromDataUrl), code);
});

test('§5.2.6 o QR Code muda quando muda a cobranca', async () => {
  const codeA = brCodeForCompetence('2027-01');
  const codeB = brCodeForCompetence('2027-02');
  assert.notEqual(codeA, codeB);
  const decodedA = decodeQrPng(await qrPngFor(codeA));
  const decodedB = decodeQrPng(await qrPngFor(codeB));
  assert.equal(decodedA, codeA);
  assert.equal(decodedB, codeB);
  assert.notEqual(decodedA, decodedB);
});

test('§5.2.7 nao ha QR Code para cobrancas pagas ou canceladas', () => {
  assert.equal(isBillingPixPayableStatus('open'), true);
  assert.equal(isBillingPixPayableStatus('overdue'), true);
  assert.equal(isBillingPixPayableStatus('paid'), false);
  assert.equal(isBillingPixPayableStatus('canceled'), false);
  assert.equal(isBillingPixPayableStatus('exempt'), false);
  // O servidor so monta o BR Code em cobrancas abertas/vencidas.
  assert.ok(apiSource.includes('isBillingPixPayableStatus(effectiveStatus)'));
});

test('§5.2.8 falha na geracao nao impede o uso do Pix Copia e Cola', () => {
  const componentSource = readFileSync(
    fileURLToPath(new URL('../src/components/billing/PixQrCode.tsx', import.meta.url)),
    'utf8',
  );
  // O codigo permanece copiavel mesmo quando a imagem falha.
  assert.ok(componentSource.includes('navigator.clipboard.writeText(value)'));
  // Em erro, exibe mensagem discreta e permite nova tentativa, sem quebrar a pagina.
  assert.ok(componentSource.includes('gerar a imagem do QR Code'));
  assert.ok(componentSource.includes('Tentar novamente'));
  assert.ok(!/console\.(log|warn|error)/.test(componentSource));
});

test('§5.2.9 o conteudo do QR Code nao contem tokens privados', async () => {
  const token = generateBillingToken();
  const code = brCodeForCompetence('2027-01');
  const buffer = await qrPngFor(code);
  const decoded = decodeQrPng(buffer) || '';
  assert.ok(!decoded.includes(token));
  assert.ok(!decoded.includes(hashBillingToken(token)));
});

test('§5.2.10 o processo de confirmacao de pagamento nao foi alterado', () => {
  const confirmation = evaluatePaymentConfirmation({ status: 'open', amount_cents: BILLING_MONTHLY_AMOUNT_CENTS });
  assert.equal(confirmation.confirmable, true);
  assert.deepEqual(evaluatePaymentConfirmation({ status: 'paid', amount_cents: BILLING_MONTHLY_AMOUNT_CENTS }), {
    confirmable: false,
    reason: 'already_paid',
  });
  assert.ok(billingServiceSource.includes('confirmBillingPayment'));
  assert.ok(apiSource.includes("invoiceAction === 'confirm'"));
});

// ===========================================================================
// FASE 4.6 - Reprocessamento administrativo de mensalidades (Migration 10)
//
// Corrige cobrancas gravadas com vencimento antigo apos uma mudanca legitima da
// regra comercial. As funcoes puras reproduzem a regra da funcao transacional.
// Datas controladas e dados simulados — nenhuma escrita real no banco.
// ===========================================================================

const reprocessMigrationSource = readFileSync(
  fileURLToPath(new URL('../supabase/migrations/10_billing_invoice_reprocess.sql', import.meta.url)),
  'utf8',
);

const OLD_DUE_2027_01 = '2027-01-15'; // vencimento gravado antes da Migration 09
const NEW_DUE_2027_01 = '2027-01-10'; // vencimento vigente (dia 10)

function reprocessInvoice(id: string, status: string, dueDate: string | null) {
  return { id, business_id: `biz-${id}`, status, due_date: dueDate, amount_cents: BILLING_MONTHLY_AMOUNT_CENTS };
}

test('§4.6.1 previa deriva a contagem real e o novo vencimento (competencia 01/2027)', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const invoices = Array.from({ length: 126 }, (_, index) => reprocessInvoice(`inv-${index}`, 'open', OLD_DUE_2027_01));
  const preview = buildBillingReprocessPreview('2027-01', invoices, [], now);

  assert.equal(preview.competence, '2027-01');
  assert.equal(preview.total, 126);
  assert.equal(preview.openCount, 126);
  assert.equal(preview.overdueCount, 0);
  assert.equal(preview.paidCount, 0);
  assert.equal(preview.canceledCount, 0);
  assert.equal(preview.eligibleCount, 126);
  assert.equal(preview.blockedCount, 0);
  assert.equal(preview.amountCents, BILLING_MONTHLY_AMOUNT_CENTS);
  assert.equal(preview.currentDueDate, OLD_DUE_2027_01);
  assert.equal(preview.newDueDate, NEW_DUE_2027_01);
  // 126 x R$ 20,00 = R$ 2.520,00
  assert.equal(preview.totalAmountCents, 252000);
  assert.equal(preview.changesRequired, true);
});

test('§4.6.2 faturas vencidas sem pagamento sao elegiveis para substituicao', () => {
  const now = new Date('2027-02-20T12:00:00Z'); // apos o vencimento de 01/2027
  const invoices = [
    reprocessInvoice('a', 'open', OLD_DUE_2027_01),
    reprocessInvoice('b', 'overdue', OLD_DUE_2027_01),
  ];
  const preview = buildBillingReprocessPreview('2027-01', invoices, [], now);
  assert.equal(preview.overdueCount, 2);
  assert.equal(preview.openCount, 0);
  assert.equal(preview.eligibleCount, 2);
  assert.equal(isInvoiceReprocessEligible(invoices[0], [], NEW_DUE_2027_01), true);
});

test('§4.6.3 mensalidades pagas sao preservadas e nunca elegiveis', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const paid = reprocessInvoice('paid', 'paid', OLD_DUE_2027_01);
  const open = reprocessInvoice('open', 'open', OLD_DUE_2027_01);
  const preview = buildBillingReprocessPreview('2027-01', [paid, open], [], now);

  assert.equal(preview.paidCount, 1);
  assert.equal(preview.protectedCount, 1); // apenas a paga
  assert.equal(preview.eligibleCount, 1); // apenas a aberta antiga
  assert.equal(isInvoiceReprocessEligible(paid, [], NEW_DUE_2027_01), false);
  assert.equal(isInvoiceReprocessEligible(open, [], NEW_DUE_2027_01), true);
});

test('§4.6.4 fatura em aberto com pagamento confirmado bloqueia o reprocessamento', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const invoices = [
    reprocessInvoice('x', 'open', OLD_DUE_2027_01),
    reprocessInvoice('y', 'open', OLD_DUE_2027_01),
  ];
  const preview = buildBillingReprocessPreview('2027-01', invoices, ['x'], now);

  assert.equal(preview.blockedCount, 1);
  assert.equal(preview.eligibleCount, 1); // somente 'y'
  assert.equal(preview.changesRequired, false); // bloqueado nunca sugere mudanca
  assert.ok(preview.blockedReason && preview.blockedReason.length > 0);
  assert.equal(isInvoiceReprocessEligible(invoices[0], ['x'], NEW_DUE_2027_01), false);
});

test('§4.6.5 idempotencia: vencimento ja vigente nao gera mudancas', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const invoices = Array.from({ length: 3 }, (_, index) => reprocessInvoice(`i-${index}`, 'open', NEW_DUE_2027_01));
  const preview = buildBillingReprocessPreview('2027-01', invoices, [], now);

  assert.equal(preview.eligibleCount, 0);
  assert.equal(preview.protectedCount, 3);
  assert.equal(preview.changesRequired, false);
  assert.equal(preview.totalAmountCents, 0);
});

test('§4.6.6 mensalidades canceladas permanecem preservadas e nao sao reprocessadas', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const invoices = [
    reprocessInvoice('old', 'canceled', OLD_DUE_2027_01),
    reprocessInvoice('live', 'open', OLD_DUE_2027_01),
  ];
  const preview = buildBillingReprocessPreview('2027-01', invoices, [], now);
  assert.equal(preview.canceledCount, 1);
  assert.equal(preview.eligibleCount, 1);
  assert.equal(isInvoiceReprocessEligible(invoices[0], [], NEW_DUE_2027_01), false);
});

test('§4.6.7 protecao contra duplicidade usa indice unico parcial (Migration 10)', () => {
  assert.ok(reprocessMigrationSource.includes('business_invoices_business_competence_live_uq'));
  assert.ok(/where\s+status\s+<>\s+'canceled'/i.test(reprocessMigrationSource));
  assert.ok(/drop\s+constraint\s+if\s+exists\s+business_invoices_business_competence_uq/i.test(reprocessMigrationSource));
  // A geracao NAO usa alvo de ON CONFLICT (incompativel com indice parcial).
  assert.ok(apiSource.includes('upsert(rows, { ignoreDuplicates: true })'));
  assert.ok(!apiSource.includes("onConflict: 'business_id,competence'"));
});

test('§4.6.8 o reprocessamento e transacional, SECURITY DEFINER e serializado por competencia', () => {
  assert.ok(reprocessMigrationSource.includes('create or replace function public.reprocess_billing_invoices'));
  assert.ok(/security\s+definer/i.test(reprocessMigrationSource));
  assert.ok(reprocessMigrationSource.includes('pg_advisory_xact_lock'));
  assert.ok(apiSource.includes("rpc('reprocess_billing_invoices'"));
  // Execucao restrita a service_role (revoke de PUBLIC/anon/authenticated).
  assert.ok(/revoke\s+all\s+on\s+function\s+public\.reprocess_billing_invoices/i.test(reprocessMigrationSource));
  assert.ok(/grant\s+execute\s+on\s+function\s+public\.reprocess_billing_invoices\([^)]*\)\s+to\s+service_role/i.test(reprocessMigrationSource));
});

test('§4.6.9 auditoria registrada sem exclusao de historico e cancelamento logico', () => {
  assert.ok(reprocessMigrationSource.includes('billing_audit_log'));
  assert.ok(reprocessMigrationSource.includes("'invoice_reprocess'"));
  assert.ok(apiSource.includes('BILLING_AUDIT_ACTIONS.invoiceReprocess'));
  // Cancelamento e logico (status='canceled'), nunca DELETE.
  assert.ok(/set\s+status\s*=\s*'canceled'/i.test(reprocessMigrationSource));
  assert.ok(!/delete\s+from\s+public\.business_invoices/i.test(reprocessMigrationSource));
  assert.ok(!/delete\s+from\s+public\.invoice_payments/i.test(reprocessMigrationSource));
  assert.ok(!/delete\s+from\s+public\.billing_audit_log/i.test(reprocessMigrationSource));
});

test('§4.6.10 falha no meio da operacao nao deixa alteracoes parciais', () => {
  // O bloqueio (P0001) e verificado ANTES de qualquer alteracao de estado.
  const blockIndex = reprocessMigrationSource.indexOf("errcode = 'P0001'");
  const cancelIndex = reprocessMigrationSource.indexOf("set status = 'canceled'");
  assert.ok(blockIndex >= 0 && cancelIndex >= 0 && blockIndex < cancelIndex);
});

test('§4.6.11 o reprocessamento exige administrador e nao e exposto ao associado', () => {
  const invoicesStart = apiSource.indexOf("if (a === 'invoices')");
  const reprocessHandler = apiSource.indexOf("b === 'reprocess'");
  const adminGuard = apiSource.indexOf("requireRole(user, ['admin'])", invoicesStart);

  assert.ok(invoicesStart >= 0 && reprocessHandler > invoicesStart);
  assert.ok(adminGuard > invoicesStart && adminGuard < reprocessHandler);
  // Confirmacao explicita: a propria competencia e exigida como token.
  assert.ok(apiSource.includes('confirmToken !== reprocessCompetence'));

  const adminPageSource = readFileSync(
    fileURLToPath(new URL('../src/pages/admin/BillingManagement.tsx', import.meta.url)),
    'utf8',
  );
  const associatePageSource = readFileSync(
    fileURLToPath(new URL('../src/pages/billing/BillingAssociate.tsx', import.meta.url)),
    'utf8',
  );
  assert.ok(adminPageSource.includes('reprocessBillingInvoices'));
  assert.ok(adminPageSource.includes('previewBillingReprocess'));
  assert.ok(!associatePageSource.includes('reprocessBillingInvoices'));
  // O associado nao executa a funcao transacional diretamente.
  assert.ok(!billingServiceSource.includes('reprocess_billing_invoices'));
});

test('§4.6.12 a area do associado apresenta a cobranca vigente e ignora canceladas', () => {
  const associatePageSource = readFileSync(
    fileURLToPath(new URL('../src/pages/billing/BillingAssociate.tsx', import.meta.url)),
    'utf8',
  );
  assert.ok(associatePageSource.includes('invoice.status !== "canceled"'));
  assert.ok(associatePageSource.includes('const currentInvoice = liveInvoices.length ? liveInvoices[0] : null;'));
  // O QR Code usa o BR Code da cobranca vigente.
  assert.ok(associatePageSource.includes('currentInvoice?.pix_brcode'));
});

test('§4.6.13 novo vencimento reflete em aberto/vencido e cancelada nao exibe QR Code', () => {
  assert.equal(effectiveInvoiceStatus('open', NEW_DUE_2027_01, new Date('2027-01-09T23:00:00Z')), 'open');
  assert.equal(effectiveInvoiceStatus('open', NEW_DUE_2027_01, new Date('2027-01-11T12:00:00Z')), 'overdue');
  assert.equal(isBillingPixPayableStatus('canceled'), false);
  assert.equal(isBillingPixPayableStatus('open'), true);
});

test('§4.6.14 o reprocessamento atua somente na competencia selecionada', () => {
  // A funcao filtra exclusivamente pela competencia informada.
  assert.ok(/competence\s*=\s*p_competence/i.test(reprocessMigrationSource));
  const now = new Date('2026-12-20T12:00:00Z');
  const preview = buildBillingReprocessPreview('2027-01', [reprocessInvoice('i', 'open', OLD_DUE_2027_01)], [], now);
  assert.equal(preview.total, 1);
  assert.equal(preview.eligibleCount, 1);
});

test('§4.6.15 o cliente administrativo expoe previa e execucao do reprocessamento', () => {
  assert.ok(billingServiceSource.includes("'/billing/invoices/reprocess/preview'"));
  assert.ok(billingServiceSource.includes("'/billing/invoices/reprocess'"));
  assert.ok(billingServiceSource.includes('previewBillingReprocess'));
  assert.ok(billingServiceSource.includes('reprocessBillingInvoices'));
});
