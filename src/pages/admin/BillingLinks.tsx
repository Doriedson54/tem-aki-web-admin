import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Link2, Loader2, MessageCircle, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import api from "../../services/api";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import type { ApiResponse, Business } from "../../types";
import {
    createBillingLink,
    listBillingLinks,
    revokeBillingLink,
    type BillingLinkCreated,
    type BillingLinkRecord,
} from "../../services/billing";

/**
 * Painel administrativo de links financeiros.
 *
 * O token é exibido apenas no momento da criação (o banco guarda somente o hash).
 * Para obter um novo link de uma empresa, gere outro: o anterior é revogado
 * automaticamente (e suas sessões são invalidadas no servidor).
 */
export function BillingLinks() {
    const [businesses, setBusinesses] = useState<Business[]>([]);
    const [links, setLinks] = useState<BillingLinkRecord[]>([]);
    const [selectedBusinessId, setSelectedBusinessId] = useState("");
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [creating, setCreating] = useState(false);
    const [revokingId, setRevokingId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [createdLink, setCreatedLink] = useState<BillingLinkCreated | null>(null);

    const businessNameById = useMemo(() => {
        const map = new Map<string, string>();
        for (const business of businesses) map.set(business.id, business.name);
        return map;
    }, [businesses]);

    const loadLinks = useCallback(async (businessId?: string) => {
        const data = await listBillingLinks(businessId || undefined);
        setLinks(data);
    }, []);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError(null);
            try {
                const [businessesResponse, linksData] = await Promise.all([
                    api.get<ApiResponse<Business[]>>("/businesses?limit=200"),
                    listBillingLinks(),
                ]);
                if (cancelled) return;
                setBusinesses(businessesResponse.data.data || []);
                setLinks(linksData);
            } catch {
                if (!cancelled) setError("Não foi possível carregar os dados. Tente novamente.");
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const handleFilterChange = async (businessId: string) => {
        setSelectedBusinessId(businessId);
        setCreatedLink(null);
        setMessage(null);
        setError(null);
        setRefreshing(true);
        try {
            await loadLinks(businessId);
        } catch {
            setError("Não foi possível carregar os links. Tente novamente.");
        } finally {
            setRefreshing(false);
        }
    };

    const handleCreate = async () => {
        if (!selectedBusinessId) {
            setError("Selecione uma empresa para gerar o link.");
            return;
        }
        setCreating(true);
        setError(null);
        setMessage(null);
        try {
            const created = await createBillingLink({ business_id: selectedBusinessId });
            setCreatedLink(created);
            await loadLinks(selectedBusinessId);
            setMessage("Link gerado. Copie ou compartilhe agora — ele não será exibido novamente.");
        } catch (err) {
            const status = (err as { response?: { status?: number } })?.response?.status;
            setError(
                status === 403
                    ? "Você não tem autorização administrativa para esta operação."
                    : status === 404
                        ? "Empresa não encontrada."
                        : "Não foi possível gerar o link. Tente novamente."
            );
        } finally {
            setCreating(false);
        }
    };

    const handleRevoke = async (link: BillingLinkRecord) => {
        const confirmed = window.confirm(
            `Revogar o link de "${businessNameById.get(link.business_id) || "empresa"}"? As sessões ativas serão encerradas.`
        );
        if (!confirmed) return;
        setRevokingId(link.id);
        setError(null);
        setMessage(null);
        try {
            await revokeBillingLink(link.id);
            if (createdLink?.id === link.id) setCreatedLink(null);
            await loadLinks(selectedBusinessId);
            setMessage("Link revogado e sessões invalidadas.");
        } catch {
            setError("Não foi possível revogar o link. Tente novamente.");
        } finally {
            setRevokingId(null);
        }
    };

    const activeCount = useMemo(
        () => links.filter((link) => !link.revoked_at).length,
        [links]
    );

    return (
        <div className="space-y-space-6">
            <div className="flex flex-col gap-space-2">
                <h1 className="text-text-2xl font-bold text-text-primary">Links Financeiros</h1>
                <p className="text-text-sm text-text-secondary">
                    Gere e revogue os acessos privados dos associados. O link só é exibido uma vez, por segurança.
                </p>
            </div>

            <Card className="border-border-subtle p-space-6">
                <div className="grid grid-cols-1 gap-space-3 md:grid-cols-[1fr_auto] md:items-end">
                    <div>
                        <label className="block text-text-sm font-medium text-text-primary" htmlFor="billing-business">
                            Empresa
                        </label>
                        <select
                            id="billing-business"
                            value={selectedBusinessId}
                            onChange={(event) => void handleFilterChange(event.target.value)}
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
                    <Button onClick={handleCreate} disabled={creating || !selectedBusinessId}>
                        {creating ? <Loader2 className="mr-space-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-space-2 h-4 w-4" />}
                        Gerar novo link
                    </Button>
                </div>

                {message ? (
                    <div className="mt-space-3 flex items-center gap-space-2 text-text-sm text-status-success">
                        <ShieldCheck className="h-4 w-4" />
                        {message}
                    </div>
                ) : null}
                {error ? <div className="mt-space-3 text-text-sm text-status-error">{error}</div> : null}

                {createdLink ? <CreatedLinkCard link={createdLink} /> : null}
            </Card>

            <Card className="border-border-subtle p-space-6">
                <div className="flex flex-wrap items-center justify-between gap-space-2">
                    <h2 className="text-text-lg font-bold text-text-primary">Links cadastrados</h2>
                    <span className="text-text-xs text-text-muted">
                        {activeCount} ativo(s) de {links.length}
                        {refreshing ? " • atualizando..." : ""}
                    </span>
                </div>

                {loading ? (
                    <div className="flex justify-center py-space-8">
                        <Loader2 className="h-6 w-6 animate-spin text-action-primary" />
                    </div>
                ) : links.length === 0 ? (
                    <p className="mt-space-3 text-text-sm text-text-secondary">Nenhum link cadastrado.</p>
                ) : (
                    <div className="mt-space-4 overflow-x-auto">
                        <table className="w-full min-w-[640px] border-collapse text-left text-text-sm">
                            <thead className="bg-surface-subtle text-text-xs uppercase tracking-wide text-text-secondary">
                                <tr>
                                    <th className="px-space-3 py-space-2 font-semibold">Empresa</th>
                                    <th className="px-space-3 py-space-2 font-semibold">Criado em</th>
                                    <th className="px-space-3 py-space-2 font-semibold">Situação</th>
                                    <th className="px-space-3 py-space-2 font-semibold">Último acesso</th>
                                    <th className="px-space-3 py-space-2 font-semibold">Ações</th>
                                </tr>
                            </thead>
                            <tbody>
                                {links.map((link) => {
                                    const isActive = !link.revoked_at;
                                    return (
                                        <tr key={link.id} className="border-t border-border-subtle">
                                            <td className="px-space-3 py-space-2 font-medium text-text-primary">
                                                {businessNameById.get(link.business_id) || "—"}
                                                {link.label ? (
                                                    <span className="ml-space-2 text-text-xs text-text-muted">({link.label})</span>
                                                ) : null}
                                            </td>
                                            <td className="px-space-3 py-space-2 text-text-secondary">
                                                {formatDateTime(link.created_at) || "—"}
                                            </td>
                                            <td className="px-space-3 py-space-2">
                                                <span
                                                    className={`inline-flex rounded-radius-full border px-space-2 py-1 text-text-xs font-semibold ${
                                                        isActive
                                                            ? "border-status-success/30 bg-status-success/10 text-status-success"
                                                            : "border-border-subtle bg-surface-subtle text-text-muted"
                                                    }`}
                                                >
                                                    {isActive ? "Ativo" : "Revogado"}
                                                </span>
                                            </td>
                                            <td className="px-space-3 py-space-2 text-text-secondary">
                                                {formatDateTime(link.last_access_at) || "—"}
                                            </td>
                                            <td className="px-space-3 py-space-2">
                                                {isActive ? (
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="text-status-error hover:bg-status-error/10"
                                                        onClick={() => void handleRevoke(link)}
                                                        disabled={revokingId === link.id}
                                                    >
                                                        {revokingId === link.id ? (
                                                            <Loader2 className="mr-space-1 h-4 w-4 animate-spin" />
                                                        ) : (
                                                            <Trash2 className="mr-space-1 h-4 w-4" />
                                                        )}
                                                        Revogar
                                                    </Button>
                                                ) : (
                                                    <span className="text-text-xs text-text-muted">—</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
        </div>
    );
}

function CreatedLinkCard({ link }: { link: BillingLinkCreated }) {
    const fullUrl = useMemo(() => {
        if (typeof window === "undefined") return link.path;
        return `${window.location.origin}${link.path}`;
    }, [link.path]);
    const [copied, setCopied] = useState(false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(fullUrl);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopied(false);
        }
    };

    const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
        `Acesse a área financeira do seu negócio no Tem Aki no Bairro: ${fullUrl}`
    )}`;

    return (
        <div className="mt-space-4 rounded-radius-lg border border-action-primary/30 bg-action-primary/5 p-space-4">
            <div className="flex items-center gap-space-2 text-text-sm font-semibold text-text-primary">
                <Link2 className="h-4 w-4 text-action-primary" />
                Novo link financeiro
            </div>
            <div className="mt-space-2 break-all rounded-radius-md border border-border-subtle bg-surface-card p-space-3 text-text-sm text-text-primary">
                {fullUrl}
            </div>
            <div className="mt-space-3 flex flex-wrap gap-space-2">
                <Button variant="secondary" size="sm" onClick={copy}>
                    <Copy className="mr-space-1 h-4 w-4" />
                    {copied ? "Copiado" : "Copiar link"}
                </Button>
                <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
                    <Button variant="secondary" size="sm">
                        <MessageCircle className="mr-space-1 h-4 w-4" />
                        Compartilhar no WhatsApp
                    </Button>
                </a>
            </div>
            <p className="mt-space-3 text-text-xs text-text-muted">
                Guarde este link agora. Ele não poderá ser recuperado depois — para um novo acesso, gere outro link.
            </p>
        </div>
    );
}

function formatDateTime(value: string | null): string | null {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleString("pt-BR", { timeZone: "America/Fortaleza", dateStyle: "short", timeStyle: "short" });
}
