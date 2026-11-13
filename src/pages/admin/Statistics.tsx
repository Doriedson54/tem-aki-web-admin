import { useCallback, useEffect, useMemo, useState } from "react";
import {
    ArrowLeft,
    BarChart3,
    Copy,
    Check,
    Eye,
    FileDown,
    Link2,
    Loader2,
    MessageCircle,
    RefreshCw,
    Search,
    Share2,
    Star,
    Trash2,
    Users,
    X,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Card } from "../../components/ui/Card";
import logo from "../../assets/logo-transparent.png";
import {
    createReportShare,
    fetchStatisticsBusinesses,
    fetchStatisticsBusinessReport,
    fetchStatisticsOverview,
    listReportShares,
    revokeReportShare,
    type PeriodQuery,
    type ReportShareCreated,
    type ReportShareRecord,
    type ShareMetricKey,
    type StatisticsBusinessReportResponse,
    type StatisticsBusinessRow,
    type StatisticsBusinessesResponse,
    type StatisticsComparison,
    type StatisticsOverviewResponse,
    type StatisticsPeriodPreset,
} from "../../services/statistics";
import {
    ComparisonIndicator,
    LimitedDataNotice,
    MetricCard,
    RankBars,
    RatingDistributionChart,
    SHARE_METRIC_LABELS,
    SourceBars,
    TrendChart,
    formatAverage,
    formatDateTime,
    formatDate,
    formatNumber,
} from "../../components/statistics/StatisticsUI";

const PERIOD_PRESETS: { value: StatisticsPeriodPreset; label: string }[] = [
    { value: "today", label: "Hoje" },
    { value: "yesterday", label: "Ontem" },
    { value: "last7", label: "Últimos 7 dias" },
    { value: "last30", label: "Últimos 30 dias" },
    { value: "this_week", label: "Esta semana" },
    { value: "last_week", label: "Semana anterior" },
    { value: "this_month", label: "Este mês" },
    { value: "last_month", label: "Mês anterior" },
    { value: "last3m", label: "Últimos 3 meses" },
    { value: "last6m", label: "Últimos 6 meses" },
    { value: "last12m", label: "Últimos 12 meses" },
    { value: "all", label: "Todo o período" },
    { value: "custom", label: "Personalizado" },
];

const SHARE_METRIC_OPTIONS = Object.keys(SHARE_METRIC_LABELS) as ShareMetricKey[];

type SortKey = "views" | "whatsapp" | "reviews" | "rating" | "name";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
    { value: "views", label: "Mais visualizados" },
    { value: "whatsapp", label: "Mais cliques no WhatsApp" },
    { value: "reviews", label: "Maior quantidade de avaliações" },
    { value: "rating", label: "Melhor média de avaliação" },
    { value: "name", label: "Nome (A–Z)" },
];

const PAGE_SIZE = 10;

function compareRows(a: StatisticsBusinessRow, b: StatisticsBusinessRow, key: SortKey): number {
    switch (key) {
        case "views":
            return b.views - a.views;
        case "whatsapp":
            return b.whatsapp - a.whatsapp;
        case "reviews":
            return b.reviews - a.reviews;
        case "rating":
            return (b.averageRating ?? -1) - (a.averageRating ?? -1);
        case "name":
            return a.name.localeCompare(b.name, "pt-BR");
    }
}

