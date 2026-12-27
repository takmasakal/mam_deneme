const { encryptCredentials, decryptCredentials, readEncryptionKey } = require('../services/s3ShareSettingsService');

function createIntegrationCredentialStore({ pool }) {
  async function ensureSchema() {
    await pool.query(`CREATE TABLE IF NOT EXISTS integration_user_credentials (
      integration_id TEXT NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
      principal TEXT NOT NULL,
      encrypted_credentials TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (integration_id, principal)
    )`);
  }
  async function save(integrationId, principal, input) {
    if (!principal) throw new Error('Authenticated MetMAM user is required.');
    const username = String(input.username || '').trim();
    const password = String(input.password || '');
    if (!username || !password || username.length > 256 || password.length > 4096) {
      throw new Error('Tedial username and password are required.');
    }
    const encrypted = encryptCredentials({ username, password }, readEncryptionKey());
    await pool.query(`INSERT INTO integration_user_credentials (integration_id, principal, encrypted_credentials)
      VALUES ($1, $2, $3) ON CONFLICT (integration_id, principal)
      DO UPDATE SET encrypted_credentials = EXCLUDED.encrypted_credentials, updated_at = NOW()`,
    [integrationId, principal, encrypted]);
  }
  async function get(integrationId, principal) {
    if (!principal) throw new Error('Authenticated MetMAM user is required.');
    const result = await pool.query(`SELECT encrypted_credentials FROM integration_user_credentials
      WHERE integration_id = $1 AND principal = $2`, [integrationId, principal]);
    if (!result.rows[0]) throw new Error('Tedial credentials have not been saved for this MetMAM user.');
    return decryptCredentials(result.rows[0].encrypted_credentials, readEncryptionKey());
  }
  return { ensureSchema, save, get };
}
module.exports = { createIntegrationCredentialStore };
