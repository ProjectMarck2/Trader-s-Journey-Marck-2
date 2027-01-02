export type PairAssetClass = 'FOREX' | 'CRYPTO' | 'METAL' | 'OIL' | 'INDEX' | 'CUSTOM';

export interface NormalizedPair {
  symbol: string;
  compactSymbol: string;
  assetClass: PairAssetClass;
  displayIconKey: string;
}

const FIAT_CODES = new Set(['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'INR', 'SGD', 'HKD', 'CNH']);
const CRYPTO_CODES = new Set(['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'AVAX', 'MATIC', 'DOT', 'LTC', 'LINK', 'USDT', 'USDC']);
const METAL_CODES = new Set(['XAU', 'XAG', 'XPT', 'XPD', 'GOLD', 'SILVER']);
const OIL_SYMBOLS = new Set(['USOIL', 'UKOIL', 'WTI', 'BRENT', 'XTIUSD', 'XBRUSD', 'CL']);
const INDEX_SYMBOLS = new Set(['US30', 'NAS100', 'SPX500', 'US500', 'USTEC', 'GER40', 'DE40', 'UK100', 'JP225', 'NIFTY', 'BANKNIFTY', 'DXY']);

export const DEFAULT_SAVED_PAIRS: Array<{ symbol: string; assetClass: PairAssetClass; displayIconKey: string }> = [
  { symbol: 'EUR/USD', assetClass: 'FOREX', displayIconKey: 'flag_eu_us' },
  { symbol: 'GBP/USD', assetClass: 'FOREX', displayIconKey: 'flag_gb_us' },
  { symbol: 'USD/JPY', assetClass: 'FOREX', displayIconKey: 'flag_us_jp' },
];

export function normalizePairSymbol(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[\s_-]+/g, '/').replace(/[^A-Z0-9./]/g, '');
  if (cleaned.includes('/')) {
    const parts = cleaned.split('/').filter(Boolean);
    if (parts.length === 2) return `${parts[0]}/${parts[1]}`;
    return parts.join('');
  }
  const compact = cleaned;
  if (OIL_SYMBOLS.has(compact) || INDEX_SYMBOLS.has(compact)) return compact;
  if (compact.length === 6) {
    const a = compact.slice(0, 3);
    const b = compact.slice(3, 6);
    if (METAL_CODES.has(a) || (FIAT_CODES.has(a) && FIAT_CODES.has(b)) || (CRYPTO_CODES.has(a) && FIAT_CODES.has(b))) {
      return `${a}/${b}`;
    }
  }
  for (const quote of ['USDT', 'USDC', 'USD', 'EUR', 'GBP', 'JPY', 'BTC', 'ETH']) {
    if (compact.endsWith(quote) && compact.length > quote.length) {
      const base = compact.slice(0, compact.length - quote.length);
      if (CRYPTO_CODES.has(base) || METAL_CODES.has(base) || FIAT_CODES.has(base)) {
        return `${base}/${quote}`;
      }
    }
  }
  return compact;
}

export function classifyAssetClass(normalizedSymbol: string): PairAssetClass {
  const compact = normalizedSymbol.replace('/', '');
  if (OIL_SYMBOLS.has(compact)) return 'OIL';
  if (INDEX_SYMBOLS.has(compact)) return 'INDEX';
  if (normalizedSymbol.includes('/')) {
    const [base, quote] = normalizedSymbol.split('/');
    if (METAL_CODES.has(base) || METAL_CODES.has(quote)) return 'METAL';
    if (CRYPTO_CODES.has(base) || CRYPTO_CODES.has(quote)) return 'CRYPTO';
    if (FIAT_CODES.has(base) && FIAT_CODES.has(quote)) return 'FOREX';
  }
  if (compact.startsWith('XAU') || compact.startsWith('XAG')) return 'METAL';
  if (CRYPTO_CODES.has(compact)) return 'CRYPTO';
  return 'CUSTOM';
}

export function displayIconKeyFor(normalizedSymbol: string, assetClass: PairAssetClass): string {
  if (assetClass === 'FOREX' && normalizedSymbol.includes('/')) {
    const [base, quote] = normalizedSymbol.split('/');
    return `flag_${base.slice(0, 2).toLowerCase()}_${quote.slice(0, 2).toLowerCase()}`;
  }
  if (assetClass === 'METAL') return 'metal_gold';
  if (assetClass === 'OIL') return 'commodity_oil';
  if (assetClass === 'INDEX') return 'index_chart';
  if (assetClass === 'CRYPTO') {
    const base = normalizedSymbol.split('/')[0].toLowerCase();
    return `crypto_${base}`;
  }
  return 'custom_pair';
}

export function normalizeAndClassifyPair(raw: string): NormalizedPair {
  const symbol = normalizePairSymbol(raw);
  const assetClass = classifyAssetClass(symbol);
  return {
    symbol,
    compactSymbol: symbol.replace('/', ''),
    assetClass,
    displayIconKey: displayIconKeyFor(symbol, assetClass),
  };
}
