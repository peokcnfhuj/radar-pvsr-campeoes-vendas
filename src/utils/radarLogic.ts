import type {
  BestsellerItem,
  CheapestListingItem,
  ConditionGroupSummary,
  GroundedSource,
  ItemCondition,
} from '../types/radar';

export const NOT_DISCLOSED = 'não divulgado';

const BLOCKED_HOSTS = new Set([
  'localhost',
  '0.0.0.0',
  '127.0.0.1',
  '::1',
  '[::1]',
  'example.com',
  'www.example.com',
  'example.org',
  'example.net',
  'placeholder.com',
  'via.placeholder.com',
  'picsum.photos',
]);

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTS.has(host)) {
    return true;
  }
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return true;
  }
  // Block IPv4 loopback, private, link-local, and metadata ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // Block IPv6 private/link-local/loopback literals
  if (host.includes(':')) {
    if (
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd')
    ) {
      return true;
    }
  }
  return false;
}

export interface StoreUrlValidationResult {
  valid: boolean;
  normalizedUrl: string | null;
  domain: string | null;
  error: string | null;
}

export function validateStoreUrl(rawInput: string | null | undefined): StoreUrlValidationResult {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: null, domain: null, error: null };
  }

  if (trimmed.length > 500) {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      error: 'O link informado é muito longo. Cole apenas o endereço da loja.',
    };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('ftp:')
  ) {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      error: 'Use um link público válido começando com https:// (ex.: https://www.amazon.com.br).',
    };
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      error: 'Link inválido. Informe um endereço de site válido (ex.: https://www.magazineluiza.com.br).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      error: 'Apenas links HTTP ou HTTPS públicos são aceitos.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      error: 'Remova credenciais do link antes de buscar.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname.includes('.') || isPrivateOrLocalHostname(hostname)) {
    return {
      valid: false,
      normalizedUrl: null,
      domain: null,
      error: 'Informe o endereço público de uma loja online válida.',
    };
  }

  const cleanDomain = hostname.replace(/^www\./, '');
  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    domain: cleanDomain,
    error: null,
  };
}

export function sanitizeExternalUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2000) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (!parsed.hostname.includes('.') || isPrivateOrLocalHostname(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeImageUrl(rawUrl: unknown): string | null {
  const safe = sanitizeExternalUrl(rawUrl);
  if (!safe) return null;
  const lower = safe.toLowerCase();
  // Reject obvious non-image search/redirect placeholders or broken-SSL legacy thumb hosts
  if (
    lower.includes('vertexaisearch.cloud.google.com') ||
    lower.includes('googleusercontent.com/grounding') ||
    lower.includes('://i.zst.com.br/')
  ) {
    return null;
  }
  return safe;
}

export function parseBrlPrice(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0 || value > 10_000_000) return null;
    return Math.round(value * 100) / 100;
  }
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('não divulgado') ||
    lower.includes('nao divulgado') ||
    lower.includes('indispon') ||
    lower === 'n/a' ||
    lower === 'null'
  ) {
    return null;
  }

  // Extract first monetary-looking token (prefer thousand-grouped numbers before 2-decimal matches)
  const match = trimmed.match(/(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
  if (!match) return null;

  let token = match[1];
  const hasComma = token.includes(',');
  const hasDot = token.includes('.');

  if (hasComma && hasDot) {
    // Determine decimal separator by last occurrence
    if (token.lastIndexOf(',') > token.lastIndexOf('.')) {
      // Brazilian format: 1.299,90
      token = token.replace(/\./g, '').replace(',', '.');
    } else {
      // US format: 1,299.90
      token = token.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = token.split(',');
    if (parts[parts.length - 1].length === 3 && parts.length > 1) {
      // Thousand separator like 1,299
      token = token.replace(/,/g, '');
    } else {
      token = token.replace(',', '.');
    }
  } else if (hasDot) {
    const parts = token.split('.');
    if (parts[parts.length - 1].length === 3 && parts.length > 1) {
      // Brazilian thousand separator without cents like 1.299
      token = token.replace(/\./g, '');
    }
  }

  const parsed = Number(token);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10_000_000) {
    return null;
  }
  return Math.round(parsed * 100) / 100;
}

export function formatBrl(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) {
    return NOT_DISCLOSED;
  }
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function normalizeDisclosedText(value: unknown): string {
  if (typeof value !== 'string') return NOT_DISCLOSED;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (!cleaned) return NOT_DISCLOSED;

  const lower = cleaned.toLowerCase();
  if (
    lower === 'não divulgado' ||
    lower === 'nao divulgado' ||
    lower === 'não informado' ||
    lower === 'nao informado' ||
    lower === 'desconhecido' ||
    lower === 'unknown' ||
    lower === 'n/a' ||
    lower === 'null' ||
    lower === 'none' ||
    lower === '-' ||
    lower === 'indisponível' ||
    lower === 'indisponivel'
  ) {
    return NOT_DISCLOSED;
  }

  return cleaned;
}

export function normalizeCondition(value: unknown): ItemCondition {
  if (typeof value !== 'string') return 'nao_divulgado';
  const lower = value.trim().toLowerCase();
  if (
    lower === 'novo' ||
    lower === 'new' ||
    lower.includes('lacrado') ||
    lower.includes('produto novo') ||
    lower.includes('condição: novo')
  ) {
    return 'novo';
  }
  if (
    lower === 'usado' ||
    lower === 'used' ||
    lower.includes('usado') ||
    lower.includes('seminovo') ||
    lower.includes('semi-novo') ||
    lower.includes('recondicionado')
  ) {
    return 'usado';
  }
  return 'nao_divulgado';
}

export function conditionToLabel(condition: ItemCondition): string {
  if (condition === 'novo') return 'Novo';
  if (condition === 'usado') return 'Usado';
  return NOT_DISCLOSED;
}

export function extractDomainLabel(url: string, fallback = 'Mercado Livre'): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    if (host.includes('mercadolivre.com.br') || host.includes('mercadolibre.com')) {
      return 'Mercado Livre';
    }
    return host;
  } catch {
    return fallback;
  }
}

