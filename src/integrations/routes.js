function registerIntegrationRoutes(app, { service, resolveEffectivePermissions, recordAuditEvent } = {}) {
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
      const effective = await resolveEffectivePermissions(req);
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
      if (!await requireSuperAdmin(req, res)) return;
      const result = await service.testConnection(req.params.id);
      if (!result) return res.status(404).json({ error: 'Integration not found' });
      return res.json(result);
    } catch (_error) {
      return res.status(500).json({ error: 'Integration test failed' });
    }
  });
}

module.exports = { registerIntegrationRoutes };
