import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOT_DISCLOSED,
  analyzeCheapestListings,
  extractJsonPayload,
  formatBrl,
  normalizeBestsellerItem,
  normalizeCheapestItem,
  normalizeCondition,
  parseBrlPrice,
  sanitizeExternalUrl,
  validateStoreUrl,
} from './radarLogic';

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

  // Overall cheapest prioritizes Novo group's own average rather than mixing Usado
  assert.equal(analysis.overallCheapest?.price, 300);
  assert.equal(analysis.overallCheapestSavingsAmount, 50);
});

test('extractJsonPayload extracts JSON from fenced markdown blocks', () => {
  const payload = extractJsonPayload<{ items: number[] }>(
    'Aqui está o resultado:\n```json\n{"items": [1, 2, 3]}\n```\nFim.',
  );
  assert.deepEqual(payload, { items: [1, 2, 3] });
});
