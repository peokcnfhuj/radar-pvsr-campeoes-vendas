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
  extractJsonPayload,
  normalizeBestsellerItem,
  normalizeCheapestItem,
  type RawBestsellerInput,
  type RawCheapestInput,
  validateStoreUrl,
} from '../utils/radarLogic.js';

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new ServiceError(
      'Serviço de busca com IA indisponível no momento (chave do servidor não configurada).',
      503,
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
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

interface RawGeminiListPayload<T> {
  items?: T[];
  note?: string;
}

function extractGroundedSources(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{
        type?: string;
        url?: string;
        title?: string;
      }>;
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
              sources.push({
                url: ann.url,
                title: ann.title || ann.url,
              });
            }
          }
        }
      }
    }
  }
  return deduplicateSources(sources);
}

async function callGroundedGemini(
  prompt: string,
  systemInstruction: string,
  includeUrlContext: boolean,
): Promise<{ text: string; sources: GroundedSource[] }> {
  const ai = getGeminiClient();
  const tools: Array<{ type: 'google_search' } | { type: 'url_context' }> = includeUrlContext
    ? [{ type: 'google_search' }, { type: 'url_context' }]
    : [{ type: 'google_search' }];

  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: systemInstruction,
        tools,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const text = interaction.output_text ?? '';
      const sources = extractGroundedSources(
        interaction as Parameters<typeof extractGroundedSources>[0],
      );
      return { text, sources };
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);

      // If url_context + google_search combo fails on some store links, retry once with google_search only
      if (includeUrlContext && attempt === 1) {
        try {
          const fallbackInteraction = await ai.interactions.create({
            model: 'gemini-helium',
            input: prompt,
            system_instruction: systemInstruction,
            tools: [{ type: 'google_search' }],
            generation_config: {
              thinking_level: 'low',
            },
            store: false,
          });
          const text = fallbackInteraction.output_text ?? '';
          const sources = extractGroundedSources(
            fallbackInteraction as Parameters<typeof extractGroundedSources>[0],
          );
          return { text, sources };
        } catch (fallbackErr) {
          lastError = fallbackErr;
        }
      }

      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        throw new ServiceError(
          'Limite temporário de consultas da IA atingido. Aguarde alguns instantes e tente novamente, ou verifique a cota da chave configurada no ambiente.',
          429,
        );
      }
      if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
        throw new ServiceError(
          'Não foi possível autenticar a busca em tempo real no servidor.',
          502,
        );
      }

      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      }
    }
  }

  console.error('Gemini grounded search failed:', lastError);
  throw new ServiceError(
    'Não foi possível concluir a pesquisa em tempo real agora. Tente novamente em alguns segundos.',
    502,
  );
}

const STRICT_HONESTY_SYSTEM_INSTRUCTION = `Você é o motor de pesquisa factual do "Radar PVSR — Campeões de Vendas" no Brasil (pt-BR).

REGRAS ABSOLUTAS DE HONESTIDADE E PRECISÃO:
1. Use EXCLUSIVAMENTE dados reais encontrados nos resultados da busca Google Search desta consulta.
2. NUNCA invente, estime ou complete número de vendas, preço, frete, vendedor, foto ou link de anúncio.
3. Para qualquer campo que NÃO esteja explicitamente divulgado nos resultados encontrados (ex.: quantidade vendida, frete, vendedor, condição, preço), preencha EXATAMENTE com "${NOT_DISCLOSED}".
4. Para "imageUrl", informe SOMENTE uma URL direta de imagem real vista nos resultados da busca (ex.: https://http2.mlstatic.com/...). Se não houver URL de imagem real confirmada na busca, retorne null. NUNCA invente URLs de imagem.
5. Para "url", informe SOMENTE a URL real da página do produto/anúncio encontrada na busca. Se não houver link real confiável, NÃO inclua o item.
6. Se não encontrar resultados reais confiáveis para a solicitação, retorne "items": [] e explique de forma curta e honesta em "note".
7. Responda APENAS com um objeto JSON válido (sem texto extra fora do JSON).`;

