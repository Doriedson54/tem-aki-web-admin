import axios from 'axios';
import api from './api';
import type { ApiResponse } from '../types';

/**
 * Cliente do modulo Financeiro (FASE 4.1).
 *
 * Dois caminhos distintos:
 * - Pagina do associado: sessao privada em cookie HttpOnly. Usa uma instancia
 *   dedicada para que um 401 NAO dispare o redirecionamento global para /login
 *   (o associado nao possui conta).
 * - Painel administrativo: rotas protegidas por Bearer + role admin, via `api`.
 *
 * Nenhum segredo, token ou hash financeiro e persistido no navegador.
 */

const billingBaseUrl =
    import.meta.env.VITE_API_BASE_URL ||
    import.meta.env.VITE_API_URL ||
    '/api';

const billingApi = axios.create({
    baseURL: billingBaseUrl,
    withCredentials: true,
    headers: { 'Content-Type': 'application/json' },
});

export type BillingInvoiceStatus = 'open' | 'paid' | 'overdue' | 'exempt' | 'canceled';

export const BILLING_INVOICE_STATUS_LABELS: Record<BillingInvoiceStatus, string> = {
    open: 'Em aberto',
    paid: 'Pago',
    overdue: 'Em atraso',
    exempt: 'Isento',
    canceled: 'Cancelado',
};

export interface BillingInvoice {
    id: string;
    competence: string;
    amount_cents: number;
    due_date: string | null;
    status: BillingInvoiceStatus;
    paid_at: string | null;
    payment_confirmed_at: string | null;
    pix_brcode?: string | null;
}

export interface BillingPaymentSettings {
    pix_key_type: string | null;
    pix_key: string | null;
    pix_holder_name: string | null;
    pix_holder_city: string | null;
    instructions: string | null;
}

export interface BillingSettings {
    amount_cents: number;
    due_day: number;
    tolerance_days: number;
    suspension_day: number;
    payment: BillingPaymentSettings;
}

export interface BillingBusinessIdentity {
    id: string;
    name: string;
    logo_url: string | null;
    status: string | null;
}

export interface BillingSummary {
    business: BillingBusinessIdentity;
    settings: BillingSettings | null;
    invoices: BillingInvoice[];
    generatedAt: string;
}

export interface BillingLinkRecord {
    id: string;
    business_id: string;
    label: string | null;
    created_by: string | null;
    expires_at: string | null;
    revoked_at: string | null;
    deleted_at: string | null;
    last_access_at: string | null;
    created_at: string | null;
}

export interface BillingLinkCreated extends BillingLinkRecord {
    token: string;
    path: string;
}

/** Troca o token do link privado por uma sessao (cookie HttpOnly definido pelo servidor). */
export async function requestBillingAccess(token: string): Promise<{ business: { id: string; name: string } | null }> {
    const response = await billingApi.post<ApiResponse<{ business: { id: string; name: string } | null }>>(
        '/billing/access',
        { token }
    );
    return response.data.data;
}

/** Dados financeiros da empresa da sessao atual. */
export async function fetchBillingSummary(): Promise<BillingSummary> {
    const response = await billingApi.get<ApiResponse<BillingSummary>>('/billing/summary');
    return response.data.data;
}

/** Encerra a sessao no servidor e limpa o cookie. */
export async function billingLogout(): Promise<void> {
    await billingApi.post('/billing/logout');
}

export async function listBillingLinks(businessId?: string): Promise<BillingLinkRecord[]> {
    const response = await api.get<ApiResponse<BillingLinkRecord[]>>('/billing/links', {
        params: businessId ? { businessId } : undefined,
    });
    return response.data.data;
}

export async function createBillingLink(payload: { business_id: string; label?: string }): Promise<BillingLinkCreated> {
    const response = await api.post<ApiResponse<BillingLinkCreated>>('/billing/links', payload);
    return response.data.data;
}

export async function revokeBillingLink(id: string): Promise<void> {
    await api.delete(`/billing/links/${id}`);
}

/**
 * Exclusão LÓGICA de um link (MELHORIA A — FASE 4.5, §3.4).
 *
 * O registro deixa de aparecer na listagem, o acesso é revogado (se ativo) e
 * as sessões vinculadas são invalidadas. Nunca apaga pagamentos, faturas ou
 * histórico. A operação é idempotente no servidor.
 */
export async function deleteBillingLink(id: string): Promise<void> {
    await api.delete(`/billing/links/${id}/delete`);
}

export function getBillingErrorStatus(error: unknown): number | null {
    const status = (error as { response?: { status?: number } })?.response?.status;
    return typeof status === 'number' ? status : null;
}

