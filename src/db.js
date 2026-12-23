const fs = require('fs');
const { Pool } = require('pg');

function readSecretFile(filePath) {
  if (!filePath) return '';
  try {
    return fs.readFileSync(filePath, 'utf8').trim();
  } catch {
    return '';
  }
}

function readEnvOrFile(name) {
  const direct = process.env[name];
  if (direct) return direct;
  return readSecretFile(process.env[`${name}_FILE`]);
}

function buildConnectionString() {
  const directUrl = readEnvOrFile('DATABASE_URL');
  if (directUrl) return directUrl;

  const user = process.env.MAM_DB_USER || process.env.POSTGRES_USER || 'postgres';
  const password = readEnvOrFile('MAM_DB_PASSWORD');
  if (!password) {
    throw new Error('Database password is missing. Set DATABASE_URL, DATABASE_URL_FILE, MAM_DB_PASSWORD, or MAM_DB_PASSWORD_FILE.');
  }
  const host = process.env.MAM_DB_HOST || 'localhost';
  const port = process.env.MAM_DB_PORT || '5432';
  const database = process.env.MAM_DB_NAME || process.env.POSTGRES_DB || 'mam_mvp';
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(database)}`;
}

const connectionString = buildConnectionString();

const pool = new Pool({ connectionString });

async function initDb() {
  await pool.query(`
    CREATE EXTENSION IF NOT EXISTS pg_trgm;

    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL,
      tags TEXT[] NOT NULL DEFAULT '{}',
      owner TEXT NOT NULL,
      duration_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
      source_path TEXT NOT NULL DEFAULT '',
      media_url TEXT NOT NULL DEFAULT '',
      proxy_url TEXT NOT NULL DEFAULT '',
      proxy_status TEXT NOT NULL DEFAULT 'not_applicable',
      thumbnail_url TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT '',
      dc_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      file_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public',
      owner_user TEXT NOT NULL DEFAULT '',
      owner_groups TEXT[] NOT NULL DEFAULT '{}',
      allowed_users TEXT[] NOT NULL DEFAULT '{}',
      allowed_groups TEXT[] NOT NULL DEFAULT '{}',
      denied_users TEXT[] NOT NULL DEFAULT '{}',
      denied_groups TEXT[] NOT NULL DEFAULT '{}',
      edit_allowed_users TEXT[] NOT NULL DEFAULT '{}',
      edit_allowed_groups TEXT[] NOT NULL DEFAULT '{}',
      edit_denied_users TEXT[] NOT NULL DEFAULT '{}',
      edit_denied_groups TEXT[] NOT NULL DEFAULT '{}',
      download_allowed_users TEXT[] NOT NULL DEFAULT '{}',
      download_allowed_groups TEXT[] NOT NULL DEFAULT '{}',
      download_denied_users TEXT[] NOT NULL DEFAULT '{}',
      download_denied_groups TEXT[] NOT NULL DEFAULT '{}',
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
      ,default_version_id TEXT NOT NULL DEFAULT ''
    );

    ALTER TABLE assets
    ALTER COLUMN duration_seconds TYPE DOUBLE PRECISION
    USING duration_seconds::DOUBLE PRECISION;

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS thumbnail_url TEXT NOT NULL DEFAULT '';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS dc_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS file_hash TEXT NOT NULL DEFAULT '';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS audio_preview_catalog JSONB NOT NULL DEFAULT '{}'::jsonb;

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS default_version_id TEXT NOT NULL DEFAULT '';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'public';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS owner_user TEXT NOT NULL DEFAULT '';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS owner_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS allowed_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS allowed_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS denied_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS denied_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS edit_allowed_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS edit_allowed_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS edit_denied_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS edit_denied_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS download_allowed_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS download_allowed_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS download_denied_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS download_denied_groups TEXT[] NOT NULL DEFAULT '{}';

    UPDATE assets
    SET visibility = 'public'
    WHERE visibility = '';

    CREATE TABLE IF NOT EXISTS group_admins (
      id TEXT PRIMARY KEY,
      group_name TEXT NOT NULL,
      username TEXT NOT NULL,
      admin_scopes TEXT[] NOT NULL DEFAULT '{}',
      asset_type_groups TEXT[] NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL,
      created_by TEXT NOT NULL DEFAULT ''
    );

    ALTER TABLE group_admins
    ADD COLUMN IF NOT EXISTS admin_scopes TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE group_admins
    ADD COLUMN IF NOT EXISTS asset_type_groups TEXT[] NOT NULL DEFAULT '{}';

    CREATE TABLE IF NOT EXISTS asset_type_access (
      type_group TEXT PRIMARY KEY,
      visibility TEXT NOT NULL DEFAULT 'public',
      owner_groups TEXT[] NOT NULL DEFAULT '{}',
      allowed_users TEXT[] NOT NULL DEFAULT '{}',
      allowed_groups TEXT[] NOT NULL DEFAULT '{}',
      denied_users TEXT[] NOT NULL DEFAULT '{}',
      denied_groups TEXT[] NOT NULL DEFAULT '{}',
      edit_allowed_users TEXT[] NOT NULL DEFAULT '{}',
      edit_allowed_groups TEXT[] NOT NULL DEFAULT '{}',
      edit_denied_users TEXT[] NOT NULL DEFAULT '{}',
      edit_denied_groups TEXT[] NOT NULL DEFAULT '{}',
      download_allowed_users TEXT[] NOT NULL DEFAULT '{}',
      download_allowed_groups TEXT[] NOT NULL DEFAULT '{}',
      download_denied_users TEXT[] NOT NULL DEFAULT '{}',
      download_denied_groups TEXT[] NOT NULL DEFAULT '{}',
      upload_allowed_users TEXT[] NOT NULL DEFAULT '{}',
      upload_allowed_groups TEXT[] NOT NULL DEFAULT '{}',
      upload_denied_users TEXT[] NOT NULL DEFAULT '{}',
      upload_denied_groups TEXT[] NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL,
      updated_by TEXT NOT NULL DEFAULT ''
    );

    ALTER TABLE asset_type_access
    ADD COLUMN IF NOT EXISTS download_allowed_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE asset_type_access
    ADD COLUMN IF NOT EXISTS download_allowed_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE asset_type_access
    ADD COLUMN IF NOT EXISTS download_denied_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE asset_type_access
    ADD COLUMN IF NOT EXISTS download_denied_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE asset_type_access
    ADD COLUMN IF NOT EXISTS upload_allowed_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE asset_type_access
    ADD COLUMN IF NOT EXISTS upload_allowed_groups TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE asset_type_access
    ADD COLUMN IF NOT EXISTS upload_denied_users TEXT[] NOT NULL DEFAULT '{}';

    ALTER TABLE asset_type_access
    ADD COLUMN IF NOT EXISTS upload_denied_groups TEXT[] NOT NULL DEFAULT '{}';

    INSERT INTO asset_type_access (type_group, updated_at)
    SELECT item, NOW()
    FROM UNNEST(ARRAY['video', 'audio', 'photo', 'document', 'other']) AS item
    ON CONFLICT (type_group) DO NOTHING;

    CREATE TABLE IF NOT EXISTS asset_versions (
      version_id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      note TEXT NOT NULL,
      snapshot_media_url TEXT NOT NULL DEFAULT '',
      snapshot_source_path TEXT NOT NULL DEFAULT '',
      snapshot_file_name TEXT NOT NULL DEFAULT '',
      snapshot_mime_type TEXT NOT NULL DEFAULT '',
      snapshot_thumbnail_url TEXT NOT NULL DEFAULT '',
      actor_username TEXT NOT NULL DEFAULT '',
      action_type TEXT NOT NULL DEFAULT 'manual',
      restored_from_version_id TEXT,
      created_at TIMESTAMPTZ NOT NULL
    );

    ALTER TABLE asset_versions
    ADD COLUMN IF NOT EXISTS snapshot_media_url TEXT NOT NULL DEFAULT '';

    ALTER TABLE asset_versions
    ADD COLUMN IF NOT EXISTS snapshot_source_path TEXT NOT NULL DEFAULT '';

    ALTER TABLE asset_versions
    ADD COLUMN IF NOT EXISTS snapshot_file_name TEXT NOT NULL DEFAULT '';

    ALTER TABLE asset_versions
    ADD COLUMN IF NOT EXISTS snapshot_mime_type TEXT NOT NULL DEFAULT '';

    ALTER TABLE asset_versions
    ADD COLUMN IF NOT EXISTS snapshot_thumbnail_url TEXT NOT NULL DEFAULT '';

    ALTER TABLE asset_versions
    ADD COLUMN IF NOT EXISTS actor_username TEXT NOT NULL DEFAULT '';

    ALTER TABLE asset_versions
    ADD COLUMN IF NOT EXISTS action_type TEXT NOT NULL DEFAULT 'manual';

    ALTER TABLE asset_versions
    ADD COLUMN IF NOT EXISTS restored_from_version_id TEXT;

    CREATE TABLE IF NOT EXISTS asset_cuts (
      cut_id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      in_point_seconds DOUBLE PRECISION NOT NULL,
      out_point_seconds DOUBLE PRECISION NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      asset_ids TEXT[] NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subtitle_tracks (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      subtitle_url TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT '',
      source_engine TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      UNIQUE (asset_id, subtitle_url)
    );

    CREATE TABLE IF NOT EXISTS asset_subtitle_cues (
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      subtitle_track_id TEXT NOT NULL,
      subtitle_url TEXT NOT NULL,
      seq INTEGER NOT NULL,
      start_sec DOUBLE PRECISION NOT NULL,
      end_sec DOUBLE PRECISION NOT NULL,
      cue_text TEXT NOT NULL,
      norm_text TEXT NOT NULL DEFAULT '',
      confidence DOUBLE PRECISION NOT NULL DEFAULT 1,
      source_engine TEXT NOT NULL DEFAULT '',
      lang TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (asset_id, seq)
    );

    ALTER TABLE subtitle_tracks
    ADD COLUMN IF NOT EXISTS search_version SMALLINT NOT NULL DEFAULT 1;

    ALTER TABLE asset_subtitle_cues
    ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION NOT NULL DEFAULT 1;

    ALTER TABLE asset_subtitle_cues
    ADD COLUMN IF NOT EXISTS source_engine TEXT NOT NULL DEFAULT '';

    ALTER TABLE asset_subtitle_cues
    ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT '';

    ALTER TABLE asset_subtitle_cues
    ADD COLUMN IF NOT EXISTS subtitle_track_id TEXT;

    INSERT INTO subtitle_tracks (id, asset_id, subtitle_url, lang, source_engine, created_at, updated_at)
    SELECT MD5(asset_id || CHR(31) || subtitle_url), asset_id, subtitle_url,
           MAX(lang), MAX(source_engine), MIN(created_at), MAX(created_at)
    FROM asset_subtitle_cues
    GROUP BY asset_id, subtitle_url
    ON CONFLICT (asset_id, subtitle_url) DO UPDATE
    SET lang = EXCLUDED.lang,
        source_engine = EXCLUDED.source_engine,
        updated_at = EXCLUDED.updated_at;

    UPDATE asset_subtitle_cues
    SET subtitle_track_id = MD5(asset_id || CHR(31) || subtitle_url)
    WHERE subtitle_track_id IS NULL OR subtitle_track_id = '';

    ALTER TABLE asset_subtitle_cues
    ALTER COLUMN subtitle_track_id SET NOT NULL;

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'asset_subtitle_cues_track_fk'
      ) THEN
        ALTER TABLE asset_subtitle_cues
        ADD CONSTRAINT asset_subtitle_cues_track_fk
        FOREIGN KEY (subtitle_track_id) REFERENCES subtitle_tracks(id) ON DELETE CASCADE;
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS asset_ocr_segments (
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      ocr_url TEXT NOT NULL,
      seq INTEGER NOT NULL,
      start_sec DOUBLE PRECISION NOT NULL,
      end_sec DOUBLE PRECISION NOT NULL,
      segment_text TEXT NOT NULL,
      norm_text TEXT NOT NULL DEFAULT '',
      confidence DOUBLE PRECISION NOT NULL DEFAULT 1,
      source_engine TEXT NOT NULL DEFAULT '',
      lang TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (asset_id, ocr_url, seq)
    );

    CREATE TABLE IF NOT EXISTS media_processing_jobs (
      job_id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      job_type TEXT NOT NULL,
      status TEXT NOT NULL,
      request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      result_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      error_text TEXT NOT NULL DEFAULT '',
      progress INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS asset_edit_locks (
      asset_id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
      lock_id TEXT NOT NULL,
      locked_by TEXT NOT NULL DEFAULT '',
      locked_by_name TEXT NOT NULL DEFAULT '',
      purpose TEXT NOT NULL DEFAULT 'edit',
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS s3_share_provider_profiles (
      provider_id TEXT PRIMARY KEY,
      provider_type TEXT NOT NULL DEFAULT 's3-compatible',
      endpoint TEXT NOT NULL,
      region TEXT NOT NULL DEFAULT 'auto',
      bucket TEXT NOT NULL,
      force_path_style BOOLEAN NOT NULL DEFAULT false,
      encrypted_credentials TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS s3_share_settings (
      settings_id TEXT PRIMARY KEY DEFAULT 'default',
      active_provider_id TEXT REFERENCES s3_share_provider_profiles(provider_id),
      default_ttl_days INTEGER NOT NULL DEFAULT 7,
      max_ttl_days INTEGER NOT NULL DEFAULT 7,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT NOT NULL DEFAULT ''
    );

    INSERT INTO s3_share_settings (settings_id)
    VALUES ('default') ON CONFLICT (settings_id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS asset_shares (
      share_id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL,
      version_id TEXT NOT NULL DEFAULT '',
      source_ref JSONB NOT NULL,
      provider_id TEXT NOT NULL REFERENCES s3_share_provider_profiles(provider_id),
      object_key TEXT NOT NULL UNIQUE,
      file_name TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      file_size BIGINT NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      last_error TEXT NOT NULL DEFAULT ''
    );

    ALTER TABLE asset_shares ADD COLUMN IF NOT EXISTS recipient TEXT NOT NULL DEFAULT '';
    ALTER TABLE asset_shares ADD COLUMN IF NOT EXISTS admin_removed_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_asset_shares_admin_created
      ON asset_shares (created_at DESC, share_id DESC) WHERE admin_removed_at IS NULL;

    -- Keep cleanup records after permanent asset deletion so the worker can
    -- still identify and remove their cloud objects.
    ALTER TABLE asset_shares DROP CONSTRAINT IF EXISTS asset_shares_asset_id_fkey;

    CREATE TABLE IF NOT EXISTS asset_share_jobs (
      job_id TEXT PRIMARY KEY,
      share_id TEXT NOT NULL REFERENCES asset_shares(share_id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK (action IN ('upload', 'delete')),
      status TEXT NOT NULL DEFAULT 'queued',
      attempts INTEGER NOT NULL DEFAULT 0,
      run_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      lease_until TIMESTAMPTZ,
      last_error TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (share_id, action)
    );

    CREATE TABLE IF NOT EXISTS admin_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      username TEXT NOT NULL,
      key TEXT NOT NULL,
      value JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (username, key)
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL,
      actor TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      target_title TEXT NOT NULL DEFAULT '',
      client_medium TEXT NOT NULL DEFAULT '',
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      ip TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT ''
    );

    ALTER TABLE audit_events
      ADD COLUMN IF NOT EXISTS client_medium TEXT NOT NULL DEFAULT '';

    UPDATE audit_events
    SET client_medium = COALESCE(
      NULLIF(details->>'client', ''),
      CASE
        WHEN user_agent ~* '(metmam|flutter|dart|okhttp|cfnetwork|dalvik)' THEN 'mobile'
        WHEN user_agent ~* '(mozilla|chrome|safari|firefox|edge|edg/)' THEN 'web'
        ELSE ''
      END
    )
    WHERE client_medium = '';

    CREATE TABLE IF NOT EXISTS learned_turkish_corrections (
      wrong_key TEXT PRIMARY KEY,
      wrong TEXT NOT NULL,
      correct TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assets_updated_at ON assets(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_assets_deleted_updated ON assets(deleted_at, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);
    CREATE INDEX IF NOT EXISTS idx_assets_type ON assets(type);
    CREATE INDEX IF NOT EXISTS idx_assets_visibility ON assets(visibility);
    CREATE INDEX IF NOT EXISTS idx_assets_owner_user ON assets(owner_user);
    CREATE INDEX IF NOT EXISTS idx_assets_owner_groups_gin ON assets USING GIN(owner_groups);
    CREATE INDEX IF NOT EXISTS idx_assets_allowed_users_gin ON assets USING GIN(allowed_users);
    CREATE INDEX IF NOT EXISTS idx_assets_allowed_groups_gin ON assets USING GIN(allowed_groups);
    CREATE INDEX IF NOT EXISTS idx_assets_download_allowed_users_gin ON assets USING GIN(download_allowed_users);
    CREATE INDEX IF NOT EXISTS idx_assets_download_allowed_groups_gin ON assets USING GIN(download_allowed_groups);
    CREATE INDEX IF NOT EXISTS idx_assets_tags_gin ON assets USING GIN(tags);
    CREATE INDEX IF NOT EXISTS idx_assets_file_hash ON assets(file_hash);
    CREATE INDEX IF NOT EXISTS idx_assets_title_trgm ON assets USING GIN (LOWER(title) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_assets_file_name_trgm ON assets USING GIN (LOWER(file_name) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_assets_owner_trgm ON assets USING GIN (LOWER(owner) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_assets_title_fold_trgm ON assets USING GIN ((REPLACE(LOWER(TRANSLATE(COALESCE(title, ''), 'İIı', 'iii')), U&'\\0307', '')) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_assets_file_name_fold_trgm ON assets USING GIN ((REPLACE(LOWER(TRANSLATE(COALESCE(file_name, ''), 'İIı', 'iii')), U&'\\0307', '')) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_assets_owner_fold_trgm ON assets USING GIN ((REPLACE(LOWER(TRANSLATE(COALESCE(owner, ''), 'İIı', 'iii')), U&'\\0307', '')) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_assets_description_fold_trgm ON assets USING GIN ((REPLACE(LOWER(TRANSLATE(COALESCE(description, ''), 'İIı', 'iii')), U&'\\0307', '')) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_asset_cuts_label_fold_trgm ON asset_cuts USING GIN ((REPLACE(LOWER(TRANSLATE(COALESCE(label, ''), 'İIı', 'iii')), U&'\\0307', '')) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_asset_cuts_asset_id ON asset_cuts(asset_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_asset_versions_asset_created ON asset_versions(asset_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_asset_versions_action ON asset_versions(action_type);
    CREATE INDEX IF NOT EXISTS idx_subtitle_cues_asset ON asset_subtitle_cues(asset_id);
    CREATE INDEX IF NOT EXISTS idx_subtitle_tracks_asset ON subtitle_tracks(asset_id);
    CREATE INDEX IF NOT EXISTS idx_subtitle_cues_track_start ON asset_subtitle_cues(subtitle_track_id, start_sec);
    CREATE INDEX IF NOT EXISTS idx_subtitle_cues_norm_trgm ON asset_subtitle_cues USING GIN (norm_text gin_trgm_ops);
    DROP INDEX IF EXISTS idx_subtitle_cues_asset_url;
    DROP INDEX IF EXISTS idx_subtitle_cues_asset_url_start;
    DROP INDEX IF EXISTS idx_subtitle_cues_norm;
    CREATE INDEX IF NOT EXISTS idx_ocr_segments_asset ON asset_ocr_segments(asset_id);
    CREATE INDEX IF NOT EXISTS idx_ocr_segments_asset_url ON asset_ocr_segments(asset_id, ocr_url);
    CREATE INDEX IF NOT EXISTS idx_ocr_segments_asset_url_start ON asset_ocr_segments(asset_id, ocr_url, start_sec);
    CREATE INDEX IF NOT EXISTS idx_ocr_segments_norm ON asset_ocr_segments(norm_text);
    CREATE INDEX IF NOT EXISTS idx_ocr_segments_norm_trgm ON asset_ocr_segments USING GIN (norm_text gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_media_jobs_asset_type_updated ON media_processing_jobs(asset_id, job_type, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_media_jobs_status ON media_processing_jobs(status);
    CREATE INDEX IF NOT EXISTS idx_media_jobs_updated ON media_processing_jobs(updated_at);
    CREATE INDEX IF NOT EXISTS idx_asset_edit_locks_expires ON asset_edit_locks(expires_at);
    CREATE INDEX IF NOT EXISTS idx_asset_edit_locks_locked_by ON asset_edit_locks(locked_by);
    CREATE INDEX IF NOT EXISTS idx_asset_shares_asset_expiry ON asset_shares(asset_id, expires_at DESC);
    CREATE INDEX IF NOT EXISTS idx_asset_shares_status_expiry ON asset_shares(status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_asset_share_jobs_claim ON asset_share_jobs(status, run_after, lease_until);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_group_admins_group_user ON group_admins(group_name, username);
    CREATE INDEX IF NOT EXISTS idx_group_admins_username ON group_admins(username);
    CREATE INDEX IF NOT EXISTS idx_asset_type_access_visibility ON asset_type_access(visibility);
    CREATE INDEX IF NOT EXISTS idx_learned_turkish_corrections_updated ON learned_turkish_corrections(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_events_created ON audit_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_events_action ON audit_events(action);
    CREATE INDEX IF NOT EXISTS idx_audit_events_actor ON audit_events(actor);
    CREATE INDEX IF NOT EXISTS idx_audit_events_client_medium ON audit_events(client_medium);
    CREATE INDEX IF NOT EXISTS idx_audit_events_target ON audit_events(target_type, target_id);
  `);
}

module.exports = {
  pool,
  initDb
};
