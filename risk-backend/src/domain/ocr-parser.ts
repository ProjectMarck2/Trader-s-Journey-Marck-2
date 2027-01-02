import { D } from '../common/decimal';
import { normalizeAndClassifyPair, PairAssetClass } from './pair-classifier';

export interface TradingViewAxisBox {
  color: 'grey' | 'green' | 'red';
  price: string | number;
  y?: number; // lower y = higher on screen (optional)
}

export interface ParsedOcrTrade {
  pair: string | null;
  asset_class: PairAssetClass | null;
  side: 'BUY' | 'SELL' | null;
  lots: string | null;
  entry: string | null;
  exit: string | null;
  sl: string | null;
  tp: string | null;
  pnl: string | null;
  date: string | null;
  open_time: string | null;
  close_time: string | null;
  confidence: number;
  detected_fields: string[];
}

function cleanSignedDecimal(raw: string): string | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, '-') // unicode minus -> ASCII minus
    .replace(/\$/g, '')
    .replace(/\s+/g, '');
  // Handle European comma decimal e.g. "1,0850" vs thousands "1,234.56"
  let normalized = trimmed;
  if (/^-?\d+,\d{1,5}$/.test(normalized) && !normalized.includes('.')) {
    normalized = normalized.replace(',', '.');
  } else {
    normalized = normalized.replace(/,/g, '');
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return null;
  try {
    return D(normalized).toString();
  } catch {
    return null;
  }
}

