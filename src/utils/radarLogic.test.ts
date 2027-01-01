import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOT_DISCLOSED,
  analyzeCheapestListings,
  extractJsonPayload,
  formatBrl,
  inferConditionFromRetailTitle,
  matchMerchantFilterForDomain,
  matchesQueryRelevance,
  normalizeBestsellerItem,
  normalizeCacheKey,
  normalizeCheapestItem,
  normalizeCondition,
  parseAmazonBrSearchHtml,
  parseBrlPrice,
  parseBuscapeHit,
  parseJsonLdProductsFromHtml,
  parseMercadoLibreProductMetaHtml,
  parseMercadoLibrePublicHtml,
  parseSoldCountValue,
  sanitizeExternalUrl,
  toMercadoLibreSlug,
  validateStoreUrl,
} from './radarLogic';
import { SearchCache } from '../server/searchCache';

test('validateStoreUrl accepts public store URLs and normalizes domain', () => {
  const empty = validateStoreUrl('');
  assert.equal(empty.valid, true);
  assert.equal(empty.domain, null);

  const ml = validateStoreUrl('https://www.mercadolivre.com.br/mais-vendidos');
  assert.equal(ml.valid, true);
  assert.equal(ml.domain, 'mercadolivre.com.br');

  const withoutProto = validateStoreUrl('amazon.com.br');
  assert.equal(withoutProto.valid, true);
  assert.equal(withoutProto.domain, 'amazon.com.br');
  assert.equal(withoutProto.normalizedUrl, 'https://amazon.com.br/');
});

test('validateStoreUrl rejects private, loopback, and unsafe schemes', () => {
  assert.equal(validateStoreUrl('http://localhost:3000').valid, false);
  assert.equal(validateStoreUrl('http://127.0.0.1/admin').valid, false);
  assert.equal(validateStoreUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateStoreUrl('http://192.168.0.1').valid, false);
  assert.equal(validateStoreUrl('http://10.0.0.5').valid, false);
  assert.equal(validateStoreUrl('javascript:alert(1)').valid, false);
  assert.equal(validateStoreUrl('data:text/html,<h1>x</h1>').valid, false);
  assert.equal(validateStoreUrl('https://user:pass@loja.com.br').valid, false);
});

test('sanitizeExternalUrl blocks javascript:, data:, and placeholder domains', () => {
  assert.equal(
    sanitizeExternalUrl('https://produto.mercadolivre.com.br/MLB-123456'),
    'https://produto.mercadolivre.com.br/MLB-123456',
  );
  assert.equal(sanitizeExternalUrl('javascript:void(0)'), null);
  assert.equal(sanitizeExternalUrl('data:image/png;base64,AAA'), null);
  assert.equal(sanitizeExternalUrl('https://example.com/item'), null);
  assert.equal(sanitizeExternalUrl('http://127.0.0.1/item'), null);
});

test('parseBrlPrice parses Brazilian and decimal formats reliably', () => {
  assert.equal(parseBrlPrice('R$ 1.299,90'), 1299.9);
  assert.equal(parseBrlPrice('R$ 89,50'), 89.5);
  assert.equal(parseBrlPrice('1.299'), 1299);
  assert.equal(parseBrlPrice(349.9), 349.9);
  assert.equal(parseBrlPrice('não divulgado'), null);
  assert.equal(parseBrlPrice(-50), null);
  assert.equal(parseBrlPrice(''), null);
});

test('formatBrl formats valid prices and returns não divulgado when null', () => {
  assert.match(formatBrl(1299.9), /1\.299,90/);
  assert.equal(formatBrl(null), NOT_DISCLOSED);
});

test('normalizeCondition separates novo, usado, and nao_divulgado strictly', () => {
  assert.equal(normalizeCondition('Novo'), 'novo');
  assert.equal(normalizeCondition('Produto lacrado'), 'novo');
  assert.equal(normalizeCondition('Usado'), 'usado');
  assert.equal(normalizeCondition('Seminovo em ótimo estado'), 'usado');
  assert.equal(normalizeCondition('não divulgado'), 'nao_divulgado');
  assert.equal(normalizeCondition(undefined), 'nao_divulgado');
});

