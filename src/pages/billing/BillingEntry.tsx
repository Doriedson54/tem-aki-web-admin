import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Loader2, ShieldAlert } from "lucide-react";
import { Card } from "../../components/ui/Card";
import logo from "../../assets/logo-transparent.png";
import { getBillingErrorStatus, requestBillingAccess } from "../../services/billing";

/**
 * Página pública de entrada pelo link privado.
 *
 * O token é enviado ao servidor, trocado por uma sessão (cookie HttpOnly) e a
 * navegação é substituída (`replace`) para que o token não permaneça no
 * histórico do navegador.
 */
export function BillingEntry() {
    const { token = "" } = useParams<{ token: string }>();
    const navigate = useNavigate();
    const [error, setError] = useState<string | null>(null);
    const startedRef = useRef(false);

    useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;

        (async () => {
            try {
                await requestBillingAccess(token);
                navigate("/financeiro", { replace: true });
            } catch (err) {
                const status = getBillingErrorStatus(err);
                setError(
                    status === 429
                        ? "Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente."
                        : status === 404
                            ? "Link inválido, expirado ou revogado."
                            : "Não foi possível validar o link. Tente novamente mais tarde."
                );
            }
        })();
    }, [token, navigate]);

    return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-space-6 bg-surface-page p-space-4">
            <img src={logo} alt="Tem Aki no Bairro" className="h-12 w-auto object-contain" />

            {!error ? (
                <Card className="flex w-full max-w-md flex-col items-center gap-space-3 border-border-subtle p-space-8 text-center">
                    <Loader2 className="h-8 w-8 animate-spin text-action-primary" />
                    <div className="text-text-base font-medium text-text-primary">Validando acesso...</div>
                </Card>
            ) : (
                <Card className="max-w-md border-status-error/40 bg-status-error/5 p-space-6 text-center">
                    <div className="flex justify-center">
                        <ShieldAlert className="h-8 w-8 text-status-error" />
                    </div>
                    <div className="mt-space-3 text-text-lg font-bold text-text-primary">Acesso indisponível</div>
                    <div className="mt-space-2 text-text-sm text-text-secondary">{error}</div>
                    <div className="mt-space-4 text-text-xs text-text-muted">
                        Solicite um novo link ao administrador do Tem Aki no Bairro.
                    </div>
                    <Link
                        to="/"
                        className="mt-space-4 inline-block text-text-sm font-semibold text-action-primary hover:underline"
                    >
                        Voltar ao início
                    </Link>
                </Card>
            )}
        </div>
    );
}