// ---------------------------------------------------------------------------
// FASE 4.2 — Administração de mensalidades, configuração Pix e relatórios
// ---------------------------------------------------------------------------

export interface BillingAdminSettings {
    singleton: boolean;
    amount_cents: number;
    due_day: number;
    tolerance_days: number;
    suspension_day: number;
    pix_key_type: string;
    pix_key: string;
    pix_holder_name: string;
    pix_holder_city: string;
    instructions: string | null;
    updated_at: string | null;
    updated_by: string | null;
}

export interface BillingPixConfigPayload {
    pix_key_type: string;
    pix_key: string;
    pix_holder_name: string;
    pix_holder_city: string;
    instructions?: string | null;
}

export interface BillingGenerationPreview {
    competence: string;
    amountCents: number;
    eligibleCount: number;
    existingCount: number;
    newCount: number;
    totalAmountCents: number;
}

export interface BillingGenerationResult {
    competence: string;
    created: number;
    existing: number;
    totalAmountCents: number;
}

export interface BillingInvoiceListRecord {
    id: string;
    business_id: string;
    business: { id: string; name: string } | null;
    competence: string;
    amount_cents: number;
    due_date: string | null;
    status: BillingInvoiceStatus;
    stored_status: string;
    paid_at: string | null;
    created_at: string | null;
}

