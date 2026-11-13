import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "../../lib/utils";
import type {
    RatingDistribution,
    ShareMetricKey,
    StatisticsComparison,
    StatisticsSourceItem,
} from "../../services/statistics";

/**
 * Componentes visuais compartilhados pelo painel administrativo e pela página
 * pública de relatório compartilhado.
 *
 * Gráficos em SVG/CSS nativo — o projeto não possui biblioteca de charts e a
 * especificação proíbe instalar dependências grandes.
 */

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

const numberFormatter = new Intl.NumberFormat("pt-BR");

export function formatNumber(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "0";
    return numberFormatter.format(value);
}

export function formatAverage(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "—";
    return value.toFixed(1).replace(".", ",");
}

export function formatDateTime(value: string | null | undefined): string {
    if (!value) return "—";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "—";
    return date.toLocaleString("pt-BR", { timeZone: "America/Fortaleza" });
}

export function formatDate(value: string | null | undefined): string {
    if (!value) return "—";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "—";
    return date.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" });
}

export const SHARE_METRIC_LABELS: Record<ShareMetricKey, string> = {
    views: "Visualizações",
    uniqueVisitors: "Visitantes únicos estimados",
    whatsapp: "Cliques no WhatsApp",
    reviews: "Total de avaliações aprovadas",
    averageRating: "Média das avaliações",
    distribution: "Distribuição das estrelas",
    timeline: "Gráfico de evolução",
    comparison: "Comparativos com o período anterior",
};

// ---------------------------------------------------------------------------
// Indicadores
// ---------------------------------------------------------------------------

type Tone = "primary" | "success" | "warning" | "strong";

const toneClasses: Record<Tone, { bg: string; text: string }> = {
    primary: { bg: "bg-action-primary/10", text: "text-action-primary" },
    success: { bg: "bg-status-success/10", text: "text-status-success" },
    warning: { bg: "bg-status-warning/10", text: "text-status-warning" },
    strong: { bg: "bg-action-strong/10", text: "text-action-strong" },
};

export function MetricCard({
    icon: Icon,
    tone = "primary",
    label,
    value,
    comparison,
    hint,
    className,
}: {
    icon: LucideIcon;
    tone?: Tone;
    label: string;
    value: ReactNode;
    comparison?: StatisticsComparison | null;
    hint?: string;
    className?: string;
}) {
    const classes = toneClasses[tone];
    return (
        <div
            className={cn(
                "rounded-radius-xl border border-border-subtle bg-surface-card p-space-4 shadow-card",
                "print-avoid-break",
                className
            )}
        >
            <div className="flex items-start gap-space-3">
                <div className={cn("h-10 w-10 shrink-0 rounded-radius-lg flex items-center justify-center", classes.bg)}>
                    <Icon className={cn("h-5 w-5", classes.text)} />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="text-text-xs text-text-muted font-semibold uppercase tracking-wide">{label}</div>
                    <div className="text-text-2xl font-bold text-text-primary leading-tight">{value}</div>
                    {comparison ? <ComparisonIndicator comparison={comparison} className="mt-space-2" /> : null}
                    {hint ? <div className="mt-space-1 text-text-xs text-text-muted">{hint}</div> : null}
                </div>
            </div>
        </div>
    );
}

/**
 * Aviso de dados limitados.
 *
 * Exibido quando o volume de eventos/avaliacoes excede o limite de
 * processamento (`STATISTICS_MAX_ROWS`) e os agregados passam a ser parciais.
 * Evita apresentar um resultado truncado como se fosse o total.
 */
export function LimitedDataNotice({ className }: { className?: string }) {
    return (
        <div
            role="alert"
            className={cn(
                "flex items-start gap-space-3 rounded-radius-lg border border-status-warning/40 bg-status-warning/5 p-space-3 text-text-sm text-text-secondary print-avoid-break",
                className
            )}
        >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" />
            <div>
                <span className="font-semibold text-status-warning">Dados parciais: </span>
                o volume de registros no período excede o limite de processamento (50.000). Os totais exibidos
                consideram apenas os registros carregados e podem estar subestimados.
            </div>
        </div>
    );
}

