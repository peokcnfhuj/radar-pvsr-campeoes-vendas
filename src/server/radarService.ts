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
  type ItemCondition,
} from '../types/radar.js';
import {
  NOT_DISCLOSED,
  analyzeCheapestListings,
  deduplicateSources,
  extractBuscapeHitsFromHtml,
  extractJsonPayload,
  isMercadoLibreChallengeHtml,
  matchMerchantFilterForDomain,
  matchesQueryRelevance,
  normalizeBestsellerItem,
  normalizeCacheKey,
  normalizeCheapestItem,
  parseAmazonBrSearchHtml,
  parseBuscapeHit,
  parseJsonLdProductsFromHtml,
  parseMercadoLibreProductMetaHtml,
  parseMercadoLibrePublicHtml,
  toMercadoLibreSlug,
  type ParsedMarketplaceListing,
  type RawBestsellerInput,
  type RawCheapestInput,
  validateStoreUrl,
} from '../utils/radarLogic.js';
import { SearchCache } from './searchCache.js';

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Sec-CH-UA': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  'Sec-CH-UA-Mobile': '?0',
  'Sec-CH-UA-Platform': '"Windows"',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'same-site',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
};

// 20-minute TTL in-memory server cache with concurrent request deduplication
const bestsellersCache = new SearchCache<BestsellersResponse>(20 * 60 * 1000, 150);
const cheapestCache = new SearchCache<CheapestSearchResponse>(20 * 60 * 1000, 250);

// Silent short-lived circuit breaker when public ML HTML routes redirect to account-verification on this IP
let mlHtmlChallengeUntil = 0;

// Public Mercado Livre HTML category routes (no API, no token)
const ML_PUBLIC_BESTSELLER_URLS: Record<string, string[]> = {
  destaques: [
    'https://www.mercadolivre.com.br/mais-vendidos',
    'https://www.mercadolivre.com.br/mais-vendidos/MLB1051',
  ],
  eletronicos: [
    'https://www.mercadolivre.com.br/mais-vendidos/MLB1000',
    'https://lista.mercadolivre.com.br/eletronicos-audio-video/',
  ],
  celulares: [
    'https://www.mercadolivre.com.br/mais-vendidos/MLB1051',
    'https://lista.mercadolivre.com.br/celulares-telefones/celulares-smartphones/',
  ],
  casa: [
    'https://www.mercadolivre.com.br/mais-vendidos/MLB1574',
    'https://lista.mercadolivre.com.br/casa-moveis-decoracao/',
  ],
  eletrodomesticos: [
    'https://www.mercadolivre.com.br/mais-vendidos/MLB5726',
    'https://lista.mercadolivre.com.br/eletrodomesticos/',
  ],
  beleza: [
    'https://www.mercadolivre.com.br/mais-vendidos/MLB1246',
    'https://lista.mercadolivre.com.br/beleza-cuidado-pessoal/',
  ],
  informatica: [
    'https://www.mercadolivre.com.br/mais-vendidos/MLB1648',
    'https://lista.mercadolivre.com.br/informatica/',
  ],
  ferramentas: [
    'https://www.mercadolivre.com.br/mais-vendidos/MLB263532',
    'https://lista.mercadolivre.com.br/ferramentas/',
  ],
  esportes: [
    'https://www.mercadolivre.com.br/mais-vendidos/MLB1276',
    'https://lista.mercadolivre.com.br/esportes-fitness/',
  ],
};

// Public Amazon Brasil popularity queries per category (returns real disclosed monthly sales counts)
const AMAZON_BESTSELLER_QUERIES: Record<string, string[]> = {
  destaques: ['creatina', 'protetor solar', 'fone bluetooth'],
  eletronicos: ['fone bluetooth', 'caixa de som bluetooth'],
  celulares: ['smartphone celular', 'carregador turbo'],
  casa: ['garrafa termica', 'jogo de panelas'],
  eletrodomesticos: ['air fryer', 'liquidificador'],
  beleza: ['protetor solar', 'shampoo'],
  informatica: ['mouse sem fio', 'ssd teclado'],
  ferramentas: ['parafusadeira furadeira', 'kit ferramentas'],
  esportes: ['creatina', 'whey protein'],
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
): Promise<{ ok: boolean; status: number; finalUrl: string; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const maxBytes = options.maxBytes ?? 1_400_000;

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: options.allowRedirects === false ? 'manual' : 'follow',
      headers: {
        ...BROWSER_HEADERS,
        ...(options.headers ?? {}),
      },
    });

    if (!res.body) {
      return { ok: res.ok, status: res.status, finalUrl: res.url || url, text: '' };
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
    return { ok: res.ok, status: res.status, finalUrl: res.url || url, text };
  } finally {
    clearTimeout(timer);
  }
}