test('normalizeBestsellerItem enforces exact não divulgado when fields are absent', () => {
  const item = normalizeBestsellerItem(
    {
      title: 'Fritadeira Elétrica Mondial 4L',
      priceText: 'R$ 299,90',
      soldText: '',
      seller: 'N/A',
      url: 'https://www.mercadolivre.com.br/fritadeira-mondial/p/MLB123',
      imageUrl: 'https://http2.mlstatic.com/D_NQ_NP_123456.jpg',
    },
    0,
    'Casa e Cozinha',
  );
  assert.ok(item);
  assert.equal(item.price, 299.9);
  assert.equal(item.soldText, NOT_DISCLOSED);
  assert.equal(item.seller, NOT_DISCLOSED);
  assert.equal(item.storeName, 'Mercado Livre');

  const invalid = normalizeBestsellerItem(
    { title: 'Fake', url: 'javascript:alert(1)' },
    1,
    'Casa',
  );
  assert.equal(invalid, null);
});

test('analyzeCheapestListings separates Novos and Usados and calculates honest savings', () => {
  const listings = [
    normalizeCheapestItem(
      {
        title: 'Air Fryer Mondial 4L - Loja A',
        price: 300,
        shippingText: 'Frete grátis',
        condition: 'novo',
        seller: 'Loja A',
        url: 'https://produto.mercadolivre.com.br/MLB-1',
      },
      0,
    ),
    normalizeCheapestItem(
      {
        title: 'Air Fryer Mondial 4L - Loja B',
        price: 400,
        shippingText: '',
        condition: 'novo',
        seller: 'Loja B',
        url: 'https://produto.mercadolivre.com.br/MLB-2',
      },
      1,
    ),
    normalizeCheapestItem(
      {
        title: 'Air Fryer Mondial 4L - Usada',
        price: 180,
        shippingText: 'A calcular',
        condition: 'usado',
        seller: 'Vendedor Particular',
        url: 'https://produto.mercadolivre.com.br/MLB-3',
      },
      2,
    ),
    normalizeCheapestItem(
      {
        title: 'Air Fryer Mondial 4L - Usada 2',
        price: 220,
        shippingText: '',
        condition: 'usado',
        seller: '',
        url: 'https://produto.mercadolivre.com.br/MLB-4',
      },
      3,
    ),
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  const analysis = analyzeCheapestListings(listings);

  assert.equal(analysis.totalCount, 4);
  assert.equal(analysis.groups.novo.items.length, 2);
  assert.equal(analysis.groups.novo.averagePrice, 350);
  assert.equal(analysis.groups.novo.cheapestItem?.price, 300);
  assert.equal(analysis.groups.novo.savingsAmount, 50);
  assert.equal(analysis.groups.novo.savingsPercent, 14.3);
  assert.equal(analysis.groups.novo.items[1].shippingText, NOT_DISCLOSED);

  assert.equal(analysis.groups.usado.items.length, 2);
  assert.equal(analysis.groups.usado.averagePrice, 200);
  assert.equal(analysis.groups.usado.cheapestItem?.price, 180);
  assert.equal(analysis.groups.usado.savingsAmount, 20);
  assert.equal(analysis.groups.usado.savingsPercent, 10);
  assert.equal(analysis.groups.usado.items[1].seller, NOT_DISCLOSED);

  assert.equal(analysis.overallCheapest?.price, 300);
  assert.equal(analysis.overallCheapestSavingsAmount, 50);
});

test('extractJsonPayload extracts JSON from fenced markdown blocks', () => {
  const payload = extractJsonPayload<{ items: number[] }>(
    'Aqui está o resultado:\n```json\n{"items": [1, 2, 3]}\n```\nFim.',
  );
  assert.deepEqual(payload, { items: [1, 2, 3] });
});

test('parseSoldCountValue parses Brazilian disclosed sales strings accurately', () => {
  assert.equal(parseSoldCountValue('+10 mil vendidos'), 10000);
  assert.equal(parseSoldCountValue('Mais de 5\u00a0mil compras no mês passado'), 5000);
  assert.equal(parseSoldCountValue('+500 vendidos'), 500);
  assert.equal(parseSoldCountValue('1.250 vendidos'), 1250);
  assert.equal(parseSoldCountValue('Mais de 400 compras no mês passado'), 400);
  assert.equal(parseSoldCountValue(NOT_DISCLOSED), 0);
  assert.equal(parseSoldCountValue(null), 0);
  assert.equal(toMercadoLibreSlug('Fone Bluetooth 5.3'), 'fone-bluetooth-5-3');
});

test('parseMercadoLibrePublicHtml extracts poly-cards without API and ignores challenge HTML', () => {
  const challengeHtml = '<html><body>account-verification suspicious-traffic</body></html>';
  assert.deepEqual(parseMercadoLibrePublicHtml(challengeHtml, 'Eletrônicos'), []);

  const mlHtml = `
    <html><body>
      <ul>
        <li class="ui-search-layout__item">
          <div class="poly-card">
            <img src="https://http2.mlstatic.com/D_NQ_NP_999111-MLB.webp" />
            <a class="poly-component__title" href="https://produto.mercadolivre.com.br/MLB-999111-fone-jbl#tracking=1">Fone JBL Tune 520BT Original</a>
            <span class="poly-component__seller">Por JBL Oficial</span>
            <div class="poly-price__current">
              <span class="andes-money-amount__fraction">219</span>
              <span class="andes-money-amount__cents">90</span>
            </div>
            <span>Novo | +10 mil vendidos</span>
            <span>Frete grátis</span>
          </div>
        </li>
      </ul>
    </body></html>
  `;
  const parsed = parseMercadoLibrePublicHtml(mlHtml, 'Eletrônicos e Áudio');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].soldCount, 10000);
  assert.equal(parsed[0].bestseller.soldText, '+10 mil vendidos');
  assert.equal(parsed[0].bestseller.price, 219.9);
  assert.equal(parsed[0].bestseller.seller, 'JBL Oficial');
  assert.equal(parsed[0].bestseller.imageUrl, 'https://http2.mlstatic.com/D_NQ_NP_999111-MLB.webp');
  assert.equal(parsed[0].bestseller.url, 'https://produto.mercadolivre.com.br/MLB-999111-fone-jbl');
  assert.equal(parsed[0].cheapest.shippingText, 'Frete grátis');
  assert.equal(parsed[0].cheapest.condition, 'novo');

  const productHtml = `<html><head>
    <meta property="og:title" content="Air Fryer Mondial 4L - R$ 279,90" />
    <meta property="og:image" content="https://http2.mlstatic.com/D_NQ_NP_777888-MLB.webp" />
    <meta itemprop="price" content="279.90" />
  </head><body><span>Novo | +5 mil vendidos</span><span>Frete grátis</span></body></html>`;
  const single = parseMercadoLibreProductMetaHtml(
    productHtml,
    'https://produto.mercadolivre.com.br/MLB-777888-air-fryer',
    'Casa e Cozinha',
  );
  assert.ok(single);
  assert.equal(single.bestseller.title, 'Air Fryer Mondial 4L');
  assert.equal(single.bestseller.price, 279.9);
  assert.equal(single.soldCount, 5000);
  assert.equal(single.bestseller.soldText, '+5 mil vendidos');
  assert.equal(single.cheapest.shippingText, 'Frete grátis');
  assert.equal(single.cheapest.condition, 'novo');
});

