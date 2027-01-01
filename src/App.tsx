import { useCallback, useEffect, useRef, useState } from 'react';
import { BestsellersView } from './components/BestsellersView';
import { CheapestView } from './components/CheapestView';
import { Footer } from './components/Footer';
import {
  ML_CATEGORIES,
  type AppTab,
  type BestsellersResponse,
  type CheapestSearchResponse,
} from './types/radar';
import { normalizeCacheKey, validateStoreUrl } from './utils/radarLogic';

const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
const CLIENT_TIMEOUT_MS = 12_000;

interface ClientCacheRecord<T> {
  data: T;
  expiresAt: number;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('bestsellers');
  const [storeUrl, setStoreUrl] = useState('');

  // Client-side memory cache so repeated queries answer in < 50ms
  const bestsellersCacheRef = useRef<Map<string, ClientCacheRecord<BestsellersResponse>>>(new Map());
  const cheapestCacheRef = useRef<Map<string, ClientCacheRecord<CheapestSearchResponse>>>(new Map());

  // Bestsellers state
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(ML_CATEGORIES[0].id);
  const [bestsellersLoading, setBestsellersLoading] = useState(false);
  const [bestsellersError, setBestsellersError] = useState<string | null>(null);
  const [bestsellersData, setBestsellersData] = useState<BestsellersResponse | null>(null);
  const bestsellersAbortRef = useRef<AbortController | null>(null);

  // Cheapest search state
  const [searchQuery, setSearchQuery] = useState('');
  const [cheapestLoading, setCheapestLoading] = useState(false);
  const [cheapestError, setCheapestError] = useState<string | null>(null);
  const [cheapestData, setCheapestData] = useState<CheapestSearchResponse | null>(null);
  const cheapestAbortRef = useRef<AbortController | null>(null);

