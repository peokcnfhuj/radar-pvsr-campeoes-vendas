import { AlertCircle, ExternalLink, RefreshCw, Search } from 'lucide-react';
import {
  ML_CATEGORIES,
  type BestsellersResponse,
} from '../types/radar';
import { validateStoreUrl } from '../utils/radarLogic';
import { AiWorkingBanner } from './AiWorkingBanner';
import { ProductThumbnail } from './ProductThumbnail';
import { SourcesList } from './SourcesList';
import { StoreLinkField } from './StoreLinkField';

const BESTSELLERS_STAGES = [
  'Consultando campeões de vendas divulgados',
  'Verificando preços e quantidade vendida publicada',
  'Validando links diretos dos anúncios originais',
];

interface BestsellersViewProps {
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
  storeUrl: string;
  onStoreUrlChange: (url: string) => void;
  loading: boolean;
  error: string | null;
  data: BestsellersResponse | null;
  onRefresh: () => void;
  onCancel: () => void;
  onCompareProduct: (productTitle: string) => void;
}

export function BestsellersView({
  selectedCategoryId,
  onSelectCategory,
  storeUrl,
  onStoreUrlChange,
  loading,
  error,
  data,
  onRefresh,
  onCancel,
  onCompareProduct,
}: BestsellersViewProps) {
  const storeValidation = validateStoreUrl(storeUrl);
  const targetStoreLabel = storeValidation.domain || 'Marketplaces públicos BR';

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-6 border-b border-[#E6E8EC]/10 pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl space-y-2.5">
          <p className="text-xs font-medium text-[#D4AF37]">
            Ranking real por vendas divulgadas
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#E6E8EC] sm:text-4xl">
            O que mais vende agora
          </h1>
          <p className="text-sm leading-relaxed text-[#9BA2B0] sm:text-base">
            Consulte produtos campeões de venda ordenados pelo maior volume de vendas divulgado
            em páginas públicas de marketplaces ou em uma loja específica. Onde o dado não estiver
            divulgado, exibimos exatamente &ldquo;não divulgado&rdquo;.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            disabled={loading || !storeValidation.valid}
            onClick={onRefresh}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-2.5 text-sm font-semibold text-[#07080A] transition-colors hover:bg-[#E8C96A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Atualizar campeões
          </button>
        </div>
      </div>

      {/* Category Controls & Optional Store Link */}
      <div className="space-y-5">
        <div className="space-y-2">
          <span className="block text-xs font-medium text-[#9BA2B0]">
            Escolha a categoria
          </span>
          <div
            role="group"
            aria-label="Categorias de produtos"
            className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
          >
            {ML_CATEGORIES.map((category) => {
              const isSelected = category.id === selectedCategoryId;
              return (
                <button
                  key={category.id}
                  type="button"
                  disabled={loading}
                  aria-pressed={isSelected}
                  onClick={() => onSelectCategory(category.id)}
                  className={`min-h-[42px] rounded-lg border px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                    isSelected
                      ? 'border-[#D4AF37]/60 bg-[#171A21] text-[#E8C96A]'
                      : 'border-[#E6E8EC]/10 bg-[#0E1014] text-[#9BA2B0] hover:border-[#E6E8EC]/25 hover:text-[#E6E8EC]'
                  }`}
                >
                  {category.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="max-w-2xl">
          <StoreLinkField
            id="bestsellers-store-url"
            value={storeUrl}
            onChange={onStoreUrlChange}
            disabled={loading}
            onEnter={onRefresh}
          />
        </div>
      </div>

      <AiWorkingBanner
        active={loading}
        stages={BESTSELLERS_STAGES}
        targetStoreLabel={targetStoreLabel}
        onCancel={onCancel}
      />

      {error && !loading && (
        <div
          role="alert"
          className="rounded-xl border border-red-400/30 bg-[#0E1014] p-6"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-red-400"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-[#E6E8EC]">
                  Não foi possível concluir a busca agora
                </h2>
                <p className="text-sm text-[#9BA2B0]">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#E6E8EC]/15 bg-[#14171D] px-4 py-2 text-xs font-medium text-[#E6E8EC] transition-colors hover:border-[#D4AF37]/50 hover:text-[#E8C96A] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Tentar novamente
            </button>
          </div>
        </div>
      )}

      {!loading && !error && data && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BA2B0]">
              <span className="font-medium text-[#E6E8EC]">{data.category}</span>
              <span aria-hidden="true">·</span>
              <span>Fonte: {data.storeDomain}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {data.items.length}{' '}
                {data.items.length === 1 ? 'anúncio encontrado' : 'anúncios encontrados'}
              </span>
            </div>
            <span className="text-xs text-[#6C7382] tabular-nums">
              Consulta: {new Date(data.searchedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              {data.fromCache && (
                <span className="text-[#D4AF37]"> · Cache</span>
              )}
            </span>
          </div>

          {data.note && (
            <p className="text-xs leading-relaxed text-[#9BA2B0] border-b border-[#E6E8EC]/8 pb-4">
              {data.note}
            </p>
          )}

          {data.items.length === 0 ? (
            <div className="rounded-xl border border-[#E6E8EC]/10 bg-[#0E1014] p-8 text-center">
              <h2 className="font-display text-xl font-medium text-[#E6E8EC]">
                Nenhum dado confiável encontrado nesta consulta
              </h2>
              <p className="mx-auto mt-2 max-w-lg text-sm text-[#9BA2B0]">
                Não encontramos anúncios públicos com link verificável para essa combinação agora.
                Não preenchemos a tela com dados fictícios — tente outra categoria ou atualize a busca.
              </p>
              <button
                type="button"
                onClick={onRefresh}
                className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#D4AF37]/45 bg-[#14171D] px-4 py-2 text-sm font-medium text-[#E8C96A] transition-colors hover:bg-[#1B1F27] cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Refazer consulta
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
              {data.items.map((item) => (
                <article
                  key={item.id}
                  className="group flex flex-col rounded-xl border border-[#E6E8EC]/10 bg-[#0E1014] p-4 transition-transform duration-200 hover:-translate-y-0.5 hover:border-[#E6E8EC]/20"
                >
                  <ProductThumbnail src={item.imageUrl} alt={item.title} />

                  <div className="mt-4 flex flex-1 flex-col">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BA2B0]">
                      {item.rankLabel && (
                        <>
                          <span className="font-medium text-[#E8C96A]">
                            {item.rankLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span className="truncate">{item.storeName}</span>
                    </div>

                    <h2 className="mt-1.5 line-clamp-2 text-base font-semibold leading-snug text-[#E6E8EC]">
                      {item.title}
                    </h2>

                    <div className="mt-3">
                      <span
                        className={`font-mono-tabular text-xl font-semibold ${
                          item.price !== null ? 'text-[#E6E8EC]' : 'text-[#9BA2B0] text-sm font-normal'
                        }`}
                      >
                        {item.priceText}
                      </span>
                    </div>

                    <dl className="mt-4 space-y-2 border-t border-[#E6E8EC]/8 pt-3 text-xs">
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-[#6C7382] shrink-0">Vendidos</dt>
                        <dd
                          className={`text-right truncate ${
                            item.soldText === 'não divulgado'
                              ? 'text-[#6C7382] italic'
                              : 'font-medium text-[#E6E8EC] tabular-nums'
                          }`}
                        >
                          {item.soldText}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-[#6C7382] shrink-0">Vendedor</dt>
                        <dd
                          className={`text-right truncate ${
                            item.seller === 'não divulgado'
                              ? 'text-[#6C7382] italic'
                              : 'text-[#9BA2B0]'
                          }`}
                        >
                          {item.seller}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-5 flex items-center gap-2.5 pt-1">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#D4AF37]/45 bg-[#14171D] px-4 py-2 text-xs font-semibold text-[#E8C96A] transition-colors hover:bg-[#D4AF37] hover:text-[#07080A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] whitespace-nowrap"
                      >
                        Abrir anúncio
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onCompareProduct(item.title)}
                        aria-label={`Achar o mais barato para ${item.title}`}
                        title="Achar o anúncio mais barato deste produto"
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#E6E8EC]/12 bg-[#0E1014] px-3 py-2 text-xs font-medium text-[#9BA2B0] transition-colors hover:border-[#E6E8EC]/30 hover:text-[#E6E8EC] focus-visible:outline-2 focus-visible:outline-[#D4AF37] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Search className="h-3.5 w-3.5" aria-hidden="true" />
                        Comparar
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          <SourcesList sources={data.sources} />
        </div>
      )}
    </div>
  );
}