test('parseAmazonBrSearchHtml extracts disclosed sales, photo, price, and skips sponsored items', () => {
  const pad = ' '.repeat(1000);
  const html = `<html><body>${pad}
    <div data-component-type="s-search-result">
      <span>Patrocinado</span>
      <a href="/dp/B0SPONSOR1"><h2><span>Anúncio Patrocinado</span></h2></a>
      <span class="a-price"><span class="a-offscreen">R$ 50,00</span></span>
    </div>
    <div data-component-type="s-search-result">
      <img class="s-image" src="https://m.media-amazon.com/images/I/61TNh5cVcsL._AC_UL320_.jpg" alt="JBL Tune 530BT" />
      <a href="/JBL-Tune/dp/B0GM1LSHQF/ref=sr_1_1"><h2><span>JBL Tune 530BT Fone Bluetooth</span></h2></a>
      <span class="a-price"><span class="a-offscreen">R$&nbsp;196,00</span></span>
      <span>Mais de 5&nbsp;mil compras no mês passado</span>
      <span>Frete GRÁTIS</span>
    </div>
  </body></html>`;
  const parsed = parseAmazonBrSearchHtml(html, 'Eletrônicos e Áudio');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].soldCount, 5000);
  assert.equal(parsed[0].bestseller.price, 196);
  assert.equal(parsed[0].bestseller.soldText, 'Mais de 5 mil compras no mês passado');
  assert.equal(parsed[0].bestseller.url, 'https://www.amazon.com.br/dp/B0GM1LSHQF');
  assert.equal(parsed[0].cheapest.shippingText, 'Frete grátis');
  assert.equal(matchesQueryRelevance('Fone de Ouvido Estéreo com Fio P2', 'fone bluetooth'), false);
});