  const loadBestsellers = useCallback(
    async (categoryId: string, customStoreUrl: string, forceRefresh = false) => {
      const validation = validateStoreUrl(customStoreUrl);
      if (!validation.valid) {
        setBestsellersError(validation.error || 'Link de loja inválido.');
        return;
      }

      const targetDomain = validation.domain || 'mercadolivre.com.br';
      const cacheKey = normalizeCacheKey('bestsellers', categoryId, targetDomain);

      if (!forceRefresh) {
        const hit = bestsellersCacheRef.current.get(cacheKey);
        if (hit && Date.now() < hit.expiresAt) {
          setBestsellersError(null);
          setBestsellersLoading(false);
          setBestsellersData({ ...hit.data, fromCache: true });
          return;
        }
      }

      bestsellersAbortRef.current?.abort();
      const controller = new AbortController();
      bestsellersAbortRef.current = controller;
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, CLIENT_TIMEOUT_MS);

      setBestsellersLoading(true);
      setBestsellersError(null);

      try {
        const res = await fetch('/api/bestsellers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            categoryId,
            storeUrl: validation.normalizedUrl || '',
            forceRefresh,
          }),
          signal: controller.signal,
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            typeof json?.error === 'string'
              ? json.error
              : 'Não foi possível carregar os campeões de vendas.',
          );
        }

        const payload = json as BestsellersResponse;
        if (payload.items.length > 0) {
          bestsellersCacheRef.current.set(cacheKey, {
            data: payload,
            expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
          });
        }
        setBestsellersData(payload);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (timedOut) {
            setBestsellersError(
              'A busca ultrapassou o limite de 12 segundos. Clique em tentar novamente.',
            );
          }
          return;
        }
        setBestsellersError(
          err instanceof Error
            ? err.message
            : 'Falha de conexão ao consultar os campeões de vendas.',
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (bestsellersAbortRef.current === controller) {
          setBestsellersLoading(false);
        }
      }
    },
    [],
  );

  const runCheapestSearch = useCallback(
    async (queryText: string, customStoreUrl: string, forceRefresh = false) => {
      const validation = validateStoreUrl(customStoreUrl);
      if (!validation.valid) {
        setCheapestError(validation.error || 'Link de loja inválido.');
        return;
      }

      const trimmedQuery = queryText.trim();
      const targetDomain = validation.domain || 'mercadolivre.com.br';
      const cacheKey = normalizeCacheKey('cheapest', trimmedQuery, targetDomain);

      if (!forceRefresh) {
        const hit = cheapestCacheRef.current.get(cacheKey);
        if (hit && Date.now() < hit.expiresAt) {
          setCheapestError(null);
          setCheapestLoading(false);
          setCheapestData({ ...hit.data, fromCache: true });
          return;
        }
      }

      cheapestAbortRef.current?.abort();
      const controller = new AbortController();
      cheapestAbortRef.current = controller;
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, CLIENT_TIMEOUT_MS);

      setCheapestLoading(true);
      setCheapestError(null);

      try {
        const res = await fetch('/api/cheapest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: trimmedQuery,
            storeUrl: validation.normalizedUrl || '',
            forceRefresh,
          }),
          signal: controller.signal,
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            typeof json?.error === 'string'
              ? json.error
              : 'Não foi possível concluir a busca pelo menor preço.',
          );
        }

        const payload = json as CheapestSearchResponse;
        if (payload.totalCount > 0) {
          cheapestCacheRef.current.set(cacheKey, {
            data: payload,
            expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
          });
        }
        setCheapestData(payload);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (timedOut) {
            setCheapestError(
              'A busca ultrapassou o limite de 12 segundos. Tente novamente em instantes.',
            );
          }
          return;
        }
        setCheapestError(
          err instanceof Error
            ? err.message
            : 'Falha de conexão ao buscar anúncios do produto.',
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (cheapestAbortRef.current === controller) {
          setCheapestLoading(false);
        }
      }
    },
    [],
  );

  // Initial load for Bestsellers default category
  const hasLoadedInitialRef = useRef(false);
  useEffect(() => {
    if (!hasLoadedInitialRef.current) {
      hasLoadedInitialRef.current = true;
      void loadBestsellers(ML_CATEGORIES[0].id, '');
    }
    return () => {
      bestsellersAbortRef.current?.abort();
      cheapestAbortRef.current?.abort();
    };
  }, [loadBestsellers]);

  function handleCategorySelect(categoryId: string) {
    setSelectedCategoryId(categoryId);
    void loadBestsellers(categoryId, storeUrl);
  }

  function handleCompareFromBestseller(productTitle: string) {
    setSearchQuery(productTitle);
    setActiveTab('cheapest');
    void runCheapestSearch(productTitle, storeUrl);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#07080A] text-[#E6E8EC]">
      {/* Top Bar Contract: Single compact row, 3 balanced zones */}
      <header className="sticky top-0 z-30 border-b border-[#E6E8EC]/10 bg-[#07080A]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6 lg:px-8">
          <a
            href="#inicio"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('bestsellers');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display text-base font-semibold tracking-tight text-[#E6E8EC] sm:text-lg whitespace-nowrap shrink-0 truncate max-w-[215px] sm:max-w-none"
          >
            Radar <span className="text-[#D4AF37]">PVSR</span>
            <span className="hidden sm:inline text-[#9BA2B0] font-normal">
              {' '}— Campeões de Vendas
            </span>
          </a>

          <nav
            aria-label="Seções principais"
            className="hidden md:flex items-center gap-7"
          >
            <button
              type="button"
              onClick={() => setActiveTab('bestsellers')}
              aria-current={activeTab === 'bestsellers' ? 'page' : undefined}
              className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D4AF37] ${
                activeTab === 'bestsellers'
                  ? 'text-[#E8C96A]'
                  : 'text-[#9BA2B0] hover:text-[#E6E8EC]'
              }`}
            >
              O que mais vende
              {activeTab === 'bestsellers' && (
                <span className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-[#D4AF37]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cheapest')}
              aria-current={activeTab === 'cheapest' ? 'page' : undefined}
              className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D4AF37] ${
                activeTab === 'cheapest'
                  ? 'text-[#E8C96A]'
                  : 'text-[#9BA2B0] hover:text-[#E6E8EC]'
              }`}
            >
              Achar o mais barato
              {activeTab === 'cheapest' && (
                <span className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-[#D4AF37]" />
              )}
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                const nextTab: AppTab = activeTab === 'bestsellers' ? 'cheapest' : 'bestsellers';
                setActiveTab(nextTab);
                if (nextTab === 'cheapest') {
                  window.setTimeout(() => {
                    document.getElementById('product-search-input')?.focus();
                  }, 60);
                }
              }}
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#D4AF37]/45 bg-[#12141A] px-3.5 py-2 text-xs font-semibold text-[#E8C96A] transition-colors hover:bg-[#D4AF37] hover:text-[#07080A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {activeTab === 'bestsellers' ? 'Achar mais barato' : 'Ver campeões'}
            </button>
          </div>
        </div>
      </header>

      <main id="inicio" className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 sm:px-6 sm:pt-10 lg:px-8">
        {/* Mobile Tab Switcher (cleanly inside main flow to keep sticky header compact <= 15%) */}
        <div
          role="tablist"
          aria-label="Alternar seção"
          className="mb-6 grid grid-cols-2 gap-1 rounded-lg border border-[#E6E8EC]/10 bg-[#0E1014] p-1 md:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bestsellers'}
            onClick={() => setActiveTab('bestsellers')}
            className={`min-h-[44px] rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'bestsellers'
                ? 'bg-[#171A21] text-[#E8C96A]'
                : 'text-[#9BA2B0] hover:text-[#E6E8EC]'
            }`}
          >
            O que mais vende
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cheapest'}
            onClick={() => setActiveTab('cheapest')}
            className={`min-h-[44px] rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'cheapest'
                ? 'bg-[#171A21] text-[#E8C96A]'
                : 'text-[#9BA2B0] hover:text-[#E6E8EC]'
            }`}
          >
            Achar o mais barato
          </button>
        </div>

        {activeTab === 'bestsellers' ? (
          <BestsellersView
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={handleCategorySelect}
            storeUrl={storeUrl}
            onStoreUrlChange={setStoreUrl}
            loading={bestsellersLoading}
            error={bestsellersError}
            data={bestsellersData}
            onRefresh={() => void loadBestsellers(selectedCategoryId, storeUrl, true)}
            onCancel={() => {
              bestsellersAbortRef.current?.abort();
              setBestsellersLoading(false);
            }}
            onCompareProduct={handleCompareFromBestseller}
          />
        ) : (
          <CheapestView
            query={searchQuery}
            onQueryChange={setSearchQuery}
            storeUrl={storeUrl}
            onStoreUrlChange={setStoreUrl}
            loading={cheapestLoading}
            error={cheapestError}
            data={cheapestData}
            onSearch={(q) => void runCheapestSearch(q ?? searchQuery, storeUrl)}
            onCancel={() => {
              cheapestAbortRef.current?.abort();
              setCheapestLoading(false);
            }}
          />
        )}
      </main>

      <Footer />
    </div>
  );
}