export function extractJsonPayload<T = unknown>(rawText: string | undefined): T | null {
  if (!rawText || typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Try direct JSON parse first
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // continue
  }

  // Try fenced ```json ... ``` block
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    try {
      return JSON.parse(fencedMatch[1].trim()) as T;
    } catch {
      // continue
    }
  }

  // Try outermost object braces
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    } catch {
      // continue
    }
  }

  return null;
}

export interface RawBestsellerInput {
  title?: unknown;
  category?: unknown;
  price?: unknown;
  priceText?: unknown;
  soldText?: unknown;
  seller?: unknown;
  imageUrl?: unknown;
  url?: unknown;
  storeName?: unknown;
  rankLabel?: unknown;
}

export function normalizeBestsellerItem(
  raw: RawBestsellerInput,
  index: number,
  defaultCategory: string,
): BestsellerItem | null {
  const url = sanitizeExternalUrl(raw.url);
  if (!url) return null;

  const title = typeof raw.title === 'string' ? raw.title.trim().replace(/\s+/g, ' ') : '';
  if (!title || title.length < 3) return null;

  const price = parseBrlPrice(raw.price) ?? parseBrlPrice(raw.priceText);
  const priceText = price !== null ? formatBrl(price) : NOT_DISCLOSED;
  const soldText = normalizeDisclosedText(raw.soldText);
  const seller = normalizeDisclosedText(raw.seller);
  const imageUrl = sanitizeImageUrl(raw.imageUrl);
  const category =
    typeof raw.category === 'string' && raw.category.trim().length > 0
      ? raw.category.trim()
      : defaultCategory;
  const storeName =
    typeof raw.storeName === 'string' && raw.storeName.trim().length > 0
      ? raw.storeName.trim()
      : extractDomainLabel(url);
  const rankLabel =
    typeof raw.rankLabel === 'string' &&
    raw.rankLabel.trim().length > 0 &&
    normalizeDisclosedText(raw.rankLabel) !== NOT_DISCLOSED
      ? raw.rankLabel.trim()
      : null;

  return {
    id: `bs-${index}-${Math.abs(hashString(url)).toString(36)}`,
    title,
    category,
    price,
    priceText,
    soldText,
    seller,
    imageUrl,
    url,
    storeName,
    rankLabel,
  };
}

export interface RawCheapestInput {
  title?: unknown;
  price?: unknown;
  priceText?: unknown;
  shippingText?: unknown;
  condition?: unknown;
  seller?: unknown;
  imageUrl?: unknown;
  url?: unknown;
  storeName?: unknown;
}