async function openMercadoLibreVisitorCookies(): Promise<string> {
  const jar = new Map<string, string>();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch('https://www.mercadolivre.com.br/', {
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        ...BROWSER_HEADERS,
        'Sec-Fetch-Site': 'none',
      },
    });
    const setCookies =
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) {
        jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }
  } catch {
    // ignore bootstrap timeout
  } finally {
    clearTimeout(timer);
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

/**
 * Fetches public Mercado Livre HTML pages directly (NO API, NO TOKEN)
 * using a visitor cookie session, Chrome pt-BR headers, and multiple public routes.
 */
async function tryMercadoLibrePublicHtmlRoutes(
  urls: Array<{ url: string; forcedCondition?: ItemCondition }>,
  categoryLabel: string,
): Promise<{ items: ParsedMarketplaceListing[]; sources: GroundedSource[] }> {
  if (Date.now() < mlHtmlChallengeUntil) {
    return { items: [], sources: [] };
  }

  const cookieHeader = await openMercadoLibreVisitorCookies();
  let challengeCount = 0;
  const collected: ParsedMarketplaceListing[] = [];
  const sources: GroundedSource[] = [];
  const seenUrls = new Set<string>();

  for (const target of urls) {
    try {
      const res = await fetchTextWithTimeout(target.url, 2200, {
        maxBytes: 1_200_000,
        headers: {
          Referer: 'https://www.mercadolivre.com.br/',
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
      });

      const hitChallenge =
        !res.ok ||
        res.finalUrl.includes('account-verification') ||
        isMercadoLibreChallengeHtml(res.text);

      if (hitChallenge) {
        challengeCount += 1;
        continue;
      }

      let parsed = parseMercadoLibrePublicHtml(
        res.text,
        categoryLabel,
        target.forcedCondition,
      );
      if (parsed.length === 0) {
        const single = parseMercadoLibreProductMetaHtml(res.text, res.finalUrl || target.url, categoryLabel);
        if (single) parsed = [single];
      }

      if (parsed.length > 0) {
        sources.push({ url: target.url, title: `Mercado Livre (${categoryLabel})` });
        for (const entry of parsed) {
          const key = entry.cheapest.url.toLowerCase();
          if (seenUrls.has(key)) continue;
          seenUrls.add(key);
          collected.push(entry);
        }
      }
    } catch {
      challengeCount += 1;
    }
  }

  if (collected.length === 0 && challengeCount >= urls.length) {
    mlHtmlChallengeUntil = Date.now() + 10 * 60 * 1000;
  }

  return { items: collected, sources: deduplicateSources(sources) };
}

async function fetchAmazonBrSearch(
  query: string,
  sort: 'exact-aware-popularity-rank' | 'price-asc-rank',
  categoryLabel: string,
  forcedCondition?: ItemCondition,
): Promise<{ url: string; items: ParsedMarketplaceListing[] }> {
  const url = `https://www.amazon.com.br/s?k=${encodeURIComponent(query)}&s=${sort}`;
  try {
    const res = await fetchTextWithTimeout(url, 4800, {
      maxBytes: 1_800_000,
    });
    if (!res.ok || !res.text) return { url, items: [] };
    return {
      url,
      items: parseAmazonBrSearchHtml(res.text, categoryLabel, forcedCondition),
    };
  } catch {
    return { url, items: [] };
  }
}

async function fetchBuscapePath(pathOrQuery: string): Promise<{
  url: string;
  hits: ReturnType<typeof extractBuscapeHitsFromHtml>;
}> {
  const url = `https://www.buscape.com.br${pathOrQuery}`;
  try {
    const res = await fetchTextWithTimeout(url, 4500, {
      maxBytes: 1_200_000,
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
 * Rare, lightweight single-shot Gemini fallback ONLY when all public HTML sources return 0 items.
 * Strictly max 1 call, zero retries, gemini-3.5-flash-lite, hard 7s timeout.
 */
async function callSingleShotLightGemini(
  prompt: string,
): Promise<{ text: string; sources: GroundedSource[] } | { error: string; status: number }> {
  const ai = getGeminiClient();
  if (!ai) {
    return { error: 'Serviço complementar indisponível no momento.', status: 503 };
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
          `Retorne APENAS JSON válido com dados reais encontrados na busca. Nunca invente preço, vendas, frete, foto, vendedor ou link. Campos ausentes devem ser exatamente "${NOT_DISCLOSED}". Se não achar dado confiável, retorne {"items":[],"note":null}.`,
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
        error: 'A consulta demorou mais que o esperado. Tente novamente em instantes.',
        status: 504,
      };
    }
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      return {
        error: 'Muitas consultas simultâneas para esse site específico. Tente novamente em alguns segundos.',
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

/**
 * Ranks bestseller items strictly by disclosed sold count (highest -> lowest).
 * Items WITHOUT a disclosed sold count are NEVER promoted as #1/#2 champions.
 */
function rankChampionsByDisclosedSales(
  entries: ParsedMarketplaceListing[],
  limit = 12,
): BestsellerItem[] {
  const seen = new Set<string>();
  const withDisclosedSales: ParsedMarketplaceListing[] = [];

  for (const entry of entries) {
    const key = entry.bestseller.url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (entry.soldCount > 0 && entry.bestseller.soldText !== NOT_DISCLOSED) {
      withDisclosedSales.push(entry);
    }
  }

  withDisclosedSales.sort((a, b) => {
    if (b.soldCount !== a.soldCount) return b.soldCount - a.soldCount;
    // Secondary tie-breaker: items with photo first
    const aHasImg = a.bestseller.imageUrl ? 1 : 0;
    const bHasImg = b.bestseller.imageUrl ? 1 : 0;
    return bHasImg - aHasImg;
  });

  return withDisclosedSales.slice(0, limit).map((entry, idx) => ({
    ...entry.bestseller,
    rankLabel: `#${idx + 1} mais vendido`,
  }));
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
      // 1. Primary: Read public Mercado Livre HTML pages directly (NO API, NO TOKEN)
      if (!isCustomStore || targetDomain.includes('mercadolivre.com')) {
        const mlUrls = (ML_PUBLIC_BESTSELLER_URLS[categoryObj.id] ?? ML_PUBLIC_BESTSELLER_URLS.destaques)
          .map((url) => ({ url }));
        const mlRes = await tryMercadoLibrePublicHtmlRoutes(mlUrls, categoryObj.label);
        const mlChampions = rankChampionsByDisclosedSales(mlRes.items, 12);

        if (mlChampions.length > 0) {
          return {
            category: categoryObj.label,
            storeDomain: 'mercadolivre.com.br',
            searchedAt: new Date().toISOString(),
            items: mlChampions,
            sources: mlRes.sources,
            note: null,
            sourceLabel: 'Mercado Livre Brasil',
          };
        }
      }

      // 2. Public HTML Marketplace Champions with REAL disclosed sales counts (sorted highest -> lowest)
      // Used seamlessly when targeting Amazon Brasil OR as silent complement when ML HTML is unavailable.
      if (!isCustomStore || targetDomain.includes('amazon.com')) {
        const queries = AMAZON_BESTSELLER_QUERIES[categoryObj.id] ?? AMAZON_BESTSELLER_QUERIES.destaques;
        const responses = await Promise.all(
          queries.map((q) => fetchAmazonBrSearch(q, 'exact-aware-popularity-rank', categoryObj.label)),
        );

        const allListings: ParsedMarketplaceListing[] = [];
        const sources: GroundedSource[] = [];
        for (const r of responses) {
          if (r.items.length > 0) {
            sources.push({ url: r.url, title: `Mais vendidos (${categoryObj.label})` });
            allListings.push(...r.items);
          }
        }

        const rankedChampions = rankChampionsByDisclosedSales(allListings, 12);
        if (rankedChampions.length > 0) {
          return {
            category: categoryObj.label,
            storeDomain: 'amazon.com.br',
            searchedAt: new Date().toISOString(),
            items: rankedChampions,
            sources: deduplicateSources(sources),
            note: null,
            sourceLabel: 'Ranking por vendas divulgadas',
          };
        }
      }

      // 3. Custom store link: Buscapé merchant catalog (without fake #1 champion rank since sold count isn't disclosed)
      const merchantFilter = isCustomStore
        ? matchMerchantFilterForDomain(storeValidation.domain)
        : null;

      if (isCustomStore && merchantFilter) {
        const paths = BUSCAPE_CATEGORY_PATHS[categoryObj.id] || ['/celular'];
        const responses = await Promise.all(paths.map((p) => fetchBuscapePath(p)));
        const sources: GroundedSource[] = [];
        const items: BestsellerItem[] = [];
        const seen = new Set<string>();

        for (const r of responses) {
          if (r.hits.length > 0) {
            sources.push({ url: r.url, title: `Catálogo (${categoryObj.label})` });
          }
          for (let i = 0; i < r.hits.length; i++) {
            const parsed = parseBuscapeHit(r.hits[i], i, categoryObj.label, merchantFilter);
            if (!parsed) continue;
            const key = parsed.bestseller.url.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            items.push({
              ...parsed.bestseller,
              // Never pretend an item without disclosed sales is a #1 champion
              rankLabel: null,
            });
          }
        }

        if (items.length > 0) {
          return {
            category: categoryObj.label,
            storeDomain: targetDomain,
            searchedAt: new Date().toISOString(),
            items: items.slice(0, 12),
            sources: deduplicateSources(sources),
            note: null,
            sourceLabel: targetDomain,
          };
        }
      }

      // 4. Direct safe JSON-LD fetch for arbitrary custom store link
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
            note: null,
            sourceLabel: targetDomain,
          };
        }
      }

      // 5. Rare single-shot lightweight Gemini fallback (only for unindexed custom stores)
      const prompt = `Liste até 6 produtos reais mais vendidos no site ${storeValidation.normalizedUrl || targetDomain} na categoria "${categoryObj.label}". Só informe soldText quando houver número de vendas divulgado na página (senão "${NOT_DISCLOSED}"). JSON: {"items":[{"title":"","price":0,"priceText":"","soldText":"não divulgado","seller":"","imageUrl":null,"url":"","storeName":"${targetDomain}","rankLabel":null}],"note":null}`;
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
        items.push({
          ...norm,
          rankLabel: norm.soldText === NOT_DISCLOSED ? null : norm.rankLabel,
        });
      }

      return {
        category: categoryObj.label,
        storeDomain: targetDomain,
        searchedAt: new Date().toISOString(),
        items,
        sources: gem.sources,
        note: null,
        sourceLabel: targetDomain,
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
      // 1. Primary: Read public Mercado Livre list HTML pages directly (NO API, NO TOKEN)
      if (!isCustomStore || targetDomain.includes('mercadolivre.com')) {
        const slug = toMercadoLibreSlug(cleanQuery);
        const mlRoutes: Array<{ url: string; forcedCondition?: ItemCondition }> = [
          { url: `https://www.mercadolivre.com.br/jm/search?as_word=${encodeURIComponent(cleanQuery)}` },
          { url: `https://lista.mercadolivre.com.br/${slug}_OrderId_PRICE_NoIndex_True` },
          { url: `https://lista.mercadolivre.com.br/${slug}_OrderId_PRICE` },
          { url: `https://lista.mercadolivre.com.br/${slug}_ITEM*CONDITION_2230284_OrderId_PRICE`, forcedCondition: 'novo' },
          { url: `https://lista.mercadolivre.com.br/${slug}_ITEM*CONDITION_2230581_OrderId_PRICE`, forcedCondition: 'usado' },
        ];

        const mlRes = await tryMercadoLibrePublicHtmlRoutes(mlRoutes, 'Busca');
        const mlCheapest = mlRes.items.map((x) => x.cheapest);
        const relevantMl = mlCheapest.filter((item) => matchesQueryRelevance(item.title, cleanQuery));
        const finalMl = relevantMl.length >= 2 ? relevantMl : mlCheapest;

        if (finalMl.length > 0) {
          const analysis = analyzeCheapestListings(finalMl.slice(0, 24));
          return {
            query: cleanQuery,
            storeDomain: 'mercadolivre.com.br',
            searchedAt: new Date().toISOString(),
            ...analysis,
            sources: mlRes.sources,
            note: null,
            sourceLabel: 'Mercado Livre Brasil',
          };
        }
      }

      // 2. Public HTML Complement (zero API, zero AI): Amazon Brasil + Buscapé multi-store search
      const merchantFilter = isCustomStore
        ? matchMerchantFilterForDomain(storeValidation.domain)
        : null;

      if (!isCustomStore || targetDomain.includes('amazon.com') || merchantFilter) {
        const includeAmazon = !isCustomStore || targetDomain.includes('amazon.com');
        const includeBuscape = !isCustomStore || Boolean(merchantFilter);

        const [amzPrice, amzUsed, bpMain, bpUsed] = await Promise.all([
          includeAmazon
            ? fetchAmazonBrSearch(cleanQuery, 'price-asc-rank', 'Busca')
            : Promise.resolve({ url: '', items: [] as ParsedMarketplaceListing[] }),
          includeAmazon
            ? fetchAmazonBrSearch(`${cleanQuery} usado`, 'price-asc-rank', 'Busca')
            : Promise.resolve({ url: '', items: [] as ParsedMarketplaceListing[] }),
          includeBuscape
            ? fetchBuscapePath(`/search?q=${encodeURIComponent(cleanQuery)}`)
            : Promise.resolve({ url: '', hits: [] }),
          includeBuscape
            ? fetchBuscapePath(`/search?q=${encodeURIComponent(`${cleanQuery} usado`)}`)
            : Promise.resolve({ url: '', hits: [] }),
        ]);

        const allParsed: CheapestListingItem[] = [];
        const sources: GroundedSource[] = [];

        if (amzPrice.items.length > 0) {
          sources.push({ url: amzPrice.url, title: `Amazon Brasil: ${cleanQuery}` });
          for (const x of amzPrice.items) allParsed.push(x.cheapest);
        }
        if (amzUsed.items.length > 0) {
          sources.push({ url: amzUsed.url, title: `Amazon Brasil usados: ${cleanQuery}` });
          for (const x of amzUsed.items) allParsed.push(x.cheapest);
        }

        if (bpMain.hits.length > 0) {
          sources.push({ url: bpMain.url, title: `Comparação lojas BR: ${cleanQuery}` });
        }
        if (bpUsed.hits.length > 0) {
          sources.push({ url: bpUsed.url, title: `Comparação usados: ${cleanQuery}` });
        }

        const combinedBuscape = [...bpMain.hits, ...bpUsed.hits];
        for (let i = 0; i < combinedBuscape.length; i++) {
          const parsed = parseBuscapeHit(combinedBuscape[i], i, 'Busca', merchantFilter);
          if (!parsed) continue;
          allParsed.push(parsed.cheapest);
        }

        // Strict relevance filter so searching "fone bluetooth" never matches wired P2 earbuds
        const relevant = allParsed.filter((item) => matchesQueryRelevance(item.title, cleanQuery));
        const finalPool = relevant.length >= 2 ? relevant : allParsed;

        if (finalPool.length > 0) {
          // Prioritize items with valid price & photo, sorted by lowest price before slicing
          const sortedPool = [...finalPool].sort((a, b) => {
            if (a.price === null && b.price === null) return 0;
            if (a.price === null) return 1;
            if (b.price === null) return -1;
            return a.price - b.price;
          });

          const analysis = analyzeCheapestListings(sortedPool.slice(0, 24));
          return {
            query: cleanQuery,
            storeDomain: isCustomStore ? targetDomain : 'Lojas BR (Amazon, Magalu, KaBuM e mais)',
            searchedAt: new Date().toISOString(),
            ...analysis,
            sources: deduplicateSources(sources),
            note: null,
            sourceLabel: isCustomStore ? targetDomain : 'Comparação pública BR',
          };
        }
      }

      // 3. Direct safe JSON-LD fetch for arbitrary custom store link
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
            note: null,
            sourceLabel: targetDomain,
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
        note: null,
        sourceLabel: targetDomain,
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