export function Statistics() {
    const [query, setQuery] = useState<PeriodQuery>({ preset: "last30" });

    const [overview, setOverview] = useState<StatisticsOverviewResponse | null>(null);
    const [businesses, setBusinesses] = useState<StatisticsBusinessesResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [search, setSearch] = useState("");
    const [sortKey, setSortKey] = useState<SortKey>("views");
    const [page, setPage] = useState(1);

    const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(null);
    const [shareOpen, setShareOpen] = useState(false);

    const loadOverview = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [overviewData, businessesData] = await Promise.all([
                fetchStatisticsOverview(query),
                fetchStatisticsBusinesses(query),
            ]);
            setOverview(overviewData);
            setBusinesses(businessesData);
        } catch (err) {
            const message =
                (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
                "Não foi possível carregar as estatísticas. Tente novamente.";
            setError(message);
        } finally {
            setLoading(false);
        }
    }, [query]);

    useEffect(() => {
        void loadOverview();
    }, [loadOverview]);

    useEffect(() => {
        setPage(1);
    }, [search, sortKey, query]);

    const sortedFiltered = useMemo(() => {
        const rows = businesses?.businesses || [];
        const term = search.trim().toLowerCase();
        const filtered = term ? rows.filter((row) => row.name.toLowerCase().includes(term)) : rows;
        return [...filtered].sort((a, b) => compareRows(a, b, sortKey));
    }, [businesses, search, sortKey]);

    const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pageRows = sortedFiltered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    if (selectedBusinessId) {
        return (
            <>
                <BusinessReportPanel
                    businessId={selectedBusinessId}
                    query={query}
                    onQueryChange={setQuery}
                    onBack={() => setSelectedBusinessId(null)}
                    onShare={() => setShareOpen(true)}
                />
                {shareOpen ? (
                    <ShareDialog
                        businessId={selectedBusinessId}
                        initialQuery={query}
                        onClose={() => setShareOpen(false)}
                    />
                ) : null}
            </>
        );
    }

    return (
        <div className="space-y-space-6">
            <div className="flex flex-wrap items-end justify-between gap-space-4">
                <div>
                    <h1 className="text-text-3xl font-bold text-text-primary">Estatísticas e Relatórios</h1>
                    <div className="text-text-sm text-text-secondary mt-space-1">
                        Acompanhe o desempenho dos estabelecimentos cadastrados
                    </div>
                </div>
                <div className="flex items-center gap-space-2 print:hidden">
                    <Button variant="secondary" size="md" onClick={() => void loadOverview()} disabled={loading}>
                        <RefreshCw className={`h-4 w-4 mr-space-2 ${loading ? "animate-spin" : ""}`} />
                        Atualizar
                    </Button>
                </div>
            </div>

            <Card className="border-border-subtle p-space-4 print:hidden">
                <PeriodControls query={query} onChange={setQuery} />
            </Card>

            {loading ? (
                <div className="flex items-center justify-center py-space-12 text-action-primary">
                    <Loader2 className="h-8 w-8 animate-spin" />
                </div>
            ) : error ? (
                <Card className="border-status-error/40 bg-status-error/5 p-space-6 text-text-secondary">
                    <div className="font-semibold text-status-error">Erro ao carregar</div>
                    <div className="mt-space-2 text-text-sm">{error}</div>
                    <Button variant="secondary" size="sm" className="mt-space-4" onClick={() => void loadOverview()}>
                        Tentar novamente
                    </Button>
                </Card>
            ) : overview ? (
                <OverviewPanel
                    overview={overview}
                    rows={pageRows}
                    totalRows={sortedFiltered.length}
                    search={search}
                    onSearchChange={setSearch}
                    sortKey={sortKey}
                    onSortChange={setSortKey}
                    page={currentPage}
                    totalPages={totalPages}
                    onPageChange={setPage}
                    onSelectBusiness={setSelectedBusinessId}
                />
            ) : null}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Filtros de período
// ---------------------------------------------------------------------------

function PeriodControls({ query, onChange }: { query: PeriodQuery; onChange: (query: PeriodQuery) => void }) {
    return (
        <div className="flex flex-wrap items-end gap-space-4">
            <div className="min-w-[200px]">
                <label className="mb-space-1 block text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                    Período
                </label>
                <select
                    className="h-11 w-full rounded-radius-lg border border-border-default/60 bg-surface-card px-3 text-text-base text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus/30"
                    value={query.preset}
                    onChange={(event) => {
                        const preset = event.target.value as StatisticsPeriodPreset;
                        onChange(preset === "custom" ? { preset, from: query.from, to: query.to } : { preset });
                    }}
                >
                    {PERIOD_PRESETS.map((preset) => (
                        <option key={preset.value} value={preset.value}>
                            {preset.label}
                        </option>
                    ))}
                </select>
            </div>

            {query.preset === "custom" ? (
                <>
                    <div>
                        <label className="mb-space-1 block text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                            Data inicial
                        </label>
                        <Input
                            type="date"
                            value={query.from || ""}
                            max={query.to || undefined}
                            onChange={(event) => onChange({ ...query, from: event.target.value })}
                        />
                    </div>
                    <div>
                        <label className="mb-space-1 block text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                            Data final
                        </label>
                        <Input
                            type="date"
                            value={query.to || ""}
                            min={query.from || undefined}
                            onChange={(event) => onChange({ ...query, to: event.target.value })}
                        />
                    </div>
                </>
            ) : null}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Visão geral
// ---------------------------------------------------------------------------

function OverviewPanel({
    overview,
    rows,
    totalRows,
    search,
    onSearchChange,
    sortKey,
    onSortChange,
    page,
    totalPages,
    onPageChange,
    onSelectBusiness,
}: {
    overview: StatisticsOverviewResponse;
    rows: StatisticsBusinessRow[];
    totalRows: number;
    search: string;
    onSearchChange: (value: string) => void;
    sortKey: SortKey;
    onSortChange: (value: SortKey) => void;
    page: number;
    totalPages: number;
    onPageChange: (page: number) => void;
    onSelectBusiness: (id: string) => void;
}) {
    const { periodMetrics: metrics, periodReviews, accumulated, comparison } = overview;

    return (
        <div className="space-y-space-6">
            {overview.limited ? <LimitedDataNotice /> : null}

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-space-4">
                <MetricCard
                    icon={Eye}
                    tone="primary"
                    label="Visualizações"
                    value={formatNumber(metrics.views)}
                    comparison={comparison?.views}
                />
                <MetricCard
                    icon={Users}
                    tone="strong"
                    label="Visitantes únicos"
                    value={formatNumber(metrics.uniqueVisitors)}
                    comparison={comparison?.uniqueVisitors}
                    hint="Estimado a partir da coleta de visitantes"
                />
                <MetricCard
                    icon={MessageCircle}
                    tone="success"
                    label="Cliques no WhatsApp"
                    value={formatNumber(metrics.whatsapp)}
                    comparison={comparison?.whatsapp}
                />
                <MetricCard
                    icon={BarChart3}
                    tone="warning"
                    label="Avaliações (período)"
                    value={formatNumber(periodReviews.count)}
                    comparison={comparison?.approvedReviews}
                    hint={`Total acumulado: ${formatNumber(accumulated.reviews.count)}`}
                />
                <MetricCard
                    icon={Star}
                    tone="primary"
                    label="Média das avaliações"
                    value={formatAverage(periodReviews.average ?? accumulated.reviews.average)}
                    hint={`Média geral: ${formatAverage(accumulated.reviews.average)}`}
                />
            </div>

            <div className="text-text-sm text-text-secondary">
                Período: <span className="font-semibold text-text-primary">{overview.period.label}</span>
                {" · "}
                Estabelecimentos com visualizações: <span className="font-semibold text-text-primary">{formatNumber(overview.businessesWithViews)}</span> de{" "}
                {formatNumber(overview.totalBusinesses)}
                {" · "}
                Atualizado em {formatDateTime(overview.generatedAt)}
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-space-6">
                <Card className="border-border-subtle p-space-4 xl:col-span-2 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Evolução das visualizações</h2>
                    <div className="mt-space-4">
                        <TrendChart
                            points={overview.timeline.map((point) => ({ label: point.label, value: point.views }))}
                            color="#A85A1C"
                            ariaLabel="Evolução das visualizações"
                        />
                    </div>
                </Card>

                <Card className="border-border-subtle p-space-4 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Distribuição das notas (histórico)</h2>
                    <div className="mt-space-4">
                        <RatingDistributionChart distribution={accumulated.ratingDistribution} emptyLabel="Nenhuma avaliação aprovada no histórico." />
                    </div>
                </Card>

                <Card className="border-border-subtle p-space-4 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Evolução dos cliques no WhatsApp</h2>
                    <div className="mt-space-4">
                        <TrendChart
                            points={overview.timeline.map((point) => ({ label: point.label, value: point.whatsapp }))}
                            color="#2E7D32"
                            ariaLabel="Evolução dos cliques no WhatsApp"
                        />
                    </div>
                </Card>

                <Card className="border-border-subtle p-space-4 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Evolução das avaliações</h2>
                    <div className="mt-space-4">
                        <TrendChart
                            points={overview.timeline.map((point) => ({ label: point.label, value: point.reviews }))}
                            color="#ED6C02"
                            ariaLabel="Evolução das avaliações"
                        />
                    </div>
                </Card>

                <Card className="border-border-subtle p-space-4 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Origem dos acessos</h2>
                    <div className="mt-space-4">
                        <SourceBars sources={overview.sources} />
                    </div>
                </Card>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-space-6">
                <Card className="border-border-subtle p-space-4 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Estabelecimentos mais visualizados</h2>
                    <div className="mt-space-4">
                        <RankBars items={overview.topViewed} />
                    </div>
                </Card>
                <Card className="border-border-subtle p-space-4 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Estabelecimentos com mais cliques no WhatsApp</h2>
                    <div className="mt-space-4">
                        <RankBars items={overview.topWhatsapp} color="#2E7D32" />
                    </div>
                </Card>
            </div>

            <Card className="border-border-subtle p-space-4 print-avoid-break">
                <div className="flex flex-wrap items-center justify-between gap-space-3">
                    <div>
                        <h2 className="text-text-lg font-bold text-text-primary">Ranking de estabelecimentos</h2>
                        <div className="mt-space-1 text-text-xs text-text-muted">
                            Visualizações, únicos e WhatsApp referem-se ao período selecionado. Avaliações e média são
                            acumuladas (histórico).
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-space-3">
                        <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                            <Input
                                className="w-56 pl-9"
                                placeholder="Buscar por nome"
                                value={search}
                                onChange={(event) => onSearchChange(event.target.value)}
                            />
                        </div>
                        <select
                            className="h-11 rounded-radius-lg border border-border-default/60 bg-surface-card px-3 text-text-base text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus/30"
                            value={sortKey}
                            onChange={(event) => onSortChange(event.target.value as SortKey)}
                        >
                            {SORT_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                    {option.label}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="mt-space-4 overflow-x-auto">
                    <table className="w-full min-w-[720px] text-sm">
                        <thead>
                            <tr className="text-left text-text-muted">
                                <th className="py-2 pr-4">Estabelecimento</th>
                                <th className="py-2 pr-4">Categoria</th>
                                <th className="py-2 pr-4 text-right">Visualizações (período)</th>
                                <th className="py-2 pr-4 text-right">Únicos (período)</th>
                                <th className="py-2 pr-4 text-right">WhatsApp (período)</th>
                                <th className="py-2 pr-4 text-right">Avaliações (histórico)</th>
                                <th className="py-2 pr-4 text-right">Média (histórico)</th>
                                <th className="py-2 pr-4 text-right">Ação</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={row.id} className="border-t border-border-subtle">
                                    <td className="py-3 pr-4 font-semibold text-text-primary">{row.name}</td>
                                    <td className="py-3 pr-4 text-text-secondary">{row.category || "—"}</td>
                                    <td className="py-3 pr-4 text-right text-text-secondary">{formatNumber(row.views)}</td>
                                    <td className="py-3 pr-4 text-right text-text-secondary">{formatNumber(row.uniqueVisitors)}</td>
                                    <td className="py-3 pr-4 text-right text-text-secondary">{formatNumber(row.whatsapp)}</td>
                                    <td className="py-3 pr-4 text-right text-text-secondary">{formatNumber(row.reviews)}</td>
                                    <td className="py-3 pr-4 text-right text-text-secondary">{formatAverage(row.averageRating)}</td>
                                    <td className="py-3 pr-4 text-right">
                                        <Button variant="secondary" size="sm" onClick={() => onSelectBusiness(row.id)}>
                                            Ver relatório
                                        </Button>
                                    </td>
                                </tr>
                            ))}
                            {rows.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="py-6 text-center text-text-secondary">
                                        Nenhum estabelecimento encontrado.
                                    </td>
                                </tr>
                            ) : null}
                        </tbody>
                    </table>
                </div>

                <div className="mt-space-4 flex items-center justify-between gap-space-4">
                    <div className="text-text-xs text-text-muted">
                        {totalRows} estabelecimento(s) · página {page} de {totalPages}
                    </div>
                    <div className="flex items-center gap-space-2">
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={page <= 1}
                            onClick={() => onPageChange(page - 1)}
                        >
                            Anterior
                        </Button>
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={page >= totalPages}
                            onClick={() => onPageChange(page + 1)}
                        >
                            Próxima
                        </Button>
                    </div>
                </div>
            </Card>
        </div>
    );
}