export function normalizeCheapestItem(
  raw: RawCheapestInput,
  index: number,
): CheapestListingItem | null {
  const url = sanitizeExternalUrl(raw.url);
  if (!url) return null;

  const title = typeof raw.title === 'string' ? raw.title.trim().replace(/\s+/g, ' ') : '';
  if (!title || title.length < 3) return null;

  const price = parseBrlPrice(raw.price) ?? parseBrlPrice(raw.priceText);
  const priceText = price !== null ? formatBrl(price) : NOT_DISCLOSED;
  const shippingText = normalizeDisclosedText(raw.shippingText);
  const condition = normalizeCondition(raw.condition);
  const seller = normalizeDisclosedText(raw.seller);
  const imageUrl = sanitizeImageUrl(raw.imageUrl);
  const storeName =
    typeof raw.storeName === 'string' && raw.storeName.trim().length > 0
      ? raw.storeName.trim()
      : extractDomainLabel(url);

  return {
    id: `ch-${index}-${Math.abs(hashString(url)).toString(36)}`,
    title,
    price,
    priceText,
    shippingText,
    condition,
    conditionLabel: conditionToLabel(condition),
    seller,
    imageUrl,
    url,
    storeName,
  };
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

function buildGroupSummary(
  condition: ItemCondition,
  label: string,
  items: CheapestListingItem[],
): ConditionGroupSummary {
  const sorted = [...items].sort((a, b) => {
    if (a.price === null && b.price === null) return 0;
    if (a.price === null) return 1;
    if (b.price === null) return -1;
    return a.price - b.price;
  });

  const priced = sorted.filter((item): item is CheapestListingItem & { price: number } => item.price !== null);
  const pricedCount = priced.length;

  if (pricedCount === 0) {
    return {
      condition,
      label,
      items: sorted,
      pricedCount: 0,
      averagePrice: null,
      cheapestItem: null,
      savingsAmount: null,
      savingsPercent: null,
    };
  }

  const sum = priced.reduce((acc, item) => acc + item.price, 0);
  const averagePrice = Math.round((sum / pricedCount) * 100) / 100;
  const cheapestItem = priced[0];

  if (pricedCount < 2 || cheapestItem.price >= averagePrice) {
    return {
      condition,
      label,
      items: sorted,
      pricedCount,
      averagePrice,
      cheapestItem,
      savingsAmount: pricedCount >= 2 ? 0 : null,
      savingsPercent: pricedCount >= 2 ? 0 : null,
    };
  }

  const savingsAmount = Math.round((averagePrice - cheapestItem.price) * 100) / 100;
  const savingsPercent = Math.round((savingsAmount / averagePrice) * 1000) / 10;

  return {
    condition,
    label,
    items: sorted,
    pricedCount,
    averagePrice,
    cheapestItem,
    savingsAmount,
    savingsPercent,
  };
}

export function analyzeCheapestListings(items: CheapestListingItem[]): {
  groups: {
    novo: ConditionGroupSummary;
    usado: ConditionGroupSummary;
    nao_divulgado: ConditionGroupSummary;
  };
  totalCount: number;
  overallCheapest: CheapestListingItem | null;
  overallCheapestSavingsAmount: number | null;
  overallCheapestSavingsPercent: number | null;
  overallAveragePrice: number | null;
} {
  // Deduplicate by exact URL
  const seenUrls = new Set<string>();
  const uniqueItems: CheapestListingItem[] = [];
  for (const item of items) {
    const key = item.url.toLowerCase();
    if (!seenUrls.has(key)) {
      seenUrls.add(key);
      uniqueItems.push(item);
    }
  }

  const novoItems = uniqueItems.filter((item) => item.condition === 'novo');
  const usadoItems = uniqueItems.filter((item) => item.condition === 'usado');
  const unknownItems = uniqueItems.filter((item) => item.condition === 'nao_divulgado');

  const novoGroup = buildGroupSummary('novo', 'Anúncios Novos', novoItems);
  const usadoGroup = buildGroupSummary('usado', 'Anúncios Usados', usadoItems);
  const unknownGroup = buildGroupSummary('nao_divulgado', 'Condição não divulgada', unknownItems);

  // Prefer comparing within the cheapest listing's own condition group for honest savings,
  // prioritizing Novo if available, otherwise Usado, otherwise Não divulgado.
  const allPriced = uniqueItems
    .filter((item): item is CheapestListingItem & { price: number } => item.price !== null)
    .sort((a, b) => a.price - b.price);

  const overallAveragePrice =
    allPriced.length > 0
      ? Math.round((allPriced.reduce((sum, i) => sum + i.price, 0) / allPriced.length) * 100) / 100
      : null;

  const primaryGroup =
    novoGroup.cheapestItem
      ? novoGroup
      : usadoGroup.cheapestItem
        ? usadoGroup
        : unknownGroup;

  const overallCheapest = primaryGroup.cheapestItem;
  const overallCheapestSavingsAmount = primaryGroup.savingsAmount;
  const overallCheapestSavingsPercent = primaryGroup.savingsPercent;

  return {
    groups: {
      novo: novoGroup,
      usado: usadoGroup,
      nao_divulgado: unknownGroup,
    },
    totalCount: uniqueItems.length,
    overallCheapest,
    overallCheapestSavingsAmount,
    overallCheapestSavingsPercent,
    overallAveragePrice,
  };
}

export function deduplicateSources(sources: GroundedSource[]): GroundedSource[] {
  const map = new Map<string, GroundedSource>();
  for (const source of sources) {
    const safeUrl = sanitizeExternalUrl(source.url);
    if (!safeUrl) continue;
    if (!map.has(safeUrl)) {
      map.set(safeUrl, {
        url: safeUrl,
        title: (source.title || extractDomainLabel(safeUrl)).trim(),
      });
    }
  }
  return Array.from(map.values());
}

export function normalizeCacheKey(
  kind: 'bestsellers' | 'cheapest',
  term: string,
  storeDomain: string,
): string {
  const normTerm = term
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
  const normDomain = storeDomain.toLowerCase().trim().replace(/^www\./, '');
  return `${kind}::${normDomain}::${normTerm}`;
}

export function matchMerchantFilterForDomain(domain: string | null): string | null {
  if (!domain) return null;
  const host = domain.toLowerCase().replace(/^www\./, '');
  if (host.includes('amazon.com')) return 'amazon';
  if (host.includes('magazineluiza.com') || host.includes('magalu.com')) return 'magazine luiza';
  if (host.includes('kabum.com')) return 'kabum';
  if (host.includes('americanas.com')) return 'americanas';
  if (host.includes('fastshop.com')) return 'fast shop';
  if (host.includes('casasbahia.com')) return 'casas bahia';
  if (host.includes('pontofrio.com') || host.includes('ponto.com')) return 'ponto';
  if (host.includes('extra.com.br')) return 'extra';
  if (host.includes('webcontinental.com')) return 'webcontinental';
  if (host.includes('electrolux.com')) return 'electrolux';
  if (host.includes('carrefour.com')) return 'carrefour';
  if (host.includes('mercadolivre.com') || host.includes('mercadolibre.com')) return 'mercado livre';
  return null;
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseSoldCountValue(soldText: string | null | undefined): number {
  if (!soldText || typeof soldText !== 'string') return 0;
  const normalized = soldText
    .replace(/\u00a0/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  if (!normalized || normalized.includes('nao divulgado')) return 0;

  // Match patterns like "Mais de 10 mil compras", "+5 mil vendidos", "+500 vendidos", "1.250 vendidos"
  const milMatch = normalized.match(/(\d+(?:[.,]\d+)?)\s*mil\b/);
  if (milMatch) {
    const num = Number(milMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num > 0) {
      return Math.round(num * 1000);
    }
  }

  const plainMatch = normalized.match(/(\d{1,3}(?:\.\d{3})+|\d+)/);
  if (plainMatch) {
    const num = Number(plainMatch[1].replace(/\./g, ''));
    if (Number.isFinite(num) && num > 0) {
      return Math.round(num);
    }
  }

  return 0;
}

export function toMercadoLibreSlug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function isMercadoLibreChallengeHtml(html: string): boolean {
  if (!html || html.length < 200) return true;
  return (
    html.includes('account-verification') ||
    html.includes('suspicious-traffic') ||
    html.includes('Hubo un error accediendo') ||
    (html.includes('captcha') && !html.includes('poly-card') && !html.includes('ui-search-result'))
  );
}

export interface ParsedMarketplaceListing {
  bestseller: BestsellerItem;
  cheapest: CheapestListingItem;
  soldCount: number;
}

/**
 * Parses public Mercado Livre HTML pages (lista.mercadolivre.com.br / mais-vendidos)
 * directly from poly-cards / ui-search-result markup without calling any API.
 */
export function parseMercadoLibrePublicHtml(
  html: string,
  categoryLabel: string,
  forcedCondition?: ItemCondition,
): ParsedMarketplaceListing[] {
  if (isMercadoLibreChallengeHtml(html)) return [];

  const results: ParsedMarketplaceListing[] = [];
  const seenUrls = new Set<string>();

  // Split by poly-card or ui-search-layout__item blocks
  const cardBlocks = html.split(/(?=<li[^>]*class="[^"]*(?:ui-search-layout__item|promotion-item)[^"]*"|<div[^>]*class="[^"]*poly-card[^"]*")/i).slice(1);

  for (let i = 0; i < cardBlocks.length; i++) {
    const block = cardBlocks[i].slice(0, 12_000);

    // Extract direct Mercado Livre product URL
    const hrefMatch =
      block.match(/href="(https:\/\/(?:produto|www)\.mercadolivre\.com\.br\/[^"]+)"/i) ||
      block.match(/href="(https:\/\/click1\.mercadolivre\.com\.br\/[^"]+)"/i);
    const url = sanitizeExternalUrl(hrefMatch?.[1]);
    if (!url) continue;
    const cleanUrl = url.split('#')[0];
    if (seenUrls.has(cleanUrl.toLowerCase())) continue;

    // Extract title
    const titleMatch =
      block.match(/class="[^"]*(?:poly-component__title|ui-search-item__title|promotion-item__title)[^"]*"[^>]*>([\s\S]*?)<\/(?:a|h2|p|span)>/i) ||
      block.match(/title="([^"]{6,200})"/i);
    const rawTitle = titleMatch?.[1]?.replace(/<[^>]+>/g, ' ') ?? '';
    const title = decodeHtmlEntities(rawTitle);
    if (title.length < 3) continue;

    // Extract price (fraction + optional cents inside current price container)
    const priceSection =
      block.match(/poly-price__current[\s\S]{0,600}/i)?.[0] ||
      block.match(/ui-search-price__second-line[\s\S]{0,600}/i)?.[0] ||
      block;
    const fracMatch = priceSection.match(/andes-money-amount__fraction[^>]*>([\d.]+)</i);
    const centsMatch = priceSection.match(/andes-money-amount__cents[^>]*>(\d{1,2})</i);
    let price: number | null = null;
    if (fracMatch?.[1]) {
      const priceStr = centsMatch?.[1] ? `${fracMatch[1]},${centsMatch[1]}` : fracMatch[1];
      price = parseBrlPrice(priceStr);
    }

    // Extract real mlstatic photo
    const imgMatch =
      block.match(/(?:data-src|src)="(https:\/\/[^"]*mlstatic\.com\/[^"]+\.(?:webp|jpg|jpeg|png)[^"]*)"/i);
    const imageUrl = sanitizeImageUrl(imgMatch?.[1] ?? null);

    // Extract disclosed sold quantity if present in card (e.g., "+10 mil vendidos", "+500 vendidos")
    const soldMatch = block.match(/(\+?\s*\d+(?:[.,]\d+)?\s*(?:mil\s+)?vendid[oa]s?)/i);
    const soldText = soldMatch?.[1] ? decodeHtmlEntities(soldMatch[1]) : NOT_DISCLOSED;
    const soldCount = parseSoldCountValue(soldText);

    // Extract shipping if disclosed
    const shippingText = /frete\s*gr[áa]tis/i.test(block) ? 'Frete grátis' : NOT_DISCLOSED;

    // Extract seller if disclosed ("Por ...")
    const sellerMatch = block.match(/poly-component__seller[^>]*>([^<]{2,80})</i);
    const rawSeller = sellerMatch?.[1] ? decodeHtmlEntities(sellerMatch[1]).replace(/^Por\s+/i, '') : null;
    const seller = normalizeDisclosedText(rawSeller);

    // Condition: forced filter, explicit text, or title inference
    let condition: ItemCondition = forcedCondition ?? 'nao_divulgado';
    if (!forcedCondition) {
      if (/\b(?:usado|usada|recondicionado|seminovo)\b/i.test(block.replace(/<[^>]+>/g, ' '))) {
        condition = 'usado';
      } else if (/\bnovo\b/i.test(block.replace(/<[^>]+>/g, ' '))) {
        condition = 'novo';
      } else {
        condition = inferConditionFromRetailTitle(title);
      }
    }

    seenUrls.add(cleanUrl.toLowerCase());
    const idKey = `${i}-${Math.abs(hashString(cleanUrl)).toString(36)}`;
    const priceText = formatBrl(price);

    results.push({
      soldCount,
      bestseller: {
        id: `ml-bs-${idKey}`,
        title,
        category: categoryLabel,
        price,
        priceText,
        soldText,
        seller,
        imageUrl,
        url: cleanUrl,
        storeName: 'Mercado Livre',
        rankLabel: null,
      },
      cheapest: {
        id: `ml-ch-${idKey}`,
        title,
        price,
        priceText,
        shippingText,
        condition,
        conditionLabel: conditionToLabel(condition),
        seller,
        imageUrl,
        url: cleanUrl,
        storeName: 'Mercado Livre',
      },
    });
  }

  return results;
}