export async function fetchBestsellers(params: {
  categoryId?: string;
  storeUrl?: string;
}): Promise<BestsellersResponse> {
  const categoryObj =
    ML_CATEGORIES.find((c) => c.id === params.categoryId) ?? ML_CATEGORIES[0];

  const storeValidation = validateStoreUrl(params.storeUrl);
  if (!storeValidation.valid) {
    throw new ServiceError(storeValidation.error || 'Link de loja inválido.', 400);
  }

  const targetDomain = storeValidation.domain || 'mercadolivre.com.br';
  const isCustomStore = Boolean(storeValidation.domain);

  const prompt = isCustomStore
    ? `Pesquise na web os produtos campeões de venda / mais vendidos atualmente no site ${storeValidation.normalizedUrl} (domínio: ${targetDomain}) relacionados à categoria "${categoryObj.label}".
Use a busca Google com foco em site:${targetDomain}.
Retorne até 8 produtos reais encontrados com links reais publicados nesse site.

Formato JSON obrigatório:
{
  "items": [
    {
      "title": "Nome real do produto",
      "category": "${categoryObj.label}",
      "price": 199.90,
      "priceText": "R$ 199,90 ou não divulgado",
      "soldText": "quantidade vendida exata somente se divulgada (ex: +10 mil vendidos) ou exatamente não divulgado",
      "seller": "nome da loja/vendedor se divulgado ou exatamente não divulgado",
      "imageUrl": "URL real da foto do produto encontrada ou null",
      "url": "URL real do anúncio/página do produto",
      "storeName": "${targetDomain}",
      "rankLabel": "posição no ranking se divulgada (ex: #1 mais vendido) ou null"
    }
  ],
  "note": "observação curta opcional caso algum dado não esteja disponível publicamente ou null"
}`
    : `Pesquise na web os produtos que MAIS VENDEM atualmente no Mercado Livre Brasil na categoria "${categoryObj.label}" (${categoryObj.searchContext}).
Procure em páginas públicas como mercadolivre.com.br/mais-vendidos e anúncios oficiais do Mercado Livre Brasil (site:mercadolivre.com.br).
Retorne de 6 a 8 produtos campeões de venda reais encontrados na busca, priorizando anúncios com preço e link direto reais no Mercado Livre.

Formato JSON obrigatório:
{
  "items": [
    {
      "title": "Nome real do produto no Mercado Livre",
      "category": "${categoryObj.label}",
      "price": 249.90,
      "priceText": "R$ 249,90 ou não divulgado",
      "soldText": "quantidade de vendidos SOMENTE se aparecer na busca (ex: +10 mil vendidos, +5 mil vendidos), caso contrário exatamente não divulgado",
      "seller": "nome da loja oficial ou vendedor se divulgado, caso contrário exatamente não divulgado",
      "imageUrl": "URL real da imagem (ex: http2.mlstatic.com/...) somente se encontrada, senão null",
      "url": "URL real do anúncio ou catálogo no mercadolivre.com.br",
      "storeName": "Mercado Livre",
      "rankLabel": "posição real no ranking se divulgada (ex: 1º mais vendido) ou null"
    }
  ],
  "note": "observação curta e honesta se algum dado não foi divulgado ou null"
}`;

  const { text, sources } = await callGroundedGemini(
    prompt,
    STRICT_HONESTY_SYSTEM_INSTRUCTION,
    isCustomStore,
  );

  const parsed = extractJsonPayload<RawGeminiListPayload<RawBestsellerInput>>(text);
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];

  const seen = new Set<string>();
  const items: BestsellerItem[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const normalized = normalizeBestsellerItem(rawItems[i], i, categoryObj.label);
    if (!normalized) continue;
    const key = normalized.url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(normalized);
  }

  return {
    category: categoryObj.label,
    storeDomain: targetDomain,
    searchedAt: new Date().toISOString(),
    items,
    sources,
    note: typeof parsed?.note === 'string' && parsed.note.trim() ? parsed.note.trim() : null,
  };
}

