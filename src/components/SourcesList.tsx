import { ExternalLink } from 'lucide-react';
import type { GroundedSource } from '../types/radar';
import { sanitizeExternalUrl } from '../utils/radarLogic';

interface SourcesListProps {
  sources: GroundedSource[];
}

export function SourcesList({ sources }: SourcesListProps) {
  const safeSources = sources.filter((s) => sanitizeExternalUrl(s.url) !== null);
  if (safeSources.length === 0) return null;

  return (
    <section
      aria-label="Fontes consultadas na busca"
      className="mt-10 border-t border-[#E6E8EC]/10 pt-6"
    >
      <h3 className="text-xs font-semibold tracking-wide text-[#9BA2B0]">
        Fontes públicas consultadas ({safeSources.length})
      </h3>
      <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {safeSources.slice(0, 9).map((source) => (
          <li key={source.url} className="min-w-0">
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between gap-2 rounded-lg border border-[#E6E8EC]/8 bg-[#0E1014] px-3 py-2 text-xs text-[#9BA2B0] transition-colors hover:border-[#D4AF37]/35 hover:text-[#E6E8EC] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
            >
              <span className="truncate">{source.title || source.url}</span>
              <ExternalLink
                className="h-3.5 w-3.5 shrink-0 text-[#6C7382] group-hover:text-[#D4AF37]"
                aria-hidden="true"
              />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
