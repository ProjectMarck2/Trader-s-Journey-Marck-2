'use strict';
/**
 * Gives the runtime role `risk_app` a login password.
 * Migrations create the role as NOLOGIN so no password ever lives in SQL files.
 *
 * Usage:  DATABASE_ADMIN_URL=... RISK_APP_PASSWORD=... npm run db:provision
 */
const { Client } = require('pg');

async function provision(adminUrl, password) {
  if (typeof password !== 'string' || password.length < 16) {
    throw new Error('RISK_APP_PASSWORD must be at least 16 characters');
  }
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'risk_app'");
    if (role.rowCount === 0) {
      throw new Error('Role risk_app does not exist. Run the migrations first.');
    }
    // format(%L) quotes the password safely as a SQL literal.
    const stmt = await client.query('SELECT format($1, $2::text) AS sql', [
      'ALTER ROLE risk_app WITH LOGIN PASSWORD %L',
      password,
    ]);
    await client.query(stmt.rows[0].sql);
  } finally {
    await client.end();
  }
}

module.exports = { provision };

if (require.main === module) {
  provision(process.env.DATABASE_ADMIN_URL, process.env.RISK_APP_PASSWORD)
    .then(() => console.log('risk_app role is ready to log in'))
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