/**
 * Parses an individual public Mercado Livre product page (produto.mercadolivre.com.br / /p/MLB...)
 * using og:title, og:image, and visible HTML price/vendidos/shipping without any API.
 */
export function parseMercadoLibreProductMetaHtml(
  html: string,
  pageUrl: string,
  categoryLabel: string,
): ParsedMarketplaceListing | null {
  if (isMercadoLibreChallengeHtml(html)) return null;
  const cleanUrl = sanitizeExternalUrl(pageUrl)?.split('#')[0];
  if (!cleanUrl) return null;

  const ogTitle =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{3,220})["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']{3,220})["'][^>]+property=["']og:title["']/i)?.[1] ||
    html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, ' ') ||
    '';
  const title = decodeHtmlEntities(ogTitle).replace(/\s*[-|]\s*R\$\s*[\d.,]+.*$/i, '').trim();
  if (title.length < 3) return null;

  const ogImage =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1] ||
    null;
  const imageUrl = sanitizeImageUrl(ogImage);

  const metaPrice =
    html.match(/itemprop=["']price["'][^>]+content=["']([\d.,]+)["']/i)?.[1] ||
    html.match(/"price"\s*:\s*([\d.]+)/i)?.[1] ||
    html.match(/andes-money-amount__fraction[^>]*>([\d.]+)</i)?.[1] ||
    null;
  const price = parseBrlPrice(metaPrice);

  const soldMatch = html.match(/(\+?\s*\d+(?:[.,]\d+)?\s*(?:mil\s+)?vendid[oa]s?)/i);
  const soldText = soldMatch?.[1] ? decodeHtmlEntities(soldMatch[1]) : NOT_DISCLOSED;
  const soldCount = parseSoldCountValue(soldText);

  const shippingText = /frete\s*gr[áa]tis/i.test(html) ? 'Frete grátis' : NOT_DISCLOSED;
  const condition: ItemCondition = /\bUsado\s*\|/i.test(html)
    ? 'usado'
    : /\bNovo\s*\|/i.test(html)
      ? 'novo'
      : inferConditionFromRetailTitle(title);

  const idKey = Math.abs(hashString(cleanUrl)).toString(36);
  const priceText = formatBrl(price);

  return {
    soldCount,
    bestseller: {
      id: `ml-item-bs-${idKey}`,
      title,
      category: categoryLabel,
      price,
      priceText,
      soldText,
      seller: NOT_DISCLOSED,
      imageUrl,
      url: cleanUrl,
      storeName: 'Mercado Livre',
      rankLabel: null,
    },
    cheapest: {
      id: `ml-item-ch-${idKey}`,
      title,
      price,
      priceText,
      shippingText,
      condition,
      conditionLabel: conditionToLabel(condition),
      seller: NOT_DISCLOSED,
      imageUrl,
      url: cleanUrl,
      storeName: 'Mercado Livre',
    },
  };
}

/**
 * Parses public Amazon Brasil search HTML pages (amazon.com.br/s?...) directly
 * without any API: extracts real title, BRL price, studio photo, direct /dp/ link,
 * disclosed monthly purchase volume ("Mais de X mil compras no mês passado"),
 * shipping when disclosed, and condition.
 */
export function parseAmazonBrSearchHtml(
  html: string,
  categoryLabel: string,
  forcedCondition?: ItemCondition,
): ParsedMarketplaceListing[] {
  if (!html || html.length < 1000) return [];

  const results: ParsedMarketplaceListing[] = [];
  const seenAsins = new Set<string>();
  const chunks = html.split(/data-component-type="s-search-result"/i).slice(1);

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i].slice(0, 18_000);
    // Skip sponsored ads if clearly marked as Patrocinado
    if (/aria-label="Patrocinado"/i.test(chunk) || />Patrocinado<\/span>/i.test(chunk)) {
      continue;
    }

    const asinMatch = chunk.match(/\/dp\/([A-Z0-9]{10})/);
    const asin = asinMatch?.[1];
    if (!asin || seenAsins.has(asin)) continue;

    const titleMatch =
      chunk.match(/<h2[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i) ||
      chunk.match(/class="s-image"[^>]*alt="([^"]{6,240})"/i);
    const rawTitle = titleMatch?.[1]?.replace(/<[^>]+>/g, ' ') ?? '';
    const title = decodeHtmlEntities(rawTitle);
    if (title.length < 3) continue;

    // Extract current price from first a-price a-offscreen (ignore struck-through a-text-price)
    const priceBlockMatch = chunk.match(
      /class="a-price(?:\s+[^"]*)?"[^>]*>\s*<span class="a-offscreen">([^<]*R\$[^<]*)<\/span>/i,
    );
    const fallbackPriceMatch = chunk.match(/<span class="a-offscreen">([^<]*R\$[^<]*)<\/span>/i);
    const price = parseBrlPrice(priceBlockMatch?.[1] ?? fallbackPriceMatch?.[1] ?? null);
    if (price === null) continue;

    const imgMatch = chunk.match(
      /src="(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+\.(?:jpg|jpeg|png|webp))"/i,
    );
    const imageUrl = sanitizeImageUrl(imgMatch?.[1] ?? null);

    const soldMatch = chunk.match(
      /(Mais de [\d.,]+(?:(?:\s|&nbsp;|&#160;)+mil)?\+?(?:\s|&nbsp;|&#160;)+compras?(?:\s|&nbsp;|&#160;)+no(?:\s|&nbsp;|&#160;)+m[êe]s(?:\s|&nbsp;|&#160;)+passado)/i,
    );
    const soldText = soldMatch?.[1] ? decodeHtmlEntities(soldMatch[1]) : NOT_DISCLOSED;
    const soldCount = parseSoldCountValue(soldText);

    const shippingText = /Frete GR[ÁA]TIS/i.test(chunk)
      ? 'Frete grátis'
      : /Entrega GR[ÁA]TIS/i.test(chunk)
        ? 'Entrega grátis'
        : NOT_DISCLOSED;

    const visibleSnippet = chunk.slice(0, 6000).replace(/<[^>]+>/g, ' ');
    const condition: ItemCondition =
      forcedCondition ??
      (USED_TITLE_REGEX.test(title) || /\b(?:usado|recondicionado|seminovo)\b/i.test(visibleSnippet)
        ? 'usado'
        : 'novo');

    const url = `https://www.amazon.com.br/dp/${asin}`;
    seenAsins.add(asin);
    const priceText = formatBrl(price);

    results.push({
      soldCount,
      bestseller: {
        id: `amz-bs-${asin}`,
        title,
        category: categoryLabel,
        price,
        priceText,
        soldText,
        seller: 'Amazon Brasil',
        imageUrl,
        url,
        storeName: 'Amazon Brasil',
        rankLabel: null,
      },
      cheapest: {
        id: `amz-ch-${asin}`,
        title,
        price,
        priceText,
        shippingText,
        condition,
        conditionLabel: conditionToLabel(condition),
        seller: 'Amazon Brasil',
        imageUrl,
        url,
        storeName: 'Amazon Brasil',
      },
    });
  }

  return results;
}

export interface BuscapeHitRaw {
  objectId?: string;
  name?: string;
  shortName?: string;
  price?: number;
  image?: string;
  url?: string;
  position?: number;
  popularityScore?: number;
  categoryName?: string;
  merchantName?: string;
  bestOffer?: {
    id?: string;
    merchantName?: string;
  };
  merchants?: Array<{
    name?: string;
  }>;
}

const USED_TITLE_REGEX = /\b(usado|usada|seminovo|seminova|semi-novo|semi-nova|recondicionado|recondicionada|vitrine|refurbished)\b/i;

export function inferConditionFromRetailTitle(title: string): ItemCondition {
  if (USED_TITLE_REGEX.test(title)) {
    return 'usado';
  }
  return 'novo';
}

export function matchesQueryRelevance(title: string, query: string): boolean {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const stopWords = new Set(['de', 'da', 'do', 'dos', 'das', 'para', 'com', 'sem', 'em', 'na', 'no', 'e', 'a', 'o', 'usado', 'novo']);
  const tokens = norm(query)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  if (tokens.length === 0) return true;
  const hay = norm(title);
  const matchedCount = tokens.filter((t) => hay.includes(t)).length;

  // For short queries (1-2 key terms like "fone bluetooth"), require ALL key terms
  // so wired earbuds never pollute a bluetooth query.
  if (tokens.length <= 2) {
    return matchedCount === tokens.length;
  }
  const required = Math.ceil(tokens.length * 0.65);
  return matchedCount >= required;
}

export function parseBuscapeHit(
  raw: BuscapeHitRaw,
  index: number,
  defaultCategory: string,
  merchantFilter: string | null = null,
): { bestseller: BestsellerItem; cheapest: CheapestListingItem; popularityScore: number } | null {
  const title = typeof raw.name === 'string'
    ? raw.name.trim().replace(/\s+/g, ' ')
    : typeof raw.shortName === 'string'
      ? raw.shortName.trim().replace(/\s+/g, ' ')
      : '';
  if (title.length < 3) return null;

  const price = parseBrlPrice(raw.price);
  if (price === null) return null;

  const rawPath = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!rawPath) return null;
  const fullUrl = rawPath.startsWith('http')
    ? rawPath
    : `https://www.buscape.com.br${rawPath.startsWith('/') ? '' : '/'}${rawPath}`;
  const url = sanitizeExternalUrl(fullUrl);
  if (!url) return null;

  const merchantNames: string[] = [];
  if (typeof raw.bestOffer?.merchantName === 'string' && raw.bestOffer.merchantName.trim()) {
    merchantNames.push(raw.bestOffer.merchantName.trim());
  }
  if (typeof raw.merchantName === 'string' && raw.merchantName.trim()) {
    merchantNames.push(raw.merchantName.trim());
  }
  for (const m of raw.merchants ?? []) {
    if (typeof m?.name === 'string' && m.name.trim()) {
      merchantNames.push(m.name.trim());
    }
  }

  if (merchantFilter) {
    const matchedMerchant = merchantNames.find((name) =>
      name.toLowerCase().includes(merchantFilter.toLowerCase()),
    );
    if (!matchedMerchant) return null;
  }

  const primaryMerchant = merchantNames[0] || NOT_DISCLOSED;
  const storeName = primaryMerchant !== NOT_DISCLOSED ? primaryMerchant : 'Buscapé';
  const imageUrl = sanitizeImageUrl(raw.image);
  const condition = inferConditionFromRetailTitle(title);
  const priceText = formatBrl(price);
  const idKey = raw.objectId
    ? String(raw.objectId).replace(/[^a-zA-Z0-9_-]/g, '')
    : `${index}-${Math.abs(hashString(url)).toString(36)}`;
  const popularityScore =
    typeof raw.popularityScore === 'number' && Number.isFinite(raw.popularityScore)
      ? raw.popularityScore
      : 0;

  return {
    popularityScore,
    bestseller: {
      id: `bp-bs-${idKey}`,
      title,
      category:
        typeof raw.categoryName === 'string' && raw.categoryName.trim()
          ? raw.categoryName.trim()
          : defaultCategory,
      price,
      priceText,
      soldText: NOT_DISCLOSED,
      seller: primaryMerchant,
      imageUrl,
      url,
      storeName,
      rankLabel:
        typeof raw.position === 'number' && raw.position > 0 && raw.position <= 20
          ? `#${raw.position} em destaque`
          : null,
    },
    cheapest: {
      id: `bp-ch-${idKey}`,
      title,
      price,
      priceText,
      shippingText: NOT_DISCLOSED,
      condition,
      conditionLabel: conditionToLabel(condition),
      seller: primaryMerchant,
      imageUrl,
      url,
      storeName,
    },
  };
}

