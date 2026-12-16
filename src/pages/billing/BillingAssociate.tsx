import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardCopy, Clock, Loader2, LogOut, ShieldAlert, Wallet } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { PixQrCode } from "../../components/billing/PixQrCode";
import { appLogo } from "../../config/branding";
import {
    BILLING_INVOICE_STATUS_LABELS,
    billingLogout,
    fetchBillingSummary,
    getBillingErrorStatus,
    requestBillingAccess,
    type BillingInvoice,
    type BillingInvoiceStatus,
    type BillingSummary,
} from "../../services/billing";

/**
 * Página financeira do associado (acesso privado por sessão em cookie).
 *
 * Somente consulta: não permite alterar valores, competências, vencimentos ou
 * situações. A confirmação de pagamento é exclusiva do administrador.
 */

const STATUS_TONE: Record<BillingInvoiceStatus, string> = {
    open: "bg-status-warning/10 text-status-warning border-status-warning/30",
    paid: "bg-status-success/10 text-status-success border-status-success/30",
    overdue: "bg-status-error/10 text-status-error border-status-error/30",
    exempt: "bg-surface-subtle text-text-secondary border-border-subtle",
    canceled: "bg-surface-subtle text-text-muted border-border-subtle",
};

const PIX_KEY_TYPE_LABELS: Record<string, string> = {
    cpf: "CPF",
    cnpj: "CNPJ",
    email: "E-mail",
    phone: "Telefone",
    random: "Chave aleatória",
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

function formatDateOnly(value: string | null): string | null {
    if (!value) return null;
    const [year, month, day] = value.slice(0, 10).split("-");
    if (!year || !month || !day) return value;
    return `${day}/${month}/${year}`;
}

function formatDateTime(value: string | null): string | null {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleString("pt-BR", { timeZone: "America/Fortaleza", dateStyle: "short", timeStyle: "short" });
}

/** Extrai o token a partir de um link colado ou de um token cru. */
function extractTokenFromInput(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) return "";
    try {
        const url = new URL(trimmed);
        const parts = url.pathname.split("/").filter(Boolean);
        return parts.length ? parts[parts.length - 1] : "";
    } catch {
        // Não é URL: trata como token (ou último segmento de um caminho).
    }
    const parts = trimmed.split("/").filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "";
}

export function BillingAssociate() {
    const [loading, setLoading] = useState(true);
    const [summary, setSummary] = useState<BillingSummary | null>(null);
    const [needsAccess, setNeedsAccess] = useState(false);
    const [fatalError, setFatalError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setFatalError(null);
        try {
            const data = await fetchBillingSummary();
            setSummary(data);
            setNeedsAccess(false);
        } catch (err) {
            const status = getBillingErrorStatus(err);
            if (status === 401 || status === 403 || status === 404) {
                setSummary(null);
                setNeedsAccess(true);
            } else {
                setFatalError("Não foi possível carregar os dados financeiros. Tente novamente mais tarde.");
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const handleLogout = useCallback(async () => {
        try {
            await billingLogout();
        } catch {
            // Mesmo que a chamada falhe, o cookie é descartado no servidor na próxima tentativa.
        }
        setSummary(null);
        setNeedsAccess(true);
    }, []);

    if (loading) {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center gap-space-4 bg-surface-page">
                <Loader2 className="h-8 w-8 animate-spin text-action-primary" />
                <div className="text-text-sm text-text-secondary">Carregando informações financeiras...</div>
            </div>
        );
    }

    if (needsAccess) {
        return <AccessGate onUnlocked={load} />;
    }

    if (fatalError || !summary) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-surface-page p-space-4">
                <Card className="max-w-md border-status-error/40 bg-status-error/5 p-space-6 text-center">
                    <div className="flex justify-center">
                        <ShieldAlert className="h-8 w-8 text-status-error" />
                    </div>
                    <div className="mt-space-3 text-text-lg font-bold text-text-primary">Financeiro indisponível</div>
                    <div className="mt-space-2 text-text-sm text-text-secondary">
                        {fatalError || "Não foi possível carregar os dados financeiros."}
                    </div>
                </Card>
            </div>
        );
    }

    return <FinancialView summary={summary} onLogout={handleLogout} />;
}