export function parseTradeScreenshotInput(input: {
  rawText?: string | null;
  axisBoxes?: TradingViewAxisBox[] | null;
  outcomeHint?: 'profit' | 'loss' | 'tp' | 'sl' | null;
}): ParsedOcrTrade {
  const result: ParsedOcrTrade = {
    pair: null,
    asset_class: null,
    side: null,
    lots: null,
    entry: null,
    exit: null,
    sl: null,
    tp: null,
    pnl: null,
    date: null,
    open_time: null,
    close_time: null,
    confidence: 0,
    detected_fields: [],
  };

  const mark = (field: string) => {
    if (!result.detected_fields.includes(field)) result.detected_fields.push(field);
  };

  // 1. Parse TradingView right-axis colored boxes (Grey = Entry, Green = TP, Red = SL)
  if (input.axisBoxes && input.axisBoxes.length > 0) {
    let grey: TradingViewAxisBox | undefined;
    let green: TradingViewAxisBox | undefined;
    let red: TradingViewAxisBox | undefined;
    for (const b of input.axisBoxes) {
      if (b.color === 'grey') grey = b;
      if (b.color === 'green') green = b;
      if (b.color === 'red') red = b;
    }

    if (grey) {
      const p = cleanSignedDecimal(String(grey.price));
      if (p) {
        result.entry = p;
        mark('entry');
      }
    }
    if (green) {
      const p = cleanSignedDecimal(String(green.price));
      if (p) {
        result.tp = p;
        mark('tp');
      }
    }
    if (red) {
      const p = cleanSignedDecimal(String(red.price));
      if (p) {
        result.sl = p;
        mark('sl');
      }
    }

    // Green above Red => BUY; Red above Green => SELL
    if (green && red) {
      const greenAboveRed =
        green.y !== undefined && red.y !== undefined
          ? green.y < red.y
          : D(String(green.price)).gt(D(String(red.price)));
      result.side = greenAboveRed ? 'BUY' : 'SELL';
      mark('side');
    }
  }

  // 2. Parse MT4 / MT5 / generic trade ticket OCR text
  const raw = (input.rawText ?? '').replace(/\r/g, '\n');
  if (raw.trim().length > 0) {
    // Pair symbol
    const pairMatch = raw.match(/\b([A-Z]{3}\/[A-Z]{3}|EURUSD|GBPUSD|USDJPY|USDCHF|USDCAD|AUDUSD|NZDUSD|EURJPY|GBPJPY|EURGBP|XAUUSD|XAU\/USD|XAGUSD|USOIL|UKOIL|BTCUSDT|BTC\/USDT|ETHUSDT|ETH\/USD|US30|NAS100|SPX500)\b/i);
    if (pairMatch) {
      const info = normalizeAndClassifyPair(pairMatch[1]);
      result.pair = info.symbol;
      result.asset_class = info.assetClass;
      mark('pair');
      mark('asset_class');
    }

    // Side + optional lots e.g. "buy 0.10" or "sell 1.5"
    const sideLotsMatch = raw.match(/\b(buy|sell)\b(?:\s+([0-9]+(?:[.,][0-9]+)?))?/i);
    if (sideLotsMatch && !result.side) {
      result.side = sideLotsMatch[1].toUpperCase() as 'BUY' | 'SELL';
      mark('side');
    }
    if (sideLotsMatch?.[2]) {
      const l = cleanSignedDecimal(sideLotsMatch[2]);
      if (l && D(l).gt(0)) {
        result.lots = l;
        mark('lots');
      }
    }
    if (!result.lots) {
      const lotLabel = raw.match(/\b(?:lots?|vol(?:ume)?)\s*[:=\n]?\s*([0-9]+(?:[.,][0-9]+)?)/i);
      if (lotLabel) {
        const l = cleanSignedDecimal(lotLabel[1]);
        if (l && D(l).gt(0)) {
          result.lots = l;
          mark('lots');
        }
      }
    }

    // Arrow price format e.g. "1.0850 -> 1.0910" or "1.0850 → 1.0820"
    const arrowMatch = raw.match(/([0-9]+(?:[.,][0-9]+)?)\s*(?:->|→|=>)\s*([0-9]+(?:[.,][0-9]+)?)/);
    if (arrowMatch) {
      const e = cleanSignedDecimal(arrowMatch[1]);
      const x = cleanSignedDecimal(arrowMatch[2]);
      if (e && !result.entry) {
        result.entry = e;
        mark('entry');
      }
      if (x && !result.exit) {
        result.exit = x;
        mark('exit');
      }
    }

    // Labeled S/L, T/P, Entry, Exit (handles colon or next-line value)
    const slMatch = raw.match(/\b(?:S\/L|SL|Stop\s*Loss)\s*[:=\n]?\s*([0-9]+(?:[.,][0-9]+)?)/i);
    if (slMatch && !result.sl) {
      const v = cleanSignedDecimal(slMatch[1]);
      if (v) {
        result.sl = v;
        mark('sl');
      }
    }
    const tpMatch = raw.match(/\b(?:T\/P|TP|Take\s*Profit)\s*[:=\n]?\s*([0-9]+(?:[.,][0-9]+)?)/i);
    if (tpMatch && !result.tp) {
      const v = cleanSignedDecimal(tpMatch[1]);
      if (v) {
        result.tp = v;
        mark('tp');
      }
    }
    const entryMatch = raw.match(/\b(?:Entry|Open\s*Price)\s*[:=\n]?\s*([0-9]+(?:[.,][0-9]+)?)/i);
    if (entryMatch && !result.entry) {
      const v = cleanSignedDecimal(entryMatch[1]);
      if (v) {
        result.entry = v;
        mark('entry');
      }
    }
    const exitMatch = raw.match(/\b(?:Exit|Close\s*Price)\s*[:=\n]?\s*([0-9]+(?:[.,][0-9]+)?)/i);
    if (exitMatch && !result.exit) {
      const v = cleanSignedDecimal(exitMatch[1]);
      if (v) {
        result.exit = v;
        mark('exit');
      }
    }

    // Signed P&L — preserves negative "-" for losses!
    const pnlMatch =
      raw.match(/\b(?:Profit|P\/L|PnL|Net\s*P\/L)\s*[:=\n]?\s*([−–—+-]?\s*\$?\s*[0-9]+(?:[.,][0-9]+)?)/i) ??
      raw.match(/([−–—+-]\s*\$?\s*[0-9]+(?:[.,][0-9]{2}))\s*$/m);
    if (pnlMatch) {
      const v = cleanSignedDecimal(pnlMatch[1]);
      if (v !== null) {
        result.pnl = v;
        mark('pnl');
      }
    }

    // Date & times
    const dateMatch = raw.match(/\b(\d{4}[./-]\d{2}[./-]\d{2})\b/);
    if (dateMatch) {
      result.date = dateMatch[1].replace(/[./]/g, '-');
      mark('date');
    }
    const times = [...raw.matchAll(/\b([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/g)].map((m) => m[0]);
    if (times.length >= 1) {
      result.open_time = times[0];
      mark('open_time');
    }
    if (times.length >= 2) {
      result.close_time = times[1];
      mark('close_time');
    }
  }

  // Infer exit from TP/SL when outcome is known (TradingView box rule)
  if (!result.exit && (result.tp || result.sl)) {
    const hint = input.outcomeHint;
    if (hint === 'profit' || hint === 'tp' || (result.pnl !== null && D(result.pnl).gt(0))) {
      if (result.tp) {
        result.exit = result.tp;
        mark('exit');
      }
    } else if (hint === 'loss' || hint === 'sl' || (result.pnl !== null && D(result.pnl).lt(0))) {
      if (result.sl) {
        result.exit = result.sl;
        mark('exit');
      }
    }
  }

  const keyFields = ['pair', 'side', 'lots', 'entry', 'exit', 'sl', 'tp', 'pnl', 'date'];
  const hitCount = keyFields.filter((f) => result.detected_fields.includes(f)).length;
  result.confidence = Math.min(1, Number((hitCount / keyFields.length).toFixed(2)));
  return result;
}
