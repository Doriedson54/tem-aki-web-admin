import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { LegalBlock, LegalDocument, LegalSection } from "../content/legalDocuments";

const linkClass = "font-medium text-action-primary underline-offset-2 hover:underline";

/**
 * Converte uma string com links no formato `[rótulo](destino)` em nós React.
 * Rotas internas ("/...") usam o `Link` do React Router; os demais destinos
 * (`mailto:`, `tel:` ou URLs externas) usam âncoras nativas.
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const regex = /\[([^\]]+)\]\(([^)]+)\)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let linkIndex = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const label = match[1];
    const href = match[2];
    const key = `${keyPrefix}-link-${linkIndex}`;

    nodes.push(
      href.startsWith("/") ? (
        <Link key={key} to={href} className={linkClass}>
          {label}
        </Link>
      ) : (
        <a key={key} href={href} className={linkClass}>
          {label}
        </a>
      )
    );

    lastIndex = regex.lastIndex;
    linkIndex += 1;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function LegalBlockView({ block, blockKey }: { block: LegalBlock; blockKey: string }) {
  if (block.type === "list") {
    return (
      <ul className="list-disc space-y-space-2 pl-space-5 text-text-secondary">
        {block.items.map((item, index) => (
          <li key={`${blockKey}-item-${index}`} className="leading-relaxed">
            {renderInline(item, `${blockKey}-item-${index}`)}
          </li>
        ))}
      </ul>
    );
  }

  return <p className="leading-relaxed text-text-secondary">{renderInline(block.text, blockKey)}</p>;
}

function LegalSectionView({ section }: { section: LegalSection }) {
  return (
    <section id={section.id} className="scroll-mt-24 space-y-space-3">
      <h2 className="text-text-lg font-bold text-text-primary md:text-text-xl">{section.heading}</h2>
      <div className="space-y-space-3">
        {section.blocks.map((block, index) => (
          <LegalBlockView key={`${section.id}-block-${index}`} block={block} blockKey={`${section.id}-block-${index}`} />
        ))}
      </div>
    </section>
  );
}

export function LegalDocumentBody({ document }: { document: LegalDocument }) {
  return (
    <article className="space-y-space-8">
      <p className="text-text-sm text-text-muted">Última atualização: {document.updatedAt}</p>

      <div className="space-y-space-3">
        {document.summary.map((paragraph, index) => (
          <p key={`summary-${index}`} className="leading-relaxed text-text-secondary">
            {renderInline(paragraph, `summary-${index}`)}
          </p>
        ))}
      </div>

      {document.sections.map((section) => (
        <LegalSectionView key={section.id} section={section} />
      ))}
    </article>
  );
}
