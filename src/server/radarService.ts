import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';
import {
  ML_CATEGORIES,
  type BestsellerItem,
  type BestsellersResponse,
  type CheapestListingItem,
  type CheapestSearchResponse,
  type GroundedSource,
} from '../types/radar.js';
import {
  NOT_DISCLOSED,
  analyzeCheapestListings,
  deduplicateSources,
  extractBuscapeHitsFromHtml,
  extractJsonPayload,
  matchMerchantFilterForDomain,
  matchesQueryRelevance,
  normalizeBestsellerItem,
  normalizeCacheKey,
  normalizeCheapestItem,
  parseBuscapeHit,
  parseJsonLdProductsFromHtml,
  parseMercadoLibreApiItem,
  type MlApiSearchResult,
  type RawBestsellerInput,
  type RawCheapestInput,
  validateStoreUrl,
} from '../utils/radarLogic.js';
import { SearchCache } from './searchCache.js';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// 20-minute TTL in-memory server cache with concurrent request deduplication
const bestsellersCache = new SearchCache<BestsellersResponse>(20 * 60 * 1000, 150);
const cheapestCache = new SearchCache<CheapestSearchResponse>(20 * 60 * 1000, 250);

// Circuit breaker for Mercado Livre unauthenticated API when blocked by PolicyAgent (401/403)
let mlApiBlockedUntil = 0;
let mlApiBlockedDetail: string | null = null;

const ML_CATEGORY_IDS: Record<string, string> = {
  destaques: 'MLB1051',
  eletronicos: 'MLB1000',
  celulares: 'MLB1051',
  casa: 'MLB1574',
  eletrodomesticos: 'MLB5726',
  beleza: 'MLB1246',
  informatica: 'MLB1648',
  ferramentas: 'MLB263532',
  esportes: 'MLB1276',
};

const BUSCAPE_CATEGORY_PATHS: Record<string, string[]> = {
  destaques: ['/celular', '/tv', '/fritadeira'],
  eletronicos: ['/fone-de-ouvido-e-headset', '/tv'],
  celulares: ['/celular'],
  casa: ['/fritadeira'],
  eletrodomesticos: ['/geladeira'],
  beleza: ['/perfume'],
  informatica: ['/notebook'],
  ferramentas: ['/search?q=parafusadeira+furadeira'],
  esportes: ['/tenis'],
};

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 6500,
      },
    });
  }
  return cachedClient;
}

export class ServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'ServiceError';
    this.statusCode = statusCode;
  }
}

function isPrivateIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:169.254.') ||
      lower.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }
  return false;
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs: number,
  options: { maxBytes?: number; headers?: Record<string, string>; allowRedirects?: boolean } = {},
): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const maxBytes = options.maxBytes ?? 900_000;

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: options.allowRedirects === false ? 'manual' : 'follow',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'pt-BR,pt;q=0.9',
        ...(options.headers ?? {}),
      },
    });

    if (!res.body) {
      return { ok: res.ok, status: res.status, text: '' };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.slice(0, Math.max(0, value.byteLength - (total - maxBytes))));
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
      }
    }

    const text = Buffer.concat(chunks).toString('utf-8');
    return { ok: res.ok, status: res.status, text };
  } finally {
    clearTimeout(timer);
  }
}

async function tryMercadoLibrePublicApi(
  url: string,
  categoryLabel: string,
): Promise<{
  bestsellers: BestsellerItem[];
  cheapest: CheapestListingItem[];
  blockedReason: string | null;
}> {
  if (Date.now() < mlApiBlockedUntil) {
    return {
      bestsellers: [],
      cheapest: [],
      blockedReason: mlApiBlockedDetail,
    };
  }

  try {
    const res = await fetchTextWithTimeout(url, 2200, {
      maxBytes: 350_000,
      headers: { Accept: 'application/json' },
    });

    if (res.status === 401 || res.status === 403) {
      let code = `HTTP ${res.status}`;
      try {
        const parsedErr = JSON.parse(res.text) as { code?: string; error?: string };
        if (parsedErr.code || parsedErr.error) {
          code = `HTTP ${res.status} (${parsedErr.code || parsedErr.error})`;
        }
      } catch {
        // ignore
      }
      mlApiBlockedUntil = Date.now() + 10 * 60 * 1000;
      mlApiBlockedDetail = code;
      return { bestsellers: [], cheapest: [], blockedReason: code };
    }

    if (!res.ok) {
      return { bestsellers: [], cheapest: [], blockedReason: `HTTP ${res.status}` };
    }

    const data = JSON.parse(res.text) as { results?: MlApiSearchResult[] };
    const results = Array.isArray(data?.results) ? data.results : [];
    const bestsellers: BestsellerItem[] = [];
    const cheapest: CheapestListingItem[] = [];

    for (let i = 0; i < results.length; i++) {
      const parsed = parseMercadoLibreApiItem(results[i], i, categoryLabel);
      if (!parsed) continue;
      bestsellers.push(parsed.bestseller);
      cheapest.push(parsed.cheapest);
    }

    return { bestsellers, cheapest, blockedReason: null };
  } catch {
    return { bestsellers: [], cheapest: [], blockedReason: 'timeout na API do Mercado Livre' };
  }
}