export function extractBuscapeHitsFromHtml(html: string): BuscapeHitRaw[] {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match || !match[1]) return [];
  try {
    const parsed = JSON.parse(match[1]) as {
      props?: {
        initialReduxState?: {
          hits?: {
            hits?: BuscapeHitRaw[];
          };
        };
      };
    };
    const hits = parsed?.props?.initialReduxState?.hits?.hits;
    return Array.isArray(hits) ? hits : [];
  } catch {
    return [];
  }
}

export function parseJsonLdProductsFromHtml(
  html: string,
  baseUrl: string,
): CheapestListingItem[] {
  const results: CheapestListingItem[] = [];
  const scripts = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  const storeName = extractDomainLabel(baseUrl, 'Loja');

  const resolveUrl = (raw: unknown): string | null => {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
      const resolved = new URL(raw.trim(), baseUrl).toString();
      return sanitizeExternalUrl(resolved);
    } catch {
      return null;
    }
  };

  const visitNode = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visitNode(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    const typeVal = obj['@type'];
    const types = Array.isArray(typeVal) ? typeVal.map(String) : typeVal ? [String(typeVal)] : [];

    if (types.includes('Product')) {
      const title = typeof obj.name === 'string' ? obj.name.trim().replace(/\s+/g, ' ') : '';
      const offersRaw = Array.isArray(obj.offers) ? obj.offers[0] : obj.offers;
      const offer = offersRaw && typeof offersRaw === 'object' ? (offersRaw as Record<string, unknown>) : null;
      const price = parseBrlPrice(offer?.price ?? offer?.lowPrice);
      const url = resolveUrl(offer?.url ?? obj.url) ?? sanitizeExternalUrl(baseUrl);
      const rawImg = Array.isArray(obj.image) ? obj.image[0] : obj.image;
      const imgStr = typeof rawImg === 'string' ? rawImg : (rawImg && typeof rawImg === 'object' ? (rawImg as Record<string, unknown>).url : null);
      const imageUrl = sanitizeImageUrl(typeof imgStr === 'string' ? imgStr : null);
      const condStr = typeof offer?.itemCondition === 'string' ? offer.itemCondition : '';
      const condition: ItemCondition = condStr.toLowerCase().includes('used')
        ? 'usado'
        : condStr.toLowerCase().includes('new')
          ? 'novo'
          : inferConditionFromRetailTitle(title);

      if (title.length >= 3 && url) {
        results.push({
          id: `ld-${results.length}-${Math.abs(hashString(url + title)).toString(36)}`,
          title,
          price,
          priceText: formatBrl(price),
          shippingText: NOT_DISCLOSED,
          condition,
          conditionLabel: conditionToLabel(condition),
          seller: storeName,
          imageUrl,
          url,
          storeName,
        });
      }
      return;
    }

    if (obj['@graph']) visitNode(obj['@graph']);
    if (obj.itemListElement) visitNode(obj.itemListElement);
    if (obj.item) visitNode(obj.item);
    if (obj.mainEntity) visitNode(obj.mainEntity);
  };

  for (const match of scripts) {
    try {
      const json = JSON.parse(match[1]);
      visitNode(json);
    } catch {
      // ignore malformed JSON-LD blocks
    }
  }

  return results;
}

