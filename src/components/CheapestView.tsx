import { type FormEvent, useState } from 'react';
import { AlertCircle, ArrowDownRight, ExternalLink, RefreshCw, Search } from 'lucide-react';
import {
  QUICK_SEARCH_SUGGESTIONS,
  type CheapestListingItem,
  type CheapestSearchResponse,
  type ConditionGroupSummary,
} from '../types/radar';
import { formatBrl, validateStoreUrl } from '../utils/radarLogic';
import { AiWorkingBanner } from './AiWorkingBanner';
import { ProductThumbnail } from './ProductThumbnail';
import { SourcesList } from './SourcesList';
import { StoreLinkField } from './StoreLinkField';

const CHEAPEST_STAGES = [
  'Pesquisando anúncios reais do produto',
  'Separando anúncios novos e usados',
  'Comparando preços e verificando frete divulgado',
  'Calculando preço comum e economia do mais barato',
];

type ConditionFilter = 'all' | 'novo' | 'usado';

interface CheapestViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  storeUrl: string;
  onStoreUrlChange: (url: string) => void;
  loading: boolean;
  error: string | null;
  data: CheapestSearchResponse | null;
  onSearch: (customQuery?: string) => void;
  onCancel: () => void;
}

function ListingCard({
  item,
  isCheapestInGroup,
  savingsAmount,
  savingsPercent,
}: {
  item: CheapestListingItem;
  isCheapestInGroup: boolean;
  savingsAmount: number | null;
  savingsPercent: number | null;
}) {
  return (
    <article
      className={`group flex flex-col rounded-xl border p-4 transition-transform duration-200 hover:-translate-y-0.5 ${
        isCheapestInGroup
          ? 'border-[#D4AF37]/65 bg-[#12141A]'
          : 'border-[#E6E8EC]/10 bg-[#0E1014] hover:border-[#E6E8EC]/20'
      }`}
    >
      <ProductThumbnail
        src={item.imageUrl}
        alt={item.title}
        highlightGold={isCheapestInGroup}
      />

      <div className="mt-4 flex flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isCheapestInGroup && (
            <>
              <span className="font-semibold text-[#E8C96A]">
                Mais barato ({item.conditionLabel})
              </span>
              <span className="text-[#6C7382]" aria-hidden="true">
                ·
              </span>
            </>
          )}
          <span className="text-[#9BA2B0]">{item.conditionLabel}</span>
          <span className="text-[#6C7382]" aria-hidden="true">
            ·
          </span>
          <span className="text-[#9BA2B0] truncate">{item.storeName}</span>
        </div>

        <h3 className="mt-1.5 line-clamp-2 text-base font-semibold leading-snug text-[#E6E8EC]">
          {item.title}
        </h3>

        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
          <span
            className={`font-mono-tabular text-xl font-semibold ${
              isCheapestInGroup
                ? 'text-[#E8C96A]'
                : item.price !== null
                  ? 'text-[#E6E8EC]'
                  : 'text-sm font-normal text-[#9BA2B0]'
            }`}
          >
            {item.priceText}
          </span>

          {isCheapestInGroup &&
            savingsAmount !== null &&
            savingsAmount > 0 &&
            savingsPercent !== null && (
              <span className="font-mono-tabular text-xs font-medium text-[#D4AF37]">
                Economia de {formatBrl(savingsAmount)} (-{savingsPercent.toFixed(1).replace('.', ',')}%)
              </span>
            )}
        </div>

        <dl className="mt-4 space-y-2 border-t border-[#E6E8EC]/8 pt-3 text-xs">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[#6C7382] shrink-0">Condição</dt>
            <dd
              className={`text-right ${
                item.condition === 'nao_divulgado'
                  ? 'text-[#6C7382] italic'
                  : 'font-medium text-[#E6E8EC]'
              }`}
            >
              {item.conditionLabel}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[#6C7382] shrink-0">Frete</dt>
            <dd
              className={`text-right truncate ${
                item.shippingText === 'não divulgado'
                  ? 'text-[#6C7382] italic'
                  : 'text-[#E6E8EC]'
              }`}
            >
              {item.shippingText}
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

        <div className="mt-5 pt-1">
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] whitespace-nowrap ${
              isCheapestInGroup
                ? 'bg-[#D4AF37] text-[#07080A] hover:bg-[#E8C96A]'
                : 'border border-[#E6E8EC]/15 bg-[#14171D] text-[#E6E8EC] hover:border-[#D4AF37]/50 hover:text-[#E8C96A]'
            }`}
          >
            Abrir anúncio
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </article>
  );
}

function ConditionSection({ group }: { group: ConditionGroupSummary }) {
  if (group.items.length === 0) return null;

  return (
    <section
      aria-labelledby={`group-heading-${group.condition}`}
      className="space-y-5 pt-4"
    >
      <div className="flex flex-col gap-3 border-b border-[#E6E8EC]/10 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2
            id={`group-heading-${group.condition}`}
            className="font-display text-2xl font-semibold text-[#E6E8EC]"
          >
            {group.label}
          </h2>
          <p className="mt-1 text-xs text-[#9BA2B0] tabular-nums">
            {group.items.length}{' '}
            {group.items.length === 1 ? 'anúncio encontrado' : 'anúncios encontrados'}
            {group.pricedCount > 0 && ` · ${group.pricedCount} com preço divulgado`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div>
            <span className="block text-[#6C7382]">Preço comum (média)</span>
            <span className="font-mono-tabular text-sm font-medium text-[#E6E8EC]">
              {formatBrl(group.averagePrice)}
            </span>
          </div>
          {group.cheapestItem && (
            <div>
              <span className="block text-[#6C7382]">Mais barato</span>
              <span className="font-mono-tabular text-sm font-semibold text-[#E8C96A]">
                {group.cheapestItem.priceText}
              </span>
            </div>
          )}
          {group.savingsAmount !== null && group.savingsAmount > 0 && group.savingsPercent !== null && (
            <div>
              <span className="block text-[#6C7382]">Economia</span>
              <span className="font-mono-tabular text-sm font-semibold text-[#D4AF37]">
                {formatBrl(group.savingsAmount)} (-{group.savingsPercent.toFixed(1).replace('.', ',')}%)
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        {group.items.map((item) => {
          const isCheapest = group.cheapestItem?.id === item.id;
          return (
            <ListingCard
              key={item.id}
              item={item}
              isCheapestInGroup={isCheapest}
              savingsAmount={isCheapest ? group.savingsAmount : null}
              savingsPercent={isCheapest ? group.savingsPercent : null}
            />
          );
        })}
      </div>
    </section>
  );
}

export function CheapestView({
  query,
  onQueryChange,
  storeUrl,
  onStoreUrlChange,
  loading,
  error,
  data,
  onSearch,
  onCancel,
}: CheapestViewProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const [conditionFilter, setConditionFilter] = useState<ConditionFilter>('all');

  const storeValidation = validateStoreUrl(storeUrl);
  const targetStoreLabel = storeValidation.domain || 'Marketplaces públicos BR';

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = query.trim();
    if (cleaned.length < 2) {
      setFormError('Digite o nome do produto (pelo menos 2 caracteres) para pesquisar.');
      return;
    }
    if (!storeValidation.valid) {
      setFormError(storeValidation.error || 'Corrija o link da loja antes de buscar.');
      return;
    }
    setFormError(null);
    setConditionFilter('all');
    onSearch(cleaned);
  }

  function handleQuickPick(suggestion: string) {
    if (!storeValidation.valid) {
      setFormError(storeValidation.error || 'Corrija o link da loja antes de buscar.');
      return;
    }
    setFormError(null);
    setConditionFilter('all');
    onQueryChange(suggestion);
    onSearch(suggestion);
  }

  const spotlightGroup =
    data?.groups.novo.cheapestItem
      ? data.groups.novo
      : data?.groups.usado.cheapestItem
        ? data.groups.usado
        : data?.groups.nao_divulgado;

  return (
    <div className="space-y-8">
      <div className="max-w-2xl space-y-2.5">
        <p className="text-xs font-medium text-[#D4AF37]">
          Comparação real com separação de novos e usados
        </p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-[#E6E8EC] sm:text-4xl">
          Achar o anúncio mais barato
        </h1>
        <p className="text-sm leading-relaxed text-[#9BA2B0] sm:text-base">
          Pesquise qualquer produto nos marketplaces públicos ou cole o link de uma loja específica.
          Comparamos apenas anúncios reais encontrados, separamos novos de usados e calculamos a
          economia frente à média real.
        </p>
      </div>

      {/* Primary Search Form */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4 rounded-xl border border-[#E6E8EC]/10 bg-[#0E1014] p-4 sm:p-6"
      >
        <div className="space-y-2">
          <label
            htmlFor="product-search-input"
            className="block text-xs font-medium text-[#E6E8EC]"
          >
            Qual produto você procura?
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6C7382]"
                aria-hidden="true"
              />
              <input
                id="product-search-input"
                type="search"
                value={query}
                disabled={loading}
                onChange={(e) => {
                  onQueryChange(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="Ex.: Air Fryer Mondial 4L, Fone JBL Tune 520BT, Parafusadeira Bosch 12V"
                aria-invalid={Boolean(formError)}
                aria-describedby={formError ? 'product-search-error' : undefined}
                className={`min-h-[46px] w-full rounded-lg border bg-[#07080A] py-2.5 pl-10 pr-4 text-sm text-[#E6E8EC] placeholder:text-[#6C7382] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] disabled:opacity-60 ${
                  formError
                    ? 'border-red-400/70'
                    : 'border-[#E6E8EC]/14 hover:border-[#E6E8EC]/30'
                }`}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-2.5 text-sm font-semibold text-[#07080A] transition-colors hover:bg-[#E8C96A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              Buscar mais barato
            </button>
          </div>

          {formError && (
            <p id="product-search-error" role="alert" className="text-xs text-red-400">
              {formError}
            </p>
          )}
        </div>

        <div className="border-t border-[#E6E8EC]/8 pt-4">
          <StoreLinkField
            id="cheapest-store-url"
            value={storeUrl}
            onChange={(val) => {
              onStoreUrlChange(val);
              if (formError) setFormError(null);
            }}
            disabled={loading}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-[#6C7382]">Sugestões rápidas:</span>
          {QUICK_SEARCH_SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={loading}
              onClick={() => handleQuickPick(suggestion)}
              className="rounded-md border border-[#E6E8EC]/10 bg-[#14171D] px-2.5 py-1.5 text-xs text-[#9BA2B0] transition-colors hover:border-[#D4AF37]/40 hover:text-[#E6E8EC] focus-visible:outline-2 focus-visible:outline-[#D4AF37] whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </form>

      <AiWorkingBanner
        active={loading}
        stages={CHEAPEST_STAGES}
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
                  Erro ao pesquisar anúncios
                </h2>
                <p className="text-sm text-[#9BA2B0]">{error}</p>
              </div>
            </div>
            {query.trim().length >= 2 && (
              <button
                type="button"
                onClick={() => onSearch(query.trim())}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#E6E8EC]/15 bg-[#14171D] px-4 py-2 text-xs font-medium text-[#E6E8EC] transition-colors hover:border-[#D4AF37]/50 hover:text-[#E8C96A] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tentar novamente
              </button>
            )}
          </div>
        </div>
      )}

      {/* Initial Empty Guidance (before first search) */}
      {!loading && !error && !data && (
        <div className="rounded-xl border border-[#E6E8EC]/8 bg-[#0E1014]/60 px-6 py-10 text-center">
          <h2 className="font-display text-xl font-medium text-[#E6E8EC]">
            Pronto para comparar preços reais
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-[#9BA2B0]">
            Digite o modelo exato do produto acima para localizar o anúncio mais barato, separar
            opções novas e usadas e conferir a economia frente à média divulgada.
          </p>
          <div className="mx-auto mt-6 flex max-w-2xl flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-[#E6E8EC]/8 pt-5 text-xs text-[#9BA2B0]">
            <span>01. Busca real na web</span>
            <span className="text-[#6C7382]" aria-hidden="true">·</span>
            <span>02. Novos e Usados separados</span>
            <span className="text-[#6C7382]" aria-hidden="true">·</span>
            <span>03. Economia frente à média</span>
          </div>
        </div>
      )}

      {/* Results State */}
      {!loading && !error && data && (
        <div className="space-y-8">
          {data.totalCount === 0 ? (
            <div className="rounded-xl border border-[#E6E8EC]/10 bg-[#0E1014] p-8 text-center">
              <h2 className="font-display text-xl font-medium text-[#E6E8EC]">
                Nenhum anúncio confiável encontrado para &ldquo;{data.query}&rdquo;
              </h2>
              <p className="mx-auto mt-2 max-w-lg text-sm text-[#9BA2B0]">
                Não encontramos anúncios públicos com link verificável em {data.storeDomain}. Tente
                um nome mais simples ou limpe o link da loja para pesquisar nos marketplaces disponíveis.
              </p>
            </div>
          ) : (
            <>
              {/* Gold Spotlight for Cheapest + Average + Economy */}
              {spotlightGroup?.cheapestItem && (
                <section
                  aria-label="Resumo do anúncio mais barato"
                  className="rounded-xl border border-[#D4AF37]/50 bg-[#0E1014] p-5 sm:p-6"
                >
                  <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#E8C96A]">
                        <ArrowDownRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="font-semibold tracking-wide">
                          Destaque mais barato ({spotlightGroup.cheapestItem.conditionLabel})
                        </span>
                        <span className="text-[#6C7382]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#9BA2B0]">{data.storeDomain}</span>
                        {data.fromCache && (
                          <>
                            <span className="text-[#6C7382]" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-[#D4AF37]">Cache</span>
                          </>
                        )}
                      </div>
                      <h2 className="text-lg font-semibold text-[#E6E8EC] sm:text-xl">
                        {spotlightGroup.cheapestItem.title}
                      </h2>
                      <p className="text-xs text-[#9BA2B0]">
                        Frete: {spotlightGroup.cheapestItem.shippingText} · Vendedor:{' '}
                        {spotlightGroup.cheapestItem.seller}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-4 border-t border-[#E6E8EC]/10 pt-4 sm:grid-cols-3 lg:border-t-0 lg:pt-0 shrink-0">
                      <div>
                        <span className="block text-[11px] text-[#9BA2B0]">
                          Menor preço
                        </span>
                        <span className="font-mono-tabular text-xl font-semibold text-[#E8C96A] sm:text-2xl">
                          {spotlightGroup.cheapestItem.priceText}
                        </span>
                      </div>

                      <div>
                        <span className="block text-[11px] text-[#9BA2B0]">
                          Preço comum ({spotlightGroup.pricedCount}{' '}
                          {spotlightGroup.pricedCount === 1 ? 'anúncio' : 'anúncios'})
                        </span>
                        <span className="font-mono-tabular text-lg font-medium text-[#E6E8EC]">
                          {formatBrl(spotlightGroup.averagePrice)}
                        </span>
                      </div>

                      <div className="col-span-2 sm:col-span-1">
                        <span className="block text-[11px] text-[#9BA2B0]">
                          Economia calculada
                        </span>
                        {spotlightGroup.savingsAmount !== null &&
                        spotlightGroup.savingsAmount > 0 &&
                        spotlightGroup.savingsPercent !== null ? (
                          <span className="font-mono-tabular text-lg font-semibold text-[#D4AF37]">
                            {formatBrl(spotlightGroup.savingsAmount)}{' '}
                            <span className="text-xs">
                              (-{spotlightGroup.savingsPercent.toFixed(1).replace('.', ',')}%)
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-[#9BA2B0]">
                            {spotlightGroup.pricedCount < 2
                              ? 'Apenas 1 anúncio com preço'
                              : 'Igual à média encontrada'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E8EC]/8 pt-4">
                    <span className="text-xs text-[#6C7382]">
                      Comparação calculada somente entre anúncios da mesma condição ({spotlightGroup.label.toLowerCase()}).
                    </span>
                    <a
                      href={spotlightGroup.cheapestItem.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-2 text-xs font-semibold text-[#07080A] transition-colors hover:bg-[#E8C96A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] whitespace-nowrap"
                    >
                      Abrir anúncio mais barato
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </section>
              )}

              {/* Condition Filter Segmented Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="group"
                  aria-label="Filtrar por condição do produto"
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#E6E8EC]/10 bg-[#0E1014] p-1"
                >
                  <button
                    type="button"
                    aria-pressed={conditionFilter === 'all'}
                    onClick={() => setConditionFilter('all')}
                    className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      conditionFilter === 'all'
                        ? 'bg-[#1B1F27] text-[#E8C96A]'
                        : 'text-[#9BA2B0] hover:text-[#E6E8EC]'
                    }`}
                  >
                    Todos ({data.totalCount})
                  </button>
                  <button
                    type="button"
                    aria-pressed={conditionFilter === 'novo'}
                    onClick={() => setConditionFilter('novo')}
                    className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      conditionFilter === 'novo'
                        ? 'bg-[#1B1F27] text-[#E8C96A]'
                        : 'text-[#9BA2B0] hover:text-[#E6E8EC]'
                    }`}
                  >
                    Novos ({data.groups.novo.items.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={conditionFilter === 'usado'}
                    onClick={() => setConditionFilter('usado')}
                    className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      conditionFilter === 'usado'
                        ? 'bg-[#1B1F27] text-[#E8C96A]'
                        : 'text-[#9BA2B0] hover:text-[#E6E8EC]'
                    }`}
                  >
                    Usados ({data.groups.usado.items.length})
                  </button>
                </div>

                {data.note && (
                  <p className="text-xs text-[#9BA2B0]">{data.note}</p>
                )}
              </div>

              {/* Strictly Separated Condition Groups */}
              {(conditionFilter === 'all' || conditionFilter === 'novo') && (
                data.groups.novo.items.length > 0 ? (
                  <ConditionSection group={data.groups.novo} />
                ) : (
                  conditionFilter === 'novo' && (
                    <p className="rounded-xl border border-[#E6E8EC]/10 bg-[#0E1014] p-6 text-sm text-[#9BA2B0]">
                      Nenhum anúncio explicitamente identificado como &ldquo;Novo&rdquo; foi retornado nesta busca.
                    </p>
                  )
                )
              )}

              {(conditionFilter === 'all' || conditionFilter === 'usado') && (
                data.groups.usado.items.length > 0 ? (
                  <ConditionSection group={data.groups.usado} />
                ) : (
                  conditionFilter === 'usado' && (
                    <p className="rounded-xl border border-[#E6E8EC]/10 bg-[#0E1014] p-6 text-sm text-[#9BA2B0]">
                      Nenhum anúncio explicitamente identificado como &ldquo;Usado&rdquo; foi retornado nesta busca.
                    </p>
                  )
                )
              )}

              {conditionFilter === 'all' && data.groups.nao_divulgado.items.length > 0 && (
                <ConditionSection group={data.groups.nao_divulgado} />
              )}

              <SourcesList sources={data.sources} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
