#!/usr/bin/env node
'use strict';

// Reconnect generated VTT files to assets.dc_metadata after an interrupted or
// overwritten metadata write. Dry-run by default; pass --apply to persist.
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const uploadsRoot = path.resolve(__dirname, '..', 'uploads');

function readArgs(argv) {
  const out = { assetId: '', apply: false, sourceLang: 'en', sourceVersionId: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') out.apply = true;
    else if (arg === '--asset-id') out.assetId = String(argv[++i] || '').trim();
    else if (arg === '--source-lang') out.sourceLang = String(argv[++i] || '').trim().toLowerCase();
    else if (arg === '--source-version-id') out.sourceVersionId = String(argv[++i] || '').trim();
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

function printHelp() {
  process.stdout.write([
    'Usage: node scripts/recover_orphan_subtitles.js --asset-id <id> [options]',
    '',
    'Options:',
    '  --apply                     Write recovered references (default is dry-run)',
    '  --source-lang <lang>        Fallback language for -auto- files (default: en)',
    '  --source-version-id <id>    Fallback version if no job record has one',
    '  --help                      Show this help'
  ].join('\n') + '\n');
}

function findSubtitleFiles(root, assetId) {
  const found = [];
  if (!fs.existsSync(root)) return found;
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'subtitles') visit(fullPath);
        else {
          for (const file of fs.readdirSync(fullPath, { withFileTypes: true })) {
            if (!file.isFile() || !file.name.toLowerCase().endsWith('.vtt')) continue;
            const autoMatch = file.name.match(/-auto-(.+)\.vtt$/i);
            const translatedMatch = file.name.match(/-(.+)-translated-tr\.vtt$/i);
            const embeddedAssetId = autoMatch?.[1] || translatedMatch?.[1] || '';
            if (embeddedAssetId !== assetId) continue;
            const stat = fs.statSync(path.join(fullPath, file.name));
            if (!stat.size) continue;
            const relative = path.relative(root, path.join(fullPath, file.name)).split(path.sep).join('/');
            found.push({
              fileName: file.name,
              absolutePath: path.join(fullPath, file.name),
              publicUrl: `/uploads/${relative}`,
              kind: translatedMatch ? 'translated' : 'generated',
              mtime: stat.mtime,
              size: stat.size
            });
          }
        }
      }
    }
  };
  visit(root);
  return found.sort((a, b) => a.mtime - b.mtime);
}

function objectOrEmpty(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_error) {}
  }
  return {};
}

function subtitleLanguage(value, fallback) {
  const lang = String(value || '').trim().toLowerCase().replaceAll('_', '-');
  return /^[a-z0-9-]{2,12}$/.test(lang) ? lang : fallback;
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  if (args.help) return printHelp();
  if (!args.assetId) throw new Error('--asset-id is required');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required (run inside the app container)');

  const files = findSubtitleFiles(uploadsRoot, args.assetId);
  if (!files.length) throw new Error(`No matching generated VTT files found under ${uploadsRoot}`);
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    if (args.apply) await client.query('BEGIN');
    const assetResult = await client.query(
      `SELECT id, dc_metadata, created_at FROM assets WHERE id = $1${args.apply ? ' FOR UPDATE' : ''}`,
      [args.assetId]
    );
    const asset = assetResult.rows[0];
    if (!asset) throw new Error(`Asset not found: ${args.assetId}`);
    const dc = objectOrEmpty(asset.dc_metadata);
    const existingItems = Array.isArray(dc.subtitleItems) ? dc.subtitleItems.filter((item) => item && typeof item === 'object') : [];
    const items = [...existingItems];
    const recovered = [];

    for (const file of files) {
      const existing = items.find((item) => String(item.subtitleUrl || '').trim() === file.publicUrl);
      if (existing) continue;
      const jobResult = await client.query(
        `SELECT request_payload, result_payload
         FROM media_processing_jobs
         WHERE asset_id = $1 AND job_type = 'subtitle'
           AND result_payload->>'subtitleUrl' = $2
         ORDER BY updated_at DESC LIMIT 1`,
        [args.assetId, file.publicUrl]
      );
      const request = objectOrEmpty(jobResult.rows[0]?.request_payload);
      const result = objectOrEmpty(jobResult.rows[0]?.result_payload);
      const fallbackLang = file.kind === 'translated' ? 'tr' : args.sourceLang;
      const lang = subtitleLanguage(result.subtitleLang || request.targetLang || request.subtitleLang, fallbackLang);
      const sourceVersionId = String(request.sourceVersionId || args.sourceVersionId || '').trim();
      const label = String(result.subtitleLabel || request.subtitleLabel || (file.kind === 'translated' ? 'translated-tr' : 'auto-whisper')).trim();
      const item = {
        id: `recovered-${Buffer.from(file.publicUrl).toString('base64url')}`,
        subtitleUrl: file.publicUrl,
        subtitleLang: lang,
        subtitleLabel: label,
        sourceVersionId,
        createdAt: file.mtime.toISOString()
      };
      items.push(item);
      recovered.push({ ...item, size: file.size, hadJobRecord: Boolean(jobResult.rowCount) });
    }

    if (!recovered.length) {
      process.stdout.write(`No missing metadata references. Matching files=${files.length}; existing subtitle items=${items.length}.\n`);
      if (args.apply) await client.query('COMMIT');
      return;
    }

    const activeByLang = { ...(dc.subtitleActiveByLang && typeof dc.subtitleActiveByLang === 'object' ? dc.subtitleActiveByLang : {}) };
    for (const item of recovered) activeByLang[item.subtitleLang.split('-')[0]] = item.subtitleUrl;
    const latest = recovered[recovered.length - 1];
    const nextDc = {
      ...dc,
      subtitleItems: items,
      subtitleActiveByLang: activeByLang,
      subtitleUrl: latest.subtitleUrl,
      subtitleLang: latest.subtitleLang,
      subtitleLabel: latest.subtitleLabel
    };

    process.stdout.write(`${args.apply ? 'RECOVERY' : 'DRY-RUN'} asset=${args.assetId}\n`);
    for (const item of recovered) {
      process.stdout.write(`  ${item.subtitleLang} ${item.subtitleUrl} (${item.size} bytes; job record: ${item.hadJobRecord ? 'yes' : 'no'}; source version: ${item.sourceVersionId || 'original/default'})\n`);
    }
    process.stdout.write(`Existing subtitle items=${existingItems.length}; recovered=${recovered.length}.\n`);
    if (args.apply) {
      await client.query(
        'UPDATE assets SET dc_metadata = $2::jsonb, updated_at = NOW() WHERE id = $1',
        [args.assetId, JSON.stringify(nextDc)]
      );
      await client.query('COMMIT');
      process.stdout.write('Metadata references restored. Refresh the asset in the UI.\n');
    } else {
      process.stdout.write('Dry-run only. Add --apply to save these metadata references.\n');
    }
  } catch (error) {
    if (args.apply) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