export async function searchCheapestListings(params: {
  query: string;
  storeUrl?: string;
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

  const targetDomain = storeValidation.domain || 'mercadolivre.com.br';
  const isCustomStore = Boolean(storeValidation.domain);

  const prompt = isCustomStore
    ? `Pesquise anúncios reais do produto "${cleanQuery}" EXCLUSIVAMENTE no site ${storeValidation.normalizedUrl} (domínio: ${targetDomain}, use site:${targetDomain}).
Encontre múltiplos anúncios reais publicados com preços distintos para permitir identificar o MAIS BARATO e calcular o preço médio/comum real.
Identifique claramente a condição de cada anúncio: "novo", "usado" ou "${NOT_DISCLOSED}" (NUNCA chute se é novo ou usado se não estiver explícito).
Informe o frete SOMENTE se estiver divulgado na página (ex.: "Frete grátis", "R$ 18,90"), senão escreva exatamente "${NOT_DISCLOSED}".

Formato JSON obrigatório:
{
  "items": [
    {
      "title": "Título real do anúncio",
      "price": 349.90,
      "priceText": "R$ 349,90 ou não divulgado",
      "shippingText": "frete divulgado (ex: Frete grátis) ou exatamente não divulgado",
      "condition": "novo | usado | não divulgado",
      "seller": "vendedor/loja divulgado ou exatamente não divulgado",
      "imageUrl": "URL real da foto encontrada ou null",
      "url": "URL real do anúncio no site ${targetDomain}",
      "storeName": "${targetDomain}"
    }
  ],
  "note": "observação curta e honesta sobre os resultados encontrados ou null"
}`
    : `Pesquise anúncios reais do produto "${cleanQuery}" no Mercado Livre Brasil (site:mercadolivre.com.br).
Busque TANTO anúncios NOVOS quanto anúncios USADOS (se existirem para esse produto), retornando de 6 a 10 anúncios reais com preços divulgados para que possamos achar o MAIS BARATO e calcular o preço comum/médio real dos anúncios encontrados.
REGRAS IMPORTANTES:
- Separe com rigor "condition": "novo", "usado" ou "${NOT_DISCLOSED}". Nunca misture usado como novo.
- Informe "shippingText" (frete) APENAS se estiver divulgado no resultado (ex.: "Frete grátis", "Envio Full"), caso contrário use EXATAMENTE "${NOT_DISCLOSED}".
- Informe "seller" APENAS se divulgado, senão exatamente "${NOT_DISCLOSED}".
- Retorne apenas links reais encontrados do Mercado Livre Brasil.

Formato JSON obrigatório:
{
  "items": [
    {
      "title": "Título real do anúncio no Mercado Livre",
      "price": 289.90,
      "priceText": "R$ 289,90 ou não divulgado",
      "shippingText": "Frete grátis ou valor divulgado, senão exatamente não divulgado",
      "condition": "novo | usado | não divulgado",
      "seller": "Nome do vendedor/loja oficial se divulgado, senão exatamente não divulgado",
      "imageUrl": "URL real da imagem (ex: http2.mlstatic.com/...) se encontrada, senão null",
      "url": "URL real do anúncio no mercadolivre.com.br",
      "storeName": "Mercado Livre"
    }
  ],
  "note": "observação curta e honesta sobre os resultados encontrados ou null"
}`;

  const { text, sources } = await callGroundedGemini(
    prompt,
    STRICT_HONESTY_SYSTEM_INSTRUCTION,
    isCustomStore,
  );

  const parsed = extractJsonPayload<RawGeminiListPayload<RawCheapestInput>>(text);
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];

  const normalizedItems: CheapestListingItem[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const item = normalizeCheapestItem(rawItems[i], i);
    if (item) {
      normalizedItems.push(item);
    }
  }

  const analysis = analyzeCheapestListings(normalizedItems);

  return {
    query: cleanQuery,
    storeDomain: targetDomain,
    searchedAt: new Date().toISOString(),
    ...analysis,
    sources,
    note: typeof parsed?.note === 'string' && parsed.note.trim() ? parsed.note.trim() : null,
  };
}