async function fetchBuscapePath(pathOrQuery: string): Promise<{
  url: string;
  hits: ReturnType<typeof extractBuscapeHitsFromHtml>;
}> {
  const url = `https://www.buscape.com.br${pathOrQuery}`;
  try {
    const res = await fetchTextWithTimeout(url, 5000, {
      maxBytes: 1_200_000,
      headers: { Accept: 'text/html' },
    });
    if (!res.ok) return { url, hits: [] };
    return { url, hits: extractBuscapeHitsFromHtml(res.text) };
  } catch {
    return { url, hits: [] };
  }
}

async function fetchCustomStoreJsonLd(
  normalizedUrl: string,
  query?: string,
): Promise<{ items: CheapestListingItem[]; sourceUrl: string } | null> {
  try {
    const parsed = new URL(normalizedUrl);
    const records = await dns.lookup(parsed.hostname, { all: true });
    if (!records.length || records.some((rec) => isPrivateIpAddress(rec.address))) {
      return null;
    }

    const res = await fetchTextWithTimeout(normalizedUrl, 4000, {
      maxBytes: 400_000,
      allowRedirects: false,
      headers: { Accept: 'text/html' },
    });
    if (!res.ok || !res.text) return null;

    let items = parseJsonLdProductsFromHtml(res.text, normalizedUrl);
    if (query && items.length > 1) {
      const relevant = items.filter((item) => matchesQueryRelevance(item.title, query));
      if (relevant.length > 0) items = relevant;
    }
    return { items, sourceUrl: normalizedUrl };
  } catch {
    return null;
  }
}

interface RawGeminiListPayload<T> {
  items?: T[];
  note?: string;
}

function extractGroundedSources(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): GroundedSource[] {
  const sources: GroundedSource[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url) {
              sources.push({ url: ann.url, title: ann.title || ann.url });
            }
          }
        }
      }
    }
  }
  return deduplicateSources(sources);
}

/**
 * Rare, lightweight single-shot Gemini fallback ONLY when public sources return 0 items.
 * Strictly max 1 call, zero retries, gemini-3.5-flash-lite, hard 7s timeout.
 */
