function normalizeList(value) {
  return Array.from(new Set((Array.isArray(value) ? value : [])
    .map((item) => String(item || '').trim().toLowerCase())
    .filter(Boolean)));
}

function integrationKind(item = {}) {
  if (item.type === 'tedial-legacy-tarsys4') return 'legacy';
  const identity = `${item.type || ''} ${item.name || ''} ${item.localizedNames?.tr || ''}`.toLowerCase();
  if (/\bsas\b|belgelik/.test(identity)) return 'sas';
  if (/e-radyo|e-radio|radio|radyo|midas/.test(identity)) return 'radio';
  return 'generic';
}

function mapRow(row = {}) {
  const config = row.config || {};
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    enabled: Boolean(row.enabled),
    config,
    localizedNames: config.localizedNames && typeof config.localizedNames === 'object' ? config.localizedNames : { tr: row.name },
    allowedUsers: row.allowed_users || [],
    allowedGroups: row.allowed_groups || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by || ''
  };
}

function normalizeConnectionConfig(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const connectionMode = ['none', 'api', 'microservice'].includes(source.connectionMode) ? source.connectionMode : 'none';
  const authMode = ['none', 'keycloak_password', 'client_credentials', 'api_key'].includes(source.authMode) ? source.authMode : 'none';
  const cleanUrl = (raw, field) => {
    const text = String(raw || '').trim();
    if (!text) return '';
    try {
      const parsed = new URL(text);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
      return parsed.toString().replace(/\/$/, '');
    } catch (_error) {
      throw new Error(`${field} geçerli bir HTTP(S) adresi olmalıdır`);
    }
  };
  const secretEnv = String(source.secretEnv || '').trim();
  if (secretEnv && !/^[A-Z][A-Z0-9_]{2,127}$/.test(secretEnv)) throw new Error('Gizli bilgi ortam değişkeni geçersiz');
  return {
    connectionMode,
    baseUrl: cleanUrl(source.baseUrl, 'Servis / API adresi'),
    authMode,
    tokenUrl: cleanUrl(source.tokenUrl, 'Token adresi'),
    clientId: String(source.clientId || '').trim().slice(0, 200),
    username: String(source.username || '').trim().slice(0, 200),
    secretEnv
  };
}

