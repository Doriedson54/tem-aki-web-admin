import { Link } from "react-router-dom";
import { Card } from "../../components/ui/Card";

/**
 * Galeria de fotos dos negócios: TEMPORARIAMENTE DESATIVADA.
 *
 * Cada negócio expõe apenas imagem de capa (`image_url`) e logo (`logo_url`).
 * A reativação está prevista como recurso comercial (planos de fotos adicionais);
 * o bloqueio efetivo é centralizado no backend (`BUSINESS_GALLERY_ENABLED`).
 */
export function BusinessGallery() {
    return (
        <div className="space-y-space-6">
            <div className="flex items-center justify-between">
                <h1 className="text-text-3xl font-bold text-text-primary">Galeria</h1>
                <Link to="/admin/businesses" className="text-action-primary hover:underline font-semibold">Voltar</Link>
            </div>

            <Card className="border-border-subtle">
                <div className="text-text-secondary">
                    A galeria de fotos está temporariamente indisponível. Cada negócio exibe apenas a imagem
                    de capa e o logo.
                </div>
            </Card>
        </div>
    );
}