function AccessGate({ onUnlocked }: { onUnlocked: () => Promise<void> }) {
    const [value, setValue] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async () => {
        const token = extractTokenFromInput(value);
        if (!token) {
            setError("Informe o link recebido do administrador.");
            return;
        }
        setSubmitting(true);
        setError(null);
        try {
            await requestBillingAccess(token);
            await onUnlocked();
        } catch (err) {
            const status = getBillingErrorStatus(err);
            setError(
                status === 429
                    ? "Muitas tentativas. Aguarde alguns minutos e tente novamente."
                    : status === 404
                        ? "Link inválido, expirado ou revogado."
                        : "Não foi possível validar o link. Tente novamente mais tarde."
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="flex min-h-screen items-center justify-center bg-surface-page p-space-4">
            <Card className="w-full max-w-md border-border-subtle p-space-6">
                <div className="flex items-center gap-space-3">
                    <img src={appLogo} alt="Tem Aki no Bairro" className="h-9 w-auto object-contain" />
                    <div className="text-text-xs font-semibold uppercase tracking-wide text-action-primary">
                        Acesso financeiro
                    </div>
                </div>

                <h1 className="mt-space-4 text-text-xl font-bold text-text-primary">Área financeira do associado</h1>
                <p className="mt-space-2 text-text-sm text-text-secondary">
                    Cole abaixo o link privado que você recebeu do administrador para consultar suas mensalidades.
                </p>

                <label className="mt-space-4 block text-text-sm font-medium text-text-primary" htmlFor="billing-link">
                    Link de acesso
                </label>
                <input
                    id="billing-link"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    placeholder="https://.../financeiro/xxxxxxxx"
                    className="mt-space-2 w-full rounded-radius-md border border-border-default bg-surface-card px-space-3 py-space-2 text-text-sm text-text-primary outline-none focus:border-border-focus"
                />

                {error ? <div className="mt-space-2 text-text-sm text-status-error">{error}</div> : null}

                <Button className="mt-space-4 w-full" onClick={submit} disabled={submitting}>
                    {submitting ? <Loader2 className="mr-space-2 h-4 w-4 animate-spin" /> : null}
                    Acessar
                </Button>

                <p className="mt-space-4 text-text-xs text-text-muted">
                    O acesso é pessoal e vinculado à sua empresa. Não compartilhe este link.
                </p>
            </Card>
        </div>
    );
}

function FinancialView({ summary, onLogout }: { summary: BillingSummary; onLogout: () => void }) {
    const { business, settings, invoices } = summary;

    // Somente cobranças vigentes: mensalidades canceladas (por exemplo,
    // substituídas pelo reprocessamento administrativo) permanecem no histórico,
    // mas nunca são apresentadas como a cobrança ativa do associado.
    const liveInvoices = useMemo(() => invoices.filter((invoice) => invoice.status !== "canceled"), [invoices]);

    const currentInvoice = liveInvoices.length ? liveInvoices[0] : null;
    const hasOverdue = liveInvoices.some((invoice) => invoice.status === "overdue");
    const overallStatus: BillingInvoiceStatus | null = hasOverdue
        ? "overdue"
        : currentInvoice
            ? currentInvoice.status
            : null;
    const overallLabel = overallStatus ? BILLING_INVOICE_STATUS_LABELS[overallStatus] : "Sem cobranças registradas";

    const lastConfirmed = useMemo(
        () => liveInvoices.find((invoice) => invoice.payment_confirmed_at) || null,
        [liveInvoices]
    );

    const amount = settings?.amount_cents ?? currentInvoice?.amount_cents ?? 2000;

    return (
        <div className="min-h-screen bg-surface-page pb-space-16">
            <header className="border-b border-border-subtle bg-surface-card">
                <div className="mx-auto flex max-w-4xl items-center justify-between gap-space-4 p-space-4 md:p-space-6">
                    <img src={appLogo} alt="Tem Aki no Bairro" className="h-10 w-auto object-contain" />
                    <Button variant="secondary" size="sm" onClick={onLogout}>
                        <LogOut className="mr-space-2 h-4 w-4" />
                        Sair
                    </Button>
                </div>
            </header>

            <main className="mx-auto max-w-4xl space-y-space-6 p-space-4 md:p-space-6">
                <Card className="border-border-subtle p-space-6">
                    <div className="flex flex-col gap-space-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-space-4">
                            {business.logo_url ? (
                                <img
                                    src={business.logo_url}
                                    alt={business.name}
                                    className="h-16 w-16 rounded-radius-lg object-cover"
                                />
                            ) : (
                                <div className="flex h-16 w-16 items-center justify-center rounded-radius-lg bg-surface-subtle">
                                    <Wallet className="h-7 w-7 text-action-primary" />
                                </div>
                            )}
                            <div className="min-w-0">
                                <div className="text-text-xs font-semibold uppercase tracking-wide text-action-primary">
                                    Mensalidade do associado
                                </div>
                                <h1 className="text-text-2xl font-bold text-text-primary">{business.name}</h1>
                            </div>
                        </div>
                        <div
                            className={`inline-flex items-center gap-space-2 self-start rounded-radius-full border px-space-3 py-space-1 text-text-sm font-semibold ${
                                overallStatus ? STATUS_TONE[overallStatus] : STATUS_TONE.canceled
                            }`}
                        >
                            {overallStatus === "paid" ? <CheckCircle2 className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                            {overallLabel}
                        </div>
                    </div>
                </Card>

                <div className="grid grid-cols-1 gap-space-4 sm:grid-cols-3">
                    <SummaryTile label="Valor mensal" value={formatCurrency(amount)} />
                    <SummaryTile
                        label="Competência atual"
                        value={currentInvoice ? competenceLabel(currentInvoice.competence) : "—"}
                    />
                    <SummaryTile
                        label="Vencimento"
                        value={currentInvoice ? formatDateOnly(currentInvoice.due_date) || "—" : "—"}
                    />
                </div>

                {lastConfirmed ? (
                    <Card className="border-status-success/30 bg-status-success/5 p-space-4">
                        <div className="flex items-center gap-space-3">
                            <CheckCircle2 className="h-5 w-5 text-status-success" />
                            <div className="text-text-sm text-text-primary">
                                Último pagamento confirmado em{" "}
                                <span className="font-semibold">{formatDateTime(lastConfirmed.payment_confirmed_at)}</span>{" "}
                                (competência {competenceLabel(lastConfirmed.competence)}).
                            </div>
                        </div>
                    </Card>
                ) : null}

                <Card className="border-border-subtle p-space-6">
                    <h2 className="text-text-lg font-bold text-text-primary">Pagamento via Pix</h2>
                    {settings?.payment?.pix_key ? (
                        <div className="mt-space-4 space-y-space-3">
                            <div className="flex flex-wrap items-center justify-between gap-space-2">
                                <div className="text-text-sm text-text-secondary">
                                    Tipo de chave:{" "}
                                    <span className="font-medium text-text-primary">
                                        {PIX_KEY_TYPE_LABELS[settings.payment.pix_key_type || ""] ||
                                            settings.payment.pix_key_type ||
                                            "—"}
                                    </span>
                                </div>
                            </div>
                            <PixRow label="Chave Pix" value={settings.payment.pix_key} copyable />
                            {settings.payment.pix_holder_name ? (
                                <PixRow label="Favorecido" value={settings.payment.pix_holder_name} />
                            ) : null}
                            {settings.payment.pix_holder_city ? (
                                <PixRow label="Cidade" value={settings.payment.pix_holder_city} />
                            ) : null}
                            {settings.payment.instructions ? (
                                <p className="text-text-sm text-text-secondary">{settings.payment.instructions}</p>
                            ) : null}
                            {currentInvoice?.pix_brcode ? (
                                <>
                                    <PixQrCode
                                        value={currentInvoice.pix_brcode}
                                        fileName={`pix-mensalidade-${currentInvoice.competence}.png`}
                                        amountLabel={formatCurrency(currentInvoice.amount_cents)}
                                        holderName={settings.payment.pix_holder_name}
                                        downloadLabel="Baixar QR Code em PNG"
                                    />
                                    <PixRow
                                        label="Pix Copia e Cola (BR Code)"
                                        value={currentInvoice.pix_brcode}
                                        copyable
                                    />
                                    <p className="text-text-xs text-text-muted">
                                        A imagem acima codifica exatamente este BR Code (padrão EMV com CRC16) para o
                                        valor desta mensalidade.
                                    </p>
                                </>
                            ) : null}
                            <p className="text-text-xs text-text-muted">
                                Após o pagamento, a confirmação é feita manualmente pelo administrador. A situação desta
                                página só é atualizada depois da conferência do crédito.
                            </p>
                        </div>
                    ) : (
                        <p className="mt-space-3 text-text-sm text-text-secondary">
                            Os dados para pagamento (Pix) ainda não foram cadastrados. Eles serão disponibilizados pelo
                            administrador do Tem Aki no Bairro.
                        </p>
                    )}
                </Card>

                <Card className="border-border-subtle p-space-6">
                    <h2 className="text-text-lg font-bold text-text-primary">Histórico de mensalidades</h2>
                    {invoices.length === 0 ? (
                        <p className="mt-space-3 text-text-sm text-text-secondary">
                            Nenhuma mensalidade registrada até o momento.
                        </p>
                    ) : (
                        <div className="mt-space-4 overflow-hidden rounded-radius-lg border border-border-subtle">
                            <table className="w-full border-collapse text-left text-text-sm">
                                <thead className="bg-surface-subtle text-text-xs uppercase tracking-wide text-text-secondary">
                                    <tr>
                                        <th className="px-space-3 py-space-2 font-semibold">Competência</th>
                                        <th className="px-space-3 py-space-2 font-semibold">Valor</th>
                                        <th className="hidden px-space-3 py-space-2 font-semibold sm:table-cell">Vencimento</th>
                                        <th className="px-space-3 py-space-2 font-semibold">Situação</th>
                                        <th className="hidden px-space-3 py-space-2 font-semibold md:table-cell">
                                            Pago em
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {invoices.map((invoice) => (
                                        <InvoiceRow key={invoice.id} invoice={invoice} />
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>

                <p className="text-text-xs text-text-muted">
                    Esta página é apenas de consulta. Valores, competências, vencimentos e situações são definidos e
                    confirmados exclusivamente pelo administrador do Tem Aki no Bairro.
                </p>
            </main>
        </div>
    );
}

function InvoiceRow({ invoice }: { invoice: BillingInvoice }) {
    return (
        <tr className="border-t border-border-subtle">
            <td className="px-space-3 py-space-2 font-medium text-text-primary">{competenceLabel(invoice.competence)}</td>
            <td className="px-space-3 py-space-2 text-text-secondary">{formatCurrency(invoice.amount_cents)}</td>
            <td className="hidden px-space-3 py-space-2 text-text-secondary sm:table-cell">
                {formatDateOnly(invoice.due_date) || "—"}
            </td>
            <td className="px-space-3 py-space-2">
                <span
                    className={`inline-flex rounded-radius-full border px-space-2 py-1 text-text-xs font-semibold ${
                        STATUS_TONE[invoice.status]
                    }`}
                >
                    {BILLING_INVOICE_STATUS_LABELS[invoice.status]}
                </span>
            </td>
            <td className="hidden px-space-3 py-space-2 text-text-secondary md:table-cell">
                {formatDateTime(invoice.payment_confirmed_at) || "—"}
            </td>
        </tr>
    );
}

function SummaryTile({ label, value }: { label: string; value: string }) {
    return (
        <Card className="border-border-subtle p-space-4">
            <div className="text-text-xs font-semibold uppercase tracking-wide text-text-secondary">{label}</div>
            <div className="mt-space-1 text-text-xl font-bold text-text-primary">{value}</div>
        </Card>
    );
}

function PixRow({ label, value, copyable }: { label: string; value: string; copyable?: boolean }) {
    const [copied, setCopied] = useState(false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopied(false);
        }
    };

    return (
        <div className="flex items-center justify-between gap-space-3 rounded-radius-lg border border-border-subtle bg-surface-subtle/40 p-space-3">
            <div className="min-w-0">
                <div className="text-text-xs uppercase tracking-wide text-text-secondary">{label}</div>
                <div className="break-all text-text-sm font-medium text-text-primary">{value}</div>
            </div>
            {copyable ? (
                <Button variant="secondary" size="sm" onClick={copy}>
                    <ClipboardCopy className="mr-space-1 h-4 w-4" />
                    {copied ? "Copiado" : "Copiar"}
                </Button>
            ) : null}
        </div>
    );
}
