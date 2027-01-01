export type AppTab = 'bestsellers' | 'cheapest';

export type ItemCondition = 'novo' | 'usado' | 'nao_divulgado';

export interface GroundedSource {
  url: string;
  title: string;
}

export interface BestsellerItem {
  id: string;
  title: string;
  category: string;
  price: number | null;
  priceText: string;
  soldText: string;
  seller: string;
  imageUrl: string | null;
  url: string;
  storeName: string;
  rankLabel: string | null;
}

export interface BestsellersResponse {
  category: string;
  storeDomain: string;
  searchedAt: string;
  items: BestsellerItem[];
  sources: GroundedSource[];
  note: string | null;
  fromCache?: boolean;
  sourceLabel?: string;
}

export interface CheapestListingItem {
  id: string;
  title: string;
  price: number | null;
  priceText: string;
  shippingText: string;
  condition: ItemCondition;
  conditionLabel: string;
  seller: string;
  imageUrl: string | null;
  url: string;
  storeName: string;
}

export interface ConditionGroupSummary {
  condition: ItemCondition;
  label: string;
  items: CheapestListingItem[];
  pricedCount: number;
  averagePrice: number | null;
  cheapestItem: CheapestListingItem | null;
  savingsAmount: number | null;
  savingsPercent: number | null;
}

export interface CheapestSearchResponse {
  query: string;
  storeDomain: string;
  searchedAt: string;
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
  sources: GroundedSource[];
  note: string | null;
  fromCache?: boolean;
  sourceLabel?: string;
}

export interface CategoryOption {
  id: string;
  label: string;
  searchContext: string;
}

export const ML_CATEGORIES: CategoryOption[] = [
  {
    id: 'destaques',
    label: 'Destaques Gerais',
    searchContext: 'Mais vendidos em destaque geral no Mercado Livre Brasil',
  },
  {
    id: 'eletronicos',
    label: 'Eletrônicos e Áudio',
    searchContext: 'Mais vendidos em Eletrônicos, Áudio e Vídeo no Mercado Livre Brasil',
  },
  {
    id: 'celulares',
    label: 'Celulares e Acessórios',
    searchContext: 'Mais vendidos em Celulares, Smartphones e Acessórios no Mercado Livre Brasil',
  },
  {
    id: 'casa',
    label: 'Casa e Cozinha',
    searchContext: 'Mais vendidos em Casa, Móveis, Decoração e Cozinha no Mercado Livre Brasil',
  },
  {
    id: 'eletrodomesticos',
    label: 'Eletrodomésticos',
    searchContext: 'Mais vendidos em Eletrodomésticos e Eletroportáteis no Mercado Livre Brasil',
  },
  {
    id: 'beleza',
    label: 'Beleza e Cuidados',
    searchContext: 'Mais vendidos em Beleza, Perfumaria e Cuidados Pessoais no Mercado Livre Brasil',
  },
  {
    id: 'informatica',
    label: 'Informática e Games',
    searchContext: 'Mais vendidos em Informática, Notebooks, Periféricos e Games no Mercado Livre Brasil',
  },
  {
    id: 'ferramentas',
    label: 'Ferramentas',
    searchContext: 'Mais vendidos em Ferramentas Elétricas e Manuais no Mercado Livre Brasil',
  },
  {
    id: 'esportes',
    label: 'Esportes e Fitness',
    searchContext: 'Mais vendidos em Esportes, Suplementos e Fitness no Mercado Livre Brasil',
  },
];

export const QUICK_SEARCH_SUGGESTIONS: string[] = [
  'Air Fryer Mondial 4L',
  'Fone JBL Tune 520BT',
  'Parafusadeira Bosch 12V',
  'Echo Dot 5ª geração',
  'Creatina Growth 250g',
];
