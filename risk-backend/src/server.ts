import { buildApp } from './app';
import { loadConfig } from './config/env';
import { createPool } from './db/pool';
import { createMailTransport } from './modules/mail';

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.APP_DATABASE_URL);
  const app = await buildApp({ config, pool, mail: createMailTransport(config) });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: '0.0.0.0', port: config.PORT });
}

main().catch((err) => {
  // Configuration errors list variable names only, never values.
  console.error(err instanceof Error ? err.message : 'startup failed');
  process.exit(1);
});