// ---------------------------------------------------------------------------
// Relatório individual
// ---------------------------------------------------------------------------

function BusinessReportPanel({
    businessId,
    query,
    onQueryChange,
    onBack,
    onShare,
}: {
    businessId: string;
    query: PeriodQuery;
    onQueryChange: (query: PeriodQuery) => void;
    onBack: () => void;
    onShare: () => void;
}) {
    const [report, setReport] = useState<StatisticsBusinessReportResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const loadReport = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await fetchStatisticsBusinessReport(businessId, query);
            setReport(data);
        } catch (err) {
            const message =
                (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
                "Não foi possível carregar o relatório do estabelecimento.";
            setError(message);
        } finally {
            setLoading(false);
        }
    }, [businessId, query]);

    useEffect(() => {
        void loadReport();
    }, [loadReport]);

    if (loading) {
        return (
            <div className="flex items-center justify-center py-space-12 text-action-primary">
                <Loader2 className="h-8 w-8 animate-spin" />
            </div>
        );
    }

    if (error || !report) {
        return (
            <Card className="border-status-error/40 bg-status-error/5 p-space-6 text-text-secondary">
                <div className="font-semibold text-status-error">Erro ao carregar</div>
                <div className="mt-space-2 text-text-sm">{error}</div>
                <Button variant="secondary" size="sm" className="mt-space-4" onClick={onBack}>
                    <ArrowLeft className="h-4 w-4 mr-space-2" />
                    Voltar
                </Button>
            </Card>
        );
    }

    const { business, periodMetrics, accumulatedMetrics, comparison } = report;

    return (
        <div className="space-y-space-6">
            {report.limited ? <LimitedDataNotice /> : null}

            <div className="flex flex-wrap items-center justify-between gap-space-3 print:hidden">
                <Button variant="secondary" size="md" onClick={onBack}>
                    <ArrowLeft className="h-4 w-4 mr-space-2" />
                    Voltar à listagem
                </Button>
                <div className="flex items-center gap-space-2">
                    <Button variant="secondary" size="md" onClick={onShare}>
                        <Share2 className="h-4 w-4 mr-space-2" />
                        Compartilhar
                    </Button>
                    <Button variant="primary" size="md" onClick={() => window.print()}>
                        <FileDown className="h-4 w-4 mr-space-2" />
                        Gerar PDF
                    </Button>
                </div>
            </div>

            <Card className="border-border-subtle p-space-6 print-avoid-break">
                <div className="flex items-center gap-space-4">
                    {business.logo_url ? (
                        <img
                            src={business.logo_url}
                            alt={business.name}
                            className="h-16 w-16 rounded-radius-lg object-cover"
                        />
                    ) : (
                        <img src={logo} alt="Tem Aki no Bairro" className="h-16 w-auto object-contain" />
                    )}
                    <div className="min-w-0">
                        <div className="text-text-xs font-semibold uppercase tracking-wide text-action-primary">
                            Relatório de Desempenho
                        </div>
                        <h1 className="text-text-2xl font-bold text-text-primary">{business.name}</h1>
                        <div className="text-text-sm text-text-secondary">
                            {(business.category || "Sem categoria") + " · " + (business.status || "")}
                        </div>
                    </div>
                </div>
                <div className="mt-space-4 flex flex-wrap items-center justify-between gap-space-2 border-t border-border-subtle pt-space-3 text-text-sm text-text-secondary">
                    <div>
                        Período: <span className="font-semibold text-text-primary">{report.period.label}</span>
                    </div>
                    <div>Gerado em {formatDateTime(report.generatedAt)}</div>
                </div>
            </Card>

            <Card className="border-border-subtle p-space-4 print:hidden">
                <PeriodControls query={query} onChange={onQueryChange} />
            </Card>

            <div>
                <h2 className="mb-space-3 text-text-sm font-semibold uppercase tracking-wide text-text-muted">
                    Indicadores do período
                </h2>
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-space-4">
                    <MetricCard
                        icon={Eye}
                        tone="primary"
                        label="Visualizações"
                        value={formatNumber(periodMetrics.views)}
                        comparison={comparison?.views}
                    />
                    <MetricCard
                        icon={Users}
                        tone="strong"
                        label="Visitantes únicos"
                        value={formatNumber(periodMetrics.uniqueVisitors)}
                        comparison={comparison?.uniqueVisitors}
                    />
                    <MetricCard
                        icon={MessageCircle}
                        tone="success"
                        label="Cliques no WhatsApp"
                        value={formatNumber(periodMetrics.whatsapp)}
                        comparison={comparison?.whatsapp}
                    />
                    <MetricCard
                        icon={BarChart3}
                        tone="warning"
                        label="Avaliações aprovadas"
                        value={formatNumber(periodMetrics.reviews.count)}
                        comparison={comparison?.approvedReviews}
                    />
                    <MetricCard
                        icon={Star}
                        tone="primary"
                        label="Média das avaliações"
                        value={formatAverage(periodMetrics.reviews.average)}
                    />
                </div>
            </div>

            <div>
                <h2 className="mb-space-3 text-text-sm font-semibold uppercase tracking-wide text-text-muted">
                    Indicadores acumulados
                </h2>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-space-4">
                    <MetricCard
                        icon={Eye}
                        tone="primary"
                        label="Visualizações totais"
                        value={formatNumber(accumulatedMetrics.views)}
                    />
                    <MetricCard
                        icon={MessageCircle}
                        tone="success"
                        label="Cliques no WhatsApp"
                        value={formatNumber(accumulatedMetrics.whatsapp)}
                    />
                    <MetricCard
                        icon={BarChart3}
                        tone="warning"
                        label="Avaliações aprovadas"
                        value={formatNumber(accumulatedMetrics.reviews.count)}
                    />
                    <MetricCard
                        icon={Star}
                        tone="primary"
                        label="Média das avaliações"
                        value={formatAverage(accumulatedMetrics.reviews.average)}
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-space-6">
                <Card className="border-border-subtle p-space-4 xl:col-span-2 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Evolução dos eventos</h2>
                    <div className="mt-space-4">
                        <TrendChart
                            points={report.timeline.map((point) => ({ label: point.label, value: point.views }))}
                            color="#A85A1C"
                            ariaLabel="Evolução das visualizações"
                        />
                    </div>
                    <div className="mt-space-4 grid grid-cols-1 md:grid-cols-2 gap-space-4">
                        <div>
                            <div className="mb-space-2 text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                                Cliques no WhatsApp
                            </div>
                            <TrendChart
                                points={report.timeline.map((point) => ({ label: point.label, value: point.whatsapp }))}
                                color="#2E7D32"
                                ariaLabel="Evolução dos cliques no WhatsApp"
                            />
                        </div>
                        <div>
                            <div className="mb-space-2 text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                                Avaliações
                            </div>
                            <TrendChart
                                points={report.timeline.map((point) => ({ label: point.label, value: point.reviews }))}
                                color="#ED6C02"
                                ariaLabel="Evolução das avaliações"
                            />
                        </div>
                    </div>
                </Card>

                <Card className="border-border-subtle p-space-4 print-avoid-break">
                    <h2 className="text-text-lg font-bold text-text-primary">Distribuição das avaliações (histórico)</h2>
                    <div className="mt-space-4">
                        <RatingDistributionChart distribution={report.ratingDistribution} emptyLabel="Sem avaliações aprovadas no histórico." />
                    </div>
                    <div className="mt-space-6">
                        <div className="mb-space-2 text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                            Origem dos acessos
                        </div>
                        <SourceBars sources={report.sources} />
                    </div>
                </Card>
            </div>

            <Card className="border-border-subtle p-space-4 print-avoid-break">
                <h2 className="text-text-lg font-bold text-text-primary">Comparativos com o período anterior</h2>
                <div className="mt-space-4 grid grid-cols-1 md:grid-cols-2 gap-space-4">
                    <ComparisonRow label="Visualizações" comparison={comparison?.views} />
                    <ComparisonRow label="Visitantes únicos" comparison={comparison?.uniqueVisitors} />
                    <ComparisonRow label="Cliques no WhatsApp" comparison={comparison?.whatsapp} />
                    <ComparisonRow label="Avaliações aprovadas" comparison={comparison?.approvedReviews} />
                </div>
                <div className="mt-space-4 text-text-xs text-text-muted">
                    Os indicadores de desempenho refletem a utilização da plataforma e não representam garantia de vendas, clientes ou resultados comerciais.
                </div>
            </Card>

            <div className="text-text-xs text-text-muted">
                Relatório gerado em {formatDateTime(report.generatedAt)} · Período de {formatDate(report.period.from)} a{" "}
                {formatDate(report.period.to)}
            </div>
        </div>
    );
}

