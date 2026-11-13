import api from "./api";
import type { ApiResponse } from "../types";

/**
 * Cliente do modulo de Estatisticas e Relatorios.
 *
 * Todas as rotas administrativas sao protegidas no backend
 * (`requireAuth` + `requireRole(['admin'])`). O frontend nunca consulta as
 * tabelas diretamente — apenas este dispatcher.
 */

export type StatisticsPeriodPreset =
    | "today"
    | "yesterday"
    | "last7"
    | "last30"
    | "this_week"
    | "last_week"
    | "this_month"
    | "last_month"
    | "last3m"
    | "last6m"
    | "last12m"
    | "all"
    | "custom";

export type StatisticsGranularity = "day" | "week" | "month";

export type ShareMetricKey =
    | "views"
    | "uniqueVisitors"
    | "whatsapp"
    | "reviews"
    | "averageRating"
    | "distribution"
    | "timeline"
    | "comparison";

export interface StatisticsPeriod {
    preset: string;
    from: string | null;
    to: string | null;
    fromIso: string | null;
    toIso: string | null;
    granularity: StatisticsGranularity;
    label: string;
}

export interface StatisticsEventMetrics {
    views: number;
    whatsapp: number;
    phone: number;
    shares: number;
    favorites: number;
    mapClicks: number;
    uniqueVisitors: number;
}

export type RatingDistribution = [number, number, number, number, number];

export interface StatisticsReviewMetrics {
    count: number;
    average: number | null;
    distribution: RatingDistribution;
}

export interface StatisticsComparison {
    current: number;
    previous: number | null;
    absolute: number | null;
    percentage: number | null;
    hasComparison: boolean;
}

export interface StatisticsComparisonSet {
    views: StatisticsComparison;
    whatsapp: StatisticsComparison;
    uniqueVisitors: StatisticsComparison;
    approvedReviews: StatisticsComparison;
}

export interface StatisticsTimelinePoint {
    key: string;
    label: string;
    views: number;
    whatsapp: number;
    reviews: number;
    visitors: number;
}

export interface StatisticsRankItem {
    id: string;
    name: string;
    value: number;
}

export interface StatisticsSourceItem {
    source: string;
    count: number;
}

export interface StatisticsBusinessLite {
    id: string;
    name: string;
    status: string | null;
    logo_url: string | null;
    category: string | null;
}

export interface StatisticsOverviewResponse {
    period: StatisticsPeriod;
    /** true quando o volume de eventos/avaliacoes excedeu o limite de processamento (dados parciais). */
    limited: boolean;
    periodMetrics: StatisticsEventMetrics;
    periodReviews: StatisticsReviewMetrics;
    accumulated: {
        reviews: StatisticsReviewMetrics;
        ratingDistribution: RatingDistribution;
    };
    comparison: StatisticsComparisonSet | null;
    businessesWithViews: number;
    totalBusinesses: number;
    sources: StatisticsSourceItem[];
    topViewed: StatisticsRankItem[];
    topWhatsapp: StatisticsRankItem[];
    timeline: StatisticsTimelinePoint[];
    generatedAt: string;
}

export interface StatisticsBusinessRow {
    id: string;
    name: string;
    category: string | null;
    status: string | null;
    views: number;
    uniqueVisitors: number;
    whatsapp: number;
    reviews: number;
    averageRating: number | null;
}

export interface StatisticsBusinessesResponse {
    period: StatisticsPeriod;
    /** true quando o volume de eventos/avaliacoes excedeu o limite de processamento (dados parciais). */
    limited: boolean;
    businesses: StatisticsBusinessRow[];
    generatedAt: string;
}

