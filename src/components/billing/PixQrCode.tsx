import { useCallback, useEffect, useState } from "react";
import { ClipboardCopy, Download, Loader2, QrCode as QrCodeIcon, RefreshCw } from "lucide-react";
import { toDataURL } from "qrcode";
import { Button } from "../ui/Button";

/**
 * QR Code Pix (MELHORIA B — FASE 4.5, §4).
 *
 * Codifica EXATAMENTE a cadeia BR Code recebida em `value` — a mesma exibida no
 * campo "Pix Copia e Cola". Nenhum Pix novo é gerado aqui e nenhum dado é
 * enviado a serviços externos: a imagem é produzida localmente pela biblioteca
 * `qrcode`.
 *
 * A cadeia BR Code é dado de pagamento (não é segredo de autenticação) e por
 * isso nunca é registrada em log.
 */
export interface PixQrCodeProps {
    /** Cadeia BR Code (EMV/CRC16) a ser codificada; mesma do Pix Copia e Cola. */
    value: string;
    /** Nome do arquivo PNG ao baixar (ex.: `pix-mensalidade-2027-01.png`). */
    fileName?: string;
    /** Valor da mensalidade já formatado (ex.: "R$ 20,00"). */
    amountLabel?: string | null;
    /** Nome do recebedor. */
    holderName?: string | null;
    /** Rótulo do botão de download. */
    downloadLabel?: string;
    className?: string;
}

const DEFAULT_FILE_NAME = "pix-qrcode.png";

export function PixQrCode({
    value,
    fileName,
    amountLabel,
    holderName,
    downloadLabel = "Baixar QR Code",
    className,
}: PixQrCodeProps) {
    const [dataUrl, setDataUrl] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const [copied, setCopied] = useState(false);

    const generate = useCallback(async () => {
        if (!value) return;
        setLoading(true);
        setError(false);
        try {
            const url = await toDataURL(value, {
                type: "image/png",
                errorCorrectionLevel: "M",
                margin: 4,
                width: 320,
            });
            setDataUrl(url);
        } catch {
            setDataUrl(null);
            setError(true);
        } finally {
            setLoading(false);
        }
    }, [value]);

    useEffect(() => {
        void generate();
    }, [generate]);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopied(false);
        }
    };

    const download = () => {
        if (!dataUrl) return;
        const anchor = document.createElement("a");
        anchor.href = dataUrl;
        anchor.download = fileName || DEFAULT_FILE_NAME;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    };

    return (
        <div className={className}>
            {amountLabel || holderName ? (
                <div className="text-text-sm text-text-secondary">
                    {amountLabel ? (
                        <span>
                            Valor: <span className="font-semibold text-text-primary">{amountLabel}</span>
                        </span>
                    ) : null}
                    {holderName ? (
                        <span className={amountLabel ? "ml-space-2" : undefined}>
                            Recebedor: <span className="font-semibold text-text-primary">{holderName}</span>
                        </span>
                    ) : null}
                </div>
            ) : null}

            <div className="mt-space-3 flex flex-col items-start gap-space-3 sm:flex-row sm:items-center">
                <div className="flex h-44 w-44 shrink-0 items-center justify-center rounded-radius-lg border border-border-subtle bg-white p-space-2">
                    {loading ? (
                        <Loader2 className="h-6 w-6 animate-spin text-action-primary" />
                    ) : dataUrl ? (
                        <img
                            src={dataUrl}
                            alt="QR Code Pix para pagamento da mensalidade"
                            className="h-full w-full object-contain"
                        />
                    ) : (
                        <QrCodeIcon className="h-8 w-8 text-text-muted" aria-hidden="true" />
                    )}
                </div>

                <div className="flex flex-col gap-space-2">
                    <Button variant="secondary" size="sm" onClick={() => void copy()}>
                        <ClipboardCopy className="mr-space-1 h-4 w-4" />
                        {copied ? "Copiado" : "Copiar código Pix"}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={download} disabled={!dataUrl}>
                        <Download className="mr-space-1 h-4 w-4" />
                        {downloadLabel}
                    </Button>
                    {error ? (
                        <div className="flex flex-col gap-space-1">
                            <span className="text-text-xs text-status-error">
                                Não foi possível gerar a imagem do QR Code. O código Pix acima continua válido.
                            </span>
                            <Button variant="ghost" size="sm" onClick={() => void generate()}>
                                <RefreshCw className="mr-space-1 h-4 w-4" />
                                Tentar novamente
                            </Button>
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
