import { migrate, recreateDatabase, TEST_APP_PASSWORD, TEST_DB, urlFor } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { provision } = require('../../scripts/provision-app-role');

export default async function globalSetup(): Promise<void> {
  await recreateDatabase(TEST_DB);
  await migrate(TEST_DB, 'up');
  // The runtime role is created NOLOGIN by the migrations; give it a password for tests.
  await provision(urlFor(TEST_DB), TEST_APP_PASSWORD);
}