test('parseBuscapeHit extracts real price, photo, merchant filter, and used detection', () => {
  const used = parseBuscapeHit(
    {
      objectId: 'product99',
      name: 'iPhone 15 128GB Seminovo Vitrine',
      price: 3499.9,
      image: 'https://image.zst.com.br/iphone15.jpg',
      url: '/celular/iphone-15-usado',
      position: 2,
      popularityScore: 5000,
      bestOffer: { merchantName: 'Amazon' },
    },
    0,
    'Celulares e Acessórios',
    'amazon',
  );
  assert.ok(used);
  assert.equal(used.cheapest.condition, 'usado');
  assert.equal(used.cheapest.shippingText, NOT_DISCLOSED);
  assert.equal(used.bestseller.soldText, NOT_DISCLOSED);
  assert.equal(used.cheapest.url, 'https://www.buscape.com.br/celular/iphone-15-usado');

  // Filtered out when merchant does not match
  const filteredOut = parseBuscapeHit(
    {
      name: 'Fone Bluetooth',
      price: 99,
      url: '/fone/x',
      bestOffer: { merchantName: 'KaBuM!' },
    },
    1,
    'Eletrônicos',
    'amazon',
  );
  assert.equal(filteredOut, null);
  assert.equal(inferConditionFromRetailTitle('Fone Bluetooth JBL Novo'), 'novo');
  assert.equal(matchMerchantFilterForDomain('www.amazon.com.br'), 'amazon');
  assert.equal(matchesQueryRelevance('Fone de Ouvido Bluetooth JBL 520BT', 'fone bluetooth'), true);
  assert.equal(matchesQueryRelevance('Cabo Carregador USB-C 2m', 'fone bluetooth'), false);
});

test('parseJsonLdProductsFromHtml extracts valid Product schema from store HTML', () => {
  const html = `<html><head><script type="application/ld+json">
    {"@type":"Product","name":"Cafeteira Expresso 220V","image":"https://loja.com.br/img.jpg","offers":{"@type":"Offer","price":"499.90","url":"/cafeteira"}}
  </script></head></html>`;
  const items = parseJsonLdProductsFromHtml(html, 'https://loja.com.br/busca');
  assert.equal(items.length, 1);
  assert.equal(items[0].price, 499.9);
  assert.equal(items[0].url, 'https://loja.com.br/cafeteira');
  assert.equal(items[0].shippingText, NOT_DISCLOSED);
});

test('SearchCache caches results and deduplicates concurrent in-flight requests', async () => {
  const cache = new SearchCache<{ n: number }>(60_000, 10);
  const key = normalizeCacheKey('cheapest', '  Fone   Blúetooth ', 'www.mercadolivre.com.br');
  assert.equal(key, 'cheapest::mercadolivre.com.br::fone bluetooth');

  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 25));
    return { n: calls };
  };

  // Concurrent identical requests must execute fetcher only once
  const [r1, r2] = await Promise.all([
    cache.getOrFetch(key, fetcher),
    cache.getOrFetch(key, fetcher),
  ]);
  assert.equal(calls, 1);
  assert.equal(r1.value.n, 1);
  assert.equal(r2.value.n, 1);

  // Subsequent request hits cache immediately without calling fetcher
  const r3 = await cache.getOrFetch(key, fetcher);
  assert.equal(calls, 1);
  assert.equal(r3.fromCache, true);
  assert.equal(r3.value.n, 1);
});