export interface BillingInvoiceListPage {
    items: BillingInvoiceListRecord[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
}

export interface BillingPaymentRecord {
    id: string;
    amount_cents: number;
    method: string | null;
    payer_name: string | null;
    pix_txid: string | null;
    credit_date: string | null;
    confirmed_at: string | null;
    confirmed_by: string | null;
    status: string;
    notes: string | null;
    reversed_at: string | null;
    created_at: string | null;
}

export interface BillingInvoiceDetail {
    invoice: BillingInvoiceListRecord & { confirmable: boolean; pix_brcode?: string | null; pix_holder_name?: string | null };
    payments: BillingPaymentRecord[];
}

export interface BillingReport {
    competence: string;
    businessesWithInvoice: number;
    invoiceCount: number;
    paidAmountCents: number;
    pendingAmountCents: number;
    overdueAmountCents: number;
    confirmedPaymentCount: number;
}

export interface BillingInvoiceFilters {
    competence?: string;
    businessId?: string;
    status?: string;
    page?: number;
    pageSize?: number;
}

export interface BillingConfirmationPayload {
    credit_date: string;
    notes?: string | null;
    payer_name?: string | null;
    pix_txid?: string | null;
}

export interface BillingConfirmationResult {
    payment_id: string;
    invoice_id: string;
    business_id: string;
    amount_cents: number;
    status: string;
    credit_date: string;
    confirmed_at: string;
}

export async function fetchBillingSettings(): Promise<BillingAdminSettings | null> {
    const response = await api.get<ApiResponse<{ settings: BillingAdminSettings | null }>>('/billing/settings');
    return response.data.data.settings;
}

export async function updateBillingSettings(payload: BillingPixConfigPayload): Promise<BillingAdminSettings> {
    const response = await api.put<ApiResponse<{ settings: BillingAdminSettings }>>('/billing/settings', payload);
    return response.data.data.settings;
}

export async function previewBillingInvoices(competence: string): Promise<BillingGenerationPreview> {
    const response = await api.post<ApiResponse<BillingGenerationPreview>>('/billing/invoices/preview', { competence });
    return response.data.data;
}

export async function generateBillingInvoices(competence: string): Promise<BillingGenerationResult> {
    const response = await api.post<ApiResponse<BillingGenerationResult>>('/billing/invoices/generate', { competence });
    return response.data.data;
}

export async function listBillingInvoices(filters: BillingInvoiceFilters = {}): Promise<BillingInvoiceListPage> {
    const response = await api.get<ApiResponse<BillingInvoiceListPage>>('/billing/invoices', { params: filters });
    return response.data.data;
}

export async function getBillingInvoice(id: string): Promise<BillingInvoiceDetail> {
    const response = await api.get<ApiResponse<BillingInvoiceDetail>>(`/billing/invoices/${id}`);
    return response.data.data;
}

export async function confirmBillingPayment(
    id: string,
    payload: BillingConfirmationPayload
): Promise<BillingConfirmationResult> {
    const response = await api.post<ApiResponse<BillingConfirmationResult>>(`/billing/invoices/${id}/confirm`, payload);
    return response.data.data;
}

export async function fetchBillingReport(competence: string): Promise<BillingReport> {
    const response = await api.get<ApiResponse<BillingReport>>('/billing/report', { params: { competence } });
    return response.data.data;
}

// ---------------------------------------------------------------------------
// FASE 4.3 — Controle de inadimplência (suspensão/reativação)
//
// Somente leitura e prévia pelo painel; a execução real é feita pelo endpoint
// administrativo dedicado (execução manual) ou pela rotina automática (cron).
// ---------------------------------------------------------------------------

export type BillingDelinquencyOrigin = 'automatic' | 'manual';

export interface BillingDelinquencyOverdueItem {
    id: string;
    name: string | null;
    competences: string[];
    suspensionEligible: boolean;
}

export interface BillingDelinquencySuspendedItem {
    id: string;
    name: string | null;
    suspendedAt: string;
    reason: string | null;
    competences: string[];
}

export interface BillingDelinquencyRegularizedItem {
    id: string | null;
    name: string | null;
    reactivatedAt: string | null;
}

export interface BillingDelinquencyLastRun {
    executedAt: string | null;
    origin: string | null;
    suspended: number;
    reactivated: number;
    errors: number;
}

export interface BillingDelinquencyStatus {
    overdue: BillingDelinquencyOverdueItem[];
    suspended: BillingDelinquencySuspendedItem[];
    regularized: BillingDelinquencyRegularizedItem[];
    lastRun: BillingDelinquencyLastRun | null;
}

export interface BillingDelinquencyPreviewItem {
    id: string | null;
    name: string | null;
    competences: string[];
    reason: string;
}

export interface BillingDelinquencyPreview {
    executedAt: string;
    toSuspend: BillingDelinquencyPreviewItem[];
    toReactivate: BillingDelinquencyPreviewItem[];
}

export interface BillingDelinquencyRunResult {
    origin: BillingDelinquencyOrigin;
    scannedBusinesses: number;
    suspended: Array<{ id: string; name: string | null; competences: string[] }>;
    reactivated: Array<{ id: string; name: string | null }>;
    errors: number;
    executedAt: string;
}

export async function fetchBillingDelinquencyStatus(): Promise<BillingDelinquencyStatus> {
    const response = await api.get<ApiResponse<BillingDelinquencyStatus>>('/billing/delinquency/status');
    return response.data.data;
}

export async function previewBillingDelinquency(): Promise<BillingDelinquencyPreview> {
    const response = await api.post<ApiResponse<BillingDelinquencyPreview>>('/billing/delinquency/preview');
    return response.data.data;
}

export async function runBillingDelinquency(): Promise<BillingDelinquencyRunResult> {
    const response = await api.post<ApiResponse<BillingDelinquencyRunResult>>('/billing/delinquency/run');
    return response.data.data;
}

// ---------------------------------------------------------------------------
// FASE 4.6 — Reprocessamento administrativo de mensalidades por competência
//
// Corrige cobranças gravadas com vencimento antigo após uma mudança legítima da
// regra comercial. Cancelamento LÓGICO das elegíveis (em aberto/vencidas, sem
// pagamento confirmado) e substituição por novas cobranças. Nunca exclui nem
// altera faturas pagas. Exige confirmação explícita do administrador.
// ---------------------------------------------------------------------------

export interface BillingReprocessPreview {
    competence: string;
    total: number;
    openCount: number;
    overdueCount: number;
    paidCount: number;
    canceledCount: number;
    exemptCount: number;
    eligibleCount: number;
    protectedCount: number;
    blockedCount: number;
    blockedReason: string | null;
    amountCents: number;
    currentDueDate: string | null;
    newDueDate: string;
    totalAmountCents: number;
    changesRequired: boolean;
}

export interface BillingReprocessResult {
    competence: string;
    total: number;
    eligible: number;
    canceled: number;
    created: number;
    blocked: number;
    amount_cents: number;
    old_due_date: string | null;
    new_due_date: string;
    total_amount_cents: number;
    changes_required: boolean;
}

/** Prévia do reprocessamento (somente leitura): nunca altera registros. */
export async function previewBillingReprocess(competence: string): Promise<BillingReprocessPreview> {
    const response = await api.post<ApiResponse<BillingReprocessPreview>>('/billing/invoices/reprocess/preview', {
        competence,
    });
    return response.data.data;
}

/**
 * Executa o reprocessamento. A confirmação exige a própria competência como
 * token, protegendo contra cliques/requisições acidentais. Toda a operação é
 * atômica no servidor (função transacional) e auditada.
 */
export async function reprocessBillingInvoices(
    competence: string,
    confirmToken: string
): Promise<BillingReprocessResult> {
    const response = await api.post<ApiResponse<BillingReprocessResult>>('/billing/invoices/reprocess', {
        competence,
        confirmToken,
    });
    return response.data.data;
}
