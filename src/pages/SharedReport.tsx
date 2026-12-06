import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { BarChart3, Eye, FileDown, Loader2, MessageCircle, Star, Users } from "lucide-react";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { appLogo } from "../config/branding";
import { fetchSharedReport, type SharedReportResponse, type StatisticsComparison } from "../services/statistics";
import {
    ComparisonIndicator,
    LimitedDataNotice,
    MetricCard,
    RatingDistributionChart,
    TrendChart,
    formatAverage,
    formatDateTime,
    formatNumber,
} from "../components/statistics/StatisticsUI";

/**
 * Página pública de visualização de relatório compartilhado.
 *
 * - Não exibe o menu administrativo nem exige login.
 * - O token é validado exclusivamente no backend.
 * - Exibe apenas os indicadores autorizados pelo administrador.
 */
export function SharedReport() {
    const { token = "" } = useParams<{ token: string }>();
    const [data, setData] = useState<SharedReportResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);
        (async () => {
            try {
                const result = await fetchSharedReport(token);
                if (!cancelled) setData(result);
            } catch (err) {
                if (cancelled) return;
                const response = (err as { response?: { status?: number; data?: { message?: string } } })?.response;
                const status = response?.status;
                const message =
                    response?.data?.message ||
                    (status === 404
                        ? "Link inválido ou expirado."
                        : status === 410
                            ? "Este link não está mais disponível."
                            : "Não foi possível carregar o relatório. Tente novamente mais tarde.");
                setError(message);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [token]);

    if (loading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-surface-page text-action-primary">
                <Loader2 className="h-8 w-8 animate-spin" />
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-surface-page p-space-6">
                <Card className="max-w-md border-status-error/40 bg-status-error/5 p-space-6 text-center">
                    <div className="text-text-lg font-bold text-text-primary">Relatório indisponível</div>
                    <div className="mt-space-2 text-text-sm text-text-secondary">
                        {error || "Link inválido ou expirado."}
                    </div>
                    <div className="mt-space-4 text-text-xs text-text-muted">
                        Solicite um novo link ao administrador do Tem Aki no Bairro.
                    </div>
                </Card>
            </div>
        );
    }

    const { business, period, metrics, reviews, timeline, comparison } = data;

    return (
        <div className="min-h-screen bg-surface-page">
            <header className="border-b border-border-subtle bg-surface-card">
                <div className="mx-auto flex max-w-4xl items-center justify-between gap-space-4 p-space-4 md:p-space-6">
                    <div className="flex items-center gap-space-3">
                        <img src={appLogo} alt="Tem Aki no Bairro" className="h-10 w-auto object-contain" />
                    </div>
                    <Button variant="secondary" size="md" className="print:hidden" onClick={() => window.print()}>
                        <FileDown className="h-4 w-4 mr-space-2" />
                        Imprimir / Salvar PDF
                    </Button>
                </div>
            </header>

            <main className="mx-auto max-w-4xl space-y-space-6 p-space-4 md:p-space-6">
                {data.limited ? <LimitedDataNotice /> : null}

                <Card className="border-border-subtle p-space-6 print-avoid-break">
                    <div className="flex items-center gap-space-4">
                        {business.logo_url ? (
                            <img
                                src={business.logo_url}
                                alt={business.name}
                                className="h-16 w-16 rounded-radius-lg object-cover"
                            />
                        ) : (
                            <img src={appLogo} alt="Tem Aki no Bairro" className="h-16 w-auto object-contain" />
                        )}
                        <div className="min-w-0">
                            <div className="text-text-xs font-semibold uppercase tracking-wide text-action-primary">
                                Relatório de Desempenho
                            </div>
                            <h1 className="text-text-2xl font-bold text-text-primary">{business.name}</h1>
                            <div className="text-text-sm text-text-secondary">{business.category || "Sem categoria"}</div>
                        </div>
                    </div>
                    <div className="mt-space-4 flex flex-wrap items-center justify-between gap-space-2 border-t border-border-subtle pt-space-3 text-text-sm text-text-secondary">
                        <div>
                            Período: <span className="font-semibold text-text-primary">{period.label}</span>
                        </div>
                        <div>Atualizado em {formatDateTime(data.generatedAt)}</div>
                    </div>
                </Card>

                <div className="grid grid-cols-2 lg:grid-cols-3 gap-space-4">
                    {typeof metrics.views === "number" ? (
                        <MetricCard
                            icon={Eye}
                            tone="primary"
                            label="Visualizações"
                            value={formatNumber(metrics.views)}
                            comparison={comparison?.views}
                        />
                    ) : null}
                    {typeof metrics.uniqueVisitors === "number" ? (
                        <MetricCard
                            icon={Users}
                            tone="strong"
                            label="Visitantes únicos"
                            value={formatNumber(metrics.uniqueVisitors)}
                            comparison={comparison?.uniqueVisitors}
                        />
                    ) : null}
                    {typeof metrics.whatsapp === "number" ? (
                        <MetricCard
                            icon={MessageCircle}
                            tone="success"
                            label="Cliques no WhatsApp"
                            value={formatNumber(metrics.whatsapp)}
                            comparison={comparison?.whatsapp}
                        />
                    ) : null}
                    {typeof reviews.count === "number" ? (
                        <MetricCard
                            icon={BarChart3}
                            tone="warning"
                            label="Avaliações aprovadas"
                            value={formatNumber(reviews.count)}
                            comparison={comparison?.approvedReviews}
                        />
                    ) : null}
                    {typeof reviews.average !== "undefined" ? (
                        <MetricCard icon={Star} tone="primary" label="Média das avaliações" value={formatAverage(reviews.average)} />
                    ) : null}
                </div>

                {comparison ? (
                    <Card className="border-border-subtle p-space-4 print-avoid-break">
                        <h2 className="text-text-lg font-bold text-text-primary">Comparativos com o período anterior</h2>
                        <div className="mt-space-4 grid grid-cols-1 md:grid-cols-2 gap-space-3">
                            <ComparisonLine label="Visualizações" comparison={comparison.views} />
                            <ComparisonLine label="Visitantes únicos" comparison={comparison.uniqueVisitors} />
                            <ComparisonLine label="Cliques no WhatsApp" comparison={comparison.whatsapp} />
                            <ComparisonLine label="Avaliações aprovadas" comparison={comparison.approvedReviews} />
                        </div>
                    </Card>
                ) : null}

                {timeline && timeline.length > 0 ? (
                    <Card className="border-border-subtle p-space-4 print-avoid-break">
                        <h2 className="text-text-lg font-bold text-text-primary">Evolução das visualizações</h2>
                        <div className="mt-space-4">
                            <TrendChart
                                points={timeline.map((point) => ({ label: point.label, value: point.views }))}
                                color="#A85A1C"
                                ariaLabel="Evolução das visualizações"
                            />
                        </div>
                    </Card>
                ) : null}

                {reviews.distribution ? (
                    <Card className="border-border-subtle p-space-4 print-avoid-break">
                        <h2 className="text-text-lg font-bold text-text-primary">Distribuição das avaliações (histórico)</h2>
                        <div className="mt-space-4">
                            <RatingDistributionChart distribution={reviews.distribution} emptyLabel="Sem avaliações aprovadas no histórico." />
                        </div>
                    </Card>
                ) : null}

                <div className="text-text-xs text-text-muted">
                    Os indicadores apresentados refletem o desempenho do estabelecimento na plataforma Tem Aki no Bairro e
                    não representam garantia de vendas, clientes ou resultados comerciais.
                </div>
            </main>
        </div>
    );
}

function ComparisonLine({
    label,
    comparison,
}: {
    label: string;
    comparison: StatisticsComparison | null | undefined;
}) {
    return (
        <div className="flex items-center justify-between gap-space-4 rounded-radius-lg border border-border-subtle bg-surface-subtle/40 p-space-3 print-avoid-break">
            <div className="text-text-sm font-medium text-text-primary">{label}</div>
            {comparison ? (
                <ComparisonIndicator comparison={comparison} />
            ) : (
                <div className="text-text-xs text-text-muted">Sem dados.</div>
            )}
        </div>
    );
}