function ComparisonRow({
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
                <div className="text-text-xs text-text-muted">Sem dados anteriores para comparação</div>
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Compartilhamento
// ---------------------------------------------------------------------------

type DraftState = {
    preset: StatisticsPeriodPreset;
    from: string;
    to: string;
    metrics: ShareMetricKey[];
    expiresInDays: string;
};

export function ShareDialog({
    businessId,
    initialQuery,
    onClose,
}: {
    businessId: string;
    initialQuery: PeriodQuery;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<DraftState>({
        preset: initialQuery.preset,
        from: initialQuery.from || "",
        to: initialQuery.to || "",
        metrics: [...SHARE_METRIC_OPTIONS],
        expiresInDays: "",
    });
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [created, setCreated] = useState<ReportShareCreated | null>(null);
    const [shares, setShares] = useState<ReportShareRecord[]>([]);
    // Timestamp de referencia capturado FORA do render (na carga dos dados).
    // Evita chamar Date.now() durante a renderizacao (funcao impura).
    const [now, setNow] = useState(0);
    const [copied, setCopied] = useState<string | null>(null);

    const loadShares = useCallback(async () => {
        try {
            const data = await listReportShares(businessId);
            setShares(data);
        } catch {
            setShares([]);
        } finally {
            setNow(Date.now());
        }
    }, [businessId]);

    useEffect(() => {
        void loadShares();
    }, [loadShares]);

    const shareUrl = created ? `${window.location.origin}${created.path}` : "";

    const copy = async (value: string, key: string) => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(key);
            window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 2000);
        } catch {
            setError("Não foi possível copiar o link. Selecione e copie manualmente.");
        }
    };

    const handleCreate = async () => {
        setCreating(true);
        setError(null);
        try {
            const payload = {
                business_id: businessId,
                preset: draft.preset,
                from: draft.preset === "custom" ? draft.from : undefined,
                to: draft.preset === "custom" ? draft.to : undefined,
                selected_metrics: draft.metrics,
                expires_in_days: draft.expiresInDays ? Number.parseInt(draft.expiresInDays, 10) : null,
            };
            const result = await createReportShare(payload);
            setCreated(result);
            await loadShares();
        } catch (err) {
            const message =
                (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
                "Não foi possível gerar o link. Verifique os dados e tente novamente.";
            setError(message);
        } finally {
            setCreating(false);
        }
    };

    const handleRevoke = async (id: string) => {
        try {
            await revokeReportShare(id);
            await loadShares();
        } catch {
            setError("Não foi possível revogar o link.");
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 print:hidden">
            <div className="my-space-8 w-full max-w-2xl rounded-radius-xl border border-border-default bg-surface-card p-space-6 shadow-lg">
                <div className="flex items-start justify-between gap-space-4">
                    <div>
                        <h2 className="text-text-xl font-bold text-text-primary">Compartilhar relatório</h2>
                        <div className="text-text-sm text-text-secondary">
                            Gere um link seguro com os indicadores que o comerciante poderá visualizar.
                        </div>
                    </div>
                    <button onClick={onClose} className="text-text-muted hover:text-text-primary" aria-label="Fechar">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="mt-space-4 space-y-space-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-space-3">
                        <div>
                            <label className="mb-space-1 block text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                                Período
                            </label>
                            <select
                                className="h-11 w-full rounded-radius-lg border border-border-default/60 bg-surface-card px-3 text-text-base text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus/30"
                                value={draft.preset}
                                onChange={(event) =>
                                    setDraft((current) => ({ ...current, preset: event.target.value as StatisticsPeriodPreset }))
                                }
                            >
                                {PERIOD_PRESETS.map((preset) => (
                                    <option key={preset.value} value={preset.value}>
                                        {preset.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="mb-space-1 block text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                                Data inicial
                            </label>
                            <Input
                                type="date"
                                disabled={draft.preset !== "custom"}
                                value={draft.from}
                                onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))}
                            />
                        </div>
                        <div>
                            <label className="mb-space-1 block text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                                Data final
                            </label>
                            <Input
                                type="date"
                                disabled={draft.preset !== "custom"}
                                value={draft.to}
                                onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))}
                            />
                        </div>
                    </div>

                    <div>
                        <label className="mb-space-2 block text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                            Indicadores exibidos
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-2">
                            {SHARE_METRIC_OPTIONS.map((metric) => (
                                <label key={metric} className="flex items-center gap-space-2 text-text-sm text-text-secondary">
                                    <input
                                        type="checkbox"
                                        className="h-4 w-4 rounded border-border-default text-action-primary focus:ring-border-focus"
                                        checked={draft.metrics.includes(metric)}
                                        onChange={(event) =>
                                            setDraft((current) => ({
                                                ...current,
                                                metrics: event.target.checked
                                                    ? [...current.metrics, metric]
                                                    : current.metrics.filter((item) => item !== metric),
                                            }))
                                        }
                                    />
                                    {SHARE_METRIC_LABELS[metric]}
                                </label>
                            ))}
                        </div>
                    </div>

                    <div className="max-w-[220px]">
                        <label className="mb-space-1 block text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                            Validade (dias, vazio = sem expiração)
                        </label>
                        <Input
                            type="number"
                            min={1}
                            max={365}
                            placeholder="Ex.: 30"
                            value={draft.expiresInDays}
                            onChange={(event) => setDraft((current) => ({ ...current, expiresInDays: event.target.value }))}
                        />
                    </div>

                    {error ? (
                        <div className="rounded-radius-lg border border-status-error/40 bg-status-error/5 p-space-3 text-text-sm text-status-error">
                            {error}
                        </div>
                    ) : null}

                    <div className="flex items-center justify-end gap-space-2">
                        <Button variant="secondary" size="md" onClick={onClose}>
                            Fechar
                        </Button>
                        <Button
                            variant="primary"
                            size="md"
                            disabled={creating || draft.metrics.length === 0}
                            onClick={() => void handleCreate()}
                        >
                            {creating ? <Loader2 className="h-4 w-4 mr-space-2 animate-spin" /> : <Link2 className="h-4 w-4 mr-space-2" />}
                            Gerar link
                        </Button>
                    </div>

                    {created ? (
                        <div className="rounded-radius-lg border border-status-success/40 bg-status-success/5 p-space-3">
                            <div className="text-text-sm font-semibold text-status-success">Link gerado com sucesso</div>
                            <div className="mt-space-2 break-all text-text-xs text-text-secondary">{shareUrl}</div>
                            <div className="mt-space-3 flex flex-wrap gap-space-2">
                                <Button variant="secondary" size="sm" onClick={() => void copy(shareUrl, "new")}>
                                    {copied === "new" ? <Check className="h-4 w-4 mr-space-2" /> : <Copy className="h-4 w-4 mr-space-2" />}
                                    Copiar link
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() =>
                                        window.open(
                                            `https://wa.me/?text=${encodeURIComponent(
                                                `Olá! Confira o relatório de desempenho do seu estabelecimento no Tem Aki no Bairro. ${shareUrl}`
                                            )}`,
                                            "_blank",
                                            "noopener,noreferrer"
                                        )
                                    }
                                >
                                    <MessageCircle className="h-4 w-4 mr-space-2" />
                                    Compartilhar no WhatsApp
                                </Button>
                                <Button variant="secondary" size="sm" onClick={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}>
                                    Abrir prévia
                                </Button>
                            </div>
                        </div>
                    ) : null}

                    <div>
                        <div className="mb-space-2 text-text-xs font-semibold uppercase tracking-wide text-text-muted">
                            Links gerados
                        </div>
                        <div className="space-y-space-2">
                            {shares.map((share) => {
                                const revoked = Boolean(share.revoked_at);
                                const expired = Boolean(share.expires_at) && new Date(share.expires_at as string).getTime() < now;
                                const status = revoked ? "Revogado" : expired ? "Expirado" : "Ativo";
                                return (
                                    <div
                                        key={share.id}
                                        className="flex flex-wrap items-center justify-between gap-space-3 rounded-radius-lg border border-border-subtle p-space-3"
                                    >
                                        <div className="min-w-0">
                                            <div className="text-text-sm text-text-primary">
                                                {formatDate(share.period_start)} a {formatDate(share.period_end)}
                                            </div>
                                            <div className="text-text-xs text-text-muted">
                                                Criado em {formatDateTime(share.created_at)}
                                                {share.expires_at ? ` · Expira em ${formatDateTime(share.expires_at)}` : " · Sem expiração"}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-space-3">
                                            <span
                                                className={`rounded-radius-full px-2 py-1 text-text-xs font-semibold ${status === "Ativo"
                                                    ? "bg-status-success/10 text-status-success"
                                                    : "bg-text-muted/10 text-text-muted"
                                                    }`}
                                            >
                                                {status}
                                            </span>
                                            {!revoked ? (
                                                <Button variant="ghost" size="sm" onClick={() => void handleRevoke(share.id)}>
                                                    <Trash2 className="h-4 w-4 mr-space-2" />
                                                    Revogar
                                                </Button>
                                            ) : null}
                                        </div>
                                    </div>
                                );
                            })}
                            {shares.length === 0 ? (
                                <div className="text-text-sm text-text-muted">Nenhum link gerado para este estabelecimento.</div>
                            ) : null}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
