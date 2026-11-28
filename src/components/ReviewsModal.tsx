import { useEffect } from "react";
import { Star, X } from "lucide-react";
import type { Review } from "../types";

type ReviewsModalProps = {
    open: boolean;
    onClose: () => void;
    reviews: Review[];
    average: number | null;
    count: number;
};

function safeDateLabel(value: unknown): string | null {
    if (typeof value !== "string" || !value) return null;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("pt-BR");
}

/**
 * Quadro sobreposto com a lista de avaliações aprovadas do estabelecimento.
 *
 * Reutilizado pelo site e pelo aplicativo (/app) para manter a experiência
 * consistente. Possui rolagem independente, fechamento por botão, tecla Escape
 * e clique externo, sem alterar a publicação nem a moderação das avaliações.
 */
export function ReviewsModal({ open, onClose, reviews, average, count }: ReviewsModalProps) {
    useEffect(() => {
        if (!open) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("keydown", handleKeyDown);
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            document.body.style.overflow = previousOverflow;
        };
    }, [open, onClose]);

    if (!open) return null;

    const filledStars = typeof average === "number" ? Math.round(average) : 0;

    return (
        <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-space-4"
            role="dialog"
            aria-modal="true"
            aria-label="Avaliações dos clientes"
            onClick={onClose}
        >
            <div
                className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-radius-2xl bg-surface-card shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-space-3 border-b border-border-subtle p-space-5">
                    <div>
                        <h2 className="text-text-xl font-bold text-text-primary">Avaliações dos clientes</h2>
                        <div className="mt-space-2 flex flex-wrap items-center gap-space-2">
                            <div className="flex">
                                {[1, 2, 3, 4, 5].map((star) => (
                                    <Star
                                        key={star}
                                        className={`h-4 w-4 ${star <= filledStars ? "fill-status-warning text-status-warning" : "text-text-muted"}`}
                                    />
                                ))}
                            </div>
                            <span className="text-text-sm font-semibold text-text-primary">
                                {typeof average === "number" ? average.toFixed(1) : "Novo"}
                            </span>
                            <span className="text-text-sm text-text-secondary">
                                {count} {count === 1 ? "avaliação" : "avaliações"}
                            </span>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-radius-md border border-border-default bg-surface-subtle text-text-secondary transition-colors hover:text-text-primary"
                        onClick={onClose}
                        aria-label="Fechar avaliações"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 space-y-space-4 overflow-y-auto p-space-5">
                    {reviews.length ? (
                        reviews.map((review) => (
                            <div key={review.id} className="rounded-radius-xl border border-border-subtle bg-surface-subtle p-space-4">
                                <div className="flex items-start justify-between gap-space-3">
                                    <div className="min-w-0">
                                        <div className="font-bold text-text-primary">
                                            {review.author_name || review.user?.username || review.user?.name || "Cliente"}
                                        </div>
                                        <div className="mt-space-1 flex items-center gap-space-2">
                                            <div className="flex">
                                                {[1, 2, 3, 4, 5].map((star) => (
                                                    <Star
                                                        key={star}
                                                        className={`h-4 w-4 ${star <= review.rating ? "fill-status-warning text-status-warning" : "text-text-muted"}`}
                                                    />
                                                ))}
                                            </div>
                                            {safeDateLabel(review.created_at) && (
                                                <span className="text-text-xs text-text-muted">{safeDateLabel(review.created_at)}</span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                {review.content ? (
                                    <p className="mt-space-3 whitespace-pre-line text-text-secondary">{review.content}</p>
                                ) : (
                                    <p className="mt-space-3 text-text-sm text-text-muted">Sem comentário adicional.</p>
                                )}
                            </div>
                        ))
                    ) : (
                        <div className="rounded-radius-xl border border-border-subtle bg-surface-subtle p-space-4 text-text-secondary">
                            Nenhuma avaliação aprovada ainda.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
