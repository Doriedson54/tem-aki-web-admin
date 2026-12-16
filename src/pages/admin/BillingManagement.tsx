import { useCallback, useEffect, useMemo, useState } from "react";
import {
    AlertTriangle,
    BadgeCheck,
    Loader2,
    Receipt,
    RefreshCw,
    Search,
    Wallet,
} from "lucide-react";
import api from "../../services/api";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { PixQrCode } from "../../components/billing/PixQrCode";
import type { ApiResponse, Business } from "../../types";
import {
    BILLING_INVOICE_STATUS_LABELS,
    confirmBillingPayment,
    fetchBillingDelinquencyStatus,
    fetchBillingReport,
    fetchBillingSettings,
    generateBillingInvoices,
    getBillingInvoice,
    listBillingInvoices,
    previewBillingDelinquency,
    previewBillingInvoices,
    previewBillingReprocess,
    reprocessBillingInvoices,
    runBillingDelinquency,
    updateBillingSettings,
    type BillingAdminSettings,
    type BillingDelinquencyPreview,
    type BillingDelinquencyRunResult,
    type BillingDelinquencyStatus,
    type BillingGenerationPreview,
    type BillingInvoiceDetail,
    type BillingInvoiceListPage,
    type BillingInvoiceStatus,
    type BillingPixConfigPayload,
    type BillingReprocessPreview,
    type BillingReprocessResult,
    type BillingReport,
} from "../../services/billing";

/**
 * Painel administrativo de mensalidades (FASE 4.2).
 *
 * Geração idempotente por competência, configuração Pix, listagem com filtros,
 * confirmação manual de pagamentos (transacional no banco) e resumo financeiro
 * calculado a partir de registros reais. Nenhum valor previsto é somado como
 * recebido.
 */

const MIN_COMPETENCE = "2027-01";
const PIX_KEY_TYPES = ["cpf", "cnpj", "email", "phone", "random"] as const;
const PIX_KEY_TYPE_LABELS: Record<string, string> = {
    cpf: "CPF",
    cnpj: "CNPJ",
    email: "E-mail",
    phone: "Telefone",
    random: "Chave aleatória",
};

const STATUS_TONE: Record<BillingInvoiceStatus, string> = {
    open: "bg-status-warning/10 text-status-warning border-status-warning/30",
    paid: "bg-status-success/10 text-status-success border-status-success/30",
    overdue: "bg-status-error/10 text-status-error border-status-error/30",
    exempt: "bg-surface-subtle text-text-secondary border-border-subtle",
    canceled: "bg-surface-subtle text-text-muted border-border-subtle",
};

function formatCurrency(cents: number): string {
    return (Number.isFinite(cents) ? cents / 100 : 0).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
    });
}

function competenceLabel(competence: string): string {
    const [year, month] = competence.split("-");
    if (!year || !month) return competence;
    return `${month}/${year}`;
}

function formatDateOnly(value: string | null): string {
    if (!value) return "—";
    const [year, month, day] = value.slice(0, 10).split("-");
    if (!year || !month || !day) return value;
    return `${day}/${month}/${year}`;
}

function formatDateTime(value: string | null): string {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString("pt-BR", { timeZone: "America/Fortaleza", dateStyle: "short", timeStyle: "short" });
}

function defaultCompetence(): string {
    const now = new Date();
    const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    return current < MIN_COMPETENCE ? MIN_COMPETENCE : current;
}

