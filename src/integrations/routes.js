const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

function registerIntegrationRoutes(app, { service, credentialStore, legacyRuntime, resolveEffectivePermissions, assetAccessService, recordAuditEvent } = {}) {
  async function resolveIntegrationUser(req) {
    const user = await resolveEffectivePermissions(req);
    if (!assetAccessService || !user?.username) return user;
    const context = await assetAccessService.resolveAccessContext(req, resolveEffectivePermissions);
    return { ...user, allowedAssetTypes: assetAccessService.getAllowedAssetTypeGroups(context) };
  }
  async function requireLegacyAccess(req, res) {
    res.set('Cache-Control', 'private, no-store');
    const user = await resolveIntegrationUser(req);
    if (!user?.username) { res.status(401).json({ error: 'legacy_unauthorized' }); return null; }
    const available = await service.listAvailableForUser(user);
    if (!available.some((item) => item.id === req.params.id && item.type === 'tedial-legacy-tarsys4')) {
      res.status(403).json({ error: 'legacy_forbidden' }); return null;
    }
    const integration = await service.getById(req.params.id);
    if (!integration || !integration.enabled || integration.type !== 'tedial-legacy-tarsys4') {
      res.status(403).json({ error: 'legacy_forbidden' }); return null;
    }
    return { user, integration };
  }
  function runtimeError(res, error) {
    if (res.headersSent) { res.destroy(); return; }
    const known = /^legacy_[a-z_]+$/.test(error.code || '');
    res.status(known ? error.status || 502 : 502).json({ error: known ? error.code : 'legacy_request_failed' });
  }

  app.get('/api/integrations/:id/search', async (req, res) => {
    try {
      const access = await requireLegacyAccess(req, res); if (!access) return;
      const input = { term: String(req.query.q || ''), media: String(req.query.media || 'all'),
        page: Number(req.query.page ?? 0), pageSize: Number(req.query.pageSize ?? 20) };
      return res.json(await legacyRuntime.search(access.integration, access.user, input));
    } catch (error) { runtimeError(res, error); }
  });

  app.put('/api/integrations/:id/credentials', async (req, res) => {
    try {
      const access = await requireLegacyAccess(req, res); if (!access) return;
      await credentialStore.save(access.integration.id, access.user.username, req.body || {});
      await recordAuditEvent?.(req, { actor: access.user.username, action: 'integration.credentials_updated',
        targetType: 'integration', targetId: access.integration.id });
      return res.json({ saved: true });
    } catch (_error) { res.status(400).json({ error: 'legacy_credentials_save_failed' }); }
  });

  app.post('/api/integrations/:id/session', async (req, res) => {
    try {
      const access = await requireLegacyAccess(req, res); if (!access) return;
      const result = await service.testConnection(access.integration.id, access.user);
      await recordAuditEvent?.(req, { actor: access.user.username, action: 'integration.connection_tested',
        targetType: 'integration', targetId: access.integration.id,
        details: { connected: Boolean(result?.connected) } });
      return res.json({ connected: Boolean(result?.connected) });
    } catch (_error) { res.status(502).json({ error: 'legacy_login_failed' }); }
  });

  app.get('/api/integrations/:id/media/:ref/:kind', async (req, res) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10 * 60 * 1000);
    const abort = () => controller.abort();
    res.once('close', abort);
    try {
      const access = await requireLegacyAccess(req, res); if (!access) return;
      const upstream = await legacyRuntime.media(access.integration, access.user, req.params.ref, req.params.kind,
        { range: req.headers.range, method: req.method, signal: controller.signal });
      res.status(upstream.status);
      for (const name of ['content-length', 'content-range', 'accept-ranges']) {
        const value = upstream.headers.get(name);
        if (value) res.set(name, value);
      }
      res.set('Content-Type', req.params.kind === 'video' ? 'video/mp4'
        : req.params.kind === 'audio' ? 'audio/mpeg' : upstream.headers.get('content-type'));
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Referrer-Policy', 'no-referrer');
      if (req.method === 'HEAD' || upstream.status === 416 || !upstream.body) {
        await upstream.body?.cancel();
        // Error pages from the upstream must never reach the browser.
        if (upstream.status === 416) res.removeHeader('Content-Length');
        return res.end();
      }
      let bytes = 0;
      const limit = new Transform({ transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        callback(req.params.kind === 'thumbnail' && bytes > 8 * 1024 * 1024 ? new Error('Thumbnail too large') : null, chunk);
      } });
      await pipeline(Readable.fromWeb(upstream.body), limit, res);
    } catch (error) { runtimeError(res, error); }
    finally { clearTimeout(timeout); res.off('close', abort); }
  });

  async function requireSuperAdmin(req, res) {
    const effective = await resolveEffectivePermissions(req);
    if (!effective?.isSuperAdmin) {
      res.status(403).json({ error: 'Super admin permission is required' });
      return null;
    }
    return effective;
  }

  app.get('/api/integrations', async (req, res) => {
    try {
      const effective = await resolveIntegrationUser(req);
      return res.json(await service.listAvailableForUser(effective));
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to load integrations' });
    }
  });

  app.get('/api/admin/integrations', async (req, res) => {
    try {
      if (!await requireSuperAdmin(req, res)) return;
      return res.json({ settings: await service.getGlobalSettings(), integrations: await service.listAll() });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to load integrations' });
    }
  });

  app.patch('/api/admin/integrations/settings', async (req, res) => {
    try {
      const actor = await requireSuperAdmin(req, res); if (!actor) return;
      const settings = await service.setGlobalEnabled(req.body?.enabled, actor.username);
      await recordAuditEvent?.(req, { actor: actor.username, action: 'integration.global_updated', targetType: 'settings', targetId: 'integrations', details: settings });
      return res.json(settings);
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to update integration settings' });
    }
  });

  app.post('/api/admin/integrations', async (req, res) => {
    try {
      const actor = await requireSuperAdmin(req, res); if (!actor) return;
      const integration = await service.create(req.body || {}, actor.username);
      await recordAuditEvent?.(req, { actor: actor.username, action: 'integration.created', targetType: 'integration', targetId: integration.id, targetTitle: integration.name });
      return res.status(201).json(integration);
    } catch (error) {
      return res.status(400).json({ error: String(error.message || 'Failed to create integration').slice(0, 240) });
    }
  });

  app.patch('/api/admin/integrations/:id', async (req, res) => {
    try {
      const actor = await requireSuperAdmin(req, res); if (!actor) return;
      const integration = await service.update(req.params.id, req.body || {}, actor.username);
      if (!integration) return res.status(404).json({ error: 'Integration not found' });
      await recordAuditEvent?.(req, { actor: actor.username, action: 'integration.updated', targetType: 'integration', targetId: integration.id, targetTitle: integration.name });
      return res.json(integration);
    } catch (error) {
      return res.status(400).json({ error: String(error.message || 'Failed to update integration').slice(0, 240) });
    }
  });

  app.delete('/api/admin/integrations/:id', async (req, res) => {
    try {
      const actor = await requireSuperAdmin(req, res); if (!actor) return;
      if (!await service.remove(req.params.id)) return res.status(404).json({ error: 'Integration not found' });
      await recordAuditEvent?.(req, { actor: actor.username, action: 'integration.deleted', targetType: 'integration', targetId: req.params.id });
      return res.json({ deleted: true });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to delete integration' });
    }
  });

  app.post('/api/admin/integrations/:id/test', async (req, res) => {
    try {
      const user = await requireSuperAdmin(req, res);
      if (!user) return;
      const result = await service.testConnection(req.params.id, user);
      if (!result) return res.status(404).json({ error: 'Integration not found' });
      await recordAuditEvent?.(req, { action: 'integration.connection_tested', targetType: 'integration',
        targetId: req.params.id, details: { status: result.status, connected: result.connected } });
      return res.json(result);
    } catch (error) {
      const safeMessage = error.message?.startsWith('Tedial') || error.message === 'AuthService URL is required.'
        ? error.message : 'Integration test failed. Check credentials and encryption key configuration.';
      return res.status(502).json({ error: safeMessage });
    }
  });

  app.put('/api/admin/integrations/:id/credentials', async (req, res) => {
    try {
      const user = await requireSuperAdmin(req, res);
      if (!user) return;
      const integration = await service.getById(req.params.id);
      if (!integration) return res.status(404).json({ error: 'Integration not found' });
      if (integration.type !== 'tedial-legacy-tarsys4') return res.status(400).json({ error: 'Unsupported credential provider' });
      await credentialStore.save(integration.id, user.username, req.body || {});
      await recordAuditEvent?.(req, { action: 'integration.credentials_updated', targetType: 'integration', targetId: integration.id });
      return res.json({ saved: true });
    } catch (_error) {
      return res.status(400).json({ error: 'Credentials could not be saved. Check username, password and server S3_SHARE_CREDENTIALS_KEY configuration.' });
    }
  });
}

module.exports = { registerIntegrationRoutes };