export function ComparisonIndicator({
    comparison,
    className,
    suffix = "",
}: {
    comparison: StatisticsComparison;
    className?: string;
    suffix?: string;
}) {
    if (!comparison.hasComparison || comparison.percentage === null || comparison.absolute === null) {
        return (
            <div className={cn("flex items-center gap-1 text-text-xs text-text-muted", className)}>
                <Minus className="h-3.5 w-3.5" />
                Sem dados anteriores para comparação
            </div>
        );
    }

    const positive = comparison.absolute > 0;
    const neutral = comparison.absolute === 0;
    const Icon = neutral ? Minus : positive ? ArrowUpRight : ArrowDownRight;
    const value = `${comparison.absolute > 0 ? "+" : ""}${formatNumber(comparison.absolute)} (${comparison.percentage > 0 ? "+" : ""}${comparison.percentage.toFixed(1).replace(".", ",")}%)`;

    return (
        <div
            className={cn(
                "flex items-center gap-1 text-text-xs font-semibold",
                neutral ? "text-text-muted" : positive ? "text-status-success" : "text-status-error",
                className
            )}
            title={`Período anterior: ${formatNumber(comparison.previous)}${suffix}`}
        >
            <Icon className="h-3.5 w-3.5" />
            {value}
            {suffix}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Gráficos (SVG nativo)
// ---------------------------------------------------------------------------

export type ChartPoint = { label: string; value: number };

export function TrendChart({
    points,
    color = "#A85A1C",
    ariaLabel,
    emptyLabel = "Sem dados no período.",
}: {
    points: ChartPoint[];
    color?: string;
    ariaLabel: string;
    emptyLabel?: string;
}) {
    const width = 720;
    const height = 220;
    const padLeft = 48;
    const padRight = 16;
    const padTop = 16;
    const padBottom = 34;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    if (points.length === 0) {
        return (
            <div className="flex h-[200px] items-center justify-center rounded-radius-lg border border-dashed border-border-default text-text-sm text-text-muted">
                {emptyLabel}
            </div>
        );
    }

    const max = Math.max(1, ...points.map((point) => point.value));
    const stepX = points.length > 1 ? innerW / (points.length - 1) : 0;
    const coords = points.map((point, index) => ({
        x: padLeft + (points.length > 1 ? stepX * index : innerW / 2),
        y: padTop + innerH - (point.value / max) * innerH,
        ...point,
    }));

    const lastX = coords[coords.length - 1]?.x ?? padLeft;
    const linePath = coords.map((coord) => `${coord.x.toFixed(1)},${coord.y.toFixed(1)}`).join(" ");
    const areaPath = `${padLeft},${(padTop + innerH).toFixed(1)} ${linePath} ${lastX.toFixed(1)},${(padTop + innerH).toFixed(1)}`;
    const labelEvery = Math.max(1, Math.ceil(points.length / 8));
    const gridLines = [0, 0.5, 1];

    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
            {gridLines.map((ratio) => {
                const y = padTop + innerH - ratio * innerH;
                return (
                    <g key={ratio}>
                        <line
                            x1={padLeft}
                            y1={y}
                            x2={width - padRight}
                            y2={y}
                            stroke="var(--border-subtle)"
                            strokeWidth={1}
                        />
                        <text x={padLeft - 8} y={y + 4} textAnchor="end" className="fill-text-muted" fontSize={11}>
                            {formatNumber(Math.round(max * ratio))}
                        </text>
                    </g>
                );
            })}

            <polygon points={areaPath} style={{ fill: color }} opacity={0.12} />

            {coords.length > 1 ? (
                <polyline
                    points={linePath}
                    fill="none"
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    style={{ stroke: color }}
                />
            ) : null}

            {coords.map((coord, index) => (
                <circle key={`${coord.label}-${index}`} cx={coord.x} cy={coord.y} r={2.5} style={{ fill: color }} />
            ))}

            {coords.map((coord, index) =>
                index % labelEvery === 0 ? (
                    <text
                        key={`label-${coord.label}-${index}`}
                        x={coord.x}
                        y={height - 12}
                        textAnchor="middle"
                        className="fill-text-muted"
                        fontSize={11}
                    >
                        {coord.label}
                    </text>
                ) : null
            )}
        </svg>
    );
}

export function RatingDistributionChart({
    distribution,
    emptyLabel = "Nenhuma avaliação aprovada no período.",
}: {
    distribution: RatingDistribution;
    emptyLabel?: string;
}) {
    const total = distribution.reduce((sum, value) => sum + value, 0);

    if (total === 0) {
        return (
            <div className="flex h-[160px] items-center justify-center rounded-radius-lg border border-dashed border-border-default text-text-sm text-text-muted">
                {emptyLabel}
            </div>
        );
    }

    const rows = [5, 4, 3, 2, 1];

    return (
        <div className="space-y-space-3">
            {rows.map((star) => {
                const count = distribution[star - 1] || 0;
                const percentage = total > 0 ? (count / total) * 100 : 0;
                return (
                    <div key={star} className="flex items-center gap-space-3 print-avoid-break">
                        <div className="w-20 shrink-0 text-text-sm text-text-secondary">
                            {star} {star === 1 ? "estrela" : "estrelas"}
                        </div>
                        <div className="h-3 flex-1 overflow-hidden rounded-radius-full bg-surface-subtle">
                            <div
                                className="h-full rounded-radius-full bg-status-warning"
                                style={{ width: `${percentage.toFixed(1)}%` }}
                            />
                        </div>
                        <div className="w-24 shrink-0 text-right text-text-sm text-text-secondary">
                            {percentage.toFixed(0)}% ({formatNumber(count)})
                        </div>
                    </div>
                );
            })}
            <div className="text-text-xs text-text-muted">
                Total de avaliações aprovadas: <span className="font-semibold text-text-secondary">{formatNumber(total)}</span>
            </div>
        </div>
    );
}

export function RankBars({
    items,
    color = "#A85A1C",
    emptyLabel = "Sem dados no período.",
}: {
    items: { id: string; name: string; value: number }[];
    color?: string;
    emptyLabel?: string;
}) {
    if (items.length === 0) {
        return <div className="py-space-6 text-text-sm text-text-muted">{emptyLabel}</div>;
    }

    const max = Math.max(1, ...items.map((item) => item.value));

    return (
        <div className="space-y-space-3">
            {items.map((item) => (
                <div key={item.id} className="print-avoid-break">
                    <div className="flex items-center justify-between gap-space-3">
                        <div className="min-w-0 truncate text-text-sm font-medium text-text-primary">{item.name}</div>
                        <div className="shrink-0 text-text-sm font-semibold text-text-secondary">{formatNumber(item.value)}</div>
                    </div>
                    <div className="mt-space-1 h-2 overflow-hidden rounded-radius-full bg-surface-subtle">
                        <div className="h-full rounded-radius-full" style={{ width: `${(item.value / max) * 100}%`, backgroundColor: color }} />
                    </div>
                </div>
            ))}
        </div>
    );
}

export function SourceBars({ sources, emptyLabel = "Sem dados no período." }: { sources: StatisticsSourceItem[]; emptyLabel?: string }) {
    if (sources.length === 0) {
        return <div className="py-space-6 text-text-sm text-text-muted">{emptyLabel}</div>;
    }

    const max = Math.max(1, ...sources.map((source) => source.count));

    return (
        <div className="space-y-space-3">
            {sources.map((source) => (
                <div key={source.source} className="flex items-center gap-space-3 print-avoid-break">
                    <div className="w-28 shrink-0 truncate text-text-sm text-text-secondary">{source.source}</div>
                    <div className="h-3 flex-1 overflow-hidden rounded-radius-full bg-surface-subtle">
                        <div
                            className="h-full rounded-radius-full bg-action-strong"
                            style={{ width: `${(source.count / max) * 100}%` }}
                        />
                    </div>
                    <div className="w-12 shrink-0 text-right text-text-sm font-semibold text-text-secondary">
                        {formatNumber(source.count)}
                    </div>
                </div>
            ))}
        </div>
    );
}