function todayLocal(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function BillingManagement() {
    const [competence, setCompetence] = useState(defaultCompetence);
    const [businesses, setBusinesses] = useState<Business[]>([]);

    const [report, setReport] = useState<BillingReport | null>(null);
    const [reportLoading, setReportLoading] = useState(true);

    const [preview, setPreview] = useState<BillingGenerationPreview | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [generating, setGenerating] = useState(false);

    const [filters, setFilters] = useState({ businessId: "", status: "" });
    const [page, setPage] = useState(1);
    const [listPage, setListPage] = useState<BillingInvoiceListPage | null>(null);
    const [listLoading, setListLoading] = useState(true);

    const [selected, setSelected] = useState<BillingInvoiceDetail | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);

    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadBusinesses = useCallback(async () => {
        try {
            const response = await api.get<ApiResponse<Business[]>>("/businesses?limit=200");
            setBusinesses(response.data.data || []);
        } catch {
            // A lista de empresas é apenas apoio ao filtro; não bloqueia o painel.
        }
    }, []);

    const loadReport = useCallback(async (target: string) => {
        setReportLoading(true);
        try {
            const data = await fetchBillingReport(target);
            setReport(data);
        } catch {
            setReport(null);
        } finally {
            setReportLoading(false);
        }
    }, []);

    const loadInvoices = useCallback(async (target: string, nextFilters: { businessId: string; status: string }, nextPage: number) => {
        setListLoading(true);
        try {
            const data = await listBillingInvoices({
                competence: target,
                businessId: nextFilters.businessId || undefined,
                status: nextFilters.status || undefined,
                page: nextPage,
                pageSize: 20,
            });
            setListPage(data);
        } catch {
            setListPage(null);
        } finally {
            setListLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadBusinesses();
    }, [loadBusinesses]);

    useEffect(() => {
        setPreview(null);
        setSelected(null);
        setPage(1);
        void loadReport(competence);
        void loadInvoices(competence, filters, 1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [competence]);

    const handleSearch = () => {
        setPage(1);
        void loadInvoices(competence, filters, 1);
    };

    const handlePageChange = (nextPage: number) => {
        if (nextPage < 1) return;
        setPage(nextPage);
        void loadInvoices(competence, filters, nextPage);
    };

    const handlePreview = async () => {
        setPreviewLoading(true);
        setError(null);
        setNotice(null);
        try {
            const data = await previewBillingInvoices(competence);
            setPreview(data);
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível gerar a prévia."));
        } finally {
            setPreviewLoading(false);
        }
    };

    const handleGenerate = async () => {
        if (!preview) return;
        if (preview.newCount <= 0) return;
        const confirmed = window.confirm(
            `Gerar ${preview.newCount} mensalidade(s) para a competência ${competenceLabel(competence)}? ` +
                "Cobranças já existentes não serão alteradas."
        );
        if (!confirmed) return;

        setGenerating(true);
        setError(null);
        setNotice(null);
        try {
            const result = await generateBillingInvoices(competence);
            setNotice(
                `Geração concluída: ${result.created} criada(s), ${result.existing} já existente(s) — ` +
                    `${formatCurrency(result.totalAmountCents)} em novas cobranças.`
            );
            setPreview(null);
            await Promise.all([loadReport(competence), loadInvoices(competence, filters, 1)]);
            setPage(1);
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível gerar as mensalidades."));
        } finally {
            setGenerating(false);
        }
    };

    const openDetail = async (id: string) => {
        setDetailLoading(true);
        setError(null);
        setNotice(null);
        try {
            const data = await getBillingInvoice(id);
            setSelected(data);
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível carregar os detalhes da mensalidade."));
        } finally {
            setDetailLoading(false);
        }
    };

    const handleConfirmed = async () => {
        setNotice("Pagamento confirmado com sucesso.");
        setSelected(null);
        await Promise.all([loadReport(competence), loadInvoices(competence, filters, page)]);
    };

    return (
        <div className="space-y-space-6">
            <div className="flex flex-col gap-space-2">
                <h1 className="text-text-2xl font-bold text-text-primary">Financeiro</h1>
                <p className="text-text-sm text-text-secondary">
                    Gere mensalidades por competência, configure o recebimento via Pix e confirme os pagamentos
                    efetivamente recebidos. A confirmação é manual e exige conferência do crédito.
                </p>
            </div>

            {notice ? (
                <div className="flex items-center gap-space-2 rounded-radius-md border border-status-success/30 bg-status-success/5 p-space-3 text-text-sm text-status-success">
                    <BadgeCheck className="h-4 w-4" />
                    {notice}
                </div>
            ) : null}
            {error ? (
                <div className="flex items-center gap-space-2 rounded-radius-md border border-status-error/30 bg-status-error/5 p-space-3 text-text-sm text-status-error">
                    <AlertTriangle className="h-4 w-4" />
                    {error}
                </div>
            ) : null}

            <Card className="border-border-subtle p-space-6">
                <div className="grid grid-cols-1 gap-space-3 md:grid-cols-[220px_1fr] md:items-end">
                    <div>
                        <label className="block text-text-sm font-medium text-text-primary" htmlFor="billing-competence">
                            Competência
                        </label>
                        <input
                            id="billing-competence"
                            type="month"
                            min={MIN_COMPETENCE}
                            value={competence}
                            onChange={(event) => setCompetence(event.target.value || MIN_COMPETENCE)}
                            className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                        />
                    </div>
                    <div className="flex flex-wrap gap-space-2">
                        <Button variant="secondary" onClick={() => void handlePreview()} disabled={previewLoading}>
                            {previewLoading ? (
                                <Loader2 className="mr-space-2 h-4 w-4 animate-spin" />
                            ) : (
                                <Search className="mr-space-2 h-4 w-4" />
                            )}
                            Prévia da geração
                        </Button>
                        <Button
                            onClick={() => void handleGenerate()}
                            disabled={generating || !preview || preview.newCount <= 0}
                        >
                            {generating ? (
                                <Loader2 className="mr-space-2 h-4 w-4 animate-spin" />
                            ) : (
                                <RefreshCw className="mr-space-2 h-4 w-4" />
                            )}
                            Gerar mensalidades
                        </Button>
                    </div>
                </div>

                {preview ? (
                    <div className="mt-space-4 rounded-radius-lg border border-border-subtle bg-surface-subtle/40 p-space-4">
                        <div className="text-text-sm font-semibold text-text-primary">
                            Prévia — competência {competenceLabel(preview.competence)}
                        </div>
                        <div className="mt-space-3 grid grid-cols-2 gap-space-3 md:grid-cols-4">
                            <PreviewStat label="Empresas elegíveis" value={String(preview.eligibleCount)} />
                            <PreviewStat label="Já existentes" value={String(preview.existingCount)} />
                            <PreviewStat label="Novas mensalidades" value={String(preview.newCount)} />
                            <PreviewStat label="Valor individual" value={formatCurrency(preview.amountCents)} />
                        </div>
                        <div className="mt-space-3 text-text-sm text-text-secondary">
                            Valor total previsto para as novas cobranças:{" "}
                            <span className="font-semibold text-text-primary">{formatCurrency(preview.totalAmountCents)}</span>
                        </div>
                        {preview.newCount === 0 ? (
                            <p className="mt-space-2 text-text-xs text-text-muted">
                                Nenhuma nova mensalidade a gerar nesta competência.
                            </p>
                        ) : (
                            <p className="mt-space-2 text-text-xs text-text-muted">
                                Confirme a geração. A operação é idempotente: cobranças existentes não são duplicadas nem
                                alteradas.
                            </p>
                        )}
                    </div>
                ) : null}
            </Card>

            <Card className="border-border-subtle p-space-6">
                <div className="flex items-center gap-space-2">
                    <Wallet className="h-5 w-5 text-action-primary" />
                    <h2 className="text-text-lg font-bold text-text-primary">Resumo da competência</h2>
                </div>
                {reportLoading ? (
                    <div className="flex justify-center py-space-6">
                        <Loader2 className="h-6 w-6 animate-spin text-action-primary" />
                    </div>
                ) : report ? (
                    <div className="mt-space-4 grid grid-cols-1 gap-space-3 sm:grid-cols-2 lg:grid-cols-3">
                        <SummaryTile label="Empresas com cobrança" value={String(report.businessesWithInvoice)} />
                        <SummaryTile label="Mensalidades geradas" value={String(report.invoiceCount)} />
                        <SummaryTile label="Total recebido (confirmado)" value={formatCurrency(report.paidAmountCents)} />
                        <SummaryTile label="Total pendente" value={formatCurrency(report.pendingAmountCents)} />
                        <SummaryTile label="Total vencido" value={formatCurrency(report.overdueAmountCents)} />
                        <SummaryTile label="Pagamentos confirmados" value={String(report.confirmedPaymentCount)} />
                    </div>
                ) : (
                    <p className="mt-space-3 text-text-sm text-text-secondary">
                        Não foi possível carregar o resumo desta competência.
                    </p>
                )}
            </Card>

            <Card className="border-border-subtle p-space-6">
                <div className="flex flex-wrap items-center justify-between gap-space-2">
                    <div className="flex items-center gap-space-2">
                        <Receipt className="h-5 w-5 text-action-primary" />
                        <h2 className="text-text-lg font-bold text-text-primary">Mensalidades</h2>
                    </div>
                    <span className="text-text-xs text-text-muted">
                        {listPage ? `${listPage.total} registro(s)` : "—"}
                    </span>
                </div>

                <div className="mt-space-4 grid grid-cols-1 gap-space-3 md:grid-cols-[1fr_220px_auto] md:items-end">
                    <div>
                        <label className="block text-text-sm font-medium text-text-primary" htmlFor="billing-filter-business">
                            Empresa
                        </label>
                        <select
                            id="billing-filter-business"
                            value={filters.businessId}
                            onChange={(event) => setFilters((prev) => ({ ...prev, businessId: event.target.value }))}
                            className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                        >
                            <option value="">Todas as empresas</option>
                            {businesses.map((business) => (
                                <option key={business.id} value={business.id}>
                                    {business.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-text-sm font-medium text-text-primary" htmlFor="billing-filter-status">
                            Situação
                        </label>
                        <select
                            id="billing-filter-status"
                            value={filters.status}
                            onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value }))}
                            className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                        >
                            <option value="">Todas</option>
                            <option value="open">Em aberto</option>
                            <option value="overdue">Em atraso</option>
                            <option value="paid">Pago</option>
                            <option value="exempt">Isento</option>
                            <option value="canceled">Cancelado</option>
                        </select>
                    </div>
                    <Button variant="secondary" onClick={handleSearch}>
                        <Search className="mr-space-2 h-4 w-4" />
                        Filtrar
                    </Button>
                </div>

                {listLoading ? (
                    <div className="flex justify-center py-space-8">
                        <Loader2 className="h-6 w-6 animate-spin text-action-primary" />
                    </div>
                ) : !listPage || listPage.items.length === 0 ? (
                    <p className="mt-space-4 text-text-sm text-text-secondary">
                        Nenhuma mensalidade encontrada para os filtros selecionados.
                    </p>
                ) : (
                    <>
                        <div className="mt-space-4 overflow-x-auto">
                            <table className="w-full min-w-[760px] border-collapse text-left text-text-sm">
                                <thead className="bg-surface-subtle text-text-xs uppercase tracking-wide text-text-secondary">
                                    <tr>
                                        <th className="px-space-3 py-space-2 font-semibold">Empresa</th>
                                        <th className="px-space-3 py-space-2 font-semibold">Competência</th>
                                        <th className="px-space-3 py-space-2 font-semibold">Valor</th>
                                        <th className="px-space-3 py-space-2 font-semibold">Vencimento</th>
                                        <th className="px-space-3 py-space-2 font-semibold">Situação</th>
                                        <th className="px-space-3 py-space-2 font-semibold">Confirmado em</th>
                                        <th className="px-space-3 py-space-2 font-semibold">Ações</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {listPage.items.map((invoice) => (
                                        <tr key={invoice.id} className="border-t border-border-subtle">
                                            <td className="px-space-3 py-space-2 font-medium text-text-primary">
                                                {invoice.business?.name || "—"}
                                            </td>
                                            <td className="px-space-3 py-space-2 text-text-secondary">
                                                {competenceLabel(invoice.competence)}
                                            </td>
                                            <td className="px-space-3 py-space-2 text-text-secondary">
                                                {formatCurrency(invoice.amount_cents)}
                                            </td>
                                            <td className="px-space-3 py-space-2 text-text-secondary">
                                                {formatDateOnly(invoice.due_date)}
                                            </td>
                                            <td className="px-space-3 py-space-2">
                                                <span
                                                    className={`inline-flex rounded-radius-full border px-space-2 py-1 text-text-xs font-semibold ${STATUS_TONE[invoice.status]}`}
                                                >
                                                    {BILLING_INVOICE_STATUS_LABELS[invoice.status]}
                                                </span>
                                            </td>
                                            <td className="px-space-3 py-space-2 text-text-secondary">
                                                {formatDateTime(invoice.paid_at)}
                                            </td>
                                            <td className="px-space-3 py-space-2">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => void openDetail(invoice.id)}
                                                    disabled={detailLoading}
                                                >
                                                    Detalhes
                                                </Button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="mt-space-4 flex items-center justify-between gap-space-2">
                            <span className="text-text-xs text-text-muted">
                                Página {listPage.page} de {listPage.totalPages}
                            </span>
                            <div className="flex gap-space-2">
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => handlePageChange(page - 1)}
                                    disabled={page <= 1}
                                >
                                    Anterior
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => handlePageChange(page + 1)}
                                    disabled={page >= listPage.totalPages}
                                >
                                    Próxima
                                </Button>
                            </div>
                        </div>
                    </>
                )}
            </Card>

            {selected ? (
                <InvoiceDetailPanel
                    detail={selected}
                    onClose={() => setSelected(null)}
                    onConfirmed={() => void handleConfirmed()}
                />
            ) : null}

            <DelinquencyControlCard />

            <ReprocessControlCard
                competence={competence}
                onReprocessed={() => {
                    void loadReport(competence);
                    void loadInvoices(competence, filters, 1);
                    setPage(1);
                }}
            />

            <PixSettingsCard />
        </div>
    );
}

function getErrorMessage(error: unknown, fallback: string): string {
    const response = (error as { response?: { data?: { message?: string } } })?.response;
    return response?.data?.message || fallback;
}

function PreviewStat({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-radius-md border border-border-subtle bg-surface-card p-space-3">
            <div className="text-text-xs uppercase tracking-wide text-text-secondary">{label}</div>
            <div className="mt-space-1 text-text-lg font-bold text-text-primary">{value}</div>
        </div>
    );
}

function SummaryTile({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-radius-lg border border-border-subtle bg-surface-card p-space-4">
            <div className="text-text-xs font-semibold uppercase tracking-wide text-text-secondary">{label}</div>
            <div className="mt-space-1 text-text-xl font-bold text-text-primary">{value}</div>
        </div>
    );
}

/**
 * Área de controle de inadimplência (FASE 4.3).
 *
 * Consulta empresas com mensalidades vencidas, empresas suspensas por
 * inadimplência (com competência e data), empresas já regularizadas e o
 * resultado da última execução automática. A execução manual exige prévia
 * (que não altera dados) e confirmação explícita do administrador.
 */
function DelinquencyControlCard() {
    const [status, setStatus] = useState<BillingDelinquencyStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [preview, setPreview] = useState<BillingDelinquencyPreview | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [running, setRunning] = useState(false);
    const [result, setResult] = useState<BillingDelinquencyRunResult | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadStatus = useCallback(async () => {
        setLoading(true);
        try {
            const data = await fetchBillingDelinquencyStatus();
            setStatus(data);
        } catch {
            setStatus(null);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadStatus();
    }, [loadStatus]);

    const handlePreview = async () => {
        setPreviewLoading(true);
        setError(null);
        setResult(null);
        try {
            const data = await previewBillingDelinquency();
            setPreview(data);
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível gerar a prévia da rotina."));
        } finally {
            setPreviewLoading(false);
        }
    };

    const handleRun = async () => {
        if (!preview) return;
        const confirmed = window.confirm(
            `Executar a rotina de inadimplência agora?\n\n` +
                `• ${preview.toSuspend.length} empresa(s) seriam suspensas por inadimplência.\n` +
                `• ${preview.toReactivate.length} empresa(s) seriam reativadas.\n\n` +
                "A execução altera os estados reais das empresas e será registrada na auditoria."
        );
        if (!confirmed) return;

        setRunning(true);
        setError(null);
        setResult(null);
        try {
            const data = await runBillingDelinquency();
            setResult(data);
            setPreview(null);
            await loadStatus();
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível executar a rotina de inadimplência."));
        } finally {
            setRunning(false);
        }
    };

    const overdue = status?.overdue ?? [];
    const suspended = status?.suspended ?? [];
    const regularized = status?.regularized ?? [];

    return (
        <Card className="border-border-subtle p-space-6">
            <div className="flex flex-wrap items-center justify-between gap-space-2">
                <div className="flex items-center gap-space-2">
                    <AlertTriangle className="h-5 w-5 text-action-primary" />
                    <h2 className="text-text-lg font-bold text-text-primary">Controle de inadimplência</h2>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void loadStatus()} disabled={loading}>
                    {loading ? (
                        <Loader2 className="mr-space-2 h-4 w-4 animate-spin" />
                    ) : (
                        <RefreshCw className="mr-space-2 h-4 w-4" />
                    )}
                    Atualizar
                </Button>
            </div>
            <p className="mt-space-1 text-text-sm text-text-secondary">
                Suspensão financeira a partir do dia 16 quando há mensalidade vencida (vencimento dia 10,
                tolerância até o dia 15) e não quitada (fuso America/Fortaleza). Empresas suspensas
                administrativamente, desativadas ou encerradas não são reativadas por esta rotina.
            </p>

            {loading ? (
                <div className="flex justify-center py-space-6">
                    <Loader2 className="h-6 w-6 animate-spin text-action-primary" />
                </div>
            ) : !status ? (
                <p className="mt-space-3 text-text-sm text-text-secondary">
                    Não foi possível carregar o painel de inadimplência.
                </p>
            ) : (
                <>
                    <div className="mt-space-4 grid grid-cols-1 gap-space-3 sm:grid-cols-3">
                        <SummaryTile label="Com mensalidade vencida" value={String(overdue.length)} />
                        <SummaryTile label="Suspensas por inadimplência" value={String(suspended.length)} />
                        <SummaryTile label="Regularizadas (recentes)" value={String(regularized.length)} />
                    </div>

                    <div className="mt-space-4 rounded-radius-lg border border-border-subtle bg-surface-subtle/40 p-space-4">
                        <div className="text-text-xs font-semibold uppercase tracking-wide text-text-secondary">
                            Última execução automática
                        </div>
                        {status.lastRun ? (
                            <div className="mt-space-2 text-text-sm text-text-secondary">
                                {formatDateTime(status.lastRun.executedAt)} •{" "}
                                {status.lastRun.origin === "automatic" ? "Automática" : "Manual"} •{" "}
                                {status.lastRun.suspended} suspensão(ões) • {status.lastRun.reactivated} reativação(ões)
                                {status.lastRun.errors > 0 ? ` • ${status.lastRun.errors} erro(s)` : ""}
                            </div>
                        ) : (
                            <p className="mt-space-2 text-text-sm text-text-secondary">
                                Nenhuma execução registrada até o momento.
                            </p>
                        )}
                    </div>

                    <div className="mt-space-4 grid grid-cols-1 gap-space-4 lg:grid-cols-2">
                        <div>
                            <h3 className="text-text-sm font-semibold text-text-primary">
                                Empresas com mensalidades vencidas
                            </h3>
                            {overdue.length === 0 ? (
                                <p className="mt-space-2 text-text-sm text-text-secondary">
                                    Nenhuma mensalidade vencida em aberto.
                                </p>
                            ) : (
                                <div className="mt-space-2 overflow-x-auto">
                                    <table className="w-full min-w-[420px] border-collapse text-left text-text-sm">
                                        <thead className="bg-surface-subtle text-text-xs uppercase tracking-wide text-text-secondary">
                                            <tr>
                                                <th className="px-space-3 py-space-2 font-semibold">Empresa</th>
                                                <th className="px-space-3 py-space-2 font-semibold">Competências</th>
                                                <th className="px-space-3 py-space-2 font-semibold">Elegível</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {overdue.map((item) => (
                                                <tr key={item.id} className="border-t border-border-subtle">
                                                    <td className="px-space-3 py-space-2 font-medium text-text-primary">
                                                        {item.name || "—"}
                                                    </td>
                                                    <td className="px-space-3 py-space-2 text-text-secondary">
                                                        {item.competences.map(competenceLabel).join(", ") || "—"}
                                                    </td>
                                                    <td className="px-space-3 py-space-2">
                                                        <span
                                                            className={`inline-flex rounded-radius-full border px-space-2 py-1 text-text-xs font-semibold ${
                                                                item.suspensionEligible
                                                                    ? "bg-status-error/10 text-status-error border-status-error/30"
                                                                    : "bg-status-warning/10 text-status-warning border-status-warning/30"
                                                            }`}
                                                        >
                                                            {item.suspensionEligible ? "Fora da tolerância" : "Em tolerância"}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>

                        <div>
                            <h3 className="text-text-sm font-semibold text-text-primary">
                                Suspensas por inadimplência
                            </h3>
                            {suspended.length === 0 ? (
                                <p className="mt-space-2 text-text-sm text-text-secondary">
                                    Nenhuma empresa suspensa por inadimplência.
                                </p>
                            ) : (
                                <div className="mt-space-2 overflow-x-auto">
                                    <table className="w-full min-w-[420px] border-collapse text-left text-text-sm">
                                        <thead className="bg-surface-subtle text-text-xs uppercase tracking-wide text-text-secondary">
                                            <tr>
                                                <th className="px-space-3 py-space-2 font-semibold">Empresa</th>
                                                <th className="px-space-3 py-space-2 font-semibold">Suspensa em</th>
                                                <th className="px-space-3 py-space-2 font-semibold">Competências</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {suspended.map((item) => (
                                                <tr key={item.id} className="border-t border-border-subtle">
                                                    <td className="px-space-3 py-space-2 font-medium text-text-primary">
                                                        {item.name || "—"}
                                                    </td>
                                                    <td className="px-space-3 py-space-2 text-text-secondary">
                                                        {formatDateTime(item.suspendedAt)}
                                                    </td>
                                                    <td className="px-space-3 py-space-2 text-text-secondary">
                                                        {item.competences.map(competenceLabel).join(", ") || "—"}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="mt-space-5 rounded-radius-lg border border-border-subtle p-space-4">
                        <div className="flex flex-wrap items-center justify-between gap-space-2">
                            <h3 className="text-text-sm font-semibold text-text-primary">Execução manual</h3>
                            <div className="flex flex-wrap gap-space-2">
                                <Button variant="secondary" size="sm" onClick={() => void handlePreview()} disabled={previewLoading || running}>
                                    {previewLoading ? (
                                        <Loader2 className="mr-space-2 h-4 w-4 animate-spin" />
                                    ) : (
                                        <Search className="mr-space-2 h-4 w-4" />
                                    )}
                                    Gerar prévia
                                </Button>
                                <Button
                                    size="sm"
                                    onClick={() => void handleRun()}
                                    disabled={running || !preview || (preview.toSuspend.length === 0 && preview.toReactivate.length === 0)}
                                >
                                    {running ? (
                                        <Loader2 className="mr-space-2 h-4 w-4 animate-spin" />
                                    ) : (
                                        <RefreshCw className="mr-space-2 h-4 w-4" />
                                    )}
                                    Executar rotina
                                </Button>
                            </div>
                        </div>
                        <p className="mt-space-1 text-text-xs text-text-muted">
                            A prévia não altera nenhum dado. A execução só ocorre após confirmação e é registrada na
                            auditoria.
                        </p>

                        {preview ? (
                            <div className="mt-space-3 rounded-radius-md border border-border-subtle bg-surface-subtle/40 p-space-3">
                                <div className="text-text-sm font-semibold text-text-primary">
                                    Prévia — {formatDateTime(preview.executedAt)}
                                </div>
                                <div className="mt-space-1 text-text-sm text-text-secondary">
                                    {preview.toSuspend.length} empresa(s) seriam suspensas •{" "}
                                    {preview.toReactivate.length} seriam reativadas.
                                </div>
                                {preview.toSuspend.length > 0 ? (
                                    <ul className="mt-space-2 list-disc pl-space-5 text-text-sm text-text-secondary">
                                        {preview.toSuspend.map((item, index) => (
                                            <li key={`suspend-${item.id || index}`}>
                                                <span className="font-medium text-text-primary">{item.name || "—"}</span> —{" "}
                                                {item.reason}
                                                {item.competences.length > 0
                                                    ? ` (${item.competences.map(competenceLabel).join(", ")})`
                                                    : ""}
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}
                                {preview.toReactivate.length > 0 ? (
                                    <ul className="mt-space-2 list-disc pl-space-5 text-text-sm text-text-secondary">
                                        {preview.toReactivate.map((item, index) => (
                                            <li key={`reactivate-${item.id || index}`}>
                                                <span className="font-medium text-text-primary">{item.name || "—"}</span> —{" "}
                                                {item.reason}
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}
                            </div>
                        ) : null}

                        {result ? (
                            <div className="mt-space-3 rounded-radius-md border border-status-success/30 bg-status-success/5 p-space-3 text-text-sm text-status-success">
                                Execução concluída ({result.origin === "automatic" ? "automática" : "manual"}):{" "}
                                {result.scannedBusinesses} empresa(s) analisada(s), {result.suspended.length} suspensão(ões),{" "}
                                {result.reactivated.length} reativação(ões)
                                {result.errors > 0 ? `, ${result.errors} erro(s)` : ""}.
                            </div>
                        ) : null}

                        {error ? <div className="mt-space-3 text-text-sm text-status-error">{error}</div> : null}
                    </div>
                </>
            )}
        </Card>
    );
}

/**
 * Reprocessamento administrativo de mensalidades por competência (FASE 4.6).
 *
 * Corrige cobranças gravadas com vencimento antigo após uma mudança legítima da
 * regra comercial. A prévia não altera nada; a execução exige que o
 * administrador digite a própria competência para confirmar, é transacional no
 * servidor e é registrada na auditoria. Somente cobranças EM ABERTO/VENCIDAS,
 * sem pagamento confirmado, são canceladas logicamente e substituídas.
 */
function ReprocessControlCard({ competence, onReprocessed }: { competence: string; onReprocessed: () => void }) {
    const [preview, setPreview] = useState<BillingReprocessPreview | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [reprocessing, setReprocessing] = useState(false);
    const [confirmation, setConfirmation] = useState("");
    const [result, setResult] = useState<BillingReprocessResult | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        setPreview(null);
        setResult(null);
        setConfirmation("");
        setError(null);
    }, [competence]);

    const handlePreview = async () => {
        setPreviewLoading(true);
        setError(null);
        setResult(null);
        try {
            const data = await previewBillingReprocess(competence);
            setPreview(data);
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível gerar a prévia do reprocessamento."));
        } finally {
            setPreviewLoading(false);
        }
    };

    const confirmationMatches = confirmation.trim() === competence;
    const canReprocess = preview !== null && preview.changesRequired && preview.blockedCount === 0;

    const handleReprocess = async () => {
        if (!preview) return;
        if (!confirmationMatches) {
            setError(`Para confirmar, digite a competência "${competence}".`);
            return;
        }
        setReprocessing(true);
        setError(null);
        setResult(null);
        try {
            const data = await reprocessBillingInvoices(competence, competence);
            setResult(data);
            setPreview(null);
            setConfirmation("");
            onReprocessed();
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível reprocessar as mensalidades."));
        } finally {
            setReprocessing(false);
        }
    };

    return (
        <Card className="border-border-subtle p-space-6">
            <div className="flex items-center gap-space-2">
                <RefreshCw className="h-5 w-5 text-action-primary" />
                <h2 className="text-text-lg font-bold text-text-primary">Reprocessar mensalidades</h2>
            </div>
            <p className="mt-space-1 text-text-sm text-text-secondary">
                Corrige as mensalidades de uma competência quando a regra de vencimento é alterada. Somente cobranças em
                aberto ou vencidas, sem pagamento confirmado, são canceladas logicamente e substituídas por novas
                cobranças com o vencimento vigente. Cobranças pagas são preservadas e nada é excluído.
            </p>

            <div className="mt-space-4 flex flex-wrap gap-space-2">
                <Button variant="secondary" onClick={() => void handlePreview()} disabled={previewLoading || reprocessing}>
                    {previewLoading ? (
                        <Loader2 className="mr-space-2 h-4 w-4 animate-spin" />
                    ) : (
                        <Search className="mr-space-2 h-4 w-4" />
                    )}
                    Gerar prévia
                </Button>
            </div>

            {preview ? (
                <div className="mt-space-4 rounded-radius-lg border border-border-subtle bg-surface-subtle/40 p-space-4">
                    <div className="text-text-sm font-semibold text-text-primary">
                        Prévia — competência {competenceLabel(preview.competence)}
                    </div>
                    <div className="mt-space-3 grid grid-cols-2 gap-space-3 md:grid-cols-4">
                        <PreviewStat label="Total existente" value={String(preview.total)} />
                        <PreviewStat label="Em aberto" value={String(preview.openCount)} />
                        <PreviewStat label="Vencidas" value={String(preview.overdueCount)} />
                        <PreviewStat label="Elegíveis" value={String(preview.eligibleCount)} />
                        <PreviewStat label="Pagas (preservadas)" value={String(preview.paidCount)} />
                        <PreviewStat label="Canceladas" value={String(preview.canceledCount)} />
                        <PreviewStat label="Vencimento atual" value={formatDateOnly(preview.currentDueDate)} />
                        <PreviewStat label="Novo vencimento" value={formatDateOnly(preview.newDueDate)} />
                    </div>
                    <div className="mt-space-3 text-text-sm text-text-secondary">
                        Valor individual:{" "}
                        <span className="font-semibold text-text-primary">{formatCurrency(preview.amountCents)}</span>{" "}
                        • Valor total envolvido:{" "}
                        <span className="font-semibold text-text-primary">{formatCurrency(preview.totalAmountCents)}</span>
                    </div>

                    {preview.blockedCount > 0 ? (
                        <p className="mt-space-2 text-text-sm text-status-error">{preview.blockedReason}</p>
                    ) : !preview.changesRequired ? (
                        <p className="mt-space-2 text-text-xs text-text-muted">
                            Nenhuma mensalidade precisa ser reprocessada nesta competência (vencimento já vigente ou
                            apenas cobranças preservadas).
                        </p>
                    ) : (
                        <>
                            <p className="mt-space-2 text-text-xs text-text-muted">
                                {preview.eligibleCount} mensalidade(s) serão canceladas logicamente e substituídas por
                                novas cobranças. A operação é atômica, auditada e não altera cobranças pagas.
                            </p>
                            <div className="mt-space-3 flex flex-wrap items-end gap-space-2">
                                <div>
                                    <label
                                        className="block text-text-sm font-medium text-text-primary"
                                        htmlFor="billing-reprocess-confirm"
                                    >
                                        Digite a competência ({competenceLabel(competence)}) para confirmar
                                    </label>
                                    <input
                                        id="billing-reprocess-confirm"
                                        type="text"
                                        value={confirmation}
                                        placeholder={competence}
                                        onChange={(event) => setConfirmation(event.target.value)}
                                        className="mt-space-2 h-10 w-[160px] rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                                    />
                                </div>
                                <Button
                                    onClick={() => void handleReprocess()}
                                    disabled={reprocessing || !canReprocess || !confirmationMatches}
                                >
                                    {reprocessing ? (
                                        <Loader2 className="mr-space-2 h-4 w-4 animate-spin" />
                                    ) : (
                                        <RefreshCw className="mr-space-2 h-4 w-4" />
                                    )}
                                    Reprocessar {competenceLabel(competence)}
                                </Button>
                            </div>
                        </>
                    )}
                </div>
            ) : null}

            {result ? (
                <div className="mt-space-3 rounded-radius-md border border-status-success/30 bg-status-success/5 p-space-3 text-text-sm text-status-success">
                    Reprocessamento concluído — {result.canceled} mensalidade(s) cancelada(s) e {result.created} nova(s)
                    criada(s) com vencimento em {formatDateOnly(result.new_due_date)} •{" "}
                    {formatCurrency(result.total_amount_cents)}.
                </div>
            ) : null}

            {error ? <div className="mt-space-3 text-text-sm text-status-error">{error}</div> : null}
        </Card>
    );
}

function InvoiceDetailPanel({
    detail,
    onClose,
    onConfirmed,
}: {
    detail: BillingInvoiceDetail;
    onClose: () => void;
    onConfirmed: () => void;
}) {
    const { invoice, payments } = detail;
    const [creditDate, setCreditDate] = useState(todayLocal());
    const [notes, setNotes] = useState("");
    const [payerName, setPayerName] = useState("");
    const [pixTxid, setPixTxid] = useState("");
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async () => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(creditDate)) {
            setError("Informe a data do recebimento.");
            return;
        }
        const confirmed = window.confirm(
            `Confirmar o recebimento de ${formatCurrency(invoice.amount_cents)} referente à competência ` +
                `${competenceLabel(invoice.competence)}? Confira o crédito na conta antes de prosseguir.`
        );
        if (!confirmed) return;

        setConfirming(true);
        setError(null);
        try {
            await confirmBillingPayment(invoice.id, {
                credit_date: creditDate,
                notes: notes.trim() || null,
                payer_name: payerName.trim() || null,
                pix_txid: pixTxid.trim() || null,
            });
            onConfirmed();
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível confirmar o pagamento."));
        } finally {
            setConfirming(false);
        }
    };

    return (
        <Card className="border-action-primary/30 p-space-6">
            <div className="flex flex-wrap items-start justify-between gap-space-3">
                <div>
                    <div className="text-text-xs font-semibold uppercase tracking-wide text-action-primary">
                        Detalhes da mensalidade
                    </div>
                    <h2 className="mt-space-1 text-text-xl font-bold text-text-primary">
                        {invoice.business?.name || "Empresa"}
                    </h2>
                    <div className="mt-space-1 text-text-sm text-text-secondary">
                        Competência {competenceLabel(invoice.competence)} • {formatCurrency(invoice.amount_cents)} •
                        vencimento {formatDateOnly(invoice.due_date)}
                    </div>
                </div>
                <Button variant="ghost" size="sm" onClick={onClose}>
                    Fechar
                </Button>
            </div>

            {invoice.pix_brcode ? (
                <div className="mt-space-4 rounded-radius-lg border border-border-subtle bg-surface-subtle/40 p-space-4">
                    <h3 className="text-text-sm font-semibold text-text-primary">Pagamento via Pix</h3>
                    <PixQrCode
                        className="mt-space-3"
                        value={invoice.pix_brcode}
                        fileName={`pix-mensalidade-${invoice.competence}.png`}
                        amountLabel={formatCurrency(invoice.amount_cents)}
                        holderName={invoice.pix_holder_name}
                        downloadLabel="Baixar QR Code em PNG"
                    />
                    <div className="mt-space-3">
                        <div className="text-text-xs uppercase tracking-wide text-text-secondary">Pix Copia e Cola</div>
                        <div className="mt-space-1 break-all rounded-radius-md border border-border-subtle bg-surface-card p-space-3 text-text-xs text-text-primary">
                            {invoice.pix_brcode}
                        </div>
                    </div>
                    <p className="mt-space-2 text-text-xs text-text-muted">
                        QR Code gerado a partir do mesmo BR Code (EMV/CRC16) exibido acima.
                    </p>
                </div>
            ) : null}

            <div className="mt-space-4">
                <h3 className="text-text-sm font-semibold text-text-primary">Histórico de pagamentos</h3>
                {payments.length === 0 ? (
                    <p className="mt-space-2 text-text-sm text-text-secondary">
                        Nenhum pagamento registrado para esta mensalidade.
                    </p>
                ) : (
                    <div className="mt-space-2 overflow-x-auto">
                        <table className="w-full min-w-[560px] border-collapse text-left text-text-sm">
                            <thead className="bg-surface-subtle text-text-xs uppercase tracking-wide text-text-secondary">
                                <tr>
                                    <th className="px-space-3 py-space-2 font-semibold">Confirmado em</th>
                                    <th className="px-space-3 py-space-2 font-semibold">Crédito</th>
                                    <th className="px-space-3 py-space-2 font-semibold">Valor</th>
                                    <th className="px-space-3 py-space-2 font-semibold">Situação</th>
                                    <th className="px-space-3 py-space-2 font-semibold">Observação</th>
                                </tr>
                            </thead>
                            <tbody>
                                {payments.map((payment) => (
                                    <tr key={payment.id} className="border-t border-border-subtle">
                                        <td className="px-space-3 py-space-2 text-text-secondary">
                                            {formatDateTime(payment.confirmed_at)}
                                        </td>
                                        <td className="px-space-3 py-space-2 text-text-secondary">
                                            {formatDateOnly(payment.credit_date)}
                                        </td>
                                        <td className="px-space-3 py-space-2 text-text-secondary">
                                            {formatCurrency(payment.amount_cents)}
                                        </td>
                                        <td className="px-space-3 py-space-2 text-text-secondary">
                                            {payment.status === "reversed" ? "Estornado" : "Confirmado"}
                                        </td>
                                        <td className="px-space-3 py-space-2 text-text-muted">
                                            {payment.notes || payment.pix_txid || "—"}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {invoice.confirmable ? (
                <div className="mt-space-5 rounded-radius-lg border border-border-subtle bg-surface-subtle/40 p-space-4">
                    <h3 className="text-text-sm font-semibold text-text-primary">Confirmar recebimento</h3>
                    <p className="mt-space-1 text-text-xs text-text-muted">
                        Confirme somente após verificar o crédito real na conta. Comprovante enviado pelo associado não é
                        prova suficiente.
                    </p>

                    <div className="mt-space-3 grid grid-cols-1 gap-space-3 md:grid-cols-2">
                        <div>
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="confirm-credit-date">
                                Data do recebimento
                            </label>
                            <input
                                id="confirm-credit-date"
                                type="date"
                                value={creditDate}
                                max={todayLocal()}
                                onChange={(event) => setCreditDate(event.target.value)}
                                className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            />
                        </div>
                        <div>
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="confirm-payer">
                                Pagador (opcional)
                            </label>
                            <input
                                id="confirm-payer"
                                type="text"
                                value={payerName}
                                onChange={(event) => setPayerName(event.target.value)}
                                className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            />
                        </div>
                        <div>
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="confirm-txid">
                                Referência Pix (opcional)
                            </label>
                            <input
                                id="confirm-txid"
                                type="text"
                                value={pixTxid}
                                onChange={(event) => setPixTxid(event.target.value)}
                                className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            />
                        </div>
                        <div>
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="confirm-notes">
                                Observação (opcional)
                            </label>
                            <input
                                id="confirm-notes"
                                type="text"
                                value={notes}
                                onChange={(event) => setNotes(event.target.value)}
                                className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            />
                        </div>
                    </div>

                    {error ? <div className="mt-space-3 text-text-sm text-status-error">{error}</div> : null}

                    <Button className="mt-space-4" onClick={() => void submit()} disabled={confirming}>
                        {confirming ? <Loader2 className="mr-space-2 h-4 w-4 animate-spin" /> : null}
                        Confirmar pagamento
                    </Button>
                </div>
            ) : (
                <p className="mt-space-4 text-text-sm text-text-secondary">
                    Esta mensalidade não está em situação que permita confirmação de recebimento.
                </p>
            )}
        </Card>
    );
}

function PixSettingsCard() {
    const [settings, setSettings] = useState<BillingAdminSettings | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const [form, setForm] = useState<BillingPixConfigPayload>({
        pix_key_type: "cnpj",
        pix_key: "",
        pix_holder_name: "",
        pix_holder_city: "",
        instructions: "",
    });

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const data = await fetchBillingSettings();
                if (cancelled) return;
                setSettings(data);
                if (data) {
                    setForm({
                        pix_key_type: data.pix_key_type,
                        pix_key: data.pix_key,
                        pix_holder_name: data.pix_holder_name,
                        pix_holder_city: data.pix_holder_city,
                        instructions: data.instructions || "",
                    });
                }
            } catch {
                if (!cancelled) setError("Não foi possível carregar a configuração Pix.");
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const save = async () => {
        setSaving(true);
        setNotice(null);
        setError(null);
        try {
            const saved = await updateBillingSettings({
                ...form,
                instructions: form.instructions || null,
            });
            setSettings(saved);
            setNotice("Configuração Pix atualizada.");
        } catch (err) {
            setError(getErrorMessage(err, "Não foi possível salvar a configuração Pix."));
        } finally {
            setSaving(false);
        }
    };

    const previewBrCode = useMemo(() => {
        if (!form.pix_key || !form.pix_holder_name || !form.pix_holder_city) return null;
        return buildPreviewBrCode(form.pix_key, form.pix_holder_name, form.pix_holder_city);
    }, [form.pix_key, form.pix_holder_name, form.pix_holder_city]);

    return (
        <Card className="border-border-subtle p-space-6">
            <div className="flex items-center gap-space-2">
                <Wallet className="h-5 w-5 text-action-primary" />
                <h2 className="text-text-lg font-bold text-text-primary">Recebimento via Pix</h2>
            </div>
            <p className="mt-space-1 text-text-sm text-text-secondary">
                Dados usados para o pagamento das mensalidades. Somente o administrador pode alterar. O associado vê as
                informações em modo de leitura.
            </p>

            {loading ? (
                <div className="flex justify-center py-space-6">
                    <Loader2 className="h-6 w-6 animate-spin text-action-primary" />
                </div>
            ) : (
                <>
                    <div className="mt-space-4 grid grid-cols-1 gap-space-3 md:grid-cols-2">
                        <div>
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="pix-key-type">
                                Tipo de chave
                            </label>
                            <select
                                id="pix-key-type"
                                value={form.pix_key_type}
                                onChange={(event) => setForm((prev) => ({ ...prev, pix_key_type: event.target.value }))}
                                className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            >
                                {PIX_KEY_TYPES.map((type) => (
                                    <option key={type} value={type}>
                                        {PIX_KEY_TYPE_LABELS[type]}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="pix-key">
                                Chave Pix
                            </label>
                            <input
                                id="pix-key"
                                type="text"
                                value={form.pix_key}
                                onChange={(event) => setForm((prev) => ({ ...prev, pix_key: event.target.value }))}
                                className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            />
                        </div>
                        <div>
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="pix-holder">
                                Nome do recebedor
                            </label>
                            <input
                                id="pix-holder"
                                type="text"
                                value={form.pix_holder_name}
                                onChange={(event) => setForm((prev) => ({ ...prev, pix_holder_name: event.target.value }))}
                                className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            />
                        </div>
                        <div>
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="pix-city">
                                Cidade do recebedor
                            </label>
                            <input
                                id="pix-city"
                                type="text"
                                value={form.pix_holder_city}
                                onChange={(event) => setForm((prev) => ({ ...prev, pix_holder_city: event.target.value }))}
                                className="mt-space-2 h-10 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            />
                        </div>
                        <div className="md:col-span-2">
                            <label className="block text-text-sm font-medium text-text-primary" htmlFor="pix-instructions">
                                Instruções complementares (opcional)
                            </label>
                            <textarea
                                id="pix-instructions"
                                rows={2}
                                value={form.instructions || ""}
                                onChange={(event) => setForm((prev) => ({ ...prev, instructions: event.target.value }))}
                                className="mt-space-2 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 py-space-2 text-text-sm text-text-primary outline-none focus:border-border-focus"
                            />
                        </div>
                    </div>

                    {settings ? (
                        <p className="mt-space-3 text-text-xs text-text-muted">
                            Última atualização: {formatDateTime(settings.updated_at)}
                        </p>
                    ) : (
                        <p className="mt-space-3 text-text-xs text-text-muted">
                            Nenhuma configuração registrada ainda. Ao salvar, a configuração é criada.
                        </p>
                    )}

                    {notice ? <div className="mt-space-3 text-text-sm text-status-success">{notice}</div> : null}
                    {error ? <div className="mt-space-3 text-text-sm text-status-error">{error}</div> : null}

                    <Button className="mt-space-4" onClick={() => void save()} disabled={saving}>
                        {saving ? <Loader2 className="mr-space-2 h-4 w-4 animate-spin" /> : null}
                        Salvar configuração
                    </Button>

                    {previewBrCode ? (
                        <div className="mt-space-5 rounded-radius-lg border border-border-subtle bg-surface-subtle/40 p-space-4">
                            <div className="text-text-xs font-semibold uppercase tracking-wide text-text-secondary">
                                Pix Copia e Cola (BR Code) — exemplo com R$ 20,00
                            </div>
                            <div className="mt-space-2 break-all rounded-radius-md border border-border-subtle bg-surface-card p-space-3 text-text-xs text-text-primary">
                                {previewBrCode}
                            </div>
                            <p className="mt-space-2 text-text-xs text-text-muted">
                                Cadeia BR Code válida (EMV/CRC16). A imagem abaixo codifica exatamente este código.
                            </p>
                            <PixQrCode
                                className="mt-space-3"
                                value={previewBrCode}
                                fileName="pix-mensalidade-exemplo.png"
                                amountLabel="R$ 20,00"
                                holderName={form.pix_holder_name}
                                downloadLabel="Baixar QR Code em PNG"
                            />
                        </div>
                    ) : null}
                </>
            )}
        </Card>
    );
}

/**
 * Prévia local do BR Code (mesma estrutura EMV/CRC16 do servidor) apenas para
 * conferência do administrador. O valor exibido pelo associado vem do servidor.
 */
function buildPreviewBrCode(pixKey: string, holderName: string, holderCity: string): string | null {
    const sanitize = (value: string, max: number) =>
        value
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^A-Za-z0-9 ]/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, max)
            .toUpperCase();

    const name = sanitize(holderName, 25);
    const city = sanitize(holderCity, 15);
    if (!pixKey.trim() || !name || !city) return null;

    const emv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;
    let payload = emv("00", "01");
    payload += emv("26", emv("00", "br.gov.bcb.pix") + emv("01", pixKey.trim()));
    payload += emv("52", "0000");
    payload += emv("53", "986");
    payload += emv("54", "20.00");
    payload += emv("58", "BR");
    payload += emv("59", name);
    payload += emv("60", city);
    payload += emv("62", emv("05", "***"));
    payload += "6304";

    let crc = 0xffff;
    for (let index = 0; index < payload.length; index += 1) {
        crc ^= payload.charCodeAt(index) << 8;
        for (let bit = 0; bit < 8; bit += 1) {
            crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
        }
    }
    return payload + crc.toString(16).toUpperCase().padStart(4, "0");
}