async function callSingleShotLightGemini(
  prompt: string,
): Promise<{ text: string; sources: GroundedSource[] } | { error: string; status: number }> {
  const ai = getGeminiClient();
  if (!ai) {
    return { error: 'Serviço de IA indisponível no servidor.', status: 503 };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), 7000);
    });

    const interaction = await Promise.race([
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          `Retorne APENAS JSON válido com dados reais encontrados na busca. Nunca invente preço, vendas, frete, foto, vendedor ou link. Campos ausentes devem ser exatamente "${NOT_DISCLOSED}". Se não achar dado confiável, retorne {"items":[],"note":"Nenhum dado confiável encontrado."}.`,
        tools: [{ type: 'google_search' }],
        generation_config: {
          thinking_level: 'minimal',
          max_output_tokens: 750,
        },
        store: false,
      }),
      timeoutPromise,
    ]);

    return {
      text: interaction.output_text ?? '',
      sources: extractGroundedSources(
        interaction as Parameters<typeof extractGroundedSources>[0],
      ),
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('GEMINI_TIMEOUT') || msg.includes('AbortError') || msg.includes('timeout')) {
      return {
        error: 'A consulta complementar da IA excedeu o tempo limite de 7s. Tente novamente.',
        status: 504,
      };
    }
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      return {
        error: 'Cota temporária da IA atingida para este site específico (429). Tente outro site ou aguarde alguns instantes.',
        status: 429,
      };
    }
    return {
      error: 'Não foi possível consultar esse site específico agora.',
      status: 502,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchBestsellers(params: {
  categoryId?: string;
  storeUrl?: string;
  forceRefresh?: boolean;
}): Promise<BestsellersResponse> {
  const categoryObj =
    ML_CATEGORIES.find((c) => c.id === params.categoryId) ?? ML_CATEGORIES[0];

  const storeValidation = validateStoreUrl(params.storeUrl);
  if (!storeValidation.valid) {
    throw new ServiceError(storeValidation.error || 'Link de loja inválido.', 400);
  }

  const isCustomStore = Boolean(storeValidation.domain);
  const targetDomain = storeValidation.domain || 'mercadolivre.com.br';
  const cacheKey = normalizeCacheKey('bestsellers', categoryObj.id, targetDomain);

  const { value, fromCache } = await bestsellersCache.getOrFetch(
    cacheKey,
    async () => {
      let mlBlockedReason: string | null = null;

      // 1. Primary without AI: Try Mercado Livre Public API when targeting Mercado Livre
      if (!isCustomStore || targetDomain.includes('mercadolivre.com')) {
        const mlCatId = ML_CATEGORY_IDS[categoryObj.id] || 'MLB1000';
        const mlUrl = `https://api.mercadolibre.com/sites/MLB/search?category=${mlCatId}&sort=sold_quantity_desc&limit=12`;
        const mlRes = await tryMercadoLibrePublicApi(mlUrl, categoryObj.label);
        mlBlockedReason = mlRes.blockedReason;

        if (mlRes.bestsellers.length > 0) {
          return {
            category: categoryObj.label,
            storeDomain: 'mercadolivre.com.br',
            searchedAt: new Date().toISOString(),
            items: mlRes.bestsellers.slice(0, 12),
            sources: [{ url: mlUrl, title: 'API Pública Mercado Livre Brasil' }],
            note: null,
            sourceLabel: 'Mercado Livre (API pública)',
          };
        }
      }

      // 2. Fast Real Public Catalog without AI (Buscapé Brazil SSR catalog ~500ms)
      const merchantFilter = isCustomStore
        ? matchMerchantFilterForDomain(storeValidation.domain)
        : null;

      if (!isCustomStore || merchantFilter) {
        const paths = BUSCAPE_CATEGORY_PATHS[categoryObj.id] || ['/celular'];
        const responses = await Promise.all(paths.map((p) => fetchBuscapePath(p)));
        const sources: GroundedSource[] = [];
        const collected: Array<{ item: BestsellerItem; score: number }> = [];
        const seen = new Set<string>();

        for (const r of responses) {
          if (r.hits.length > 0) {
            sources.push({ url: r.url, title: `Catálogo público (${categoryObj.label})` });
          }
          for (let i = 0; i < r.hits.length; i++) {
            const parsed = parseBuscapeHit(r.hits[i], i, categoryObj.label, merchantFilter);
            if (!parsed) continue;
            const key = parsed.bestseller.url.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            collected.push({ item: parsed.bestseller, score: parsed.popularityScore });
          }
        }

        if (collected.length > 0) {
          if (categoryObj.id === 'destaques') {
            collected.sort((a, b) => b.score - a.score);
          }
          const items = collected.slice(0, 12).map((entry, idx) => ({
            ...entry.item,
            rankLabel: `#${idx + 1} em destaque`,
          }));

          const note = !isCustomStore && mlBlockedReason
            ? `A API pública do Mercado Livre bloqueou consultas sem token neste servidor (${mlBlockedReason}). Exibindo produtos reais em destaque do catálogo público brasileiro (Buscapé) sem uso de IA; quantidade de vendidos permanece como "não divulgado".`
            : null;

          return {
            category: categoryObj.label,
            storeDomain: isCustomStore ? targetDomain : 'buscape.com.br (lojas BR)',
            searchedAt: new Date().toISOString(),
            items,
            sources: deduplicateSources(sources),
            note,
            sourceLabel: 'Catálogo público brasileiro (sem IA)',
          };
        }
      }

      // 3. Direct safe JSON-LD fetch for custom store link
      if (isCustomStore && storeValidation.normalizedUrl) {
        const direct = await fetchCustomStoreJsonLd(storeValidation.normalizedUrl);
        if (direct && direct.items.length > 0) {
          const items: BestsellerItem[] = direct.items.slice(0, 12).map((ch, idx) => ({
            id: `dir-bs-${idx}-${ch.id}`,
            title: ch.title,
            category: categoryObj.label,
            price: ch.price,
            priceText: ch.priceText,
            soldText: NOT_DISCLOSED,
            seller: ch.seller,
            imageUrl: ch.imageUrl,
            url: ch.url,
            storeName: ch.storeName,
            rankLabel: null,
          }));
          return {
            category: categoryObj.label,
            storeDomain: targetDomain,
            searchedAt: new Date().toISOString(),
            items,
            sources: [{ url: direct.sourceUrl, title: targetDomain }],
            note: 'Produtos lidos diretamente dos metadados públicos da página informada.',
            sourceLabel: `${targetDomain} (leitura direta)`,
          };
        }
      }

      // 4. Rare single-shot lightweight Gemini fallback (only for unindexed custom stores)
      const prompt = `Liste até 6 produtos reais em destaque no site ${storeValidation.normalizedUrl || targetDomain} na categoria "${categoryObj.label}". JSON: {"items":[{"title":"","price":0,"priceText":"","soldText":"não divulgado","seller":"","imageUrl":null,"url":"","storeName":"${targetDomain}","rankLabel":null}],"note":null}`;
      const gem = await callSingleShotLightGemini(prompt);
      if ('error' in gem) {
        throw new ServiceError(gem.error, gem.status);
      }

      const parsed = extractJsonPayload<RawGeminiListPayload<RawBestsellerInput>>(gem.text);
      const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
      const items: BestsellerItem[] = [];
      const seen = new Set<string>();
      for (let i = 0; i < rawItems.length; i++) {
        const norm = normalizeBestsellerItem(rawItems[i], i, categoryObj.label);
        if (!norm || seen.has(norm.url.toLowerCase())) continue;
        seen.add(norm.url.toLowerCase());
        items.push(norm);
      }

      return {
        category: categoryObj.label,
        storeDomain: targetDomain,
        searchedAt: new Date().toISOString(),
        items,
        sources: gem.sources,
        note: parsed?.note || null,
        sourceLabel: 'Consulta complementar IA',
      };
    },
    {
      forceRefresh: params.forceRefresh,
      shouldCache: (res) => res.items.length > 0,
    },
  );

  return {
    ...value,
    fromCache,
  };
}

export async function searchCheapestListings(params: {
  query: string;
  storeUrl?: string;
  forceRefresh?: boolean;
}): Promise<CheapestSearchResponse> {
  const cleanQuery = (params.query ?? '').trim().replace(/\s+/g, ' ');
  if (cleanQuery.length < 2) {
    throw new ServiceError('Digite pelo menos 2 caracteres com o nome do produto para buscar.', 400);
  }
  if (cleanQuery.length > 160) {
    throw new ServiceError('A busca deve ter no máximo 160 caracteres.', 400);
  }

  const storeValidation = validateStoreUrl(params.storeUrl);
  if (!storeValidation.valid) {
    throw new ServiceError(storeValidation.error || 'Link de loja inválido.', 400);
  }

  const isCustomStore = Boolean(storeValidation.domain);
  const targetDomain = storeValidation.domain || 'mercadolivre.com.br';
  const cacheKey = normalizeCacheKey('cheapest', cleanQuery, targetDomain);

  const { value, fromCache } = await cheapestCache.getOrFetch(
    cacheKey,
    async () => {
      let mlBlockedReason: string | null = null;

      // 1. Primary without AI: Try Mercado Livre Public API sorted by price_asc
      if (!isCustomStore || targetDomain.includes('mercadolivre.com')) {
        const mlUrl = `https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(cleanQuery)}&sort=price_asc&limit=18`;
        const mlRes = await tryMercadoLibrePublicApi(mlUrl, 'Busca');
        mlBlockedReason = mlRes.blockedReason;

        if (mlRes.cheapest.length > 0) {
          const analysis = analyzeCheapestListings(mlRes.cheapest);
          return {
            query: cleanQuery,
            storeDomain: 'mercadolivre.com.br',
            searchedAt: new Date().toISOString(),
            ...analysis,
            sources: [{ url: mlUrl, title: `Busca pública Mercado Livre: ${cleanQuery}` }],
            note: null,
            sourceLabel: 'Mercado Livre (API pública)',
          };
        }
      }

      // 2. Fast Real Public Catalog without AI (Buscapé Brazil SSR search ~600ms)
      const merchantFilter = isCustomStore
        ? matchMerchantFilterForDomain(storeValidation.domain)
        : null;

      if (!isCustomStore || merchantFilter) {
        const [mainSearch, usedSearch] = await Promise.all([
          fetchBuscapePath(`/search?q=${encodeURIComponent(cleanQuery)}`),
          fetchBuscapePath(`/search?q=${encodeURIComponent(`${cleanQuery} usado`)}`),
        ]);

        const allParsed: CheapestListingItem[] = [];
        const sources: GroundedSource[] = [];

        if (mainSearch.hits.length > 0) {
          sources.push({ url: mainSearch.url, title: `Busca pública: ${cleanQuery}` });
        }
        if (usedSearch.hits.length > 0) {
          sources.push({ url: usedSearch.url, title: `Busca usados: ${cleanQuery}` });
        }

        const combinedRaw = [...mainSearch.hits, ...usedSearch.hits];
        for (let i = 0; i < combinedRaw.length; i++) {
          const parsed = parseBuscapeHit(combinedRaw[i], i, 'Busca', merchantFilter);
          if (!parsed) continue;
          allParsed.push(parsed.cheapest);
        }

        // Keep relevant matches to avoid unrelated cheap cables/adapters skewing average
        const relevant = allParsed.filter((item) => matchesQueryRelevance(item.title, cleanQuery));
        const finalPool = relevant.length >= 2 ? relevant : allParsed;

        if (finalPool.length > 0) {
          const analysis = analyzeCheapestListings(finalPool.slice(0, 24));
          const note = !isCustomStore && mlBlockedReason
            ? `A API pública do Mercado Livre bloqueou consultas sem token neste servidor (${mlBlockedReason}). Exibindo anúncios reais do catálogo público brasileiro (Buscapé) ordenados por menor preço, sem uso de IA.`
            : null;

          return {
            query: cleanQuery,
            storeDomain: isCustomStore ? targetDomain : 'buscape.com.br (lojas BR)',
            searchedAt: new Date().toISOString(),
            ...analysis,
            sources: deduplicateSources(sources),
            note,
            sourceLabel: 'Catálogo público brasileiro (sem IA)',
          };
        }
      }

      // 3. Direct safe JSON-LD fetch for custom store link
      if (isCustomStore && storeValidation.normalizedUrl) {
        const direct = await fetchCustomStoreJsonLd(storeValidation.normalizedUrl, cleanQuery);
        if (direct && direct.items.length > 0) {
          const analysis = analyzeCheapestListings(direct.items.slice(0, 16));
          return {
            query: cleanQuery,
            storeDomain: targetDomain,
            searchedAt: new Date().toISOString(),
            ...analysis,
            sources: [{ url: direct.sourceUrl, title: targetDomain }],
            note: 'Anúncios lidos diretamente dos metadados públicos do endereço informado.',
            sourceLabel: `${targetDomain} (leitura direta)`,
          };
        }
      }

      // 4. Rare single-shot lightweight Gemini fallback (max 1 call, 7s timeout)
      const prompt = `Encontre até 6 anúncios reais de "${cleanQuery}" no site ${storeValidation.normalizedUrl || targetDomain}. Separe condition em "novo", "usado" ou "${NOT_DISCLOSED}". JSON: {"items":[{"title":"","price":0,"priceText":"","shippingText":"não divulgado","condition":"novo","seller":"não divulgado","imageUrl":null,"url":"","storeName":"${targetDomain}"}],"note":null}`;
      const gem = await callSingleShotLightGemini(prompt);
      if ('error' in gem) {
        throw new ServiceError(gem.error, gem.status);
      }

      const parsed = extractJsonPayload<RawGeminiListPayload<RawCheapestInput>>(gem.text);
      const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
      const normalized: CheapestListingItem[] = [];
      for (let i = 0; i < rawItems.length; i++) {
        const item = normalizeCheapestItem(rawItems[i], i);
        if (item) normalized.push(item);
      }

      const analysis = analyzeCheapestListings(normalized);
      return {
        query: cleanQuery,
        storeDomain: targetDomain,
        searchedAt: new Date().toISOString(),
        ...analysis,
        sources: gem.sources,
        note: parsed?.note || null,
        sourceLabel: 'Consulta complementar IA',
      };
    },
    {
      forceRefresh: params.forceRefresh,
      shouldCache: (res) => res.totalCount > 0,
    },
  );

  return {
    ...value,
    fromCache,
  };
}