export interface StatisticsBusinessReportResponse {
    business: StatisticsBusinessLite;
    period: StatisticsPeriod;
    /** true quando o volume de eventos/avaliacoes excedeu o limite de processamento (dados parciais). */
    limited: boolean;
    periodMetrics: StatisticsEventMetrics & { reviews: StatisticsReviewMetrics };
    accumulatedMetrics: StatisticsEventMetrics & { reviews: StatisticsReviewMetrics };
    comparison: StatisticsComparisonSet | null;
    sources: StatisticsSourceItem[];
    ratingDistribution: RatingDistribution;
    periodRatingDistribution: RatingDistribution;
    timeline: StatisticsTimelinePoint[];
    generatedAt: string;
}

export interface ReportShareRecord {
    id: string;
    business_id: string;
    created_by: string | null;
    period_start: string | null;
    period_end: string | null;
    period_preset: string | null;
    granularity: string | null;
    selected_metrics: ShareMetricKey[];
    expires_at: string | null;
    revoked_at: string | null;
    created_at: string | null;
}

export interface ReportShareCreated extends ReportShareRecord {
    token: string;
    path: string;
}

export interface SharedReportResponse {
    business: StatisticsBusinessLite;
    period: StatisticsPeriod;
    /** true quando o volume de eventos/avaliacoes excedeu o limite de processamento (dados parciais). */
    limited: boolean;
    selectedMetrics: ShareMetricKey[];
    metrics: Partial<Pick<StatisticsEventMetrics, "views" | "uniqueVisitors" | "whatsapp">>;
    reviews: {
        count?: number;
        average?: number | null;
        distribution?: RatingDistribution;
    };
    timeline?: StatisticsTimelinePoint[];
    comparison?: StatisticsComparisonSet;
    generatedAt: string;
}

export interface PeriodQuery {
    preset: StatisticsPeriodPreset;
    from?: string;
    to?: string;
}

function buildPeriodParams(params: PeriodQuery): Record<string, string> {
    const query: Record<string, string> = { preset: params.preset };
    if (params.preset === "custom") {
        if (params.from) query.from = params.from;
        if (params.to) query.to = params.to;
    }
    return query;
}

export async function fetchStatisticsOverview(params: PeriodQuery): Promise<StatisticsOverviewResponse> {
    const response = await api.get<ApiResponse<StatisticsOverviewResponse>>("/statistics/overview", {
        params: buildPeriodParams(params),
    });
    return response.data.data;
}

export async function fetchStatisticsBusinesses(params: PeriodQuery): Promise<StatisticsBusinessesResponse> {
    const response = await api.get<ApiResponse<StatisticsBusinessesResponse>>("/statistics/businesses", {
        params: buildPeriodParams(params),
    });
    return response.data.data;
}

export async function fetchStatisticsBusinessReport(
    businessId: string,
    params: PeriodQuery
): Promise<StatisticsBusinessReportResponse> {
    const response = await api.get<ApiResponse<StatisticsBusinessReportResponse>>(
        `/statistics/business/${businessId}`,
        { params: buildPeriodParams(params) }
    );
    return response.data.data;
}

export interface CreateReportSharePayload {
    business_id: string;
    preset: StatisticsPeriodPreset;
    from?: string;
    to?: string;
    selected_metrics: ShareMetricKey[];
    expires_in_days?: number | null;
}

export async function createReportShare(payload: CreateReportSharePayload): Promise<ReportShareCreated> {
    const response = await api.post<ApiResponse<ReportShareCreated>>("/report-shares", payload);
    return response.data.data;
}

export async function listReportShares(businessId?: string): Promise<ReportShareRecord[]> {
    const response = await api.get<ApiResponse<ReportShareRecord[]>>("/report-shares", {
        params: businessId ? { businessId } : undefined,
    });
    return response.data.data;
}

export async function revokeReportShare(id: string): Promise<void> {
    await api.delete(`/report-shares/${id}`);
}

export async function fetchSharedReport(token: string): Promise<SharedReportResponse> {
    const response = await api.get<ApiResponse<SharedReportResponse>>(
        `/report-shares/public/${encodeURIComponent(token)}`
    );
    return response.data.data;
}