function createIntegrationService({ pool, idFactory, providers = [], fallbackProvider = null } = {}) {
  if (!pool) throw new Error('pool is required');
  if (typeof idFactory !== 'function') throw new Error('idFactory is required');
  const providerMap = new Map(providers.map((provider) => [provider.type, provider]));
  const configuredPreviewMode = String(process.env.MAM_INTEGRATION_PREVIEW_MODE || '').trim().toLowerCase();
  const previewMode = configuredPreviewMode === 'true';

  async function ensureSchema() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS integration_settings (
        settings_id TEXT PRIMARY KEY,
        enabled BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL,
        updated_by TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO integration_settings (settings_id, enabled, updated_at)
      VALUES ('global', FALSE, NOW())
      ON CONFLICT (settings_id) DO NOTHING;
      CREATE TABLE IF NOT EXISTS integrations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT FALSE,
        config JSONB NOT NULL DEFAULT '{}'::jsonb,
        allowed_users TEXT[] NOT NULL DEFAULT '{}',
        allowed_groups TEXT[] NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        updated_by TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS integrations_enabled_idx ON integrations (enabled, type);
    `);
  }

  async function getGlobalSettings() {
    const result = await pool.query("SELECT * FROM integration_settings WHERE settings_id = 'global' LIMIT 1");
    const row = result.rows[0] || {};
    return { enabled: Boolean(row.enabled), updatedAt: row.updated_at, updatedBy: row.updated_by || '' };
  }

  async function setGlobalEnabled(enabled, actor = '') {
    const result = await pool.query(
      `UPDATE integration_settings SET enabled = $1, updated_at = NOW(), updated_by = $2
       WHERE settings_id = 'global' RETURNING *`,
      [Boolean(enabled), String(actor || '')]
    );
    const row = result.rows[0];
    return { enabled: Boolean(row.enabled), updatedAt: row.updated_at, updatedBy: row.updated_by || '' };
  }

  async function listAll() {
    const result = await pool.query('SELECT * FROM integrations ORDER BY name ASC, created_at ASC');
    return result.rows.map(mapRow);
  }

  function validateInput(input = {}) {
    const localizedNames = input.localizedNames && typeof input.localizedNames === 'object' && !Array.isArray(input.localizedNames)
      ? { tr: String(input.localizedNames.tr || '').trim() }
      : { tr: String(input.name || '').trim() };
    const name = localizedNames.tr || String(input.name || '').trim();
    const type = String(input.type || '').trim().toLowerCase();
    if (!name) throw new Error('Türkçe entegrasyon adı zorunludur');
    if (!type) throw new Error('Entegrasyon kodu zorunludur');
    if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(type)) throw new Error('Entegrasyon kodu yalnızca küçük harf, rakam, nokta, tire ve alt çizgi içerebilir');
    const incomingConfig = normalizeConnectionConfig(input.config);
    const providerConfig = providerMap.get(type)?.normalizeConfig?.(input.config || {}) || {};
    return {
      name,
      type,
      enabled: Boolean(input.enabled),
      config: { ...incomingConfig, ...providerConfig, localizedNames },
      localizedNames,
      allowedUsers: normalizeList(input.allowedUsers),
      allowedGroups: normalizeList(input.allowedGroups)
    };
  }

  async function create(input, actor = '') {
    const value = validateInput(input);
    const now = new Date().toISOString();
    const result = await pool.query(
      `INSERT INTO integrations
       (id, name, type, enabled, config, allowed_users, allowed_groups, created_at, updated_at, updated_by)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$8,$9) RETURNING *`,
      [idFactory(), value.name, value.type, value.enabled, JSON.stringify(value.config), value.allowedUsers, value.allowedGroups, now, actor]
    );
    return mapRow(result.rows[0]);
  }

  async function update(id, input, actor = '') {
    const current = await pool.query('SELECT * FROM integrations WHERE id = $1 LIMIT 1', [id]);
    if (!current.rows[0]) return null;
    const previous = mapRow(current.rows[0]);
    const value = validateInput({ ...previous, ...input, config: { ...previous.config, ...(input.config || {}) } });
    const result = await pool.query(
      `UPDATE integrations SET name=$2, type=$3, enabled=$4, config=$5::jsonb,
       allowed_users=$6, allowed_groups=$7, updated_at=NOW(), updated_by=$8 WHERE id=$1 RETURNING *`,
      [id, value.name, value.type, value.enabled, JSON.stringify(value.config), value.allowedUsers, value.allowedGroups, actor]
    );
    return mapRow(result.rows[0]);
  }

  async function remove(id) {
    const result = await pool.query('DELETE FROM integrations WHERE id = $1 RETURNING id', [id]);
    return Boolean(result.rows[0]);
  }

  async function listAvailableForUser(user = {}) {
    const settings = await getGlobalSettings();
    const all = await listAll();
    const hasAccess = (item) => {
      if (user.isSuperAdmin) return true;
      const userKeys = normalizeList([user.username, user.email]);
      const groupKeys = normalizeList(user.groups);
      return item.allowedUsers.some((key) => userKeys.includes(String(key).toLowerCase()))
        || item.allowedGroups.some((key) => groupKeys.includes(String(key).toLowerCase()));
    };
    // Preview mode simulates provider connectivity only. It must never bypass
    // the administrator's global/per-integration switches or access rules.
    const isAvailable = (item) => settings.enabled && item.enabled && hasAccess(item);

    return all.filter(isAvailable).map((item) => {
      const kind = integrationKind(item);
      const provider = providerMap.get(item.type);
  const displayName = kind === 'sas' ? 'SAS' : kind === 'radio' ? 'e-Radyo' : (item.localizedNames?.tr || item.name);
      return {
        id: item.id,
        type: item.type,
        name: displayName,
        displayName,
        enabled: true,
        previewMode: provider?.previewMode ?? previewMode,
        ...(provider?.status ? { status: kind === 'legacy' && item.config?.authUrl && item.config?.searchUrl
          ? 'ready_for_search' : provider.status } : {}),
        ...(provider?.searchFilters ? { searchFilters: provider.searchFilters.filter((filter) =>
          filter === 'all' || !Array.isArray(user.allowedAssetTypes) || user.allowedAssetTypes.includes(filter === 'image' ? 'photo' : filter)) } : {}),
        mediaTypes: provider?.mediaTypes || (kind === 'radio' ? ['audio'] : ['video', 'audio', 'document', 'photo', 'other'])
      };
    });
  }

  async function testConnection(id, user) {
    const result = await pool.query('SELECT * FROM integrations WHERE id = $1 LIMIT 1', [id]);
    if (!result.rows[0]) return null;
    const integration = mapRow(result.rows[0]);
    const provider = providerMap.get(integration.type) || fallbackProvider;
    if (!provider?.testConnection) {
      return { connected: false, status: 'adapter_required', message: 'Bu entegrasyon türü için bağlantı adaptörü henüz eklenmedi.' };
    }
    return provider.testConnection(integration, user);
  }

  async function getById(id) {
    const result = await pool.query('SELECT * FROM integrations WHERE id = $1 LIMIT 1', [id]);
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  return { ensureSchema, getGlobalSettings, setGlobalEnabled, listAll, getById, create, update, remove, listAvailableForUser, testConnection, previewMode };
}

module.exports = { createIntegrationService };
