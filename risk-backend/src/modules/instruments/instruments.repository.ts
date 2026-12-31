import type { PoolClient } from 'pg';

export interface InstrumentRow {
  id: string;
  user_id: string | null;
  symbol: string;
  name: string;
  asset_class: string;
  base_currency: string;
  quote_currency: string;
  pip_size: string;
  contract_size: string;
  lot_step: string;
  min_lot: string;
  max_lot: string;
  is_active: boolean;
  created_at: Date;
}

export class InstrumentsRepository {
  async listAvailable(client: PoolClient, userId: string): Promise<InstrumentRow[]> {
    const res = await client.query<InstrumentRow>(
      `SELECT id, user_id, symbol, name, asset_class, base_currency, quote_currency,
              pip_size, contract_size, lot_step, min_lot, max_lot, is_active, created_at
         FROM instruments
        WHERE (user_id IS NULL OR user_id = $1) AND is_active = true
        ORDER BY (user_id IS NULL) DESC, symbol ASC`,
      [userId],
    );
    return res.rows;
  }

  async findByIdOrSymbol(
    client: PoolClient,
    userId: string,
    id?: string,
    symbol?: string,
  ): Promise<InstrumentRow | null> {
    if (id) {
      const res = await client.query<InstrumentRow>(
        `SELECT id, user_id, symbol, name, asset_class, base_currency, quote_currency,
                pip_size, contract_size, lot_step, min_lot, max_lot, is_active, created_at
           FROM instruments
          WHERE id = $1 AND (user_id IS NULL OR user_id = $2)`,
        [id, userId],
      );
      return res.rows[0] ?? null;
    }
    if (symbol) {
      const res = await client.query<InstrumentRow>(
        `SELECT id, user_id, symbol, name, asset_class, base_currency, quote_currency,
                pip_size, contract_size, lot_step, min_lot, max_lot, is_active, created_at
           FROM instruments
          WHERE symbol = $1 AND (user_id IS NULL OR user_id = $2)
          ORDER BY (user_id IS NOT NULL) DESC
          LIMIT 1`,
        [symbol.toUpperCase(), userId],
      );
      return res.rows[0] ?? null;
    }
    return null;
  }

  async createCustom(
    client: PoolClient,
    userId: string,
    input: {
      symbol: string;
      name: string;
      assetClass: string;
      baseCurrency: string;
      quoteCurrency: string;
      pipSize: string;
      contractSize: string;
      lotStep: string;
      minLot: string;
      maxLot: string;
    },
  ): Promise<InstrumentRow> {
    const res = await client.query<InstrumentRow>(
      `INSERT INTO instruments
         (user_id, symbol, name, asset_class, base_currency, quote_currency,
          pip_size, contract_size, lot_step, min_lot, max_lot)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, user_id, symbol, name, asset_class, base_currency, quote_currency,
                 pip_size, contract_size, lot_step, min_lot, max_lot, is_active, created_at`,
      [
        userId,
        input.symbol,
        input.name,
        input.assetClass,
        input.baseCurrency,
        input.quoteCurrency,
        input.pipSize,
        input.contractSize,
        input.lotStep,
        input.minLot,
        input.maxLot,
      ],
    );
    return res.rows[0];
  }
}
